// QR codes, so that a phone's camera can take over a pick list, scouting notes or a page without Wi-Fi or an
// app. Byte mode at the lowest error correction, which keeps the squares large (ISO/IEC 18004).
globalThis.solarCode = (() => {
const EACH = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
const raw = (version) => { const n = Math.floor(version / 7) + 2; return (16 * version + 128) * version + 64 - (version > 1 ? (25 * n - 10) * n - 55 : 0) - (version > 6 ? 36 : 0); };
const room = (version) => Math.floor(raw(version) / 8) - EACH[version - 1] * BLOCKS[version - 1];
const times = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = z << 1 ^ (z >>> 7) * 0x11D; z ^= (y >>> i & 1) * x; } return z; };
function divisor(degree) {
  const result = Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) { for (let j = 0; j < degree; j++) { result[j] = times(result[j], root); if (j + 1 < degree) result[j] ^= result[j + 1]; } root = times(root, 2); }
  return result;
}
function rest(data, by) {
  const result = by.map(() => 0);
  for (const byte of data) { const factor = byte ^ result.shift(); result.push(0); by.forEach((value, at) => { result[at] ^= times(value, factor); }); }
  return result;
}
// The bytes of [text] with their length in front, filled up, split in blocks and woven together.
function words(bytes, version) {
  const bits = [], put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push(value >>> i & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  const most = 8 * room(version);
  put(0, Math.min(4, most - bits.length)); put(0, (8 - bits.length % 8) % 8);
  for (let fill = 0xEC; bits.length < most; fill ^= 0xEC ^ 0x11) put(fill, 8);
  const data = Array.from({length: bits.length / 8}, (_, at) => Number.parseInt(bits.slice(8 * at, 8 * at + 8).join(''), 2));
  const count = BLOCKS[version - 1], each = EACH[version - 1], total = Math.floor(raw(version) / 8), few = count - total % count, size = Math.floor(total / count), by = divisor(each), blocks = [];
  for (let at = 0, from = 0; at < count; at++) { const part = data.slice(from, from += size - each + (at < few ? 0 : 1)), check = rest(part, by); if (at < few) part.push(null); blocks.push([...part, ...check]); }
  return blocks[0].flatMap((_, at) => blocks.map((block) => block[at])).filter((byte) => byte !== null);
}
function spots(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2, step = version === 32 ? 26 : 2 * Math.ceil((4 * version + 4) / (2 * n - 2)), found = [6];
  for (let at = 4 * version + 10; found.length < n; at -= step) found.splice(1, 0, at);
  return found;
}
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
// How hard a pattern is to read: long runs, solid squares, shapes like the corners, and too much of one color.
function trouble(grid) {
  const size = grid.length;
  let sum = 0, dark = 0;
  for (const line of [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))]) {
    const text = line.map((on) => on ? 1 : 0).join('');
    for (const run of text.match(/0{5,}|1{5,}/g) || []) sum += run.length - 2;
    for (const shape of ['10111010000', '00001011101']) for (let at = text.indexOf(shape); at >= 0; at = text.indexOf(shape, at + 1)) sum += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (grid[y][x]) dark++; if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) sum += 3; }
  return sum + 10 * Math.floor(Math.abs(20 * dark - 10 * size * size) / (size * size));
}
// Rows of true (dark) and false, or null when the text is too long for [most].
function squares(text, most = 40) {
  const bytes = [...new TextEncoder().encode(text)];
  let version = 1;
  while (version <= most && bytes.length + (version < 10 ? 2 : 3) > room(version)) version++;
  if (version > most) return null;
  const size = 4 * version + 17, grid = Array.from({length: size}, () => Array(size).fill(false)), fixed = grid.map((row) => [...row]);
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < size && y < size) { grid[y][x] = Boolean(on); fixed[y][x] = true; } };
  for (let at = 0; at < size; at++) { set(6, at, at % 2 === 0); set(at, 6, at % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const far = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, far !== 2 && far !== 4); }
  const places = spots(version), last = places.length - 1;
  places.forEach((x, i) => places.forEach((y, j) => { if (i === 0 && (j === 0 || j === last) || i === last && j === 0) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => {
    const data = 8 | mask;
    let left = data;
    for (let i = 0; i < 10; i++) left = left << 1 ^ (left >>> 9) * 0x537;
    const bits = (data << 10 | left) ^ 0x5412, bit = (i) => bits >>> i & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version > 6) {
    let left = version;
    for (let i = 0; i < 12; i++) left = left << 1 ^ (left >>> 11) * 0x1F25;
    const bits = version << 12 | left;
    for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, bits >>> i & 1); set(b, a, bits >>> i & 1); }
  }
  const data = words(bytes, version);
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) for (let j = 0; j < 2; j++) { const x = right - j, y = (right + 1 & 2) === 0 ? size - 1 - step : step; if (!fixed[y][x] && at < 8 * data.length) { grid[y][x] = Boolean(data[at >>> 3] >>> 7 - (at & 7) & 1); at++; } }
  }
  const flip = (mask) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] = !grid[y][x]; };
  let best = 0, least = Infinity;
  for (let mask = 0; mask < 8; mask++) { flip(mask); format(mask); const sum = trouble(grid); if (sum < least) { least = sum; best = mask; } flip(mask); }
  flip(best); format(best);
  return grid;
}
// Always dark on white with a white edge, whatever the theme: cameras expect that.
function svg(text, most) {
  const grid = squares(text, most);
  if (!grid) return '';
  const wide = grid.length + 8;
  return '<svg class="qr" viewBox="0 0 ' + wide + ' ' + wide + '" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h' + wide + 'v' + wide + 'H0z"/><path fill="#000" d="' + grid.map((row, y) => row.map((on, x) => on && !row[x - 1] ? 'M' + (x + 4) + ' ' + (y + 4) + 'h' + ((end) => (end < 0 ? row.length : end) - x)(row.indexOf(false, x)) + 'v1H' + (x + 4) + 'z' : '').join('')).join('') + '"/></svg>';
}
// One code, or several to scan after each other, on a page of their own.
function show(links, title, note = '') {
  document.querySelector('.code-dialog')?.remove();
  const dialog = document.createElement('dialog'), codes = links.map((link) => svg(link, 30));
  let at = 0;
  dialog.className = 'code-dialog';
  dialog.setAttribute('aria-label', title);
  const draw = () => {
    dialog.innerHTML = '<header><h2>' + escape(title) + '</h2><button type="button" class="round-button" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></header>' + (codes.every(Boolean) ? codes[at] : '<p class="status">Too long for a code. Share the link instead.</p>') +
      (codes.length > 1 ? '<div class="code-steps"><button type="button" class="quiet-button" data-step="-1"' + (at ? '' : ' disabled') + '>Previous</button><span>' + (at + 1) + ' of ' + codes.length + '</span><button type="button" class="quiet-button" data-step="1"' + (at < codes.length - 1 ? '' : ' disabled') + '>Next</button></div>' : '') + '<p>' + escape(note || 'Scan it with a phone’s camera.') + '</p>';
  };
  draw();
  dialog.onclick = (event) => { const button = event.target.closest('button'); if (event.target === dialog || button?.matches('[data-close]')) dialog.close(); else if (button?.dataset.step) { at += Number(button.dataset.step); draw(); } };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
return {squares, svg, show};
})();
