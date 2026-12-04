import Foundation
import CryptoKit
import WebKit
import Security

/// Native transport used by the IPA target. It keeps the Yandex token on-device
/// and performs requests outside WKWebView, avoiding CORS and server proxying.
final class DirectAPI: NSObject, WKScriptMessageHandler {
    var allowedOrigin: URL?
    let player = BackgroundPlayer()

    override init() {
        super.init()
        player.token = { [weak self] in self?.readToken() ?? "" }
    }
    private let service = "com.ymm.music.direct"
    private let account = "yandex-oauth-token"
    // Kept only in this process; never expose or log it during playback.
    private var cachedToken: String?

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let origin = allowedOrigin, let source = message.frameInfo.request.url,
              source.scheme == origin.scheme, source.host == origin.host,
              (source.port ?? 443) == (origin.port ?? 443) else { return }
        guard let payload = message.body as? [String: Any],
              let id = payload["id"] as? String,
              let command = payload["command"] as? String else { return }

        if command == "player", let action = payload["action"] as? String {
            let args = payload["payload"] as? [String: Any] ?? [:]
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.reply(id: id, value: self.player.command(action, payload: args))
            }
            return
        }
        if command == "getToken" {
            reply(id: id, value: ["ok": true, "token": readToken() ?? ""])
            return
        }
        if command == "setToken" {
            let token = String(payload["token"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if readToken() != token { player.stop() }
            let ok = token.isEmpty ? deleteToken() : saveToken(token)
            reply(id: id, value: ["ok": ok])
            return
        }
        if command == "clearToken" {
            player.stop()
            reply(id: id, value: ["ok": deleteToken()])
            return
        }
        if command == "downloadFile",
           let rawURL = payload["url"] as? String, let url = URL(string: rawURL),
           url.scheme == "https", let host = url.host,
           host == "yandex.net" || host.hasSuffix(".yandex.net") {
            let title = String(payload["title"] as? String ?? "Track")
            let codec = String(payload["codec"] as? String ?? "mp3")
            let ext = ["aac": "aac", "he-aac": "aac", "aac-mp4": "m4a", "he-aac-mp4": "m4a", "mp3": "mp3", "flac": "flac"][codec] ?? "bin"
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
        if command == "mediaURL" {
            guard let raw = payload["url"] as? String, let url = URL(string: raw),
                  let local = BundledUI.registerMedia(url) else {
                reply(id: id, value: ["ok": false, "error": "invalid_media_url"]); return
            }
            reply(id: id, value: ["ok": true, "url": local.absoluteString])
            return
        }

        if command == "streamInfo", let trackId = payload["trackId"] as? String {
            YandexStreamResolver().resolve(trackID: trackId, token: readToken() ?? "") { [weak self] value in self?.reply(id: id, value: value) }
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

    private var tokenQuery: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    private func saveToken(_ token: String) -> Bool {
        let changes: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(tokenQuery as CFDictionary, changes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(tokenQuery.merging(changes) { _, value in value } as CFDictionary, nil)
        }
        if status == errSecSuccess { cachedToken = token; return true }
        return false
    }

    private func readToken() -> String? {
        if let token = cachedToken { return token }
        var query = tokenQuery
        query[kSecReturnData as String] = true
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data, let token = String(data: data, encoding: .utf8) else { return nil }
        cachedToken = token
        // Migrate old WhenUnlocked items without deleting credentials. The
        // existing session can continue after the first device unlock.
        SecItemUpdate(tokenQuery as CFDictionary,
                      [kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] as CFDictionary)
        return token
    }

    private func deleteToken() -> Bool {
        cachedToken = nil
        let status = SecItemDelete(tokenQuery as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}

extension Notification.Name {
    static let directDownloadReady = Notification.Name("ymm.direct.download.ready")
    static let directAPIReply = Notification.Name("ymm.direct.api.reply")
}
