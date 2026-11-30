import AppIntents
import Foundation

/// Siri and Shortcuts: "When's my next match in SolarScout?" and "How's my
/// team doing in SolarScout?". Answers come from what the app last saved on
/// the phone, so they work without opening the app.
enum SolarShortcutText {
  static func payload() -> SolarCompanionPayload? {
    guard let data = SolarCompanionStore.sharedDefaults()
      .data(forKey: SolarCompanionStore.payloadKey) else { return nil }
    return try? JSONDecoder().decode(SolarCompanionPayload.self, from: data)
  }

  private static func field(_ name: String) -> String {
    let trimmed = name.trimmingCharacters(in: .whitespaces)
    if trimmed.isEmpty { return "" }
    return trimmed.lowercased().hasPrefix("field") ? trimmed : "Field \(trimmed)"
  }

  static func nextMatch() -> String {
    guard let payload = payload() else {
      return "Open SolarScout once so it knows your team."
    }
    let now = Int64(Date().timeIntervalSince1970 * 1000)
    // The first match that hasn't long started.
    let next = (payload.schedule ?? []).first { ($0.scheduledAt ?? 0) > now - 10 * 60 * 1000 }
    if let next, let at = next.scheduledAt {
      let time = Date(timeIntervalSince1970: TimeInterval(at) / 1000)
        .formatted(date: .omitted, time: .shortened)
      var sentence = "\(next.matchLabel) is at \(time)"
      let where_ = field(next.fieldName)
      if !where_.isEmpty { sentence += " on \(where_)" }
      sentence += "."
      if let color = next.allianceColor {
        let partners = next.partners?.trimmingCharacters(in: .whitespaces) ?? ""
        sentence += partners.isEmpty
          ? " You're \(color)."
          : " You're \(color) with \(partners)."
      }
      return sentence
    }
    if let upcoming = payload.upcoming, let at = upcoming.scheduledAt, at > now - 10 * 60 * 1000 {
      let time = Date(timeIntervalSince1970: TimeInterval(at) / 1000)
        .formatted(date: .omitted, time: .shortened)
      return "\(upcoming.matchLabel ?? upcoming.matchName) is at \(time)."
    }
    return "\(payload.teamNumber) has no matches coming up."
  }

  static func standing() -> String {
    guard let payload = payload() else {
      return "Open SolarScout once so it knows your team."
    }
    if let rank = payload.eventRank, rank > 0 {
      var sentence = "\(payload.teamNumber) is ranked \(rank)"
      if let count = payload.eventTeamCount, count > 0 { sentence += " of \(count)" }
      if let record = payload.eventRecord, !record.isEmpty { sentence += ", \(record)" }
      return sentence + "."
    }
    if let record = payload.recordLabel, record != "--" {
      return "\(payload.teamNumber) is \(record) this season."
    }
    return "No results for \(payload.teamNumber) yet."
  }
}

@available(iOS 16.0, *)
struct NextMatchIntent: AppIntent {
  static var title: LocalizedStringResource = "Next match"
  static var description = IntentDescription("When and where your team plays next.")

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: "\(SolarShortcutText.nextMatch())")
  }
}

@available(iOS 16.0, *)
struct TeamStandingIntent: AppIntent {
  static var title: LocalizedStringResource = "Team standing"
  static var description = IntentDescription("Your team's rank and record.")

  func perform() async throws -> some IntentResult & ProvidesDialog {
    .result(dialog: "\(SolarShortcutText.standing())")
  }
}

@available(iOS 16.0, *)
struct SolarShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: NextMatchIntent(),
      phrases: [
        "When's my next match in \(.applicationName)",
        "Next match in \(.applicationName)",
      ]
    )
    AppShortcut(
      intent: TeamStandingIntent(),
      phrases: [
        "How's my team doing in \(.applicationName)",
        "My standing in \(.applicationName)",
      ]
    )
  }
}
