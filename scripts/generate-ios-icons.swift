import Foundation
import AppKit

// Generate native app icons during the macOS build; no external assets needed.
let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let set = root.appendingPathComponent("AppIcon.appiconset", isDirectory: true)
try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
let info: [String: Any] = ["info": ["author": "xcode", "version": 1]]
try JSONSerialization.data(withJSONObject: info, options: [.prettyPrinted]).write(to: root.appendingPathComponent("Contents.json"))
var entries: [[String: String]] = []
func add(_ idiom: String, _ points: String, _ scales: [Int]) {
    for scale in scales {
        let pixels = Int((Double(points)! * Double(scale)).rounded())
        entries.append(["idiom": idiom, "size": points + "x" + points, "scale": "\(scale)x", "filename": "Icon-\(pixels).png"])
    }
}
for p in ["20", "29", "40", "60"] { add("iphone", p, [2, 3]) }
for p in ["20", "29", "40", "76"] { add("ipad", p, [1, 2]) }
add("ipad", "83.5", [2])
add("ios-marketing", "1024", [1])
for pixels in Set(entries.compactMap { Int($0["filename"]!.dropFirst(5).dropLast(4)) }) {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8,
                        bytesPerRow: pixels * 4, space: space,
                        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    ctx.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
    ctx.setFillColor(CGColor(srgbRed: 0.043, green: 0.043, blue: 0.051, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: 1024, height: 1024))
    ctx.setFillColor(CGColor(srgbRed: 1, green: 0.82, blue: 0.08, alpha: 1))
    for (index, height) in [260.0, 460.0, 600.0, 380.0].enumerated() {
        let rect = CGRect(x: 200 + Double(index) * 166, y: (1024 - height) / 2, width: 116, height: height)
        ctx.addPath(CGPath(roundedRect: rect, cornerWidth: 58, cornerHeight: 58, transform: nil))
        ctx.fillPath()
    }
    let image = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try image.representation(using: .png, properties: [:])!.write(to: set.appendingPathComponent("Icon-\(pixels).png"))
}
try JSONSerialization.data(withJSONObject: ["images": entries, "info": ["author": "xcode", "version": 1]], options: [.prettyPrinted, .sortedKeys]).write(to: set.appendingPathComponent("Contents.json"))
print("Generated complete opaque iPhone/iPad AppIcon catalog")
