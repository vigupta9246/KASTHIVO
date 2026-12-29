// KASTHIVO Customer Reviews — direct backend submission (Pending -> Admin Approval -> Public)
(() => {
  const el = (t, props = {}, ...kids) => {
    const e = document.createElement(t);
    if (typeof props === "string") e.textContent = props;
    else Object.assign(e, props);
    e.append(...kids.filter(Boolean));
    return e;
  };
  const stars = n => "★".repeat(n) + "☆".repeat(5 - n);
  const RATING_TEXT = { 1: "1 / 5 — Poor", 2: "2 / 5 — Fair", 3: "3 / 5 — Average", 4: "4 / 5 — Good", 5: "5 / 5 — Excellent" };
  const list = document.getElementById("reviews");
  const proj = document.getElementById("projects");
  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";

  function renderApprovedReviews(items) {
    if (!list || !items.length) return;
    const avg = items.reduce((a, r) => a + (Number(r.rating) || 5), 0) / items.length;
    const summary = document.getElementById("summary");
    if (summary) {
      summary.textContent = `${avg.toFixed(1)} out of 5, from ${items.length} verified ${items.length > 1 ? "reviews" : "review"}`;
    }
    list.replaceChildren(...[...items].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).map(r => {
      const s = el("p", { className: "stars", textContent: stars(Math.max(1, Math.min(5, Number(r.rating) || 5))) });
      s.setAttribute("aria-label", `${r.rating} out of 5`);
      const badge = r.verified ? el("span", { className: "rv-verified", textContent: "✓ Verified Booking" }) : null;
      return el("article", { className: "card" },
        el("div", { className: "rv-card-top" }, s, badge),
        el("p", { textContent: r.text }),
        el("strong", { textContent: r.name }),
        el("p", { className: "rv-meta", textContent: [r.service, r.area, r.date].filter(Boolean).join(" · ") })
      );
    }));

    // Auto-inject real AggregateRating JSON-LD only for real approved reviews
    let ld = document.getElementById("kv-rating-ld");
    if (!ld) {
      ld = document.createElement("script");
      ld.id = "kv-rating-ld";
      ld.type = "application/ld+json";
      document.head.append(ld);
    }
    ld.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "HomeAndConstructionBusiness",
      "@id": "https://vigupta9246.github.io/KASTHIVO/#business",
      "name": "KASTHIVO",
      "aggregateRating": {
        "@type": "AggregateRating",
        "ratingValue": Number(avg.toFixed(1)),
        "reviewCount": items.length,
        "bestRating": 5,
        "worstRating": 1
      }
    }).replace(/</g, "\\u003c");
  }

  // Render static reviews first (if any), then merge live Admin-Approved reviews
  const staticList = (typeof REVIEWS !== "undefined" && Array.isArray(REVIEWS)) ? REVIEWS : [];
  if (staticList.length) renderApprovedReviews(staticList);

  if (URL_) {
    fetch(URL_, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "reviews_public" })
    }).then(r => r.json()).then(res => {
      if (res && res.ok && Array.isArray(res.reviews) && res.reviews.length) {
        renderApprovedReviews([...res.reviews, ...staticList]);
      }
    }).catch(() => {});
  }

  // Completed projects block
  if (proj && typeof PROJECTS !== "undefined" && PROJECTS.length) {
    proj.replaceChildren(...PROJECTS.map(p => {
      const ba = el("div", { className: "ba" }, ...[["before", "Before"], ["after", "After"]].map(([k, label]) =>
        el("figure", {},
          el("img", { src: p[k], alt: p.title + ", " + label.toLowerCase(), loading: "lazy" }),
          el("figcaption", { textContent: label })
        )
      ));
      return el("article", { className: "card" }, ba, el("h3", { textContent: p.title }), el("p", { textContent: p.text }), el("p", { textContent: p.area }));
    }));
  }

  // Direct Moderated Review Form
  const form = document.getElementById("rform");
  if (!form) return;

  // Prefill from personalized Admin review link (?booking=KV-...&service=...&area=...)
  const qs = new URLSearchParams(location.search);
  if (qs.get("booking")) form.booking_id.value = qs.get("booking").toUpperCase();
  if (qs.get("area")) form.area.value = qs.get("area");
  if (qs.get("name")) form.name.value = qs.get("name");
  if (qs.get("service")) {
    const target = qs.get("service").toLowerCase();
    const match = [...form.service.options].find(o => o.value.toLowerCase() === target || o.text.toLowerCase() === target);
    if (match) form.service.value = match.value;
  }

  // Interactive 5-Star Picker
  const ratingIn = document.getElementById("rRating");
  const starTxt = document.getElementById("starTxt");
  const starBtns = [...document.querySelectorAll("#starPicker button[data-star]")];
  const setRating = n => {
    ratingIn.value = String(n);
    starBtns.forEach(b => b.classList.toggle("on", Number(b.dataset.star) <= n));
    if (starTxt) starTxt.textContent = RATING_TEXT[n] || "Tap a star";
  };
  starBtns.forEach(b => {
    b.onclick = () => setRating(Number(b.dataset.star));
  });

  const out = document.getElementById("rstatus");
  const showMsg = (msg, isWarn = false, refId = "") => {
    if (!out) return;
    const card = el("div", { className: "status-card" + (isWarn ? " warn" : "") },
      refId && el("div", { className: "status-id" }, el("strong", { textContent: "Review Submitted!" }), el("code", { textContent: refId })),
      el("p", { textContent: msg })
    );
    out.replaceChildren(card);
  };

  form.onsubmit = async e => {
    e.preventDefault();
    const rating = Number(ratingIn.value) || 0;
    if (rating < 1 || rating > 5) {
      showMsg("Please tap a star rating (1 to 5 stars) before submitting.", true);
      return;
    }
    if (!URL_) {
      showMsg("Review submission backend is not connected yet. Please try again shortly.", true);
      return;
    }
    const btn = document.getElementById("rSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Submitting review...";
    if (out) out.textContent = "";

    try {
      const payload = {
        action: "review_submit",
        website: form.website ? form.website.value : "",
        name: form.name.value.trim(),
        area: form.area.value.trim(),
        service: form.service.value,
        booking_id: form.booking_id.value.trim().toUpperCase(),
        rating,
        text: form.text.value.trim(),
        consent: form.consent.checked ? "true" : "false"
      };
      const res = await (await fetch(URL_, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      })).json();
      if (res.error === "auth") {
        throw new Error("Review server update is pending deployment. Please ask the site admin to redeploy Apps Script.");
      }
      if (res.error) throw new Error(res.error);

      if (window.KV_TRACK) window.KV_TRACK("review_submitted", { rating, service: payload.service });
      showMsg(
        res.message || "Thank you! Your review has been submitted successfully and will appear on this page once approved by our team.",
        false,
        res.id || ""
      );
      form.reset();
      setRating(0);
      if (starTxt) starTxt.textContent = "Tap a star";
    } catch (err) {
      showMsg(err.message || "Could not submit review right now. Please try again.", true);
    }
    btn.disabled = false;
    btn.textContent = "Submit Review";
  };
})();
