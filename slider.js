document.querySelectorAll("[data-slider]").forEach(box => {
  const track = box.querySelector(".track"), prev = box.querySelector(".prev"), next = box.querySelector(".next"), count = box.querySelector(".count");
  const total = track.children.length, auto = Number(box.dataset.auto) || 0;
  const index = () => Math.round(track.scrollLeft / track.clientWidth);
  const show = i => track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
  const update = () => {
    const i = index();
    count.textContent = `${i + 1} / ${total}`;
    // automatic slider loops, so its arrows never switch off
    prev.disabled = !auto && i === 0;
    next.disabled = !auto && i === total - 1;
  };
  prev.onclick = () => show((index() - 1 + total) % total);
  next.onclick = () => show((index() + 1) % total);
  track.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  update();

  if (!auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let hold = 0, hover = false, visible = true;
  const wait = () => hold = Date.now() + auto * 2; // customer ne chhua to thoda ruk jao
  ["pointerdown", "touchstart", "wheel", "keydown"].forEach(t => box.addEventListener(t, wait, { passive: true }));
  box.addEventListener("pointerenter", e => hover = e.pointerType === "mouse");
  box.addEventListener("pointerleave", () => hover = false);
  new IntersectionObserver(([e]) => visible = e.isIntersecting).observe(box);
  setInterval(() => {
    if (!hover && visible && !document.hidden && Date.now() > hold) next.onclick();
  }, auto);
});
