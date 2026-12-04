import UIKit
import AVFoundation
import MediaPlayer

/// The app process, not WKWebView, owns audio, queue advancement and media controls.
/// There is no silent audio, periodic JS keepalive, or forced process termination.
final class BackgroundPlayer {
    private struct Track {
        let data: [String: Any]
        var id: String { data["id"] as? String ?? "" }
        var local: Bool { data["nativeLocal"] as? Bool ?? false }
    }
    private final class Entry {
        let index: Int
        let item: AVPlayerItem
        let alternative: Bool
        var status: NSKeyValueObservation?
        init(_ index: Int, _ item: AVPlayerItem, alternative: Bool) {
            self.index = index; self.item = item; self.alternative = alternative
        }
    }

    var emit: (([String: Any]) -> Void)?
    var token: () -> String = { "" }
    private let player = AVQueuePlayer()
    private var tracks: [Track] = []
    private var entries: [ObjectIdentifier: Entry] = [:]
    private var currentObservation: NSKeyValueObservation?
    private var controlObservation: NSKeyValueObservation?
    private var timeObserver: Any?
    private var observers: [NSObjectProtocol] = []
    private var remoteTargets: [(MPRemoteCommand, Any)] = []
    private var index = 0, generation = 0, work = 0, repeatMode = 0
    private var position: Double = 0, wanted = false, interrupted = false
    private var preparing = false, waveLoading = false, exhausted = false
    private var wave = "", batch = "", error = ""
    private var lastWaveAttempt: TimeInterval = 0
    private var useAlternatives = false, alternatives: [String: URL] = [:]
    private var localFiles: [String: URL] = [:]
    private var localWriters: [String: FileHandle] = [:]
    private var localSizes: [String: Int] = [:]
    private var localPendingURLs: [String: URL] = [:]
    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid
    private var startedItems: Set<ObjectIdentifier> = []
    private var cleanup: DispatchWorkItem?
    private var artworkTask: URLSessionDataTask?
    private var artwork: MPMediaItemArtwork?
    private var artworkID = ""
    private var lastNowPlaying: TimeInterval = 0
    private var resumeRate: Float = 1
    private var retryCount = 0
    private var retryNotBefore: TimeInterval = 0
    private var stallAttempts = 0
    private var stallTask: DispatchWorkItem?
    private var failedIndices: Set<Int> = []
    private var originalOnly: Set<Int> = []
    private var badAlternativeIDs: Set<String> = []
    private var nativeDiagnostics: [[String: Any]] = []
    private var catalogDownload: CatalogMP3Download?
    private var catalogFiles: Set<URL> = []
    private var diagnosticSequence = 0
    private var snapshotSequence = 0
    private let effects = NativeEqualizer()
    private let cache: URL

    init() {
        cache = FileManager.default.temporaryDirectory.appendingPathComponent("ymm-native-audio-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        // Only a verified end-of-track may advance the native queue.
        player.actionAtItemEnd = .pause
        player.automaticallyWaitsToMinimizeStalling = true
        currentObservation = player.observe(\.currentItem, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.currentChanged() }
        }
        controlObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if self.player.timeControlStatus == .playing {
                    self.endTransitionTask(); self.stallTask?.cancel(); self.stallTask = nil
                    if let item = self.player.currentItem, let entry = self.entries[ObjectIdentifier(item)], self.startedItems.insert(ObjectIdentifier(item)).inserted, !self.wave.isEmpty, self.tracks.indices.contains(entry.index) { self.sendFeedback("trackStarted", track: self.tracks[entry.index], seconds: 0) }
                } else if self.player.timeControlStatus == .waitingToPlayAtSpecifiedRate && self.wanted && !self.interrupted {
                    self.watchStall()
                }
                self.publish()
            }
        }
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 1, preferredTimescale: 600), queue: .main) { [weak self] _ in
            guard let self = self else { return }
            if self.player.currentItem != nil { self.position = self.seconds(self.player.currentTime()) }
            self.fillQueue()
            self.publish()
        }
        let nc = NotificationCenter.default
        observers.append(nc.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] n in
            guard let self = self, let item = n.object as? AVPlayerItem, let entry = self.entries[ObjectIdentifier(item)] else { return }
            self.finished(entry)
        })
        observers.append(nc.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: nil, queue: .main) { [weak self] n in
            guard let self = self, let item = n.object as? AVPlayerItem else { return }
            self.failed(item)
        })
        installRemoteCommands()
    }

    deinit {
        if let observer = timeObserver { player.removeTimeObserver(observer) }
        stallTask?.cancel()
        catalogDownload?.cancel()
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        remoteTargets.forEach { $0.0.removeTarget($0.1) }
        localWriters.values.forEach { try? $0.close() }
        try? FileManager.default.removeItem(at: cache)
    }

    private func seconds(_ time: CMTime) -> Double {
        let value = CMTimeGetSeconds(time)
        return value.isFinite ? max(0, value) : 0
    }

    private func duration() -> Double {
        let actual = player.currentItem.map { seconds($0.duration) } ?? 0
        if actual > 0 { return actual }
        guard tracks.indices.contains(index) else { return 0 }
        return (tracks[index].data["durationMs"] as? Double ?? 0) / 1000
    }

    private func beginTransitionTask() {
        guard backgroundTask == .invalid else { return }
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "YMM audio transition") { [weak self] in
            self?.endTransitionTask()
        }
    }

    private func endTransitionTask() {
        if backgroundTask != .invalid {
            UIApplication.shared.endBackgroundTask(backgroundTask)
            backgroundTask = .invalid
        }
    }

    private func activate() -> Bool {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
            return true
        } catch { self.error = error.localizedDescription; return false }
    }

    private func releaseAudioSession() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func resume() {
        cleanup?.cancel(); cleanup = nil
        guard !tracks.isEmpty else { return }
        wanted = true; interrupted = false; error = ""
        guard activate() else { wanted = false; publish(); return }
        if player.currentItem == nil {
            if exhausted && !wave.isEmpty {
                // A wave at EOF is waiting for new tracks, not a request to replay track zero.
                beginTransitionTask(); refillWave(); publish(includeQueue: true); return
            }
            if exhausted { position = 0; index = 0; exhausted = false }
            rebuild(at: index, position: position)
        } else {
            // A resume racing with the EOF notification must not restart the old item.
            if let item = player.currentItem, let entry = entries[ObjectIdentifier(item)],
               item.status == .readyToPlay, player.timeControlStatus != .playing {
                let end = seconds(item.duration), at = seconds(item.currentTime())
                if end > 0 && at >= end - 0.02 { finished(entry); return }
            }
            player.playImmediately(atRate: resumeRate)
            fillQueue(); publish()
        }
    }

    func pause() {
        wanted = false; interrupted = false
        endTransitionTask(); stallTask?.cancel(); stallTask = nil
        if player.currentItem != nil { position = seconds(player.currentTime()) }
        player.pause()
        releaseAudioSession()
        cleanup?.cancel()
        let task = DispatchWorkItem { [weak self] in
            guard let self = self, !self.wanted else { return }
            self.clearItems()
            self.releaseAudioSession()
            self.publish()
        }
        cleanup = task
        // iOS may suspend sooner; the timer is only optional resource cleanup.
        DispatchQueue.main.asyncAfter(deadline: .now() + 180, execute: task)
        publish()
    }

    func stop() {
        pause(); cleanup?.cancel(); cleanup = nil
        clearItems(); tracks.removeAll(); index = 0; position = 0; wave = ""; batch = ""
        alternatives.removeAll(); originalOnly.removeAll(); failedIndices.removeAll(); badAlternativeIDs.removeAll()
        localWriters.values.forEach { try? $0.close() }
        localWriters.removeAll(); localSizes.removeAll()
        localPendingURLs.values.forEach { try? FileManager.default.removeItem(at: $0) }; localPendingURLs.removeAll()
        localFiles.values.forEach { try? FileManager.default.removeItem(at: $0) }
        localFiles.removeAll()
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        publish()
    }

    func interruption(began: Bool, shouldResume: Bool) {
        if began {
            interrupted = true
            player.pause(); publish()
        } else {
            let resumeAfter = wanted && shouldResume
            interrupted = false
            if resumeAfter { resume() } else { pause() }
        }
    }

    func servicesReset() {
        let at = player.currentItem == nil ? position : seconds(player.currentTime())
        clearItems()
        position = at
        if wanted && !interrupted { resume() } else { publish() }
    }

    func snapshot(includeQueue: Bool = false) -> [String: Any] {
        snapshotSequence += 1
        let active = player.currentItem?.status == .readyToPlay && player.timeControlStatus == .playing
        var result: [String: Any] = [
            "generation": generation, "revision": snapshotSequence, "index": index, "id": tracks.indices.contains(index) ? tracks[index].id : "",
            "position": position, "duration": duration(), "wanted": wanted, "playing": active,
            "ready": player.currentItem?.status == .readyToPlay, "interrupted": interrupted,
            "ended": exhausted, "error": error, "wave": wave, "batch": batch, "repeat": repeatMode,
            "nativeDiagnostics": Array(nativeDiagnostics.suffix(30))
        ]
        if includeQueue { result["tracks"] = tracks.map(\.data) }
        return result
    }

    func publish(includeQueue: Bool = false) {
        updateNowPlaying()
        emit?(snapshot(includeQueue: includeQueue))
    }

    // Do not export tokens, signed stream URLs, or raw HTTP bodies.
    private func diagnostic(_ event: String, _ i: Int, source: String = "", code: String = "") {
        diagnosticSequence += 1
        nativeDiagnostics.append(["seq": diagnosticSequence, "at": Int64(Date().timeIntervalSince1970 * 1000),
                                  "event": event, "trackId": tracks.indices.contains(i) ? tracks[i].id : "",
                                  "index": i, "source": source, "code": code, "retry": retryCount])
        if nativeDiagnostics.count > 30 { nativeDiagnostics.removeFirst(nativeDiagnostics.count - 30) }
    }

    private func clearItems() {
        catalogDownload?.cancel(); catalogDownload = nil
        work += 1; preparing = false; waveLoading = false; retryNotBefore = 0
        stallTask?.cancel(); stallTask = nil
        player.pause()
        entries.removeAll(); startedItems.removeAll()
        player.removeAllItems()
        pruneCatalogFiles()
    }

    private func rebuild(at target: Int, position: Double) {
        clearItems()
        if wanted { beginTransitionTask() }
        index = target; self.position = max(0, position)
        retryCount = 0; exhausted = false; error = ""
        prepare(index, startPosition: self.position)
        publish(includeQueue: true)
    }

    private func following(_ i: Int) -> Int? {
        guard tracks.indices.contains(i) else { return nil }
        if repeatMode == 2 { return i }
        if i + 1 < tracks.count { return i + 1 }
        if repeatMode == 1 { return 0 }
        return nil
    }

    private func watchStall() {
        guard stallTask == nil, wanted, !interrupted else { return }
        let stamp = work, at = index, pos = seconds(player.currentTime())
        beginTransitionTask()
        let task = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            self.stallTask = nil
            guard self.work == stamp, self.index == at, self.wanted, !self.interrupted,
                  self.player.timeControlStatus != .playing, abs(self.seconds(self.player.currentTime()) - pos) < 0.5 else { return }
            if self.stallAttempts >= 2 {
                self.error = "Сеть недоступна: воспроизведение остановлено"
                self.pause(); return
            }
            self.stallAttempts += 1
            self.rebuild(at: at, position: pos)
        }
        stallTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: task)
    }

    private func fillQueue() {
        guard wanted, !interrupted else { return }
        if repeatMode == 0 && tracks.count - index < 5 && !wave.isEmpty { refillWave() }
        else if repeatMode == 0 && tracks.count - index <= 1 && wave.isEmpty { wave = "user:onyourwave"; refillWave() }
        guard !preparing, Date().timeIntervalSince1970 >= retryNotBefore, player.items().count < 2 else { return }
        if player.currentItem == nil {
            if !exhausted { prepare(index, startPosition: position) }
            return
        }
        if let last = player.items().last, let entry = entries[ObjectIdentifier(last)], let n = following(entry.index), !failedIndices.contains(n) {
            // Failed prefetch is deferred, not skipped; EOF retries that exact track.
            prepare(n, startPosition: 0)
        }
    }

    private func prepare(_ i: Int, startPosition: Double) {
        guard !preparing, tracks.indices.contains(i) else { return }
        preparing = true
        let stamp = work, track = tracks[i]
        let alternative = useAlternatives && !originalOnly.contains(i) && !badAlternativeIDs.contains(track.id) ? alternatives[track.id] : nil
        let source = track.local || localFiles[track.id] != nil ? "local" : (alternative != nil ? "catalog" : "yandex")
        diagnostic("prepare", i, source: source)
        if track.local || localFiles[track.id] != nil {
            if let file = localFiles[track.id] { makeItem(file, index: i, stamp: stamp, position: startPosition, alternative: false) }
            else {
                // Local replacements must never silently become remote tracks.
                preparing = false
                if player.currentItem == nil { resolutionFailed(i, message: "Локальный файл ещё не передан в нативный плеер") }
                // Do not repeatedly resolve an unavailable upcoming local file.
                // A later localEnd removes the marker and triggers prefetch.
                else { failedIndices.insert(i); fillQueue() }
            }
            return
        }
        if let url = alternative {
            let destination = cache.appendingPathComponent("catalog-\(UUID().uuidString).mp3")
            let download = CatalogMP3Download(destination: destination) { [weak self] file, code in
                DispatchQueue.main.async {
                    guard let self = self, self.work == stamp else {
                        if let file = file { try? FileManager.default.removeItem(at: file) }
                        return
                    }
                    self.catalogDownload = nil
                    guard let file = file else {
                        self.preparing = false
                        self.sourceFailed(i, alternative: true, code: code, position: startPosition)
                        return
                    }
                    self.catalogFiles.insert(file)
                    self.diagnostic("catalog-mp3-ready", i, source: "catalog", code: code)
                    self.makeItem(file, index: i, stamp: stamp, position: startPosition, alternative: true)
                }
            }
            catalogDownload = download
            download.start(url)
            return
        }
        let attempt = player.currentItem == nil && i == index ? retryCount : 0
        YandexStreamResolver().resolve(trackID: track.id, token: token(), modernStart: attempt == 0 ? nil : (attempt == 1 ? 0 : 2)) { [weak self] value in
            DispatchQueue.main.async {
                guard let self = self, self.work == stamp else { return }
                guard let raw = value["url"] as? String, let url = URL(string: raw), BundledUI.allowedMediaURL(url) else {
                    self.preparing = false
                    self.diagnostic("resolve-failed", i, source: "yandex", code: String(describing: value["status"] ?? "no-compatible-stream"))
                    self.resolutionFailed(i, message: value["error"] as? String ?? "Аудиопоток недоступен")
                    return
                }
                self.diagnostic("resolved", i, source: "yandex", code: (value["source"] as? String ?? "") + ":" + (value["codec"] as? String ?? ""))
                self.makeItem(url, index: i, stamp: stamp, position: startPosition, alternative: false)
            }
        }
    }

    private func pruneCatalogFiles() {
        let active = Set(player.items().compactMap { ($0.asset as? AVURLAsset)?.url })
        for file in Array(catalogFiles) where !active.contains(file) {
            try? FileManager.default.removeItem(at: file)
            catalogFiles.remove(file)
        }
    }

    private func makeItem(_ url: URL, index i: Int, stamp: Int, position startPosition: Double, alternative: Bool) {
        let asset = AVURLAsset(url: url)
        Task { [weak self] in
            guard let self = self else { return }
            let audioTracks: [AVAssetTrack]
            do {
                audioTracks = try await asset.loadTracks(withMediaType: .audio)
            } catch {
                let reason = error as NSError
                await MainActor.run {
                    guard self.work == stamp else { return }
                    self.preparing = false
                    self.pruneCatalogFiles()
                    self.sourceFailed(i, alternative: alternative, code: reason.domain + ":" + String(reason.code), position: startPosition)
                }
                return
            }
            await MainActor.run {
                guard self.work == stamp else { return }
                self.preparing = false
                guard !audioTracks.isEmpty else {
                    self.pruneCatalogFiles()
                    self.sourceFailed(i, alternative: alternative, code: "no-audio-tracks", position: startPosition)
                    return
                }
                let item = AVPlayerItem(asset: asset)
                item.preferredForwardBufferDuration = 12
                if let audioTrack = audioTracks.first { self.effects.install(on: item, track: audioTrack) }
                let entry = Entry(i, item, alternative: alternative)
                self.entries[ObjectIdentifier(item)] = entry
                entry.status = item.observe(\.status, options: [.new]) { [weak self, weak item] _, _ in
                    DispatchQueue.main.async {
                        guard let self = self, let item = item, self.entries[ObjectIdentifier(item)] != nil else { return }
                        if item.status == .failed { self.failed(item) }
                        else if item.status == .readyToPlay { self.fillQueue(); self.publish() }
                    }
                }
                let first = self.player.currentItem == nil
                guard self.player.canInsert(item, after: self.player.items().last) else {
                    self.entries.removeValue(forKey: ObjectIdentifier(item))
                    self.pruneCatalogFiles()
                    self.sourceFailed(i, alternative: alternative, code: "queue-insert", position: startPosition)
                    return
                }
                self.player.insert(item, after: self.player.items().last)
                self.pruneCatalogFiles()
                if first {
                    self.index = i; self.position = startPosition
                    if startPosition > 0 {
                        self.player.seek(to: CMTime(seconds: startPosition, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                            DispatchQueue.main.async { if let self = self, self.work == stamp && self.wanted && !self.interrupted { self.player.playImmediately(atRate: self.resumeRate) } }
                        }
                    } else if self.wanted && !self.interrupted { self.player.playImmediately(atRate: self.resumeRate) }
                }
                self.fillQueue(); self.publish()
            }
        }
    }

    private func currentChanged() {
        guard let item = player.currentItem, let entry = entries[ObjectIdentifier(item)] else { return }
        if index != entry.index || exhausted {
            index = entry.index; position = 0; retryCount = 0; retryNotBefore = 0; stallAttempts = 0; exhausted = false; error = ""
            publish(includeQueue: true)
        }
        if player.timeControlStatus == .playing, startedItems.insert(ObjectIdentifier(item)).inserted, !wave.isEmpty, tracks.indices.contains(entry.index) {
            sendFeedback("trackStarted", track: tracks[entry.index], seconds: 0)
        }
        fillQueue()
    }

    private func finished(_ entry: Entry) {
        // EOF is consumed exactly once, and only for the actual head item.
        guard player.currentItem === entry.item, tracks.indices.contains(entry.index),
              entry.index == index,
              entries.removeValue(forKey: ObjectIdentifier(entry.item)) != nil else { return }
        startedItems.remove(ObjectIdentifier(entry.item))
        stallTask?.cancel(); stallTask = nil
        diagnostic("ended", entry.index, source: entry.alternative ? "catalog" : "native")
        if !wave.isEmpty { sendFeedback("trackFinished", track: tracks[entry.index], seconds: seconds(entry.item.duration)) }
        // Advance the logical queue even if pause/interruption races with EOF.
        // Preserve the pause: never start the next item without playback intent.
        if wanted && !interrupted { beginTransitionTask() }
        if let n = following(entry.index) {
            failedIndices.remove(n)
            if let next = player.items().dropFirst().first, let nextEntry = entries[ObjectIdentifier(next)],
               nextEntry.index == n, next.status != .failed {
                index = n; position = 0; retryCount = 0; retryNotBefore = 0; stallAttempts = 0; error = ""
                player.advanceToNextItem()
                pruneCatalogFiles()
                if wanted && !interrupted { player.playImmediately(atRate: resumeRate) }
                else { player.pause() }
                diagnostic("auto-next", n, code: "prefetched")
                fillQueue(); publish(includeQueue: true)
            } else {
                // In-flight or failed prefetch must not change the requested order.
                diagnostic("auto-next", n, code: "resolve")
                rebuild(at: n, position: 0)
            }
        } else if !wave.isEmpty {
            clearItems()
            exhausted = true; refillWave(); publish(includeQueue: true)
        } else {
            clearItems()
            exhausted = true; pause()
        }
    }

    private func sourceFailed(_ i: Int, alternative: Bool, code: String, position startPosition: Double) {
        guard tracks.indices.contains(i) else { return }
        let current = i == index && (player.currentItem == nil || entries[ObjectIdentifier(player.currentItem!)]?.index == i)
        let source = alternative ? "catalog" : (tracks[i].local ? "local" : "yandex")
        diagnostic("source-failed", i, source: source, code: code)
        if alternative {
            originalOnly.insert(i)
            if badAlternativeIDs.count >= 512 { badAlternativeIDs.removeAll() }
            badAlternativeIDs.insert(tracks[i].id)
            diagnostic("fallback-original", i, source: "yandex")
            if current { rebuild(at: i, position: startPosition) }
            else if !preparing { prepare(i, startPosition: 0) }
            return
        }
        resolutionFailed(i, message: "Не удалось воспроизвести выбранный трек")
    }

    private func failed(_ item: AVPlayerItem) {
        guard let entry = entries.removeValue(forKey: ObjectIdentifier(item)) else { return }
        let isCurrent = player.currentItem === item || entry.index == index
        let pos = isCurrent ? seconds(item.currentTime()) : 0
        let reason = item.error as NSError?
        let code = reason.map { $0.domain + ":" + String($0.code) } ?? "AVPlayerItem-failed"
        startedItems.remove(ObjectIdentifier(item))
        if isCurrent {
            // Removing a failed head from AVQueuePlayer advances to its successor.
            // Invalidate all pending work first and retain the user's chosen index.
            clearItems()
            index = entry.index; position = pos
        } else {
            player.remove(item)
            pruneCatalogFiles()
        }
        sourceFailed(entry.index, alternative: entry.alternative, code: code, position: pos)
    }

    private func resolutionFailed(_ i: Int, message: String) {
        guard wanted else { return }
        diagnostic("resolve-or-play-failed", i, code: "attempt-\(retryCount)")
        if i != index {
            failedIndices.insert(i)
            return
        }
        if retryCount < 2 {
            retryCount += 1
            retryNotBefore = Date().timeIntervalSince1970 + Double(retryCount)
            let stamp = work
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(retryCount)) { [weak self] in
                guard let self = self, self.work == stamp, self.wanted, !self.preparing else { return }
                self.retryNotBefore = 0
                self.prepare(i, startPosition: self.position)
            }
            return
        }
        // Never substitute another track for a failed user selection.
        clearItems()
        index = i
        diagnostic("stopped-on-selected-track", i)
        error = message; pause()
    }

    private func refillWave() {
        let now = Date().timeIntervalSince1970
        guard wanted, !interrupted, !waveLoading, !wave.isEmpty, now - lastWaveAttempt >= 4, !token().isEmpty else { return }
        guard wave.range(of: #"^[A-Za-z0-9:_.-]{1,160}$"#, options: .regularExpression) != nil else { return }
        waveLoading = true; lastWaveAttempt = now
        let stamp = work, station = wave
        let cursor = tracks.last?.id ?? ""
        let url = YandexStreamResolver.queryURL("https://api.music.yandex.net/rotor/station/\(station)/tracks", [
            URLQueryItem(name: "settings2", value: "true"), URLQueryItem(name: "queue", value: cursor)
        ])
        var request = URLRequest(url: url); request.timeoutInterval = 12
        request.setValue("OAuth " + token(), forHTTPHeaderField: "Authorization")
        request.setValue("YandexMusicDesktopAppWindows/5.13.2", forHTTPHeaderField: "X-Yandex-Music-Client")
        URLSession.shared.dataTask(with: request) { [weak self] data, _, _ in
            let root = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let result = root?["result"] as? [String: Any]
            let sequence = result?["sequence"] as? [[String: Any]] ?? []
            DispatchQueue.main.async {
                guard let self = self, self.work == stamp, self.wave == station else { return }
                self.waveLoading = false
                self.batch = result?["batchId"] as? String ?? self.batch
                var seen = Set(self.tracks.suffix(180).map(\.id))
                let added = sequence.compactMap { row -> Track? in
                    let raw = row["track"] as? [String: Any] ?? row
                    let id = String(describing: raw["id"] ?? "")
                    guard id.range(of: #"^[0-9]{1,20}$"#, options: .regularExpression) != nil, seen.insert(id).inserted else { return nil }
                    func coverURL(_ value: Any?) -> String {
                        let uri = (value as? String ?? "").replacingOccurrences(of: "%%", with: "400x400")
                        guard !uri.isEmpty else { return "" }
                        return uri.hasPrefix("https://") ? uri : "https://" + uri
                    }
                    let artists: [[String: Any]] = (raw["artists"] as? [[String: Any]] ?? []).map { artist in
                        ["id": String(describing: artist["id"] ?? ""),
                         "name": artist["name"] as? String ?? "",
                         "cover": coverURL(artist["coverUri"] ?? (artist["cover"] as? [String: Any])?["uri"])]
                    }
                    let artistName = artists.compactMap { $0["name"] as? String }.joined(separator: ", ")
                    let first = artists.first ?? [:]
                    let cover = coverURL(raw["coverUri"])
                    return Track(data: ["id": id, "title": raw["title"] as? String ?? "", "artist": artistName,
                                        "artistId": first["id"] as? String ?? "", "artistList": artists,
                                        "artistCover": first["cover"] as? String ?? "",
                                        "cover": cover, "durationMs": raw["durationMs"] as? Int ?? 0,
                                        "_waveStation": station, "_waveBatch": self.batch])
                }
                let start = self.tracks.count
                self.tracks.append(contentsOf: added)
                if !added.isEmpty {
                    if self.exhausted && self.wanted { self.index = start; self.position = 0; self.exhausted = false }
                    self.fillQueue(); self.publish(includeQueue: true)
                } else if self.exhausted {
                    self.error = "Не удалось продолжить волну"
                    self.pause()
                }
            }
        }.resume()
    }

    private func sendFeedback(_ type: String, track: Track, seconds: Double) {
        let station = track.data["_waveStation"] as? String ?? wave
        guard station.range(of: #"^[A-Za-z0-9:_.-]{1,160}$"#, options: .regularExpression) != nil, !token().isEmpty else { return }
        let batchID = track.data["_waveBatch"] as? String ?? batch
        let url = YandexStreamResolver.queryURL("https://api.music.yandex.net/rotor/station/\(station)/feedback", [URLQueryItem(name: "batch-id", value: batchID)])
        var request = URLRequest(url: url); request.httpMethod = "POST"; request.timeoutInterval = 10
        request.setValue("OAuth " + token(), forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("YandexMusicDesktopAppWindows/5.13.2", forHTTPHeaderField: "X-Yandex-Music-Client")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["type": type, "trackId": track.id, "totalPlayedSeconds": String(Int(seconds)), "from": "web-radio-user", "timestamp": ISO8601DateFormatter().string(from: Date())])
        URLSession.shared.dataTask(with: request).resume()
    }

    private func seek(_ value: Double) {
        guard value.isFinite else { return }
        position = max(0, min(value, duration() > 0 ? duration() : value))
        player.seek(to: CMTime(seconds: position, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        publish()
    }

    private func move(_ step: Int) {
        guard tracks.indices.contains(index) else { return }
        if step < 0 && position > 3 { seek(0); return }
        let n = step < 0 ? max(0, index - 1) : index + 1
        if tracks.indices.contains(n) {
            if !wave.isEmpty { sendFeedback("skip", track: tracks[index], seconds: position) }
            wanted = true; _ = activate(); rebuild(at: n, position: 0)
        } else if repeatMode == 1 { rebuild(at: 0, position: 0) }
        else if !wave.isEmpty { refillWave() }
    }

    private func installRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        func add(_ command: MPRemoteCommand, _ action: @escaping (MPRemoteCommandEvent) -> Void) {
            command.isEnabled = true
            let target = command.addTarget { event in DispatchQueue.main.async { action(event) }; return .success }
            remoteTargets.append((command, target))
        }
        add(center.playCommand) { [weak self] _ in self?.resume() }
        add(center.pauseCommand) { [weak self] _ in self?.pause() }
        add(center.togglePlayPauseCommand) { [weak self] _ in if self?.wanted == true { self?.pause() } else { self?.resume() } }
        add(center.nextTrackCommand) { [weak self] _ in self?.move(1) }
        add(center.previousTrackCommand) { [weak self] _ in self?.move(-1) }
        add(center.changePlaybackPositionCommand) { [weak self] event in if let event = event as? MPChangePlaybackPositionCommandEvent { self?.seek(event.positionTime) } }
    }

    private func updateNowPlaying() {
        guard tracks.indices.contains(index) else { return }
        let track = tracks[index], now = Date().timeIntervalSince1970
        if artworkID != track.id {
            artworkTask?.cancel(); artwork = nil; artworkID = track.id
            let raw = track.data["cover"] as? String ?? ""
            if let url = URL(string: raw), url.scheme == "https", let host = url.host, host.hasSuffix(".yandex.net") {
                artworkTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                    guard let data = data, data.count < 4_000_000, let image = UIImage(data: data) else { return }
                    DispatchQueue.main.async {
                        guard let self = self, self.artworkID == track.id else { return }
                        self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                        self.lastNowPlaying = 0; self.updateNowPlaying()
                    }
                }
                artworkTask?.resume()
            }
        } else if now - lastNowPlaying < 0.3 { return }
        lastNowPlaying = now
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.data["title"] as? String ?? "",
            MPMediaItemPropertyArtist: track.data["artist"] as? String ?? "",
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPMediaItemPropertyPlaybackDuration: duration(),
            MPNowPlayingInfoPropertyPlaybackRate: player.timeControlStatus == .playing ? player.rate : 0,
            MPNowPlayingInfoPropertyPlaybackQueueIndex: index,
            MPNowPlayingInfoPropertyPlaybackQueueCount: tracks.count
        ]
        if let artwork = artwork { info[MPMediaItemPropertyArtwork] = artwork }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    func command(_ action: String, payload: [String: Any]) -> [String: Any] {
        switch action {
        case "play":
            let incoming = (payload["tracks"] as? [[String: Any]] ?? []).prefix(10000).map { Track(data: $0) }
            let i = payload["index"] as? Int ?? 0
            guard incoming.indices.contains(i) else { return ["ok": false, "error": "Пустая очередь"] }
            let same = tracks.indices.contains(index) && i == index && incoming[i].id == tracks[index].id
            let previousRepeat = repeatMode
            let oldPosition = position
            let newPosition = payload["position"] as? Double ?? 0
            generation = payload["generation"] as? Int ?? generation
            repeatMode = min(2, max(0, payload["repeat"] as? Int ?? 0))
            wave = payload["wave"] as? String ?? ""; batch = payload["batch"] as? String ?? ""
            useAlternatives = payload["alternatives"] as? Bool ?? false
            let unchanged = same && previousRepeat == repeatMode && incoming.map(\.id) == tracks.map(\.id) && !(payload["force"] as? Bool ?? false)
            tracks = incoming
            diagnostic("user-play", i, source: useAlternatives ? "catalog-enabled" : "original-only")
            cleanup?.cancel(); cleanup = nil
            wanted = true; interrupted = false
            guard activate() else { wanted = false; publish(); return ["ok": false, "error": error] }
            if unchanged && player.currentItem != nil && abs(oldPosition-newPosition) < 3 {
                index = i; resume()
            } else {
                originalOnly.removeAll(); failedIndices.removeAll(); stallAttempts = 0; rebuild(at: i, position: newPosition)
            }
        case "queue":
            guard (payload["generation"] as? Int ?? generation) == generation else { return ["ok": false] }
            guard let incoming = payload["tracks"] as? [[String: Any]], let at = payload["index"] as? Int,
                  incoming.indices.contains(at), tracks.indices.contains(index),
                  incoming[at]["id"] as? String == tracks[index].id else { return ["ok": true] }
            let oldIDs = tracks.map(\.id)
            let new = incoming.prefix(10000).map { Track(data: $0) }
            guard new.indices.contains(at) else { return ["ok": true] }
            let oldRepeat = repeatMode
            repeatMode = min(2, max(0, payload["repeat"] as? Int ?? repeatMode))
            wave = payload["wave"] as? String ?? ""
            if oldIDs != new.map(\.id) || at != index || oldRepeat != repeatMode || tracks.map(\.local) != new.map(\.local) {
                let current = player.currentItem
                catalogDownload?.cancel(); catalogDownload = nil
                work += 1; preparing = false; waveLoading = false
                for item in player.items() where item !== current { entries.removeValue(forKey: ObjectIdentifier(item)); player.remove(item) }
                pruneCatalogFiles()
                tracks = new; index = at; failedIndices.removeAll(); originalOnly.removeAll(); retryNotBefore = 0
                if let current = current, let old = entries.removeValue(forKey: ObjectIdentifier(current)) {
                    let replacement = Entry(at, current, alternative: old.alternative); replacement.status = old.status
                    entries[ObjectIdentifier(current)] = replacement
                }
            }
            fillQueue(); publish()
        case "pause": pause()
        case "resume": resume()
        case "stop": stop()
        case "next": move(1)
        case "previous": move(-1)
        case "seek": seek(payload["position"] as? Double ?? 0)
        case "volume": player.volume = Float(min(1, max(0, payload["volume"] as? Double ?? 1)))
        case "rate":
            resumeRate = Float(min(2, max(0.5, payload["rate"] as? Double ?? 1)))
            if wanted && !interrupted { player.rate = resumeRate }
        case "eq":
            effects.configure(enabled: payload["enabled"] as? Bool ?? false, bands: payload["bands"] as? [Double] ?? [])
        case "catalog":
            let data = payload["entries"] as? [String: String] ?? [:]
            for (id, raw) in data.prefix(30000) {
                if let url = URL(string: raw), url.host == "raw.githubusercontent.com", BundledUI.allowedMediaURL(url) { alternatives[id] = url }
            }
        case "localBegin":
            let id = payload["trackId"] as? String ?? ""
            guard !id.isEmpty, id.count < 160, localWriters[id] == nil, localWriters.count < 4 else { return ["ok": false] }
            let ext = payload["ext"] as? String ?? "mp3"
            guard ["mp3","m4a","aac","wav"].contains(ext) else { return ["ok": false] }
            let file = cache.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
            guard FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]), let handle = try? FileHandle(forWritingTo: file) else { return ["ok": false] }
            localWriters[id] = handle; localSizes[id] = 0; localPendingURLs[id] = file
            return ["ok": true, "file": file.lastPathComponent]
        case "localChunk":
            let id = payload["trackId"] as? String ?? ""
            guard let handle = localWriters[id], let raw = payload["base64"] as? String, raw.count <= 400000,
                  let data = Data(base64Encoded: raw), (localSizes[id] ?? 0) + data.count <= 100*1024*1024 else { return ["ok": false] }
            do { try handle.write(contentsOf: data); localSizes[id, default: 0] += data.count } catch { return ["ok": false] }
        case "localEnd":
            let id = payload["trackId"] as? String ?? "", name = payload["file"] as? String ?? ""
            guard let file = localPendingURLs[id], file.lastPathComponent == name,
                  let handle = localWriters.removeValue(forKey: id) else { return ["ok": false] }
            localPendingURLs.removeValue(forKey: id)
            try? handle.close()
            guard (localSizes.removeValue(forKey: id) ?? 0) > 0 else { try? FileManager.default.removeItem(at: file); return ["ok": false] }
            guard FileManager.default.fileExists(atPath: file.path) else { return ["ok": false] }
            if let old = localFiles[id], old != file { try? FileManager.default.removeItem(at: old) }
            localFiles[id] = file
            for i in tracks.indices where tracks[i].id == id { failedIndices.remove(i) }
            fillQueue()
        case "localCancel":
            let id = payload["trackId"] as? String ?? ""
            if let handle = localWriters.removeValue(forKey: id) { try? handle.close() }
            localSizes.removeValue(forKey: id)
            if let file = localPendingURLs.removeValue(forKey: id) { try? FileManager.default.removeItem(at: file) }
        case "localInvalidate":
            let id = payload["trackId"] as? String ?? ""
            if let file = localFiles.removeValue(forKey: id) { try? FileManager.default.removeItem(at: file) }
        case "state": return ["ok": true, "state": snapshot(includeQueue: true)]
        default: return ["ok": false, "error": "Unknown native player command"]
        }
        return ["ok": true]
    }
}
