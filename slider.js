document.querySelectorAll("[data-slider]").forEach(box => {
  const track = box.querySelector(".track"), prev = box.querySelector(".prev"), next = box.querySelector(".next"), count = box.querySelector(".count");
  const total = track.children.length, auto = Number(box.dataset.auto) || 0;
  const index = () => track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const show = i => track.scrollTo({ left: i * track.clientWidth, behavior: calm ? "auto" : "smooth" });
  const update = () => {
    const i = index();
    count.textContent = `${i + 1} / ${total}`;
    box.style.setProperty("--p", `${(i + 1) / total * 100}%`);
    // blurred background sirf paas wali photos ka load hota hai
    for (const k of [i - 1, i, i + 1]) {
      const f = track.children[(k + total) % total];
      if (f.dataset.bg) f.style.setProperty("--bg", `url("${f.dataset.bg}")`);
    }
    // automatic slider loops, so its arrows never switch off
    prev.disabled = !auto && i === 0;
    next.disabled = !auto && i === total - 1;
  };
  prev.onclick = () => show((index() - 1 + total) % total);
  next.onclick = () => show((index() + 1) % total);
  track.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  update();

  if (!auto) return;
  let hold = 0, paused = false, visible = true;
  const pause = box.querySelector(".pause");
  // customer ne swipe ya arrow chhua to thoda ruk jao, phir chalu
  ["pointerdown", "touchstart", "keydown"].forEach(t => box.addEventListener(t, () => hold = Date.now() + auto * 2, { passive: true }));
  if (pause) pause.onclick = () => {
    paused = !paused;
    hold = 0;
    pause.textContent = paused ? "▶" : "❚❚";
    pause.setAttribute("aria-label", paused ? "Play slideshow" : "Pause slideshow");
  };
  new IntersectionObserver(([e]) => visible = e.isIntersecting).observe(box);
  setInterval(() => {
    if (!paused && visible && !document.hidden && Date.now() > hold) show((index() + 1) % total);
  }, auto);
});
