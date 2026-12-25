// Vision UI landing page: scroll-linked hero and brain
// tilt, and two PID test runs that swap as the page scrolls.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = id => document.getElementById(id);

  // ---- Reveal on scroll ----------------------------------------------------------------------
  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("in"); seen.unobserve(entry.target); }
  }, {threshold: .18, rootMargin: "0px 0px -6% 0px"});
  document.querySelectorAll(".reveal").forEach(el => seen.observe(el));

  // ---- Scroll-linked motion -----------------------------------------------------------------
  const heroInner = $("heroInner"), tilt = $("tiltDevice");
  const clamp = v => Math.max(0, Math.min(1, v));
  function onScroll() {
    const vh = innerHeight;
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

  // ---- The brain follows the site's light or dark mode ----------------------------------------
  const shots = [...document.querySelectorAll(".device img")];
  const showTheme = () => {
    const light = document.documentElement.dataset.theme !== "dark";
    for (const img of shots) {
      const src = img.getAttribute("src").replace(/(-light)?\.png/, light ? "-light.png" : ".png");
      if (src !== img.getAttribute("src")) img.setAttribute("src", src);
    }
  };
  new MutationObserver(showTheme).observe(document.documentElement, {attributeFilter: ["data-theme"]});
  showTheme();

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
})();
