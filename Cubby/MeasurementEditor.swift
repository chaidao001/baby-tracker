import SwiftUI

struct MeasurementEditor: View {
    let store: Store
    let child: Child

    @Environment(\.dismiss) private var dismiss
    @State private var original: Entry?
    @State private var date: Date
    @State private var fields: [Metric: String]
    @State private var position: Position
    @State private var note: String
    @State private var failure: String?
    @State private var deleting = false
    @State private var confirming = false

    init(store: Store, child: Child, entry: Entry?) {
        self.store = store
        self.child = child
        let day = entry?.date ?? min(Day.today, child.lastSupported)
        _original = State(initialValue: entry)
        _date = State(initialValue: day.date)
        _fields = State(initialValue: Self.fieldValues(entry, store.family.units))
        _position = State(initialValue: entry?.position ?? .standard(at: day.index - child.birth.index))
        _note = State(initialValue: entry?.note ?? "")
    }

    private static func fieldValues(_ entry: Entry?, _ units: Units) -> [Metric: String] {
        var values: [Metric: String] = [:]
        for metric in Metric.allCases {
            if let raw = entry?[metric] { values[metric] = units.text(raw, metric, editing: true) }
        }
        return values
    }

    private var units: Units { store.family.units }
    private var day: Day { Day(date) }
    private var age: Int { day.index - child.birth.index }
    private var duplicate: Entry? { child.entries.first { $0.date == day && $0.id != original?.id } }
    private var filled: [Metric] { Metric.allCases.filter { !(fields[$0] ?? "").isEmpty } }
    private var canSave: Bool { duplicate == nil && !filled.isEmpty && filled.allSatisfy { rank($0) != nil } }
    private var needsCheck: Bool { filled.contains { rank($0)?.checkValue(for: $0) == true } }

    private func value(_ metric: Metric) -> Double? {
        guard let text = fields[metric] else { return nil }
        // Editing just the date or note must not introduce a unit conversion round-trip.
        if let raw = original?[metric], text == units.text(raw, metric, editing: true) { return raw }
        return units.parse(text, metric)
    }

    private func rank(_ metric: Metric) -> Rank? {
        guard let number = value(metric) else { return nil }
        return store.standards.rank(metric, child.sex, day: age, value: number, position: position)
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button("Cancel") { dismiss() }.buttonStyle(.plain)
                Spacer()
                Text(child.name).font(.headline).lineLimit(1)
            }
            .padding(20)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(original == nil ? "Add measurement" : "Edit measurement").font(.title.bold())
                    VStack(alignment: .leading, spacing: 6) {
                        DatePicker("Measured on", selection: $date,
                                   in: child.birth.date...max(child.birth, min(Day.today, child.lastSupported)).date,
                                   displayedComponents: .date)
                            .font(.headline)
                            .onChange(of: day) {
                                if original == nil && value(.length) == nil { position = .standard(at: age) }
                            }
                        Text(day.age(since: child.birth)).font(.subheadline).foregroundStyle(Color.quiet)
                        if child.lastSupported < .today && original == nil {
                            Text("WHO charts end on \(child.lastSupported.title). You can add earlier visits.")
                                .font(.footnote).foregroundStyle(Color.quiet)
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(16).card()
                    if let duplicate {
                        duplicateNotice(duplicate)
                    } else {
                        Text("Enter any measurements you have.").font(.subheadline).foregroundStyle(Color.quiet)
                        VStack(spacing: 16) {
                            ForEach(Metric.allCases) { metric in
                                if metric != .weight { Divider() }
                                field(metric)
                            }
                        }
                        .padding(16).card()
                        TextField("Notes (optional)", text: $note, axis: .vertical)
                            .lineLimit(1...5).textFieldStyle(.plain).padding(18).card()
                    }
                    if let failure { Text(failure).font(.callout).foregroundStyle(Color.warning) }
                    if let original {
                        Button("Delete measurement", role: .destructive) { deleting = true }
                            .buttonStyle(.plain)
                            .foregroundStyle(Color.warning)
                            .frame(maxWidth: .infinity).padding(.vertical, 10)
                            .confirmationDialog("Delete the check-in from \(original.date.title)?",
                                                isPresented: $deleting, titleVisibility: .visible) {
                                Button("Delete measurement", role: .destructive) {
                                    var updated = child
                                    updated.entries.removeAll { $0.id == original.id }
                                    commit(updated)
                                }
                            }
                    }
                }
                .padding(.horizontal, 18).padding(.bottom, 16)
            }
            .scrollDismissesKeyboard(.interactively)
            MainButton(title: original == nil ? "Save measurement" : "Save changes", enabled: canSave) {
                if needsCheck { confirming = true } else { save() }
            }
            .padding(18)
            .alert("Double-check the measurements", isPresented: $confirming) {
                Button("Review", role: .cancel) {}
                Button("Save as entered", action: save)
            } message: {
                Text("One or more values are unusually far from the WHO reference. Check the units, birthday and measurement date.")
            }
        }
        .background(Color.paper.ignoresSafeArea())
    }

    private func duplicateNotice(_ existing: Entry) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("There’s already a check-in for this day. Choose a different date or edit the saved entry.")
                .font(.subheadline)
            if original == nil {
                Button("Edit saved entry") {
                    original = existing
                    fields = Self.fieldValues(existing, units)
                    position = existing.position
                    note = existing.note
                }.font(.headline).foregroundStyle(Color.pine)
            }
        }.padding(18).card()
    }

    private func field(_ metric: Metric) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 9) {
                Image(systemName: metric.icon).foregroundStyle(metric.accent)
                    .frame(width: 34, height: 34).background(metric.tint, in: Circle())
                Text(metric == .length ? (position == .lying ? "Length" : "Height") : metric.title)
                    .font(.subheadline.bold())
                Spacer(minLength: 4)
                TextField("—", text: Binding(get: { fields[metric] ?? "" }, set: { fields[metric] = $0 }))
                    .accessibilityLabel("\(metric.title) in \(units.symbol(metric))")
                    .multilineTextAlignment(.trailing).textFieldStyle(.plain).decimalKeyboard()
                    .font(.headline).frame(width: 78).padding(.vertical, 11).padding(.horizontal, 8)
                    .background(Color.paper, in: RoundedRectangle(cornerRadius: 12))
                Text(units.symbol(metric)).font(.subheadline.bold()).foregroundStyle(Color.quiet)
            }
            if metric == .length {
                Picker("Measurement position", selection: $position) {
                    ForEach(Position.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }.labelsHidden().pickerStyle(.segmented)
                if position != .standard(at: age) {
                    Text(position == .standing ? "WHO adds 0.7 cm to estimate lying length." :
                            "WHO subtracts 0.7 cm to estimate standing height.")
                        .font(.footnote).foregroundStyle(Color.quiet)
                }
            }
            if let result = rank(metric) {
                Text("\(result.label) percentile\(result.checkValue(for: metric) ? " · Check value and units" : "")")
                    .font(.footnote.bold()).foregroundStyle(result.checkValue(for: metric) ? Color.warning : metric.accent)
            } else if filled.contains(metric) {
                Text("Check the value in \(units.symbol(metric)). Use a positive decimal number.")
                    .font(.footnote).foregroundStyle(Color.warning)
            }
        }
    }

    private func save() {
        guard canSave else { return }
        let entry = Entry(id: original?.id ?? UUID(), date: day, weight: value(.weight),
                          length: value(.length), head: value(.head), position: position,
                          note: note.trimmingCharacters(in: .whitespacesAndNewlines))
        var updated = child
        do {
            try updated.put(entry)
            commit(updated)
        } catch { failure = error.localizedDescription }
    }

    private func commit(_ updated: Child) {
        do {
            try store.commit { try $0.save(updated) }
            dismiss()
        } catch { failure = error.localizedDescription }
    }
}
