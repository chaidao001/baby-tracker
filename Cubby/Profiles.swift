import SwiftUI

struct ProfileEditor: View {
    let store: Store
    let child: Child?
    let first: Bool
    var saved: () -> Void

    @State private var name: String
    @State private var birth: Date
    @State private var sex: Sex?
    @State private var units: Units
    @State private var failure: String?
    @State private var confirmDeletion = false
    @Environment(\.dismiss) private var dismiss

    init(store: Store, child: Child?, first: Bool = false, saved: @escaping () -> Void) {
        self.store = store
        self.child = child
        self.first = first
        self.saved = saved
        _name = State(initialValue: child?.name ?? "")
        _birth = State(initialValue: child?.birth.date ?? Day.today.date)
        _sex = State(initialValue: child?.sex)
        _units = State(initialValue: store.family.units)
    }

    private var cleanName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                if !first {
                    HStack {
                        Button("Cancel") { dismiss() }
                        Spacer()
                    }
                    .buttonStyle(.plain)
                }
                if first { WelcomeArt() }
                VStack(spacing: 8) {
                    Text(first ? "Welcome to Cubby" : child == nil ? "Add a baby" : "Edit profile")
                        .font(.largeTitle.bold()).multilineTextAlignment(.center)
                    Text(first ? "Follow your baby’s growth with WHO percentiles from birth to age five." :
                            "Your baby’s birthday and sex determine which WHO growth curves to use.")
                        .font(.body).multilineTextAlignment(.center)
                        .foregroundStyle(Color.quiet).fixedSize(horizontal: false, vertical: true)
                }
                VStack(alignment: .leading, spacing: 17) {
                    HStack(spacing: 12) {
                        Image(systemName: "heart").frame(width: 20).foregroundStyle(Color.pine)
                        TextField("Baby’s name or nickname", text: $name)
                            .textFieldStyle(.plain).font(.body.weight(.medium))
                    }
                    .frame(minHeight: 32)
                    Divider()
                    HStack {
                        Image(systemName: "calendar").frame(width: 20).foregroundStyle(Color.pine)
                        DatePicker("Birthday", selection: $birth, in: ...Day.today.date, displayedComponents: .date)
                    }
                    Divider()
                    VStack(alignment: .leading, spacing: 10) {
                        Text("WHO reference").font(.subheadline.bold())
                        HStack(spacing: 10) {
                            ForEach(Sex.allCases, id: \.self) { choice in
                                Button { sex = choice } label: {
                                    HStack(spacing: 7) {
                                        Image(systemName: sex == choice ? "checkmark.circle.fill" : "circle")
                                        Text(choice.title).fontWeight(.semibold)
                                    }
                                    .foregroundStyle(sex == choice ? Color.pine : Color.quiet)
                                    .frame(maxWidth: .infinity).padding(.vertical, 13)
                                    .background(sex == choice ? Color.foam : Color.paper, in: RoundedRectangle(cornerRadius: 14))
                                }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(sex == choice ? .isSelected : [])
                            }
                        }
                    }
                    if first {
                        Divider()
                        UnitPicker(units: $units)
                    }
                }
                .padding(20).card()
                if let failure { Text(failure).font(.callout).foregroundStyle(Color.warning) }
                MainButton(title: child == nil ? "Create profile" : "Save profile",
                           enabled: !cleanName.isEmpty && sex != nil, action: save)
                if first {
                    Label("Saved privately on this device", systemImage: "lock.fill")
                        .font(.footnote).foregroundStyle(Color.quiet)
                }
                if let child {
                    Button("Delete profile", role: .destructive) { confirmDeletion = true }
                        .foregroundStyle(Color.warning)
                        .confirmationDialog("Delete \(child.name) and all their measurements?",
                                            isPresented: $confirmDeletion, titleVisibility: .visible) {
                            Button("Delete profile and history", role: .destructive) {
                                do {
                                    try store.commit { $0.remove(child) }
                                    saved()
                                } catch { failure = error.localizedDescription }
                            }
                        }
                }
            }
            .padding(22).frame(maxWidth: 520).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color.paper.ignoresSafeArea())
    }

    private func save() {
        guard let sex else { return }
        var profile = child ?? Child(name: cleanName, birth: Day(birth), sex: sex)
        profile.name = cleanName
        profile.birth = Day(birth)
        profile.sex = sex
        do {
            try store.commit {
                try $0.save(profile)
                if first { $0.units = units }
            }
            saved()
        } catch { failure = error.localizedDescription }
    }
}

private struct UnitPicker: View {
    @Binding var units: Units
    var body: some View {
        HStack {
            Text("Units").font(.subheadline.bold())
            Spacer()
            Picker("Units", selection: $units) {
                ForEach(Units.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            .labelsHidden().pickerStyle(.segmented).frame(maxWidth: 210)
        }
    }
}

struct Profiles: View {
    @ObservedObject var store: Store
    @Environment(\.dismiss) private var dismiss
    private struct EditRequest: Identifiable {
        let id = UUID()
        let child: Child?
    }
    @State private var editor: EditRequest?
    @State private var failure: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    ForEach(store.family.children) { child in
                        HStack(spacing: 12) {
                            Button {
                                do {
                                    try store.commit { $0.selected = child.id }
                                    dismiss()
                                } catch { failure = error.localizedDescription }
                            } label: {
                                HStack(spacing: 12) {
                                    Cub().frame(width: 44)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(child.name).font(.headline)
                                        Text("\(child.sex.title) · \(child.birth.title)")
                                            .font(.caption).foregroundStyle(Color.quiet)
                                    }
                                    Spacer()
                                    if store.family.active?.id == child.id {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.pine)
                                    }
                                }
                                .contentShape(Rectangle())
                            }.buttonStyle(.plain)
                            Button("Edit") {
                                editor = EditRequest(child: child)
                            }.font(.subheadline.bold()).foregroundStyle(Color.pine)
                        }
                        .padding(15).card()
                    }
                    Button {
                        editor = EditRequest(child: nil)
                    } label: {
                        Label("Add another baby", systemImage: "plus.circle.fill").font(.headline)
                    }
                    .foregroundStyle(Color.pine)
                    .padding(.vertical, 8)
                    UnitPicker(units: Binding(get: { store.family.units }, set: { choice in
                        do { try store.commit { $0.units = choice } }
                        catch { failure = error.localizedDescription }
                    })).padding(18).card()
                    if let failure { Text(failure).foregroundStyle(Color.warning) }
                    Text("Units apply to every profile. Original measurements are preserved when you switch.")
                        .font(.footnote).foregroundStyle(Color.quiet)
                }
                .padding(20)
            }
            .background(Color.paper.ignoresSafeArea())
            .navigationTitle("Profiles & units")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .sheet(item: $editor) { request in
                ProfileEditor(store: store, child: request.child) {
                    editor = nil
                }.cubbyStyle()
            }
        }
    }
}
