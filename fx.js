(() => {
  // Line drawings (illustration). Asli photo aane par photo inke upar dikhegi.
  const ART = {
    Sofa: "M18 46V28q0-10 10-10h64q10 0 10 10v18 M8 42q10 0 10 10v4h84v-4q0-10 10-10v26H8V42 M60 20v36 M16 68v8 M104 68v8",
    Fabric: "M30 16h50q10 0 10 10v44H30z M30 16q-12 0-12 12t12 12 M44 30l32 26 M76 30L44 56",
    Chair: "M40 8h40v36H40z M34 44h52v10H34z M40 54v24 M80 54v24 M54 8v36 M66 8v36",
    Bed: "M10 76V18 M10 44h100v32 M10 62h100 M18 44v-8q0-6 6-6h20q6 0 6 6v8",
    Table: "M10 28h100v10H10z M20 38v40 M100 38v40 M20 60h80",
    Wardrobe: "M28 8h64v66H28z M60 8v66 M52 36v10 M68 36v10 M34 74v6 M86 74v6"
  };
  const cards = [...document.querySelectorAll("#services .card")];
  cards.forEach(c => {
    const ph = c.querySelector(".ph"), key = Object.keys(ART).find(k => ph && ph.textContent.trim().startsWith(k));
    if (!key) return;
    ph.classList.add("has-art");
    ph.insertAdjacentHTML("afterbegin", '<svg class="art" viewBox="0 0 120 84" aria-hidden="true"><path pathLength="1" d="' + ART[key] + '"/></svg>');
  });
  if ("IntersectionObserver" in window) {
    document.documentElement.classList.add("js-fx");
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("drawn"); io.unobserve(e.target); } }), { threshold: .3 });
    cards.forEach(c => io.observe(c));
  }
})();
