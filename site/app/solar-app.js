// SolarScout app page: the hero phone flies in with widgets drifting around it, then scroll
// drives a tour of the app, a light-to-dark sweep, widgets flying onto a home screen and the
// Live Activity going from countdown to final score.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  // How far a sticky section has scrolled: 0 when it pins, 1 when it lets go.
  const progressOf = (el) => {
    const box = el.getBoundingClientRect();
    return clamp(-box.top / Math.max(1, box.height - innerHeight));
  };

  // ---- Reveal on scroll --------------------------------------------------------------------
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("in"); seen.unobserve(entry.target); }
  }, {threshold: .15, rootMargin: "0px 0px -6% 0px"});
  document.querySelectorAll(".reveal").forEach((el) => seen.observe(el));

  // ---- The video: tall cut on phones, plays while on screen, stays paused once you pause it ----
  const film = $("filmVideo"), filmToggle = $("filmToggle");
  if (innerWidth <= 700) {
    film.closest(".film-frame").classList.add("tall");
    film.poster = film.dataset.tall + ".webp";
    film.src = film.dataset.tall + ".mp4";
  }
  film.muted = true;
  film.controls = false;
  filmToggle.hidden = false;
  let filmStopped = still;
  const labelFilm = () => { filmToggle.textContent = film.paused ? "Play" : "Pause"; };
  // A browser may refuse to autoplay (Low Power Mode does); the button then says Play.
  const playFilm = () => film.play().catch(labelFilm);
  film.addEventListener("play", labelFilm);
  film.addEventListener("pause", labelFilm);
  filmToggle.addEventListener("click", () => {
    filmStopped = !film.paused;
    if (filmStopped) film.pause(); else playFilm();
  });
  new IntersectionObserver((entries) => {
    // Quick scrolls can deliver several entries at once; only the newest one counts.
    if (entries.at(-1).intersectionRatio < .3) film.pause();
    else if (!filmStopped) playFilm();
  }, {threshold: [0, .3]}).observe(film);
  labelFilm();

  // ---- A real countdown to "Q50", eight minutes from when the page opened ------------------
  const target = Date.now() + 8 * 60 * 1000;
  const tick = () => {
    const left = Math.max(0, target - Date.now());
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    document.querySelectorAll(".countdown").forEach((el) => { el.textContent = `${m}:${String(s).padStart(2, "0")}`; });
    const mins = Math.max(1, Math.ceil(left / 60000));
    document.querySelectorAll(".mins").forEach((el) => { el.textContent = `${mins} min`; });
  };
  tick();
  setInterval(tick, 1000);

  // ---- Hero: phone flies in, widgets float ---------------------------------------------------
  const heroPhone = $("heroPhone"), stage = $("heroStage");
  const floats = [...document.querySelectorAll(".float")].map((el) => ({
    el, x: +el.dataset.x, y: +el.dataset.y, r: +el.dataset.r, speed: +el.dataset.speed, bob: +el.dataset.bob,
  }));
  // Narrow screens: pull the floating widgets in and shrink them so they frame the phone.
  const floatScale = () => (innerWidth < 700 ? .5 : innerWidth < 1100 ? .75 : 1);
  let heroP = 0;
  function drawHero(time) {
    const s = floatScale();
    // Entrance: the phone starts tipped back, tilted and low, and rights itself as you scroll.
    const settle = ease(clamp(heroP * 1.6));
    const intro = still ? 1 : ease(clamp((time - 150) / 1300));
    const tip = (1 - settle) * 26 + (1 - intro) * 30;
    heroPhone.style.transform =
      `translateY(${(1 - intro) * 180 - settle * 40}px) rotateX(${tip}deg) rotateZ(${(1 - settle) * -7 * intro}deg) scale(${.9 + .1 * settle})`;
    heroPhone.style.opacity = String(intro);
    for (const f of floats) {
      const bob = still ? 0 : Math.sin(time / 1400 + f.bob) * 10;
      const fly = heroP * 520 * f.speed;
      const spread = 1 + heroP * .35;
      const appear = still ? 1 : ease(clamp((time - 450 - f.bob * 160) / 1100));
      f.el.style.transform =
        `translate(${f.x * s * spread}px, ${f.y * s + bob - fly + (1 - appear) * 80}px) rotate(${f.r * (1 - heroP * .6)}deg) scale(${s * (.92 + .08 * appear)})`;
      f.el.style.opacity = String(appear * (1 - clamp((heroP - .55) * 2.2)));
    }
  }

  // ---- Tour: six screens, one per stretch of scroll ------------------------------------------
  const tour = $("tour"), tourPhone = $("tourPhone");
  const articles = [...document.querySelectorAll("#tourCopy article")];
  const dots = [...document.querySelectorAll("#tourDots i")];
  const shots = [...document.querySelectorAll("#tourShots img")];
  let tourShown = 0;
  function drawTour() {
    const p = progressOf(tour);
    const step = Math.min(articles.length - 1, Math.floor(p * articles.length));
    if (step !== tourShown) {
      tourShown = step;
      articles.forEach((a, k) => a.classList.toggle("on", k === step));
      dots.forEach((d, k) => d.classList.toggle("on", k === step));
      shots.forEach((img, k) => img.classList.toggle("on", Math.floor(k / 2) === step));
    }
    if (still) return;
    // The phone swings gently between screens: a turn and a lift at each change.
    const local = (p * articles.length) % 1;
    const swing = Math.sin(local * Math.PI);
    const side = step % 2 ? 1 : -1;
    const enter = ease(clamp((p - 0) * 12));
    tourPhone.style.transform =
      `translateY(${(1 - enter) * 120 - swing * 14}px) rotateY(${side * swing * 9}deg) rotateZ(${side * swing * 1.5}deg) scale(${1 - swing * .03})`;
  }

  // ---- Light and dark: a dark circle grows over the section while the phone wipes across ----
  const looks = $("looks"), looksSticky = looks.querySelector(".sticky"), duo = looks.querySelector(".duo");
  const lookLight = $("lookLight"), lookDark = $("lookDark");
  let night = false;
  function drawLooks() {
    const p = progressOf(looks);
    const wipe = easeInOut(clamp((p - .18) / .55));
    duo.style.setProperty("--wipe", `${(1 - wipe) * 100}%`);
    duo.style.setProperty("--line", String(wipe > 0 && wipe < 1 ? 1 : 0));
    looksSticky.style.setProperty("--sweep", `${wipe * 150}%`);
    // The dark circle reaches the headline before the halfway mark; turn the copy light with it.
    looks.classList.toggle("ink", wipe > .3);
    const isNight = wipe > .5;
    if (isNight !== night) {
      night = isNight;
      looks.classList.toggle("night", night);
      lookLight.classList.toggle("on", !night);
      lookDark.classList.toggle("on", night);
    }
  }
  // On a dark page the "light" half starts from black, so the sweep reads the other way.
  const syncLooksBase = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    looksSticky.style.backgroundColor = dark ? "#f5f5f7" : "transparent";
    looks.querySelector(".title").style.color = "";
  };
  new MutationObserver(syncLooksBase).observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});
  syncLooksBase();

  // ---- Widgets: fly in from off-screen and land in their slots -------------------------------
  const wfly = $("widgets");
  const slots = [...wfly.querySelectorAll(".slot")].map((el, i) => ({el, fx: +el.dataset.fx, fy: +el.dataset.fy, fr: +el.dataset.fr, i}));
  function drawWidgets() {
    const p = progressOf(wfly);
    for (const s of slots) {
      const t = still ? 1 : ease(clamp((p - .05 - s.i * .12) / .45));
      const k = 1 - t;
      s.el.style.transform = `translate(${s.fx * k}px, ${s.fy * k}px) rotate(${s.fr * k}deg) scale(${.7 + .3 * t})`;
      s.el.style.opacity = String(clamp(t * 1.6));
    }
  }

  // ---- Live Activity: four phases ----------------------------------------------------------
  const live = $("live"), lock = $("lockPhone"), liveSteps = [...document.querySelectorAll("#liveSteps li")];
  let phase = -1;
  function drawLive() {
    const p = progressOf(live);
    const next = p < .04 ? 0 : p < .3 ? 1 : p < .55 ? 2 : p < .8 ? 3 : 4;
    if (next !== phase) {
      phase = next;
      lock.dataset.phase = String(phase);
      liveSteps.forEach((li, k) => li.classList.toggle("on", k === Math.max(0, phase - 1)));
    }
  }

  // ---- Wiring ------------------------------------------------------------------------------
  function onScroll() {
    const box = stage.getBoundingClientRect();
    heroP = clamp(1 - (box.bottom - innerHeight * .2) / (box.height + innerHeight * .4));
    heroP = clamp(scrollY / (innerHeight * 1.1));
    drawTour();
    drawLooks();
    drawWidgets();
    drawLive();
    if (still) drawHero(0);
  }
  addEventListener("scroll", onScroll, {passive: true});
  addEventListener("resize", onScroll);
  onScroll();

  if (still) { drawHero(0); return; }
  const loop = (time) => { drawHero(time); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();
