import Foundation
import WebKit
import Security

/// Native transport used by the IPA target. It keeps the Yandex token on-device
/// and performs requests outside WKWebView, avoiding CORS and server proxying.
final class DirectAPI: NSObject, WKScriptMessageHandler {
    private let service = "com.ymm.music.direct"
    private let account = "yandex-oauth-token"

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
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
        guard command == "request",
              let urlText = payload["url"] as? String,
              let url = URL(string: urlText),
              ["https"].contains(url.scheme?.lowercased() ?? "") else {
            reply(id: id, value: ["ok": false, "error": "invalid_request"])
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = String(payload["method"] as? String ?? "GET").uppercased()
        request.timeoutInterval = 45
        if let headers = payload["headers"] as? [String: String] {
            for (key, value) in headers { request.setValue(value, forHTTPHeaderField: key) }
        }
        if let token = readToken(), request.value(forHTTPHeaderField: "Authorization") == nil {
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
    static let directAPIReply = Notification.Name("ymm.direct.api.reply")
}
