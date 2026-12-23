import Messages
import UIKit

/// The drawer inside Messages: shows whatever the app last put in the shared folder.
final class MessagesViewController: MSMessagesAppViewController, MSStickerBrowserViewDataSource {
    private var stickers: [MSSticker] = []
    private let browser = MSStickerBrowserView(frame: .zero, stickerSize: .small)
    private let empty = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        browser.dataSource = self
        empty.text = "Open Meowstamp, make a pack, then tap Save and choose iMessage."
        empty.font = .preferredFont(forTextStyle: .body)
        empty.adjustsFontForContentSizeCategory = true
        empty.numberOfLines = 0
        empty.textAlignment = .center
        for part in [browser, empty] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
            NSLayoutConstraint.activate([
                part.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
                part.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                part.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: part === empty ? 24 : 0),
                part.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: part === empty ? -24 : 0)
            ])
        }
    }

    override func willBecomeActive(with conversation: MSConversation) {
        super.willBecomeActive(with: conversation)
        let files = SharedFolder.stickers.flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) } ?? []
        stickers = files.sorted { $0.lastPathComponent < $1.lastPathComponent }.enumerated().compactMap {
            try? MSSticker(contentsOfFileURL: $0.element, localizedDescription: "Sticker \($0.offset + 1)")
        }
        empty.isHidden = !stickers.isEmpty
        browser.reloadData()
    }

    func numberOfStickers(in stickerBrowserView: MSStickerBrowserView) -> Int { stickers.count }
    func stickerBrowserView(_ stickerBrowserView: MSStickerBrowserView, stickerAt index: Int) -> MSSticker { stickers[index] }
}
