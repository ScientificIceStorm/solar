// Solar page chrome shared by the main pages: light/dark theme toggle, the masthead's hairline once the
// page scrolls, the Platforms menu, and custom filter dropdowns.
(() => {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');

  // ---- Theme ------------------------------------------------------------------------------------
  // The saved choice (or the system setting) is applied by the inline snippet in <head> before
  // first paint; this wires the toggle and keeps the browser chrome colour in step.
  const apply = (theme) => {
    root.dataset.theme = theme;
    if (meta) meta.content = theme === 'dark' ? '#0f1217' : '#ffffff';
    document.querySelectorAll('.theme-toggle').forEach((button) => {
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    });
  };
  apply(root.dataset.theme === 'dark' ? 'dark' : 'light');
  // The whole page cross-fades as one picture, so no element can change colour ahead of another.
  // Each element's own transitions are off meanwhile, so the new picture is taken fully switched.
  let shift;
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.theme-toggle')) return;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('solarTheme', next); } catch {}
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply(next);
      return;
    }
    root.classList.add('theme-shift');
    const current = shift = document.startViewTransition(() => apply(next));
    current.finished.finally(() => { if (shift === current) root.classList.remove('theme-shift'); });
  });

  // ---- Masthead: its height for sticky bars below it, and a fade once content slides under it --
  const mast = document.querySelector('.masthead');
  if (mast) {
    const measure = () => root.style.setProperty('--mast-h', mast.offsetHeight + 'px');
    new ResizeObserver(measure).observe(mast);
    measure();
    const onScroll = () => root.classList.toggle('scrolled', scrollY > 6);
    addEventListener('scroll', onScroll, {passive: true});
    onScroll();
  }

  // ---- Profile panel and phone nav --------------------------------------------------------------
  // The panel moves out of the nav so the nav can scroll sideways on phones without clipping it.
  const panel = document.getElementById('profilePanel');
  const masthead = document.querySelector('.masthead');
  if (panel && masthead && panel.parentElement !== masthead) masthead.append(panel);
  // On a phone the nav is one swipeable row; start it with the current page in view.
  const centreCurrent = () => {
    const bar = document.querySelector('.top-nav');
    const current = bar?.querySelector(':scope > [aria-current]');
    if (!bar || !current || bar.scrollWidth <= bar.clientWidth) return;
    bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2;
  };
  requestAnimationFrame(centreCurrent);
  addEventListener('hashchange', () => setTimeout(centreCurrent, 200));
  // Swipeable tab rows (event sections, information pages): keep the chosen tab in view.
  document.addEventListener('click', (event) => {
    const tab = event.target.closest('.detail-tabs button, .info-nav button');
    const row = tab?.parentElement;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth'});
  });

  // ---- Platforms menu ----------------------------------------------------------------------------
  const platforms = document.querySelector('.platforms-toggle');
  const menu = document.getElementById('platformsMenu');
  if (platforms && menu && masthead) {
    // Centred under its button, kept inside the screen.
    const place = () => {
      const button = platforms.getBoundingClientRect(), head = masthead.getBoundingClientRect();
      const left = button.left + button.width / 2 - menu.offsetWidth / 2;
      menu.style.left = `${Math.max(8, Math.min(left, root.clientWidth - menu.offsetWidth - 8)) - head.left}px`;
      menu.style.top = `${button.bottom - head.top + 10}px`;
    };
    const show = (visible) => {
      platforms.setAttribute('aria-expanded', String(visible));
      menu.hidden = !visible;
      if (visible) place();
    };
    platforms.addEventListener('click', () => show(menu.hidden));
    document.addEventListener('click', (event) => {
      if (!platforms.contains(event.target) && !menu.contains(event.target)) show(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || menu.hidden) return;
      show(false);
      platforms.focus();
    });
    // The menu follows the nav in the page, so Tab moves from the button into it and then onwards.
    const leaving = (event) => {
      const next = event.relatedTarget;
      if (next && next !== platforms && !menu.contains(next)) show(false);
    };
    platforms.addEventListener('focusout', leaving);
    menu.addEventListener('focusout', leaving);
    addEventListener('resize', () => show(false));
    // The nav scrolls sideways on phones; an open menu stays under its button.
    platforms.parentElement.addEventListener('scroll', () => { if (!menu.hidden) place(); }, {passive: true});
  }

  // ---- Table labels ----------------------------------------------------------------------------
  // Phone layouts show each table cell with its column name; label every table that was built
  // without them (standings, rosters, scouting, ScoutVision boards) from its header row.
  const labelTables = () => {
    for (const table of document.querySelectorAll('table')) {
      const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      if (!heads.length) continue;
      for (const row of table.querySelectorAll('tbody tr')) {
        [...row.children].forEach((cell, index) => {
          if (!cell.hasAttribute('data-label') && heads[index] != null) cell.setAttribute('data-label', heads[index]);
        });
      }
    }
  };
  let labelFrame = 0;
  new MutationObserver(() => { cancelAnimationFrame(labelFrame); labelFrame = requestAnimationFrame(labelTables); })
    .observe(document.body, {childList: true, subtree: true});
  labelTables();

  // ---- Nav pill ---------------------------------------------------------------------------------
  // The main site's app.js drives the pill itself; every other page gets it here.
  const nav = document.querySelector('.top-nav');
  if (nav && !document.querySelector('script[src*="/app.js"]')) {
    let pill = nav.querySelector('.nav-indicator');
    if (!pill) { pill = document.createElement('span'); pill.className = 'nav-indicator'; pill.setAttribute('aria-hidden', 'true'); nav.prepend(pill); }
    const links = () => [...nav.children].filter((el) => el.matches('a, .platforms-toggle'));
    const sync = (target = nav.querySelector(':scope > [aria-current]')) => {
      if (target) { pill.style.transform = `translateX(${target.offsetLeft}px)`; pill.style.width = `${target.offsetWidth}px`; }
      pill.classList.toggle('shown', Boolean(target));
    };
    nav.addEventListener('pointerover', (event) => {
      if (event.pointerType === 'touch') return;
      const target = links().find((el) => el.contains(event.target));
      if (target) sync(target);
    });
    nav.addEventListener('pointerleave', () => sync());
    nav.addEventListener('focusin', (event) => { if (links().includes(event.target)) sync(event.target); });
    nav.addEventListener('focusout', (event) => { if (!nav.contains(event.relatedTarget)) sync(); });
    new ResizeObserver(() => sync()).observe(nav);
    requestAnimationFrame(() => sync());
    document.fonts?.ready.then(() => sync());
  }

  // ---- Pressing a button -------------------------------------------------------------------------
  // Like in the app: a circle spreads from where the button was pressed, then fades.
  const spread = (button, x, y, held = false) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = button.getBoundingClientRect();
    const reach = Math.hypot(Math.max(x - box.left, box.right - x), Math.max(y - box.top, box.bottom - y));
    const circle = document.createElement('i');
    circle.className = 'press-circle';
    circle.setAttribute('aria-hidden', 'true');
    Object.assign(circle.style, {left: `${x - box.left - reach}px`, top: `${y - box.top - reach}px`, width: `${2 * reach}px`, height: `${2 * reach}px`});
    button.append(circle);
    let grown = false, released = !held;
    const fade = () => {
      if (!grown || !released) return;
      circle.classList.add('gone');
      setTimeout(() => circle.remove(), 320);
    };
    circle.addEventListener('animationend', () => { grown = true; fade(); });
    if (held) for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => { released = true; fade(); }, {once: true});
  };
  const PRESSED = '#pages button, .replay-controls button';
  document.addEventListener('pointerdown', (event) => {
    const button = event.button === 0 && event.target.closest(PRESSED);
    if (button && !button.disabled) spread(button, event.clientX, event.clientY, true);
  });
  document.addEventListener('click', (event) => {
    const button = event.detail === 0 && event.target.closest(PRESSED);   // from the keyboard
    if (!button) return;
    const box = button.getBoundingClientRect();
    spread(button, box.left + box.width / 2, box.top + box.height / 2);
  }, true);

  // ---- Dropdowns -----------------------------------------------------------------------------------
  // Every select gets a custom button and list. The real <select> stays in the page (hidden), so
  // app.js keeps reading .value and listening for 'change' exactly as before.
  let open = null;
  // The last choice: when the page redraws around a dropdown, the new one still slides from the old text.
  let chosen = null;
  const nameOf = (select) => select.id + JSON.stringify(select.dataset);
  const labelOf = (select) => select.selectedOptions[0]?.textContent || select.options[0]?.textContent || '';
  function setLabel(dropdown, animate) {
    const text = labelOf(dropdown.select);
    dropdown.button.disabled = dropdown.select.disabled;
    if (dropdown.text === text) return;
    const old = dropdown.label.querySelector('span:last-child');
    const next = document.createElement('span');
    next.textContent = text;
    dropdown.text = text;
    dropdown.label.dataset.text = text;                     // sizes the button; the spans animate
    if (animate && old && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      old.classList.add('out');
      next.classList.add('in');
      dropdown.label.append(next);
      setTimeout(() => old.remove(), 260);
      requestAnimationFrame(() => requestAnimationFrame(() => next.classList.remove('in')));
    } else {
      dropdown.label.replaceChildren(next);
    }
  }
  function enhance(select) {
    if (select.closest('.select-wrap')) return;
    const focused = document.activeElement === select;
    // A dropdown inside a <label> takes its name from the words in front of it.
    const words = select.getAttribute('aria-label') || [...(select.closest('label')?.childNodes || [])].filter((node) => node.nodeType === 3).map((node) => node.data.trim()).join(' ').trim();
    if (words) select.setAttribute('aria-label', words);
    const wrap = document.createElement('span');
    wrap.className = 'select-wrap';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'select-button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) button.setAttribute('aria-label', select.getAttribute('aria-label'));
    button.innerHTML = '<span class="select-label"></span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
    select.replaceWith(wrap);
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    wrap.append(select, button);
    const dropdown = {select, wrap, button, label: button.querySelector('.select-label'), text: null};
    if (chosen && chosen.name === nameOf(select) && performance.now() - chosen.at < 600) {
      const old = document.createElement('span');
      old.textContent = dropdown.text = chosen.text;
      dropdown.label.append(old);
      chosen = null;
    }
    setLabel(dropdown, dropdown.text !== null);
    // app.js may set the value or the focus itself: the button follows.
    const value = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(select, 'value', {configurable: true, get: () => value.get.call(select), set: (next) => { value.set.call(select, next); setLabel(dropdown, false); }});
    select.focus = (options) => button.focus(options);
    if (focused) button.focus({preventScroll: true});
    select.addEventListener('change', () => setLabel(dropdown, true));
    new MutationObserver(() => setLabel(dropdown, false)).observe(select, {childList: true, subtree: true, attributes: true, characterData: true});
    button.addEventListener('click', () => (open?.dropdown === dropdown ? close() : show(dropdown)));
    button.addEventListener('keydown', (event) => {
      if (['ArrowDown', 'ArrowUp'].includes(event.key) && !open) { event.preventDefault(); show(dropdown); }
    });
  }
  function place() {
    if (!open) return;
    const box = open.dropdown.button.getBoundingClientRect();
    const below = innerHeight - box.bottom - 12, above = box.top - 12;
    const up = below < 220 && above > below;
    Object.assign(open.list.style, {
      left: `${Math.min(box.left, innerWidth - open.list.offsetWidth - 8)}px`,
      minWidth: `${box.width}px`,
      maxHeight: `${Math.max(160, Math.min(360, up ? above : below))}px`,
      top: up ? '' : `${box.bottom + 6}px`,
      bottom: up ? `${innerHeight - box.top + 6}px` : '',
    });
    open.list.classList.toggle('up', up);
  }
  function highlight(index, scroll) {
    if (!open) return;
    const items = [...open.list.querySelectorAll('[role=option]:not([hidden])')];
    index = Math.max(0, Math.min(items.length - 1, index));
    open.active = index;
    items.forEach((item, k) => item.classList.toggle('active', k === index));
    const item = items[index];
    if (!item) return;
    open.pill.style.transform = `translateY(${item.offsetTop}px)`;
    open.pill.style.height = `${item.offsetHeight}px`;
    open.pill.classList.add('shown');
    if (scroll) item.scrollIntoView({block: 'nearest'});
  }
  function show(dropdown) {
    close(true);
    const {select, button} = dropdown;
    const list = document.createElement('div');
    list.className = 'select-list';
    list.setAttribute('role', 'listbox');
    list.tabIndex = -1;
    if (select.getAttribute('aria-label')) list.setAttribute('aria-label', select.getAttribute('aria-label'));
    const pill = document.createElement('i');
    pill.className = 'select-pill';
    list.append(pill);
    // A long list can be searched: by the words in it, and by a team's name.
    const long = [...select.options].filter((option) => !option.hidden).length > 10;
    let find;
    if (long) {
      const holder = document.createElement('div');
      holder.className = 'select-find';
      find = document.createElement('input');
      Object.assign(find, {type: 'search', autocomplete: 'off', spellcheck: false, placeholder: /team/i.test(select.getAttribute('aria-label') || '') ? 'Team number or name' : 'Search'});
      find.setAttribute('aria-label', find.placeholder);
      holder.append(find);
      list.append(holder);
    }
    let selected = 0, added = 0;
    [...select.options].forEach((option, k) => {
      if (option.hidden || option.disabled) return;
      const item = document.createElement('div');
      item.setAttribute('role', 'option');
      item.dataset.value = option.value;
      item.style.setProperty('--i', Math.min(added + 1, 12));
      item.textContent = option.textContent;
      if (option.dataset.note) item.append(Object.assign(document.createElement('small'), {textContent: option.dataset.note}));
      if (k === select.selectedIndex) { item.setAttribute('aria-selected', 'true'); selected = added; }
      added++;
      list.append(item);
    });
    (dropdown.wrap.closest('dialog') || document.body).append(list);
    open = {dropdown, list, pill, active: selected};
    button.setAttribute('aria-expanded', 'true');
    dropdown.wrap.classList.add('open');
    place();
    highlight(selected, true);
    requestAnimationFrame(() => list.classList.add('shown'));
    list.addEventListener('pointermove', (event) => {
      const item = event.target.closest('[role=option]');
      if (item) highlight([...list.querySelectorAll('[role=option]:not([hidden])')].indexOf(item));
    });
    list.addEventListener('click', (event) => {
      const item = event.target.closest('[role=option]');
      if (item) choose(item.dataset.value);
    });
    (find || list).focus({preventScroll: true});
    const none = document.createElement('p');
    find?.addEventListener('input', () => {
      const text = find.value.trim().toLowerCase(), items = [...list.querySelectorAll('[role=option]')], words = text.split(/\s+/);
      let left = 0;
      items.forEach((item) => { item.hidden = !words.every((word) => item.textContent.toLowerCase().includes(word)); if (!item.hidden) left++; });
      // Nothing fits: the closest spelling is shown instead.
      const close = globalThis.solarAsk?.distance;
      if (!left && close && text.length > 2) items.forEach((item) => {
        const parts = [item.firstChild?.data || '', item.querySelector('small')?.textContent || ''].map((part) => part.toLowerCase());
        item.hidden = !parts.some((part) => part && Math.min(close(text, part, 2), close(text, part.slice(0, text.length), 2)) <= (text.length > 6 ? 2 : 1));
        if (!item.hidden) left++;
      });
      none.textContent = left ? '' : 'Nothing found.';
      if (left) none.remove(); else list.append(none);
      items.forEach((item) => item.classList.remove('active'));
      open?.pill.classList.toggle('shown', left > 0);
      // Whatever starts with the typed text comes first under the pointer.
      const shown = items.filter((item) => !item.hidden), first = shown.findIndex((item) => item.textContent.toLowerCase().startsWith(text));
      if (left) highlight(Math.max(0, first), true);
      if (first <= 0) list.scrollTop = 0;
      place();
    });
    list.addEventListener('keydown', (event) => {
      const shown = [...list.querySelectorAll('[role=option]:not([hidden])')], count = shown.length;
      // In the search field, letters, spaces and Home/End belong to the text.
      if (event.target === find && (event.key.length === 1 || ['Home', 'End'].includes(event.key))) return;
      if (event.target === find && event.key === 'Escape' && find.value) { find.value = ''; find.dispatchEvent(new Event('input')); event.preventDefault(); event.stopPropagation(); return; }
      if (event.key === 'ArrowDown') highlight(open.active + 1, true);
      else if (event.key === 'ArrowUp') highlight(open.active - 1, true);
      else if (event.key === 'Home') highlight(0, true);
      else if (event.key === 'End') highlight(count - 1, true);
      else if (event.key === 'Enter' || event.key === ' ') choose(shown[open.active]?.dataset.value);
      else if (event.key === 'Escape' || event.key === 'Tab') { close(); button.focus(); return; }
      else if (event.key.length === 1) {
        const items = shown;
        const hit = items.findIndex((item, k) => k > open.active && item.textContent.toLowerCase().includes(event.key.toLowerCase()));
        const any = items.findIndex((item) => item.textContent.toLowerCase().includes(event.key.toLowerCase()));
        if (hit >= 0 || any >= 0) highlight(hit >= 0 ? hit : any, true);
      } else return;
      event.preventDefault();
    });
  }
  function choose(value) {
    if (!open || value === undefined) return;
    const {select, button} = open.dropdown;
    const changed = select.value !== value;
    close();
    button.focus({preventScroll: true});
    if (!changed) return;
    chosen = {name: nameOf(select), text: labelOf(select), at: performance.now()};
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value);
    select.dispatchEvent(new Event('input', {bubbles: true}));
    select.dispatchEvent(new Event('change', {bubbles: true}));
  }
  function close(instant) {
    if (!open) return;
    const {list, dropdown} = open;
    open = null;
    dropdown.button.setAttribute('aria-expanded', 'false');
    dropdown.wrap.classList.remove('open');
    if (instant) { list.remove(); return; }
    list.classList.remove('shown');
    list.classList.add('closing');
    setTimeout(() => list.remove(), 180);
  }
  document.addEventListener('pointerdown', (event) => {
    if (open && !open.list.contains(event.target) && !open.dropdown.wrap.contains(event.target)) close();
  });
  // A phone's keyboard changes the height of the page while a list is being searched.
  addEventListener('resize', () => { if (open?.list.contains(document.activeElement) && document.activeElement !== open.list) place(); else close(true); });
  addEventListener('scroll', place, {passive: true});
  const enhanceAll = () => document.querySelectorAll('select').forEach(enhance);
  enhanceAll();
  new MutationObserver(enhanceAll).observe(document.body, {childList: true, subtree: true});
})();
