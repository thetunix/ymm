import Foundation
struct MusicDeepLink {
    let trackId: String
    let albumId: String
    static func parse(_ url: URL) -> MusicDeepLink? {
        let raw = url.absoluteString
        let regex = try! NSRegularExpression(pattern: #"^ymm://track/(u?[1-9][0-9]{0,19})/?(?:\?album=([1-9][0-9]{0,19}))?$"#)
        let range = NSRange(raw.startIndex..<raw.endIndex, in: raw)
        guard let match = regex.firstMatch(in: raw, range: range), match.range == range,
              let track = Range(match.range(at: 1), in: raw) else { return nil }
        let album = Range(match.range(at: 2), in: raw).map { String(raw[$0]) } ?? ""
        return MusicDeepLink(trackId: String(raw[track]), albumId: album)
    }
}
