import ActivityKit
import SwiftUI
import WidgetKit

private let appGroupIdentifier = "group.dev.minzhang.solarV6.shared"
private let payloadKey = "solar_companion_payload"
private let nextMatchDeepLinkURL = URL(string: "dev.minzhang.solarV6://companion/next-match")
private let recentResultDeepLinkURL = URL(string: "dev.minzhang.solarV6://companion/recent-result")

// Mirrors ios/Runner/SolarCompanionStore.swift. Fields added later are
// optional so a payload saved by an older app still decodes.

private struct SolarUpcomingPayload: Codable {
  let id: Int
  let eventName: String
  let divisionName: String
  let matchName: String
  let matchLabel: String?
  let fieldName: String
  let scheduledAt: Int64?
  let redAlliance: String
  let blueAlliance: String
}

private struct SolarRecentResultPayload: Codable {
  let id: Int
  let eventName: String
  let divisionName: String
  let matchName: String
  let matchLabel: String?
  let fieldName: String
  let completedAt: Int64?
  let allianceColor: String
  let allianceScore: Int
  let opponentScore: Int
  let redAlliance: String
  let blueAlliance: String
}

private struct SolarScheduledMatchPayload: Codable {
  let id: Int
  let matchLabel: String
  let fieldName: String
  let scheduledAt: Int64?
  let allianceColor: String?
  /// The user's alliance partners, e.g. "8737H" (alerts only).
  let partners: String?
  var redAlliance: String? = nil
  var blueAlliance: String? = nil
}

private struct SolarCompanionPayload: Codable {
  let teamNumber: String
  let teamName: String?
  let recordLabel: String?
  let worldRankLabel: String?
  let solarizeRankLabel: String?
  let rankingSummary: String?
  let predictedScoreLine: String?
  let redWinChance: Int?
  let eventRank: Int?
  let eventTeamCount: Int?
  let eventRecord: String?
  let wp: Int?
  let ap: Int?
  let sp: Int?
  let upcoming: SolarUpcomingPayload?
  let schedule: [SolarScheduledMatchPayload]?
  let recentResults: [SolarRecentResultPayload]
  let updatedAt: Int64?
}

private struct SolarCompanionEntry: TimelineEntry {
  let date: Date
  let payload: SolarCompanionPayload?
}

private struct SolarCompanionProvider: TimelineProvider {
  func placeholder(in context: Context) -> SolarCompanionEntry {
    SolarCompanionEntry(date: Date(), payload: nil)
  }

  func getSnapshot(in context: Context, completion: @escaping (SolarCompanionEntry) -> Void) {
    completion(SolarCompanionEntry(date: Date(), payload: loadPayload()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<SolarCompanionEntry>) -> Void) {
    let entry = SolarCompanionEntry(date: Date(), payload: loadPayload())
    let refreshDate = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date()
    completion(Timeline(entries: [entry], policy: .after(refreshDate)))
  }

  private func loadPayload() -> SolarCompanionPayload? {
    guard
      let defaults = UserDefaults(suiteName: appGroupIdentifier),
      let data = defaults.data(forKey: payloadKey)
    else {
      return nil
    }

    return try? JSONDecoder().decode(SolarCompanionPayload.self, from: data)
  }
}

// MARK: - Look

/// The app's minimal colours: white or near-black, quiet greys, and red/blue
/// kept for alliances.
private struct SolarPalette {
  let bg: Color
  let ink: Color
  let sub: Color
  let muted: Color
  let line: Color
  let red: Color
  let blue: Color
  let redCard: Color
  let blueCard: Color

  static func of(_ scheme: ColorScheme) -> SolarPalette {
    scheme == .dark
      ? SolarPalette(
          bg: Color(red: 0.086, green: 0.098, blue: 0.122),
          ink: Color(red: 0.933, green: 0.941, blue: 0.957),
          sub: Color(red: 0.765, green: 0.784, blue: 0.824),
          muted: Color(red: 0.608, green: 0.635, blue: 0.682),
          line: Color(red: 0.149, green: 0.169, blue: 0.204),
          red: Color(red: 1.0, green: 0.584, blue: 0.635),
          blue: Color(red: 0.639, green: 0.737, blue: 1.0),
          redCard: Color(red: 0.227, green: 0.114, blue: 0.149),
          blueCard: Color(red: 0.106, green: 0.161, blue: 0.267)
        )
      : SolarPalette(
          bg: .white,
          ink: Color(red: 0.067, green: 0.094, blue: 0.153),
          sub: Color(red: 0.294, green: 0.322, blue: 0.376),
          muted: Color(red: 0.420, green: 0.447, blue: 0.502),
          line: Color(red: 0.925, green: 0.933, blue: 0.949),
          red: Color(red: 0.706, green: 0.184, blue: 0.251),
          blue: Color(red: 0.153, green: 0.322, blue: 0.780),
          redCard: Color(red: 1.0, green: 0.910, blue: 0.910),
          blueCard: Color(red: 0.875, green: 0.914, blue: 1.0)
        )
  }

  func alliance(_ side: String?) -> Color {
    side == "blue" ? blue : side == "red" ? red : ink
  }

  func card(_ side: String?) -> Color {
    side == "blue" ? blueCard : side == "red" ? redCard : line
  }
}

private func solarText(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
  .system(size: size, weight: weight)
}

private extension View {
  @ViewBuilder
  func solarWidgetBackground(_ color: Color) -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      self.containerBackground(for: .widget) { color }
    } else {
      self.background(color)
    }
  }
}

/// Which alliance the user's team is on ("red", "blue" or nil).
private func allianceOf(team: String, red: String, blue: String) -> String? {
  let key = team.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
  guard !key.isEmpty else { return nil }
  if red.uppercased().contains(key) { return "red" }
  if blue.uppercased().contains(key) { return "blue" }
  return nil
}

private func date(_ millis: Int64?) -> Date? {
  guard let millis, millis > 0 else { return nil }
  return Date(timeIntervalSince1970: TimeInterval(millis) / 1000)
}

private func matchTime(_ millis: Int64?) -> String {
  guard let at = date(millis) else { return "Time TBD" }
  return at.formatted(date: .omitted, time: .shortened)
}

/// "98601B • 8737H" from older payloads reads as "98601B · 8737H".
private func teams(_ value: String) -> String {
  value.replacingOccurrences(of: " • ", with: " · ")
}

/// "Field 3" stays as is; a named field ("Demogorgan") gets "Field " in front
/// only where [prefixed] asks for it.
private func fieldLabel(_ name: String, prefixed: Bool) -> String {
  let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
  guard prefixed, !trimmed.lowercased().hasPrefix("field") else { return trimmed }
  return trimmed.isEmpty ? "" : "Field \(trimmed)"
}

/// The user's alliance's chance to win, 0-100.
private func teamChance(redWinChance: Int?, side: String?) -> Int? {
  guard let red = redWinChance else { return nil }
  return side == "blue" ? 100 - red : red
}

/// "#9 of 36", or "#9" when the field size is unknown.
private func rankLine(_ rank: Int?, of count: Int?) -> String? {
  guard let rank else { return nil }
  guard let count, count > 0 else { return "#\(rank)" }
  return "#\(rank) of \(count)"
}

private func joined(_ parts: [String?]) -> String {
  parts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
}

/// "Q50 in 8 min", kept current by the system.
private func countdownTitle(_ label: String, to target: Date, size: CGFloat) -> Text {
  let match = Text("\(label) ").font(activityText(size, weight: .semibold))
  let light = activityText(size, weight: .light)
  if #available(iOSApplicationExtension 18.0, *) {
    // Reads "in 8 min" on its own.
    return match
      + Text(
        .currentDate,
        format: .reference(to: target, allowedFields: [.hour, .minute], maxFieldCount: 1)
      ).font(light)
  }
  return match + Text("in ").font(light) + Text(target, style: .relative).font(light)
}

private struct SolarLabel: View {
  let text: String
  let color: Color

  var body: some View {
    Text(text)
      .font(solarText(11, weight: .medium))
      .foregroundStyle(color)
      .lineLimit(1)
  }
}

private struct SolarMetric: View {
  let value: Int?
  let label: String
  let palette: SolarPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(value.map(String.init) ?? "–")
        .font(solarText(13, weight: .semibold))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text(label)
        .font(solarText(11))
        .foregroundStyle(palette.muted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct SolarMetrics: View {
  let payload: SolarCompanionPayload
  let palette: SolarPalette

  var body: some View {
    HStack(spacing: 8) {
      SolarMetric(value: payload.wp, label: "WP", palette: palette)
      SolarMetric(value: payload.ap, label: "AP", palette: palette)
      SolarMetric(value: payload.sp, label: "SP", palette: palette)
    }
  }
}

private struct SolarEmptyWidget: View {
  let palette: SolarPalette

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      SolarLabel(text: "SolarScout", color: palette.muted)
      Spacer(minLength: 0)
      Text("Open the app to load your team.")
        .font(solarText(14, weight: .medium))
        .foregroundStyle(palette.ink)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

// MARK: - Next match widget

private struct SolarNextMatchWidgetView: View {
  let entry: SolarCompanionEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let palette = SolarPalette.of(scheme)
    if let payload = entry.payload {
      switch family {
      case .systemLarge:
        SolarEventDayView(payload: payload, palette: palette)
          .solarWidgetBackground(palette.bg)
      case .systemMedium:
        medium(payload, palette: palette)
          .solarWidgetBackground(palette.bg)
      default:
        small(payload, palette: palette)
      }
    } else {
      SolarEmptyWidget(palette: palette)
        .solarWidgetBackground(palette.bg)
    }
  }

  // Small: the whole widget takes the alliance's tint.
  @ViewBuilder
  private func small(_ payload: SolarCompanionPayload, palette: SolarPalette) -> some View {
    if let next = payload.upcoming {
      let side = allianceOf(team: payload.teamNumber, red: next.redAlliance, blue: next.blueAlliance)
      let ours = side == "blue" ? next.blueAlliance : next.redAlliance
      let chance = teamChance(redWinChance: payload.redWinChance, side: side)
      VStack(alignment: .leading, spacing: 0) {
        SolarLabel(text: "Next match", color: palette.sub)
        Text(shortMatchLabel(next.matchLabel ?? next.matchName))
          .font(solarText(40, weight: .medium))
          .foregroundStyle(palette.ink)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
        Text(matchTime(next.scheduledAt))
          .font(solarText(13, weight: .medium))
          .foregroundStyle(palette.ink)
        Spacer(minLength: 0)
        Text(teams(ours))
          .font(solarText(12, weight: .semibold))
          .foregroundStyle(palette.alliance(side ?? "red"))
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        Text(joined([fieldLabel(next.fieldName, prefixed: false), chance.map { "\($0)%" }]))
          .font(solarText(12))
          .foregroundStyle(palette.sub)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .solarWidgetBackground(palette.card(side))
    } else {
      noMatch(payload, palette: palette)
        .solarWidgetBackground(palette.bg)
    }
  }

  // Medium: tinted match card on the left, the standing on the right.
  @ViewBuilder
  private func medium(_ payload: SolarCompanionPayload, palette: SolarPalette) -> some View {
    HStack(spacing: 14) {
      if let next = payload.upcoming {
        let side = allianceOf(team: payload.teamNumber, red: next.redAlliance, blue: next.blueAlliance)
        VStack(alignment: .leading, spacing: 0) {
          SolarLabel(text: "Next · \(matchTime(next.scheduledAt))", color: palette.sub)
          Text(shortMatchLabel(next.matchLabel ?? next.matchName))
            .font(solarText(34, weight: .medium))
            .foregroundStyle(palette.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Spacer(minLength: 0)
          Text(teams(next.redAlliance))
            .font(solarText(12, weight: .medium))
            .foregroundStyle(palette.red)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Text(teams(next.blueAlliance))
            .font(solarText(12, weight: .medium))
            .foregroundStyle(palette.blue)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(
          RoundedRectangle(cornerRadius: 16, style: .continuous).fill(palette.card(side))
        )
      } else {
        noMatch(payload, palette: palette)
      }
      standing(payload, palette: palette)
    }
  }

  private func standing(_ payload: SolarCompanionPayload, palette: SolarPalette) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      SolarLabel(
        text: payload.upcoming?.eventName ?? payload.recentResults.first?.eventName ?? payload.teamNumber,
        color: palette.muted
      )
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text(payload.eventRank.map { "#\($0)" } ?? "–")
          .font(solarText(30, weight: .medium))
          .foregroundStyle(palette.ink)
        if let count = payload.eventTeamCount, payload.eventRank != nil {
          Text("of \(count)")
            .font(solarText(13))
            .foregroundStyle(palette.muted)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.6)
      Text(payload.eventRecord ?? payload.recordLabel ?? "")
        .font(solarText(13, weight: .semibold))
        .foregroundStyle(palette.ink)
      Spacer(minLength: 0)
      SolarMetrics(payload: payload, palette: palette)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .padding(.vertical, 2)
  }

  private func noMatch(_ payload: SolarCompanionPayload, palette: SolarPalette) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      SolarLabel(text: "Next match", color: palette.muted)
      Spacer(minLength: 0)
      Text("No match posted yet")
        .font(solarText(15, weight: .semibold))
        .foregroundStyle(palette.ink)
      Text(payload.teamNumber)
        .font(solarText(12))
        .foregroundStyle(palette.muted)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

// MARK: - Large: today at the event

private struct SolarEventDayView: View {
  let payload: SolarCompanionPayload
  let palette: SolarPalette

  private struct Row {
    let label: String
    let detail: String
    let trailing: String
    let strong: Bool
  }

  private var eventName: String {
    payload.upcoming?.eventName ?? payload.recentResults.first?.eventName ?? "Today"
  }

  private var rows: [Row] {
    var rows: [Row] = []
    let schedule = payload.schedule ?? payload.upcoming.map {
      [
        SolarScheduledMatchPayload(
          id: $0.id,
          matchLabel: $0.matchLabel ?? $0.matchName,
          fieldName: $0.fieldName,
          scheduledAt: $0.scheduledAt,
          allianceColor: allianceOf(team: payload.teamNumber, red: $0.redAlliance, blue: $0.blueAlliance),
          partners: nil
        )
      ]
    } ?? []
    for (index, match) in schedule.prefix(2).enumerated() {
      rows.append(
        Row(
          label: shortMatchLabel(match.matchLabel),
          detail: joined([
            matchTime(match.scheduledAt),
            fieldLabel(match.fieldName, prefixed: false),
            match.allianceColor,
          ]),
          trailing: index == 0 ? "Next" : "",
          strong: true
        )
      )
    }
    let results = payload.recentResults.filter { $0.eventName == eventName }
    for result in results.prefix(4 - rows.count) {
      let outcome = result.allianceScore == result.opponentScore
        ? "T" : result.allianceScore > result.opponentScore ? "W" : "L"
      rows.append(
        Row(
          label: shortMatchLabel(result.matchLabel ?? result.matchName),
          detail: "\(result.allianceScore) – \(result.opponentScore)",
          trailing: outcome,
          strong: outcome == "W"
        )
      )
    }
    return rows
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline) {
        Text(eventName)
          .font(solarText(15, weight: .semibold))
          .foregroundStyle(palette.ink)
          .lineLimit(1)
        Spacer(minLength: 8)
        Text(joined([rankLine(payload.eventRank, of: payload.eventTeamCount), payload.eventRecord]))
          .font(solarText(12))
          .foregroundStyle(palette.muted)
          .lineLimit(1)
      }
      .padding(.bottom, 6)
      ForEach(Array(rows.enumerated()), id: \.offset) { item in
        row(item.element)
      }
      if rows.isEmpty {
        Text("No matches yet today.")
          .font(solarText(13))
          .foregroundStyle(palette.muted)
          .padding(.top, 10)
      }
      Spacer(minLength: 0)
      SolarMetrics(payload: payload, palette: palette)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func row(_ row: Row) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 10) {
      Text(row.label)
        .font(solarText(20, weight: .medium))
        .foregroundStyle(palette.ink)
        .frame(width: 58, alignment: .leading)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      Text(row.detail)
        .font(solarText(12))
        .foregroundStyle(palette.muted)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 4)
      Text(row.trailing)
        .font(solarText(13, weight: row.strong ? .semibold : .medium))
        .foregroundStyle(row.strong ? palette.ink : palette.muted)
    }
    .padding(.vertical, 9)
    .overlay(alignment: .bottom) {
      Rectangle().fill(palette.line).frame(height: 1)
    }
  }
}

// MARK: - Latest result widget

private struct SolarLatestResultWidgetView: View {
  let entry: SolarCompanionEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let palette = SolarPalette.of(scheme)
    Group {
      if let payload = entry.payload, let latest = payload.recentResults.first {
        if family == .systemMedium {
          VStack(alignment: .leading, spacing: 0) {
            HStack {
              SolarLabel(text: latest.eventName, color: palette.muted)
              Spacer()
              SolarLabel(text: payload.eventRecord ?? payload.recordLabel ?? "", color: palette.muted)
            }
            ForEach(Array(payload.recentResults.prefix(3).enumerated()), id: \.offset) { item in
              resultRow(item.element, palette: palette)
            }
            Spacer(minLength: 0)
          }
        } else {
          VStack(alignment: .leading, spacing: 2) {
            SolarLabel(text: "\(shortMatchLabel(latest.matchLabel ?? latest.matchName)) · Final", color: palette.muted)
            Spacer(minLength: 0)
            scoreLine(latest, palette: palette)
              .font(solarText(30, weight: .medium))
              .lineLimit(1)
              .minimumScaleFactor(0.6)
            Text(outcome(latest))
              .font(solarText(14, weight: .semibold))
              .foregroundStyle(palette.ink)
            Text(joined([rankLine(payload.eventRank, of: payload.eventTeamCount), payload.eventRecord ?? payload.recordLabel]))
              .font(solarText(12))
              .foregroundStyle(palette.muted)
              .lineLimit(1)
              .minimumScaleFactor(0.8)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
      } else {
        SolarEmptyWidget(palette: palette)
      }
    }
    .solarWidgetBackground(palette.bg)
  }

  @ViewBuilder
  private func resultRow(_ result: SolarRecentResultPayload, palette: SolarPalette) -> some View {
    let won = result.allianceScore > result.opponentScore
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      Text(shortMatchLabel(result.matchLabel ?? result.matchName))
        .font(solarText(18, weight: .medium))
        .foregroundStyle(palette.ink)
        .frame(width: 54, alignment: .leading)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      Text("\(result.allianceScore) – \(result.opponentScore)")
        .font(solarText(12))
        .foregroundStyle(palette.muted)
      Spacer()
      Text(String(outcome(result).prefix(1)))
        .font(solarText(13, weight: won ? .semibold : .medium))
        .foregroundStyle(won ? palette.ink : palette.muted)
    }
    .padding(.vertical, 6)
    .overlay(alignment: .bottom) {
      Rectangle().fill(palette.line).frame(height: 1)
    }
  }

  /// Red's score in red, blue's in blue, as on the match page.
  private func scoreLine(_ result: SolarRecentResultPayload, palette: SolarPalette) -> Text {
    let red = result.allianceColor.lowercased().contains("red")
    let redScore = red ? result.allianceScore : result.opponentScore
    let blueScore = red ? result.opponentScore : result.allianceScore
    return Text("\(redScore)").foregroundColor(palette.red)
      + Text(" – ").foregroundColor(palette.muted)
      + Text("\(blueScore)").foregroundColor(palette.blue)
  }

  private func outcome(_ result: SolarRecentResultPayload) -> String {
    if result.allianceScore == result.opponentScore { return "Tied" }
    return result.allianceScore > result.opponentScore ? "Won" : "Lost"
  }
}

// MARK: - Widgets

struct SolarNextMatchWidget: Widget {
  let kind: String = "SolarNextMatchWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: SolarCompanionProvider()) { entry in
      SolarNextMatchWidgetView(entry: entry)
        .widgetURL(nextMatchDeepLinkURL)
    }
    .configurationDisplayName("Next match")
    .description("Your next match, your standing, and the day at the event.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}

struct SolarLatestResultWidget: Widget {
  let kind: String = "SolarLatestResultWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: SolarCompanionProvider()) { entry in
      SolarLatestResultWidgetView(entry: entry)
        .widgetURL(recentResultDeepLinkURL)
    }
    .configurationDisplayName("Results")
    .description("Your latest scores.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

// MARK: - Live Activity

private func activityText(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
  let name = switch weight {
  case .light: "Barlow-Light"
  case .semibold: "Barlow-SemiBold"
  case .medium: "Barlow-Medium"
  default: "Barlow-Regular"
  }
  return .custom(name, fixedSize: size)
}

private func activityClock(_ millis: Int64) -> Text {
  let label = matchTime(millis)
  let parts = label.split(whereSeparator: \.isWhitespace)
  if parts.count == 2, parts[1] == "AM" || parts[1] == "PM" {
    return Text(String(parts[0])).font(activityText(15, weight: .light))
      + Text("\u{202F}\(parts[1])").font(activityText(11, weight: .regular))
  }
  return Text(label).font(activityText(15, weight: .light))
}

@available(iOSApplicationExtension 16.1, *)
private func showsResult(_ context: ActivityViewContext<SolarMatchActivityAttributes>) -> Bool {
  let state = context.state
  guard state.mode == "recent" else { return false }
  guard date(state.nextScheduledAt) != nil, state.nextMatchLabel != nil,
        let until = date(state.resultDisplayUntil) else { return true }
  if #available(iOSApplicationExtension 16.2, *), context.isStale { return false }
  return Date() < until
}

private func previousScore(_ state: SolarMatchActivityAttributes.ContentState) -> String? {
  guard let label = state.recentMatchLabel else { return nil }
  return "Last \(shortMatchLabel(label)) · \(state.recentResultScore.replacingOccurrences(of: "-", with: "–"))"
}

/// The match an activity shows: its own match until that match's time, then
/// (when the app sent one) the following match, so the Lock Screen moves on
/// by itself after you play.
private struct ShownMatch {
  let label: String
  let event: String
  let at: Int64
  let field: String
  let red: String
  let blue: String
  let redWinChance: Int?
  let isFollowing: Bool
}

@available(iOSApplicationExtension 16.1, *)
private func shownMatch(_ context: ActivityViewContext<SolarMatchActivityAttributes>) -> ShownMatch {
  let s = context.state
  var stale = false
  if #available(iOSApplicationExtension 16.2, *) {
    stale = context.isStale
  }
  let passed = s.scheduledAt > 0 && (date(s.scheduledAt).map { $0 <= Date() } ?? false)
  let moveOn = s.mode == "recent" ? !showsResult(context) : stale || passed
  if moveOn, let next = s.nextMatchLabel,
     let at = s.nextScheduledAt, at > 0 {
    return ShownMatch(
      label: next, event: s.nextEventName ?? s.eventName, at: at, field: s.nextFieldName ?? "",
      red: s.nextRedAlliance ?? "", blue: s.nextBlueAlliance ?? "",
      redWinChance: nil, isFollowing: true
    )
  }
  return ShownMatch(
    label: s.matchLabel, event: s.eventName, at: s.scheduledAt, field: s.fieldName,
    red: s.redAlliance, blue: s.blueAlliance,
    redWinChance: s.redWinChance, isFollowing: false
  )
}

@available(iOSApplicationExtension 16.1, *)
private struct SolarActivityLockScreen: View {
  let context: ActivityViewContext<SolarMatchActivityAttributes>
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let palette = SolarPalette.of(scheme)
    Group {
      if showsResult(context) {
        after(palette: palette)
      } else {
        before(palette: palette)
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 16)
    .activityBackgroundTint(palette.bg)
    .activitySystemActionForegroundColor(palette.ink)
  }

  private func before(palette: SolarPalette) -> some View {
    let state = context.state
    let m = shownMatch(context)
    let side = allianceOf(team: context.attributes.teamNumber, red: m.red, blue: m.blue)
    let label = shortMatchLabel(m.label)
    let chance = teamChance(redWinChance: m.redWinChance, side: side)
    return VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Text(m.event)
          .lineLimit(1)
        Spacer(minLength: 8)
        Text(previousScore(state) ?? fieldLabel(m.field, prefixed: true))
          .lineLimit(1)
          .layoutPriority(1)
      }
      .font(activityText(13))
      .foregroundStyle(palette.muted)

      HStack(alignment: .lastTextBaseline) {
        Group {
          if let start = date(m.at), start > Date() {
            countdownTitle(label, to: start, size: 30)
          } else {
            Text("\(label) ").font(activityText(30, weight: .semibold))
              + Text("now").font(activityText(30, weight: .light))
          }
        }
        .font(activityText(30, weight: .medium))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        Spacer(minLength: 8)
        activityClock(m.at)
          .foregroundStyle(palette.ink)
      }

      VStack(spacing: 6) {
        HStack {
          Text(teams(m.red)).foregroundStyle(palette.red)
          Spacer(minLength: 8)
          Text(teams(m.blue)).foregroundStyle(palette.blue)
        }
        .font(activityText(15, weight: .semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        if m.redWinChance != nil {
          SolarChanceBar(red: m.redWinChance, palette: palette)
        } else {
          Rectangle().fill(palette.line).frame(height: 1)
        }
      }

      HStack {
        Text(
          chance.map { "\($0)% win chance" }
            ?? (m.isFollowing ? "Your next match" : m.event)
        )
        Spacer(minLength: 8)
        let field = fieldLabel(m.field, prefixed: true)
        if previousScore(state) != nil, !field.isEmpty {
          Text(field)
        } else if let side {
          Text("You're \(side)")
        }
      }
      .font(activityText(13))
      .foregroundStyle(palette.muted)
      .lineLimit(1)
    }
  }

  private func after(palette: SolarPalette) -> some View {
    let state = context.state
    let next = state.nextMatchLabel.map { label in
      "Next: \(shortMatchLabel(label))" + (date(state.nextScheduledAt).map { " at \($0.formatted(date: .omitted, time: .shortened))" } ?? "")
    }
    return VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text("\(shortMatchLabel(state.matchLabel)) · Final")
        Spacer(minLength: 8)
        if let next { Text(next) }
      }
      .font(activityText(13))
      .foregroundStyle(palette.muted)
      .lineLimit(1)

      HStack(alignment: .lastTextBaseline, spacing: 12) {
        Group {
          if let red = state.redScore, let blue = state.blueScore {
            Text("\(red)").foregroundColor(palette.red)
              + Text(" – ").foregroundColor(palette.muted)
              + Text("\(blue)").foregroundColor(palette.blue)
          } else {
            Text(state.recentResultScore).foregroundColor(palette.ink)
          }
        }
        .font(activityText(34, weight: .medium))
        .lineLimit(1)
        Text(resultWord(state.recentResultTitle))
          .font(activityText(17, weight: .semibold))
          .foregroundStyle(palette.ink)
      }

      Text(
        joined([
          rankLine(state.eventRank, of: state.eventTeamCount).map { "Now \($0)" },
          state.eventRecord,
          state.wp.map { "\($0) WP" },
        ])
      )
      .font(activityText(13))
      .foregroundStyle(palette.muted)
      .lineLimit(1)
    }
  }
}

/// Red's share of the win chance on the left, blue's on the right.
private struct SolarChanceBar: View {
  let red: Int?
  let palette: SolarPalette

  var body: some View {
    GeometryReader { proxy in
      let gap: CGFloat = 4
      let share = CGFloat(red ?? 50) / 100
      let width = max(proxy.size.width - gap, 0)
      HStack(spacing: gap) {
        Capsule().fill(palette.red).frame(width: width * share)
        Capsule().fill(palette.blue)
      }
    }
    .frame(height: 4)
  }
}

private func resultWord(_ title: String) -> String {
  switch shortResultLabel(title) {
  case "W": return "Won"
  case "L": return "Lost"
  case "T": return "Tied"
  default: return "Final"
  }
}

@available(iOSApplicationExtension 16.1, *)
struct SolarCompanionLiveActivity: Widget {
  private static let red = Color(red: 1.0, green: 0.584, blue: 0.635)
  private static let blue = Color(red: 0.639, green: 0.737, blue: 1.0)
  private static let dim = Color.white.opacity(0.6)

  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SolarMatchActivityAttributes.self) { context in
      SolarActivityLockScreen(context: context)
        .widgetURL(showsResult(context) ? recentResultDeepLinkURL : nextMatchDeepLinkURL)
    } dynamicIsland: { context in
      let state = context.state
      let recent = showsResult(context)
      let m = shownMatch(context)
      let label = shortMatchLabel(recent ? state.matchLabel : m.label)
      let red = recent ? state.redAlliance : m.red
      let blue = recent ? state.blueAlliance : m.blue
      let side = allianceOf(team: context.attributes.teamNumber, red: red, blue: blue)
      let accent = side == "blue" ? Self.blue : Self.red
      let start = recent ? nil : date(m.at).flatMap { $0 > Date() ? $0 : nil }
      let chance = teamChance(redWinChance: recent ? nil : m.redWinChance, side: side)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading, priority: 1) {
          Group {
            if recent, let red = state.redScore, let blue = state.blueScore {
              Text("\(red)").foregroundColor(Self.red)
                + Text(" – ").foregroundColor(Self.dim)
                + Text("\(blue)").foregroundColor(Self.blue)
                + Text("  \(resultWord(state.recentResultTitle))").foregroundColor(.white)
            } else if let start {
              countdownTitle(label, to: start, size: 24)
            } else {
              Text(label)
            }
          }
          .font(activityText(24, weight: .medium))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(recent ? "\(label) · Final" : previousScore(state) ?? fieldLabel(m.field, prefixed: false))
            .font(activityText(13))
            .foregroundStyle(Self.dim)
            .lineLimit(1)
            .padding(.trailing, 6)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 8) {
            HStack {
              Text(teams(red)).foregroundStyle(Self.red)
              Spacer(minLength: 8)
              Text(teams(blue)).foregroundStyle(Self.blue)
            }
            .font(activityText(14, weight: .semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            HStack {
              if recent {
                Text(state.nextMatchLabel.map { "Next: \(shortMatchLabel($0)) at \(matchTime(state.nextScheduledAt))" } ?? state.eventName)
              } else {
                Text(chance.map { "\($0)% win chance" } ?? m.event)
              }
              Spacer(minLength: 8)
              Text(
                joined([
                  state.eventRank.map { "#\($0)" },
                  state.wp.map { "\($0) WP" },
                  state.ap.map { "\($0) AP" },
                ])
              )
            }
            .font(activityText(12))
            .foregroundStyle(Self.dim)
            .lineLimit(1)
          }
          .padding(.horizontal, 6)
          .padding(.top, 2)
        }
      } compactLeading: {
        Text(label)
          .font(activityText(13, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.75)
          .padding(.leading, 4)
      } compactTrailing: {
        Group {
          if let start {
            Text(timerInterval: Date()...start, countsDown: true, showsHours: false)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 44)
          } else if recent, let red = state.redScore, let blue = state.blueScore {
            Text("\(red)–\(blue)")
          } else {
            Text(recent ? shortResultLabel(state.recentResultTitle) : "Now")
          }
        }
        .font(activityText(13, weight: .semibold))
        .foregroundStyle(accent)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      } minimal: {
        Group {
          if let start {
            Text(timerInterval: Date()...start, countsDown: true, showsHours: false)
              .multilineTextAlignment(.center)
          } else {
            Text(recent ? shortResultLabel(state.recentResultTitle) : label)
          }
        }
        .font(activityText(11, weight: .semibold))
        .foregroundStyle(accent)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      }
      .widgetURL(recent ? recentResultDeepLinkURL : nextMatchDeepLinkURL)
    }
  }
}

@main
struct SolarCompanionWidgetBundle: WidgetBundle {
  var body: some Widget {
    SolarNextMatchWidget()
    SolarLatestResultWidget()
    if #available(iOSApplicationExtension 16.1, *) {
      SolarCompanionLiveActivity()
    }
  }
}

// MARK: - Labels

private func shortMatchLabel(_ value: String) -> String {
  let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
  let uppercase = trimmed.uppercased()
  let digits = trimmed.filter { $0.isNumber }

  if uppercase.hasPrefix("QUALIFICATION") {
    return digits.isEmpty ? "Q" : "Q\(digits)"
  }
  if uppercase.hasPrefix("QUARTERFINAL") {
    return digits.isEmpty ? "QF" : "QF\(digits)"
  }
  if uppercase.hasPrefix("SEMIFINAL") {
    return digits.isEmpty ? "SF" : "SF\(digits)"
  }
  if uppercase.hasPrefix("FINAL") {
    return digits.isEmpty ? "F" : "F\(digits)"
  }

  let compact = trimmed.replacingOccurrences(of: " ", with: "")
  if compact.count <= 6 {
    return compact
  }
  return String(compact.prefix(6))
}

private func shortResultLabel(_ value: String) -> String {
  let lowered = value.lowercased()
  if lowered.contains("won") {
    return "W"
  }
  if lowered.contains("lost") {
    return "L"
  }
  if lowered.contains("tied") {
    return "T"
  }
  return "Final"
}

private func compactTimeLabel(for timestampMillis: Int64) -> String {
  guard timestampMillis > 0 else {
    return "Live"
  }

  let date = Date(timeIntervalSince1970: TimeInterval(timestampMillis) / 1000)
  return date.formatted(date: .omitted, time: .shortened)
}

private func countdownTargetDate(for timestampMillis: Int64) -> Date? {
  guard timestampMillis > 0 else {
    return nil
  }
  return Date(timeIntervalSince1970: TimeInterval(timestampMillis) / 1000)
}
