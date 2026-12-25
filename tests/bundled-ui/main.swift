import Foundation
import Network

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
// Exercise the real relay path with deterministic bytes delivered by URLProtocol.
// This fixture never contacts a CDN or downloads music.
final class SyntheticAudioProtocol: URLProtocol {
    static let payload = Data((0..<393216).map { UInt8($0 % 251) })
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "fixture.yandex.net" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        var body = Self.payload
        var code = 200
        var headers = ["Content-Type": "audio/wav", "Content-Length": String(body.count)]
        if url.path == "/partial" {
            code = 206; body = body.subdata(in: 20000..<76001)
            headers["Content-Length"] = String(body.count)
            headers["Content-Range"] = "bytes 20000-76000/\(Self.payload.count)"
        } else if url.path == "/large" {
            headers["Content-Length"] = String(101 * 1024 * 1024)
            body = Data()
        } else if url.path == "/bad" {
            code = 403; headers["Content-Length"] = "0"; body = Data()
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: headers)!, cacheStoragePolicy: .notAllowed)
        if request.httpMethod != "HEAD" {
            for offset in stride(from: 0, to: body.count, by: 17003) {
                client?.urlProtocol(self, didLoad: body.subdata(in: offset..<min(body.count, offset + 17003)))
            }
        }
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
let audioConfig = URLSessionConfiguration.ephemeral
audioConfig.protocolClasses = [SyntheticAudioProtocol.self]
let ui = BundledUI(root: root, audioConfiguration: audioConfig)
func check(_ value: Bool, _ message: String) {
    if !value { fputs("FAIL: \(message)\n", stderr); exit(1) }
}
func request(_ path: String, method: String = "GET", host: String? = nil, range: String? = nil) -> (Int, Data, HTTPURLResponse?) {
    var request = URLRequest(url: URL(string: path, relativeTo: BundledUI.origin)!)
    request.httpMethod = method
    request.timeoutInterval = 5
    if let host = host { request.setValue(host, forHTTPHeaderField: "Host") }
    if let range = range { request.setValue(range, forHTTPHeaderField: "Range") }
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
func register(_ path: String) -> String {
    let done = DispatchSemaphore(value: 0)
    var result: String?
    ui.registerAudio(URL(string: "https://fixture.yandex.net" + path)!) { url in
        result = url; done.signal()
    }
    check(done.wait(timeout: .now() + 8) == .success && result != nil, "audio registration")
    return URL(string: result!)!.path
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
            let path = register("/full")
            let payload = SyntheticAudioProtocol.payload
            let full = request(path)
            check(full.0 == 200 && full.1 == payload, "relay full body")
            let audioHead = request(path, method: "HEAD")
            check(audioHead.0 == 200 && audioHead.1.isEmpty && audioHead.2?.value(forHTTPHeaderField: "Content-Length") == String(payload.count), "relay HEAD")
            let probe = request(path, range: "bytes=0-1")
            check(probe.0 == 206 && probe.1 == payload.prefix(2) && probe.2?.value(forHTTPHeaderField: "Content-Range") == "bytes 0-1/\(payload.count)", "initial range probe")
            let cross = request(path, range: "bytes=20000-76000")
            check(cross.0 == 206 && cross.1 == payload.subdata(in: 20000..<76001), "cross-chunk range when upstream ignores Range")
            let suffix = request(path, range: "bytes=-31")
            check(suffix.0 == 206 && suffix.1 == payload.suffix(31), "suffix range")
            let tail = request(path, range: "bytes=390000-")
            check(tail.0 == 206 && tail.1 == payload.suffix(payload.count - 390000), "open-ended range")
            let missing = request(path, range: "bytes=999999-")
            check(missing.0 == 416 && missing.1.isEmpty && missing.2?.value(forHTTPHeaderField: "Content-Range") == "bytes */\(payload.count)", "out-of-bounds range")
            let partial = request(register("/partial"), range: "bytes=20000-76000")
            check(partial.0 == 206 && partial.1 == cross.1 && partial.2?.value(forHTTPHeaderField: "Content-Range") == "bytes 20000-76000/\(payload.count)", "upstream 206 preserved")
            check(request(path, range: "bytes=0-1,3-4").0 == 400, "reject multipart range")
            check(request(register("/large")).0 == 502, "reject oversized remote payload")
            check(request(register("/bad")).0 == 502, "reject unsupported upstream status")
            print("Native audio relay synthetic integration: PASS (full, HEAD, probe, cross-chunk, suffix, open-ended, 416, upstream 206, invalid range, oversized, bad status)")
            print("Bundled UI HTTP integration: PASS (HTML, JS, CSS, fonts, shader, HEAD, routes, host and traversal)")
            exit(0)
        }
    }
}
DispatchQueue.global().asyncAfter(deadline: .now() + 60) { fputs("FAIL: overall timeout\n", stderr); exit(1) }
dispatchMain()
