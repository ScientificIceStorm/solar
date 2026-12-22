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
  private var liveResultRolloverTask: Task<Void, Never>?

  private struct ResultPresentation: Codable {
    let team: String
    let matchId: Int
    let until: Int64
  }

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
    case "companionStatus":
      companionStatus(result: result)
    case "openSettings":
      DispatchQueue.main.async {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
      result(nil)
    case "previewLiveActivity":
      previewLiveActivity(result: result)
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
    requestAuthorizationIfNeeded { [weak self] authorized in
      self?.scheduleNotifications(for: payload, authorized: authorized)
      self?.center.getPendingNotificationRequests { requests in
        let titles = requests.map { $0.content.title + " | " + $0.content.body }.sorted()
        NSLog("SolarCompanionDemo pending alerts: %d %@", requests.count, titles.joined(separator: " ; "))
      }
    }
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

  private func scheduleNotifications(
    for payload: SolarCompanionPayload,
    authorized: Bool
  ) {
    guard authorized else {
      return
    }

    center.removeAllPendingNotificationRequests()

    scheduleMatchAlerts(for: payload)

    scheduleResultNotifications(for: payload.recentResults)
  }

  /// "Q50 in 10 min" and "Q50 in 5 min" for every match the team has left at
  /// the event, so the alerts come even if the app isn't opened in between.
  /// iOS keeps at most 64 pending requests; results use a few, so matches are
  /// capped at 28 (56 alerts).
  /// "Q50 is 2 matches away": when the match two before yours starts, so
  /// there's time to get the robot to the field. Skipped when it would land
  /// right on top of the 10-minute alert.
  private func scheduleNudge(
    for match: SolarScheduledMatchPayload,
    start: Date,
    at fireAt: Date,
    now: Date
  ) {
    guard fireAt > now, fireAt < start.addingTimeInterval(-11 * 60) else { return }
    let content = UNMutableNotificationContent()
    content.title = "\(match.matchLabel) is 2 matches away"
    var details: [String] = []
    let field = match.fieldName.trimmingCharacters(in: .whitespaces)
    if !field.isEmpty {
      details.append(field.lowercased().hasPrefix("field") ? "Head to \(field)" : "Head to Field \(field)")
    } else {
      details.append("Time to head to the field")
    }
    details.append(start.formatted(date: .omitted, time: .shortened))
    content.body = details.joined(separator: " · ")
    content.sound = .default
    content.threadIdentifier = "solar.matches"
    if #available(iOS 15.0, *) {
      content.interruptionLevel = .active
    }
    let components = Calendar.current.dateComponents(
      [.year, .month, .day, .hour, .minute, .second],
      from: fireAt
    )
    center.add(
      UNNotificationRequest(
        identifier: "solar.upcoming.\(match.id).nudge",
        content: content,
        trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
      )
    )
  }

  private func scheduleMatchAlerts(for payload: SolarCompanionPayload) {
    var matches: [SolarScheduledMatchPayload] = payload.schedule ?? []
    if matches.isEmpty, let upcoming = payload.upcoming {
      let team = payload.teamNumber.uppercased()
      let color = upcoming.redAlliance.uppercased().contains(team) ? "red"
        : upcoming.blueAlliance.uppercased().contains(team) ? "blue" : nil
      matches = [SolarScheduledMatchPayload(
        id: upcoming.id, matchLabel: upcoming.matchLabel ?? upcoming.matchName,
        fieldName: upcoming.fieldName, scheduledAt: upcoming.scheduledAt,
        allianceColor: color, partners: nil)]
    }
    let now = Date()
    // iOS keeps at most 64 pending; 24 matches x 2 alerts plus a few nudges.
    for (index, match) in matches.prefix(24).enumerated() {
      guard let millis = match.scheduledAt, millis > 0 else { continue }
      let start = Date(timeIntervalSince1970: TimeInterval(millis) / 1000)
      if index < 8, let nudge = match.nudgeAt, nudge > 0 {
        scheduleNudge(for: match, start: start, at: Date(timeIntervalSince1970: TimeInterval(nudge) / 1000), now: now)
      }
      for minutes in [10, 5] {
        let fireAt = start.addingTimeInterval(TimeInterval(-minutes * 60))
        guard fireAt > now else { continue }

        let content = UNMutableNotificationContent()
        content.title = "\(match.matchLabel) in \(minutes) min"
        var details: [String] = []
        let field = match.fieldName.trimmingCharacters(in: .whitespaces)
        if !field.isEmpty {
          details.append(field.lowercased().hasPrefix("field") ? field : "Field \(field)")
        }
        details.append(start.formatted(date: .omitted, time: .shortened))
        if let color = match.allianceColor {
          let partners = match.partners?.trimmingCharacters(in: .whitespaces) ?? ""
          details.append(partners.isEmpty ? "You're \(color)" : "You're \(color) with \(partners)")
        }
        content.body = details.joined(separator: " · ")
        content.sound = .default
        content.threadIdentifier = "solar.matches"
        if #available(iOS 15.0, *) {
          content.interruptionLevel = .active
        }

        let components = Calendar.current.dateComponents(
          [.year, .month, .day, .hour, .minute, .second],
          from: fireAt
        )
        let request = UNNotificationRequest(
          identifier: "solar.upcoming.\(match.id).\(minutes)",
          content: content,
          trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
        )
        center.add(request)
      }
    }
  }

  private func scheduleResultNotifications(for results: [SolarRecentResultPayload]) {
    let defaults = SolarCompanionStore.sharedDefaults()
    let announced = Set(defaults.stringArray(forKey: SolarCompanionStore.announcedResultsKey) ?? [])
    var updatedAnnounced = announced
    let now = Date()

    for result in results {
      let identifier = "solar.result.\(result.id)"
      guard !updatedAnnounced.contains(identifier) else {
        continue
      }

      if let completedAt = result.completedAt {
        let completedDate = Date(timeIntervalSince1970: TimeInterval(completedAt) / 1000)
        guard now.timeIntervalSince(completedDate) <= 60 * 60 * 12 else {
          continue
        }
      }

      let content = UNMutableNotificationContent()
      let didWin = result.allianceScore > result.opponentScore
      let didTie = result.allianceScore == result.opponentScore
      content.title = didTie
        ? "\(result.matchLabel ?? result.matchName) ended in a tie"
        : didWin
        ? "You won \(result.matchLabel ?? result.matchName)"
        : "You lost \(result.matchLabel ?? result.matchName)"
      content.body =
        "\(result.eventName) · \(result.allianceScore)–\(result.opponentScore)"
      content.sound = .default

      let request = UNNotificationRequest(
        identifier: identifier,
        content: content,
        trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
      )
      center.add(request)
      updatedAnnounced.insert(identifier)
    }

    defaults.set(Array(updatedAnnounced), forKey: SolarCompanionStore.announcedResultsKey)
  }

  /// The icon badge isn't a count of anything worth keeping: alerts and
  /// results show as notifications. Opening the app clears it.
  private func updateBadgeCount(for payload: SolarCompanionPayload) {
    clearBadge()
  }

  func clearBadge() {
    DispatchQueue.main.async {
      if #available(iOS 16.0, *) {
        UNUserNotificationCenter.current().setBadgeCount(0)
      } else {
        UIApplication.shared.applicationIconBadgeNumber = 0
      }
    }
  }

  private func reloadWidgets() {
    guard #available(iOS 14.0, *) else {
      return
    }
    WidgetCenter.shared.reloadAllTimelines()
  }

  private func companionStatus(result: @escaping FlutterResult) {
    center.getNotificationSettings { settings in
      let notifications: String
      switch settings.authorizationStatus {
      case .authorized, .provisional, .ephemeral: notifications = "allowed"
      case .denied: notifications = "denied"
      case .notDetermined: notifications = "notDetermined"
      @unknown default: notifications = "unknown"
      }
      var status: [String: Any] = [
        "supported": false,
        "liveActivitiesAllowed": false,
        "liveActivityShowing": false,
        "notifications": notifications,
      ]
      if #available(iOS 16.1, *) {
        status["supported"] = true
        status["liveActivitiesAllowed"] = ActivityAuthorizationInfo().areActivitiesEnabled
        status["liveActivityShowing"] =
          !Activity<SolarMatchActivityAttributes>.activities.isEmpty
      }
      DispatchQueue.main.async { result(status) }
    }
  }

  /// A sample next match on the lock screen for a minute, so you can see
  /// what it looks like before an event. The next sync puts back the real one.
  private func previewLiveActivity(result: @escaping FlutterResult) {
    guard #available(iOS 16.2, *), ActivityAuthorizationInfo().areActivitiesEnabled else {
      result(false)
      return
    }
    let stored = SolarCompanionStore.sharedDefaults()
      .data(forKey: SolarCompanionStore.payloadKey)
      .flatMap { try? decoder.decode(SolarCompanionPayload.self, from: $0) }
    let team = stored?.teamNumber ?? "Your team"
    let now = Int64(Date().timeIntervalSince1970 * 1000)
    let state = SolarMatchActivityAttributes.ContentState(
      mode: "upcoming",
      eventName: "Preview event",
      matchName: "Qualifier 24",
      matchLabel: "Q24",
      divisionName: "Division 1",
      fieldName: "Field 2",
      scheduledAt: now + 12 * 60 * 1000,
      redAlliance: "\(team) · 1234A",
      blueAlliance: "5678B · 9012C",
      recentResultTitle: "Awaiting result",
      recentResultScore: "No recent score",
      predictedScoreLine: "--",
      worldRankLabel: stored?.worldRankLabel ?? "--",
      solarizeRankLabel: stored?.solarizeRankLabel ?? "--",
      rankingSummary: "--",
      recordLabel: stored?.recordLabel ?? "--",
      redWinChance: 58,
      eventRank: 4,
      eventTeamCount: 32,
      eventRecord: "5-1-0",
      wp: 10,
      ap: 4,
      redScore: nil,
      blueScore: nil,
      nextMatchLabel: "Q31",
      nextScheduledAt: now + 40 * 60 * 1000,
      nextFieldName: "Field 1",
      nextRedAlliance: "3456C · 7890D",
      nextBlueAlliance: "\(team) · 2468E"
    )
    liveActivityUpdateTask?.cancel()
    liveResultRolloverTask?.cancel()
    Task {
      for activity in Activity<SolarMatchActivityAttributes>.activities {
        await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
      }
      do {
        let activity = try Activity<SolarMatchActivityAttributes>.request(
          attributes: SolarMatchActivityAttributes(teamNumber: team),
          content: ActivityContent(state: state, staleDate: nil),
          pushType: nil
        )
        DispatchQueue.main.async { result(true) }
        try? await Task.sleep(nanoseconds: 60 * 1_000_000_000)
        await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
      } catch {
        DispatchQueue.main.async { result(false) }
      }
    }
  }

  private func updateLiveActivity(for payload: SolarCompanionPayload) {
    guard #available(iOS 16.1, *) else {
      return
    }

    liveActivityUpdateTask?.cancel()
    liveResultRolloverTask?.cancel()
    liveActivityUpdateTask = Task { @MainActor in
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
      guard !Task.isCancelled else { return }

      if payload.liveActivities == false {
        for activity in matchingActivities {
          await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
        }
        return
      }

      let nowMillis = Int64(Date().timeIntervalSince1970 * 1000)
      let upcoming = payload.upcoming.flatMap { upcoming -> SolarUpcomingPayload? in
        guard let scheduledAt = upcoming.scheduledAt, scheduledAt > 0 else { return nil }
        // Drop a match whose slot is long gone.
        return scheduledAt < nowMillis - (3 * 60 * 60 * 1000) ? nil : upcoming
      }
      let latestResult = payload.recentResults.first
      let resultUntil = latestResult.flatMap {
        resultDisplayUntil(for: $0, team: normalizedTeamNumber, now: nowMillis)
      }
      let freshResult = (resultUntil ?? 0) > nowMillis ? latestResult : nil

      guard let state = activityState(
        payload: payload, upcoming: upcoming, freshResult: freshResult,
        resultUntil: resultUntil
      )
      else {
        for activity in matchingActivities {
          await activity.end(using: activity.contentState, dismissalPolicy: .immediate)
        }
        return
      }

      // The extension can show the next match at the stale date even if the
      // app's own rollover task has been suspended.
      let staleAt = state.mode == "recent" ? state.resultDisplayUntil : state.scheduledAt
      let staleDate = staleAt.flatMap {
        $0 > 0 ? Date(timeIntervalSince1970: TimeInterval($0) / 1000) : nil
      }
      if let activity = matchingActivities.first {
        if #available(iOS 16.2, *) {
          await activity.update(ActivityContent(state: state, staleDate: staleDate))
        } else {
          await activity.update(using: state)
        }
        if matchingActivities.count > 1 {
          for duplicate in matchingActivities.dropFirst() {
            await duplicate.end(using: duplicate.contentState, dismissalPolicy: .immediate)
          }
        }
      } else {
        let attributes = SolarMatchActivityAttributes(teamNumber: payload.teamNumber)
        do {
          if #available(iOS 16.2, *) {
            _ = try Activity<SolarMatchActivityAttributes>.request(
              attributes: attributes,
              content: ActivityContent(state: state, staleDate: staleDate),
              pushType: nil
            )
          } else {
            _ = try Activity<SolarMatchActivityAttributes>.request(
              attributes: attributes,
              contentState: state,
              pushType: nil
            )
          }
        } catch {
          // Ignore ActivityKit start failures.
        }
      }
      if !Task.isCancelled, state.mode == "recent", let resultUntil {
        scheduleResultRollover(payload: payload, until: resultUntil)
      }
    }
  }

  private func resultDisplayUntil(
    for result: SolarRecentResultPayload, team: String, now: Int64
  ) -> Int64? {
    let defaults = SolarCompanionStore.sharedDefaults()
    let key = SolarCompanionStore.resultPresentationKey
    if let data = defaults.data(forKey: key),
       let old = try? decoder.decode(ResultPresentation.self, from: data),
       old.team == team, old.matchId == result.id {
      return old.until
    }
    // The feed supplies match start time, not the time a final score appeared.
    // Give a newly received score a full minute, without replaying old scores.
    guard let matchAt = result.completedAt,
          (0...20 * 60 * 1000).contains(now - matchAt) else { return nil }
    let presentation = ResultPresentation(team: team, matchId: result.id, until: now + 60_000)
    if let data = try? encoder.encode(presentation) {
      defaults.set(data, forKey: key)
    }
    return presentation.until
  }

  @MainActor
  private func scheduleResultRollover(payload: SolarCompanionPayload, until: Int64) {
    let now = Int64(Date().timeIntervalSince1970 * 1000)
    let delay = UInt64(max(0, until - now)) * 1_000_000
    liveResultRolloverTask = Task { [weak self] in
      do {
        try await Task.sleep(nanoseconds: delay)
      } catch {
        return
      }
      guard let self, !Task.isCancelled else { return }
      self.liveResultRolloverTask = nil
      self.updateLiveActivity(for: payload)
    }
  }

  func clearAll() {
    liveActivityUpdateTask?.cancel()
    liveActivityUpdateTask = nil
    liveResultRolloverTask?.cancel()
    liveResultRolloverTask = nil
    center.removeAllPendingNotificationRequests()
    center.removeAllDeliveredNotifications()
    let defaults = SolarCompanionStore.sharedDefaults()
    defaults.removeObject(forKey: SolarCompanionStore.payloadKey)
    defaults.removeObject(forKey: SolarCompanionStore.announcedResultsKey)
    defaults.removeObject(forKey: SolarCompanionStore.resultPresentationKey)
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
    freshResult: SolarRecentResultPayload?,
    resultUntil: Int64?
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
        nextScheduledAt: upcoming?.scheduledAt,
        nextFieldName: upcoming?.fieldName,
        nextRedAlliance: upcoming?.redAlliance,
        nextBlueAlliance: upcoming?.blueAlliance,
        recentMatchLabel: result.matchLabel ?? result.matchName,
        resultDisplayUntil: resultUntil,
        nextEventName: upcoming?.eventName
      )
    }

    guard let upcoming, let upcomingAt = upcoming.scheduledAt else {
      return nil
    }
    // The match to show, and the one after it. If the next match's time is
    // well past (it's been played; the score just isn't posted yet), move on
    // to the following one.
    let schedule = (payload.schedule ?? []).filter { ($0.scheduledAt ?? 0) > 0 }
    let nowMillis = Int64(Date().timeIntervalSince1970 * 1000)
    var current = SolarScheduledMatchPayload(
      id: upcoming.id,
      matchLabel: upcoming.matchLabel ?? upcoming.matchName,
      fieldName: upcoming.fieldName,
      scheduledAt: upcomingAt,
      allianceColor: nil,
      partners: nil,
      redAlliance: upcoming.redAlliance,
      blueAlliance: upcoming.blueAlliance
    )
    var later = schedule.filter { ($0.scheduledAt ?? 0) > upcomingAt }
    if upcomingAt < nowMillis - 10 * 60 * 1000, let skip = later.first,
       skip.redAlliance != nil {
      current = skip
      later.removeFirst()
    }
    let following = later.first
    let scheduledAt = current.scheduledAt ?? upcomingAt
    let isOriginal = current.id == upcoming.id
    return SolarMatchActivityAttributes.ContentState(
      mode: "upcoming",
      eventName: upcoming.eventName,
      matchName: isOriginal ? upcoming.matchName : current.matchLabel,
      matchLabel: current.matchLabel,
      divisionName: upcoming.divisionName,
      fieldName: current.fieldName,
      scheduledAt: scheduledAt,
      redAlliance: current.redAlliance ?? upcoming.redAlliance,
      blueAlliance: current.blueAlliance ?? upcoming.blueAlliance,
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
      nextMatchLabel: following?.matchLabel,
      nextScheduledAt: following?.scheduledAt,
      nextFieldName: following?.fieldName,
      nextRedAlliance: following?.redAlliance,
      nextBlueAlliance: following?.blueAlliance,
      recentMatchLabel: latestResult.map { $0.matchLabel ?? $0.matchName }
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
