import Foundation

@main
struct Checks {
    static func near(_ actual: Double, _ expected: Double, tolerance: Double = 1e-7,
                     file: StaticString = #file, line: UInt = #line) {
        precondition(abs(actual - expected) < tolerance, "\(actual) vs \(expected)", file: file, line: line)
    }

    static func mustFail(_ operation: () throws -> Void, file: StaticString = #file, line: UInt = #line) {
        do {
            try operation()
            preconditionFailure("Expected rejection", file: file, line: line)
        } catch {}
    }

    static func main() throws {
        let url = URL(fileURLWithPath: "Cubby/WHO/Standards.csv")
        let tables = try Standards(url: url)
        try references(tables)
        datesAndUnits()
        try records(tables)
        print("All checks passed.")
    }

    static func references(_ tables: Standards) throws {
        func rank(_ metric: Metric, _ sex: Sex, _ day: Int, _ value: Double,
                  _ position: Position = .lying) -> Rank {
            tables.rank(metric, sex, day: day, value: value, position: position)!
        }

        // Independent fixtures from WHO expanded percentile workbooks, rounded to 0.001.
        near(rank(.weight, .boy, 0, 2.507).percentile, 3, tolerance: 0.05)
        near(rank(.weight, .girl, 90, 7.369).percentile, 97, tolerance: 0.05)
        near(rank(.length, .boy, 90, 57.47).percentile, 3, tolerance: 0.05)
        near(rank(.length, .girl, 1856, 118.946, .standing).percentile, 97, tolerance: 0.05)
        near(rank(.head, .girl, 0, 31.651).percentile, 3, tolerance: 0.05)
        near(rank(.head, .boy, 90, 42.682).percentile, 97, tolerance: 0.05)
        near(rank(.weight, .girl, 180, 7.5).percentile, 60.27482179)
        near(rank(.weight, .boy, 0, 3.7).percentile, 75.80653093)
        near(rank(.weight, .boy, 0, 6.1).z, 4.749363979)
        near(rank(.weight, .boy, 0, 1.8).z, -3.7395894246)
        near(rank(.length, .boy, 730, 87.1018, .standing).percentile, 50)
        near(rank(.length, .boy, 731, 87.8303, .lying).percentile, 50)
        near(rank(.length, .girl, 731, 85.7299, .standing).percentile, 50)
        near(rank(.head, .girl, 1856, 49.9652).percentile, 50)
        precondition(rank(.weight, .boy, 0, 1.8).label == "<1st")
        precondition(rank(.weight, .boy, 0, 6.1).label == ">99th")
        precondition(rank(.weight, .girl, 180, 7.5).label == "60th")
        precondition(rank(.weight, .boy, 0, 10).checkValue(for: .weight))
        precondition(tables.reference(.head, .girl, day: -1) == nil)
        precondition(tables.reference(.head, .boy, day: 1857) == nil)
        for invalid in [0, -1, Double.nan, Double.infinity] {
            precondition(tables.rank(.weight, .girl, day: 0, value: invalid, position: .lying) == nil)
        }
        let logarithmic = LMS(l: 0, m: 3, s: 0.2)
        near(logarithmic.zScore(logarithmic.value(z: 1.25), metric: .weight), 1.25)

        var count = 0
        for metric in Metric.allCases {
            for sex in Sex.allCases {
                for day in Standards.days {
                    let table = tables.reference(metric, sex, day: day)!
                    for z in [-1.880793608151251, 0, 1.880793608151251] {
                        let result = rank(metric, sex, day, table.value(z: z), .standard(at: day))
                        near(result.percentile, z == 0 ? 50 : z < 0 ? 3 : 97)
                    }
                    count += 1
                }
            }
        }
        precondition(count == 11142)
        print("WHO fixtures and \(count) daily reference rows passed.")
    }

    static func datesAndUnits() {
        let madrid = TimeZone(identifier: "Europe/Madrid")!
        let iso = ISO8601DateFormatter()
        let previous = Day(iso.date(from: "2024-03-30T22:30:00Z")!, zone: madrid)
        let next = Day(iso.date(from: "2024-03-31T22:30:00Z")!, zone: madrid)
        precondition(next.index - previous.index == 2)
        let leapYear = Day(iso.date(from: "2024-02-28T12:00:00Z")!, zone: madrid)
        precondition(leapYear.adding(2).age(since: leapYear) == "2 days")
        precondition(Day(leapYear.date) == leapYear)
        near(Units.imperial.parse("10", .weight)!, 4.5359237)
        near(Units.imperial.parse("20.5", .length)!, 52.07)
        near(Units.metric.parse(" 7,42 ", .weight)!, 7.42)
        near(Units.metric.parse("٣٤٫٦", .head)!, 34.6)
        for bad in ["", "-1", "0", "nan", "1e2", "2..3", "3420", "1,3.8", "7 kg"] {
            precondition(Units.metric.parse(bad, .weight) == nil)
        }
        near(Units.imperial.displayValue(Units.imperial.parse("15.5", .head)!, .head), 15.5)
        print("Calendar dates, daylight saving time, units and decimal input passed.")
    }

    static func records(_ tables: Standards) throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let archive = Archive(file: directory.appendingPathComponent("test.json"))
        var family = try archive.load()
        precondition(family.active == nil)
        let birth = Day.today.adding(-100)
        var child = Child(name: "Test", birth: birth, sex: .girl)
        let first = Entry(date: birth, weight: 3.23, length: 49, position: .lying)
        var second = Entry(date: birth.adding(90), head: 39.483, position: .lying)
        try child.put(second)
        try child.put(first)
        precondition(child.entries == [first, second])
        precondition(child.latest(.weight) == first && child.latest(.head) == second)
        near(second.rank(.head, child: child, standards: tables)!.percentile, 50)
        second.note = "Checkup"
        try child.put(second)
        precondition(child.entries == [first, second])
        mustFail { try child.put(Entry(date: birth, weight: 3, position: .lying)) }
        mustFail { try child.put(Entry(date: birth.adding(-1), head: 35, position: .lying)) }
        mustFail { try child.put(Entry(date: Day.today.adding(1), weight: 3, position: .lying)) }
        mustFail { try child.put(Entry(date: Day.today, position: .lying)) }
        precondition(child.entries == [first, second])
        try family.save(child)
        var invalid = child
        invalid.birth = birth.adding(1)
        mustFail { try family.save(invalid) }
        let sibling = Child(name: "Test 2", birth: birth, sex: .boy)
        try family.save(sibling)
        precondition(family.active == sibling)
        family.units = .imperial
        try archive.write(family)
        let restored = try archive.load()
        precondition(restored == family)
        family.remove(sibling)
        precondition(family.active == child)
        try archive.write(family)
        let restoredAgain = try archive.load()
        precondition(restoredAgain == family)
        try Data("broken data".utf8).write(to: archive.file)
        mustFail { _ = try archive.load() }
        mustFail { _ = try Standards(url: archive.file) }
        print("Partial and duplicate visits, profile switching, edits, deletion and local storage passed.")
    }
}
