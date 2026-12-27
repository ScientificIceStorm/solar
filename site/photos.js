// Pictures of robots, taken or chosen on the Scout tab and shown on the team's page. They are made smaller and
// kept in this browser; nothing is sent anywhere.
globalThis.solarPhotos = (() => {
const MOST = 6, WIDE = 1400;
let opening;
const database = () => opening ||= new Promise((done, failed) => {
  const asked = indexedDB.open('solar-photos', 1);
  asked.onupgradeneeded = () => asked.result.createObjectStore('photos', {keyPath: 'id', autoIncrement: true}).createIndex('team', 'number');
  asked.onsuccess = () => done(asked.result);
  asked.onerror = () => failed(asked.error);
}).catch((error) => { opening = undefined; throw error; });
const run = async (mode, act) => { const store = (await database()).transaction('photos', mode).objectStore('photos'), asked = act(store); return new Promise((done, failed) => { asked.onsuccess = () => done(asked.result); asked.onerror = () => failed(asked.error); }); };
// What was read before, so a page that draws itself again shows its pictures at once.
const known = new Map(), pictures = new Map();
const addressOf = (photo) => pictures.get(photo.id) || pictures.set(photo.id, URL.createObjectURL(photo.blob)).get(photo.id);
async function read(number) {
  const list = await run('readonly', (store) => store.index('team').getAll(number));
  known.set(number, list.sort((a, b) => a.at - b.at));
  return known.get(number);
}
const sizeOf = (width, height, most = WIDE) => { const scale = Math.min(1, most / Math.max(width, height)); return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]; };
async function smaller(file) {
  const image = await createImageBitmap(file, {imageOrientation: 'from-image'}), canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = sizeOf(image.width, image.height);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((done, failed) => canvas.toBlob((blob) => blob ? done(blob) : failed(new Error('No picture')), 'image/jpeg', .82));
}
const own = (list, sku) => sku ? list.filter((photo) => photo.sku === sku) : list;
const thumbs = (list) => list.map((photo) => '<button type="button" class="robot-photo" data-photo="' + photo.id + '" aria-label="Picture of ' + escape(photo.number) + '"><img src="' + addressOf(photo) + '" alt=""></button>').join('');
// The pictures of one robot at one event, with a button for more.
function strip(holder, {number, event}) {
  const draw = (list, said = '') => {
    if (holder.dataset.number !== number) return;
    const shown = own(list, event.sku);
    holder.innerHTML = '<div class="robot-photos">' + thumbs(shown) + (shown.length < MOST ? '<label class="robot-photo-add" title="Pictures stay on this device"><input type="file" accept="image/*" multiple><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 8.5h3l1.6-2.5h5.8l1.6 2.5h3a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.2" r="3.2"/></svg><span>Add a picture</span></label>' : '') + '</div>' + (said ? '<p class="tool-note" role="status">' + said + '</p>' : '');
  };
  holder.dataset.number = number;
  draw(known.get(number) || []);
  const again = (said) => read(number).then((list) => draw(list, said), () => { holder.innerHTML = ''; });
  if (!known.has(number)) again();
  holder.onchange = async (change) => {
    change.stopPropagation();
    const files = [...change.target.files].slice(0, MOST - own(known.get(number) || [], event.sku).length);
    let failed = 0;
    for (const file of files) {
      try { const blob = await smaller(file); await run('readwrite', (store) => store.add({number, sku: event.sku, event: event.name, season: event.seasonId, at: Date.now(), blob})); }
      catch (error) { console.warn(error); failed++; }
    }
    again(failed ? failed === 1 ? 'One picture could not be kept.' : failed + ' pictures could not be kept.' : '');
  };
  holder.onclick = (click) => { const button = click.target.closest('[data-photo]'); if (!button) return; click.stopPropagation(); view(own(known.get(number), event.sku), Number(button.dataset.photo), again); };
}
// On a team's page: every picture of its robot this season, newest first.
async function team(holder, number, season) {
  const draw = async () => {
    const list = (await read(number)).filter((photo) => Number(photo.season) === Number(season)).reverse();
    if (!holder.isConnected) return;
    holder.hidden = !list.length;
    holder.innerHTML = list.length ? '<h2>Your pictures</h2><div class="robot-photos">' + thumbs(list) + '</div>' : '';
    holder.onclick = (click) => { const button = click.target.closest('[data-photo]'); if (button) view(list, Number(button.dataset.photo), draw); };
  };
  try { await draw(); } catch { holder.hidden = true; }
}
// One picture as large as the screen allows.
function view(list, id, changed) {
  const dialog = document.createElement('dialog');
  let at = Math.max(0, list.findIndex((photo) => photo.id === id)), sure = false;
  dialog.className = 'photo-dialog';
  const draw = () => {
    const photo = list[at];
    dialog.setAttribute('aria-label', 'Picture of ' + photo.number);
    dialog.innerHTML = '<header><div><h2>' + escape(photo.number) + '</h2><p>' + escape(shortEvent(photo.event || photo.sku)) + ' · ' + new Date(photo.at).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) + '</p></div><button type="button" class="round-button" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></header>' +
      '<img src="' + addressOf(photo) + '" alt="Robot of ' + escape(photo.number) + '"><footer>' + (list.length > 1 ? '<span><button type="button" class="round-button" data-turn="-1" aria-label="Picture before"' + (at ? '' : ' disabled') + '>‹</button><small>' + (at + 1) + ' of ' + list.length + '</small><button type="button" class="round-button" data-turn="1" aria-label="Next picture"' + (at < list.length - 1 ? '' : ' disabled') + '>›</button></span>' : '<span></span>') +
      '<span><a class="quiet-button" href="' + addressOf(photo) + '" download="' + escape(photo.number + '-' + photo.sku) + '.jpg">Save</a><button type="button" class="quiet-button" data-delete>' + (sure ? 'Really delete?' : 'Delete') + '</button></span></footer>';
  };
  const turn = (by) => { if (list[at + by]) { at += by; sure = false; draw(); } };
  dialog.onclick = async (click) => {
    const button = click.target.closest('button');
    if (click.target === dialog || button?.matches('[data-close]')) dialog.close();
    else if (button?.dataset.turn) turn(Number(button.dataset.turn));
    else if (button?.matches('[data-delete]')) {
      if (!sure) { sure = true; draw(); dialog.querySelector('[data-delete]').focus(); return; }
      const [gone] = list.splice(at, 1);
      await run('readwrite', (store) => store.delete(gone.id)).catch(() => {});
      URL.revokeObjectURL(pictures.get(gone.id)); pictures.delete(gone.id);
      changed?.();
      if (!list.length) dialog.close(); else { at = Math.min(at, list.length - 1); sure = false; draw(); }
    }
  };
  dialog.onkeydown = (key) => { if (key.key === 'ArrowRight') turn(1); else if (key.key === 'ArrowLeft') turn(-1); };
  dialog.onclose = () => dialog.remove();
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
return {strip, team, read, sizeOf};
})();
