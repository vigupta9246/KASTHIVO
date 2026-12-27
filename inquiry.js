(() => {
  const f = document.getElementById("iform");
  if (!f) return;
  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "917031245975";
  const SHEET_URL = window.KV_SHEET_URL || cfg.sheetUrl || "";

  const photosCtrl = window.KV_EXTRAS ? window.KV_EXTRAS.initPhotos(f.querySelector("[data-photo-uploader]")) : null;
  const locCtrl = window.KV_EXTRAS ? window.KV_EXTRAS.initLocation(f.querySelector("[data-loc-picker]")) : null;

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
    const loc = locCtrl ? locCtrl.getLocation() : null;
    if (loc) d.location_url = loc.url;
    const photoItems = photosCtrl ? photosCtrl.getItems() : [];
    const photoFiles = photosCtrl ? photosCtrl.getFiles() : [];

    if (SHEET_URL) {
      const payload = Object.assign({}, d, { photos: photoItems });
      fetch(SHEET_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: photoItems.length === 0,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }

    const msg = [
      "*KASTHIVO - free estimate request*",
      "Ref: " + d.id,
      "Name: " + d.name,
      "Mobile: " + d.phone,
      loc ? "Map pin: " + loc.url : "",
      "Problem: " + d.problem,
      photoFiles.length ? "Photos selected: " + photoFiles.length : ""
    ].filter(Boolean).join("\n");
    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);

    if (window.KV_TRACK) {
      window.KV_TRACK("estimate_submit", { ref: d.id, has_location: Boolean(loc), photo_count: photoFiles.length });
    }
    const detail = photoFiles.length
      ? (SHEET_URL
          ? 'Tap "Send" in WhatsApp. ' + photoFiles.length + ' photo(s) uploaded with your request.'
          : 'Tap "Send" in WhatsApp and attach your ' + photoFiles.length + ' photo(s) (or use the Share button below on mobile).')
      : 'Tap "Send" in WhatsApp and attach a clear photo of the furniture.';

    if (window.KV_SHOW_STATUS) {
      window.KV_SHOW_STATUS(document.getElementById("istatus"), {
        id: d.id,
        title: "Estimate request ready!",
        detail,
        waUrl: url,
        shareFiles: photoFiles,
        shareText: msg
      });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
