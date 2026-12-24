(() => {
  const f = document.getElementById("iform");
  if (!f) return;
  f.phone.oninput = () => {
    let v = f.phone.value.replace(/\D/g, "");
    if (v.length > 10) v = v.replace(/^(91|0)/, "").slice(0, 10);
    f.phone.value = v;
  };
  f.onsubmit = e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    d.type = "inquiry"; d.id = KV_ID("KQ");
    if (KV_SHEET_URL) fetch(KV_SHEET_URL, { method: "POST", mode: "no-cors", keepalive: true, body: new URLSearchParams(d) }).catch(() => {});
    const url = "https://wa.me/917031245975?text=" + encodeURIComponent(["*KASTHIVO - free estimate request*", "Ref: " + d.id, "Name: " + d.name, "Mobile: " + d.phone, "Problem: " + d.problem].join("\n"));
    const s = document.getElementById("istatus");
    s.innerHTML = 'Your reference is <b></b>. Tap "Send" in WhatsApp and attach a photo. Did not open? <a target="_blank" rel="noopener">Tap here</a>';
    s.querySelector("b").textContent = d.id;
    s.querySelector("a").href = url;
    window.open(url, "_blank");
  };
})();
