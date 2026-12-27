document.querySelectorAll("[data-slider]").forEach(box => {
  const track = box.querySelector(".track"), prev = box.querySelector(".prev"), next = box.querySelector(".next"), count = box.querySelector(".count");
  const total = track.children.length;
  const index = () => Math.round(track.scrollLeft / track.clientWidth);
  const update = () => {
    const i = index();
    count.textContent = `${i + 1} / ${total}`;
    prev.disabled = i === 0;
    next.disabled = i === total - 1;
  };
  const go = step => track.scrollTo({ left: (index() + step) * track.clientWidth, behavior: "smooth" });
  prev.onclick = () => go(-1);
  next.onclick = () => go(1);
  track.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  update();
});
