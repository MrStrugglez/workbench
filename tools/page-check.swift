// Loads a Workbench page in an off-screen WebKit view, as the app shows it, and prints what went wrong as JSON:
//
//   page-check <url> [seconds to watch, default 4] [probe: a JavaScript expression]
//   → {"loaded": true, "ready": true, "errors": [...], "requests": [{"status": 503, "url": "/api/x"}, ...],
//      "views": ["dashboard", ...]}
//
// errors: uncaught errors, unhandled promise rejections, console.error (which WB.emit's guard logs to) and files that
// failed to load. requests: fetches answered 400 or more, or not at all (status 0). ready: WB.emit('ready') ran.
// views: the sidebar's views (WB.rail.items()), so the test knows which to check. probe: the expression's value at
// the end, if one was given (as "probe", JSON); a promise is waited for.
// PAGE_SIZE=1512x945 in the environment sets the window's size; PAGE_SHOT=/path/to.png keeps a picture of the page
// as it is after the probe; PAGE_DARK=1 or 0 picks the theme; PAGE_FRAMES=1 runs the page as if it were on screen, frame by
// frame (animation frames, resize observers, polling).
// With PAGE_FRAMES a probe can also press real keys and the real mouse button, which do what they do in the app (Return presses the
// focused button, say): await webkit.messageHandlers.hand.postMessage({ key: 'Enter', command: true, control, shift, option, repeat })
// or ({ mouse: 'down' | 'drag' | 'up' | 'move', x, y }). They go to this page's own view only, never to the system.
// Built and run by tests/test_page.py and tests/ticket_page.py.

import AppKit
import WebKit

let watchScript = """
(() => {
  const report = (kind, value) => window.webkit.messageHandlers.check.postMessage({ kind, value });
  const text = (value) => value instanceof Error ? `${value.message}\\n${value.stack || ''}` : String(value);
  window.addEventListener('error', (event) => {
    if (event.target && event.target !== window) {
      report('error', `couldn't load ${event.target.src || event.target.href || event.target.tagName}`);
    } else {
      report('error', `${event.message} (${event.filename}:${event.lineno})`);
    }
  }, true);
  window.addEventListener('unhandledrejection', (event) => report('error', `unhandled: ${text(event.reason)}`));
  const consoleError = console.error;
  console.error = (...args) => { report('error', args.map(text).join(' ')); consoleError.apply(console, args); };
  const realFetch = window.fetch;
  window.fetch = async (...args) => {
    const url = String(args[0]?.url || args[0]);
    try {
      const response = await realFetch(...args);
      if (response.status >= 400) report('request', { status: response.status, url });
      return response;
    } catch (error) {
      report('request', { status: 0, url });
      throw error;
    }
  };
  let wb;
  Object.defineProperty(window, 'WB', {
    configurable: true,
    get: () => wb,
    set(value) {
      wb = value;
      const emit = value.emit;
      value.emit = function (name, ...rest) {
        if (name === 'ready') report('ready', true);
        return emit.call(this, name, ...rest);
      };
    },
  });
})();
"""

final class Checker: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  var loaded = false
  var ready = false
  var errors: [String] = []
  var requests: [[String: Any]] = []
  var views: [String] = []
  var probe: Any = NSNull()

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any], let kind = body["kind"] as? String else { return }
    switch kind {
    case "ready": ready = true
    case "request": if let request = body["value"] as? [String: Any] { requests.append(request) }
    default: errors.append("\(body["value"] ?? "")")
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded = true }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    errors.append("page didn't load: \(error.localizedDescription)")
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    errors.append("page didn't load: \(error.localizedDescription)")
  }

  func report() -> String {
    let result: [String: Any] = ["loaded": loaded, "ready": ready, "errors": errors, "requests": requests, "views": views, "probe": probe]
    let data = try! JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
    return String(data: data, encoding: .utf8)!
  }
}

let arguments = CommandLine.arguments
guard arguments.count >= 2, let url = URL(string: arguments[1]) else {
  FileHandle.standardError.write("usage: page-check <url> [seconds]\n".data(using: .utf8)!)
  exit(2)
}
let seconds = arguments.count >= 3 ? Double(arguments[2]) ?? 4 : 4
let probe = arguments.count >= 4 ? arguments[3] : "null"

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let checker = Checker()
let configuration = WKWebViewConfiguration()
configuration.websiteDataStore = .nonPersistent()
configuration.userContentController.add(checker, name: "check")
configuration.userContentController.addUserScript(
  WKUserScript(source: watchScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))

// A key or the mouse, as the view gets them from the window.
final class Hand: NSObject, WKScriptMessageHandlerWithReply {
  let keys: [String: (String, UInt16)] = ["Enter": ("\r", 36), " ": (" ", 49), "Escape": ("\u{1b}", 53), "Tab": ("\t", 48), "Backspace": ("\u{7f}", 51),
                                         "ArrowDown": ("\u{F701}", 125), "ArrowUp": ("\u{F700}", 126)]
  let codes: [Character: UInt16] = ["a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
                                    "1": 18, "2": 19, "3": 20, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, "/": 44, "n": 45, "m": 46]

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
    guard let wanted = message.body as? [String: Any], let view = message.webView, let window = view.window else { return (nil, "nothing to press") }
    window.makeFirstResponder(view)
    if let mouse = wanted["mouse"] as? String { return press(mouse, at: wanted, in: view, window) }
    guard let key = wanted["key"] as? String else { return (nil, "no key") }
    let on = { (name: String) in wanted[name] as? Bool ?? false }
    var flags: NSEvent.ModifierFlags = []
    if on("command") { flags.insert(.command) }
    if on("control") { flags.insert(.control) }
    if on("option") { flags.insert(.option) }
    if on("shift") || (key.count == 1 && key != key.lowercased()) { flags.insert(.shift) }
    let (text, code) = keys[key] ?? (key, codes[Character(key.lowercased())] ?? 0)
    for type in [NSEvent.EventType.keyDown, .keyUp] {
      guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                                         context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: on("repeat") && type == .keyDown, keyCode: code) else { return (nil, "no event") }
      if type == .keyDown {
        if !(flags.contains(.command) && view.performKeyEquivalent(with: event)) { view.keyDown(with: event) }
      } else { view.keyUp(with: event) }
    }
    return (true, nil)
  }

  func press(_ what: String, at wanted: [String: Any], in view: WKWebView, _ window: NSWindow) -> (Any?, String?) {
    let types: [String: NSEvent.EventType] = ["down": .leftMouseDown, "drag": .leftMouseDragged, "up": .leftMouseUp, "move": .mouseMoved]
    guard let type = types[what], let x = wanted["x"] as? Double, let y = wanted["y"] as? Double,
          let event = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: Double(view.bounds.height) - y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                         windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: what == "move" ? 0 : 1, pressure: 1) else { return (nil, "no event") }
    switch type {
    case .leftMouseDown: view.mouseDown(with: event)
    case .leftMouseDragged: view.mouseDragged(with: event)
    case .leftMouseUp: view.mouseUp(with: event)
    default: view.mouseMoved(with: event)
    }
    return (true, nil)
  }
}

let environment = ProcessInfo.processInfo.environment
if environment["PAGE_FRAMES"] != nil { configuration.userContentController.addScriptMessageHandler(Hand(), contentWorld: .page, name: "hand") }
let size = (environment["PAGE_SIZE"] ?? "1400x900").split(separator: "x").compactMap { Double($0) }
if let dark = environment["PAGE_DARK"] { app.appearance = NSAppearance(named: dark == "0" ? .aqua : .darkAqua) }

// Off screen, WebKit doesn't move transitions along, so with a size given (to look at the layout) there are none.
if environment["PAGE_SIZE"] != nil {
  let still = "const s = document.createElement('style'); s.textContent = '* { transition: none !important; }'; document.documentElement.append(s);"
  configuration.userContentController.addUserScript(WKUserScript(source: still, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
}

// Placed off every screen, but still a window, so the page's timers and layout run as they do in the app.
let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: size[0], height: size[1]), styleMask: [.borderless],
                      backing: .buffered, defer: false)
let webView = WKWebView(frame: window.contentView!.bounds, configuration: configuration)
webView.navigationDelegate = checker
// Off every screen a page counts as hidden: no frames, no resize observers, no polling. This has it drawn as if it were seen.
if environment["PAGE_FRAMES"] != nil { webView.setValue(false, forKey: "windowOcclusionDetectionEnabled") }
window.contentView!.addSubview(webView)
window.orderBack(nil)
webView.load(URLRequest(url: url))

DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
  // The probe may answer a promise (an async check), which is waited for.
  let script = "const probe = await (async () => { try { return await (\(probe)); } catch (error) { return `probe failed: ${error}`; } })(); return JSON.stringify({ views: (window.WB?.rail?.items?.() || []).map((item) => item.id), probe });"
  webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
    if case .success(let value) = result, let text = value as? String, let data = text.data(using: .utf8),
       let found = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? [String: Any] {
      checker.views = found["views"] as? [String] ?? []
      checker.probe = found["probe"] ?? NSNull()
    }
    guard let path = environment["PAGE_SHOT"] else {
      print(checker.report())
      exit(0)
    }
    webView.takeSnapshot(with: nil) { image, _ in
      if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
      }
      print(checker.report())
      exit(0)
    }
  }
}
app.run()
