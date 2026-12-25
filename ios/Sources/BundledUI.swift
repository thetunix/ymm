import Foundation
import Network

/// Serves bundle resources and registered audio streams to WebKit on this device.
/// A stable loopback origin
/// preserves IndexedDB/localStorage and supports root-relative asset paths.
final class BundledUI {
    static let origin = URL(string: "http://127.0.0.1:18739")!
    private let root: URL
    private let queue = DispatchQueue(label: "com.ymm.music.bundled-ui")
    private var listener: NWListener?
    private var connections: [UUID: NWConnection] = [:]

    private var audioURLs: [String: (URL, Date)] = [:]
    private var audioTransfers: [ObjectIdentifier: AudioTransfer] = [:]
    private var audioTasks: [Int: AudioTransfer] = [:]
    private let audioConfiguration: URLSessionConfiguration

    static func isAlternativeAudio(_ url: URL) -> Bool {
        guard url.scheme == "https", url.host == "raw.githubusercontent.com", url.user == nil,
              url.password == nil, url.port == nil, url.query == nil, url.fragment == nil else { return false }
        let pattern = #"^/(Hazzz895/FckCensorData|fcensor-data/FkCensorData_(0[1-9]|[1-9][0-9])|(artikl95-source|d1343243423234|kotzillac)/FckCensorData|S4YN3X/FkCensorData|seuyh/FckCensorDataAdditional|thetunix/FkCensorDataYMM)/(refs/heads/)?main/tracks/u?[0-9]{1,20}$"#
        return url.path.range(of: pattern, options: .regularExpression) != nil
    }

    func registerAudio(_ url: URL, completion: @escaping (String?) -> Void) {
        queue.async {
            guard AudioRedirects.allowed(url) else { completion(nil); return }
            self.audioURLs = self.audioURLs.filter { Date().timeIntervalSince($0.value.1) < 3600 }
            if self.audioURLs.count >= 128, let oldest = self.audioURLs.min(by: { $0.value.1 < $1.value.1 }) {
                self.audioURLs.removeValue(forKey: oldest.key)
            }
            let key = UUID().uuidString.lowercased()
            self.audioURLs[key] = (url, Date())
            completion(Self.origin.absoluteString + "/audio/" + key)
        }
    }

    private final class AudioRedirects: NSObject, URLSessionDataDelegate {
        weak var owner: BundledUI?
        init(owner: BundledUI) { self.owner = owner }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            completionHandler(owner?.audioTasks[dataTask.taskIdentifier]?.receive(response) == true ? .allow : .cancel)
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            owner?.audioTasks[dataTask.taskIdentifier]?.receive(data)
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            owner?.audioTasks[task.taskIdentifier]?.complete(error)
        }

        static func allowed(_ url: URL) -> Bool {
            guard url.scheme == "https", url.user == nil, url.password == nil, url.port == nil,
                  let host = url.host?.lowercased() else { return false }
            return BundledUI.isAlternativeAudio(url) || host.hasSuffix(".yandex.net") || host.hasSuffix(".yandex.ru")
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(request.url.map(Self.allowed) == true ? request : nil)
        }
    }

    // Delegate callbacks and NWConnection callbacks share a serial queue, so transfer state,
    // suspension and cancellation cannot race each other.
    private lazy var audioSession: URLSession = {
        let operations = OperationQueue()
        operations.maxConcurrentOperationCount = 1
        operations.underlyingQueue = queue
        return URLSession(configuration: audioConfiguration, delegate: AudioRedirects(owner: self), delegateQueue: operations)
    }()

    init(root: URL, audioConfiguration: URLSessionConfiguration = .ephemeral) {
        self.root = root.resolvingSymlinksInPath().standardizedFileURL
        self.audioConfiguration = audioConfiguration
    }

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
            if case .cancelled = state {
                self?.connections.removeValue(forKey: id)
                if let connection = connection,
                   let transfer = self?.audioTransfers.removeValue(forKey: ObjectIdentifier(connection)) {
                    self?.audioTasks.removeValue(forKey: transfer.task.taskIdentifier)
                    transfer.cancel()
                }
            }
            if case .failed = state { connection?.cancel() }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 15) { [weak self, weak connection] in
            if let connection = connection, self?.audioTransfers[ObjectIdentifier(connection)] == nil { connection.cancel() }
        }
        receive(connection, bytes: Data())
    }

    private func receive(_ connection: NWConnection, bytes: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, ended, error in
            guard let self = self else { connection.cancel(); return }
            var bytes = bytes
            if let data = data { bytes.append(data) }
            guard bytes.count <= 16384 else { self.send(connection, status: 431); return }
            if bytes.range(of: Data("\r\n\r\n".utf8)) != nil {
                self.respond(connection, bytes: bytes)
            } else if ended || error != nil { connection.cancel() }
            else { self.receive(connection, bytes: bytes) }
        }
    }

    private func respond(_ connection: NWConnection, bytes: Data) {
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
        if path.hasPrefix("/audio/") {
            guard let (remote, issued) = audioURLs[String(path.dropFirst(7))],
                  Date().timeIntervalSince(issued) < 3600 else { send(connection, status: 404); return }
            let range = lines.first { $0.lowercased().hasPrefix("range:") }?.dropFirst(6).trimmingCharacters(in: .whitespaces)
            serveAudio(connection, remote: remote, method: method, range: range)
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

    private func serveAudio(_ connection: NWConnection, remote: URL, method: String, range: String?) {
        guard audioTransfers.count < 8 else { send(connection, status: 503); return }
        var request = URLRequest(url: remote, timeoutInterval: 20)
        request.httpMethod = method
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if let range = range {
            guard range.range(of: #"^bytes=([0-9]{1,10}-[0-9]{0,10}|-[0-9]{1,10})$"#, options: .regularExpression) != nil
            else { send(connection, status: 400); return }
            request.setValue(range, forHTTPHeaderField: "Range")
        }
        let task = audioSession.dataTask(with: request)
        let transfer = AudioTransfer(task: task, connection: connection, method: method, range: range)
        audioTransfers[ObjectIdentifier(connection)] = transfer
        audioTasks[task.taskIdentifier] = transfer
        task.resume()
    }

    // URLSession.AsyncBytes exposes bytes individually. DataDelegate supplies whole buffers,
    // including the portions to discard when a CDN ignores Range. Keep a single loopback
    // send outstanding; suspend the upstream task at a high watermark and resume below it.
    private final class AudioTransfer {
        private static let limit = 100 * 1024 * 1024
        private static let chunkSize = 32768
        private static let highWatermark = 256 * 1024
        private static let lowWatermark = 128 * 1024
        private static let hardLimit = 4 * 1024 * 1024
        let task: URLSessionDataTask
        private let connection: NWConnection
        private let method: String
        private let range: String?
        private var count: Int?
        private var skip = 0, delivered = 0
        private var pending: [Data] = []
        private var pendingBytes = 0
        private var inFlight = false, suspended = false, finished = false, closed = false
        private var responseReceived = false

        init(task: URLSessionDataTask, connection: NWConnection, method: String, range: String?) {
            self.task = task
            self.connection = connection
            self.method = method
            self.range = range
        }

        func receive(_ response: URLResponse) -> Bool {
            guard !closed, !responseReceived else { return false }
            guard let http = response as? HTTPURLResponse, [200, 206, 416].contains(http.statusCode) else {
                reject(); return false
            }
            let fullLength = http.value(forHTTPHeaderField: "Content-Length").flatMap(Int.init)
            guard fullLength.map({ (0...Self.limit).contains($0) }) != false else { reject(); return false }
            responseReceived = true
            count = fullLength
            var code = http.statusCode
            var contentRange = http.value(forHTTPHeaderField: "Content-Range")
            // Some CDNs return the whole object for WebKit's initial bytes=0-1 probe.
            if code == 200, let range = range, let total = fullLength {
                let ends = range.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
                let first = ends[0].isEmpty ? max(0, total - (Int(ends[1]) ?? 0)) : (Int(ends[0]) ?? total)
                let last = ends[0].isEmpty ? total - 1 : min(total - 1, Int(ends[1]) ?? (total - 1))
                if first > last {
                    code = 416; count = 0; contentRange = "bytes */\(total)"
                } else {
                    code = 206; skip = first; count = last - first + 1
                    contentRange = "bytes \(first)-\(last)/\(total)"
                }
            }
            let status = code == 206 ? "206 Partial Content" : code == 416 ? "416 Range Not Satisfiable" : "200 OK"
            let type = http.mimeType?.hasPrefix("audio/") == true ? http.mimeType! : "audio/mpeg"
            var header = "HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\n"
            if let count = count { header += "Content-Length: \(count)\r\n" }
            if let contentRange = contentRange { header += "Content-Range: \(contentRange)\r\n" }
            header += "Accept-Ranges: bytes\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
            enqueue(Data(header.utf8))
            let needsBody = method != "HEAD" && count != 0
            if !needsBody { finished = true; drain() }
            return needsBody
        }

        func receive(_ data: Data) {
            guard responseReceived, !finished, !closed else { return }
            let skipped = min(skip, data.count)
            skip -= skipped
            let length = min(data.count - skipped, min(count ?? Self.limit, Self.limit) - delivered)
            guard length >= 0 else { cancel(); return }
            if length > 0 {
                // URLSession may have already queued some delegate callbacks when suspended.
                // Never retain an unbounded amount of data from a fast or broken upstream.
                guard length <= Self.hardLimit - pendingBytes else { cancel(); return }
                var offset = skipped
                let end = offset + length
                while offset < end {
                    let next = min(offset + Self.chunkSize, end)
                    enqueue(data.subdata(in: (data.startIndex + offset)..<(data.startIndex + next)))
                    offset = next
                }
                delivered += length
            }
            if delivered == count || delivered >= Self.limit {
                finished = true
                task.cancel()
            } else if pendingBytes >= Self.highWatermark && !suspended {
                suspended = true
                task.suspend()
            }
            drain()
        }

        func complete(_: Error?) {
            guard !closed, !finished else { return }
            if !responseReceived { reject(); return }
            // A short body retains its published Content-Length so WebKit observes a failed
            // transfer instead of treating a truncated stream as successful.
            finished = true
            drain()
        }

        func cancel() {
            guard !closed else { return }
            closed = true
            pending.removeAll(); pendingBytes = 0
            task.cancel()
            connection.cancel()
        }

        private func reject() {
            guard !closed, !finished else { return }
            finished = true
            enqueue(Data("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".utf8))
            drain()
        }

        private func enqueue(_ data: Data) {
            pending.append(data)
            pendingBytes += data.count
            drain()
        }

        private func drain() {
            guard !closed, !inFlight else { return }
            if pending.isEmpty {
                if finished { cancel() }
                else if suspended { suspended = false; task.resume() }
                return
            }
            let data = pending.removeFirst()
            pendingBytes -= data.count
            inFlight = true
            connection.send(content: data, completion: .contentProcessed { [weak self] error in
                guard let self = self, !self.closed else { return }
                self.inFlight = false
                if error != nil { self.cancel(); return }
                if self.suspended && !self.finished && self.pendingBytes < Self.lowWatermark {
                    self.suspended = false
                    self.task.resume()
                }
                self.drain()
            })
        }
    }

    private func send(_ connection: NWConnection, status: Int, data: Data = Data(), mime: String = "text/plain", head: Bool = false) {
        let reason = [200:"OK",400:"Bad Request",403:"Forbidden",404:"Not Found",405:"Method Not Allowed",431:"Request Header Fields Too Large"][status] ?? "Error"
        let header = "HTTP/1.1 \(status) \(reason)\r\nContent-Type: \(mime)\r\nContent-Length: \(data.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
        var response = Data(header.utf8)
        if !head { response.append(data) }
        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
    }
}
