import UIKit
import WebKit
import AVFoundation
import AVKit
import MediaPlayer

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        } catch { NSLog("Audio session: %@", error.localizedDescription) }
        let window = UIWindow(frame: UIScreen.main.bounds)
        let player = PlayerController()
        window.rootViewController = player
        if let url = options?[.url] as? URL { _ = player.acceptDeepLink(url) }
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        guard let player = window?.rootViewController as? PlayerController else { return false }
        return player.acceptDeepLink(url)
    }
}

final class WeakBridge: NSObject, WKScriptMessageHandler {
    weak var owner: PlayerController?
    init(_ owner: PlayerController) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.receive(message)
    }
}

final class PlayerController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var web: WKWebView!
    private var pendingDeepLink: MusicDeepLink?
    private var deepLinkReady = false

    @discardableResult
    func acceptDeepLink(_ url: URL) -> Bool {
        guard let link = MusicDeepLink.parse(url) else { return false }
        pendingDeepLink = link
        deliverDeepLink()
        return true
    }
    private func deliverDeepLink() {
        guard deepLinkReady, let link = pendingDeepLink, let web = web,
              sameOrigin(web.url), web.url?.path == "/app.html",
              let data = try? JSONSerialization.data(withJSONObject: ["trackId": link.trackId, "albumId": link.albumId]),
              let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ymm-deep-link',{detail:" + json + "}))", completionHandler: nil)
    }
    private var server: URL?
    private var bundledUI: BundledUI?
    private let feedback = UIImpactFeedbackGenerator(style: .light)
    private var lastHaptic: TimeInterval = 0
    private var downloadFiles: [ObjectIdentifier: URL] = [:]
    // Keep at most one position waiting while WebKit paints the player.
    private var liftInFlight = false
    private var pendingLift: String?

    private func sendChromeAction(_ command: String) {
        let moving = command.hasPrefix("lift:")
        if command == "liftOpen" || command == "liftCancel" { pendingLift = nil }
        guard sameOrigin(web.url) else { return }
        if moving && liftInFlight {
            pendingLift = command
            return
        }
        guard let data = try? JSONSerialization.data(withJSONObject: [command]),
              let json = String(data: data, encoding: .utf8) else { return }
        if moving { liftInFlight = true }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ymm-native-action',{detail:" + json + "[0]}))") { [weak self] _, _ in
            guard moving, let self = self else { return }
            self.liftInFlight = false
            if let next = self.pendingLift {
                self.pendingLift = nil
                self.sendChromeAction(next)
            }
        }
    }

    private var nativeChrome: NativeChrome!
    private var favoriteTarget: Any?

    deinit {
        if let favoriteTarget = favoriteTarget {
            MPRemoteCommandCenter.shared().likeCommand.removeTarget(favoriteTarget)
        }
    }

    private var directAPI: DirectAPI!
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(WeakBridge(self), name: "ymmNative")
        directAPI = DirectAPI()
        config.userContentController.add(directAPI, name: "ymmDirectAPI")
        NotificationCenter.default.addObserver(self, selector: #selector(directAPIReply(_:)), name: .directAPIReply, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(directDownloadReady(_:)), name: .directDownloadReady, object: nil)
        let supportsGlass: Bool
        if #available(iOS 26.0, *) { supportsGlass = true } else { supportsGlass = false }
        let directBridge = """
        (function(){
          const pending = new Map();
          function call(command, payload){
            return new Promise(function(resolve,reject){
              const id = Math.random().toString(36).slice(2) + Date.now();
              const timeout = setTimeout(function(){pending.delete(id);reject(new Error('Превышено время ожидания устройства'));}, command==='downloadFile'?600000:command==='copyShareLink'?3000:120000);
              pending.set(id,function(value){clearTimeout(timeout);resolve(value);});
              if(command==='alternativeStream'||command==='copyShareLink'){
                window.webkit.messageHandlers.ymmNative.postMessage({type:command,payload:{id:id,url:payload.url}});
                return;
              }
              window.webkit.messageHandlers.ymmDirectAPI.postMessage(Object.assign({id:id,command:command}, payload||{}));
            });
          }
          window.ymmDirect = Object.freeze({
            request: function(url, options){ return call('request',{url:url,method:(options&&options.method)||'GET',headers:(options&&options.headers)||{},body:(options&&options.body)||null}); },
            streamInfo: function(trackId,processed){ return call('streamInfo',{trackId:String(trackId),processed:!!processed}); },
            alternativeStream: function(url){ return call('alternativeStream',{url:url}); },
            copyShareLink: function(url){ return call('copyShareLink',{url:url}); },
            lyricsSignature: function(trackId){ return call('lyricsSignature',{trackId:String(trackId)}); },
            downloadFile: function(url,title,codec){ return call('downloadFile',{url:url,title:title,codec:codec}); },
            getToken: function(){ return call('getToken'); },
            setToken: function(token){ return call('setToken',{token:token}); },
            clearToken: function(){ return call('clearToken'); },
            _resolve: function(id,value){ var fn=pending.get(id); if(fn){ pending.delete(id); fn(value); } }
          });
        })();
        """
        let bridge = """
        Object.defineProperty(window, 'ymmIOS', {value: Object.freeze({
          nativeGlass: \(supportsGlass ? "true" : "false"),
          audioRoutes: true,
          albumHeader: true,
          audioSessionOwner: 'webkit',
          appVersion: '\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?") (\(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "?"))',
          audioRoute: function(){window.webkit.messageHandlers.ymmNative.postMessage('audioRoute');},
          activateAudio: function(id){window.webkit.messageHandlers.ymmNative.postMessage({type:'activateAudio',payload:{id:id}});},
          routePicker: function(){window.webkit.messageHandlers.ymmNative.postMessage('routePicker');},
          notify: function(value){window.webkit.messageHandlers.ymmNative.postMessage({type:'notice',payload:value});},
          chrome: function(value){window.webkit.messageHandlers.ymmNative.postMessage({type:'chrome',payload:value});},
          haptic: function(){window.webkit.messageHandlers.ymmNative.postMessage('haptic');},
          onDeepLink: function(callback){
            var listener=function(event){callback(event.detail);};
            window.addEventListener('ymm-deep-link',listener);
            window.webkit.messageHandlers.ymmNative.postMessage('deepLinkListen');
            return function(){window.removeEventListener('ymm-deep-link',listener);};
          },
          deepLinkConsumed: function(trackId){window.webkit.messageHandlers.ymmNative.postMessage({type:'deepLinkConsumed',payload:{trackId:String(trackId||'')}});},
          processedAudio: true,
          bundledUI: true
        })});
        """
        config.userContentController.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: directBridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: view.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        nativeChrome = NativeChrome(host: view)
        nativeChrome.action = { [weak self] command in
            self?.sendChromeAction(command)
        }
        let favorite = MPRemoteCommandCenter.shared().likeCommand
        favorite.localizedTitle = "Мне нравится"
        favorite.localizedShortTitle = "Избранное"
        favorite.isEnabled = false
        favoriteTarget = favorite.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            DispatchQueue.main.async { self.nativeChrome.action?("like") }
            return .success
        }
        feedback.prepare()
        let notifications = NotificationCenter.default
        notifications.addObserver(self, selector: #selector(audioInterruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        notifications.addObserver(self, selector: #selector(audioRouteChanged(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
        notifications.addObserver(self, selector: #selector(audioServicesReset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
        notifications.addObserver(self, selector: #selector(audioBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        notifications.addObserver(self, selector: #selector(audioForeground), name: UIApplication.didBecomeActiveNotification, object: nil)
        startBundledUI()
    }

    private func sameOrigin(_ url: URL?) -> Bool {
        guard let url = url, let server = server else { return false }
        return url.scheme == server.scheme && url.host == server.host && url.port == server.port
    }

    private func startBundledUI() {
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("WebUI", isDirectory: true),
              FileManager.default.fileExists(atPath: root.appendingPathComponent("app.html").path) else {
            showFailure(NSError(domain: "YMM", code: 1, userInfo: [NSLocalizedDescriptionKey: "В IPA отсутствуют файлы интерфейса. Установите полную сборку."]))
            return
        }
        let ui = BundledUI(root: root)
        bundledUI = ui
        ui.start { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let origin):
                self.server = origin
                self.directAPI.allowedOrigin = origin
                self.directAPI.audioRelay = ui
                self.loadBundledUI()
            case .failure(let error): self.showFailure(error)
            }
        }
    }

    private func loadBundledUI() {
        guard let origin = server else { return }
        web.load(URLRequest(url: origin.appendingPathComponent("app.html")))
    }

    @objc private func directDownloadReady(_ notification: Notification) {
        guard sameOrigin(web.url), let url = notification.userInfo?["url"] as? URL, presentedViewController == nil else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        present(share, animated: true)
    }

    @objc private func directAPIReply(_ notification: Notification) {
        guard let info = notification.userInfo,
              let id = info["id"] as? String,
              let json = info["json"] as? String,
              sameOrigin(web?.url) else { return }
        guard let args = try? JSONSerialization.data(withJSONObject: [id]),
              let encodedID = String(data: args, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.ymmDirect && window.ymmDirect._resolve(" + encodedID + "[0]," + json + ")", completionHandler: nil)
    }

    private func validShareClipboardUrl(_ value: String) -> Bool {
        guard value.utf8.count <= 256, value.utf8.allSatisfy({ $0 > 32 && $0 < 127 }) else { return false }
        let pattern = #"^https://(?:ymm-share\.vercel\.app/t/u?[1-9][0-9]{0,19}(?:/[A-Za-z0-9_-]{12})?|thetunix\.github\.io/ymm/t/(?:u?[1-9][0-9]{0,19}/|\?id=u?[1-9][0-9]{0,19})|music\.yandex\.ru/(?:album/[1-9][0-9]{0,19}/)?track/[1-9][0-9]{0,19})$"#
        return value.range(of: pattern, options: .regularExpression) != nil
    }

    func receive(_ message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, sameOrigin(message.frameInfo.request.url) else { return }
        if let value = message.body as? [String: Any], let payload = value["payload"] as? [String: Any] {
            if value["type"] as? String == "copyShareLink", let id = payload["id"] as? String {
                DispatchQueue.main.async { [weak self] in
                    guard let self = self, self.sameOrigin(self.web?.url) else { return }
                    let url = payload["url"] as? String ?? ""
                    let ok = self.validShareClipboardUrl(url)
                    if ok { UIPasteboard.general.string = url }
                    let json = ok ? "{\"ok\":true}" : "{\"ok\":false}"
                    NotificationCenter.default.post(name: .directAPIReply, object: nil, userInfo: ["id": id, "json": json])
                }
                return
            }
            if value["type"] as? String == "alternativeStream", let id = payload["id"] as? String {
                let finish: (String?) -> Void = { local in
                    let result: [String: Any] = ["ok": local != nil, "url": local ?? ""]
                    guard let data = try? JSONSerialization.data(withJSONObject: result),
                          let json = String(data: data, encoding: .utf8) else { return }
                    DispatchQueue.main.async {
                        NotificationCenter.default.post(name: .directAPIReply, object: nil,
                                                        userInfo: ["id": id, "json": json])
                    }
                }
                guard let raw = payload["url"] as? String, let url = URL(string: raw),
                      BundledUI.isAlternativeAudio(url), let relay = bundledUI else { finish(nil); return }
                relay.registerAudio(url, completion: finish)
                return
            }
            if value["type"] as? String == "deepLinkConsumed" {
                if let key = payload["trackId"] as? String, pendingDeepLink?.trackId == key { pendingDeepLink = nil }
                return
            }
            if value["type"] as? String == "notice" { nativeChrome.showNotice(payload) }
            else if value["type"] as? String == "chrome" {
                nativeChrome.update(payload)
                let favorite = MPRemoteCommandCenter.shared().likeCommand
                favorite.isEnabled = payload["hasTrack"] as? Bool ?? false
                favorite.isActive = payload["liked"] as? Bool ?? false
            }
            else if value["type"] as? String == "activateAudio" {
                let ok = activateAudio()
                emitAudio(["type": "activated", "id": payload["id"] ?? "", "ok": ok])
            }
            return
        }
        guard let command = message.body as? String else { return }
        if command == "deepLinkListen" {
            deepLinkReady = true
            deliverDeepLink()
            return
        }
        if command == "haptic" {
            let now = ProcessInfo.processInfo.systemUptime
            guard now - lastHaptic > 0.06 else { return }
            lastHaptic = now
            feedback.impactOccurred()
            feedback.prepare()
        }
        else if command == "audioRoute" { emitRoute() }
        else if command == "routePicker" { showRoutePicker() }
    }

    private func emitAudio(_ payload: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.sameOrigin(self.web.url),
                  let data = try? JSONSerialization.data(withJSONObject: payload),
                  let json = String(data: data, encoding: .utf8) else { return }
            self.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:" + json + "}))", completionHandler: nil)
        }
    }

    private func emitRoute() {
        let ports = AVAudioSession.sharedInstance().currentRoute.outputs
        let ids = ports.map { $0.uid }.joined(separator: "|")
        let names = ports.map { $0.portName }.joined(separator: ", ")
        emitAudio(["type": "route", "id": ids.isEmpty ? "ios-default" : ids,
                   "name": names.isEmpty ? "iPhone" : names,
                   "kind": ports.first?.portType.rawValue ?? "built-inSpeaker"])
    }

    // Compatibility acknowledgement for older JS. WebKit alone activates the
    // media session; activating the app process here steals focus from WebContent.
    private func activateAudio() -> Bool {
        emitRoute()
        return true
    }

    @objc private func audioInterruption(_ notification: Notification) {
        guard let number = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: number) else { return }
        let flags = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
        let shouldResume = AVAudioSession.InterruptionOptions(rawValue: flags).contains(.shouldResume)
        // Diagnostic observation only, never playback instructions for WebKit.
        emitAudio(["type": "session-observed", "began": type == .began, "shouldResume": shouldResume])
    }

    @objc private func audioRouteChanged(_ notification: Notification) {
        let reason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 0
        if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
            emitAudio(["type": "unplugged"])
        }
        emitRoute()
    }

    @objc private func audioServicesReset() {
        emitAudio(["type": "session-observed", "reset": true])
        emitRoute()
    }

    private var returnedFromBackground = false

    @objc private func audioBackground() {
        returnedFromBackground = true
    }

    @objc private func audioForeground() {
        emitRoute()
        emitAudio(["type": "foreground", "fromBackground": returnedFromBackground])
        returnedFromBackground = false
    }

    private func showRoutePicker() {
        guard presentedViewController == nil else { return }
        let controller = UIViewController()
        controller.modalPresentationStyle = .formSheet
        controller.view.backgroundColor = .systemBackground
        let label = UILabel()
        label.text = "Выберите устройство вывода звука"
        label.textAlignment = .center
        label.numberOfLines = 0
        label.font = .preferredFont(forTextStyle: .headline)
        label.adjustsFontForContentSizeCategory = true
        let picker = AVRoutePickerView()
        picker.tintColor = .label
        picker.activeTintColor = .systemYellow
        let close = UIButton(type: .system)
        close.setTitle("Готово", for: .normal)
        close.addAction(UIAction { [weak controller] _ in controller?.dismiss(animated: true) }, for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [label, picker, close])
        stack.axis = .vertical
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        controller.view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: controller.view.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.trailingAnchor, constant: -24),
            picker.heightAnchor.constraint(equalToConstant: 80), close.heightAnchor.constraint(equalToConstant: 48)
        ])
        present(controller, animated: true)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { emitRoute() }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        nativeChrome?.layout()
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        // Login, reload and server changes must not leave stale controls above a new page.
        deepLinkReady = false
        nativeChrome?.update(["visible": false])
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if sameOrigin(url) && ["/", "/index.html", "/login"].contains(url.path) {
            let file = url.path == "/login" ? "login.html" : "app.html"
            decisionHandler(.cancel)
            if let origin = server { web.load(URLRequest(url: origin.appendingPathComponent(file))) }
            return
        }
        if action.shouldPerformDownload && (sameOrigin(url) || url.scheme == "blob") { decisionHandler(.download); return }
        if action.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }
        if sameOrigin(url) { decisionHandler(.allow); return }
        if action.navigationType == .linkActivated && ["https", "http"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showFailure(error) }
    private func showFailure(_ error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, presentedViewController == nil else { return }
        let alert = UIAlertController(title: "Не удалось открыть интерфейс", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Повторить", style: .default) { _ in
            if self.server == nil { self.startBundledUI() } else { self.loadBundledUI() }
        })
        present(alert, animated: true)
    }

    // JavaScript dialogs remain functional inside WKWebView (reset/rename/etc.).
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "ОК", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "ОК", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Отмена", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "Сохранить", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let name = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let url = folder.appendingPathComponent(UUID().uuidString + "-" + name)
        downloadFiles[ObjectIdentifier(download)] = url
        completionHandler(url)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloadFiles.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        present(share, animated: true)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let url = downloadFiles.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: url) }
        showFailure(error)
    }
}


