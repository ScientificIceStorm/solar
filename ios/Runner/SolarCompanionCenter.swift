import ActivityKit
import Flutter
import UIKit
import UserNotifications
import WidgetKit

final class SolarCompanionCenter: NSObject {
  static let shared = SolarCompanionCenter()

  private var channel: FlutterMethodChannel?
  private let center = UNUserNotificationCenter.current()
  private let encoder = JSONEncoder()
  private let decoder = JSONDecoder()
  private var pendingCompanionRoute: String?
  private var liveActivityUpdateTask: Task<Void, Never>?

  func configure(with messenger: FlutterBinaryMessenger) {
    guard channel == nil else {
      return
    }

    let channel = FlutterMethodChannel(
      name: "solar/ios_companion",
      binaryMessenger: messenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      self?.handle(call: call, result: result)
    }
    self.channel = channel

    if let route = pendingCompanionRoute {
      pendingCompanionRoute = nil
      channel.invokeMethod("openCompanionRoute", arguments: ["route": route])
    }
  }

  private func handle(call: FlutterMethodCall, result: @escaping FlutterResult) {
    #if DEBUG
    // Keep the demo data on screen instead of the (signed-out) app's.
    if demoMode, call.method == "syncCompanion" || call.method == "clearCompanion" {
      result(nil)
      return
    }
    #endif
    switch call.method {
    case "syncCompanion":
      guard
        let arguments = call.arguments as? [String: Any],
        let payload = payload(from: arguments)
      else {
        result(
          FlutterError(
            code: "invalid_payload",
            message: "The companion payload was missing required fields.",
            details: nil
          )
        )
        return
      }

      persist(payload: payload)
      requestAuthorizationIfNeeded { [weak self] authorized in
        self?.scheduleNotifications(for: payload, authorized: authorized)
        self?.updateBadgeCount(for: payload)
        self?.reloadWidgets()
        self?.updateLiveActivity(for: payload)
        result(nil)
      }
    case "clearCompanion":
      clearAll()
      result(nil)
    case "keepAwake":
      UIApplication.shared.isIdleTimerDisabled = call.arguments as? Bool ?? false
      result(nil)
    case "consumePendingCompanionRoute":
      let route = pendingCompanionRoute
      pendingCompanionRoute = nil
      result(route)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  #if DEBUG
  private var demoMode = false

  /// See SolarCompanionDemo.
  func loadDemoIfRequested() {
    guard let mode = SolarCompanionDemo.requestedMode else { return }
    demoMode = true
    let payload = SolarCompanionDemo.payload(mode: mode)
    persist(payload: payload)
    reloadWidgets()
    // Live Activities can only start while the app is in the foreground.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
      self?.updateLiveActivity(for: payload)
    }
  }
  #endif

  func handleIncomingCompanionURL(_ url: URL) {
    guard let route = companionRoute(from: url) else {
      return
    }

    pendingCompanionRoute = route
    channel?.invokeMethod("openCompanionRoute", arguments: ["route": route])
  }

  private func payload(from arguments: [String: Any]) -> SolarCompanionPayload? {
    guard JSONSerialization.isValidJSONObject(arguments) else {
      return nil
    }

    do {
      let data = try JSONSerialization.data(withJSONObject: arguments, options: [])
      return try decoder.decode(SolarCompanionPayload.self, from: data)
    } catch {
      return nil
    }
  }

  private func persist(payload: SolarCompanionPayload) {
    let defaults = SolarCompanionStore.sharedDefaults()
    if let data = try? encoder.encode(payload) {
      defaults.set(data, forKey: SolarCompanionStore.payloadKey)
    }
  }

  private func requestAuthorizationIfNeeded(completion: @escaping (Bool) -> Void) {
    center.getNotificationSettings { [weak self] settings in
      let status = settings.authorizationStatus
      if status == .authorized || status == .provisional {
        completion(true)
      } else if #available(iOS 14.0, *), status == .ephemeral {
        completion(true)
      } else if status == .notDetermined {
        self?.center.requestAuthorization(options: [.alert, .badge, .sound]) {
          granted,
          _
          in
          completion(granted)
        }
      } else {
        completion(false)
      }
    }
  }

  /// Hands over the alerts the app worked out (solar_match_alerts.dart).
  /// Reminders that are already waiting are only replaced or dropped, and a
  /// result is one notification that the next result takes the place of.
  private func scheduleNotifications(
    for payload: SolarCompanionPayload,
    authorized: Bool
  ) {
    guard authorized else {
      return
    }

    let reminders = payload.reminders ?? []
    let wanted = Set(reminders.map(\.id))
    center.getPendingNotificationRequests { [center] pending in
      let stale = pending.map(\.identifier).filter { !wanted.contains($0) }
      center.removePendingNotificationRequests(withIdentifiers: stale)

      for reminder in reminders {
        guard let at = reminder.at else { continue }
        let seconds = Date(timeIntervalSince1970: TimeInterval(at) / 1000).timeIntervalSinceNow
        guard seconds > 0 else { continue }
        center.add(
          UNNotificationRequest(
            identifier: reminder.id,
            content: Self.content(for: reminder),
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
          )
        )
      }

      if let result = payload.result {
        center.add(
          UNNotificationRequest(
            identifier: result.id,
            content: Self.content(for: result),
            trigger: nil
          )
        )
      }
    }

    // "Q12 in 5 minutes" is no use once Q12 has started.
    center.getDeliveredNotifications { [center] delivered in
      let old = delivered.filter {
        $0.request.identifier.hasPrefix("solar.upcoming.")
          && Date().timeIntervalSince($0.date) > 15 * 60
      }
      center.removeDeliveredNotifications(withIdentifiers: old.map(\.request.identifier))
    }
  }

  private static func content(for alert: SolarAlertPayload) -> UNNotificationContent {
    let content = UNMutableNotificationContent()
    content.title = alert.title
    content.body = alert.body
    content.sound = .default
    content.threadIdentifier = "solar.matches"
    return content
  }

  private func updateBadgeCount(for payload: SolarCompanionPayload) {
    let count = payload.unread ?? 0
    DispatchQueue.main.async {
      UIApplication.shared.applicationIconBadgeNumber = count
    }
  }

  private func reloadWidgets() {
    guard #available(iOS 14.0, *) else {
      return
    }
    WidgetCenter.shared.reloadAllTimelines()
  }

  private func updateLiveActivity(for payload: SolarCompanionPayload) {
    guard #available(iOS 16.1, *) else {
      return
    }

    liveActivityUpdateTask?.cancel()
    liveActivityUpdateTask = Task {
      let existingActivities = Activity<SolarMatchActivityAttributes>.activities
      let normalizedTeamNumber = payload.teamNumber
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .uppercased()

      let matchingActivities = existingActivities.filter { activity in
        activity.attributes.teamNumber
          .trimmingCharacters(in: .whitespacesAndNewlines)
          .uppercased() == normalizedTeamNumber
      }

      let nonMatchingActivities = existingActivities.filter { activity in
        activity.attributes.teamNumber
          .trimmingCharacters(in: .whitespacesAndNewlines)
          .uppercased() != normalizedTeamNumber
      }

      for activity in nonMatchingActivities {
        await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
      }

      let nowMillis = Int64(Date().timeIntervalSince1970 * 1000)
      let upcoming = payload.upcoming.flatMap { upcoming -> SolarUpcomingPayload? in
        guard let scheduledAt = upcoming.scheduledAt, scheduledAt > 0 else { return nil }
        // Drop a match whose slot is long gone.
        return scheduledAt < nowMillis - (3 * 60 * 60 * 1000) ? nil : upcoming
      }
      // Show a result for a little while after it is played, before
      // switching to the next match.
      let freshResult = payload.recentResults.first.flatMap { result -> SolarRecentResultPayload? in
        guard let completedAt = result.completedAt else { return nil }
        let age = nowMillis - completedAt
        return age >= 0 && age <= 20 * 60 * 1000 ? result : nil
      }

      guard let state = activityState(payload: payload, upcoming: upcoming, freshResult: freshResult)
      else {
        for activity in matchingActivities {
          await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
        }
        return
      }

      if let activity = matchingActivities.first {
        await activity.update(using: state)
        if matchingActivities.count > 1 {
          for duplicate in matchingActivities.dropFirst() {
            await duplicate.end(using: duplicate.contentState, dismissalPolicy: .immediate)
          }
        }
      } else {
        let attributes = SolarMatchActivityAttributes(teamNumber: payload.teamNumber)
        do {
          _ = try Activity<SolarMatchActivityAttributes>.request(
            attributes: attributes,
            contentState: state,
            pushType: nil
          )
        } catch {
          // Ignore ActivityKit start failures.
        }
      }
    }
  }

  func clearAll() {
    liveActivityUpdateTask?.cancel()
    liveActivityUpdateTask = nil
    center.removeAllPendingNotificationRequests()
    center.removeAllDeliveredNotifications()
    let defaults = SolarCompanionStore.sharedDefaults()
    defaults.removeObject(forKey: SolarCompanionStore.payloadKey)
    DispatchQueue.main.async {
      UIApplication.shared.applicationIconBadgeNumber = 0
    }
    reloadWidgets()

    guard #available(iOS 16.1, *) else {
      return
    }

    Task {
      for activity in Activity<SolarMatchActivityAttributes>.activities {
        await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
      }
    }
  }

  @available(iOS 16.1, *)
  private func activityState(
    payload: SolarCompanionPayload,
    upcoming: SolarUpcomingPayload?,
    freshResult: SolarRecentResultPayload?
  ) -> SolarMatchActivityAttributes.ContentState? {
    let latestResult = payload.recentResults.first
    if let result = freshResult {
      let teamIsRed = result.allianceColor.lowercased().contains("red")
      return SolarMatchActivityAttributes.ContentState(
        mode: "recent",
        eventName: result.eventName,
        matchName: result.matchName,
        matchLabel: result.matchLabel ?? result.matchName,
        divisionName: result.divisionName,
        fieldName: result.fieldName,
        scheduledAt: result.completedAt ?? 0,
        redAlliance: result.redAlliance,
        blueAlliance: result.blueAlliance,
        recentResultTitle: resultTitle(result),
        recentResultScore: resultScoreLine(result),
        predictedScoreLine: payload.predictedScoreLine ?? "--",
        worldRankLabel: payload.worldRankLabel ?? "--",
        solarizeRankLabel: payload.solarizeRankLabel ?? "--",
        rankingSummary: payload.rankingSummary ?? "--",
        recordLabel: payload.recordLabel ?? "--",
        redWinChance: nil,
        eventRank: payload.eventRank,
        eventTeamCount: payload.eventTeamCount,
        eventRecord: payload.eventRecord,
        wp: payload.wp,
        ap: payload.ap,
        redScore: teamIsRed ? result.allianceScore : result.opponentScore,
        blueScore: teamIsRed ? result.opponentScore : result.allianceScore,
        nextMatchLabel: upcoming.map { $0.matchLabel ?? $0.matchName },
        nextScheduledAt: upcoming?.scheduledAt
      )
    }

    guard let upcoming, let scheduledAt = upcoming.scheduledAt else {
      return nil
    }
    return SolarMatchActivityAttributes.ContentState(
      mode: "upcoming",
      eventName: upcoming.eventName,
      matchName: upcoming.matchName,
      matchLabel: upcoming.matchLabel ?? upcoming.matchName,
      divisionName: upcoming.divisionName,
      fieldName: upcoming.fieldName,
      scheduledAt: scheduledAt,
      redAlliance: upcoming.redAlliance,
      blueAlliance: upcoming.blueAlliance,
      recentResultTitle: latestResult.map(resultTitle) ?? "Awaiting result",
      recentResultScore: latestResult.map(resultScoreLine) ?? "No recent score",
      predictedScoreLine: payload.predictedScoreLine ?? "--",
      worldRankLabel: payload.worldRankLabel ?? "--",
      solarizeRankLabel: payload.solarizeRankLabel ?? "--",
      rankingSummary: payload.rankingSummary ?? "--",
      recordLabel: payload.recordLabel ?? "--",
      redWinChance: payload.redWinChance,
      eventRank: payload.eventRank,
      eventTeamCount: payload.eventTeamCount,
      eventRecord: payload.eventRecord,
      wp: payload.wp,
      ap: payload.ap,
      redScore: nil,
      blueScore: nil,
      nextMatchLabel: nil,
      nextScheduledAt: nil
    )
  }

  private func resultTitle(_ result: SolarRecentResultPayload) -> String {
    if result.allianceScore == result.opponentScore {
      return "\(result.matchLabel ?? result.matchName) tied"
    }
    if result.allianceScore > result.opponentScore {
      return "\(result.matchLabel ?? result.matchName) won"
    }
    return "\(result.matchLabel ?? result.matchName) lost"
  }

  private func resultScoreLine(_ result: SolarRecentResultPayload) -> String {
    return "\(result.allianceScore)-\(result.opponentScore)"
  }

  private func companionRoute(from url: URL) -> String? {
    guard
      let scheme = url.scheme?.lowercased(),
      scheme == "dev.minzhang.solarv6"
    else {
      return nil
    }

    let host = url.host?.lowercased() ?? ""
    let path = url.path.lowercased()
    if host == "companion" || path.contains("companion") {
      if path.contains("recent") {
        return "recent_result"
      }
      return "next_match"
    }

    if path.contains("recent") {
      return "recent_result"
    }
    if path.contains("next") || path.contains("match") {
      return "next_match"
    }
    return nil
  }
}
