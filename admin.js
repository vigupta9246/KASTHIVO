(() => {
  const $ = id => document.getElementById(id);
  const URL_ = window.KV_SHEET_URL || "";
  const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call"];
  const COLORS = { "New": "#a9561b", "Confirmed": "#6d3fa0", "In Progress": "#2563a8", "Completed": "#1f7a4a", "Cancelled": "#8b8178", "Slot clash - call": "#b3261e" };
  const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
  const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  let token = "", demo = false, tab = "bookings", data = { bookings: [], inquiries: [] }, timer;
  try { token = sessionStorage.getItem("kv_admin") || ""; } catch {}
  const remember = t => { token = t; try { t ? sessionStorage.setItem("kv_admin", t) : sessionStorage.removeItem("kv_admin"); } catch {} };

  // every element is built with textContent: customer input is never treated as HTML
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(Boolean));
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
    if (p.action === "add") data.bookings.push({ ...p, status: "Confirmed", received: new Date().toISOString(), notes: "" });
    return Promise.resolve({ ok: true });
  }

  function demoData() {
    const mk = (id, status, name, service, date, time, area, problem) =>
      ({ id, status, name, phone: "9000000000", service, date, time, area, address: "Sample address, " + area, problem, notes: "", received: new Date().toISOString() });
    return {
      bookings: [
        mk("KV-DEMO-01", "New", "Sample Customer 1", "Sofa Repair", day(), SLOTS[0], "Dwarka", "Sofa seat is sagging."),
        mk("KV-DEMO-02", "Confirmed", "Sample Customer 2", "Fabric Change", day(), SLOTS[2], "Noida Sector 62", "New fabric for a 3 seater."),
        mk("KV-DEMO-03", "Confirmed", "Sample Customer 3", "Bed Repair", day(1), SLOTS[1], "Saket", "Bed makes noise."),
        mk("KV-DEMO-04", "Completed", "Sample Customer 4", "Chair Repair", day(-2), SLOTS[1], "Rohini", "Loose chair legs.")
      ],
      inquiries: [mk("KQ-DEMO-01", "New", "Sample Customer 5", "", "", "", "", "How much to polish a dining table?")]
    };
  }

  function show(inside, error = "") {
    $("login").hidden = inside; $("app").hidden = !inside; $("lerr").textContent = error;
    clearInterval(timer);
    if (!inside) { remember(""); demo = false; data = { bookings: [], inquiries: [] }; $("list").replaceChildren(); $("dlg").close(); return; }
    $("demoNote").hidden = !demo;
    timer = setInterval(() => { if (!document.hidden && !$("list").contains(document.activeElement)) load(true); }, 60000);
  }

  async function load(quiet) {
    if (!quiet) say("Loading...");
    try {
      data = await api({ action: "list" });
      $("updated").textContent = "Updated " + new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      say(""); render();
    } catch (e) { if (e.message !== "auth") say("Could not load. Check internet and tap Refresh."); }
  }

  function visible() {
    const q = $("q").value.trim().toLowerCase(), st = $("status").value, range = tab === "bookings" ? $("range").value : "all";
    const rows = data[tab].filter(r =>
      (!st || r.status === st) &&
      (range === "all" || (range === "today" ? r.date === day() : r.date >= day() && !["Completed", "Cancelled"].includes(r.status))) &&
      (!q || [r.name, r.phone, r.area, r.id, r.service].join(" ").toLowerCase().includes(q)));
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

  function card(r) {
    const phone = r.phone.replace(/\D/g, "").slice(-10);
    const hello = `Hello ${r.name}, this is KASTHIVO about your ${tab === "bookings" ? `booking ${r.id} on ${nice(r.date)}, ${r.time}` : `estimate request ${r.id}`}.`;
    const link = (text, href, cls = "") => el("a", { className: "act " + cls, textContent: text, href, target: href.startsWith("tel:") ? "_self" : "_blank", rel: "noopener noreferrer" });
    const photos = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    const pin = (r.location_url || "").startsWith("https://www.google.com/maps") ? r.location_url : "";
    const select = el("select", { ariaLabel: "Change status" }, ...STATUSES.map(s => el("option", { textContent: s, value: s, selected: s === r.status })));
    select.onchange = () => save(r, { status: select.value }, `${r.id} marked ${select.value}.`);
    const note = el("input", { value: r.notes, placeholder: "Add a note (price, parts...)", ariaLabel: "Note", maxLength: 500 });
    note.onchange = () => save(r, { notes: note.value }, "Note saved.");
    const tech = el("input", { value: r.technician || "", placeholder: "Technician", ariaLabel: "Technician", maxLength: 60 });
    tech.onchange = () => save(r, { technician: tech.value }, "Technician saved.");
    const amount = el("input", { type: "number", min: 0, inputMode: "numeric", value: r.amount || "", placeholder: "Amount ₹", ariaLabel: "Amount" });
    amount.onchange = () => save(r, { amount: amount.value }, "Amount saved.");
    const pay = el("select", { ariaLabel: "Payment" }, ...["Unpaid", "Advance Paid", "Paid"].map(s => el("option", { textContent: s, value: s, selected: s === (r.payment || "Unpaid") })));
    pay.onchange = () => save(r, { payment: pay.value }, `Payment: ${pay.value}.`);
    const c = el("article", { className: "card" },
      el("div", { className: "top" },
        el("p", { className: "when", textContent: r.date ? `${nice(r.date)} · ${r.time}` : "Price enquiry" }),
        el("span", { className: "pill", textContent: r.status })),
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
      select, tab === "bookings" && el("div", { className: "money" }, tech, amount, pay), note);
    c.style.setProperty("--c", COLORS[r.status] || "#c9bca6");
    return c;
  }

  function render() {
    const b = data.bookings, open = r => !["Completed", "Cancelled"].includes(r.status);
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
    const rows = visible();
    $("list").replaceChildren(...(rows.length ? rows.map(card) : [el("p", { className: "empty", textContent: data[tab].length ? "Nothing matches these filters." : "No records yet." })]));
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
