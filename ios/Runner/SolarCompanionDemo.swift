#if DEBUG
import Foundation

/// Debug builds only: launch with `-SolarCompanionDemo upcoming` (or
/// `recent`, or `passed`: the next match's time has just gone by) to fill the widgets and Live Activity with the sample data from
/// design/screens/03-widgets-and-live-activities, without signing in.
enum SolarCompanionDemo {
  static var requestedMode: String? {
    UserDefaults.standard.string(forKey: "SolarCompanionDemo")
  }

  static func payload(mode: String) -> SolarCompanionPayload {
    let now = Int64(Date().timeIntervalSince1970 * 1000)
    let minute: Int64 = 60 * 1000
    let recent = mode == "recent"
    // "passed": Q50's time has just gone by, so the activity should show Q61.
    let passed = mode == "passed"

    let q50 = SolarUpcomingPayload(
      id: 50, eventName: "Beach Brawl", divisionName: "Division 1",
      matchName: "Qualifier #50", matchLabel: "Q50", fieldName: "Demogorgan",
      scheduledAt: passed ? now - 3 * minute : now + 8 * minute,
      redAlliance: "98601B · 8737H", blueAlliance: "90262A · 3588T")
    let q61 = SolarUpcomingPayload(
      id: 61, eventName: "Beach Brawl", divisionName: "Division 1",
      matchName: "Qualifier #61", matchLabel: "Q61", fieldName: "Vecna",
      scheduledAt: now + 76 * minute,
      redAlliance: "1727A · 5225B", blueAlliance: "98601B · 2011C")

    func result(
      _ id: Int, _ label: String, ago: Int64, color: String, us: Int, them: Int
    ) -> SolarRecentResultPayload {
      SolarRecentResultPayload(
        id: id, eventName: "Beach Brawl", divisionName: "Division 1",
        matchName: "Qualifier #\(id)", matchLabel: label, fieldName: "Demogorgan",
        completedAt: now - ago * minute, allianceColor: color,
        allianceScore: us, opponentScore: them,
        redAlliance: "98601B · 8737H", blueAlliance: "90262A · 3588T")
    }

    var results = [
      result(38, "Q38", ago: 70, color: "red", us: 172, them: 96),
      result(27, "Q27", ago: 140, color: "red", us: 98, them: 110),
    ]
    if recent {
      results.insert(result(50, "Q50", ago: 3, color: "red", us: 86, them: 85), at: 0)
    }
    let next = recent ? q61 : q50

    return SolarCompanionPayload(
      teamNumber: "98601B",
      teamName: "Demo",
      recordLabel: recent ? "5-1-0" : "4-1-0",
      worldRankLabel: "#212",
      solarizeRankLabel: "#48",
      rankingSummary: recent ? "#7 | WP 10 | AP 34 | SP 498" : "#9 | WP 8 | AP 34 | SP 412",
      predictedScoreLine: nil,
      redWinChance: recent ? 44 : 61,
      eventRank: recent ? 7 : 9,
      eventTeamCount: 36,
      eventRecord: recent ? "5-1-0" : "4-1-0",
      wp: recent ? 10 : 8,
      ap: 34,
      sp: recent ? 498 : 412,
      upcoming: next,
      schedule: (recent ? [q61] : [q50, q61]).map {
        SolarScheduledMatchPayload(
          id: $0.id, matchLabel: $0.matchLabel ?? $0.matchName, fieldName: $0.fieldName,
          scheduledAt: $0.scheduledAt,
          allianceColor: $0.redAlliance.contains("98601B") ? "red" : "blue",
          partners: $0.redAlliance.contains("98601B") ? "8737H" : "2011C",
          redAlliance: $0.redAlliance,
          blueAlliance: $0.blueAlliance)
      },
      recentResults: results,
      updatedAt: now
    )
  }
}
#endif
