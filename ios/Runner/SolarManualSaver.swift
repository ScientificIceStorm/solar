import Flutter
import UIKit
import WebKit

/// Saves the current Override game manual as a PDF on the phone, so it can
/// be read with no connection. VEX's manual hub always links the current
/// version; its "Full manual" page has every section on one page, which is
/// laid out into Letter pages the way printing would.
final class SolarManualSaver: NSObject, WKNavigationDelegate {
  static let shared = SolarManualSaver()

  private var channel: FlutterMethodChannel?
  private var webView: WKWebView?
  private var pending: FlutterResult?
  private var version = "v2.1"
  private var stage = 0

  private static let hub = URL(string: "https://manuals.vex.com/")!

  static var fileURL: URL {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    return dir.appendingPathComponent("override-game-manual.pdf")
  }

  private static var versionKey = "solar.manual.version"

  func configure(with messenger: FlutterBinaryMessenger) {
    guard channel == nil else { return }
    let channel = FlutterMethodChannel(name: "solar/manual", binaryMessenger: messenger)
    channel.setMethodCallHandler { [weak self] call, result in
      switch call.method {
      case "saved":
        result(Self.savedInfo())
      case "save":
        self?.save(result: result)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
    self.channel = channel
  }

  private static func savedInfo() -> [String: Any]? {
    let url = fileURL
    guard
      let attributes = try? FileManager.default.attributesOfItem(atPath: url.path),
      let date = attributes[.modificationDate] as? Date
    else { return nil }
    return [
      "path": url.path,
      "version": UserDefaults.standard.string(forKey: versionKey) ?? "",
      "savedAt": Int64(date.timeIntervalSince1970 * 1000),
    ]
  }

  private func save(result: @escaping FlutterResult) {
    guard pending == nil else {
      result(FlutterError(code: "busy", message: "Already saving.", details: nil))
      return
    }
    pending = result
    stage = 0
    DispatchQueue.main.async {
      let web = WKWebView(frame: CGRect(x: -2000, y: 0, width: 390, height: 844))
      web.navigationDelegate = self
      web.alpha = 0.01
      // Kept in the window (off screen) so the page lays out like it would
      // on screen.
      UIApplication.shared.connectedScenes
        .compactMap { ($0 as? UIWindowScene)?.windows.first { $0.isKeyWindow } }
        .first?
        .addSubview(web)
      self.webView = web
      web.load(URLRequest(url: Self.hub, timeoutInterval: 30))
    }
  }

  private func finish(_ value: Any?) {
    let result = pending
    pending = nil
    webView?.stopLoading()
    webView?.removeFromSuperview()
    webView = nil
    result?(value)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    finish(FlutterError(code: "load", message: error.localizedDescription, details: nil))
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    finish(FlutterError(code: "load", message: error.localizedDescription, details: nil))
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if stage == 0 {
      stage = 1
      // Find the current version from the hub's link to the game manual.
      let js = """
        (Array.from(document.querySelectorAll('a')).map(a => a.href)
          .find(h => /\\/v5\\/override\\/v[0-9.]+\\/game\\/?$/.test(h)) || '')
        """
      webView.evaluateJavaScript(js) { [weak self] value, _ in
        guard let self else { return }
        if let href = value as? String,
           let match = href.range(of: #"/v5/override/(v[0-9.]+)/"#, options: .regularExpression) {
          let part = href[match]
          self.version = part
            .replacingOccurrences(of: "/v5/override/", with: "")
            .replacingOccurrences(of: "/", with: "")
        }
        let full = URL(string: "https://manuals.vex.com/manual/v5/override/\(self.version)/")!
        webView.load(URLRequest(url: full, timeoutInterval: 60))
      }
      return
    }
    guard stage == 1 else { return }
    stage = 2
    // Load every image now (they're lazy) and wait for them, then lay out.
    let body = """
      document.querySelectorAll('img').forEach(i => {
        i.loading = 'eager';
        if (i.dataset && i.dataset.src) i.src = i.dataset.src;
      });
      await Promise.all(Array.from(document.images).map(i => i.complete ? 1 :
        new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 8000); })));
      await new Promise(r => setTimeout(r, 800));
      return document.images.length;
      """
    if #available(iOS 14.0, *) {
      webView.callAsyncJavaScript(body, arguments: [:], in: nil, in: .page) { [weak self] _ in
        self?.render(webView)
      }
    } else {
      DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
        self?.render(webView)
      }
    }
  }

  private func render(_ webView: WKWebView) {
    let renderer = UIPrintPageRenderer()
    renderer.addPrintFormatter(webView.viewPrintFormatter(), startingAtPageAt: 0)
    let page = CGRect(x: 0, y: 0, width: 612, height: 792)
    renderer.setValue(NSValue(cgRect: page), forKey: "paperRect")
    renderer.setValue(NSValue(cgRect: page.insetBy(dx: 36, dy: 40)), forKey: "printableRect")
    let pages = renderer.numberOfPages
    guard pages > 0 else {
      finish(FlutterError(code: "empty", message: "The manual came back empty.", details: nil))
      return
    }
    let data = NSMutableData()
    UIGraphicsBeginPDFContextToData(data, page, [kCGPDFContextTitle as String: "Override game manual \(version)"])
    renderer.prepare(forDrawingPages: NSRange(location: 0, length: pages))
    for index in 0..<pages {
      UIGraphicsBeginPDFPage()
      renderer.drawPage(at: index, in: UIGraphicsGetPDFContextBounds())
    }
    UIGraphicsEndPDFContext()
    do {
      let url = Self.fileURL
      try FileManager.default.createDirectory(
        at: url.deletingLastPathComponent(),
        withIntermediateDirectories: true
      )
      try data.write(to: url, options: .atomic)
      UserDefaults.standard.set(version, forKey: Self.versionKey)
      finish(Self.savedInfo())
    } catch {
      finish(FlutterError(code: "write", message: error.localizedDescription, details: nil))
    }
  }
}
