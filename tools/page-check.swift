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
// Built and run by tests/test_page.py.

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

// Placed off every screen, but still a window, so the page's timers and layout run as they do in the app.
let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: 1400, height: 900), styleMask: [.borderless],
                      backing: .buffered, defer: false)
let webView = WKWebView(frame: window.contentView!.bounds, configuration: configuration)
webView.navigationDelegate = checker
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
    print(checker.report())
    exit(0)
  }
}
app.run()
