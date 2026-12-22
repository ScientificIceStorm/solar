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
  /// When the match is two matches away (the start of the match two before
  /// it in the division), for a "head to the field" nudge.
  var nudgeAt: Int64? = nil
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
}

enum SolarCompanionStore {
  static let appGroupIdentifier = "group.dev.minzhang.solarV6.shared"
  static let payloadKey = "solar_companion_payload"
  static let announcedResultsKey = "solar_companion_announced_result_ids"
  static let resultPresentationKey = "solar_companion_result_presentation"

  static func sharedDefaults() -> UserDefaults {
    UserDefaults(suiteName: appGroupIdentifier) ?? .standard
  }
}
