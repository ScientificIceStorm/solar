// The official final score of a match, as RobotEvents posts it.
const numbers = teams => teams.map(entry => String(entry.team ?? entry.number).toUpperCase()).sort().join();

/** [red, blue] once the match is finished and its teams are the ones asked about, otherwise null. */
export function officialScore(event, matchId, teams) {
  const row = (event?.matches || []).find(match => match.id === matchId);
  if (!row?.completed) return null;
  const sides = ["red", "blue"].map(color => row.alliances?.find(side => side.color?.toLowerCase() === color));
  if (!sides.every((side, i) => Number.isInteger(side?.score) &&
      numbers(side.teams || []) === numbers(teams.filter(entry => entry.alliance === (i ? "blue" : "red"))))) return null;
  return sides.map(side => side.score);
}

/** match: {sku, division, matchId}. Null when it is not posted, or Solar does not answer. */
export async function findOfficial(match, teams) {
  if (!match?.sku || !Number.isInteger(match.matchId)) return null;
  try {
    const query = new URLSearchParams({sku:match.sku, division:String(match.division || 1)});
    const response = await fetch("/api/event?" + query, {signal:AbortSignal.timeout(8000)});
    return response.ok ? officialScore(await response.json(), match.matchId, teams) : null;
  } catch { return null; }
}
