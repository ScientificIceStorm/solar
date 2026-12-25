// Vision UI landing page: a flowing colour field behind the page, scroll-linked hero and brain
// tilt, and two PID test runs that swap as the page scrolls.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = id => document.getElementById(id);

  // ---- Fluid background: soft colour blobs drifting on slow loops, blurred by CSS ----------
  const fluid = $("fluid"), f = fluid.getContext("2d");
  const blobs = [
    {c: "#1d4ed8", r: .55, a: 0, s: .00011, ox: .25, oy: .3},
    {c: "#22d3ee", r: .42, a: 2, s: .00015, ox: .75, oy: .25},
    {c: "#7c3aed", r: .5, a: 4, s: .00009, ox: .6, oy: .75},
    {c: "#0ea5e9", r: .36, a: 1, s: .00019, ox: .2, oy: .8},
    {c: "#312e81", r: .6, a: 3, s: .00007, ox: .5, oy: .5},
  ];
  let fw = 0, fh = 0, scrolled = 0;
  function fitFluid() {
    fw = fluid.width = Math.ceil(innerWidth / 4);
    fh = fluid.height = Math.ceil(innerHeight / 4);
  }
  function drawFluid(time) {
    f.fillStyle = "#060b1c";
    f.fillRect(0, 0, fw, fh);
    f.globalCompositeOperation = "lighter";
    const drift = scrolled * .00035;
    for (const b of blobs) {
      const t = time * b.s + b.a + drift;
      const x = (b.ox + .22 * Math.sin(t * 1.3) + .1 * Math.cos(t * 2.1)) * fw;
      const y = (b.oy + .2 * Math.cos(t * 1.1) + .08 * Math.sin(t * 2.7)) * fh;
      const r = b.r * Math.max(fw, fh) * (.85 + .15 * Math.sin(t * 3));
      const grad = f.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, b.c + "cc");
      grad.addColorStop(1, b.c + "00");
      f.fillStyle = grad;
      f.fillRect(0, 0, fw, fh);
    }
    f.globalCompositeOperation = "source-over";
  }
  fitFluid();
  addEventListener("resize", fitFluid);

  // ---- Reveal on scroll ----------------------------------------------------------------------
  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("in"); seen.unobserve(entry.target); }
  }, {threshold: .18, rootMargin: "0px 0px -6% 0px"});
  document.querySelectorAll(".reveal").forEach(el => seen.observe(el));

  // ---- Scroll-linked motion -----------------------------------------------------------------
  const heroInner = $("heroInner"), tilt = $("tiltDevice"), rail = $("progress");
  const clamp = v => Math.max(0, Math.min(1, v));
  function onScroll() {
    scrolled = scrollY;
    const vh = innerHeight;
    const max = document.documentElement.scrollHeight - vh;
    rail.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    if (!still) {
      const h = clamp(scrollY / (vh * .8));
      heroInner.style.transform = `translateY(${h * -90}px) scale(${1 - h * .12})`;
      heroInner.style.opacity = String(1 - h * 1.1);
      const box = tilt.getBoundingClientRect();
      const t = clamp(1 - (box.top - vh * .12) / (vh * .85));
      tilt.style.transform = `rotateX(${(1 - t) * 38}deg) translateY(${(1 - t) * 60}px) scale(${.82 + t * .18})`;
    }
  }
  addEventListener("scroll", onScroll, {passive: true});
  addEventListener("resize", onScroll);
  onScroll();

  // ---- PID tab: scroll (or tap a run) to compare the turn test before and after tuning -------
  const pid = $("pid"), pidShots = [...document.querySelectorAll("#pidDevice img")], pidTabs = [...document.querySelectorAll("#pidTabs li")];
  const showRun = index => {
    pidShots.forEach((img, k) => img.classList.toggle("on", k === index));
    pidTabs.forEach((li, k) => li.classList.toggle("now", k === index));
  };
  const onPidScroll = () => {
    const area = pid.getBoundingClientRect();
    showRun(clamp(-area.top / (area.height - innerHeight)) < .5 ? 0 : 1);
  };
  addEventListener("scroll", onPidScroll, {passive: true});
  addEventListener("resize", onPidScroll);
  $("pidTabs").addEventListener("click", event => {
    const button = event.target.closest("button[data-run]");
    if (!button) return;
    const index = Number(button.dataset.run), span = pid.offsetHeight - innerHeight;
    scrollTo({top: pid.offsetTop + span * (index + .5) / pidShots.length, behavior: still ? "auto" : "smooth"});
    showRun(index);
  });
  onPidScroll();

  if (still) { drawFluid(0); return; }
  const loop = time => { drawFluid(time); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();
