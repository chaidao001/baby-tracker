// Render the shared SwiftUI views on macOS with synthetic data. No family records are read.
import SwiftUI
import AppKit

@main
@MainActor
struct Render {
    static func save<V: View>(_ view: V, width: CGFloat, height: CGFloat, file: String, scale: CGFloat = 2) throws {
        let content = view.cubbyStyle()
            .environment(\.locale, Locale(identifier: "en_US"))
            .environment(\.colorScheme, .light)
            .frame(width: width, height: height)
            .background(Color.paper)
        if file.hasPrefix("Previews/") {
            NSApplication.shared.setActivationPolicy(.prohibited)
            let frame = NSRect(x: 0, y: 0, width: width, height: height)
            let host = NSHostingView(rootView: content)
            let window = NSWindow(contentRect: frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.contentView = host
            host.frame = frame
            host.layoutSubtreeIfNeeded()
            window.displayIfNeeded()
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.2))
            let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(width * scale),
                pixelsHigh: Int(height * scale), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
            bitmap.size = frame.size
            host.cacheDisplay(in: frame, to: bitmap)
            try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: file))
            return
        }
        let render = ImageRenderer(content: content)
        render.scale = scale
        render.isOpaque = true
        guard let image = render.cgImage else { throw CocoaError(.fileWriteUnknown) }
        let rgb = CGColorSpace(name: CGColorSpace.sRGB)!
        let ctx = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8,
                            bytesPerRow: 0, space: rgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
        try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: file))
    }

    static func main() throws {
        try save(ZStack {
            Color.foam
            Cub().padding(26).offset(y: 20)
        }, width: 512, height: 512, file: "Cubby/Assets.xcassets/AppIcon.appiconset/Cubby.png")
        let standards = try Standards(url: URL(fileURLWithPath: "Cubby/WHO/Standards.csv"))
        let url = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        let store = try Store(archive: Archive(file: url), standards: standards)
        var child = Child(name: "Mia", birth: Day.today.adding(-173), sex: .girl)
        for (age, weight) in [(0, 3.29), (16, 3.73), (33, 4.36), (59, 5.02),
                              (92, 6.11), (124, 6.74), (149, 7.26), (173, 7.51)] {
            let last = age == 173
            try child.put(Entry(date: child.birth.adding(age), weight: weight, length: last ? 65.7 : nil,
                                head: last ? 41.8 : nil, position: .lying))
        }
        let dashboard = Dashboard(child: child, standards: standards, units: .metric,
                                  profiles: {}, guide: {}, history: {}, edit: { _ in })
        try save(dashboard, width: 393, height: 775, file: "Previews/Growth.png")
        try save(ProfileEditor(store: store, child: nil, first: true, saved: {}),
                 width: 393, height: 775, file: "Previews/Welcome.png")
        try save(MeasurementEditor(store: store, child: child, entry: child.entries.last),
                 width: 393, height: 775, file: "Previews/Visit.png")
    }
}
