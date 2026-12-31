import SwiftUI

@MainActor
final class Store: ObservableObject {
    private let archive: Archive
    let standards: Standards
    @Published private(set) var family: Family

    init(archive: Archive, standards: Standards) throws {
        self.archive = archive
        self.standards = standards
        family = try archive.load()
    }

    func commit(_ change: (inout Family) throws -> Void) throws {
        var updated = family
        try change(&updated)
        try archive.write(updated)
        family = updated
    }
}

private enum Panel: Identifiable {
    case profiles, history, measurement(Entry?), guide
    var id: String {
        switch self {
        case .profiles: "profiles"
        case .history: "history"
        case .measurement(let entry): entry?.id.uuidString ?? "add"
        case .guide: "guide"
        }
    }
}

struct Home: View {
    @ObservedObject var store: Store
    @State private var panel: Panel?

    var body: some View {
        Group {
            if let child = store.family.active {
                Dashboard(child: child, standards: store.standards, units: store.family.units,
                          profiles: { panel = .profiles }, guide: { panel = .guide },
                          history: { panel = .history }, edit: { panel = .measurement($0) })
                    .id(child.id)
            } else {
                ProfileEditor(store: store, child: nil, first: true) {
                    panel = .measurement(nil)
                }
            }
        }
        .sheet(item: $panel) { route in
            Group {
                switch route {
                case .profiles:
                    Profiles(store: store)
                case .history:
                    History(store: store)
                case .measurement(let entry):
                    if let child = store.family.active {
                        MeasurementEditor(store: store, child: child, entry: entry)
                    }
                case .guide:
                    Guide()
                }
            }
            .cubbyStyle()
        }
    }
}

struct Dashboard: View {
    let child: Child
    let standards: Standards
    let units: Units
    let profiles: () -> Void
    let guide: () -> Void
    let history: () -> Void
    let edit: (Entry?) -> Void

    @State private var metric: Metric = .weight
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 19) {
                    header
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Text("Percentiles").font(.largeTitle.bold()).minimumScaleFactor(0.76)
                            Spacer()
                            Button(action: history) {
                                Label("History", systemImage: "clock.arrow.circlepath")
                                    .font(.subheadline.bold()).foregroundStyle(Color.pine)
                                    .padding(.vertical, 12)
                            }.buttonStyle(.plain)
                        }
                        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 9))
                        layout {
                            ForEach(Metric.allCases) { item in
                                metricButton(item)
                            }
                        }
                    }
                    GrowthChart(child: child, metric: metric, units: units, standards: standards, edit: edit)
                    Button(action: guide) {
                        Label("Understanding WHO percentiles", systemImage: "info.circle")
                            .font(.footnote.weight(.medium)).foregroundStyle(Color.quiet)
                            .frame(maxWidth: .infinity).padding(.vertical, 4)
                    }.buttonStyle(.plain)
                }
                .padding(.horizontal, 18).padding(.vertical, 14)
                .frame(maxWidth: 620)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            if child.birth > Day.today {
                Text("This birthday is in the future. Check the profile or your device’s date.")
                    .font(.callout).foregroundStyle(Color.warning).padding(18)
            } else {
                MainButton(title: "Add measurement", symbol: "plus") { edit(nil) }
                    .padding(.horizontal, 18).padding(.vertical, 10).frame(maxWidth: 620)
            }
        }
        .background(Color.paper.ignoresSafeArea())
        .onAppear { selectAvailableMetric() }
        .onChange(of: child.entries) { selectAvailableMetric() }
    }

    private func selectAvailableMetric() {
        if child.latest(metric) == nil, let available = Metric.allCases.first(where: { child.latest($0) != nil }) {
            metric = available
        }
    }

    private var header: some View {
        HStack {
            Button(action: profiles) {
                HStack(spacing: 12) {
                    Cub().padding(2).frame(width: 54, height: 54).background(Color.foam, in: Circle())
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(child.name).lineLimit(1).font(.title2.bold())
                            Image(systemName: "chevron.down").font(.caption.bold())
                        }
                        Text(Day.today.age(since: child.birth)).font(.subheadline).foregroundStyle(Color.quiet)
                    }
                }
            }.buttonStyle(.plain).accessibilityHint("Switch or edit profiles")
            Spacer()
            Button(action: profiles) {
                Image(systemName: "slider.horizontal.3").font(.title3.weight(.semibold))
                    .frame(width: 44, height: 44).background(.white, in: Circle())
            }
            .buttonStyle(.plain).accessibilityLabel("Profiles and units")
        }
    }

    private func metricButton(_ item: Metric) -> some View {
        let entry = child.latest(item)
        let rank = entry?.rank(item, child: child, standards: standards)
        let age = (entry?.date ?? Day.today).index - child.birth.index
        let isActive = metric == item
        let dateSet = Set(Metric.allCases.compactMap { child.latest($0)?.date })
        return Button { metric = item } label: {
            VStack(spacing: 7) {
                HStack(spacing: 5) {
                    Image(systemName: item.icon)
                    Text(item.label(at: age))
                }
                .font(.subheadline.bold()).foregroundStyle(item.accent)
                Text(rank?.label ?? "—")
                    .font(.system(.largeTitle, design: .rounded, weight: .bold))
                    .monospacedDigit()
                if let value = entry?[item] {
                    Text("\(units.text(value, item)) \(units.symbol(item))")
                        .font(.subheadline.weight(.semibold))
                } else {
                    Text("No data").font(.subheadline)
                }
                if dateSet.count > 1 {
                    Text(entry.map { $0.date.date.formatted(.dateTime.month(.abbreviated).day()) } ?? " ")
                        .font(.caption)
                }
            }
            .lineLimit(1).minimumScaleFactor(0.62)
            .padding(.horizontal, 5).padding(.vertical, 15)
            .frame(maxWidth: .infinity)
            .background(item.tint.opacity(isActive ? 1 : 0.62), in: RoundedRectangle(cornerRadius: 21))
            .overlay(RoundedRectangle(cornerRadius: 21).strokeBorder(isActive ? item.accent : .clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.title)
        .accessibilityValue(rank.map { "\($0.label) percentile, \(entry?.date.title ?? "")" } ?? "No data")
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}
