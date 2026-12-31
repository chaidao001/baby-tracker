import Foundation

enum Sex: String, CaseIterable, Codable {
    case girl = "girls", boy = "boys"
    var title: String { self == .girl ? "Girl" : "Boy" }
}

enum Metric: String, CaseIterable, Identifiable {
    case weight = "wfa", length = "lhfa", head = "hcfa"
    var id: Self { self }
    var title: String {
        switch self {
        case .weight: "Weight"
        case .length: "Length / height"
        case .head: "Head circumference"
        }
    }

    func label(at day: Int) -> String {
        switch self {
        case .weight: "Weight"
        case .length: Position.standard(at: day) == .lying ? "Length" : "Height"
        case .head: "Head"
        }
    }
}

enum Position: String, Codable, CaseIterable {
    case lying = "Lying down", standing = "Standing"

    static func standard(at day: Int) -> Position { day < 731 ? .lying : .standing }

    func correction(at day: Int) -> Double {
        if self == Self.standard(at: day) { return 0 }
        return self == .lying ? -0.7 : 0.7
    }
}

enum Units: String, CaseIterable, Codable {
    case metric = "kg, cm", imperial = "lb, in"

    func symbol(_ metric: Metric) -> String {
        self == .metric ? (metric == .weight ? "kg" : "cm") : (metric == .weight ? "lb" : "in")
    }

    private func factor(_ metric: Metric) -> Double {
        self == .metric ? 1 : (metric == .weight ? 0.45359237 : 2.54)
    }

    func displayValue(_ value: Double, _ metric: Metric) -> Double { value / factor(metric) }

    func text(_ value: Double, _ metric: Metric, editing: Bool = false) -> String {
        let digits = editing ? 4 : (metric == .weight ? 3 : 2)
        return displayValue(value, metric).formatted(.number.grouping(.never).precision(.fractionLength(0...digits)))
    }

    func parse(_ input: String, _ metric: Metric) -> Double? {
        // Accept decimal commas and decimal points, never grouping separators.
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: ",", with: ".")
            .replacingOccurrences(of: "٫", with: ".")
        let normalized = text.map { ch in ch.wholeNumberValue.map(String.init) ?? String(ch) }.joined()
        guard normalized.allSatisfy({ $0.isNumber || $0 == "." }),
              let number = Double(normalized), number.isFinite, number > 0 else { return nil }
        let value = number * factor(metric)
        // Catch unit mixups like entering grams in a kilogram field.
        guard value >= 0.01, value <= (metric == .weight ? 100 : 200) else { return nil }
        return value
    }
}

struct LMS {
    let l, m, s: Double

    func value(z: Double) -> Double {
        l == 0 ? m * exp(s * z) : m * exp(log1p(l * s * z) / l)
    }

    func zScore(_ value: Double, metric: Metric) -> Double {
        let logRatio = log(value / m)
        let z = l == 0 ? logRatio / s : expm1(l * logRatio) / (l * s)
        // WHO Anthro extends the weight distribution linearly in each tail.
        guard metric == .weight, abs(z) > 3 else { return z }
        let sign = z < 0 ? -1.0 : 1.0
        let edge = self.value(z: sign * 3)
        return sign * 3 + (value - edge) / abs(edge - self.value(z: sign * 2))
    }
}

struct Rank {
    let z: Double
    var percentile: Double { 50 * erfc(-z / sqrt(2)) }

    var label: String {
        if percentile < 1 { return "<1st" }
        if percentile > 99 { return ">99th" }
        let n = Int(percentile.rounded())
        if (11...13).contains(n) { return "\(n)th" }
        let suffix = [1: "st", 2: "nd", 3: "rd"][n % 10] ?? "th"
        return "\(n)\(suffix)"
    }

    func checkValue(for metric: Metric) -> Bool {
        switch metric {
        case .weight: z < -6 || z > 5
        case .length: abs(z) > 6
        case .head: abs(z) > 5
        }
    }
}

struct Standards {
    static let days = 0...1856
    private var tables = [Metric: [Sex: [LMS]]]()

    enum TableError: LocalizedError {
        case invalid
        var errorDescription: String? { "The WHO reference tables are missing or damaged. Reinstall the app with its original resources." }
    }

    init(url: URL?) throws {
        guard let url else { throw TableError.invalid }
        let rows = try String(contentsOf: url, encoding: .utf8).split(whereSeparator: \.isNewline)
        guard rows.first == "indicator,sex,day,L,M,S" else { throw TableError.invalid }
        for row in rows.dropFirst() {
            let fields = row.split(separator: ",", omittingEmptySubsequences: false)
            guard fields.count == 6, let metric = Metric(rawValue: String(fields[0])),
                  let sex = Sex(rawValue: String(fields[1])),
                  let day = Int(fields[2]), day == (tables[metric]?[sex]?.count ?? 0),
                  let l = Double(fields[3]), let m = Double(fields[4]), let s = Double(fields[5]),
                  l.isFinite, m.isFinite, s.isFinite, m > 0, s > 0 else {
                throw TableError.invalid
            }
            tables[metric, default: [:]][sex, default: []].append(LMS(l: l, m: m, s: s))
        }
        for metric in Metric.allCases {
            for sex in Sex.allCases where tables[metric]?[sex]?.count != Self.days.count {
                throw TableError.invalid
            }
        }
    }

    func reference(_ metric: Metric, _ sex: Sex, day: Int) -> LMS? {
        guard Self.days.contains(day) else { return nil }
        return tables[metric]?[sex]?[day]
    }

    func rank(_ metric: Metric, _ sex: Sex, day: Int, value: Double, position: Position) -> Rank? {
        let adjusted = value + (metric == .length ? position.correction(at: day) : 0)
        guard let table = reference(metric, sex, day: day),
              value > 0, adjusted > 0, adjusted.isFinite else { return nil }
        return Rank(z: table.zScore(adjusted, metric: metric))
    }
}
