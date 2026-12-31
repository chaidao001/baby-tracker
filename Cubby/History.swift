import SwiftUI

struct History: View {
    @ObservedObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var edit: Entry?

    var body: some View {
        NavigationStack {
            ScrollView {
                if let child = store.family.active {
                    LazyVStack(spacing: 16) {
                        if child.entries.isEmpty {
                            ContentUnavailableView("No measurements yet", systemImage: "calendar",
                                                   description: Text("Your saved check-ins will appear here."))
                        }
                        ForEach(child.entries.reversed()) { entry in
                            Button { edit = entry } label: {
                                visit(entry, child)
                            }.buttonStyle(.plain)
                        }
                    }
                    .padding(18)
                }
            }
            .background(Color.paper.ignoresSafeArea())
            .navigationTitle("History")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .sheet(item: $edit) { entry in
                if let child = store.family.active {
                    MeasurementEditor(store: store, child: child, entry: entry).cubbyStyle()
                }
            }
        }
    }

    private func visit(_ entry: Entry, _ child: Child) -> some View {
        let units = store.family.units
        return VStack(alignment: .leading, spacing: 13) {
            HStack {
                Text(entry.date.title).font(.headline)
                Spacer()
                Image(systemName: "pencil").foregroundStyle(Color.pine)
            }
            Text(entry.date.age(since: child.birth)).font(.subheadline).foregroundStyle(Color.quiet)
            Divider()
            ForEach(Metric.allCases) { item in
                if let value = entry[item], let result = entry.rank(item, child: child, standards: store.standards) {
                    HStack(spacing: 8) {
                        Image(systemName: item.icon).foregroundStyle(item.accent).frame(width: 19)
                        Text(item == .length ? (entry.position == .lying ? "Length" : "Height") : item.title)
                        Spacer(minLength: 2)
                        Text("\(units.text(value, item)) \(units.symbol(item))").bold()
                        Text(result.label).bold().foregroundStyle(item.accent)
                            .frame(minWidth: 46).padding(5).background(item.tint, in: Capsule())
                    }
                    .font(.subheadline)
                }
            }
            if !entry.note.isEmpty { Text(entry.note).font(.callout).foregroundStyle(Color.quiet) }
        }
        .padding(18).card()
    }
}

struct Guide: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 19) {
                    topic("What’s a percentile?", "A weight at the 60th percentile means about 60 out of 100 children of the same age and sex in the WHO standard weigh less. The 50th is the middle of the reference group.")
                    topic("Reading the chart", "The green line joins your measurements. The pale band runs from the 3rd to the 97th percentile, the darker band from the 15th to the 85th. The dashed line marks the 50th. Tap a dot for the visit, or choose Percentiles to follow the ranks over time.")
                    topic("Measuring length and height", "Use lying length through day 730, then standing height. If the position differs, Cubby adds 0.7 cm to standing height or subtracts 0.7 cm from lying length for the chart. History keeps the original value.")
                    topic("Measuring head size", "Use a non-stretch tape around the widest part of the head, above the eyebrows and ears and around the back of the head.")
                    topic("Age and interpretation", "Cubby uses chronological age in days from birth through day 1,856. It does not adjust for prematurity. Growth patterns over time matter more than a single reading. A pediatrician can help interpret changes and choose appropriate charts, especially for premature babies.")
                    Link("WHO Child Growth Standards ↗", destination: URL(string: "https://www.who.int/tools/child-growth-standards/standards")!)
                        .font(.headline).foregroundStyle(Color.pine)
                    Text("Cubby is a personal tracker. It does not diagnose health conditions.")
                        .font(.footnote).foregroundStyle(Color.quiet)
                }
                .padding(22)
            }
            .background(Color.paper.ignoresSafeArea())
            .navigationTitle("Growth guide")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private func topic(_ title: String, _ copy: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.headline)
            Text(copy).foregroundStyle(Color.quiet).fixedSize(horizontal: false, vertical: true)
        }
    }
}
