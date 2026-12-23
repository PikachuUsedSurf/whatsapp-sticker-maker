import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// WhatsApp takes a pack from the clipboard when an app opens it this way: github.com/WhatsApp/stickers
enum WhatsApp {
    @MainActor static func send(_ pack: [String: Any]) async throws {
        guard UIApplication.shared.canOpenURL(URL(string: "whatsapp://")!) else { throw Problem("WhatsApp isn't on this iPhone.") }
        let data = try JSONSerialization.data(withJSONObject: pack)
        UIPasteboard.general.setItems([["net.whatsapp.third-party.sticker-pack": data]], options: [.localOnly: true, .expirationDate: Date(timeIntervalSinceNow: 60)])
        guard await UIApplication.shared.open(URL(string: "whatsapp://stickerPack")!) else { throw Problem("WhatsApp didn't open. Please try again.") }
    }
}

enum PhotoSaver {
    static func save(_ files: [Data]) async throws {
        let answer = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard answer == .authorized || answer == .limited else { throw Problem("Allow adding photos in Settings, under Sticker maker.") }
        // Saving the original bytes keeps GIFs moving.
        try await PHPhotoLibrary.shared().performChanges {
            for file in files { PHAssetCreationRequest.forAsset().addResource(with: .photo, data: file, options: nil) }
        }
    }
}

enum MessageStickers {
    private static let limit = 500 * 1024 // Messages refuses bigger stickers.

    /// Swaps the iMessage drawer's stickers for these ones.
    static func replace(with files: [Data]) throws {
        guard let folder = SharedFolder.stickers else { throw Problem("iMessage can't share files with this copy of the app. Try installing it with AltStore.") }
        let manager = FileManager.default
        let fresh = folder.deletingLastPathComponent().appendingPathComponent("new-stickers", isDirectory: true)
        try? manager.removeItem(at: fresh)
        try manager.createDirectory(at: fresh, withIntermediateDirectories: true)
        for (number, file) in files.enumerated() {
            let small = try autoreleasepool { try fit(file) }
            let kind = small.starts(with: Data("GIF".utf8)) ? "gif" : "png"
            // A new name each time, because Messages remembers pictures by their name.
            try small.write(to: fresh.appendingPathComponent(String(format: "%03d-", number) + UUID().uuidString + "." + kind))
        }
        // The old ones go only once all the new ones are ready.
        try? manager.removeItem(at: folder)
        try manager.moveItem(at: fresh, to: folder)
    }

    /// Makes a picture smaller, then drops every other frame, until Messages will take it.
    private static func fit(_ file: Data) throws -> Data {
        if file.count <= limit { return file }
        guard let source = CGImageSourceCreateWithData(file as CFData, nil) else { throw Problem("One sticker couldn't be read.") }
        for (size, skip) in [(408, 1), (300, 1), (300, 2), (300, 3), (300, 4), (300, 8)] {
            if let small = redraw(source, size: size, skip: skip), small.count <= limit { return small }
        }
        throw Problem("One moving sticker is too detailed for iMessage. Try a shorter clip.")
    }

    private static func redraw(_ source: CGImageSource, size: Int, skip: Int) -> Data? {
        let count = CGImageSourceGetCount(source), moving = count > 1, output = NSMutableData()
        let kept = Array(stride(from: 0, to: count, by: skip))
        let type = (moving ? UTType.gif : UTType.png).identifier as CFString
        guard let target = CGImageDestinationCreateWithData(output, type, kept.count, nil) else { return nil }
        if moving { CGImageDestinationSetProperties(target, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary) }
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: size] as CFDictionary
        for index in kept {
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, index, options) else { return nil }
            // A kept frame also gets the time of the ones dropped after it, so the speed stays the same.
            let time = (index..<min(index + skip, count)).reduce(0) { $0 + delay(source, $1) }
            let properties = moving ? [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: time]] as CFDictionary : nil
            CGImageDestinationAddImage(target, image, properties)
        }
        return CGImageDestinationFinalize(target) ? output as Data : nil
    }

    private static func delay(_ source: CGImageSource, _ index: Int) -> Double {
        let all = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
        let gif = all?[kCGImagePropertyGIFDictionary] as? [CFString: Any]
        return gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double ?? 0.1
    }
}
