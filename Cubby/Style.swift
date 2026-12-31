import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16) / 255,
                  green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255)
    }
    static let paper = Color(hex: 0xFAF8F1)
    static let ink = Color(hex: 0x193E37)
    static let quiet = Color(hex: 0x586E66)
    static let pine = Color(hex: 0x146452)
    static let foam = Color(hex: 0xD9EEE4)
    static let rule = Color(hex: 0xE6EAE2)
    static let warning = Color(hex: 0xA43E20)
}

extension Metric {
    var tint: Color {
        switch self {
        case .weight: Color(hex: 0xFFDFBF)
        case .length: Color(hex: 0xDCD9FB)
        case .head: Color(hex: 0xCDEDE8)
        }
    }
    var accent: Color {
        switch self {
        case .weight: Color(hex: 0xA4431F)
        case .length: Color(hex: 0x5E4B9D)
        case .head: Color(hex: 0x136C67)
        }
    }
    var icon: String {
        switch self {
        case .weight: "scalemass.fill"
        case .length: "ruler.fill"
        case .head: "face.smiling"
        }
    }
}

struct MainButton: View {
    let title: String
    var symbol: String? = nil
    var enabled = true
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let symbol { Image(systemName: symbol) }
                Text(title)
            }
            .font(.headline.bold())
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 17)
            .background(enabled ? Color.pine : Color.quiet.opacity(0.6), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
    }
}

extension View {
    func card(_ color: Color = .white, radius: CGFloat = 24) -> some View {
        background {
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .fill(color)
                .shadow(color: .ink.opacity(0.045), radius: 9, y: 3)
        }
    }

    func cubbyStyle() -> some View {
        fontDesign(.rounded)
            .foregroundStyle(Color.ink)
            .tint(.pine)
            .preferredColorScheme(.light)
    }

    @ViewBuilder func decimalKeyboard() -> some View {
        #if os(iOS)
        keyboardType(.decimalPad)
        #else
        self
        #endif
    }
}

// Original vector artwork, shared by the app icon, profile badge, and welcome illustration.
struct Cub: View {
    var body: some View {
        Canvas { ctx, size in
            ctx.scaleBy(x: size.width / 200, y: size.height / 200)
            let honey = Color(hex: 0xECA55D)
            let espresso = Color(hex: 0x492D23)
            func oval(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: Color) {
                ctx.fill(Path(ellipseIn: CGRect(x: x, y: y, width: w, height: h)), with: .color(color))
            }
            for x in [CGFloat(17), 129] {
                oval(x, 39, 54, 57, honey)
                oval(x+10, 49, 34, 37, Color(hex: 0xBC693F))
            }
            var face = Path()
            face.move(to: CGPoint(x: 100, y: 41))
            face.addCurve(to: CGPoint(x: 182, y: 125), control1: CGPoint(x: 151, y: 41), control2: CGPoint(x: 182, y: 80))
            face.addCurve(to: CGPoint(x: 100, y: 184), control1: CGPoint(x: 182, y: 166), control2: CGPoint(x: 149, y: 184))
            face.addCurve(to: CGPoint(x: 18, y: 125), control1: CGPoint(x: 51, y: 184), control2: CGPoint(x: 18, y: 166))
            face.addCurve(to: CGPoint(x: 100, y: 41), control1: CGPoint(x: 18, y: 80), control2: CGPoint(x: 49, y: 41))
            ctx.fill(face, with: .color(honey))
            for x in [CGFloat(64), 136] {
                oval(x-6.5, 96, 13, 17, espresso)
                oval(x-3.5, 99, 4, 4, .white)
            }
            for x in [CGFloat(36), 140] {
                oval(x, 119, 24, 13, Color(hex: 0xF48663))
            }
            oval(69, 110, 62, 50, Color(hex: 0xFFE9C6))
            oval(90, 118, 20, 13, espresso)
            var smile = Path()
            smile.move(to: CGPoint(x: 100, y: 129))
            smile.addLine(to: CGPoint(x: 100, y: 136))
            smile.addCurve(to: CGPoint(x: 87, y: 137), control1: CGPoint(x: 97, y: 144), control2: CGPoint(x: 89, y: 144))
            smile.move(to: CGPoint(x: 100, y: 136))
            smile.addCurve(to: CGPoint(x: 113, y: 137), control1: CGPoint(x: 103, y: 144), control2: CGPoint(x: 111, y: 144))
            ctx.stroke(smile, with: .color(espresso), style: StrokeStyle(lineWidth: 3.4, lineCap: .round))
            var leaf = Path()
            leaf.move(to: CGPoint(x: 99, y: 45))
            leaf.addQuadCurve(to: CGPoint(x: 133, y: 8), control: CGPoint(x: 94, y: 10))
            leaf.addQuadCurve(to: CGPoint(x: 99, y: 45), control: CGPoint(x: 135, y: 39))
            ctx.fill(leaf, with: .color(Color(hex: 0x26785B)))
            var bud = Path()
            bud.move(to: CGPoint(x: 101, y: 45))
            bud.addQuadCurve(to: CGPoint(x: 70, y: 17), control: CGPoint(x: 100, y: 13))
            bud.addQuadCurve(to: CGPoint(x: 101, y: 45), control: CGPoint(x: 71, y: 43))
            ctx.fill(bud, with: .color(Color(hex: 0x82B768)))
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct WelcomeArt: View {
    var body: some View {
        ZStack {
            Ellipse().fill(Color.foam).frame(width: 220, height: 122).offset(y: 10)
            Cub().frame(width: 155).offset(y: -3)
            Image(systemName: "sparkle").font(.title).foregroundStyle(Color(hex: 0xE99937)).offset(x: -99, y: -37)
            Image(systemName: "sparkle").font(.title3).foregroundStyle(Color.pine).offset(x: 86, y: -53)
            Image(systemName: "heart.fill").font(.title3).rotationEffect(.degrees(14))
                .foregroundStyle(Color(hex: 0xEA8060)).offset(x: 111, y: -9)
            HStack(alignment: .top, spacing: 7) {
                ForEach(0..<31) { i in
                    Capsule().fill(Color(hex: 0xA36528)).frame(width: 2, height: i % 5 == 0 ? 14 : 7)
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 11)
            .background(Color(hex: 0xFFCF76), in: RoundedRectangle(cornerRadius: 7))
            .offset(y: 60)
            ForEach([-1, 1], id: \.self) { side in
                Capsule().fill(Color(hex: 0xECA55D)).frame(width: 38, height: 28)
                    .overlay {
                        HStack(spacing: 7) {
                            ForEach(0..<2) { _ in Capsule().fill(Color(hex: 0xBC693F)).frame(width: 2, height: 8) }
                        }.offset(y: 9)
                    }
                    .rotationEffect(.degrees(Double(side) * 8)).offset(x: CGFloat(side) * 60, y: 49)
            }
        }.frame(height: 152).accessibilityHidden(true)
    }
}
