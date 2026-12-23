import ActivityKit

struct SolarMatchActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    /// "upcoming" before a match, "recent" while showing the final score.
    var mode: String
    var eventName: String
    var matchName: String
    var matchLabel: String
    var divisionName: String
    var fieldName: String
    var scheduledAt: Int64
    var redAlliance: String
    var blueAlliance: String
    var recentResultTitle: String
    var recentResultScore: String
    var predictedScoreLine: String
    var worldRankLabel: String
    var solarizeRankLabel: String
    var rankingSummary: String
    var recordLabel: String
    // Added with the minimal design. Optional so older states still decode.
    var redWinChance: Int?
    var eventRank: Int?
    var eventTeamCount: Int?
    var eventRecord: String?
    var wp: Int?
    var ap: Int?
    var redScore: Int?
    var blueScore: Int?
    var nextMatchLabel: String?
    var nextScheduledAt: Int64?
    // The match after this one, shown once this one's time has passed so the
    // activity moves on even when the app isn't open.
    var nextFieldName: String?
    var nextRedAlliance: String?
    var nextBlueAlliance: String?
    var recentMatchLabel: String?
    var resultDisplayUntil: Int64?
    var nextEventName: String?
  }

  var teamNumber: String
}
