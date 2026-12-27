// KASTHIVO single source of truth configuration.
// Update phone, Google Apps Script URL, email, social links, or GA4 ID in this ONE file.
window.KV_CONFIG = {
  phone: "917031245975",
  phoneDisplay: "+91 70312 45975",
  sheetUrl: "https://script.google.com/macros/s/AKfycbwLimtRNho041cAdB9oTFYEqPmeHUj1t4NYzPoqb9aiR6Nh7mMhi_kfdyHAPMZqI8Hm/exec", // Paste deployed Google Apps Script Web App URL here
  email: "",    // Optional business email (shown in footer/contact when set)
  hours: "10 AM – 7 PM (Daily visits across Delhi NCR)",
  gaId: "",     // Optional GA4 Measurement ID, e.g. "G-XXXXXXXXXX"
  social: {
    instagram: "",
    facebook: "",
    youtube: ""
  }
};

// Backward-compatible globals used across existing scripts
window.KV_SHEET_URL = window.KV_CONFIG.sheetUrl;
window.KV_ID = prefix => {
  const ist = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(2).replace(/-/g, "");
  return prefix + "-" + ist + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
};

// Lightweight conversion event helper (no external calls unless gaId is configured)
window.KV_TRACK = (eventName, params = {}) => {
  window.dataLayer = window.dataLayer || [];
  const payload = Object.assign({ event: eventName, page_path: location.pathname }, params);
  window.dataLayer.push(payload);
  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, payload);
  }
};

// Safe confirmation card builder (no innerHTML interpolation of user/dynamic data)
window.KV_SHOW_STATUS = (el, { id, title, detail, waUrl, warn = false, shareFiles = [], shareText = "" }) => {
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

  if (waUrl) {
    const p = document.createElement("p");
    p.textContent = 'Did WhatsApp not open automatically? ';
    const a = document.createElement("a");
    a.href = waUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "Open WhatsApp now";
    a.onclick = () => window.KV_TRACK("whatsapp_fallback_click", { ref: id || "" });
    p.append(a);
    card.append(p);
  }

  el.append(card);
};

// Optional GA4 loader (only runs when gaId is filled in above)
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

// Hydrate shared phone, WhatsApp, email, and social links on every page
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
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrate);
  } else {
    hydrate();
  }
})();
