(() => {
  const f = document.getElementById("iform");
  if (!f) return;
  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "917031245975";
  const SHEET_URL = window.KV_SHEET_URL || cfg.sheetUrl || "";

  f.phone.maxLength = 10;
  f.phone.oninput = () => {
    let v = f.phone.value.replace(/\D/g, "");
    if (v.length > 10) v = v.replace(/^(91|0)+/, "").slice(0, 10);
    f.phone.value = v;
  };

  f.onsubmit = e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    if (d.website) return; // honeypot

    d.type = "inquiry";
    d.id = window.KV_ID ? window.KV_ID("KQ") : "KQ-" + Date.now();

    if (SHEET_URL) {
      fetch(SHEET_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: true,
        body: new URLSearchParams(d)
      }).catch(() => {});
    }

    const msg = [
      "*KASTHIVO - free estimate request*",
      "Ref: " + d.id,
      "Name: " + d.name,
      "Mobile: " + d.phone,
      "Problem: " + d.problem
    ].join("\n");
    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);

    if (window.KV_TRACK) window.KV_TRACK("estimate_submit", { ref: d.id });
    if (window.KV_SHOW_STATUS) {
      window.KV_SHOW_STATUS(document.getElementById("istatus"), {
        id: d.id,
        title: "Estimate request ready!",
        detail: 'Tap "Send" in WhatsApp and attach a clear photo of the furniture.',
        waUrl: url
      });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
