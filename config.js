// KASTHIVO single source of truth configuration.
// Update phone, Google Apps Script URL, email, social links, UPI, GA4/Clarity/Turnstile in this ONE file.
window.KV_CONFIG = {
  phone: "917031245975",
  phoneDisplay: "+91 70312 45975",
  sheetUrl: "https://script.google.com/macros/s/AKfycbwLimtRNho041cAdB9oTFYEqPmeHUj1t4NYzPoqb9aiR6Nh7mMhi_kfdyHAPMZqI8Hm/exec",
  email: "info@kasthivo.com",
  hours: "10 AM – 7 PM (Daily visits across Delhi NCR)",
  // Optional business trust badges (leave blank to keep default wording)
  warrantyNote: "Auto-activated 30–180 day digital warranty on every completed, paid repair",
  visitFeeNote: "",        // e.g. "Inspection fee adjusted in final repair bill"
  // Service-wise automatic workmanship warranty (starts on Completed Date once Paid)
  // Mirrors SERVICE_WARRANTY_DAYS in KASTHIVO-final-Code.gs
  warrantyDefaultDays: 30,
  warrantyPolicy: {
    "Sofa repair": { days: 90, label: "90 Days (3 Months)", covers: "Frame tightening, spring/webbing tension & stitching workmanship" },
    "Fabric and leather change": { days: 90, label: "90 Days (3 Months)", covers: "Stitching, tucking, fitting & upholstery workmanship (wear/stains excluded)" },
    "Foam replacement": { days: 180, label: "180 Days (6 Months)", covers: "Premature sagging of KASTHIVO-supplied high-density foam" },
    "Recliner repair": { days: 90, label: "90 Days (3 Months)", covers: "Cable, lever & repair workmanship (180 days on new KASTHIVO-supplied mechanism/motor)" },
    "Bed repair": { days: 90, label: "90 Days (3 Months)", covers: "Frame, slat, leg & joinery workmanship (180 days on new KASTHIVO-supplied hydraulic kit)" },
    "Chair repair": { days: 90, label: "90 Days (3 Months)", covers: "Structural wooden joints, regluing & reinforcement" },
    "Office chair repair": { days: 90, label: "90 Days (3 Months)", covers: "Base, castor & mechanism repair (180 days on new KASTHIVO-supplied gas lift)" },
    "Wardrobe and cabinet": { days: 60, label: "60 Days (2 Months)", covers: "Hinge alignment, drawer channels & sliding track adjustments" },
    "Modular furniture repair": { days: 60, label: "60 Days (2 Months)", covers: "Re-alignment, panel fitting & hardware repair workmanship" },
    "Furniture polishing": { days: 180, label: "180 Days (6 Months)", covers: "Polish peeling, bubbling & patchiness application defects (scratches/water excluded)" },
    "Table and wood polish": { days: 180, label: "180 Days (6 Months)", covers: "Polish peeling, bubbling & patchiness application defects (scratches/water excluded)" },
    "Wooden furniture repair": { days: 90, label: "90 Days (3 Months)", covers: "Joinery, crack filling & carpentry workmanship" },
    "Furniture restoration": { days: 180, label: "180 Days (6 Months)", covers: "Restored structural joints & finishing workmanship" },
    "Other damage / something else": { days: 30, label: "30 Days (1 Month)", covers: "General repair workmanship unless invoice states otherwise" }
  },
  // Optional payment & review links (stays hidden until filled in)
  upiId: "",               // e.g. "kasthivo@upi"
  upiName: "KASTHIVO",
  razorpayKeyId: "",       // Optional future online payment gateway key
  googleReviewsUrl: "",    // e.g. "https://g.page/r/XXXX/review"
  // Optional analytics & bot protection (zero external scripts load while blank)
  gaId: "",                // e.g. "G-XXXXXXXXXX"
  clarityId: "",           // e.g. Microsoft Clarity project ID
  metaPixelId: "",         // e.g. Meta Pixel ID
  turnstileSiteKey: "",    // Optional Cloudflare Turnstile site key
  // Optional custom domain (used in docs/sync script)
  siteUrl: "https://vigupta9246.github.io/KASTHIVO/",
  // Optional holiday / weekly-off preview (server enforces in Code.gs too)
  blockedDates: [],        // e.g. ["2027-01-26"]
  closedWeekdays: [],      // e.g. [0] for Sunday
  social: {
    instagram: "",
    facebook: "",
    youtube: ""
  }
};

// Backward-compatible globals used across existing scripts
window.KV_SHEET_URL = window.KV_CONFIG.sheetUrl;
window.KV_WARRANTY_FOR = service => {
  const pol = window.KV_CONFIG.warrantyPolicy || {};
  const key = String(service || "").trim().toLowerCase();
  if (!key) return { days: window.KV_CONFIG.warrantyDefaultDays || 30, label: "30 Days (1 Month)", covers: "General repair workmanship" };
  for (const [k, v] of Object.entries(pol)) {
    if (k.toLowerCase() === key) return v;
  }
  for (const [k, v] of Object.entries(pol)) {
    const kl = k.toLowerCase();
    if (key.includes(kl) || kl.includes(key)) return v;
  }
  if (/polish|melamine|\bpu\b|duco/.test(key)) return pol["Furniture polishing"];
  if (/foam/.test(key)) return pol["Foam replacement"];
  if (/restoration/.test(key)) return pol["Furniture restoration"];
  if (/wardrobe|cabinet|kitchen|shutter|hinge|drawer|sliding/.test(key)) return pol["Wardrobe and cabinet"];
  if (/modular/.test(key)) return pol["Modular furniture repair"];
  if (/fabric|leather|upholst/.test(key)) return pol["Fabric and leather change"];
  if (/recliner/.test(key)) return pol["Recliner repair"];
  if (/office\s*chair/.test(key)) return pol["Office chair repair"];
  if (/chair/.test(key)) return pol["Chair repair"];
  if (/bed|hydraulic/.test(key)) return pol["Bed repair"];
  if (/sofa|couch/.test(key)) return pol["Sofa repair"];
  if (/wood|table/.test(key)) return pol["Wooden furniture repair"];
  return { days: window.KV_CONFIG.warrantyDefaultDays || 30, label: "30 Days (1 Month)", covers: "General repair workmanship unless invoice states otherwise" };
};
window.KV_ID = prefix => {
  const ist = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(2).replace(/-/g, "");
  return prefix + "-" + ist + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
};

// Lightweight conversion event helper (no external calls unless gaId/metaPixelId configured)
window.KV_TRACK = (eventName, params = {}) => {
  window.dataLayer = window.dataLayer || [];
  const payload = Object.assign({ event: eventName, page_path: location.pathname }, params);
  window.dataLayer.push(payload);
  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, payload);
  }
  if (typeof window.fbq === "function") {
    try { window.fbq("trackCustom", eventName, payload); } catch {}
  }
};

// Safe confirmation card builder (no innerHTML interpolation of user/dynamic data)
window.KV_SHOW_STATUS = (el, { id, title, detail, waUrl, warn = false, shareFiles = [], shareText = "", trackLink = "" }) => {
  if (!el) return;
  el.textContent = "";
  const card = document.createElement("div");
  card.className = "status-card" + (warn ? " warn" : "");

  const heading = document.createElement("div");
  heading.className = "status-id";
  const label = document.createElement("strong");
  label.textContent = title || "Request ready";
  heading.append(label);

  if (id) {
    const code = document.createElement("code");
    code.textContent = id;
    heading.append(" Ref: ", code);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy-btn";
      btn.textContent = "Copy ID";
      btn.onclick = () => {
        navigator.clipboard.writeText(id).then(() => {
          btn.textContent = "Copied!";
          setTimeout(() => (btn.textContent = "Copy ID"), 2000);
        }).catch(() => {});
      };
      heading.append(btn);
    }
  }
  card.append(heading);

  if (detail) {
    const p = document.createElement("p");
    p.textContent = detail;
    card.append(p);
  }

  const canShareFiles = Array.isArray(shareFiles) && shareFiles.length > 0 && navigator.canShare && navigator.canShare({ files: shareFiles });
  if (canShareFiles) {
    const sbtn = document.createElement("button");
    sbtn.type = "button";
    sbtn.className = "btn wa sm";
    sbtn.textContent = "Share photo" + (shareFiles.length > 1 ? "s" : "") + " + details to WhatsApp";
    sbtn.onclick = () => {
      navigator.share({ files: shareFiles, text: shareText || "" }).catch(() => {});
      window.KV_TRACK("whatsapp_share_files", { ref: id || "", count: shareFiles.length });
    };
    card.append(sbtn);
  }

  if (waUrl || trackLink) {
    const actRow = document.createElement("div");
    actRow.className = "row";
    if (waUrl) {
      const a = document.createElement("a");
      a.className = "btn wa sm";
      a.href = waUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Open WhatsApp now";
      a.onclick = () => window.KV_TRACK("whatsapp_fallback_click", { ref: id || "" });
      actRow.append(a);
    }
    if (trackLink) {
      const ta = document.createElement("a");
      ta.className = "btn alt sm";
      ta.href = trackLink;
      ta.textContent = "Track / reschedule →";
      actRow.append(ta);
    }
    card.append(actRow);
  }

  el.append(card);
};

// Optional analytics loaders (only run when real IDs are set above)
if (window.KV_CONFIG.gaId) {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", window.KV_CONFIG.gaId);
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(window.KV_CONFIG.gaId);
  document.head.append(s);
}

if (window.KV_CONFIG.clarityId) {
  ((c, l, a, r, i, t, y) => {
    c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
    t = l.createElement(r); t.async = 1; t.src = "https://www.clarity.ms/tag/" + encodeURIComponent(i);
    y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
  })(window, document, "clarity", "script", window.KV_CONFIG.clarityId);
}

// Hydrate shared phone, WhatsApp, email, social links, trust notes, Google Reviews CTA, and PWA SW
(() => {
  const cfg = window.KV_CONFIG;
  const social = Object.assign({}, cfg.social);
  if (cfg.phone) social.whatsapp = "https://wa.me/" + cfg.phone;

  const hydrate = () => {
    document.querySelectorAll("[data-social]").forEach(a => {
      const url = social[a.dataset.social];
      if (url) {
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      } else {
        a.removeAttribute("href");
      }
    });

    if (cfg.phone) {
      document.querySelectorAll("[data-wa]").forEach(a => {
        if (!a.getAttribute("href") || a.getAttribute("href") === "#book" || a.getAttribute("href") === "https://wa.me/" + cfg.phone) {
          const msg = a.dataset.waMsg || "";
          a.href = "https://wa.me/" + cfg.phone + (msg ? "?text=" + encodeURIComponent(msg) : "");
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        }
        a.addEventListener("click", () => window.KV_TRACK("whatsapp_click", { source: a.dataset.waSrc || "link" }));
      });
      document.querySelectorAll("[data-call]").forEach(a => {
        a.href = "tel:+" + cfg.phone;
        a.addEventListener("click", () => window.KV_TRACK("call_click", { source: a.dataset.callSrc || "link" }));
      });
      document.querySelectorAll("[data-phone-text]").forEach(el => {
        el.textContent = cfg.phoneDisplay;
      });
    }

    document.querySelectorAll("[data-email-wrap]").forEach(el => {
      if (cfg.email) {
        const a = el.querySelector("a") || el;
        a.href = "mailto:" + cfg.email;
        a.textContent = cfg.email;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    });

    document.querySelectorAll("[data-google-reviews]").forEach(el => {
      if (cfg.googleReviewsUrl) {
        el.href = cfg.googleReviewsUrl;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    });

    document.querySelectorAll("[data-warranty-note]").forEach(el => {
      if (cfg.warrantyNote) { el.textContent = cfg.warrantyNote; el.hidden = false; }
    });
    document.querySelectorAll("[data-visit-fee-note]").forEach(el => {
      if (cfg.visitFeeNote) { el.textContent = cfg.visitFeeNote; el.hidden = false; }
    });

    // Register PWA Service Worker when served over HTTPS or localhost (skip on admin.html)
    if ("serviceWorker" in navigator && !location.pathname.endsWith("/admin.html") && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      const cfgScript = document.querySelector('script[src*="config.js"]');
      const base = cfgScript ? cfgScript.getAttribute("src").replace(/config\.js.*$/, "") : "";
      navigator.serviceWorker.register(base + "sw.js").catch(() => {});
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrate);
  } else {
    hydrate();
  }
})();
