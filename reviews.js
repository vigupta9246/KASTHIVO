(() => {
  const el = (t, text, cls) => { const e = document.createElement(t); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const stars = n => "★".repeat(n) + "☆".repeat(5 - n);
  const list = document.getElementById("reviews"), proj = document.getElementById("projects");
  if (REVIEWS.length) {
    const avg = REVIEWS.reduce((a, r) => a + r.rating, 0) / REVIEWS.length;
    document.getElementById("summary").textContent = avg.toFixed(1) + " out of 5, from " + REVIEWS.length + (REVIEWS.length > 1 ? " reviews" : " review");
    list.replaceChildren(...[...REVIEWS].sort((a, b) => b.date.localeCompare(a.date)).map(r => {
      const c = el("article", "", "card"), s = el("p", stars(r.rating), "stars");
      s.setAttribute("aria-label", r.rating + " out of 5");
      c.append(s, el("p", r.text), el("strong", r.name), el("p", [r.service, r.area, r.date].filter(Boolean).join(", ")));
      return c;
    }));
  }
  if (PROJECTS.length) proj.replaceChildren(...PROJECTS.map(p => {
    const c = el("article", "", "card"), ba = el("div", "", "ba");
    [["before", "Before"], ["after", "After"]].forEach(([k, label]) => {
      const f = el("figure"), i = el("img"); i.src = p[k]; i.alt = p.title + ", " + label.toLowerCase(); i.loading = "lazy";
      f.append(i, el("figcaption", label)); ba.append(f);
    });
    c.append(ba, el("h3", p.title), el("p", p.text), el("p", p.area));
    return c;
  }));
  const form = document.getElementById("rform");
  form.onsubmit = e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const msg = ["*KASTHIVO - customer review*", "Name: " + d.name, "Area: " + d.area, "Service: " + d.service, "Rating: " + d.rating + "/5", "Feedback: " + d.text, "I agree to publish this with my name and area."].join("\n");
    const url = "https://wa.me/917031245975?text=" + encodeURIComponent(msg);
    const s = document.getElementById("rstatus");
    s.innerHTML = 'Tap "Send" in WhatsApp. Did not open? <a target="_blank" rel="noopener">Tap here</a>';
    s.querySelector("a").href = url;
    window.open(url, "_blank");
  };
})();
