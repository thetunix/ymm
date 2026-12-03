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
            if case .cancelled = state { self?.connections.removeValue(forKey: id) }
            if case .failed = state { connection?.cancel() }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 15) { [weak connection] in connection?.cancel() }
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
