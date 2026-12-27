(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call", "Archived"];
  const COLORS = {
    "New": "#a9561b", "Confirmed": "#6d3fa0", "In Progress": "#2563a8",
    "Completed": "#1f7a4a", "Cancelled": "#8b8178", "Slot clash - call": "#b3261e", "Archived": "#525252"
  };
  const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
  const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const money = n => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  let token = "", demo = false, tab = "bookings", data = { bookings: [], inquiries: [], staff: [] }, timer;
  try { token = sessionStorage.getItem("kv_admin") || ""; } catch {}
  const remember = t => { token = t; try { t ? sessionStorage.setItem("kv_admin", t) : sessionStorage.removeItem("kv_admin"); } catch {} };

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(Boolean));
    return n;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
    return n;
  };
  const say = t => $("msg").textContent = t;

  async function api(params) {
    if (demo) return demoApi(params);
    const r = await (await fetch(URL_, { method: "POST", body: new URLSearchParams({ ...params, token }) })).json();
    if (r.error === "auth") { show(false, "Session expired. Please log in again."); throw new Error("auth"); }
    if (r.error) throw new Error(r.error);
    return r;
  }

  function demoApi(p) {
    if (p.action === "list") return Promise.resolve(data);
    if (p.action === "update") {
      const r = data[p.sheet === "Inquiries" ? "inquiries" : "bookings"].find(x => x.id === p.id);
      if (r) {
        if (p.status) r.status = p.status;
        if (p.notes !== undefined) r.notes = p.notes;
        if (p.technician !== undefined) r.technician = p.technician;
        if (p.amount !== undefined) r.amount = p.amount;
        if (p.payment) r.payment = p.payment;
      }
    }
    if (p.action === "add") data.bookings.push({ ...p, status: "Confirmed", received: new Date().toISOString(), notes: "", technician: "", amount: "", payment: "Unpaid" });
    return Promise.resolve({ ok: true });
  }

  function demoData() {
    const mk = (id, status, name, service, date, time, area, problem, amount = "", payment = "Unpaid") =>
      ({ id, status, name, phone: "9000000000", service, date, time, area, address: "Sample address, " + area, problem, notes: "", technician: "", amount, payment, received: new Date().toISOString() });
    return {
      bookings: [
        mk("KV-DEMO-01", "New", "Sample Customer 1", "Sofa Repair", day(), SLOTS[0], "Dwarka", "Sofa seat is sagging.", "2500", "Unpaid"),
        mk("KV-DEMO-02", "Confirmed", "Sample Customer 2", "Fabric Change", day(), SLOTS[2], "Noida Sector 62", "New fabric for a 3 seater.", "4800", "Advance Paid"),
        mk("KV-DEMO-03", "Confirmed", "Sample Customer 3", "Bed Repair", day(1), SLOTS[1], "Saket", "Bed makes noise.", "1400", "Unpaid"),
        mk("KV-DEMO-04", "Completed", "Sample Customer 4", "Chair Repair", day(-2), SLOTS[1], "Rohini", "Loose chair legs.", "950", "Paid")
      ],
      inquiries: [mk("KQ-DEMO-01", "New", "Sample Customer 5", "", "", "", "", "How much to polish a dining table?")],
      staff: [{ service: "Sofa repair", name: "Sample Tech", phone: "9000000001" }]
    };
  }

  function show(inside, error = "") {
    $("login").hidden = inside; $("app").hidden = !inside; $("lerr").textContent = error;
    clearInterval(timer);
    if (!inside) { remember(""); demo = false; data = { bookings: [], inquiries: [], staff: [] }; $("list").replaceChildren(); $("dlg").close(); return; }
    $("demoNote").hidden = !demo;
    timer = setInterval(() => { if (!document.hidden && !$("list").contains(document.activeElement)) load(true); }, 60000);
  }

  async function load(quiet) {
    if (!quiet) say("Loading...");
    try {
      const res = await api({ action: "list" });
      data = { bookings: res.bookings || [], inquiries: res.inquiries || [], staff: res.staff || [] };
      $("updated").textContent = "Updated " + new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      say(""); render();
    } catch (e) { if (e.message !== "auth") say("Could not load. Check internet and tap Refresh."); }
  }

  function visible() {
    const q = $("q").value.trim().toLowerCase(), st = $("status").value, range = tab === "bookings" ? $("range").value : "all";
    const rows = data[tab].filter(r =>
      (st ? r.status === st : r.status !== "Archived") &&
      (range === "all" || (range === "today" ? r.date === day() : r.date >= day() && !["Completed", "Cancelled", "Archived"].includes(r.status))) &&
      (!q || [r.name, r.phone, r.area, r.id, r.service, r.technician].join(" ").toLowerCase().includes(q)));
    const visit = r => r.date + SLOTS.indexOf(r.time);
    return rows.sort((a, b) => range === "all" ? b.received.localeCompare(a.received) : visit(a).localeCompare(visit(b)));
  }

  const nice = d => /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : d;

  async function save(r, change, done) {
    try {
      await api({ action: "update", sheet: tab === "bookings" ? "Bookings" : "Inquiries", id: r.id, ...change });
      Object.assign(r, change); render(); say(done);
    } catch (e) { if (e.message !== "auth") { render(); say("Not saved: " + e.message); } }
  }

  function openInvoice(r) {
    const body = $("invBody");
    const amt = Math.max(0, Number(r.amount) || 0);
    const inv = el("div", { className: "inv-sheet" },
      el("div", { className: "inv-top" },
        el("div", {}, el("h2", { textContent: "KASTHIVO" }), el("p", { className: "muted", textContent: "Furniture Care & Restoration · Delhi NCR" }), el("p", { className: "muted", textContent: cfg.phoneDisplay + (cfg.email ? " · " + cfg.email : "") })),
        el("div", { style: "text-align:right" }, el("strong", { textContent: r.payment === "Paid" ? "RECEIPT" : "ESTIMATE / INVOICE" }), el("p", { className: "muted", textContent: "ID: " + r.id }), el("p", { className: "muted", textContent: "Date: " + nice(day()) }))
      ),
      el("div", { className: "inv-grid" },
        el("div", {}, el("strong", { textContent: "Customer" }), el("p", { textContent: r.name }), el("p", { className: "muted", textContent: "+91 " + String(r.phone || "").replace(/\D/g, "").slice(-10) })),
        el("div", {}, el("strong", { textContent: "Visit" }), el("p", { textContent: r.date ? nice(r.date) + " · " + r.time : "Price enquiry" }), el("p", { className: "muted", textContent: [r.address, r.area].filter(Boolean).join(", ") }))
      ),
      el("table", { className: "inv-table" },
        el("thead", {}, el("tr", {}, el("th", { textContent: "Service / Work" }), el("th", { textContent: "Amount" }))),
        el("tbody", {}, el("tr", {}, el("td", { textContent: [r.service || "Furniture repair", r.problem].filter(Boolean).join(" — ") }), el("td", { textContent: amt ? money(amt) : "TBD" })))
      ),
      el("p", { className: "inv-total", textContent: "Total: " + (amt ? money(amt) : "To be confirmed") + " (" + (r.payment || "Unpaid") + ")" }),
      r.technician && el("p", { className: "muted", textContent: "Assigned technician: " + r.technician }),
      el("p", { className: "muted", textContent: "Note: " + (cfg.warrantyNote || "Any applicable workmanship warranty is confirmed in writing on delivery.") + " Thank you for choosing KASTHIVO!" })
    );
    body.replaceChildren(inv);

    const phone = String(r.phone || "").replace(/\D/g, "").slice(-10);
    const upiUrl = (cfg.upiId && amt > 0 && r.payment !== "Paid")
      ? `upi://pay?pa=${encodeURIComponent(cfg.upiId)}&pn=${encodeURIComponent(cfg.upiName || "KASTHIVO")}&am=${amt}&cu=INR&tn=${encodeURIComponent("KASTHIVO " + r.id)}`
      : "";
    const waText = [
      `*KASTHIVO - ${r.payment === "Paid" ? "Payment Receipt" : "Service Invoice / Estimate"}*`,
      "ID: " + r.id,
      "Customer: " + r.name,
      "Service: " + (r.service || "Furniture repair"),
      "Amount: " + (amt ? money(amt) : "To be confirmed"),
      "Payment status: " + (r.payment || "Unpaid"),
      upiUrl ? "Pay via UPI: " + upiUrl : "",
      "Thank you for choosing KASTHIVO!"
    ].filter(Boolean).join("\n");
    $("invWa").href = `https://wa.me/91${phone}?text=${encodeURIComponent(waText)}`;
    const upiBtn = $("invUpi");
    if (upiUrl) { upiBtn.href = upiUrl; upiBtn.hidden = false; } else { upiBtn.hidden = true; }
    $("invDlg").showModal();
  }

  function renderCharts() {
    const b = data.bookings.filter(r => r.status !== "Archived");
    const paid = b.filter(r => r.payment === "Paid" && r.status !== "Cancelled").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const adv = b.filter(r => r.payment === "Advance Paid" && r.status !== "Cancelled").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const unpaid = b.filter(r => (!r.payment || r.payment === "Unpaid") && r.status !== "Cancelled").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const doneRate = b.length ? Math.round((b.filter(r => r.status === "Completed").length / b.length) * 100) : 0;

    const rcard = (val, lbl) => el("div", { className: "revcard" }, el("b", { textContent: val }), el("span", { textContent: lbl }));
    $("revbar").replaceChildren(
      rcard(money(paid), "Revenue paid"),
      rcard(money(adv), "Bills w/ advance"),
      rcard(money(unpaid), "Unpaid pending"),
      rcard(doneRate + "%", "Completion rate")
    );

    // Pure-SVG Donut Chart (zero external libs, CSP safe)
    const groups = ["Completed", "In Progress", "Confirmed", "New", "Cancelled"];
    const counts = groups.map(g => b.filter(r => r.status === g).length);
    const total = counts.reduce((a, c) => a + c, 0) || 1;
    const svg = svgEl("svg", { width: 130, height: 130, viewBox: "0 0 120 120", "aria-label": "Booking status breakdown" });
    const r = 44, circ = 2 * Math.PI * r;
    let offset = 0;
    svg.append(svgEl("circle", { cx: 60, cy: 60, r, fill: "none", stroke: "#ede4d5", "stroke-width": 16 }));
    groups.forEach((g, i) => {
      if (!counts[i]) return;
      const frac = counts[i] / total;
      const seg = svgEl("circle", {
        cx: 60, cy: 60, r, fill: "none", stroke: COLORS[g], "stroke-width": 16,
        "stroke-dasharray": `${frac * circ} ${circ}`, "stroke-dashoffset": -offset,
        transform: "rotate(-90 60 60)"
      });
      svg.append(seg);
      offset += frac * circ;
    });
    const legend = el("div", { className: "legend" }, ...groups.map((g, i) =>
      el("div", {}, el("span", { className: "dot", style: "background:" + COLORS[g] }), `${g}: ${counts[i]}`)
    ));
    const donutBox = el("div", { className: "chartbox" }, el("h3", { textContent: "Status overview" }), el("div", { className: "donut-wrap" }, svg, legend));

    // Pure-SVG 7-Day Bookings Bar Chart
    const days = [...Array(7)].map((_, i) => day(i - 6));
    const dcounts = days.map(d => b.filter(x => (x.received || "").slice(0, 10) === d || x.date === d).length);
    const max = Math.max(1, ...dcounts);
    const barSvg = svgEl("svg", { width: "100%", height: 130, viewBox: "0 0 280 130", "aria-label": "Bookings last 7 days" });
    days.forEach((d, i) => {
      const h = Math.round((dcounts[i] / max) * 78);
      const x = 10 + i * 38;
      barSvg.append(svgEl("rect", { x, y: 96 - h, width: 24, height: Math.max(2, h), rx: 4, fill: dcounts[i] ? "#a9561b" : "#ede4d5" }));
      const lbl = svgEl("text", { x: x + 12, y: 114, "text-anchor": "middle", "font-size": 9, fill: "#5a5249" });
      lbl.textContent = d.slice(5);
      barSvg.append(lbl);
      if (dcounts[i]) {
        const val = svgEl("text", { x: x + 12, y: 90 - h, "text-anchor": "middle", "font-size": 10, "font-weight": "bold", fill: "#1f2a24" });
        val.textContent = String(dcounts[i]);
        barSvg.append(val);
      }
    });
    const barBox = el("div", { className: "chartbox" }, el("h3", { textContent: "Activity (last 7 days)" }), barSvg);
    $("charts").replaceChildren(donutBox, barBox);
  }

  function card(r, phoneCounts) {
    const phone = String(r.phone || "").replace(/\D/g, "").slice(-10);
    const isDup = tab === "bookings" && r.status !== "Cancelled" && r.status !== "Archived" && (phoneCounts[phone] || 0) > 1;
    const hello = `Hello ${r.name}, this is KASTHIVO about your ${tab === "bookings" ? `booking ${r.id} on ${nice(r.date)}, ${r.time}` : `estimate request ${r.id}`}.`;
    const link = (text, href, cls = "") => el("a", { className: "act " + cls, textContent: text, href, target: href.startsWith("tel:") ? "_self" : "_blank", rel: "noopener noreferrer" });
    const photos = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    const pin = (r.location_url || "").startsWith("https://www.google.com/maps") ? r.location_url : "";
    const select = el("select", { ariaLabel: "Change status" }, ...STATUSES.map(s => el("option", { textContent: s, value: s, selected: s === r.status })));
    select.onchange = () => save(r, { status: select.value }, `${r.id} marked ${select.value}.`);
    const note = el("input", { value: r.notes || "", placeholder: "Add a note (price, parts...)", ariaLabel: "Note", maxLength: 500 });
    note.onchange = () => save(r, { notes: note.value }, "Note saved.");

    // Technician input with datalist synced from Services & Staff sheet
    const tech = el("input", { value: r.technician || "", placeholder: "Technician", ariaLabel: "Technician", maxLength: 60 });
    tech.setAttribute("list", "staff-dl");
    tech.onchange = () => save(r, { technician: tech.value }, "Technician saved.");

    const amount = el("input", { type: "number", min: 0, inputMode: "numeric", value: r.amount || "", placeholder: "Amount ₹", ariaLabel: "Amount" });
    amount.onchange = () => save(r, { amount: amount.value }, "Amount saved.");
    const pay = el("select", { ariaLabel: "Payment" }, ...["Unpaid", "Advance Paid", "Paid"].map(s => el("option", { textContent: s, value: s, selected: s === (r.payment || "Unpaid") })));
    pay.onchange = () => save(r, { payment: pay.value }, `Payment: ${pay.value}.`);

    // 1-tap technician WhatsApp dispatch
    const staffMatch = (data.staff || []).find(s => s.name && r.technician && s.name.toLowerCase() === r.technician.toLowerCase());
    const techMsg = [
      `*KASTHIVO Job Dispatch — ${r.id}*`,
      "Customer: " + r.name + " (+91 " + phone + ")",
      "Service: " + (r.service || "Furniture repair"),
      r.date ? "Visit: " + nice(r.date) + " (" + r.time + ")" : "",
      "Area: " + r.area,
      r.address ? "Address: " + r.address : "",
      pin ? "Map pin: " + pin : "",
      r.problem ? "Problem: " + r.problem : ""
    ].filter(Boolean).join("\n");
    const techHref = (staffMatch && staffMatch.phone ? "https://wa.me/91" + staffMatch.phone : "https://wa.me/") + "?text=" + encodeURIComponent(techMsg);

    const invBtn = el("button", { type: "button", className: "act", textContent: "Invoice / PDF" });
    invBtn.onclick = () => openInvoice(r);
    const archBtn = el("button", { type: "button", className: "act", textContent: r.status === "Archived" ? "Restore" : "Archive" });
    archBtn.onclick = () => save(r, { status: r.status === "Archived" ? "New" : "Archived" }, r.status === "Archived" ? `${r.id} restored.` : `${r.id} archived.`);

    const c = el("article", { className: "card" },
      el("div", { className: "top" },
        el("p", { className: "when", textContent: r.date ? `${nice(r.date)} · ${r.time}` : "Price enquiry" }),
        el("span", { className: "pill", textContent: r.status })),
      isDup && el("span", { className: "dup-badge", textContent: "Duplicate phone detected" }),
      el("div", {},
        el("h3", { textContent: r.name }),
        el("p", { className: "muted", textContent: [r.service, r.area, r.id].filter(Boolean).join(" · ") })),
      r.problem && el("p", { textContent: r.problem }),
      r.address && el("p", { className: "muted", textContent: r.address }),
      photos.length && el("div", { className: "acts" }, ...photos.map((u, i) => link("Photo " + (i + 1), u))),
      el("div", { className: "acts" },
        link("Call", "tel:+91" + phone),
        link("WhatsApp", `https://wa.me/91${phone}?text=${encodeURIComponent(hello)}`, "wa"),
        (pin || r.address || r.area) && link("Map", pin || "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(r.address + " " + r.area))),
      select,
      tab === "bookings" && el("div", { className: "money" }, tech, amount, pay),
      tab === "bookings" && el("div", { className: "card-tools" },
        link(staffMatch ? "Dispatch to " + staffMatch.name : "Dispatch to Tech", techHref, "tech"),
        invBtn
      ),
      note,
      el("div", { className: "card-tools" }, archBtn)
    );
    c.style.setProperty("--c", COLORS[r.status] || "#c9bca6");
    return c;
  }

  function render() {
    // Sync staff datalist
    let dl = $("staff-dl");
    if (!dl) { dl = el("datalist", { id: "staff-dl" }); document.body.append(dl); }
    dl.replaceChildren(...(data.staff || []).map(s => el("option", { value: s.name })));

    const b = data.bookings.filter(r => r.status !== "Archived");
    const open = r => !["Completed", "Cancelled", "Archived"].includes(r.status);
    const stat = (n, label, hot, go) => {
      const s = el("button", { className: "stat" + (hot && n ? " hot" : "") }, el("b", { textContent: n }), el("span", { textContent: label }));
      s.onclick = () => { setTab(go[0]); $("range").value = go[1]; $("status").value = go[2]; $("q").value = ""; render(); };
      return s;
    };
    $("stats").replaceChildren(
      stat(b.filter(r => r.date === day() && r.status !== "Cancelled").length, "Visits today", false, ["bookings", "today", ""]),
      stat(b.filter(r => r.status === "New").length, "New bookings to confirm", true, ["bookings", "all", "New"]),
      stat(b.filter(r => r.date >= day() && open(r)).length, "Upcoming visits", false, ["bookings", "upcoming", ""]),
      stat(data.inquiries.filter(r => r.status === "New").length, "New estimate requests", true, ["inquiries", "all", "New"]));

    renderCharts();

    const phoneCounts = {};
    b.filter(r => r.status !== "Cancelled").forEach(r => {
      const ph = String(r.phone || "").replace(/\D/g, "").slice(-10);
      if (ph) phoneCounts[ph] = (phoneCounts[ph] || 0) + 1;
    });

    const rows = visible();
    $("list").replaceChildren(...(rows.length ? rows.map(r => card(r, phoneCounts)) : [el("p", { className: "empty", textContent: data[tab].length ? "Nothing matches these filters." : "No records yet." })]));
  }

  function setTab(t) {
    tab = t;
    document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x.dataset.tab === t));
    $("range").disabled = t !== "bookings";
  }

  STATUSES.forEach(s => $("status").append(el("option", { textContent: s, value: s })));
  document.querySelectorAll("[data-tab]").forEach(x => x.onclick = () => { setTab(x.dataset.tab); render(); });
  $("q").oninput = $("range").onchange = $("status").onchange = render;
  $("refresh").onclick = () => load();
  $("logout").onclick = () => { if (!demo) api({ action: "logout" }).catch(() => {}); show(false); };
  $("invPrint").onclick = () => window.print();
  $("invClose").onclick = () => $("invDlg").close();

  $("lform").onsubmit = async e => {
    e.preventDefault();
    if (!URL_) return $("lerr").textContent = "Google Sheet is not connected yet. Set the URL in config.js.";
    const btn = e.submitter, pass = e.target.password.value;
    btn.disabled = true; $("lerr").textContent = "Checking...";
    try {
      remember((await api({ action: "login", password: pass })).token);
      e.target.reset(); show(true); load();
    } catch (err) { $("lerr").textContent = err instanceof TypeError || err instanceof SyntaxError ? "Could not reach the server." : err.message; }
    btn.disabled = false;
  };

  $("demoBtn").hidden = !!URL_;
  $("demoBtn").onclick = () => { demo = true; data = demoData(); show(true); load(); };

  $("addBtn").onclick = () => { $("aform").reset(); $("aform").date.value = day(); $("aerr").textContent = ""; $("dlg").showModal(); };
  $("cancel").onclick = () => $("dlg").close();
  $("aform").onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    try {
      await api({ action: "add", ...Object.fromEntries(new FormData(e.target)), id: KV_ID("KV") });
      $("dlg").close(); await load(); say("Booking added.");
    } catch (err) { $("aerr").textContent = err.message; }
    btn.disabled = false;
  };

  $("csv").onclick = () => {
    const keys = ["id", "status", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url", "photos", "notes", "technician", "amount", "payment", "received"];
    const cell = v => '"' + String(v || "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const csv = [keys, ...visible().map(r => keys.map(k => r[k]))].map(r => r.map(cell).join(",")).join("\r\n");
    el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })), download: `kasthivo-${tab}-${day()}.csv` }).click();
  };

  if (token && URL_) { show(true); load(); }
})();
