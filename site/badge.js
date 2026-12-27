// A team's place and record as a picture for its own website: opened from the team page (app.js). The picture
// itself comes from /api/badge (_worker.js), so it is up to date wherever it is shown.
globalThis.solarBadge = (() => {
const codeOf = (origin, number, season, dark) => {
  const image = origin + '/api/badge/' + encodeURIComponent(number) + '.svg?season=' + season + (dark ? '&theme=dark' : ''), page = origin + teamPath(number, season);
  return {image, html: '<a href="' + escape(page) + '"><img src="' + escape(image) + '" alt="' + escape(number) + ' on SolarScout" height="72"></a>', markdown: '[![' + number + ' on SolarScout](' + image + ')](' + page + ')'};
};
function draw(panel, number, season) {
  const dark = panel.dataset.dark === '1', code = codeOf(location.origin, number, season, dark);
  panel.innerHTML = '<div class="badge-look"><img src="' + escape(code.image) + '" alt="' + escape(number) + ' badge" height="72"><span class="picks" role="group" aria-label="Badge color"><button type="button" data-badge-dark="0" aria-pressed="' + !dark + '">Light</button><button type="button" data-badge-dark="1" aria-pressed="' + dark + '">Dark</button></span></div>' +
    '<ul class="sheet-links">' + [['Website', code.html], ['GitHub', code.markdown]].map(([name, text]) => '<li><b>' + name + '</b><code>' + escape(text) + '</code><button type="button" class="quiet-button" data-copy-text="' + escape(text) + '">Copy</button></li>').join('') + '</ul>';
}
globalThis.document?.addEventListener('click', (click) => {
  const opener = click.target.closest?.('[data-team-badge]'), pick = click.target.closest?.('[data-badge-dark]');
  if (pick) { const panel = pick.closest('.badge-panel'); panel.dataset.dark = pick.dataset.badgeDark; draw(panel, panel.dataset.number, panel.dataset.season); panel.querySelector('[data-badge-dark="' + panel.dataset.dark + '"]').focus(); return; }
  if (!opener) return;
  const line = opener.closest('.team-tools'), open = line.nextElementSibling?.matches('.badge-panel') ? line.nextElementSibling : null;
  opener.setAttribute('aria-expanded', String(!open));
  if (open) { open.remove(); return; }
  const panel = document.createElement('section');
  panel.className = 'badge-panel event-section-enter';
  Object.assign(panel.dataset, {number: opener.dataset.teamBadge, season: opener.dataset.season, dark: document.documentElement.dataset.theme === 'dark' ? '1' : '0'});
  draw(panel, panel.dataset.number, panel.dataset.season);
  line.after(panel);
});
return {codeOf};
})();
