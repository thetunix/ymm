import Foundation
import Network

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let ui = BundledUI(root: root)
func check(_ value: Bool, _ message: String) {
    if !value { fputs("FAIL: \(message)\n", stderr); exit(1) }
}
func request(_ path: String, method: String = "GET", host: String? = nil) -> (Int, Data, HTTPURLResponse?) {
    var request = URLRequest(url: URL(string: path, relativeTo: BundledUI.origin)!)
    request.httpMethod = method
    request.timeoutInterval = 5
    if let host = host { request.setValue(host, forHTTPHeaderField: "Host") }
    let done = DispatchSemaphore(value: 0)
    var result = (0, Data(), nil as HTTPURLResponse?)
    URLSession.shared.dataTask(with: request) { data, response, _ in
        let http = response as? HTTPURLResponse
        result = (http?.statusCode ?? 0, data ?? Data(), http)
        done.signal()
    }.resume()
    check(done.wait(timeout: .now() + 8) == .success, "request timed out: \(path)")
    return result
}
ui.start { result in
    switch result {
    case .failure(let error): fputs("FAIL: \(error)\n", stderr); exit(1)
    case .success:
        DispatchQueue.global().async {
            for path in ["/", "/app.html", "/login", "/login.html", "/index.html"] {
                let r = request(path)
                check(r.0 == 200 && String(data: r.1, encoding: .utf8)?.lowercased().contains("<!doctype html>") == true, "HTML missing: \(path)")
                check(r.2?.value(forHTTPHeaderField: "Cache-Control") == "no-store", "stale asset cache")
            }
            // Resolve actual dependencies, rather than accepting a placeholder page.
            for html in ["app.html", "login.html"] {
                let text = try! String(contentsOf: root.appendingPathComponent(html), encoding: .utf8)
                let re = try! NSRegularExpression(pattern: "(?:src|href)=\"(/[^\"]+)\"")
                for m in re.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                    let asset = String(text[Range(m.range(at: 1), in: text)!])
                    check(request(asset).0 == 200, "missing referenced asset: \(asset)")
                }
            }
            for path in ["/js/vendor/liquidglass.js", "/js/vibe-shader.json", "/fonts/YSText-Regular.woff2"] {
                let r = request(path)
                check(r.0 == 200 && !r.1.isEmpty, "missing bundled asset: \(path)")
            }
            let get = request("/js/app.js"), head = request("/js/app.js", method: "HEAD")
            check(head.0 == 200 && head.1.isEmpty && head.2?.value(forHTTPHeaderField: "Content-Length") == String(get.1.count), "HEAD response")
            check(request("/api/me").0 == 404, "resource server must never implement backend APIs")
            check(request("/absent.js").0 == 404, "missing file")
            check(request("/app.html", method: "POST").0 == 405, "read-only resources")
            check(request("/app.html", host: "attacker.invalid:18739").0 == 403, "Host restriction")
            check(request("/%252e%252e/Info.plist").0 == 403, "encoded path traversal")
            check(request("/media/unknown").0 == 404, "unregistered media denied")
            check(BundledUI.registerMedia(URL(string: "https://example.com/audio.mp3")!) == nil, "external arbitrary media denied")
            check(BundledUI.registerMedia(URL(string: "https://raw.githubusercontent.com/unknown/repo/main/tracks/1")!) == nil, "unapproved catalog path denied")
            check(BundledUI.registerMedia(URL(string: "https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/tracks/1?secret=1")!) == nil, "catalog query denied")
            let a = BundledUI.registerMedia(URL(string: "https://audio.yandex.net/get-mp3/test")!)
            let b = BundledUI.registerMedia(URL(string: "https://audio.yandex.net/get-mp3/test")!)
            check(a != nil && b != nil && a != b && a?.host == "127.0.0.1", "opaque scoped capabilities")
            print("Bundled UI HTTP integration: PASS (HTML, JS, CSS, fonts, shader, HEAD, routes, host and traversal)")
            exit(0)
        }
    }
}
DispatchQueue.global().asyncAfter(deadline: .now() + 60) { fputs("FAIL: overall timeout\n", stderr); exit(1) }
dispatchMain()
