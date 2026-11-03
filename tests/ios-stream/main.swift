import Foundation

func check(_ condition: Bool, _ message: String) {
    if !condition { fputs("FAIL: \(message)\n", stderr); exit(1) }
}
func json(_ value: Any) -> Data { try! JSONSerialization.data(withJSONObject: value) }
func http(_ request: URLRequest, _ status: Int) -> HTTPURLResponse {
    HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [:])!
}
let xml = Data("<download-info><host>cdn.yandex.net</host><path>/123/track.mp3</path><ts>1700000000</ts><s>fixture</s></download-info>".utf8)
check(YandexStreamResolver.directMP3(xml)?.absoluteString == "https://cdn.yandex.net/get-mp3/1bc0c6ef4e88c82002f2250a8276e84d/1700000000/123/track.mp3", "legacy XML signing")
check(YandexStreamResolver.directMP3(Data("<download-info><host>evil.invalid</host><path>/x</path><ts>1</ts><s>s</s></download-info>".utf8)) == nil, "reject unrelated CDN host")
let signed = YandexStreamResolver.queryURL("https://api.music.yandex.net/get-file-info", [URLQueryItem(name: "sign", value: "a+b/c=")])
check(signed.absoluteString.contains("%2B"), "literal Base64 plus must be percent-encoded")
check(URLComponents(url: signed, resolvingAgainstBaseURL: false)?.queryItems?.first?.value == "a+b/c=", "signature round trip")

var calls = 0, finished = false
let legacy = YandexStreamResolver { request, done in
    calls += 1
    if request.url!.host == "api.music.yandex.net" {
        check(request.value(forHTTPHeaderField: "Authorization") == "OAuth fixture-token", "API authorization")
        done(json(["result": [
            ["codec": "mp3", "bitrateInKbps": 320, "preview": true, "downloadInfoUrl": "https://cdn.yandex.net/preview"],
            ["codec": "mp3", "bitrateInKbps": 320, "preview": false, "downloadInfoUrl": "https://cdn.yandex.net/full"]
        ]]), http(request, 200), nil)
    } else {
        check(request.url!.path == "/full", "never select preview")
        check(request.value(forHTTPHeaderField: "Authorization") == nil, "do not send token to CDN")
        done(xml, http(request, 200), nil)
    }
}
legacy.resolve(trackID: "123", token: "fixture-token") { r in
    check(r["ok"] as? Bool == true && r["codec"] as? String == "mp3", "legacy resolution")
    finished = true
}
check(finished && calls == 2, "legacy request lifecycle")

calls = 0; finished = false
let fallback = YandexStreamResolver { request, done in
    calls += 1
    if request.url!.path.contains("download-info") { done(json(["error": ["message": "unavailable"]]), http(request, 403), nil) }
    else {
        check(URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!.contains { $0.name == "codecs" && $0.value == "mp3" }, "request explicit compatible codec")
        done(json(["result": ["downloadInfo": ["url": "https://cdn.yandex.net/full.mp3", "codec": "mp3", "transport": "raw"]]]), http(request, 200), nil)
    }
}
fallback.resolve(trackID: "123", token: "fixture-token") { r in
    check(r["ok"] as? Bool == true && r["source"] as? String == "file-info", "modern fallback")
    finished = true
}
check(finished && calls == 2, "bounded fallback")

let denied = YandexStreamResolver { request, done in done(json(["error": ["message": "subscription required"]]), http(request, 403), nil) }
denied.resolve(trackID: "123", token: "fixture-token") { r in
    check(r["ok"] as? Bool == false, "error result")
    check((r["error"] as? String ?? "").contains("HTTP 403"), "preserve real HTTP status")
    check((r["error"] as? String ?? "").contains("subscription required"), "preserve upstream reason")
}
calls = 0
let unauthorized = YandexStreamResolver { request, done in calls += 1; done(Data(), http(request, 401), nil) }
unauthorized.resolve(trackID: "123", token: "fixture-token") { r in check(r["status"] as? Int == 401, "authentication error") }
check(calls == 1, "do not retry an invalid token")
unauthorized.resolve(trackID: "123:456", token: "fixture-token") { r in check(r["ok"] as? Bool == false, "invalid ID") }
check(calls == 1, "invalid ID cannot reach network")
print("iOS stream regression: PASS (MP3 XML, signature encoding, preview rejection, host validation, token isolation, fallback and errors)")
