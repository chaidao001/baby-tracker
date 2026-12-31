import SwiftUI

struct Reading: Identifiable {
    let entry: Entry
    let age: Int
    let value: Double
    let rank: Rank
    var id: UUID { entry.id }

    init?(_ entry: Entry, metric: Metric, child: Child, standards: Standards) {
        guard let input = entry[metric],
              let rank = entry.rank(metric, child: child, standards: standards) else { return nil }
        self.entry = entry
        age = entry.date.index - child.birth.index
        value = input + (metric == .length ? entry.position.correction(at: age) : 0)
        self.rank = rank
    }
}

struct GrowthChart: View {
    let child: Child
    let metric: Metric
    let units: Units
    let standards: Standards
    let edit: (Entry) -> Void
    @State private var showRanks = false
    @State private var selection: UUID?

    private var readings: [Reading] {
        child.entries.compactMap { Reading($0, metric: metric, child: child, standards: standards) }
    }

    var body: some View {
        let points = readings
        let selected = points.first { $0.id == selection } ?? points.last
        let age = selected?.age ?? min(Day.today.index - child.birth.index, Standards.days.upperBound)
        VStack(alignment: .leading, spacing: 15) {
            HStack {
                Text(metric == .head ? "Head circumference" : "\(metric.label(at: age)) for age")
                    .font(.title3.bold())
                Spacer(minLength: 6)
                Menu {
                    Picker("Chart view", selection: $showRanks) {
                        Text("WHO curves").tag(false)
                        Text("Percentiles").tag(true)
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(showRanks ? "Percentiles" : "WHO curves")
                        Image(systemName: "chevron.down").font(.caption2.bold())
                    }.font(.caption.bold()).foregroundStyle(Color.pine)
                        .padding(.vertical, 9).padding(.horizontal, 11)
                        .background(Color.foam.opacity(0.65), in: Capsule())
                }
                .menuIndicator(.hidden)
                .buttonStyle(.plain)
                #if os(macOS)
                .menuStyle(.borderlessButton)
                #endif
                .fixedSize()
            }
            if let selected {
                Plot(child: child, metric: metric, units: units, standards: standards, points: points,
                     selected: selected, showRanks: showRanks) { selection = $0 }
                    .frame(height: 230)
                HStack(spacing: 6) {
                    Circle().fill(Color.pine).frame(width: 8, height: 8)
                    Text(child.name).lineLimit(1)
                    if !showRanks {
                        RoundedRectangle(cornerRadius: 2).fill(Color(hex: 0xB8DDD0)).frame(width: 14, height: 10)
                            .padding(.leading, 6)
                        Text("WHO · 3rd–97th")
                    }
                    Spacer(minLength: 4)
                    Text(showRanks ? "Percentile" : units.symbol(metric)).bold()
                }.font(.caption).foregroundStyle(Color.quiet)
                Divider()
                Button { edit(selected.entry) } label: {
                    HStack(spacing: 8) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(selected.entry.date.title).font(.subheadline.bold())
                            Text(selected.entry.date.age(since: child.birth)).font(.caption).foregroundStyle(Color.quiet)
                        }
                        Spacer(minLength: 4)
                        Text("\(units.text(selected.value, metric)) \(units.symbol(metric))").font(.headline)
                        Text(selected.rank.label).font(.subheadline.bold()).foregroundStyle(metric.accent)
                            .padding(.horizontal, 9).padding(.vertical, 6)
                            .background(metric.tint, in: Capsule())
                        Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(Color.quiet)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Edit this measurement")
                if metric == .length, selected.entry.position != Position.standard(at: selected.age) {
                    Text("Chart value adjusted by 0.7 cm for position. History shows the original measurement.")
                        .font(.caption).foregroundStyle(Color.quiet)
                }
            } else {
                VStack(spacing: 9) {
                    WelcomeArt().scaleEffect(0.84).frame(height: 137)
                    Text(child.entries.isEmpty ? "Your first check-in" : "No \(metric.title.lowercased()) yet")
                        .font(.title3.bold())
                    Text("Add a measurement to see how \(child.name) is growing alongside the WHO curves.")
                        .font(.subheadline).foregroundStyle(Color.quiet)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.bottom, 18)
                .frame(maxWidth: .infinity).multilineTextAlignment(.center)
            }
        }
        .padding(18)
        .card()
        .onChange(of: metric) { selection = nil }
        .onChange(of: child.entries) { selection = nil }
    }
}

private struct Timeline {
    let end: Int
    let ticks: [Int]
    let labels: [String]

    init(through day: Int) {
        switch day {
        case ...28: (end, ticks, labels) = (28, [0, 7, 14, 21, 28], ["Birth", "1w", "2w", "3w", "4w"])
        case ...91: (end, ticks, labels) = (91, [0, 30, 61, 91], ["Birth", "1m", "2m", "3m"])
        case ...183: (end, ticks, labels) = (183, [0, 61, 122, 183], ["Birth", "2m", "4m", "6m"])
        case ...365: (end, ticks, labels) = (365, [0, 91, 183, 274, 365], ["Birth", "3m", "6m", "9m", "1y"])
        case ...731: (end, ticks, labels) = (731, [0, 183, 365, 548, 731], ["Birth", "6m", "1y", "18m", "2y"])
        default:
            let years = min(5, Int(ceil(Double(day) / 365.25)))
            end = max(day, Int((Double(years) * 365.25).rounded()))
            ticks = [0] + (1...years).map { Int((Double($0) * 365.25).rounded()) }
            labels = ["Birth"] + (1...years).map { "\($0)y" }
        }
    }
}

private struct Plot: View {
    let child: Child
    let metric: Metric
    let units: Units
    let standards: Standards
    let points: [Reading]
    let selected: Reading
    let showRanks: Bool
    let select: (UUID) -> Void

    private let left: CGFloat = 30
    private let right: CGFloat = 36
    private let top: CGFloat = 12
    private let bottom: CGFloat = 27

    private var time: Timeline { Timeline(through: points.last?.age ?? 0) }

    var body: some View {
        GeometryReader { proxy in
            Canvas { ctx, size in draw(&ctx, size: size) }
                .contentShape(Rectangle())
                .onTapGesture { location in
                    let ratio = (location.x - left) / max(1, proxy.size.width - left - right)
                    let day = Double(ratio) * Double(time.end)
                    if let hit = points.min(by: { abs(Double($0.age) - day) < abs(Double($1.age) - day) }) {
                        select(hit.id)
                    }
                }
        }
        .accessibilityElement()
        .accessibilityLabel("\(metric.title) history, \(points.count) readings")
        .accessibilityValue("\(selected.entry.date.title), \(units.text(selected.value, metric)) \(units.symbol(metric)), \(selected.rank.label) percentile")
        .accessibilityAdjustableAction { direction in
            guard let index = points.firstIndex(where: { $0.id == selected.id }) else { return }
            let next = index + (direction == .increment ? 1 : -1)
            if points.indices.contains(next) { select(points[next].id) }
        }
    }

    private func draw(_ ctx: inout GraphicsContext, size: CGSize) {
        let timeline = time
        let width = size.width - left - right
        let height = size.height - top - bottom
        guard width > 0, height > 0 else { return }
        let values = points.map { showRanks ? $0.rank.percentile : units.displayValue($0.value, metric) }
        // Include both sides of WHO's transition to standing height, even on long timelines.
        var days = Set(stride(from: 0, through: timeline.end, by: max(1, timeline.end / 200)))
        days.formUnion([1, 2, 3, 730, 731, timeline.end].filter { $0 <= timeline.end })
        let samples = days.sorted().compactMap { day -> (Int, LMS)? in
            standards.reference(metric, child.sex, day: day).map { (day, $0) }
        }
        let outer = 1.880793608151251 // 97th percentile
        let inner = 1.03643338949379 // 85th percentile
        let curves = [-outer, -inner, 0, inner, outer].map { z in
            samples.map { day, lms in (day, units.displayValue(lms.value(z: z), metric)) }
        }
        let yMin: Double, yMax: Double, ticks: [Double]
        if showRanks {
            (yMin, yMax, ticks) = (0, 100, [0, 25, 50, 75, 100])
        } else {
            let bounds = values + curves[0].map(\.1) + curves[4].map(\.1)
            let low = bounds.min() ?? 0
            let high = bounds.max() ?? 1
            let step = [0.25, 0.5, 1, 2, 2.5, 5, 10, 15, 20, 25, 50, 100].first { $0 >= (high - low) / 5 } ?? 100
            yMin = max(0, floor(low / step) * step)
            yMax = ceil(high / step) * step
            ticks = Array(stride(from: yMin, through: yMax, by: step))
        }
        func x(_ day: Int) -> CGFloat { left + CGFloat(day) / CGFloat(timeline.end) * width }
        func y(_ value: Double) -> CGFloat { top + CGFloat((yMax - value) / (yMax - yMin)) * height }
        func stroke(_ coordinates: [CGPoint], _ color: Color, _ thickness: CGFloat, dash: [CGFloat] = []) {
            var path = Path()
            path.addLines(coordinates)
            ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: thickness, lineCap: .round,
                                                                    lineJoin: .round, dash: dash))
        }
        func label(_ text: String, _ px: CGFloat, _ py: CGFloat, _ anchor: UnitPoint = .center) {
            ctx.draw(Text(text).font(.system(size: 11, weight: .medium, design: .rounded))
                .foregroundColor(Color.quiet), at: CGPoint(x: px, y: py), anchor: anchor)
        }
        for tick in ticks {
            stroke([CGPoint(x: left, y: y(tick)), CGPoint(x: left + width, y: y(tick))], .rule, 1, dash: [3, 4])
            label(tick.formatted(.number.precision(.fractionLength(0...2))), left - 9, y(tick), .trailing)
        }
        for (day, title) in zip(timeline.ticks, timeline.labels) {
            label(title, x(day), size.height - 8)
        }
        if !showRanks {
            let paths = curves.map { curve in curve.map { CGPoint(x: x($0.0), y: y($0.1)) } }
            for i in 0...1 {
                var band = Path()
                band.addLines(paths[i] + paths[4-i].reversed())
                band.closeSubpath()
                ctx.fill(band, with: .color(i == 0 ? Color(hex: 0xE9F5EF) : Color(hex: 0xD2EBE0)))
            }
            for (index, name) in [(0, "3rd"), (2, "50th"), (4, "97th")] {
                let middle = index == 2
                stroke(paths[index], Color(hex: middle ? 0x619B86 : 0x91C4AE), 1.3, dash: middle ? [4, 4] : [])
                if let end = paths[index].last { label(name, end.x + 6, end.y, .leading) }
            }
        } else {
            stroke([CGPoint(x: left, y: y(50)), CGPoint(x: left+width, y: y(50))], .pine.opacity(0.45), 1, dash: [5, 4])
        }
        let dots = zip(points, values).map { CGPoint(x: x($0.0.age), y: y($0.1)) }
        stroke(dots, .pine, 3)
        func dot(_ point: CGPoint, radius: CGFloat, _ color: Color) {
            let rect = CGRect(x: point.x-radius, y: point.y-radius, width: radius*2, height: radius*2)
            ctx.fill(Path(ellipseIn: rect), with: .color(color))
        }
        for point in dots {
            dot(point, radius: 5, .pine)
            dot(point, radius: 2.7, .white)
        }
        if let index = points.firstIndex(where: { $0.id == selected.id }) {
            let point = dots[index]
            dot(point, radius: 12, .pine.opacity(0.14))
            dot(point, radius: 8, .white)
            dot(point, radius: 6, .pine)
        }
    }
}
