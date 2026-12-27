// B2B / Corporate / AMC / GST bulk enquiry form handler for corporate.html.
(() => {
  const f = document.getElementById("bform");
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
    if (d.website) return;

    const id = window.KV_ID ? window.KV_ID("KB") : "KB-" + Date.now();
    const summary = [
      d.company ? "Company: " + d.company : "",
      d.gstin ? "GSTIN: " + d.gstin : "",
      d.qty ? "Items count: " + d.qty : "",
      d.plan ? "Requirement: " + d.plan : "",
      d.problem
    ].filter(Boolean).join(" | ");

    const payload = {
      type: "corporate",
      id,
      name: d.name + (d.company ? " (" + d.company + ")" : ""),
      phone: d.phone,
      service: "Corporate / B2B: " + (d.plan || "Bulk Repair"),
      area: d.area || "Delhi NCR",
      address: d.gstin ? "GSTIN: " + d.gstin : "",
      problem: summary,
      customer_email: d.customer_email || ""
    };

    if (SHEET_URL) {
      fetch(SHEET_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }

    const msg = [
      "*KASTHIVO - Corporate / AMC enquiry*",
      "Ref: " + id,
      "Contact: " + d.name,
      "Company: " + (d.company || "-"),
      "Mobile: " + d.phone,
      d.customer_email ? "Email: " + d.customer_email : "",
      d.gstin ? "GSTIN: " + d.gstin : "",
      "Requirement: " + (d.plan || "Bulk furniture repair"),
      "Approx items: " + (d.qty || "-"),
      "Area: " + (d.area || "Delhi NCR"),
      "Details: " + d.problem
    ].filter(Boolean).join("\n");

    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);
    if (window.KV_TRACK) window.KV_TRACK("corporate_enquiry_submit", { ref: id, plan: d.plan || "" });
    if (window.KV_SHOW_STATUS) {
      window.KV_SHOW_STATUS(document.getElementById("bstatus"), {
        id,
        title: "Corporate enquiry ready!",
        detail: 'Tap "Send" in WhatsApp to share your bulk/AMC requirement with our team.',
        waUrl: url
      });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
