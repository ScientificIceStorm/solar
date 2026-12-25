// Who won the autonomous bonus, as the standard VEX scoreboard in the corner of a broadcast says:
// after autonomous a panel opens under each alliance, and the winner's holds the word BONUS.
// Working it out from the pins alone is often wrong, because a rule broken in autonomous gives the
// bonus to the other side.

const LEFT = 1108, WIDTH = 154, HEIGHT = 60, RED = 343, BLUE = 550, SLIDE = 20;

/** Reads the panels in a 1280x720 RGBA picture: "red", "blue", "tie", or null when they are not there. */
export function bonusLabel(pixels, wide = 1280) {
  const panel = (red, top) => {
    let coloured = 0, inside = 0, middle = 0, outside = 0;
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
      const at = 4 * ((top + y) * wide + LEFT + x), r = pixels[at], g = pixels[at + 1], b = pixels[at + 2];
      if (red ? r > g + 60 && r > b + 40 : b > r + 60 && b > g + 20) coloured++;
      const white = Math.min(r, g, b) > 150, centre = y >= 14 && y < 50 && x >= 40 && x < 122;
      if (centre) { middle++; if (white) inside++; } else if (white) outside++;
    }
    const all = WIDTH * HEIGHT;
    return {word:inside / middle, clear:coloured / all + .32 * inside / middle >= .86 && outside / (all - middle) <= .03};
  };
  let best = null;
  for (let slide = -SLIDE; slide <= SLIDE; slide += 4) {
    const red = panel(true, RED + slide), blue = panel(false, BLUE + slide), word = Math.max(red.word, blue.word);
    if (!red.clear || !blue.clear || word <= .08 || word <= (best?.word ?? 0)) continue;
    best = {word, says:red.word > .08 ? blue.word > .08 ? "tie" : "red" : "blue"};
  }
  return best?.says ?? null;
}

/** The bonus points when the labels seen agree, else null. */
export function agreedBonus(labels, least = 3) {
  const seen = labels.filter(Boolean), count = {};
  for (const label of seen) count[label] = (count[label] || 0) + 1;
  const [says, times] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || [];
  return times >= least && times >= .8 * seen.length ? {red:[12, 0], blue:[0, 12], tie:[6, 6]}[says] : null;
}
