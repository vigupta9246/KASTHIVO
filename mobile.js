(() => {
  const scriptSrc = document.currentScript ? document.currentScript.getAttribute("src") : "";
  const root = scriptSrc.replace(/mobile\.js.*$/, "");
  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "917031245975";

  // Accessible mobile drawer toggle
  const nav = document.querySelector("header nav");
  if (nav) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "menu";
    btn.textContent = "Menu";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "Toggle navigation menu");
    const set = open => {
      nav.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "Close" : "Menu";
    };
    btn.onclick = () => set(!nav.classList.contains("open"));
    nav.prepend(btn);
    nav.addEventListener("click", e => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") set(false); });
  }

  // Context-aware WhatsApp message for sticky mobile action bar
  const path = location.pathname;
  const h1 = document.querySelector("h1");
  let waMsg = "Hello KASTHIVO, I need furniture repair in Delhi NCR.";
  let bookTarget = root + "index.html#book";
  if (path.includes("repair-") || (h1 && /repair|polishing|restoration|foam replacement/i.test(h1.textContent) && !path.endsWith("/index.html") && path !== "/")) {
    const pageTitle = h1 ? h1.textContent.trim().replace(/\s+/g, " ") : "furniture repair";
    waMsg = "Hello KASTHIVO, I need help with " + pageTitle + ".";
  }
  const book = document.getElementById("book");
  if (book && book.tagName === "SECTION") {
    bookTarget = "#book";
  } else {
    const slugMatch = path.match(/\/([a-z-]+)\/?$/);
    const serviceSlugs = [
      "sofa-repair", "bed-repair", "furniture-polishing", "wardrobe-repair",
      "chair-repair", "wooden-furniture-repair", "modular-furniture-repair",
      "furniture-restoration", "recliner-repair", "foam-replacement", "office-chair-repair"
    ];
    if (slugMatch && serviceSlugs.includes(slugMatch[1])) {
      bookTarget = root + "index.html?service=" + slugMatch[1] + "#book";
    }
  }

  const bar = document.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Quick actions");

  const callA = document.createElement("a");
  callA.href = "tel:+" + PHONE;
  callA.textContent = "Call";
  callA.onclick = () => window.KV_TRACK && window.KV_TRACK("call_click", { source: "mobile_bar" });

  const waA = document.createElement("a");
  waA.href = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(waMsg);
  waA.target = "_blank";
  waA.rel = "noopener noreferrer";
  waA.textContent = "WhatsApp";
  waA.onclick = () => window.KV_TRACK && window.KV_TRACK("whatsapp_click", { source: "mobile_bar" });

  const bookA = document.createElement("a");
  bookA.href = bookTarget;
  bookA.textContent = "Book repair";

  bar.append(callA, waA, bookA);
  document.body.append(bar);

  if (book && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      bar.hidden = entry.isIntersecting;
    }).observe(book);
  }
})();
