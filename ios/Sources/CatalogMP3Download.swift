import Foundation

/// The external catalogue stores MP3 bytes under extensionless URLs. Give
/// AVFoundation a real, validated .mp3 file, not an ambiguous remote resource.
/// Only the current/next item is cached; no conversion or permanent library.
final class CatalogMP3Download: NSObject, URLSessionDownloadDelegate {
    static let maxBytes: Int64 = 32 * 1024 * 1024
    private let destination: URL
    private let completion: (URL?, String) -> Void
    private var task: URLSessionDownloadTask?
    private var result: (URL?, String)?

    init(destination: URL, completion: @escaping (URL?, String) -> Void) {
        self.destination = destination
        self.completion = completion
    }

    func start(_ url: URL) {
        guard url.host == "raw.githubusercontent.com", BundledUI.allowedMediaURL(url) else {
            completion(nil, "invalid-catalog-url"); return
        }
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 35
        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("audio/mpeg, application/octet-stream", forHTTPHeaderField: "Accept")
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let download = session.downloadTask(with: request)
        task = download
        download.resume()
    }

    func cancel() { task?.cancel() }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard let url = request.url, url.host == "raw.githubusercontent.com",
              BundledUI.allowedMediaURL(url) else { completionHandler(nil); return }
        var clean = request
        clean.setValue(nil, forHTTPHeaderField: "Authorization")
        clean.setValue(nil, forHTTPHeaderField: "Cookie")
        completionHandler(clean)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didWriteData bytesWritten: Int64, totalBytesWritten: Int64,
                    totalBytesExpectedToWrite: Int64) {
        if totalBytesWritten > Self.maxBytes || totalBytesExpectedToWrite > Self.maxBytes {
            result = (nil, "catalog-too-large")
            downloadTask.cancel()
        }
    }

    /// Check the real MPEG Layer III frame after ID3v2 (large embedded artwork
    /// is common). Do not trust the extension, MIME, or an HTML/LFS response.
    static func isMP3(_ url: URL) -> Bool {
        guard let file = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? file.close() }
        do {
            guard let first = try file.read(upToCount: 10), first.count >= 4 else { return false }
            let h = [UInt8](first)
            var offset: UInt64 = 0
            if h.count >= 10 && Array(h.prefix(3)) == [0x49, 0x44, 0x33] {
                guard h[6...9].allSatisfy({ $0 < 128 }) else { return false }
                let size = (UInt64(h[6]) << 21) | (UInt64(h[7]) << 14) | (UInt64(h[8]) << 7) | UInt64(h[9])
                offset = 10 + size + ((h[3] == 4 && (h[5] & 0x10) != 0) ? 10 : 0)
                guard offset < UInt64(maxBytes) else { return false }
            }
            try file.seek(toOffset: offset)
            guard let chunk = try file.read(upToCount: 4096), chunk.count >= 4 else { return false }
            let b = [UInt8](chunk)
            for i in 0...(b.count - 4) {
                let bitrate = b[i+2] >> 4
                if b[i] == 0xff && (b[i+1] & 0xe0) == 0xe0 &&
                    ((b[i+1] >> 3) & 3) != 1 && ((b[i+1] >> 1) & 3) == 1 &&
                    bitrate > 0 && bitrate < 15 && ((b[i+2] >> 2) & 3) != 3 {
                    return true
                }
            }
        } catch { return false }
        return false
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard result == nil else { return }
        guard let response = downloadTask.response as? HTTPURLResponse, response.statusCode == 200 else {
            result = (nil, "HTTP-" + String((downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0)); return
        }
        do {
            let attrs = try FileManager.default.attributesOfItem(atPath: location.path)
            let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
            guard size > 0, size <= Self.maxBytes else { result = (nil, "catalog-size"); return }
            guard Self.isMP3(location) else { result = (nil, "catalog-not-mp3"); return }
            try FileManager.default.moveItem(at: location, to: destination)
            try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: destination.path)
            result = (destination, "mp3-\(size)")
        } catch {
            result = (nil, "catalog-file-\((error as NSError).code)")
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let r = result ?? (nil, error.map { "network-\(($0 as NSError).code)" } ?? "empty-download")
        if r.0 == nil { try? FileManager.default.removeItem(at: destination) }
        completion(r.0, r.1)
        session.finishTasksAndInvalidate()
    }
}
