import Foundation

/// The one folder both the app and its iMessage drawer can open.
enum SharedFolder {
    /// Sideloading tools rename the group to make it unique, so look up the name this copy was really signed with.
    private static var groups: [String] {
        let declared = "group.app.peelsheet.stickers"
        guard let file = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: file),
              let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: data.subdata(in: start.lowerBound..<end.upperBound), format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any],
              let signed = entitlements["com.apple.security.application-groups"] as? [String]
        else { return [declared] }
        return signed.filter { $0.contains("peelsheet") } + signed + [declared]
    }

    static var stickers: URL? {
        groups.lazy
            .compactMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
            .first?.appendingPathComponent("stickers", isDirectory: true)
    }
}
