(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call", "Archived"];
  const PAYMENTS = ["Unpaid", "Advance Paid", "Paid"];
  const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
  const SLOT_HOURS = [[10, 13], [13, 16], [16, 19]];
  const COLORS = {
    "New": "#b45309", "Confirmed": "#6d28d9", "In Progress": "#1d4ed8",
    "Completed": "#15803d", "Cancelled": "#64748b", "Slot clash - call": "#b91c1c", "Archived": "#57534e"
  };

  const AUTO_INTERVAL_MS = 5 * 60 * 1000; // Gentle 5-min background check ONLY when toggled ON
  let token = "", demo = false, view = "home", statusFilter = "";
  let data = { bookings: [], inquiries: [], staff: [] };
  let lastFingerprint = "", lastSyncAt = 0;
  let autoSync = false, syncTimer = null, clockTimer = null, toastTimer = null, loading = false;

  try { token = sessionStorage.getItem("kv_admin") || ""; } catch {}
  try { autoSync = localStorage.getItem("kv_autosync") === "1"; } catch {}

  const remember = t => {
    token = t;
    try { t ? sessionStorage.setItem("kv_admin", t) : sessionStorage.removeItem("kv_admin"); } catch {}
  };

  // IST Date/Time helpers
  const istParts = (d = new Date()) => {
    const out = {};
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(d).forEach(p => { out[p.type] = p.value; });
    return {
      date: `${out.year}-${out.month}-${out.day}`,
      hour: Number(out.hour) % 24,
      minute: Number(out.minute)
    };
  };
  const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const niceDate = d => /^\d{4}-\d\d-\d\d$/.test(d)
    ? new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })
    : d || "";
  const relDate = d => {
    if (!/^\d{4}-\d\d-\d\d$/.test(d)) return "";
    const today = day(0), tmrw = day(1), yest = day(-1);
    if (d === today) return "Today";
    if (d === tmrw) return "Tomorrow";
    if (d === yest) return "Yesterday";
    if (d < today) return "Past";
    return "";
  };
  const money = n => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const clockLabel = () => new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short",
    hour: "numeric", minute: "2-digit", hour12: true
  }) + " IST";
  const greeting = () => {
    const h = istParts().hour;
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  };
  const agoLabel = () => {
    if (!lastSyncAt) return "Not synced yet";
    const s = Math.max(0, Math.round((Date.now() - lastSyncAt) / 1000));
    if (s < 15) return "Synced just now";
    if (s < 60) return `Synced ${s}s ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return `Synced ${m}m ago`;
    return `Synced ${Math.floor(m / 60)}h ago`;
  };

  // Safe DOM & SVG builders (100% XSS-free)
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(Boolean));
    return n;
  };
  const svgEl = (tag, attrs = {}, ...kids) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
    n.append(...kids.filter(Boolean));
    return n;
  };
  const icon = (d, cls = "ico ico-sm") => svgEl("svg", { class: cls, viewBox: "0 0 24 24", "aria-hidden": "true" }, svgEl("path", { d }));

  const toast = (msg, type = "") => {
    const t = $("toast");
    t.className = "toast" + (type ? " " + type : "");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  };

  // API Wrapper
  async function api(params) {
    if (demo) return demoApi(params);
    const r = await (await fetch(URL_, { method: "POST", body: new URLSearchParams({ ...params, token }) })).json();
    if (r.error === "auth") { show(false, "Session expired. Please sign in again."); throw new Error("auth"); }
    if (r.error) throw new Error(r.error);
    return r;
  }

  function demoApi(p) {
    if (p.action === "list") return Promise.resolve(data);
    if (p.action === "update") {
      const listKey = p.sheet === "Inquiries" ? "inquiries" : "bookings";
      const r = data[listKey].find(x => x.id === p.id);
      if (r) {
        ["status", "notes", "technician", "amount", "payment"].forEach(k => {
          if (p[k] !== undefined) r[k] = p[k];
        });
      }
    }
    if (p.action === "add") {
      data.bookings.push({ ...p, status: "Confirmed", received: new Date().toISOString(), notes: "", technician: "", amount: "", payment: "Unpaid" });
    }
    return Promise.resolve({ ok: true });
  }

  function demoData() {
    const mk = (id, status, name, phone, service, date, time, area, problem, amount = "", payment = "Unpaid", tech = "") =>
      ({ id, status, name, phone, service, date, time, area, address: "Sample House 12, " + area, problem, notes: "", technician: tech, amount, payment, location_url: "", photos: "", received: new Date().toISOString() });
    return {
      bookings: [
        mk("KV-DEMO-01", "New", "Aarav Sharma", "9000000011", "Sofa Repair", day(0), SLOTS[0], "Dwarka", "3-seater sofa seat sagging, needs foam check.", "2800", "Unpaid", ""),
        mk("KV-DEMO-02", "Confirmed", "Meera Verma", "9000000012", "Fabric Change", day(0), SLOTS[1], "Noida Sec 62", "New textured fabric for L-shape sofa.", "5500", "Advance Paid", "Rajesh Kumar"),
        mk("KV-DEMO-03", "In Progress", "Rohan Gupta", "9000000013", "Bed Repair", day(0), SLOTS[2], "Saket", "Hydraulic storage bed lid heavy.", "1800", "Unpaid", "Amit Verma"),
        mk("KV-DEMO-04", "Completed", "Neha Kapoor", "9000000014", "Chair Repair", day(-2), SLOTS[1], "Rohini", "Loose dining chair joints (4 chairs).", "1600", "Paid", "Rajesh Kumar"),
        mk("KV-DEMO-05", "New", "Vikram Singh", "9000000015", "Recliner Repair", day(1), SLOTS[0], "Gurugram", "Recliner lever cable snapped.", "", "Unpaid", "")
      ],
      inquiries: [
        mk("KQ-DEMO-01", "New", "Priya Nair", "9000000016", "", "", "", "Indirapuram", "Need estimate for 6-seater dining table polish."),
        mk("KB-DEMO-02", "Confirmed", "Vertex Offices", "9000000017", "Corporate / B2B: AMC", "", "", "Cyber Hub", "20 office chairs gas lift & wheel check.")
      ],
      staff: [
        { service: "Sofa repair", name: "Rajesh Kumar", phone: "9000000001" },
        { service: "Bed & wardrobe", name: "Amit Verma", phone: "9000000002" }
      ]
    };
  }

  // Smart Sync Management (NO annoying blind 60s re-renders!)
  function updateSyncUI() {
    $("syncMeta").textContent = agoLabel() + (autoSync ? " · Auto ON" : "");
    $("deskClock").textContent = clockLabel();
    const heroClock = $("heroClock");
    if (heroClock) heroClock.textContent = clockLabel();
    $("autoDot").hidden = !autoSync;
    $("sideDot").classList.toggle("on", autoSync);
    $("sideSyncTxt").textContent = autoSync ? "Auto sync (5m)" : "Manual sync";
  }

  function scheduleAutoSync() {
    clearInterval(syncTimer);
    if (!autoSync) return;
    syncTimer = setInterval(() => {
      const anyDialogOpen = document.querySelector("dialog[open]");
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
      if (document.hidden || anyDialogOpen || typing || loading) return;
      load({ silent: true, diffOnly: true });
    }, AUTO_INTERVAL_MS);
  }

  async function load({ silent = false, diffOnly = false } = {}) {
    if (loading) return;
    loading = true;
    $("refreshBtn").classList.add("spinning");
    try {
      const res = await api({ action: "list" });
      const next = { bookings: res.bookings || [], inquiries: res.inquiries || [], staff: res.staff || [] };
      const fp = JSON.stringify(next);
      lastSyncAt = Date.now();
      if (diffOnly && fp === lastFingerprint) {
        updateSyncUI();
        loading = false;
        $("refreshBtn").classList.remove("spinning");
        return;
      }
      data = next;
      lastFingerprint = fp;
      renderAll();
      updateSyncUI();
      if (!silent) toast("Synced with Google Sheet", "ok");
    } catch (e) {
      if (e.message !== "auth" && !silent) toast("Sync failed — check connection", "err");
    }
    loading = false;
    $("refreshBtn").classList.remove("spinning");
  }

  function show(inside, errMsg = "") {
    $("login").hidden = inside;
    $("app").hidden = !inside;
    $("lerr").textContent = errMsg;
    clearInterval(syncTimer);
    clearInterval(clockTimer);
    if (!inside) {
      remember("");
      demo = false;
      data = { bookings: [], inquiries: [], staff: [] };
      lastFingerprint = "";
      lastSyncAt = 0;
      ["jobDlg", "dlg", "invDlg"].forEach(id => { const d = $(id); if (d.open) d.close(); });
      return;
    }
    $("demoNote").hidden = !demo;
    updateSyncUI();
    scheduleAutoSync();
    clockTimer = setInterval(updateSyncUI, 30000);
  }

  // Navigation & Badges
  function switchView(v, opts = {}) {
    view = v;
    if (opts.status !== undefined) statusFilter = opts.status;
    if (opts.range && $("range")) $("range").value = opts.range;
    if (opts.clearSearch) $("q").value = "";

    const titles = { home: "Dashboard", bookings: "Bookings", inquiries: "Enquiries", staff: "Staff & Dispatch", more: "Settings & Tools" };
    $("viewTitle").textContent = titles[v] || "Dashboard";
    $("view-home").hidden = v !== "home";
    $("view-list").hidden = !(v === "bookings" || v === "inquiries");
    $("view-staff").hidden = v !== "staff";
    $("view-more").hidden = v !== "more";
    $("range").hidden = v !== "bookings";

    document.querySelectorAll("[data-view]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.view === v);
    });
    renderAll();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function updateBadges() {
    const newBk = data.bookings.filter(r => r.status === "New").length;
    const newInq = data.inquiries.filter(r => r.status === "New").length;
    const setB = (id, n) => { const e = $(id); if (e) { e.textContent = String(n); e.hidden = !n; } };
    setB("sideBkBadge", newBk); setB("mobBkBadge", newBk);
    setB("sideInqBadge", newInq); setB("mobInqBadge", newInq);
  }

  // ====== HOME / DASHBOARD VIEW ======
  function renderHome() {
    const b = data.bookings.filter(r => r.status !== "Archived");
    const active = b.filter(r => r.status !== "Cancelled");
    const today = day(0);
    const nowH = istParts().hour;

    const paid = active.filter(r => r.payment === "Paid").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const adv = active.filter(r => r.payment === "Advance Paid").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const unpaid = active.filter(r => !r.payment || r.payment === "Unpaid").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const totalVal = paid + adv + unpaid;
    const collectPct = totalVal ? Math.round((paid / totalVal) * 100) : 0;

    const newBk = b.filter(r => r.status === "New").length;
    const newInq = data.inquiries.filter(r => r.status === "New").length;
    const todayJobs = active.filter(r => r.date === today);
    const upcoming = active.filter(r => r.date >= today && !["Completed", "Cancelled"].includes(r.status)).length;
    const overdue = active.filter(r => r.date && r.date < today && !["Completed", "Cancelled"].includes(r.status)).length;

    const hero = el("div", { className: "hero-dash" },
      el("div", { className: "hero-top" },
        el("div", {},
          el("h3", { textContent: greeting() + ", Team KASTHIVO" }),
          el("p", { textContent: `${todayJobs.length} visit(s) scheduled today · ${active.length} active bookings` })
        ),
        el("span", { className: "hero-clock", id: "heroClock", textContent: clockLabel() })
      ),
      el("div", { className: "hero-money" },
        el("div", { className: "hm-item accent" }, el("span", { textContent: "Revenue Paid" }), el("b", { textContent: money(paid) })),
        el("div", { className: "hm-item" }, el("span", { textContent: "Advance Bills" }), el("b", { textContent: money(adv) })),
        el("div", { className: "hm-item" }, el("span", { textContent: "Unpaid Due" }), el("b", { textContent: money(unpaid) }))
      ),
      el("div", { style: "display:grid;gap:5px" },
        el("div", { className: "collect-meta" },
          el("span", { textContent: "Payment collection progress" }),
          el("span", { textContent: collectPct + "% collected" })
        ),
        el("div", { className: "collect-track" }, el("div", { className: "collect-fill", style: `width:${collectPct}%` }))
      )
    );

    const kids = [hero];

    if (newBk > 0 || overdue > 0) {
      const msg = [
        newBk ? `${newBk} new booking${newBk > 1 ? "s" : ""} to confirm` : "",
        overdue ? `${overdue} past-due visit${overdue > 1 ? "s" : ""}` : ""
      ].filter(Boolean).join(" · ");
      const strip = el("button", { type: "button", className: "alert-strip" },
        icon("M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"),
        el("span", { textContent: msg }),
        el("span", { className: "go", textContent: "Review →" })
      );
      strip.onclick = () => switchView("bookings", { status: newBk ? "New" : "", range: newBk ? "all" : "overdue", clearSearch: true });
      kids.push(strip);
    }

    const kpi = (num, lbl, icoPath, hot, onClick) => {
      const btn = el("button", { type: "button", className: "kpi" + (hot && num ? " hot" : "") },
        el("div", { className: "kpi-top" }, el("b", { textContent: String(num) }), el("div", { className: "kpi-ico" }, icon(icoPath))),
        el("span", { textContent: lbl })
      );
      btn.onclick = onClick;
      return btn;
    };
    kids.push(el("div", { className: "kpi-grid" },
      kpi(todayJobs.length, "Visits Today", "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", false,
        () => switchView("bookings", { status: "", range: "today", clearSearch: true })),
      kpi(newBk, "New Bookings", "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0", true,
        () => switchView("bookings", { status: "New", range: "all", clearSearch: true })),
      kpi(upcoming, "Upcoming Visits", "M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", false,
        () => switchView("bookings", { status: "", range: "upcoming", clearSearch: true })),
      kpi(newInq, "New Enquiries", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", true,
        () => switchView("inquiries", { status: "New", clearSearch: true }))
    ));

    // Today's Time-Slot Schedule Timeline
    const tl = el("div", { className: "timeline" });
    SLOTS.forEach((slot, i) => {
      const [sh, eh] = SLOT_HOURS[i];
      const badge = nowH >= sh && nowH < eh
        ? el("span", { className: "slot-pill now", textContent: "NOW" })
        : nowH < sh
          ? el("span", { className: "slot-pill next", textContent: "NEXT" })
          : el("span", { className: "slot-pill past", textContent: "DONE" });
      const items = todayJobs.filter(r => r.time === slot);
      const grp = el("div", { className: "slot-group" },
        el("div", { className: "slot-lbl" }, el("span", { textContent: slot }), badge)
      );
      if (!items.length) {
        grp.append(el("div", { className: "tl-empty", textContent: "No visit scheduled" }));
      } else {
        items.forEach(r => {
          const item = el("button", { type: "button", className: "tl-item" },
            el("div", { className: "tl-main" },
              el("b", { textContent: `${r.name} · ${r.service}` }),
              el("span", { textContent: [r.area, r.technician || "Unassigned", r.amount ? money(r.amount) : ""].filter(Boolean).join(" · ") })
            ),
            el("span", { className: "pill", textContent: r.status, style: `background:${COLORS[r.status] || "#64748b"}` })
          );
          item.style.setProperty("--c", COLORS[r.status] || "#a9561b");
          item.onclick = () => openJobSheet(r, "Bookings");
          grp.append(item);
        });
      }
      tl.append(grp);
    });
    const seeAllBtn = el("button", { type: "button", textContent: "All bookings →" });
    seeAllBtn.onclick = () => switchView("bookings", { status: "", range: "all" });
    kids.push(el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Today's Schedule" }), seeAllBtn),
      tl
    ));

    // Analytics Charts (Pure SVG — zero external deps, strict CSP compliant)
    const groups = ["New", "Confirmed", "In Progress", "Completed", "Cancelled"];
    const counts = groups.map(g => b.filter(r => r.status === g).length);
    const total = counts.reduce((a, c) => a + c, 0) || 1;
    const donut = svgEl("svg", { class: "donut-svg", width: 120, height: 120, viewBox: "0 0 120 120" });
    const rad = 42, circ = 2 * Math.PI * rad;
    let off = 0;
    donut.append(svgEl("circle", { cx: 60, cy: 60, r: rad, fill: "none", stroke: "#efe7db", "stroke-width": 16 }));
    groups.forEach((g, i) => {
      if (!counts[i]) return;
      const frac = counts[i] / total;
      donut.append(svgEl("circle", {
        cx: 60, cy: 60, r: rad, fill: "none", stroke: COLORS[g], "stroke-width": 16,
        "stroke-dasharray": `${frac * circ} ${circ}`, "stroke-dashoffset": -off,
        transform: "rotate(-90 60 60)"
      }));
      off += frac * circ;
    });
    const leg = el("div", { className: "legend" }, ...groups.map((g, i) =>
      el("div", { className: "legend-row" },
        el("span", { className: "legend-left" }, el("span", { className: "dot-sm", style: `background:${COLORS[g]}` }), g),
        el("strong", { textContent: String(counts[i]) })
      )
    ));
    const donutCard = el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Booking Status" })),
      el("div", { className: "donut-wrap" }, donut, leg)
    );

    // Top services horizontal bar breakdown
    const svcMap = {};
    active.forEach(r => { const s = (r.service || "Other").split("+")[0].trim(); svcMap[s] = (svcMap[s] || 0) + 1; });
    const topSvcs = Object.entries(svcMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxSvc = topSvcs[0]?.[1] || 1;
    const svcCard = el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Top Services" })),
      topSvcs.length
        ? el("div", { className: "svc-bars" }, ...topSvcs.map(([name, cnt]) =>
            el("div", { className: "svc-row" },
              el("div", { className: "svc-meta" }, el("span", { textContent: name }), el("span", { textContent: String(cnt) })),
              el("div", { className: "svc-track" }, el("div", { className: "svc-fill", style: `width:${Math.round((cnt / maxSvc) * 100)}%` }))
            )
          ))
        : el("p", { className: "tl-empty", textContent: "No bookings yet." })
    );

    kids.push(el("div", { className: "charts-grid" }, donutCard, svcCard));
    $("view-home").replaceChildren(...kids);
  }

  // ====== BOOKINGS & ENQUIRIES LIST VIEW ======
  function getListSource() {
    return view === "inquiries" ? data.inquiries : data.bookings;
  }

  function filteredRows() {
    const src = getListSource();
    const q = $("q").value.trim().toLowerCase();
    const range = view === "bookings" ? $("range").value : "all";
    const today = day(0);
    const rows = src.filter(r => {
      if (statusFilter ? r.status !== statusFilter : r.status === "Archived") return false;
      if (view === "bookings") {
        if (range === "today" && r.date !== today) return false;
        if (range === "upcoming" && !(r.date >= today && !["Completed", "Cancelled", "Archived"].includes(r.status))) return false;
        if (range === "overdue" && !(r.date && r.date < today && !["Completed", "Cancelled", "Archived"].includes(r.status))) return false;
      }
      if (q && ![r.name, r.phone, r.area, r.id, r.service, r.technician, r.problem].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
    const slotKey = r => (r.date || "9999-99-99") + SLOTS.indexOf(r.time);
    return rows.sort((a, b) => range === "all" ? (b.received || "").localeCompare(a.received || "") : slotKey(a).localeCompare(slotKey(b)));
  }

  function renderChips() {
    const src = getListSource();
    const chips = [
      { val: "", label: "All", count: src.filter(r => r.status !== "Archived").length },
      ...STATUSES.map(s => ({ val: s, label: s, count: src.filter(r => r.status === s).length })).filter(c => c.count > 0 || ["New", "Confirmed", "In Progress", "Completed"].includes(c.val))
    ];
    $("statusChips").replaceChildren(...chips.map(c => {
      const btn = el("button", { type: "button", className: "fchip" + (statusFilter === c.val ? " active" : "") },
        el("span", { textContent: c.label }),
        el("span", { className: "cnt", textContent: String(c.count) })
      );
      btn.onclick = () => { statusFilter = c.val; renderList(); };
      return btn;
    }));
  }

  function jobCard(r, phoneCounts) {
    const isBooking = view === "bookings";
    const phone = String(r.phone || "").replace(/\D/g, "").slice(-10);
    const isDup = isBooking && !["Cancelled", "Archived"].includes(r.status) && (phoneCounts[phone] || 0) > 1;
    const pin = (r.location_url || "").startsWith("https://www.google.com/maps") ? r.location_url : "";
    const mapUrl = pin || ((r.address || r.area) ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((r.address || "") + " " + (r.area || "")) : "");
    const hello = `Hello ${r.name}, this is KASTHIVO about your ${isBooking ? `booking ${r.id} on ${niceDate(r.date)}, ${r.time}` : `estimate request ${r.id}`}.`;

    const rTag = isBooking ? relDate(r.date) : "";
    const overdue = isBooking && r.date && r.date < day(0) && !["Completed", "Cancelled", "Archived"].includes(r.status);
    const payCls = r.payment === "Paid" ? "paid" : r.payment === "Advance Paid" ? "adv" : "unpaid";

    const manageBtn = el("button", { type: "button", className: "qa manage", textContent: "Manage →" });
    manageBtn.onclick = () => openJobSheet(r, isBooking ? "Bookings" : "Inquiries");

    const meta = [];
    if (isDup) meta.push(el("span", { className: "meta-pill dup", textContent: "Duplicate #" }));
    if (r.technician) meta.push(el("span", { className: "meta-pill tech", textContent: "Tech: " + r.technician }));
    if (r.amount) meta.push(el("span", { className: "meta-pill " + payCls, textContent: money(r.amount) + " · " + (r.payment || "Unpaid") }));
    const photoCount = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/")).length;
    if (photoCount) meta.push(el("span", { className: "meta-pill", textContent: `📷 ${photoCount}` }));

    const acts = el("div", { className: "jc-acts" + (mapUrl ? "" : " no-map") },
      el("a", { className: "qa", href: "tel:+91" + phone, textContent: "Call" }),
      el("a", { className: "qa wa", href: `https://wa.me/91${phone}?text=${encodeURIComponent(hello)}`, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" }),
      mapUrl && el("a", { className: "qa", href: mapUrl, target: "_blank", rel: "noopener noreferrer", textContent: "Map" }),
      manageBtn
    );

    const card = el("article", { className: "jcard" },
      el("div", { className: "jc-top" },
        el("div", { className: "jc-when" },
          el("span", { textContent: isBooking && r.date ? `${niceDate(r.date)} · ${r.time}` : r.id }),
          overdue
            ? el("span", { className: "rel-tag overdue", textContent: "Past due" })
            : rTag && el("span", { className: "rel-tag" + (rTag === "Today" ? " today" : ""), textContent: rTag })
        ),
        el("span", { className: "pill", textContent: r.status })
      ),
      el("div", {},
        el("div", { className: "jc-title", textContent: r.name }),
        el("div", { className: "jc-sub", textContent: [r.service || "Price enquiry", r.area, r.id].filter(Boolean).join(" · ") })
      ),
      r.problem && el("p", { className: "jc-prob", textContent: r.problem }),
      meta.length > 0 && el("div", { className: "jc-meta" }, ...meta),
      acts
    );
    card.style.setProperty("--c", COLORS[r.status] || "#64748b");
    return card;
  }

  function renderList() {
    renderChips();
    const rows = filteredRows();
    $("resCount").textContent = `${rows.length} result${rows.length === 1 ? "" : "s"}`;
    const phoneCounts = {};
    data.bookings.filter(r => !["Cancelled", "Archived"].includes(r.status)).forEach(r => {
      const ph = String(r.phone || "").replace(/\D/g, "").slice(-10);
      if (ph) phoneCounts[ph] = (phoneCounts[ph] || 0) + 1;
    });
    $("list").replaceChildren(...(rows.length
      ? rows.map(r => jobCard(r, phoneCounts))
      : [el("div", { className: "empty-state", style: "grid-column:1/-1" },
          el("b", { textContent: "No matching records" }),
          el("span", { textContent: "Try clearing search or picking another filter chip." })
        )]
    ));
  }

  // ====== STAFF VIEW ======
  function renderStaff() {
    const staff = data.staff || [];
    if (!staff.length) {
      $("view-staff").replaceChildren(el("div", { className: "empty-state" },
        el("b", { textContent: "No technicians added yet" }),
        el("span", { textContent: "Add names and 10-digit WhatsApp numbers in your Google Sheet → 'Services & Staff' tab, then tap Refresh." })
      ));
      return;
    }
    const cards = staff.map(s => {
      const mine = data.bookings.filter(r => (r.technician || "").toLowerCase() === s.name.toLowerCase() && r.status !== "Archived");
      const active = mine.filter(r => !["Completed", "Cancelled"].includes(r.status)).length;
      const done = mine.filter(r => r.status === "Completed").length;
      return el("div", { className: "staff-card" },
        el("div", { className: "staff-top" },
          el("div", { className: "avatar", textContent: (s.name[0] || "T").toUpperCase() }),
          el("div", {}, el("strong", { textContent: s.name, style: "font-size:1rem;color:var(--dark)" }), el("p", { className: "jc-sub", textContent: [s.service, s.phone ? "+91 " + s.phone : ""].filter(Boolean).join(" · ") }))
        ),
        el("div", { className: "staff-stats" },
          el("div", { className: "staff-stat" }, el("b", { textContent: String(active) }), el("span", { textContent: "Active Jobs" })),
          el("div", { className: "staff-stat" }, el("b", { textContent: String(done) }), el("span", { textContent: "Completed" }))
        ),
        s.phone && el("div", { className: "field-2" },
          el("a", { className: "btn-ghost", href: "tel:+91" + s.phone, textContent: "Call" }),
          el("a", { className: "btn-wa", href: "https://wa.me/91" + s.phone, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" })
        )
      );
    });
    $("view-staff").replaceChildren(el("div", { className: "staff-grid" }, ...cards));
  }

  // ====== MORE / SETTINGS VIEW ======
  function renderMore() {
    const sw = el("div", { className: "switch" + (autoSync ? " on" : "") });
    const autoRow = el("button", { type: "button", className: "menu-row" },
      icon("M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"),
      el("div", {}, el("div", { textContent: "Auto-sync (every 5 min)" }), el("small", { textContent: "Checks quietly in background; only updates when data changes." })),
      el("div", { className: "menu-right" }, sw)
    );
    autoRow.setAttribute("role", "switch");
    autoRow.setAttribute("aria-checked", String(autoSync));
    autoRow.onclick = () => {
      autoSync = !autoSync;
      try { localStorage.setItem("kv_autosync", autoSync ? "1" : "0"); } catch {}
      sw.classList.toggle("on", autoSync);
      autoRow.setAttribute("aria-checked", String(autoSync));
      scheduleAutoSync();
      updateSyncUI();
      toast(autoSync ? "Auto-sync enabled (5m)" : "Manual sync mode", "ok");
    };

    const addRow = el("button", { type: "button", className: "menu-row" },
      icon("M12 5v14M5 12h14"),
      el("div", {}, el("div", { textContent: "Add Phone Booking" }), el("small", { textContent: "Log a call or WhatsApp visit manually." }))
    );
    addRow.onclick = openAddDialog;

    const csvBk = el("button", { type: "button", className: "menu-row" },
      icon("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"),
      el("div", {}, el("div", { textContent: "Download Bookings CSV" }), el("small", { textContent: `${data.bookings.length} records` }))
    );
    csvBk.onclick = () => exportCSV("bookings");

    const csvInq = el("button", { type: "button", className: "menu-row" },
      icon("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"),
      el("div", {}, el("div", { textContent: "Download Enquiries CSV" }), el("small", { textContent: `${data.inquiries.length} records` }))
    );
    csvInq.onclick = () => exportCSV("inquiries");

    const logoutRow = el("button", { type: "button", className: "menu-row", style: "color:var(--red)" },
      icon("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"),
      el("div", {}, el("div", { textContent: "Log out" }), el("small", { textContent: "Clear admin session from this device." }))
    );
    logoutRow.onclick = doLogout;

    const tips = el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Mobile App Tip" })),
      el("p", { style: "font-size:.84rem;color:var(--muted)", textContent: 'On Chrome/Safari, tap Share / Menu → "Add to Home screen" to open KASTHIVO Admin like a full-screen mobile app.' })
    );

    $("view-more").replaceChildren(el("div", { className: "menu-list" }, autoRow, addRow, csvBk, csvInq, logoutRow), tips);
  }

  // ====== MANAGE JOB BOTTOM SHEET ======
  function openJobSheet(r, sheetName) {
    const isBooking = sheetName === "Bookings";
    const phone = String(r.phone || "").replace(/\D/g, "").slice(-10);
    const photos = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    const pin = (r.location_url || "").startsWith("https://www.google.com/maps") ? r.location_url : "";
    const mapUrl = pin || ((r.address || r.area) ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((r.address || "") + " " + (r.area || "")) : "");

    const draft = { status: r.status, technician: r.technician || "", amount: r.amount || "", payment: r.payment || "Unpaid", notes: r.notes || "" };
    const dirtyTag = el("span", { className: "dirty-tag", textContent: "Unsaved changes", hidden: true });
    const markDirty = () => {
      const ch = draft.status !== r.status || draft.technician !== (r.technician || "") || String(draft.amount) !== String(r.amount || "") || draft.payment !== (r.payment || "Unpaid") || draft.notes !== (r.notes || "");
      dirtyTag.hidden = !ch;
    };

    $("jobTitle").textContent = r.name;
    $("jobSub").textContent = [r.id, isBooking && r.date ? `${niceDate(r.date)} · ${r.time}` : "Enquiry"].filter(Boolean).join(" · ");

    const body = $("jobBody");
    const infoBox = el("div", { className: "detail-box" },
      el("div", {}, el("strong", { textContent: "Service: " }), r.service || "Estimate Request"),
      el("div", {}, el("strong", { textContent: "Mobile: " }), "+91 " + phone),
      r.area && el("div", {}, el("strong", { textContent: "Area: " }), r.area),
      r.address && el("div", {}, el("strong", { textContent: "Address: " }), r.address),
      r.problem && el("div", {}, el("strong", { textContent: "Problem: " }), r.problem)
    );

    const quickRow = el("div", { className: "jc-acts" + (mapUrl ? "" : " no-map") },
      el("a", { className: "qa", href: "tel:+91" + phone, textContent: "Call" }),
      el("a", { className: "qa wa", href: `https://wa.me/91${phone}?text=${encodeURIComponent(`Hello ${r.name}, this is KASTHIVO regarding ${r.id}.`)}`, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" }),
      mapUrl && el("a", { className: "qa", href: mapUrl, target: "_blank", rel: "noopener noreferrer", textContent: "Map Pin" }),
      (() => {
        const cb = el("button", { type: "button", className: "qa", textContent: "Copy" });
        cb.onclick = () => {
          const txt = `${r.id} | ${r.name} (+91 ${phone}) | ${r.service} | ${r.date} ${r.time} | ${r.address || r.area}${pin ? " | " + pin : ""}`;
          navigator.clipboard?.writeText(txt).then(() => toast("Job details copied")).catch(() => {});
        };
        return cb;
      })()
    );

    // Status chips
    const stWrap = el("div", { className: "chip-pick" });
    const renderSt = () => {
      stWrap.replaceChildren(...STATUSES.map(s => {
        const b = el("button", { type: "button", className: "cp-btn" + (draft.status === s ? " active" : ""), textContent: s });
        b.style.setProperty("--c", COLORS[s]);
        b.onclick = () => { draft.status = s; renderSt(); markDirty(); };
        return b;
      }));
    };
    renderSt();

    const parts = [infoBox, quickRow];
    if (photos.length) {
      parts.push(el("div", { className: "field" }, el("span", { textContent: "Uploaded Photos (Private Drive)" }),
        el("div", { className: "chip-pick" }, ...photos.map((u, i) =>
          el("a", { className: "btn-ghost", href: u, target: "_blank", rel: "noopener noreferrer", textContent: `Open Photo ${i + 1}` })
        ))
      ));
    }
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Status" }), stWrap));

    if (isBooking) {
      // Technician input + quick chips from Services & Staff
      const techIn = el("input", { type: "text", value: draft.technician, placeholder: "Assign technician name", maxLength: 60 });
      techIn.oninput = () => { draft.technician = techIn.value; markDirty(); };
      const techChips = (data.staff || []).length ? el("div", { className: "chip-pick" }, ...(data.staff || []).map(s => {
        const b = el("button", { type: "button", className: "cp-btn", textContent: s.name });
        b.onclick = () => { techIn.value = s.name; draft.technician = s.name; markDirty(); };
        return b;
      })) : null;

      // Amount + Payment chips
      const amtIn = el("input", { type: "number", min: 0, inputMode: "numeric", value: draft.amount, placeholder: "Total bill ₹" });
      amtIn.oninput = () => { draft.amount = amtIn.value; markDirty(); };
      const payWrap = el("div", { className: "chip-pick" });
      const payColors = { "Unpaid": "#b91c1c", "Advance Paid": "#b45309", "Paid": "#15803d" };
      const renderPay = () => {
        payWrap.replaceChildren(...PAYMENTS.map(p => {
          const b = el("button", { type: "button", className: "cp-btn" + (draft.payment === p ? " active" : ""), textContent: p });
          b.style.setProperty("--c", payColors[p]);
          b.onclick = () => { draft.payment = p; renderPay(); markDirty(); };
          return b;
        }));
      };
      renderPay();

      parts.push(
        el("div", { className: "field" }, el("span", { textContent: "Technician" }), techIn, techChips),
        el("div", { className: "field" }, el("span", { textContent: "Total Amount (₹) & Payment" }), amtIn, payWrap)
      );
    }

    const noteIn = el("textarea", { value: draft.notes, placeholder: "Advance received, fabric code, spare parts, follow-up notes...", maxLength: 500 });
    noteIn.oninput = () => { draft.notes = noteIn.value; markDirty(); };
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Internal Notes" }), noteIn));

    body.replaceChildren(...parts);

    // Sheet footer actions
    const saveBtn = el("button", { type: "button", className: "btn-primary", textContent: "Save Changes" });
    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
      try {
        await api({ action: "update", sheet: sheetName, id: r.id, ...draft });
        Object.assign(r, draft);
        lastFingerprint = JSON.stringify(data);
        lastSyncAt = Date.now();
        $("jobDlg").close();
        renderAll();
        updateSyncUI();
        toast(`${r.id} saved ✓`, "ok");
      } catch (e) {
        saveBtn.disabled = false;
        saveBtn.textContent = "Save Changes";
        if (e.message !== "auth") toast("Not saved: " + e.message, "err");
      }
    };

    const footExtras = el("div", { className: "field-2" });
    if (isBooking) {
      const dispatchBtn = el("button", { type: "button", className: "btn-tech", textContent: "Dispatch Tech" });
      dispatchBtn.onclick = () => {
        const sm = (data.staff || []).find(s => s.name && draft.technician && s.name.toLowerCase() === draft.technician.toLowerCase());
        const tMsg = [
          `*KASTHIVO Job Dispatch — ${r.id}*`,
          "Customer: " + r.name + " (+91 " + phone + ")",
          "Service: " + r.service,
          r.date ? "Visit: " + niceDate(r.date) + " (" + r.time + ")" : "",
          "Area: " + r.area,
          r.address ? "Address: " + r.address : "",
          pin ? "Map pin: " + pin : "",
          r.problem ? "Problem: " + r.problem : ""
        ].filter(Boolean).join("\n");
        window.open((sm && sm.phone ? "https://wa.me/91" + sm.phone : "https://wa.me/") + "?text=" + encodeURIComponent(tMsg), "_blank", "noopener,noreferrer");
      };
      const invBtn = el("button", { type: "button", className: "btn-ghost", textContent: "Invoice / PDF" });
      invBtn.onclick = () => openInvoice({ ...r, ...draft });
      footExtras.append(dispatchBtn, invBtn);
    }

    $("jobFoot").replaceChildren(dirtyTag, saveBtn, isBooking ? footExtras : null);
    $("jobDlg").showModal();
  }

  // ====== PRINTABLE INVOICE ======
  function openInvoice(r) {
    const amt = Math.max(0, Number(r.amount) || 0);
    const inv = el("div", { className: "inv-sheet" },
      el("div", { className: "inv-top" },
        el("div", {}, el("h2", { textContent: "KASTHIVO" }), el("p", { className: "jc-sub", textContent: "Furniture Care & Restoration · Delhi NCR" }), el("p", { className: "jc-sub", textContent: cfg.phoneDisplay + (cfg.email ? " · " + cfg.email : "") })),
        el("div", { style: "text-align:right" }, el("strong", { textContent: r.payment === "Paid" ? "RECEIPT" : "ESTIMATE / INVOICE" }), el("p", { className: "jc-sub", textContent: "ID: " + r.id }), el("p", { className: "jc-sub", textContent: "Date: " + niceDate(day(0)) }))
      ),
      el("div", { className: "inv-grid" },
        el("div", {}, el("strong", { textContent: "Customer" }), el("p", { textContent: r.name }), el("p", { className: "jc-sub", textContent: "+91 " + String(r.phone || "").replace(/\D/g, "").slice(-10) })),
        el("div", {}, el("strong", { textContent: "Visit" }), el("p", { textContent: r.date ? niceDate(r.date) + " · " + r.time : "Price enquiry" }), el("p", { className: "jc-sub", textContent: [r.address, r.area].filter(Boolean).join(", ") }))
      ),
      el("table", { className: "inv-table" },
        el("thead", {}, el("tr", {}, el("th", { textContent: "Service / Description" }), el("th", { textContent: "Amount" }))),
        el("tbody", {}, el("tr", {}, el("td", { textContent: [r.service || "Furniture repair", r.problem].filter(Boolean).join(" — ") }), el("td", { textContent: amt ? money(amt) : "TBD" })))
      ),
      el("p", { className: "inv-total", textContent: "Total: " + (amt ? money(amt) : "To be confirmed") + " (" + (r.payment || "Unpaid") + ")" }),
      r.technician && el("p", { className: "jc-sub", textContent: "Technician: " + r.technician }),
      el("p", { className: "jc-sub", textContent: (cfg.warrantyNote || "Workmanship warranty (where applicable) is confirmed on delivery.") + " Thank you for choosing KASTHIVO!" })
    );
    $("invBody").replaceChildren(inv);

    const phone = String(r.phone || "").replace(/\D/g, "").slice(-10);
    const upiUrl = (cfg.upiId && amt > 0 && r.payment !== "Paid")
      ? `upi://pay?pa=${encodeURIComponent(cfg.upiId)}&pn=${encodeURIComponent(cfg.upiName || "KASTHIVO")}&am=${amt}&cu=INR&tn=${encodeURIComponent("KASTHIVO " + r.id)}`
      : "";
    const waText = [
      `*KASTHIVO - ${r.payment === "Paid" ? "Payment Receipt" : "Service Invoice / Estimate"}*`,
      "ID: " + r.id, "Customer: " + r.name,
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

  function exportCSV(kind) {
    const keys = ["id", "status", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url", "photos", "notes", "technician", "amount", "payment", "received"];
    const cell = v => '"' + String(v || "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const csv = [keys, ...data[kind].map(r => keys.map(k => r[k]))].map(r => r.map(cell).join(",")).join("\r\n");
    el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })), download: `kasthivo-${kind}-${day(0)}.csv` }).click();
    toast(`Downloaded ${kind} CSV`, "ok");
  }

  function openAddDialog() {
    $("aform").reset();
    $("aform").date.value = day(0);
    $("aerr").textContent = "";
    $("dlg").showModal();
  }

  function doLogout() {
    if (!demo) api({ action: "logout" }).catch(() => {});
    show(false);
    toast("Logged out");
  }

  function renderAll() {
    updateBadges();
    if (view === "home") renderHome();
    else if (view === "bookings" || view === "inquiries") renderList();
    else if (view === "staff") renderStaff();
    else if (view === "more") renderMore();
  }

  // Event Bindings
  document.querySelectorAll("[data-view]").forEach(btn => {
    btn.onclick = () => switchView(btn.dataset.view);
  });
  $("refreshBtn").onclick = () => load({ silent: false, diffOnly: false });
  $("quickSearchBtn").onclick = () => {
    if (view !== "bookings" && view !== "inquiries") switchView("bookings");
    setTimeout(() => $("q").focus(), 40);
  };
  $("q").oninput = renderList;
  $("range").onchange = renderList;
  $("addBtn").onclick = openAddDialog;
  $("sideAddBtn").onclick = openAddDialog;
  $("sideLogout").onclick = doLogout;
  $("jobClose").onclick = () => $("jobDlg").close();
  $("cancel").onclick = () => $("dlg").close();
  $("invClose").onclick = () => $("invDlg").close();
  $("invPrint").onclick = () => window.print();

  // Backdrop click closes dialogs cleanly
  ["jobDlg", "dlg", "invDlg"].forEach(id => {
    $(id).addEventListener("click", e => { if (e.target === $(id)) $(id).close(); });
  });

  // Password reveal eye
  $("pwEye").onclick = () => {
    const inp = $("pwInput");
    const showPw = inp.type === "password";
    inp.type = showPw ? "text" : "password";
    $("pwEye").setAttribute("aria-label", showPw ? "Hide password" : "Show password");
  };

  // Keyboard shortcuts on desktop
  document.addEventListener("keydown", e => {
    if ($("app").hidden) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.key === "/") { e.preventDefault(); $("quickSearchBtn").click(); }
    if (e.key.toLowerCase() === "r") load({ silent: false, diffOnly: false });
    if (e.key.toLowerCase() === "n") openAddDialog();
  });

  // Login submit
  $("lform").onsubmit = async e => {
    e.preventDefault();
    if (!URL_) return $("lerr").textContent = "Google Sheet URL not set in config.js.";
    const btn = e.submitter, pass = e.target.password.value;
    btn.disabled = true; $("lerr").textContent = "";
    try {
      remember((await api({ action: "login", password: pass })).token);
      e.target.reset();
      show(true);
      await load({ silent: true });
      toast("Welcome back!", "ok");
    } catch (err) {
      $("lerr").textContent = err instanceof TypeError || err instanceof SyntaxError ? "Could not reach server." : err.message;
    }
    btn.disabled = false;
  };

  $("demoBtn").hidden = !!URL_;
  $("demoBtn").onclick = () => { demo = true; data = demoData(); lastFingerprint = JSON.stringify(data); lastSyncAt = Date.now(); show(true); renderAll(); };

  // Add phone booking submit
  $("aform").onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true;
    $("aerr").textContent = "";
    try {
      await api({ action: "add", ...Object.fromEntries(new FormData(e.target)), id: KV_ID("KV") });
      $("dlg").close();
      await load({ silent: true });
      toast("Booking confirmed ✓", "ok");
    } catch (err) {
      $("aerr").textContent = err.message;
    }
    btn.disabled = false;
  };

  if (token && URL_) {
    show(true);
    load({ silent: true });
  }
})();
