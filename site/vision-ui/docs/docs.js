// Vision UI guide: copy buttons, the contents list and pictures that follow the site's theme.
(() => {
  for (const pre of document.querySelectorAll(".doc pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.textContent = "Copy";
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.querySelector("code").textContent.trimEnd());
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select it to copy";
      }
      setTimeout(() => { button.textContent = "Copy"; }, 1600);
    });
    const box = document.createElement("div");
    box.className = "code";
    pre.replaceWith(box);
    box.append(pre, button);
  }

  const links = [...document.querySelectorAll(".toc a")];
  const parts = links.map(link => document.getElementById(link.hash.slice(1)));
  let current = -1;
  const mark = () => {
    let index = 0;
    parts.forEach((part, k) => { if (part.getBoundingClientRect().top < 160) index = k; });
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) index = parts.length - 1;
    if (index === current) return;
    current = index;
    links.forEach((link, k) => k === index ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current"));
  };
  addEventListener("scroll", mark, {passive: true});
  addEventListener("resize", mark);
  mark();

  const shots = [...document.querySelectorAll(".shot")];
  const showTheme = () => {
    const light = document.documentElement.dataset.theme !== "dark";
    for (const img of shots) {
      const src = img.getAttribute("src").replace(/(-light)?\.png/, light ? "-light.png" : ".png");
      if (src !== img.getAttribute("src")) img.setAttribute("src", src);
    }
  };
  new MutationObserver(showTheme).observe(document.documentElement, {attributeFilter: ["data-theme"]});
  showTheme();
})();
