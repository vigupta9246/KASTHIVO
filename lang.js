// Lightweight English / Hinglish (Hindi) UI language toggle — preserves all original English HTML content.
(() => {
  const KEY = "kv_lang";
  const DICT_HI = {
    // Nav
    "Services": "Sevayein",
    "Prices": "Rates",
    "Areas": "Areas",
    "Our work": "Hamara Kaam",
    "Reviews": "Reviews",
    "FAQ": "Sawal-Jawab",
    "Contact": "Sampark",
    "Book repair": "Repair Book Karein",
    // Homepage hero & sections
    "Restore. Renew. Reimagine.": "Naya Look. Nayi Jaan.",
    "Giving Your Furniture a New Life.": "Aapke Purane Furniture Ko Nayi Zindagi.",
    "Book a repair": "Repair Book Karein",
    "Call us": "Call Karein",
    "Only want a price? Get a free estimate →": "Sirf rate janna hai? Free estimate lein →",
    "What we repair": "Hum Kya Repair Karte Hain",
    "See all services": "Saari sevayein dekhein",
    "How booking works": "Booking Kaise Kaam Karti Hai",
    "Before and after": "Pehle Aur Baad Mein",
    "See all our work": "Hamara poora kaam dekhein",
    "Customer reviews": "Customer Reviews",
    "Areas we serve across Delhi NCR": "Delhi NCR Mein Hamari Service",
    "Common questions": "Aam Sawal-Jawab",
    "Send booking on WhatsApp": "WhatsApp Par Booking Bhejein",
    "Use my current location": "Meri Current Location Lagayein",
    "Upload furniture photos (optional)": "Furniture Ki Photos Upload Karein (Optional)",
    "Tap to add photo or drag & drop": "Photo chunein ya yahan drop karein",
    "Try price estimator →": "Price calculator dekhein →",
    "View all service areas & guide →": "Saare areas aur guide dekhein →",
    "Get a free estimate →": "Free estimate lein →"
  };

  let cur = "en";
  try { cur = localStorage.getItem(KEY) === "hi" ? "hi" : "en"; } catch {}

  const apply = lang => {
    cur = lang;
    try { localStorage.setItem(KEY, lang); } catch {}
    document.documentElement.dataset.lang = lang;

    // Preserve original English text once on each matching element
    document.querySelectorAll("header nav a, main h2, main a, main button, .upload-label, .upload-drop strong").forEach(el => {
      if (el.children.length > 0) return;
      if (el.id === "lang-toggle") return;
      const orig = el.dataset.en || el.textContent.trim();
      if (!el.dataset.en && DICT_HI[orig]) {
        el.dataset.en = orig;
      }
      if (el.dataset.en && DICT_HI[el.dataset.en]) {
        el.textContent = lang === "hi" ? DICT_HI[el.dataset.en] : el.dataset.en;
      }
    });

    // Special hero h1 with <span class="kick"> eyebrow + headline text node
    const kick = document.querySelector(".hero h1 .kick");
    if (kick) {
      if (!kick.dataset.en) kick.dataset.en = kick.textContent.trim();
      kick.textContent = lang === "hi" ? "Delhi NCR mein home furniture repair service" : kick.dataset.en;
    }
    const h1 = document.querySelector("main h1");
    if (h1) {
      if (!h1.children.length) {
        const orig = h1.dataset.en || h1.textContent.trim();
        if (!h1.dataset.en && DICT_HI[orig]) h1.dataset.en = orig;
        if (h1.dataset.en && DICT_HI[h1.dataset.en]) h1.textContent = lang === "hi" ? DICT_HI[h1.dataset.en] : h1.dataset.en;
      } else {
        h1.childNodes.forEach(n => {
          if (n.nodeType === 3 && n.nodeValue.trim()) {
            const key = n._en || n.nodeValue.trim();
            if (!n._en && DICT_HI[key]) n._en = key;
            if (n._en && DICT_HI[n._en]) n.nodeValue = lang === "hi" ? DICT_HI[n._en] : n._en;
          }
        });
      }
    }

    // Special hero tag
    const tag = document.querySelector(".hero p.tag");
    if (tag) {
      if (!tag.dataset.en) tag.dataset.en = tag.textContent.trim();
      tag.textContent = lang === "hi" ? (DICT_HI[tag.dataset.en] || tag.dataset.en) : tag.dataset.en;
    }

    const btn = document.getElementById("lang-toggle");
    if (btn) {
      btn.textContent = lang === "hi" ? "EN" : "हिंदी";
      btn.setAttribute("aria-label", lang === "hi" ? "Switch language to English" : "Switch language to Hinglish");
    }
  };

  const mount = () => {
    const nav = document.querySelector("header nav");
    if (!nav || document.getElementById("lang-toggle")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "lang-toggle";
    btn.className = "lang-btn";
    btn.onclick = () => {
      apply(cur === "hi" ? "en" : "hi");
      if (window.KV_TRACK) window.KV_TRACK("language_toggle", { lang: cur });
    };
    nav.insertBefore(btn, nav.querySelector("a.btn") || null);
    apply(cur);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
