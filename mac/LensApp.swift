import AppKit
import UniformTypeIdentifiers
import WebKit

private let product = "QuotaLens Lite"
private let summaryLimit = 8 * 1024 * 1024

private struct Request: Decodable {
    let type: String
    let json: String?
    let png: String?
}

final class LensApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private(set) var page: WKWebView!
    private var scanner: Process?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let url = Bundle.main.url(forResource: "index", withExtension: "html"),
              let html = try? String(contentsOf: url, encoding: .utf8) else {
            let alert = NSAlert()
            alert.messageText = "找不到应用页面，请重新安装 QuotaLens Lite。"
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        installMenu()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.userContentController.add(self, name: "lens")
        page = WKWebView(frame: .zero, configuration: config)
        page.navigationDelegate = self
        page.allowsLinkPreview = false

        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1200, height: 860)
        let size = NSSize(width: min(1160, screen.width - 24), height: min(800, screen.height - 56))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = product
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: min(size.width, 820), height: min(size.height, 600))
        window.contentView = page
        window.center()
        window.makeKeyAndOrderFront(nil)
        if #available(macOS 14.0, *) { NSApp.activate() }
        else { NSApp.activate(ignoringOtherApps: true) }
        page.loadHTMLString(html, baseURL: nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        if let process = scanner, process.isRunning { process.terminate() }
        page?.configuration.userContentController.removeScriptMessageHandler(forName: "lens")
    }

    private func installMenu() {
        let bar = NSMenu()
        func submenu(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
            return menu
        }
        let app = submenu(product)
        app.addItem(withTitle: "关于 " + product, action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 " + product, action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出 " + product, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = submenu("编辑")
        edit.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let view = submenu("窗口")
        view.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        view.addItem(withTitle: "关闭", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.mainMenu = bar
    }

    // The inline page is the only document. Block all link-driven navigation.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let local = action.targetFrame?.isMainFrame == true && action.request.url?.absoluteString == "about:blank"
        decisionHandler(local && action.navigationType == .other ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.name == "lens",
              let raw = message.body as? String,
              let request = try? JSONDecoder().decode(Request.self, from: Data(raw.utf8)) else { return }
        let action = request.type
        switch action {
        case "scan":
            scan()
        case "updates":
            // Only an explicit update action can open the fixed release page.
            if let url = URL(string: "https://github.com/crackbomb/QuotaLens-Lite/releases/latest"),
               NSWorkspace.shared.open(url) { done(action) }
            else { fail(action) }
        case "openSummary":
            openSummary()
        case "saveSummary":
            guard let json = request.json, json.utf8.count < summaryLimit else { fail(action); return }
            save(Data(json.utf8), as: .json, action: action)
        case "saveCard", "copyCard":
            guard let base64 = request.png, let png = Data(base64Encoded: base64),
                  png.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) else { fail(action); return }
            if action == "saveCard" {
                save(png, as: .png, action: action)
            } else {
                // Keep the original PNG and offer TIFF to native paste targets.
                let image = NSPasteboardItem()
                image.setData(png, forType: .png)
                if let tiff = NSImage(data: png)?.tiffRepresentation { image.setData(tiff, forType: .tiff) }
                let clipboard = NSPasteboard.general
                clipboard.clearContents()
                if clipboard.writeObjects([image]) { done(action) }
                else { fail(action) }
            }
        default:
            break
        }
    }

    private func send(_ envelope: [String: Any]) {
        guard let bytes = try? JSONSerialization.data(withJSONObject: envelope),
              let json = String(data: bytes, encoding: .utf8) else { return }
        page.evaluateJavaScript("window.lensReceive(" + json + ")", completionHandler: nil)
    }

    private func done(_ action: String) { send(["type": "done", "action": action]) }
    private func fail(_ action: String) { send(["type": "error", "action": action]) }

    private func scan() {
        guard scanner == nil else { return }
        guard let bin = Bundle.main.executableURL?.deletingLastPathComponent() else { fail("scan"); return }
        let process = Process()
        process.executableURL = bin.appendingPathComponent("meter")
        var env = ["HOME": NSHomeDirectory()]
        for key in ["CODEX_HOME", "TZ"] {
            if let value = getenv(key) { env[key] = String(cString: value) }
        }
        process.environment = env
        process.standardInput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        let pipe = Pipe()
        process.standardOutput = pipe
        do { try process.run() } catch { fail("scan"); return }
        scanner = process
        DispatchQueue.global(qos: .userInitiated).async {
            // Drain while running, since a long history can exceed the pipe buffer.
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            let object = try? JSONSerialization.jsonObject(with: data)
            DispatchQueue.main.async {
                self.scanner = nil
                guard process.terminationStatus == 0, let summary = object as? [String: Any] else {
                    self.fail("scan")
                    return
                }
                self.send(["type": "result", "data": summary])
            }
        }
    }

    private func save(_ data: Data, as kind: UTType, action: String) {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [kind]
        panel.nameFieldStringValue = kind == .png ? "QuotaLens.png" : "QuotaLens-Summary.json"
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { self.send(["type": "cancel"]); return }
            do {
                try data.write(to: url, options: .atomic)
                self.done(action)
            } catch { self.fail(action) }
        }
    }

    private func openSummary() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { self.send(["type": "cancel"]); return }
            do {
                let meta = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
                guard meta.isRegularFile == true, let size = meta.fileSize, size < summaryLimit else {
                    self.fail("openSummary")
                    return
                }
                let bytes = try Data(contentsOf: url)
                guard bytes.count < summaryLimit, let json = String(data: bytes, encoding: .utf8) else {
                    self.fail("openSummary")
                    return
                }
                self.send(["type": "imported", "json": json])
            } catch { self.fail("openSummary") }
        }
    }
}
