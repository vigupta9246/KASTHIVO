(() => {
  // 1. Crisp furniture line icons on #services cards (always visible — fixes broken mobile stroke draw)
  const ART = {
    Sofa: "M18 46V28q0-10 10-10h64q10 0 10 10v18 M8 42q10 0 10 10v4h84v-4q0-10 10-10v26H8V42 M60 20v36 M16 68v8 M104 68v8",
    Fabric: "M30 16h50q10 0 10 10v44H30z M30 16q-12 0-12 12t12 12 M44 30l32 26 M76 30L44 56",
    Chair: "M40 8h40v36H40z M34 44h52v10H34z M40 54v24 M80 54v24 M54 8v36 M66 8v36",
    Bed: "M10 76V18 M10 44h100v32 M10 62h100 M18 44v-8q0-6 6-6h20q6 0 6 6v8",
    Table: "M10 28h100v10H10z M20 38v40 M100 38v40 M20 60h80",
    Wardrobe: "M28 8h64v66H28z M60 8v66 M52 36v10 M68 36v10 M34 74v6 M86 74v6"
  };
  document.querySelectorAll("#services .card").forEach(c => {
    const ph = c.querySelector(".ph");
    if (!ph || ph.querySelector("svg.art") || ph.querySelector("img")) return;
    const key = Object.keys(ART).find(k => ph.textContent.trim().startsWith(k));
    if (!key) return;
    ph.classList.add("has-art");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "art");
    svg.setAttribute("viewBox", "0 0 120 84");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ART[key]);
    svg.append(path);
    ph.prepend(svg);
  });

  // 2. Interactive Before/After drag slider
  document.querySelectorAll(".ba-slider").forEach(slider => {
    const range = slider.querySelector('input[type="range"]');
    if (!range) return;
    const update = () => slider.style.setProperty("--pos", range.value + "%");
    range.addEventListener("input", update);
    update();
  });

  // 3. Lightweight Lightbox for work.html gallery
  const triggers = [...document.querySelectorAll(".gallery .gimg")];
  if (triggers.length) {
    const lb = document.createElement("div");
    lb.className = "lightbox";
    lb.hidden = true;
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-label", "Image preview");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lb-close";
    closeBtn.setAttribute("aria-label", "Close preview");
    closeBtn.textContent = "×";

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "lb-nav prev";
    prevBtn.setAttribute("aria-label", "Previous image");
    prevBtn.textContent = "‹";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "lb-nav next";
    nextBtn.setAttribute("aria-label", "Next image");
    nextBtn.textContent = "›";

    const img = document.createElement("img");
    const cap = document.createElement("p");
    const inner = document.createElement("div");
    inner.append(img, cap);
    lb.append(closeBtn, prevBtn, inner, nextBtn);
    document.body.append(lb);

    let idx = 0;
    const show = i => {
      idx = (i + triggers.length) % triggers.length;
      const t = triggers[idx];
      img.src = t.dataset.full || t.querySelector("img").src;
      img.alt = t.querySelector("img").alt || "";
      cap.textContent = t.dataset.caption || img.alt;
      lb.hidden = false;
      closeBtn.focus();
    };
    const close = () => { lb.hidden = true; triggers[idx].focus(); };

    triggers.forEach((t, i) => t.addEventListener("click", () => show(i)));
    closeBtn.addEventListener("click", close);
    prevBtn.addEventListener("click", () => show(idx - 1));
    nextBtn.addEventListener("click", () => show(idx + 1));
    lb.addEventListener("click", e => { if (e.target === lb) close(); });
    document.addEventListener("keydown", e => {
      if (lb.hidden) return;
      if (e.key === "Escape") close();
      if (e.key === "ArrowLeft") show(idx - 1);
      if (e.key === "ArrowRight") show(idx + 1);
    });
  }

  // 4. Instant FAQ keyword filter on faq.html
  const faqInput = document.getElementById("faq-search");
  if (faqInput) {
    const items = [...document.querySelectorAll("main details")];
    const groups = [...document.querySelectorAll(".faq-group")];
    const empty = document.getElementById("faq-empty");
    faqInput.addEventListener("input", () => {
      const q = faqInput.value.trim().toLowerCase();
      let visible = 0;
      items.forEach(d => {
        const hit = !q || d.textContent.toLowerCase().includes(q);
        d.hidden = !hit;
        if (hit) visible++;
      });
      groups.forEach(g => {
        g.hidden = !g.querySelector("details:not([hidden])");
      });
      if (empty) empty.hidden = visible > 0;
    });
  }

  // 5. Quick Estimate Calculator on pricing.html (uses only real published starting rates)
  const calc = document.getElementById("estimator");
  if (calc) {
    const RATES = {
      "sofa-repair": { label: "Sofa repair", slug: "sofa-repair", base: 949, unit: "sofa / section", note: "onwards" },
      "sofa-fabric": { label: "Sofa fabric or leather change", slug: "sofa-repair", base: 3325, unit: "sofa", note: "onwards (excl. fabric cost)" },
      "foam": { label: "Cushion & foam replacement", slug: "foam-replacement", base: 760, unit: "cushion", note: "per cushion approx." },
      "chair": { label: "Chair repair", slug: "chair-repair", base: 474, unit: "chair", note: "onwards" },
      "bed": { label: "Bed repair", slug: "bed-repair", base: 1139, unit: "bed", note: "onwards" },
      "table": { label: "Table repair & polish", slug: "furniture-polishing", base: 854, unit: "table", note: "onwards" },
      "wood": { label: "Wooden furniture repair", slug: "wooden-furniture-repair", base: 1140, unit: "item", note: "onwards" },
      "polish": { label: "Furniture polishing & restoration", slug: "furniture-restoration", base: 1424, unit: "item", note: "onwards" },
      "wardrobe": { label: "Wardrobe & modular repair", slug: "wardrobe-repair", base: 664, unit: "unit", note: "onwards" },
      "recliner": { label: "Recliner repair", slug: "recliner-repair", base: 1425, unit: "seat", note: "onwards" },
      "office-chair": { label: "Office chair repair", slug: "office-chair-repair", base: 0, unit: "chair", note: "custom quote" }
    };

    const svcEl = document.getElementById("calc-service");
    const qtyEl = document.getElementById("calc-qty");
    const areaEl = document.getElementById("calc-area");
    const amtEl = document.getElementById("calc-amount");
    const noteEl = document.getElementById("calc-note");
    const waEl = document.getElementById("calc-wa");
    const bookEl = document.getElementById("calc-book");
    const PHONE = (window.KV_CONFIG && window.KV_CONFIG.phone) || "917031245975";

    const updateCalc = () => {
      const item = RATES[svcEl.value] || RATES["sofa-repair"];
      const qty = Math.max(1, Math.min(20, parseInt(qtyEl.value, 10) || 1));
      const area = (areaEl.value || "Delhi NCR").trim();
      if (item.base > 0) {
        const total = item.base * qty;
        amtEl.textContent = "₹" + total.toLocaleString("en-IN") + "+";
        noteEl.textContent = "Indicative starting rate for " + qty + " " + item.unit + (qty > 1 ? "s" : "") + " (" + item.note + "). Final quote agreed after photo or home inspection.";
      } else {
        amtEl.textContent = "Get custom quote";
        noteEl.textContent = "Depends on gas lift, base, wheels, or mechanism issue. Send a photo on WhatsApp for a fast estimate.";
      }
      const msg = [
        "Hello KASTHIVO, I used the price estimator:",
        "Service: " + item.label,
        "Quantity: " + qty + " " + item.unit + (qty > 1 ? "s" : ""),
        "Area: " + area,
        item.base > 0 ? "Shown starting rate: ₹" + (item.base * qty).toLocaleString("en-IN") + "+" : "Requesting custom quote"
      ].join("\n");
      waEl.href = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);
      bookEl.href = "index.html?service=" + item.slug + "#book";
      if (window.KV_TRACK) window.KV_TRACK("calculator_used", { service: item.slug, qty });
    };

    [svcEl, qtyEl, areaEl].forEach(el => el && el.addEventListener("input", updateCalc));
    [svcEl, areaEl].forEach(el => el && el.addEventListener("change", updateCalc));
    updateCalc();
  }

  // 6. Subtle rest-safe scroll reveals (once-only, zero scroll hijacking)
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const revEls = !reduce && "IntersectionObserver" in window
    ? [...document.querySelectorAll(".svc-card, .proof-item, .ed-step, .trust-bar-item")]
    : [];
  if (revEls.length) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        en.target.classList.add("in-view");
        io.unobserve(en.target);
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -24px 0px" });
    revEls.forEach((el, i) => {
      el.style.setProperty("--rd", (i % 4) * 50 + "ms");
      el.classList.add("fade-up");
      io.observe(el);
    });
    setTimeout(() => {
      revEls.forEach(el => {
        if (el.getBoundingClientRect().top < window.innerHeight * 1.15) el.classList.add("in-view");
      });
    }, 650);
  }
})();
