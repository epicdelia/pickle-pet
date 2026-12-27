// Pickle Pet notch overlay: an always-on-top window hanging under the
// MacBook notch. Click tucks the pet into the notch / brings it back out,
// drag slides it around (position remembered), and finished T3 runs post
// macOS notifications.
import Darwin
import Cocoa
import WebKit
import UserNotifications

// Hold a process-wide lock so direct launches and launchd cannot create twins.
let petLockPath = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("pickle-pet/.desktop-instance.lock").path
let petLockFD = open(petLockPath, O_CREAT | O_RDWR, S_IRUSR | S_IWUSR)
guard petLockFD >= 0, flock(petLockFD, LOCK_EX | LOCK_NB) == 0 else { exit(0) }

let PET_URL = URL(string: "http://127.0.0.1:4521/notch")!
let DASH_URL = URL(string: "http://127.0.0.1:4521/")!
let FULL = NSSize(width: 380, height: 178)
let TAB = NSSize(width: 140, height: 26)   // the glowing handle peeking out
let POS_KEY = "PicklePetOrigin"

// WKWebView eats mouse drags, so hand them to the window: press-and-drag
// anywhere on the pet moves it. A plain click still reaches the page (tuck).
final class DragWebView: WKWebView {
    override func mouseDragged(with event: NSEvent) {
        window?.performDrag(with: event)
    }
}

// Local screen-time sampler: every 5 s, credit the frontmost app unless the
// Mac is idle. Written to ~/pickle-pet/screentime.json; never leaves the Mac.
final class ScreenTime {
    let file = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("pickle-pet/screentime.json")
    var data: [String: [String: Double]] = [:]   // "yyyy-MM-dd" -> app -> seconds
    var unsaved = 0
    let fmt: DateFormatter = {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; return f
    }()

    init() {
        if let raw = try? Data(contentsOf: file),
           let parsed = try? JSONSerialization.jsonObject(with: raw) as? [String: [String: Double]] {
            data = parsed
        }
    }

    func idleSeconds() -> Double {
        let types: [CGEventType] = [.mouseMoved, .keyDown, .leftMouseDown,
                                    .rightMouseDown, .scrollWheel]
        return types.map {
            CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: $0)
        }.min() ?? 0
    }

    func sample() {
        guard idleSeconds() < 60,
              let app = NSWorkspace.shared.frontmostApplication?.localizedName else { return }
        let day = fmt.string(from: Date())
        data[day, default: [:]][app, default: 0] += 5
        unsaved += 1
        if unsaved >= 6 { save() }
    }

    func save() {
        unsaved = 0
        // keep two weeks
        let keep = data.keys.sorted().suffix(14)
        data = data.filter { keep.contains($0.key) }
        if let raw = try? JSONSerialization.data(withJSONObject: data,
                                                 options: [.sortedKeys]) {
            try? raw.write(to: file, options: .atomic)
        }
    }

    // Journal entries touched since Monday (mtimes only, content never read).
    // Runs in the app because launchd daemons are denied ~/Documents by TCC.
    func countJournal() {
        let fm = FileManager.default
        let vault = fm.homeDirectoryForCurrentUser
            .appendingPathComponent("Documents/Journal")
        var cal = Calendar(identifier: .iso8601)
        cal.timeZone = .current
        let comps = cal.dateComponents([.yearForWeekOfYear, .weekOfYear], from: Date())
        let monday = cal.date(from: comps) ?? Date()
        var count = 0
        if let walker = fm.enumerator(at: vault,
                                      includingPropertiesForKeys: [.contentModificationDateKey]) {
            for case let url as URL in walker where url.pathExtension == "md" {
                if let mtime = try? url.resourceValues(
                       forKeys: [.contentModificationDateKey]).contentModificationDate,
                   mtime >= monday { count += 1 }
            }
        }
        let obj: [String: Any] = ["date": fmt.string(from: Date()), "week_count": count]
        if let raw = try? JSONSerialization.data(withJSONObject: obj) {
            try? raw.write(to: fm.homeDirectoryForCurrentUser
                .appendingPathComponent("pickle-pet/journal-count.json"), options: .atomic)
        }
    }
}

final class Bridge: NSObject, WKScriptMessageHandler {
    weak var app: AppDelegate?

    func userContentController(_ c: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        switch message.name {
        case "open":
            NSWorkspace.shared.open(DASH_URL)
        case "tuck":
            app?.setTucked(message.body as? Bool ?? true)
        case "notify":
            guard let dict = message.body as? [String: Any] else { return }
            app?.notify(title: (dict["title"] as? String) ?? "Pickle Pet",
                        body: (dict["body"] as? String) ?? "",
                        sound: (dict["sound"] as? String) ?? "Glass")
        default: break
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    let bridge = Bridge()
    var tucked = false
    var notifGranted = false
    let screenTime = ScreenTime()

    func applicationDidFinishLaunching(_ note: Notification) {
        guard window == nil else { return }
        bridge.app = self
        let screen = NSScreen.screens.first { $0.frame.origin == .zero } ?? NSScreen.main!

        // Default: hanging from the bottom of the menu bar, centered under the notch.
        var origin = NSPoint(x: screen.frame.midX - FULL.width / 2,
                             y: screen.visibleFrame.maxY - FULL.height)
        if let saved = UserDefaults.standard.string(forKey: POS_KEY) {
            let p = NSPointFromString(saved)
            if NSScreen.screens.contains(where: { $0.frame.insetBy(dx: -40, dy: -40)
                    .contains(NSRect(origin: p, size: FULL)) }) {
                origin = p
            }
        }

        window = NSWindow(contentRect: NSRect(origin: origin, size: FULL),
                          styleMask: [.borderless], backing: .buffered, defer: false)
        window.level = .statusBar
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.isMovableByWindowBackground = true
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        window.delegate = self

        let config = WKWebViewConfiguration()
        for name in ["notify", "open", "tuck"] {
            config.userContentController.add(bridge, name: name)
        }
        webView = DragWebView(frame: NSRect(origin: .zero, size: FULL), configuration: config)
        webView.setValue(false, forKey: "drawsBackground")
        webView.autoresizingMask = [.width, .height]
        window.contentView = webView
        window.orderFrontRegardless()

        if Bundle.main.bundleIdentifier != nil {
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                self.notifGranted = settings.authorizationStatus == .authorized
            }
        }

        load()
        Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            if self?.webView.url == nil { self?.load() }
        }
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.screenTime.sample()
        }
        screenTime.countJournal()
        Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in
            self?.screenTime.countJournal()
        }
    }

    func load() { webView.load(URLRequest(url: PET_URL)) }

    // Slide into / out of the notch, keeping the top edge and center fixed.
    func setTucked(_ tuck: Bool) {
        guard tuck != tucked else { return }
        tucked = tuck
        let size = tuck ? TAB : FULL
        let old = window.frame
        let frame = NSRect(x: old.midX - size.width / 2,
                           y: old.maxY - size.height,
                           width: size.width, height: size.height)
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = 0.3
            ctx.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            window.animator().setFrame(frame, display: true)
        }
    }

    func windowDidMove(_ notification: Notification) {
        guard !tucked else { return }
        UserDefaults.standard.set(NSStringFromPoint(window.frame.origin), forKey: POS_KEY)
    }

    func notify(title: String, body: String, sound: String) {
        let settingsURL = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("pickle-pet/comfort-settings.json")
        if let raw = try? Data(contentsOf: settingsURL),
           let data = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
           let until = data["quiet_until"] as? Double,
           until > Date().timeIntervalSince1970 { return }

        if notifGranted {
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = UNNotificationSound(named: UNNotificationSoundName(sound + ".aiff"))
            let req = UNNotificationRequest(identifier: UUID().uuidString,
                                            content: content, trigger: nil)
            UNUserNotificationCenter.current().add(req)
        } else {
            let esc = { (s: String) in s.replacingOccurrences(of: "\\", with: "\\\\")
                                        .replacingOccurrences(of: "\"", with: "\\\"") }
            let script = "display notification \"\(esc(body))\" with title \"\(esc(title))\""
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
            p.arguments = ["-e", script]
            try? p.run()
            NSSound(named: NSSound.Name(sound))?.play()
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory) // no Dock icon, no menu bar entry
let delegate = AppDelegate()
app.delegate = delegate
app.run()
