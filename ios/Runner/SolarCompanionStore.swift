import Foundation

struct SolarUpcomingPayload: Codable {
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

struct SolarRecentResultPayload: Codable {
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

struct SolarScheduledMatchPayload: Codable {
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

struct SolarCompanionPayload: Codable {
  let teamNumber: String
  let teamName: String?
  let recordLabel: String?
  let worldRankLabel: String?
  let solarizeRankLabel: String?
  let rankingSummary: String?
  let predictedScoreLine: String?
  /// Red's chance to win the next match, 0-100 (skyloft.tech).
  let redWinChance: Int?
  let eventRank: Int?
  let eventTeamCount: Int?
  let eventRecord: String?
  let wp: Int?
  let ap: Int?
  let sp: Int?
  let upcoming: SolarUpcomingPayload?
  /// The next few matches at the event, soonest first.
  let schedule: [SolarScheduledMatchPayload]?
  let recentResults: [SolarRecentResultPayload]
  let updatedAt: Int64?
  /// False when the user turned Live Activities off in the app.
  var liveActivities: Bool? = nil
  /// Reminders for the matches to come, and the result to announce now.
  var reminders: [SolarAlertPayload]? = nil
  var result: SolarAlertPayload? = nil
  var unread: Int? = nil
}

struct SolarAlertPayload: Codable {
  let id: String
  let title: String
  let body: String
  /// Milliseconds since 1970; nil means now.
  let at: Int64?
}

enum SolarCompanionStore {
  static let appGroupIdentifier = "group.dev.minzhang.solarV6.shared"
  static let payloadKey = "solar_companion_payload"
  static let resultPresentationKey = "solar_companion_result_presentation"

  static func sharedDefaults() -> UserDefaults {
    UserDefaults(suiteName: appGroupIdentifier) ?? .standard
  }
}
