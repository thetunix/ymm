import Foundation
import Network

/// Serves only immutable bundle resources to WebKit on this device. No backend,
/// credentials, uploads or API requests are handled here. A stable loopback origin
/// preserves IndexedDB/localStorage and supports root-relative asset paths.
final class BundledUI {
    static let origin = URL(string: "http://127.0.0.1:18739")!
    private let root: URL
    private let queue = DispatchQueue(label: "com.ymm.music.bundled-ui")
    private var listener: NWListener?
    private var connections: [UUID: NWConnection] = [:]
    private var mediaConnections: Set<UUID> = []
    private static let mediaLock = NSLock()
    private static var mediaURLs: [String: URL] = [:]
    private static var mediaOrder: [String] = []

    // Capabilities are short, unpredictable and scoped to this loopback origin.
    static func allowedMediaURL(_ url: URL) -> Bool {
        guard url.scheme == "https", url.user == nil, url.password == nil, url.port == nil,
              let host = url.host?.lowercased() else { return false }
        if host.hasSuffix(".yandex.net") || host.hasSuffix(".yandex.ru") { return true }
        guard host == "raw.githubusercontent.com", url.query == nil, url.fragment == nil else { return false }
        let pattern = #"^/(Hazzz895/FckCensorData|fcensor-data/FkCensorData_(0[1-9]|[1-9][0-9])|artikl95-source/FckCensorData|d1343243423234/FckCensorData|kotzillac/FckCensorData|S4YN3X/FkCensorData|seuyh/FckCensorDataAdditional)/(refs/heads/)?main/tracks/[0-9]{1,20}$"#
        return url.path.range(of: pattern, options: .regularExpression) != nil
    }

    static func registerMedia(_ url: URL) -> URL? {
        guard allowedMediaURL(url) else { return nil }
        mediaLock.lock()
        defer { mediaLock.unlock() }
        let key = UUID().uuidString.lowercased()
        mediaURLs[key] = url
        mediaOrder.append(key)
        while mediaOrder.count > 256 { mediaURLs.removeValue(forKey: mediaOrder.removeFirst()) }
        return origin.appendingPathComponent("media").appendingPathComponent(key)
    }

    private static func mediaSource(_ key: String) -> URL? {
        mediaLock.lock()
        defer { mediaLock.unlock() }
        return mediaURLs[key]
    }

    init(root: URL) { self.root = root.resolvingSymlinksInPath().standardizedFileURL }

    func start(completion: @escaping (Result<URL, Error>) -> Void) {
        queue.async {
            guard self.listener == nil else { return }
            do {
                let parameters = NWParameters.tcp
                // Never listen on Wi-Fi, cellular or other devices' interfaces.
                parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 18739)
                let listener = try NWListener(using: parameters)
                self.listener = listener
                var completed = false
                listener.stateUpdateHandler = { state in
                    switch state {
                    case .ready:
                        guard !completed else { return }; completed = true
                        DispatchQueue.main.async { completion(.success(Self.origin)) }
                    case .failed(let error):
                        listener.cancel(); self.listener = nil
                        guard !completed else { return }; completed = true
                        DispatchQueue.main.async { completion(.failure(error)) }
                    default: break
                    }
                }
                listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
                listener.start(queue: self.queue)
            } catch { DispatchQueue.main.async { completion(.failure(error)) } }
        }
    }

    private func accept(_ connection: NWConnection) {
        let id = UUID()
        connections[id] = connection
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            if case .cancelled = state { self?.connections.removeValue(forKey: id); self?.mediaConnections.remove(id) }
            if case .failed = state { connection?.cancel() }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 15) { [weak self, weak connection] in
            if self?.mediaConnections.contains(id) != true { connection?.cancel() }
        }
        receive(connection, id: id, bytes: Data())
    }

    private func receive(_ connection: NWConnection, id: UUID, bytes: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, ended, error in
            guard let self = self else { connection.cancel(); return }
            var bytes = bytes
            if let data = data { bytes.append(data) }
            guard bytes.count <= 16384 else { self.send(connection, status: 431); return }
            if bytes.range(of: Data("\r\n\r\n".utf8)) != nil {
                self.respond(connection, id: id, bytes: bytes)
            } else if ended || error != nil { connection.cancel() }
            else { self.receive(connection, id: id, bytes: bytes) }
        }
    }

    private func respond(_ connection: NWConnection, id: UUID, bytes: Data) {
        guard let header = String(data: bytes, encoding: .utf8) else { send(connection, status: 400); return }
        let lines = header.components(separatedBy: "\r\n")
        let request = (lines.first ?? "").split(separator: " ")
        guard request.count == 3, request[2] == "HTTP/1.1" else { send(connection, status: 400); return }
        let method = String(request[0])
        guard method == "GET" || method == "HEAD" else { send(connection, status: 405); return }
        // Reject requests addressed to another hostname (including DNS rebinding).
        let hosts = lines.dropFirst().filter { $0.lowercased().hasPrefix("host:") }
        guard hosts.count == 1,
              hosts[0].dropFirst(5).trimmingCharacters(in: .whitespaces) == "127.0.0.1:18739" else {
            send(connection, status: 403); return
        }
        let raw = String(request[1]).split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)[0]
        guard let path = String(raw).removingPercentEncoding, path.hasPrefix("/"),
              !path.contains("\\"), !path.contains("\0"), !path.contains("%"),
              !path.split(separator: "/").contains("..") else { send(connection, status: 403); return }
        if path.hasPrefix("/media/") {
            guard mediaConnections.count < 6,
                  let remote = Self.mediaSource(String(path.dropFirst("/media/".count))) else {
                send(connection, status: 404); return
            }
            let ranges = lines.dropFirst().filter { $0.lowercased().hasPrefix("range:") }
            guard ranges.count <= 1 else { send(connection, status: 400); return }
            let range = ranges.first.map { String($0.dropFirst(6)).trimmingCharacters(in: .whitespaces) }
            if let range = range, range.range(of: #"^bytes=([0-9]{1,18}-[0-9]{0,18}|-[0-9]{1,18})$"#, options: .regularExpression) == nil {
                send(connection, status: 400); return
            }
            mediaConnections.insert(id)
            MediaRelay.start(connection: connection, url: remote, method: method, range: range)
            return
        }
        if path.hasPrefix("/api/") { send(connection, status: 404); return }
        let name = ["/", "/index.html"].contains(path) ? "app.html" : path == "/login" ? "login.html" : String(path.dropFirst())
        let file = root.appendingPathComponent(name).resolvingSymlinksInPath().standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { send(connection, status: 403); return }
        guard let data = try? Data(contentsOf: file, options: .mappedIfSafe) else { send(connection, status: 404); return }
        let mime = ["html":"text/html; charset=utf-8", "js":"application/javascript; charset=utf-8",
                    "css":"text/css; charset=utf-8", "json":"application/json; charset=utf-8",
                    "svg":"image/svg+xml", "png":"image/png", "jpg":"image/jpeg", "jpeg":"image/jpeg",
                    "webp":"image/webp", "gif":"image/gif", "ico":"image/x-icon", "woff2":"font/woff2",
                    "woff":"font/woff", "ttf":"font/ttf", "wasm":"application/wasm"]
        send(connection, status: 200, data: data, mime: mime[file.pathExtension.lowercased()] ?? "application/octet-stream", head: method == "HEAD")
    }

    private func send(_ connection: NWConnection, status: Int, data: Data = Data(), mime: String = "text/plain", head: Bool = false) {
        let reason = [200:"OK",400:"Bad Request",403:"Forbidden",404:"Not Found",405:"Method Not Allowed",431:"Request Header Fields Too Large"][status] ?? "Error"
        let header = "HTTP/1.1 \(status) \(reason)\r\nContent-Type: \(mime)\r\nContent-Length: \(data.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
        var response = Data(header.utf8)
        if !head { response.append(data) }
        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
    }
}


/// Forward only the registered media stream and its range headers. No OAuth,
/// cookies, disk caching or whole-track Data buffers are used.
private final class MediaRelay: NSObject, URLSessionDataDelegate {
    private let connection: NWConnection
    private let source: URL
    private var sentHeader = false
    private var session: URLSession?
    private init(connection: NWConnection, source: URL) {
        self.connection = connection
        self.source = source
    }

    static func start(connection: NWConnection, url: URL, method: String, range: String?) {
        let relay = MediaRelay(connection: connection, source: url)
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 25
        config.timeoutIntervalForResource = 600
        let callbacks = OperationQueue()
        callbacks.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: config, delegate: relay, delegateQueue: callbacks)
        relay.session = session
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if let range = range { request.setValue(range, forHTTPHeaderField: "Range") }
        session.dataTask(with: request).resume()
    }

    // Backpressure: don't queue more response data until the previous chunk
    // has been handed off to the TCP connection. The delegate queue is separate
    // from BundledUI's NWConnection queue.
    private func write(_ data: Data) -> Bool {
        let done = DispatchSemaphore(value: 0)
        var success = false
        connection.send(content: data, completion: .contentProcessed { error in
            success = error == nil
            done.signal()
        })
        return done.wait(timeout: .now() + 15) == .success && success
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        guard let next = request.url, BundledUI.allowedMediaURL(next) else { completionHandler(nil); return }
        var safe = request
        safe.setValue(nil, forHTTPHeaderField: "Authorization")
        safe.setValue(nil, forHTTPHeaderField: "Cookie")
        completionHandler(safe)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask,
                    didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let http = response as? HTTPURLResponse, [200, 206, 416].contains(http.statusCode) else {
            completionHandler(.cancel); return
        }
        let reason = http.statusCode == 206 ? "Partial Content" : http.statusCode == 416 ? "Range Not Satisfiable" : "OK"
        var header = "HTTP/1.1 \(http.statusCode) \(reason)\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
        let reported = http.mimeType?.lowercased() ?? ""
        let mime = source.host == "raw.githubusercontent.com" ? "audio/mpeg" : (reported.hasPrefix("audio/") || reported == "video/mp4" ? reported : "audio/mpeg")
        // Never expose upstream HTML or executable content under the WebUI origin.
        header += "Content-Type: \(mime)\r\n"
        for key in ["Content-Length", "Content-Range", "Accept-Ranges"] {
            if let value = http.value(forHTTPHeaderField: key), !value.contains("\r"), !value.contains("\n") {
                header += "\(key): \(value)\r\n"
            }
        }
        sentHeader = true
        completionHandler(write(Data((header + "\r\n").utf8)) ? .allow : .cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if !write(data) { dataTask.cancel() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if !sentHeader {
            _ = write(Data("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8))
        }
        connection.cancel()
        session.finishTasksAndInvalidate()
        self.session = nil
    }
}
