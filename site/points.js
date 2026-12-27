// Tools: what everything is worth on one page, with the clock and the official manual.
// The numbers are the ones scoring.js counts with.
globalThis.solarPoints = (() => {
const G = globalThis.solarScoring;
const SHEETS = {
  vex: {
    points: [['pin_red', 'Red or blue half you can see', '', G.PIN], ['pin_yellow', 'Yellow half', 'For the color on that wall’s toggle. In the midfield, for whoever has more robots there', G.YELLOW], ['robot_blue', 'Robot in the midfield at the end', '', G.PARK], ['', 'Winning autonomous', 'Tied: ' + G.BONUS / 2 + ' each', G.BONUS]],
    ranking: [['Win', 2], ['Tie', 1], ['Autonomous win point', 1]],
    tasks: [['Autonomous win point', ['6 halves on your side', '2 goals with two or more', 'No robot touching the wall', 'No violation']], ['At signature events and region championships', ['7 halves on your side', '3 goals with two or more']]],
    links: [['Game manual', 'https://www.vexrobotics.com/override-manual'], ['Official Q&A', 'https://events.vex.com/V5RC/2026-2027/QA']],
  },
  recf: {
    points: [['stack_red', 'Cup on your own goal', 'Doubled from the third cup when the other color does not show', 3], ['stack_yellow', 'Cup on a neutral goal', 'For the color on top', 7], ['stack_blue', 'Cup on the center goal', 'For the color on top', 10], ['pin_red', 'Your color on top of your own goal', '', 4], ['', 'Cup in a stack on the floor', 'From two cups up', 1], ['toggle_far_red', 'Roller in your color', '', 6], ['robot_blue', 'Robot parked at its loader', '', 21]],
    ranking: [['Win', 2], ['Tie', 1], ['Autonomous point', 1], ['Endgame point', 1]],
    tasks: [['Autonomous point', ['3 cups on your own goals', '1 roller in your color']], ['Endgame point', ['5 cups in one stack', '1 roller in your color', '1 robot parked']]],
    links: [['Game manual', 'https://games.recf.org/achieve/4.0']],
  },
  ftc: {
    points: [['biobuzz/hive_red_near', 'Hive tip', 'In autonomous and after', 20], ['biobuzz/pollen', 'Ball left in the hive', '', 2], ['biobuzz/nectar_red', 'Every ball in a flower', 'For the color of the top nectar', 2], ['biobuzz/nectar_blue', 'Lowest nectar in a flower', '', 5], ['biobuzz/pollen', 'Ball in your garden', '', 1], ['robot_blue', 'Robot parked', 'In autonomous and at the end', 5], ['', 'Robot that left the wall', 'In autonomous', 3], ['', 'Minor foul by the other side', '', 5], ['', 'Major foul by the other side', '', 20]],
    ranking: [['Win', 3], ['Tie', 1], ['Swarm', 1], [G.TIPS[0] + ' hive tips', 1], [G.TIPS[1] + ' hive tips', 1]],
    tasks: [['Swarm', [G.SWARM + ' points from leaving the wall and parking']]],
    links: [['Game manual', 'https://ftc-resources.firstinspires.org/ftc/game/manual'], ['Official Q&A', 'https://ftc-qa.firstinspires.org/']],
  },
};
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
// The parts of a match with where each one begins, for the strip.
function strip(parts) {
  const all = parts.reduce((sum, [, seconds]) => sum + seconds, 0);
  return parts.map(([name, seconds]) => ({name, seconds, share: seconds / all}));
}
function open(body, league) {
  const sheet = SHEETS[league], match = globalThis.solarToolbox.PERIODS[league].find(([key]) => key === 'match')[2], parts = strip(match), last = match.at(-1);
  body.innerHTML = '<div class="points-sheet"><section class="points-clock" aria-label="Match times">' + parts.map((part, at) => '<div style="--share:' + part.share.toFixed(4) + '"><i' + (at === parts.length - 1 && last[2]?.length ? ' style="--end:' + (last[2].at(-1) / last[1]).toFixed(4) + '"' : '') + '></i><b>' + clock(part.seconds) + '</b><span>' + part.name + '</span></div>').join('') + '</section>' +
    (last[2]?.length ? '<p class="tool-note">Yellow: the last ' + last[2].at(-1) + ' seconds</p>' : '') + '<div class="points-columns"><section><h2>Points</h2><ul class="points-list">' + sheet.points.map(([picture, name, note, worth]) => '<li><span class="points-art">' + (picture ? '<img src="/field/' + picture + '.webp" alt="" loading="lazy">' : '') + '</span><span>' + name + (note ? '<small>' + note + '</small>' : '') + '</span><b>' + worth + '</b></li>').join('') + '</ul></section>' +
    '<section><h2>Ranking points</h2><ul class="points-list plain">' + sheet.ranking.map(([name, worth]) => '<li><span>' + name + '</span><b>' + worth + '</b></li>').join('') + '</ul>' + sheet.tasks.map(([name, needs]) => '<h3>' + name + '</h3><ul class="points-needs">' + needs.map((need) => '<li>' + need + '</li>').join('') + '</ul>').join('') +
    '<p class="points-links">' + sheet.links.map(([name, url]) => '<a class="text-link" target="_blank" rel="noopener" href="' + url + '">' + name + ' ↗</a>').join('') + '</p></section></div></div>';
}
return {open, strip, SHEETS};
})();
