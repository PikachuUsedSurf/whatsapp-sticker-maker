import UIKit
import WebKit

/// Shows the same screens as the website, from files inside the app, so it works offline.
final class WebViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private let home = URL(string: "stickers://app/index.html")!
    private var web: WKWebView!

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(BundledSite(), forURLScheme: "stickers")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "app")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 1, green: 0.604, blue: 0.776, alpha: 1)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.load(URLRequest(url: home))
    }

    // iOS can close a page that uses a lot of memory. The pack is remembered, so just open it again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: home)) }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "stickers" ? .allow : .cancel)
    }

    /// What the page's buttons call. An error's text is shown to the person.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let body = message.body as? [String: Any] ?? [:]
        let files = (body["files"] as? [String] ?? []).compactMap { Data(base64Encoded: $0) }
        let action = body["action"] as? String
        Task { @MainActor in
            do {
                switch action {
                case "whatsapp": try await WhatsApp.send(body["pack"] as? [String: Any] ?? [:])
                case "photos": try await PhotoSaver.save(files)
                case "imessage": try await Task.detached { try MessageStickers.replace(with: files) }.value
                default: throw Problem("This button needs a newer version of the app.")
                }
                replyHandler(true, nil)
            } catch let problem as Problem {
                replyHandler(nil, problem.text)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
        }
    }
}

struct Problem: Error {
    let text: String
    init(_ text: String) { self.text = text }
}

/// Hands the bundled website files to the web view. Opening them as plain files would block its scripts.
final class BundledSite: NSObject, WKURLSchemeHandler {
    private let types = ["html": "text/html", "css": "text/css", "js": "text/javascript", "svg": "image/svg+xml", "woff2": "font/woff2", "wasm": "application/wasm", "txt": "text/plain"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let file = Bundle.main.bundleURL.appendingPathComponent("public").appendingPathComponent(url.path)
        let data = url.path.contains("..") ? nil : try? Data(contentsOf: file)
        let headers = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": String(data?.count ?? 0)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
