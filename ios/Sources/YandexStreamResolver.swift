import Foundation
import CryptoKit

/// Resolves unencrypted, iPhone-compatible audio on the device. OAuth headers
/// are sent only to the music API, never to the XML/CDN host.
final class YandexStreamResolver {
    typealias Transport = (URLRequest, @escaping (Data?, HTTPURLResponse?, Error?) -> Void) -> Void
    private let transport: Transport
    init(transport: Transport? = nil) {
        self.transport = transport ?? { request, completion in
            URLSession.shared.dataTask(with: request) { data, response, error in
                completion(data, response as? HTTPURLResponse, error)
            }.resume()
        }
    }

    static func queryURL(_ base: String, _ items: [URLQueryItem]) -> URL {
        var components = URLComponents(string: base)!
        components.queryItems = items
        // URLComponents leaves '+' legal in a query; form parsers turn it into
        // a space. Base64 HMAC signatures must preserve literal plus characters.
        components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return components.url!
    }

    static func mediaURL(_ text: String) -> URL? {
        guard let url = URL(string: text), url.scheme == "https", url.user == nil, url.password == nil,
              let host = url.host?.lowercased(), host.hasSuffix(".yandex.net") || host.hasSuffix(".yandex.ru") else { return nil }
        return url
    }

    func resolve(trackID: String, token: String, modernStart: Int? = nil, completion: @escaping ([String: Any]) -> Void) {
        guard !trackID.isEmpty, trackID.utf8.allSatisfy({ (48...57).contains($0) }) else {
            completion(["ok": false, "error": "Некорректный ID трека"]); return
        }
        guard !token.isEmpty else { completion(["ok": false, "status": 401, "error": "Войдите по токену заново"]); return }
        if let modernStart = modernStart {
            modern(trackID, token: token, index: modernStart, lastError: "Повторная загрузка", completion: completion)
            return
        }
        let url = URL(string: "https://api.music.yandex.net/tracks/\(trackID)/download-info")!
        fetch(url, token: token) { data, status, error in
            if status == 401 { completion(["ok": false, "status": 401, "error": "Яндекс отклонил токен (HTTP 401)"]); return }
            let root = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let items = (root?["result"] as? [[String: Any]] ?? []).filter {
                ($0["codec"] as? String) == "mp3" && ($0["preview"] as? Bool) != true
            }.sorted { ($0["bitrateInKbps"] as? Int ?? 0) > ($1["bitrateInKbps"] as? Int ?? 0) }
            let failure = self.failure(data, status, error, endpoint: "download-info")
            self.legacy(items, index: 0) { result in
                if let result = result { completion(result) }
                else { self.modern(trackID, token: token, index: 0, lastError: failure, completion: completion) }
            }
        }
    }

    private func fetch(_ url: URL, token: String? = nil, completion: @escaping (Data?, Int, Error?) -> Void) {
        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        if let token = token {
            request.setValue("OAuth " + token, forHTTPHeaderField: "Authorization")
            request.setValue("YandexMusicDesktopAppWindows/5.13.2", forHTTPHeaderField: "X-Yandex-Music-Client")
        }
        transport(request) { data, response, error in completion(data, response?.statusCode ?? 0, error) }
    }

    private func legacy(_ items: [[String: Any]], index: Int, completion: @escaping ([String: Any]?) -> Void) {
        // Bound XML attempts; a broken response must not leave playback pending.
        guard index < min(items.count, 2), let text = items[index]["downloadInfoUrl"] as? String,
              let url = Self.mediaURL(text) else { completion(nil); return }
        fetch(url) { data, status, error in
            if error == nil, (200..<300).contains(status), let data = data,
               let direct = Self.directMP3(data) {
                completion(["ok": true, "status": 200, "url": direct.absoluteString, "codec": "mp3", "quality": "nq",
                            "bitrate": items[index]["bitrateInKbps"] ?? 0, "source": "download-info"])
            } else { self.legacy(items, index: index + 1, completion: completion) }
        }
    }

    static func directMP3(_ xml: Data) -> URL? {
        let values = DownloadXML()
        let parser = XMLParser(data: xml)
        parser.shouldResolveExternalEntities = false
        parser.delegate = values
        guard parser.parse(), let host = values.fields["host"], let path = values.fields["path"],
              let ts = values.fields["ts"], let salt = values.fields["s"],
              path.hasPrefix("/"), !ts.isEmpty, ts.utf8.allSatisfy({ (48...57).contains($0) }),
              let base = mediaURL("https://" + host), base.path.isEmpty, base.query == nil, base.fragment == nil else { return nil }
        let message = "XGRlBW9FXlekgbPrRHuSiA" + path.dropFirst() + salt
        let sign = Insecure.MD5.hash(data: Data(message.utf8)).map { String(format: "%02x", $0) }.joined()
        return mediaURL("https://\(host)/get-mp3/\(sign)/\(ts)\(path)")
    }

    private func modern(_ id: String, token: String, index: Int, lastError: String, completion: @escaping ([String: Any]) -> Void) {
        let formats = [("lossless", "mp3"), ("nq", "mp3"), ("nq", "aac-mp4,he-aac-mp4")]
        guard index < formats.count else { completion(["ok": false, "error": "Аудио недоступно: " + lastError]); return }
        let (quality, codecs) = formats[index], ts = String(Int(Date().timeIntervalSince1970))
        let message = ts + id + quality + codecs.replacingOccurrences(of: ",", with: "") + "raw"
        let key = SymmetricKey(data: Data("kzqU4XhfCaY6B6JTHODeq5".utf8))
        let digest = HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: key)
        let sign = Data(digest).base64EncodedString().replacingOccurrences(of: "=", with: "")
        let url = Self.queryURL("https://api.music.yandex.net/get-file-info", [
            URLQueryItem(name: "ts", value: ts), URLQueryItem(name: "trackId", value: id),
            URLQueryItem(name: "quality", value: quality), URLQueryItem(name: "codecs", value: codecs),
            URLQueryItem(name: "transports", value: "raw"), URLQueryItem(name: "sign", value: sign)])
        fetch(url, token: token) { data, status, error in
            if status == 401 { completion(["ok": false, "status": 401, "error": "Яндекс отклонил токен (HTTP 401)"]); return }
            let object = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let result = object?["result"] as? [String: Any]
            let info = result?["downloadInfo"] as? [String: Any]
            let text = (info?["url"] as? String) ?? (info?["urls"] as? [String])?.first ?? ""
            let codec = info?["codec"] as? String ?? ""
            if error == nil, (200..<300).contains(status), let url = Self.mediaURL(text),
               ["mp3", "aac-mp4", "he-aac-mp4"].contains(codec),
               (info?["transport"] as? String ?? "raw") == "raw",
               (info?["key"] as? String ?? "").isEmpty {
                completion(["ok": true, "status": status, "url": url.absoluteString, "codec": codec, "quality": quality, "source": "file-info"])
            } else {
                let detail = self.failure(data, status, error, endpoint: "get-file-info")
                self.modern(id, token: token, index: index + 1, lastError: detail, completion: completion)
            }
        }
    }

    private func failure(_ data: Data?, _ status: Int, _ error: Error?, endpoint: String) -> String {
        if let error = error { return error.localizedDescription }
        let root = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let message = (root?["error"] as? [String: Any])?["message"] as? String
        if let message = message { return endpoint + " HTTP \(status): " + String(message.prefix(160)) }
        return endpoint + " HTTP \(status)" + ((200..<300).contains(status) ? ": нет совместимой ссылки на полный трек" : "")
    }
}

private final class DownloadXML: NSObject, XMLParserDelegate {
    var fields: [String: String] = [:]
    private var element = ""
    func parser(_ parser: XMLParser, didStartElement elementName: String, namespaceURI: String?, qualifiedName qName: String?, attributes attributeDict: [String: String] = [:]) {
        element = elementName
        if ["host", "path", "ts", "s"].contains(element) { fields[element] = "" }
    }
    func parser(_ parser: XMLParser, foundCharacters string: String) {
        if fields[element] != nil { fields[element, default: ""] += string }
    }
    func parser(_ parser: XMLParser, didEndElement elementName: String, namespaceURI: String?, qualifiedName qName: String?) { element = "" }
}
