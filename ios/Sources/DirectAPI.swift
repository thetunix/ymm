import Foundation
import CryptoKit
import WebKit
import Security

/// Native transport used by the IPA target. It keeps the Yandex token on-device
/// and performs requests outside WKWebView, avoiding CORS and server proxying.
final class DirectAPI: NSObject, WKScriptMessageHandler {
    var allowedOrigin: URL?
    private let service = "com.ymm.music.direct"
    private let account = "yandex-oauth-token"

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let origin = allowedOrigin, let source = message.frameInfo.request.url,
              source.scheme == origin.scheme, source.host == origin.host,
              (source.port ?? 443) == (origin.port ?? 443) else { return }
        guard let payload = message.body as? [String: Any],
              let id = payload["id"] as? String,
              let command = payload["command"] as? String else { return }

        if command == "getToken" {
            reply(id: id, value: ["ok": true, "token": readToken() ?? ""])
            return
        }
        if command == "setToken" {
            let token = String(payload["token"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let ok = token.isEmpty ? deleteToken() : saveToken(token)
            reply(id: id, value: ["ok": ok])
            return
        }
        if command == "clearToken" {
            reply(id: id, value: ["ok": deleteToken()])
            return
        }
        if command == "downloadFile",
           let rawURL = payload["url"] as? String, let url = URL(string: rawURL),
           url.scheme == "https", let host = url.host,
           host == "yandex.net" || host.hasSuffix(".yandex.net") {
            let title = String(payload["title"] as? String ?? "Track")
            let codec = String(payload["codec"] as? String ?? "mp3")
            let ext = ["aac": "aac", "he-aac": "aac", "mp3": "mp3", "flac": "flac"][codec] ?? "bin"
            let safe = title.components(separatedBy: CharacterSet(charactersIn: #"/\:"#).union(.controlCharacters)).joined(separator: "_")
            let fileName = String(safe.prefix(120)) + "." + ext
            URLSession.shared.downloadTask(with: url) { [weak self] temp, response, error in
                guard let self = self else { return }
                guard error == nil, let temp = temp, let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                    self.reply(id: id, value: ["ok": false, "error": error?.localizedDescription ?? "Download failed"]); return
                }
                do {
                    let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Downloads", isDirectory: true).appendingPathComponent(UUID().uuidString, isDirectory: true)
                    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    let target = folder.appendingPathComponent(fileName)
                    try FileManager.default.moveItem(at: temp, to: target)
                    DispatchQueue.main.async {
                        NotificationCenter.default.post(name: .directDownloadReady, object: nil, userInfo: ["url": target])
                    }
                    self.reply(id: id, value: ["ok": true, "filename": fileName])
                } catch { self.reply(id: id, value: ["ok": false, "error": error.localizedDescription]) }
            }.resume()
            return
        }

        if command == "lyricsSignature", let trackId = payload["trackId"] as? String {
            guard !trackId.isEmpty, trackId.allSatisfy({ $0.isNumber }) else {
                reply(id: id, value: ["ok": false, "error": "invalid_track"]); return
            }
            let timestamp = Int(Date().timeIntervalSince1970)
            let key = SymmetricKey(data: Data("p93jhgh689SBReK6ghtw62".utf8))
            let digest = HMAC<SHA256>.authenticationCode(for: Data((trackId + String(timestamp)).utf8), using: key)
            reply(id: id, value: ["ok": true, "timestamp": timestamp, "sign": Data(digest).base64EncodedString()])
            return
        }
        if command == "streamInfo", let trackId = payload["trackId"] as? String {
            resolveStream(trackId, attempt: 0) { [weak self] value in self?.reply(id: id, value: value) }
            return
        }

        guard command == "request",
              let urlText = payload["url"] as? String,
              let url = URL(string: urlText),
              url.scheme?.lowercased() == "https",
              isAllowedHost(url.host?.lowercased() ?? ""),
              url.user == nil, url.password == nil else {
            reply(id: id, value: ["ok": false, "error": "invalid_request"])
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = String(payload["method"] as? String ?? "GET").uppercased()
        request.timeoutInterval = 45
        if let headers = payload["headers"] as? [String: String] {
            for (key, value) in headers { request.setValue(value, forHTTPHeaderField: key) }
        }
        if url.host?.lowercased() == "api.music.yandex.net", let token = readToken(), request.value(forHTTPHeaderField: "Authorization") == nil {
            request.setValue("OAuth \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body = payload["body"] as? String {
            request.httpBody = body.data(using: .utf8)
        }

        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            var result: [String: Any] = ["ok": false]
            if let error = error {
                result["error"] = error.localizedDescription
            } else {
                let http = response as? HTTPURLResponse
                result["status"] = http?.statusCode ?? 0
                result["headers"] = (http?.allHeaderFields ?? [:]).reduce(into: [String: String]()) {
                    $0[String(describing: $1.key)] = String(describing: $1.value)
                }
                result["body"] = String(data: data ?? Data(), encoding: .utf8) ?? ""
                result["ok"] = (200..<(300)).contains(http?.statusCode ?? 0)
            }
            self?.reply(id: id, value: result)
        }.resume()
    }

    private func resolveStream(_ trackId: String, attempt: Int, completion: @escaping ([String: Any]) -> Void) {
        guard !trackId.isEmpty, trackId.allSatisfy({ $0.isNumber }) else {
            completion(["ok": false, "error": "invalid_track"]); return
        }
        let formats = [("lossless", "aac,he-aac,mp3"), ("nq", "aac,he-aac,mp3"), ("lq", "aac,mp3"), ("lossless", "flac,aac,he-aac,mp3")]
        guard attempt < formats.count else { completion(["ok": false, "error": "Яндекс не выдал поддерживаемый аудиопоток"]); return }
        let ts = Int(Date().timeIntervalSince1970)
        let (quality, codecs) = formats[attempt], transports = "raw"
        let key = SymmetricKey(data: Data("kzqU4XhfCaY6B6JTHODeq5".utf8))
        let message = String(ts) + trackId + quality + codecs.replacingOccurrences(of: ",", with: "") + transports
        let digest = HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: key)
        let sign = String(Data(digest).base64EncodedString().dropLast())
        var components = URLComponents(string: "https://api.music.yandex.net/get-file-info")!
        components.queryItems = [URLQueryItem(name:"ts", value:String(ts)),URLQueryItem(name:"trackId",value:trackId),URLQueryItem(name:"quality",value:quality),URLQueryItem(name:"codecs",value:codecs),URLQueryItem(name:"transports",value:transports),URLQueryItem(name:"sign",value:sign)]
        var request = URLRequest(url: components.url!)
        request.timeoutInterval = 20
        request.setValue("OAuth " + (readToken() ?? ""), forHTTPHeaderField:"Authorization")
        request.setValue("YandexMusicDesktopAppWindows/5.13.2", forHTTPHeaderField:"X-Yandex-Music-Client")
        URLSession.shared.dataTask(with:request) { [weak self] data, response, error in
            guard let self = self else { return }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 { completion(["ok":false,"status":401,"error":"Нужно войти заново"]); return }
            if error == nil, (200..<300).contains(status), let data = data,
               let obj = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
               let result = obj["result"] as? [String:Any],
               let info = result["downloadInfo"] as? [String:Any],
               let url = (info["url"] as? String) ?? (info["urls"] as? [String])?.first {
                completion(["ok":true,"status":status,"url":url,"codec":info["codec"] ?? "", "quality":info["quality"] ?? quality])
            } else { self.resolveStream(trackId, attempt:attempt+1, completion:completion) }
        }.resume()
    }

    private func isAllowedHost(_ host: String) -> Bool {
        return ["api.music.yandex.net", "login.yandex.ru", "storage.mds.yandex.net"].contains(host) || host.hasSuffix(".storage.yandex.net") || host == "storage.yandex.net"
    }

    private func reply(id: String, value: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: value),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async {
            NotificationCenter.default.post(name: .directAPIReply,
                                            object: nil,
                                            userInfo: ["id": id, "json": json])
        }
    }

    private func saveToken(_ token: String) -> Bool {
        let data = Data(token.utf8)
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = data
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    private func readToken() -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account,
                                    kSecReturnData as String: true]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func deleteToken() -> Bool {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account]
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}

extension Notification.Name {
    static let directDownloadReady = Notification.Name("ymm.direct.download.ready")
    static let directAPIReply = Notification.Name("ymm.direct.api.reply")
}
