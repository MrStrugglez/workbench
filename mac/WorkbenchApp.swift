// Workbench as a Mac app: starts the local server when it opens, shows the page in its own window, and stops the
// server when it quits (asking first if Claude is working in a chat). Links that leave Workbench open in the
// default browser or VS Code. The page's notifications become Mac notifications; its count of what's waiting on you is the Dock badge.
//
// Build with mac/build.sh, which puts the app at ../Workbench.app (next to the workbench script it runs).

import Cocoa
import UserNotifications
import WebKit

let pageURL = URL(string: "http://127.0.0.1:47824/")!
let folder = Bundle.main.bundleURL.deletingLastPathComponent()
let script = folder.appendingPathComponent("workbench").path

// The page's Notification API, passed on to the app, and a flag so the page knows it runs inside the app.
let bridgeScript = """
window.workbenchApp = true;
window.Notification = class {
  static get permission() { return 'granted'; }
  static requestPermission() { return Promise.resolve('granted'); }
  constructor(title, options) { window.webkit.messageHandlers.notify.postMessage({ title: String(title), body: String(options?.body || '') }); }
  close() {}
};
"""

@discardableResult
func runScript(_ arguments: [String]) -> (status: Int32, output: String) {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/bash")
    process.arguments = [script] + arguments
    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = pipe
    do {
        try process.run()
    } catch {
        return (1, error.localizedDescription)
    }
    process.waitUntilExit()
    let output = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
    return (process.terminationStatus, output)
}

func isClaudeWorking() -> Bool {
    var working = false
    let done = DispatchSemaphore(value: 0)
    var request = URLRequest(url: pageURL.appendingPathComponent("api/version"))
    request.timeoutInterval = 2
    URLSession.shared.dataTask(with: request) { data, _, _ in
        if let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            working = json["runningChats"] as? Bool ?? false
        }
        done.signal()
    }.resume()
    _ = done.wait(timeout: .now() + 3)
    return working
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var webView: WKWebView!
    var titleObservation: NSKeyValueObservation?
    var quitConfirmed = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        let started = runScript(["start"])
        guard started.status == 0 else {
            let alert = NSAlert()
            alert.messageText = "Workbench didn't start"
            alert.informativeText = started.output
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        buildWindow()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func buildWindow() {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addUserScript(WKUserScript(source: bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        configuration.userContentController.add(self, name: "notify")
        configuration.userContentController.add(self, name: "quit")
        configuration.userContentController.add(self, name: "badge")

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isInspectable = true
        webView.allowsMagnification = true
        webView.allowsBackForwardNavigationGestures = true
        NSEvent.addLocalMonitorForEvents(matching: .otherMouseUp) { [weak self] event in
            if event.buttonNumber == 3 { self?.goBack(); return nil }
            if event.buttonNumber == 4 { self?.goForward(); return nil }
            return event
        }

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1500, height: 950),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Workbench"
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("WorkbenchWindow")
        window.isReleasedWhenClosed = false
        window.makeKeyAndOrderFront(nil)
        titleObservation = webView.observe(\.title) { [weak self] view, _ in
            self?.window.title = view.title?.isEmpty == false ? view.title! : "Workbench"
        }
        webView.load(URLRequest(url: pageURL))
    }

    func buildMenu() {
        let main = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Hide Workbench", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Workbench", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        main.addItem(editItem)

        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "Hard Reload", action: #selector(hardReload), keyEquivalent: "R")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(zoomIn), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(zoomOut), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(actualSize), keyEquivalent: "0")
        viewItem.submenu = viewMenu
        main.addItem(viewItem)

        let historyItem = NSMenuItem()
        let historyMenu = NSMenu(title: "History")
        historyMenu.addItem(withTitle: "Back", action: #selector(goBack), keyEquivalent: "[")
        historyMenu.addItem(withTitle: "Forward", action: #selector(goForward), keyEquivalent: "]")
        historyItem.submenu = historyMenu
        main.addItem(historyItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowItem.submenu = windowMenu
        main.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = main
    }

    @objc func reload() { webView.reload() }
    @objc func goBack() { if webView.canGoBack { webView.goBack() } }
    @objc func goForward() { if webView.canGoForward { webView.goForward() } }

    @objc func hardReload() {
        let types = WKWebsiteDataStore.allWebsiteDataTypes().subtracting([WKWebsiteDataTypeLocalStorage, WKWebsiteDataTypeIndexedDBDatabases])
        WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast) { [weak self] in
            self?.webView.reloadFromOrigin()
        }
    }

    @objc func zoomIn() { webView.pageZoom = min(webView.pageZoom + 0.1, 2) }
    @objc func zoomOut() { webView.pageZoom = max(webView.pageZoom - 0.1, 0.5) }
    @objc func actualSize() { webView.pageZoom = 1 }

    // Closing the window keeps Workbench running; clicking the Dock icon brings the window back.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { window?.makeKeyAndOrderFront(nil) }
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if !quitConfirmed && isClaudeWorking() {
            let alert = NSAlert()
            alert.messageText = "Stop Workbench?"
            alert.informativeText = "Claude is working in a chat. Quitting stops it too; you can pick the chat up again next time."
            alert.addButton(withTitle: "Quit")
            alert.addButton(withTitle: "Cancel")
            if alert.runModal() != .alertFirstButtonReturn { return .terminateCancel }
        }
        runScript(["stop", "--force"])
        return .terminateNow
    }

    // Messages from the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "quit" {
            NSApp.terminate(nil)
            return
        }
        // The badge counts the prompts and questions waiting on you, so it clears as you answer them.
        if message.name == "badge" {
            let count = (message.body as? Int) ?? 0
            NSApp.dockTile.badgeLabel = count > 0 ? String(count) : nil
            return
        }
        guard message.name == "notify", let body = message.body as? [String: String], !NSApp.isActive else { return }
        NSApp.requestUserAttention(.informationalRequest)
        let content = UNMutableNotificationContent()
        content.title = body["title"] ?? "Workbench"
        content.body = body["body"] ?? ""
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }

    // Links that leave Workbench (GitLab, VS Code) open outside the app.

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.host != pageURL.host || url.port != pageURL.port {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    // If the page can't load (the server stopped), say so instead of showing a blank window.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        webView.loadHTMLString("""
        <body style="font:15px -apple-system;text-align:center;margin-top:30vh;color:#888;background:#0d1117">
        <h2 style="color:#ddd">Workbench isn't running</h2><p>Quit and open the app again.</p></body>
        """, baseURL: nil)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
