(() => {
  const items = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && items.length) {
    document.documentElement.classList.add("js");
    const io = new IntersectionObserver(list => list.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }), { threshold: 0.05 });
    items.forEach(x => io.observe(x));
  }
  const bar = document.querySelector(".progress"), post = document.querySelector(".post");
  if (!bar) return;
  const read = () => bar.style.setProperty("--read", Math.min(1, Math.max(0, scrollY / (post.offsetTop + post.offsetHeight - innerHeight))));
  addEventListener("scroll", read, { passive: true });
  read();
})();
if (matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelectorAll("svg.lift").forEach(s => s.pauseAnimations());
