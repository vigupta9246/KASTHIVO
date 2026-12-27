(() => {
  const el = (t, text, cls) => {
    const e = document.createElement(t);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const stars = n => "★".repeat(n) + "☆".repeat(5 - n);
  const list = document.getElementById("reviews");
  const proj = document.getElementById("projects");
  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "917031245975";

  if (list && typeof REVIEWS !== "undefined" && REVIEWS.length) {
    const avg = REVIEWS.reduce((a, r) => a + r.rating, 0) / REVIEWS.length;
    const summary = document.getElementById("summary");
    if (summary) {
      summary.textContent = avg.toFixed(1) + " out of 5, from " + REVIEWS.length + (REVIEWS.length > 1 ? " reviews" : " review");
    }
    list.replaceChildren(...[...REVIEWS].sort((a, b) => b.date.localeCompare(a.date)).map(r => {
      const c = el("article", "", "card");
      const s = el("p", stars(r.rating), "stars");
      s.setAttribute("aria-label", r.rating + " out of 5");
      c.append(s, el("p", r.text), el("strong", r.name), el("p", [r.service, r.area, r.date].filter(Boolean).join(", ")));
      return c;
    }));

    // Auto-inject real AggregateRating JSON-LD only when verified reviews exist (never fake ratings!)
    if (!document.getElementById("kv-rating-ld")) {
      const ld = document.createElement("script");
      ld.id = "kv-rating-ld";
      ld.type = "application/ld+json";
      ld.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "HomeAndConstructionBusiness",
        "@id": "https://vigupta9246.github.io/KASTHIVO/#business",
        "name": "KASTHIVO",
        "aggregateRating": {
          "@type": "AggregateRating",
          "ratingValue": Number(avg.toFixed(1)),
          "reviewCount": REVIEWS.length,
          "bestRating": 5,
          "worstRating": 1
        }
      });
      document.head.append(ld);
    }
  }

  if (proj && typeof PROJECTS !== "undefined" && PROJECTS.length) {
    proj.replaceChildren(...PROJECTS.map(p => {
      const c = el("article", "", "card");
      const ba = el("div", "", "ba");
      [["before", "Before"], ["after", "After"]].forEach(([k, label]) => {
        const f = el("figure");
        const i = el("img");
        i.src = p[k];
        i.alt = p.title + ", " + label.toLowerCase();
        i.loading = "lazy";
        f.append(i, el("figcaption", label));
        ba.append(f);
      });
      c.append(ba, el("h3", p.title), el("p", p.text), el("p", p.area));
      return c;
    }));
  }

  const form = document.getElementById("rform");
  if (!form) return;
  form.onsubmit = e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const msg = [
      "*KASTHIVO - customer review*",
      "Name: " + d.name,
      "Area: " + d.area,
      "Service: " + d.service,
      "Rating: " + d.rating + "/5",
      "Feedback: " + d.text,
      "I agree to publish this with my name and area."
    ].join("\n");
    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);
    if (window.KV_TRACK) window.KV_TRACK("review_submit", { rating: Number(d.rating), service: d.service });
    if (window.KV_SHOW_STATUS) {
      window.KV_SHOW_STATUS(document.getElementById("rstatus"), {
        title: "Review ready!",
        detail: 'Tap "Send" in WhatsApp to share your feedback with our team.',
        waUrl: url
      });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
