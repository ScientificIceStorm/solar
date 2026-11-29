import ActivityKit
import SwiftUI
import WidgetKit

private let appGroupIdentifier = "group.dev.minzhang.solarV6.shared"
private let payloadKey = "solar_companion_payload"
private let nextMatchDeepLinkURL = URL(string: "dev.minzhang.solarV6://companion/next-match")
private let recentResultDeepLinkURL = URL(string: "dev.minzhang.solarV6://companion/recent-result")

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

private struct SolarCompanionPayload: Codable {
  let teamNumber: String
  let teamName: String?
  let recordLabel: String?
  let worldRankLabel: String?
  let solarizeRankLabel: String?
  let rankingSummary: String?
  let predictedScoreLine: String?
  let upcoming: SolarUpcomingPayload?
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

private func matchTime(_ millis: Int64?) -> String {
  guard let millis, millis > 0 else { return "Time TBD" }
  return Date(timeIntervalSince1970: TimeInterval(millis) / 1000)
    .formatted(date: .omitted, time: .shortened)
}

private struct SolarLabel: View {
  let text: String
  let color: Color

  var body: some View {
    Text(text)
      .font(solarText(11, weight: .semibold))
      .foregroundStyle(color)
      .lineLimit(1)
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
    Group {
      if let payload = entry.payload, let next = payload.upcoming {
        let side = allianceOf(team: payload.teamNumber, red: next.redAlliance, blue: next.blueAlliance)
        if family == .systemMedium {
          HStack(spacing: 14) {
            matchCard(next, side: side, palette: palette)
            standing(payload, palette: palette)
          }
        } else {
          matchCard(next, side: side, palette: palette, small: true)
        }
      } else if let payload = entry.payload {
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
      } else {
        SolarEmptyWidget(palette: palette)
      }
    }
    .solarWidgetBackground(palette.bg)
  }

  @ViewBuilder
  private func matchCard(
    _ next: SolarUpcomingPayload,
    side: String?,
    palette: SolarPalette,
    small: Bool = false
  ) -> some View {
    let tint = side == "blue" ? palette.blueCard : side == "red" ? palette.redCard : palette.line
    VStack(alignment: .leading, spacing: 2) {
      SolarLabel(text: small ? "Next match" : "Next · \(matchTime(next.scheduledAt))", color: palette.sub)
      Text(shortMatchLabel(next.matchLabel ?? next.matchName))
        .font(solarText(small ? 40 : 34, weight: .medium))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      if small {
        Text(matchTime(next.scheduledAt))
          .font(solarText(13, weight: .semibold))
          .foregroundStyle(palette.ink)
      }
      Spacer(minLength: 0)
      Text(next.redAlliance)
        .font(solarText(12, weight: side == "red" ? .bold : .medium))
        .foregroundStyle(palette.red)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text(next.blueAlliance)
        .font(solarText(12, weight: side == "blue" ? .bold : .medium))
        .foregroundStyle(palette.blue)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
    .padding(small ? 0 : 12)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .fill(small ? Color.clear : tint)
    )
  }

  @ViewBuilder
  private func standing(_ payload: SolarCompanionPayload, palette: SolarPalette) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      SolarLabel(text: payload.upcoming?.eventName ?? payload.teamNumber, color: palette.muted)
      Text(payload.rankingSummary ?? payload.solarizeRankLabel ?? "–")
        .font(solarText(24, weight: .medium))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      Text(payload.recordLabel ?? "")
        .font(solarText(13, weight: .semibold))
        .foregroundStyle(palette.ink)
      Spacer(minLength: 0)
      HStack(spacing: 10) {
        metric("Solar", payload.solarizeRankLabel, palette: palette)
        metric("Skills", payload.worldRankLabel, palette: palette)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .padding(.vertical, 4)
  }

  @ViewBuilder
  private func metric(_ label: String, _ value: String?, palette: SolarPalette) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(value ?? "–")
        .font(solarText(13, weight: .semibold))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text(label)
        .font(solarText(11))
        .foregroundStyle(palette.muted)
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
              SolarLabel(text: payload.recordLabel ?? "", color: palette.muted)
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
            Text(scoreLine(latest))
              .font(solarText(30, weight: .medium))
              .foregroundStyle(palette.ink)
              .lineLimit(1)
              .minimumScaleFactor(0.6)
            Text(outcome(latest))
              .font(solarText(14, weight: .bold))
              .foregroundStyle(palette.ink)
            Text(payload.recordLabel ?? "")
              .font(solarText(12))
              .foregroundStyle(palette.muted)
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
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      Text(shortMatchLabel(result.matchLabel ?? result.matchName))
        .font(solarText(18, weight: .medium))
        .foregroundStyle(palette.ink)
        .frame(width: 54, alignment: .leading)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      Text(scoreLine(result))
        .font(solarText(13, weight: .semibold))
        .foregroundStyle(palette.sub)
      Spacer()
      Text(String(outcome(result).prefix(1)))
        .font(solarText(12, weight: result.allianceScore > result.opponentScore ? .bold : .medium))
        .foregroundStyle(result.allianceScore > result.opponentScore ? palette.ink : palette.muted)
    }
    .padding(.vertical, 6)
    .overlay(alignment: .bottom) {
      Rectangle().fill(palette.line).frame(height: 1)
    }
  }

  private func scoreLine(_ result: SolarRecentResultPayload) -> String {
    "\(result.allianceScore)–\(result.opponentScore)"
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
    .description("Your next match, its time and the teams on each side.")
    .supportedFamilies([.systemSmall, .systemMedium])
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

@available(iOSApplicationExtension 16.1, *)
private struct SolarActivityLockScreen: View {
  let context: ActivityViewContext<SolarMatchActivityAttributes>
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let palette = SolarPalette.of(scheme)
    let state = context.state
    let recent = state.mode == "recent"
    let side = allianceOf(team: context.attributes.teamNumber, red: state.redAlliance, blue: state.blueAlliance)
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        SolarLabel(text: state.eventName, color: palette.muted)
        Spacer()
        SolarLabel(
          text: state.fieldName.isEmpty ? state.divisionName : "Field \(state.fieldName)",
          color: palette.muted
        )
      }
      HStack(alignment: .firstTextBaseline) {
        Group {
          if recent {
            Text("\(shortMatchLabel(state.matchLabel))  \(state.recentResultScore)")
          } else if let start = countdownTargetDate(for: state.scheduledAt), start > Date() {
            Text("\(shortMatchLabel(state.matchLabel)) in ") + Text(start, style: .relative)
          } else {
            Text(shortMatchLabel(state.matchLabel))
          }
        }
        .font(solarText(26, weight: .medium))
        .foregroundStyle(palette.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        Spacer()
        Text(recent ? shortResultLabel(state.recentResultTitle) : compactTimeLabel(for: state.scheduledAt))
          .font(solarText(13, weight: .semibold))
          .foregroundStyle(palette.ink)
      }
      HStack {
        Text(state.redAlliance)
          .font(solarText(13, weight: side == "red" ? .bold : .semibold))
          .foregroundStyle(palette.red)
        Spacer()
        Text(state.blueAlliance)
          .font(solarText(13, weight: side == "blue" ? .bold : .semibold))
          .foregroundStyle(palette.blue)
      }
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      HStack {
        Text(state.rankingSummary.isEmpty ? state.recordLabel : state.rankingSummary)
        Spacer()
        Text(side.map { "You're \($0)" } ?? state.predictedScoreLine)
      }
      .font(solarText(11))
      .foregroundStyle(palette.muted)
      .lineLimit(1)
    }
    .padding(16)
    .activityBackgroundTint(palette.bg)
    .activitySystemActionForegroundColor(palette.ink)
  }
}

@available(iOSApplicationExtension 16.1, *)
struct SolarCompanionLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SolarMatchActivityAttributes.self) { context in
      SolarActivityLockScreen(context: context)
        .widgetURL(context.state.mode == "recent" ? recentResultDeepLinkURL : nextMatchDeepLinkURL)
    } dynamicIsland: { context in
      let state = context.state
      let recent = state.mode == "recent"
      let side = allianceOf(team: context.attributes.teamNumber, red: state.redAlliance, blue: state.blueAlliance)
      let accent = side == "blue"
        ? Color(red: 0.639, green: 0.737, blue: 1.0)
        : Color(red: 1.0, green: 0.584, blue: 0.635)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Text(shortMatchLabel(state.matchLabel))
            .font(solarText(22, weight: .medium))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(recent ? state.recentResultScore : compactTimeLabel(for: state.scheduledAt))
            .font(solarText(14, weight: .semibold))
            .foregroundStyle(accent)
            .monospacedDigit()
            .lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            HStack {
              Text(state.redAlliance)
                .foregroundStyle(Color(red: 1.0, green: 0.584, blue: 0.635))
              Spacer()
              Text(state.blueAlliance)
                .foregroundStyle(Color(red: 0.639, green: 0.737, blue: 1.0))
            }
            .font(solarText(13, weight: .semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            HStack {
              Text(state.fieldName.isEmpty ? state.eventName : "Field \(state.fieldName)")
              Spacer()
              Text(state.rankingSummary)
            }
            .font(solarText(11))
            .foregroundStyle(.white.opacity(0.6))
            .lineLimit(1)
          }
          .padding(.top, 4)
        }
      } compactLeading: {
        Text(recent ? shortResultLabel(state.recentResultTitle) : shortMatchLabel(state.matchLabel))
          .font(solarText(13, weight: .bold))
          .lineLimit(1)
          .minimumScaleFactor(0.75)
      } compactTrailing: {
        Group {
          if !recent, let start = countdownTargetDate(for: state.scheduledAt), start > Date() {
            Text(start, style: .timer)
              .frame(maxWidth: 44)
          } else {
            Text(recent ? state.recentResultScore : compactTimeLabel(for: state.scheduledAt))
          }
        }
        .font(solarText(12, weight: .semibold))
        .foregroundStyle(accent)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      } minimal: {
        Text(recent ? shortResultLabel(state.recentResultTitle) : shortMatchLabel(state.matchLabel))
          .font(solarText(11, weight: .bold))
          .foregroundStyle(accent)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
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
