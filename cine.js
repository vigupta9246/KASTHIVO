// KASTHIVO Cinematic Scroll & Editorial Motion Engine
// Pure vanilla JS, zero dependencies, zero innerHTML, 100% reversible & reduced-motion safe.
(() => {
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

  // 1. Word-by-word scroll-fill Manifesto (Orvante Agency signature)
  const manifestoEl = document.querySelector(".ms-manifesto");
  const manifestoWords = [];
  if (manifestoEl) {
    const p = manifestoEl.querySelector(".ms-statement");
    if (p) {
      const raw = p.textContent.trim().split(/\s+/);
      p.textContent = "";
      raw.forEach((word, i) => {
        const sp = document.createElement("span");
        sp.className = "ms-w";
        sp.textContent = word;
        p.append(sp);
        if (i < raw.length - 1) p.append(document.createTextNode(" "));
        manifestoWords.push(sp);
      });
    }
  }

  // 2. Sticky Scroll-Story Engine (Haulpoint / Stone Mill signature)
  const story = document.querySelector(".cine-story");
  const stage = story ? story.querySelector(".cine-stage") : null;
  const frames = story ? [...story.querySelectorAll(".cine-frame")] : [];
  const caps = story ? [...story.querySelectorAll(".cine-cap")] : [];
  const ghost = story ? story.querySelector(".cine-ghost") : null;
  const stepEl = story ? story.querySelector(".cine-step-num") : null;
  const pctEl = story ? story.querySelector(".cine-pct") : null;
  const barFill = story ? story.querySelector(".cine-bar-fill") : null;
  const dots = story ? [...story.querySelectorAll(".cine-dots button")] : [];

  // 3. Horizontal Services Sweep Rail (Haulpoint card highlight sweep)
  const railSection = document.querySelector(".cine-rail-sec");
  const railTrack = railSection ? railSection.querySelector(".cine-rail") : null;
  const railCards = railTrack ? [...railTrack.querySelectorAll(".cine-rcard")] : [];

  // If reduced motion or no JS animations desired, reveal everything cleanly
  if (reduced) {
    manifestoWords.forEach(w => w.style.setProperty("--fill", "1"));
    frames.forEach((f, i) => f.classList.toggle("is-active", i === frames.length - 1));
    caps.forEach((c, i) => c.classList.toggle("is-active", i === 0));
    railCards.forEach(c => c.style.setProperty("--s", "150%"));
    document.documentElement.classList.add("cine-reduced");
    return;
  }

  // 4. Rest-safe Editorial Reveals (IntersectionObserver, once only)
  const revealTargets = [...document.querySelectorAll("#services .card, .steps li, #work .ba-slider, #areas .chips a, #faq details")];
  if ("IntersectionObserver" in window && revealTargets.length) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        en.target.classList.add("rv-in");
        io.unobserve(en.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -30px 0px" });
    revealTargets.forEach((el, idx) => {
      el.style.setProperty("--d", (idx % 6) * 55 + "ms");
      el.classList.add("rv-prep");
      io.observe(el);
    });
    // Hard safety net: ensure nothing stays hidden after scroll/timeout
    setTimeout(() => {
      revealTargets.forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 1.1) el.classList.add("rv-in");
      });
    }, 900);
  }

  // Map scroll progress [0..1] to continuous scene index with flat reading plateaus
  const sceneCurve = p => {
    const n = frames.length;
    if (n <= 1) return 0;
    // Slight hold at start and end so readers absorb Scene 01 and Scene 04 CTAs
    const eased = clamp((p - 0.04) / 0.88);
    const seg = eased * (n - 1);
    const i = Math.floor(seg);
    const f = seg - i;
    // Smoothstep plateau inside each segment
    const sf = f < 0.25 ? 0 : f > 0.75 ? 1 : (f - 0.25) / 0.5;
    const smooth = sf * sf * (3 - 2 * sf);
    return Math.min(n - 1, i + smooth);
  };

  // Allow clicking stage dots to jump smoothly to that scene
  dots.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      if (!story) return;
      const top = story.offsetTop;
      const maxScroll = Math.max(1, story.offsetHeight - window.innerHeight);
      const targetP = frames.length > 1 ? 0.04 + (idx / (frames.length - 1)) * 0.88 : 0;
      window.scrollTo({ top: top + targetP * maxScroll, behavior: "smooth" });
    });
  });

  // Hero subtle parallax drift
  const heroSlide = document.querySelector(".hero-slide");

  let curStory = 0;
  let lastY = window.scrollY;
  let ticking = false;
  let rafId = 0;
  let lastTs = performance.now();

  function frame(ts) {
    const dt = Math.min(64, Math.max(1, ts - lastTs));
    lastTs = ts;
    const sy = window.scrollY;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    let keepGoing = false;

    // A. Subtle hero photo depth drift (desktop only)
    if (heroSlide && vw >= 900) {
      const hp = clamp(sy / Math.max(1, vh));
      heroSlide.style.transform = `translate3d(0, ${(hp * 22).toFixed(1)}px, 0)`;
    } else if (heroSlide) {
      heroSlide.style.transform = "";
    }

    // B. Orvante word-by-word scroll-fill Manifesto
    if (manifestoEl && manifestoWords.length) {
      const r = manifestoEl.getBoundingClientRect();
      // Start filling as top enters 82% viewport; finish when bottom hits 58% viewport
      const start = vh * 0.82;
      const end = vh * 0.22;
      const p = clamp((start - r.top) / Math.max(1, start - end + r.height * 0.45));
      const total = manifestoWords.length;
      const lead = p * (total + 3);
      for (let i = 0; i < total; i++) {
        const wFill = clamp((lead - i) / 3);
        manifestoWords[i].style.setProperty("--fill", wFill.toFixed(3));
      }
    }

    // C. Sticky Cinematic Scroll Story
    if (story && stage && frames.length) {
      const sr = story.getBoundingClientRect();
      const maxScroll = Math.max(1, sr.height - vh);
      const goal = clamp(-sr.top / maxScroll);
      const k = 1 - Math.exp(-dt / 110);
      curStory += (goal - curStory) * k;
      if (Math.abs(goal - curStory) > 0.0008) keepGoing = true;

      const sPos = sceneCurve(curStory);
      const activeIdx = Math.round(sPos);

      frames.forEach((f, i) => {
        const dist = Math.abs(sPos - i);
        const op = i === 0 && sPos < 0.02 ? 1 : clamp(1 - Math.max(0, dist - 0.15) / 0.72);
        const sc = 1.0 + (sPos - i) * 0.035;
        f.style.opacity = op.toFixed(3);
        f.style.transform = `scale(${Math.max(0.98, Math.min(1.08, sc)).toFixed(4)})`;
        f.classList.toggle("is-active", i === activeIdx);
      });

      caps.forEach((c, i) => {
        const dist = Math.abs(sPos - i);
        const vis = clamp(1 - dist / 0.48);
        const ty = (i - sPos) * 28;
        c.style.opacity = vis.toFixed(3);
        c.style.transform = `translate3d(0, ${ty.toFixed(1)}px, 0)`;
        c.style.pointerEvents = vis > 0.5 ? "auto" : "none";
        c.classList.toggle("is-active", i === activeIdx);
      });

      if (ghost) {
        const gx = 16 - curStory * 48;
        ghost.style.transform = `translate3d(${gx.toFixed(2)}%, -50%, 0)`;
      }
      if (stepEl) stepEl.textContent = `0${activeIdx + 1} / 0${frames.length}`;
      if (pctEl) pctEl.textContent = `${Math.round(curStory * 100)}%`;
      if (barFill) barFill.style.transform = `scaleX(${curStory.toFixed(4)})`;
      dots.forEach((d, i) => {
        const on = i === activeIdx;
        d.classList.toggle("active", on);
        d.setAttribute("aria-current", on ? "true" : "false");
      });
    }

    // D. Horizontal Services Sweep Rail (desktop scroll-driven; touch-scroll on mobile)
    if (railSection && railTrack && railCards.length) {
      if (vw >= 900) {
        const rr = railSection.getBoundingClientRect();
        const padX = Math.max(16, (vw - 1120) / 2);
        const maxTrack = Math.max(0, railTrack.scrollWidth - (vw - padX * 2));
        const rp = clamp((vh * 0.9 - rr.top) / Math.max(1, vh * 0.62));
        const tx = -rp * maxTrack;
        railTrack.style.transform = `translate3d(${tx.toFixed(1)}px, 0, 0)`;
        railCards.forEach(c => {
          const cr = c.getBoundingClientRect();
          const s = clamp((0.98 - cr.left / vw) / 0.34, -0.35, 1.55) * 100;
          c.style.setProperty("--s", `${s.toFixed(1)}%`);
        });
      } else {
        railTrack.style.transform = "";
        railCards.forEach(c => c.style.setProperty("--s", "145%"));
      }
    }

    lastY = sy;
    if (keepGoing) {
      rafId = requestAnimationFrame(frame);
    } else {
      ticking = false;
    }
  }

  function kick() {
    if (!ticking) {
      ticking = true;
      lastTs = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  }

  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", kick, { passive: true });
  // Ensure initial frame paints cleanly immediately
  kick();
})();
