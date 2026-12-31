import Foundation

// A Gregorian calendar day, independent of time of day, DST, and travel.
struct Day: Codable, Hashable, Comparable {
    let index: Int
    private static var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        return calendar
    }

    init(index: Int) { self.index = index }

    init(_ date: Date, zone: TimeZone = .current) {
        var local = Calendar(identifier: .gregorian)
        local.timeZone = zone
        let parts = local.dateComponents([.year, .month, .day], from: date)
        index = Int(Self.utc.date(from: parts)!.timeIntervalSince1970 / 86400)
    }

    static var today: Day { Day(Date()) }
    static func < (lhs: Day, rhs: Day) -> Bool { lhs.index < rhs.index }
    func adding(_ days: Int) -> Day { Day(index: index + days) }
    private var midnight: Date { Date(timeIntervalSince1970: Double(index) * 86400) }

    var date: Date {
        var parts = Self.utc.dateComponents([.year, .month, .day], from: midnight)
        parts.hour = 12
        return Calendar(identifier: .gregorian).date(from: parts) ?? midnight
    }

    var title: String { date.formatted(date: .abbreviated, time: .omitted) }

    func age(since birth: Day) -> String {
        let parts = Self.utc.dateComponents([.year, .month, .day], from: birth.midnight, to: midnight)
        let values = [(parts.year ?? 0, "year"), (parts.month ?? 0, "month"), (parts.day ?? 0, "day")]
        let words = values.filter { $0.0 > 0 }.prefix(2).map { n, unit in
            "\(n) \(unit)\(n == 1 ? "" : "s")"
        }
        return words.isEmpty ? "At birth" : words.joined(separator: ", ")
    }
}

struct Entry: Identifiable, Codable, Equatable {
    var id = UUID()
    var date: Day
    var weight: Double?
    var length: Double?
    var head: Double?
    var position: Position
    var note = ""

    subscript(metric: Metric) -> Double? {
        switch metric {
        case .weight: weight
        case .length: length
        case .head: head
        }
    }

    func rank(_ metric: Metric, child: Child, standards: Standards) -> Rank? {
        guard let value = self[metric] else { return nil }
        return standards.rank(metric, child.sex, day: date.index - child.birth.index,
                              value: value, position: position)
    }
}

struct Child: Identifiable, Codable, Equatable {
    var id = UUID()
    var name: String
    var birth: Day
    var sex: Sex
    var entries: [Entry] = []

    var lastSupported: Day { birth.adding(Standards.days.upperBound) }
    func latest(_ metric: Metric) -> Entry? { entries.last { $0[metric] != nil } }

    mutating func put(_ entry: Entry) throws {
        guard entry.date >= birth, entry.date <= lastSupported, entry.date <= .today else {
            throw RecordError.date
        }
        guard !entries.contains(where: { $0.id != entry.id && $0.date == entry.date }) else {
            throw RecordError.duplicate
        }
        let values = Metric.allCases.compactMap { entry[$0] }
        guard !values.isEmpty, values.allSatisfy({ $0.isFinite && $0 > 0 }) else { throw RecordError.empty }
        entries.removeAll { $0.id == entry.id }
        entries.append(entry)
        entries.sort { $0.date < $1.date }
    }
}

enum RecordError: LocalizedError {
    case duplicate, date, empty, profile
    var errorDescription: String? {
        switch self {
        case .duplicate: "There’s already an entry for this day. Edit it in History to add more measurements."
        case .date: "Choose a date from birth through day 1,856, up to today."
        case .empty: "Add at least one positive measurement."
        case .profile: "Check the name and birthday. All saved measurements must fall within the WHO age range."
        }
    }
}

struct Family: Codable, Equatable {
    var children: [Child] = []
    var selected: UUID?
    var units: Units = .metric

    var active: Child? { children.first { $0.id == selected } ?? children.first }

    mutating func save(_ child: Child) throws {
        guard !child.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              child.birth <= .today,
              child.entries.allSatisfy({ $0.date >= child.birth && $0.date <= child.lastSupported })
        else { throw RecordError.profile }
        if let i = children.firstIndex(where: { $0.id == child.id }) {
            children[i] = child
        } else {
            children.append(child)
        }
        selected = child.id
    }

    mutating func remove(_ child: Child) {
        children.removeAll { $0.id == child.id }
        if selected == child.id { selected = children.first?.id }
    }
}

struct Archive {
    let file: URL

    func load() throws -> Family {
        do {
            return try JSONDecoder().decode(Family.self, from: Data(contentsOf: file))
        } catch CocoaError.fileReadNoSuchFile {
            return Family()
        }
    }

    func write(_ family: Family) throws {
        let folder = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(family)
        #if os(iOS)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
        #else
        try data.write(to: file, options: .atomic)
        #endif
    }
}
