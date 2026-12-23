import UIKit

// Real UIKit material, above the WKWebView. Labels and controls belong to the
// effect's contentView, so the glass refracts the page, never its own text.
func ymmMaterial(interactive: Bool = false) -> UIVisualEffectView {
    let surface = UIVisualEffectView()
    if #available(iOS 26.0, *), !UIAccessibility.isReduceTransparencyEnabled {
        let glass = UIGlassEffect()
        glass.isInteractive = interactive
        surface.effect = glass
        surface.cornerConfiguration = .corners(radius: .fixed(24))
    } else {
        surface.backgroundColor = .secondarySystemBackground
        surface.layer.cornerRadius = 24
        surface.layer.cornerCurve = .continuous
    }
    surface.overrideUserInterfaceStyle = .dark
    return surface
}

final class NativeChrome: NSObject {
    private weak var host: UIView?
    var action: ((String) -> Void)?
    private let albumBar = UIView()
    private let albumTitle = UILabel()
    private let albumBack = UIButton(type: .system)
    private let albumSearch = UIButton(type: .system)
    private let albumMore = UIButton(type: .system)
    private var albumVisible = false
    private let mini = ymmMaterial(interactive: true)
    private let navigation = ymmMaterial(interactive: true)
    private let title = UILabel()
    private let artist = UILabel()
    private let cover = UIImageView()
    private let like = UIButton(type: .system)
    private let play = UIButton(type: .system)
    private var tabs: [(String, UIButton, String, String)] = []
    private var notice: UIVisualEffectView?
    private var noticeTimer: DispatchWorkItem?
    private var artworkTask: URLSessionDataTask?
    private var artworkURL = ""
    private var visible = false
    private var navVisible = true

    init(host: UIView) {
        self.host = host
        super.init()
        [mini, navigation].forEach { host.addSubview($0); $0.isHidden = true }
        host.addSubview(albumBar); albumBar.isHidden = true
        albumTitle.textAlignment = .center
        albumTitle.textColor = .white
        albumTitle.font = .systemFont(ofSize: 17, weight: .semibold)
        albumTitle.lineBreakMode = .byTruncatingTail
        [albumTitle, albumBack, albumSearch, albumMore].forEach { albumBar.addSubview($0) }
        configure(albumBack, symbol: "chevron.left", label: "Назад", command: "albumBack")
        configure(albumSearch, symbol: "magnifyingglass", label: "Поиск в альбоме", command: "albumSearch")
        configure(albumMore, symbol: "ellipsis", label: "Действия с альбомом", command: "albumMore")
        [albumBack, albumSearch, albumMore].forEach {
            $0.tintColor = .white
            $0.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize: 22, weight: .regular), forImageIn: .normal)
        }
        title.font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold), maximumPointSize: 19)
        title.adjustsFontForContentSizeCategory = true
        title.textColor = .label
        title.lineBreakMode = .byTruncatingTail
        artist.font = UIFontMetrics(forTextStyle: .caption1).scaledFont(for: .systemFont(ofSize: 12), maximumPointSize: 16)
        artist.adjustsFontForContentSizeCategory = true
        artist.textColor = .secondaryLabel
        cover.contentMode = .scaleAspectFill
        cover.clipsToBounds = true
        cover.layer.cornerRadius = 8
        cover.backgroundColor = .tertiarySystemFill
        [cover, title, artist, like, play].forEach { mini.contentView.addSubview($0) }
        let openGesture = UITapGestureRecognizer(target: self, action: #selector(openPlayer))
        openGesture.cancelsTouchesInView = false
        mini.addGestureRecognizer(openGesture)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(swipePlayer))
        pan.maximumNumberOfTouches = 1
        mini.addGestureRecognizer(pan)
        openGesture.require(toFail: pan)
        configure(like, symbol: "heart", label: "Мне нравится", command: "like")
        configure(play, symbol: "play.fill", label: "Воспроизведение", command: "play")
        let items = [
            ("home", "sparkles", "Главное"), ("search", "magnifyingglass", "Поиск"),
            ("mytracks", "arrow.left.arrow.right", "Замены"), ("library", "heart", "Коллекция"),
            ("foryou", "chart.line.uptrend.xyaxis", "Для вас и Тренды"),
            ("settings", "slider.horizontal.3", "Настройки")
        ]
        for (key, symbol, label) in items {
            let button = UIButton(type: .system)
            configure(button, symbol: symbol, label: label, command: key)
            navigation.contentView.addSubview(button)
            tabs.append((key, button, symbol, label))
        }
    }

    private func configure(_ button: UIButton, symbol: String, label: String, command: String) {
        button.setImage(UIImage(systemName: symbol), for: .normal)
        button.tintColor = .label
        button.accessibilityLabel = label
        button.addAction(UIAction { [weak self] _ in self?.action?(command) }, for: .touchUpInside)
    }

    @objc private func openPlayer(_ gesture: UITapGestureRecognizer) {
        let point = gesture.location(in: mini.contentView)
        guard !like.frame.contains(point), !play.frame.contains(point) else { return }
        action?("openPlayer")
    }

    private var liftingPlayer = false
    private var slidingTrack = false

    @objc private func swipePlayer(_ gesture: UIPanGestureRecognizer) {
        let delta = gesture.translation(in: host)
        switch gesture.state {
        case .began:
            slidingTrack = abs(delta.x) > abs(delta.y)
            liftingPlayer = !slidingTrack && delta.y < 0 && navVisible
            fallthrough
        case .changed:
            if liftingPlayer {
                mini.frame.origin.y = max(0, (host?.bounds.height ?? 0) - (host?.safeAreaInsets.bottom ?? 0) - 136 + min(0, delta.y))
                action?("lift:\(Int(max(0, mini.frame.maxY)))")
            } else if slidingTrack {
                mini.contentView.transform = CGAffineTransform(translationX: delta.x * 0.65, y: 0)
            }
        case .ended, .cancelled, .failed:
            if liftingPlayer {
                let open = gesture.state == .ended && (delta.y < -160 || (delta.y < -40 && gesture.velocity(in: host).y < -480))
                liftingPlayer = false
                mini.isHidden = !visible
                layout()
                action?(open ? "liftOpen" : "liftCancel")
            } else if slidingTrack {
                slidingTrack = false
                if gesture.state == .ended && abs(delta.x) > 46 { action?(delta.x < 0 ? "next" : "prev") }
                UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.22) {
                    self.mini.contentView.transform = .identity
                }
            }
        default: break
        }
    }

    func update(_ state: [String: Any]) {
        let album = state["albumHeader"] as? [String: Any] ?? [:]
        albumVisible = album["visible"] as? Bool ?? false
        albumBar.isHidden = !albumVisible
        albumTitle.text = album["title"] as? String ?? ""
        albumBar.backgroundColor = (album["collapsed"] as? Bool ?? false) ? UIColor(white: 0.04, alpha: 0.97) : .clear
        visible = state["visible"] as? Bool ?? false
        navVisible = state["navigation"] as? Bool ?? true
        mini.isHidden = !visible && !liftingPlayer
        navigation.isHidden = !visible || !navVisible
        title.text = state["title"] as? String ?? "Нет трека"
        artist.text = state["artist"] as? String ?? ""
        let liked = state["liked"] as? Bool ?? false
        let playing = state["playing"] as? Bool ?? false
        like.setImage(UIImage(systemName: liked ? "heart.fill" : "heart"), for: .normal)
        like.tintColor = liked ? .systemRed : .label
        like.accessibilityLabel = liked ? "Убрать из избранного" : "Добавить в избранное"
        play.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill"), for: .normal)
        play.accessibilityLabel = playing ? "Пауза" : "Воспроизведение"
        let selected = state["selected"] as? String ?? "home"
        let visibleTabs = state["tabs"] as? [String] ?? tabs.map { $0.0 }
        let labels = state["tabLabels"] as? Bool ?? true
        let imageSize = min(32, (labels ? 20 : 24) + max(0, 6 - visibleTabs.count) * 2)
        for (key, button, symbol, label) in tabs {
            button.isHidden = !visibleTabs.contains(key)
            var style = UIButton.Configuration.plain()
            style.contentInsets = .zero
            style.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: CGFloat(imageSize)))
            style.imagePlacement = .top
            style.imagePadding = 3
            style.title = labels ? label : nil
            style.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
                var attributes = incoming
                attributes.font = .systemFont(ofSize: 8, weight: .semibold)
                return attributes
            }
            style.baseForegroundColor = key == selected ? .label : .secondaryLabel
            button.configuration = style
            button.titleLabel?.numberOfLines = 1
            button.titleLabel?.adjustsFontSizeToFitWidth = true
            button.accessibilityTraits = key == selected ? [.button, .selected] : .button
        }
        let text = state["cover"] as? String ?? ""
        if text != artworkURL {
            artworkURL = text
            artworkTask?.cancel()
            cover.image = nil
            if text.hasPrefix("data:image/jpeg;base64,"), text.count < 256 * 1024,
               let data = Data(base64Encoded: String(text.dropFirst("data:image/jpeg;base64,".count))) {
                cover.image = UIImage(data: data)
            } else if let url = URL(string: text), url.scheme == "https" {
                artworkTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                    guard let data = data, data.count < 8 * 1024 * 1024, let image = UIImage(data: data) else { return }
                    DispatchQueue.main.async {
                        guard self?.artworkURL == text else { return }
                        self?.cover.image = image
                    }
                }
                artworkTask?.resume()
            }
        }
        layout()
    }

    func layout() {
        guard let host = host else { return }
        let top = host.safeAreaInsets.top
        let barWidth = host.bounds.width
        albumBar.frame = CGRect(x: 0, y: 0, width: barWidth, height: top + 48)
        albumBack.frame = CGRect(x: 4, y: top, width: 48, height: 44)
        albumMore.frame = CGRect(x: barWidth - 52, y: top, width: 48, height: 44)
        albumSearch.frame = CGRect(x: barWidth - 100, y: top, width: 48, height: 44)
        albumTitle.frame = CGRect(x: 92, y: top, width: max(0, barWidth - 184), height: 44)
        let width = min(host.bounds.width - 32, 520)
        let x = (host.bounds.width - width) / 2
        let bottom = host.bounds.height - host.safeAreaInsets.bottom - 8
        navigation.frame = CGRect(x: x, y: bottom - 58, width: width, height: 58)
        if !liftingPlayer { mini.frame = CGRect(x: x, y: bottom - (navVisible ? 128 : 62), width: width, height: 62) }
        cover.frame = CGRect(x: 10, y: 9, width: 44, height: 44)
        title.frame = CGRect(x: 64, y: 9, width: max(20, width - 164), height: 24)
        artist.frame = CGRect(x: 64, y: 33, width: max(20, width - 164), height: 20)
        like.frame = CGRect(x: width - 96, y: 7, width: 44, height: 48)
        play.frame = CGRect(x: width - 50, y: 7, width: 44, height: 48)
        let shown = tabs.filter { !$0.1.isHidden }
        let itemWidth = width / CGFloat(max(1, shown.count))
        for (index, item) in shown.enumerated() {
            item.1.frame = CGRect(x: CGFloat(index) * itemWidth, y: 5, width: itemWidth, height: 48)
        }
    }

    func showNotice(_ payload: [String: Any]) {
        guard let host = host, let text = payload["message"] as? String, !text.isEmpty else { return }
        noticeTimer?.cancel()
        notice?.removeFromSuperview()
        let surface = ymmMaterial()
        if payload["glass"] as? Bool == false {
            surface.effect = nil
            surface.backgroundColor = .secondarySystemBackground
            surface.layer.cornerRadius = 24
            surface.layer.cornerCurve = .continuous
        }
        let label = UILabel()
        label.text = String(text.prefix(500))
        label.numberOfLines = 0
        label.font = .preferredFont(forTextStyle: .subheadline)
        label.adjustsFontForContentSizeCategory = true
        label.textColor = .label
        let kind = payload["kind"] as? String ?? "success"
        let symbol = kind == "error" ? "exclamationmark.circle" : kind == "progress" ? "arrow.triangle.2.circlepath" : "checkmark"
        let icon = UIImageView(image: UIImage(systemName: symbol))
        icon.tintColor = kind == "error" ? .systemOrange : .secondaryLabel
        let close = UIButton(type: .system)
        close.setImage(UIImage(systemName: "xmark"), for: .normal)
        close.tintColor = .secondaryLabel
        close.accessibilityLabel = "Закрыть уведомление"
        close.addAction(UIAction { [weak self, weak surface] _ in
            if let surface = surface { self?.dismissNotice(surface) }
        }, for: .touchUpInside)
        [icon, label, close].forEach { surface.contentView.addSubview($0); $0.translatesAutoresizingMaskIntoConstraints = false }
        surface.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(surface)
        NSLayoutConstraint.activate([
            surface.topAnchor.constraint(equalTo: host.safeAreaLayoutGuide.topAnchor, constant: 12),
            surface.centerXAnchor.constraint(equalTo: host.centerXAnchor),
            surface.widthAnchor.constraint(lessThanOrEqualToConstant: 460),
            surface.leadingAnchor.constraint(greaterThanOrEqualTo: host.leadingAnchor, constant: 16),
            surface.trailingAnchor.constraint(lessThanOrEqualTo: host.trailingAnchor, constant: -16),
            icon.leadingAnchor.constraint(equalTo: surface.contentView.leadingAnchor, constant: 16),
            icon.centerYAnchor.constraint(equalTo: surface.contentView.centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 22), icon.heightAnchor.constraint(equalToConstant: 22),
            label.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 12),
            label.topAnchor.constraint(equalTo: surface.contentView.topAnchor, constant: 16),
            label.bottomAnchor.constraint(equalTo: surface.contentView.bottomAnchor, constant: -16),
            close.leadingAnchor.constraint(equalTo: label.trailingAnchor, constant: 8),
            close.trailingAnchor.constraint(equalTo: surface.contentView.trailingAnchor, constant: -6),
            close.centerYAnchor.constraint(equalTo: surface.contentView.centerYAnchor),
            close.widthAnchor.constraint(equalToConstant: 44), close.heightAnchor.constraint(equalToConstant: 44),
            surface.heightAnchor.constraint(greaterThanOrEqualToConstant: 58)
        ])
        notice = surface
        surface.alpha = 0
        surface.transform = UIAccessibility.isReduceMotionEnabled ? .identity : CGAffineTransform(translationX: 0, y: -8)
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0.1 : 0.28) {
            surface.alpha = 1; surface.transform = .identity
        }
        UIAccessibility.post(notification: .announcement, argument: label.text)
        let delay = min(8, max(3.4, (payload["duration"] as? Double ?? 3400) / 1000))
        let timer = DispatchWorkItem { [weak self, weak surface] in if let surface = surface { self?.dismissNotice(surface) } }
        noticeTimer = timer
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: timer)
    }

    private func dismissNotice(_ surface: UIVisualEffectView) {
        guard notice === surface else { return }
        noticeTimer?.cancel()
        UIView.animate(withDuration: 0.16, animations: { surface.alpha = 0 }) { [weak self] _ in
            surface.removeFromSuperview()
            if self?.notice === surface { self?.notice = nil }
        }
    }
}

