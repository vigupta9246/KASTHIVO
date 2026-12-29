(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call", "Archived"];
  const TECH_STATUSES = ["Confirmed", "In Progress", "Completed"];
  const PAYMENTS = ["Unpaid", "Advance Paid", "Paid"];
  const PAY_MODES = ["", "Cash", "UPI", "Card", "Bank Transfer", "Mixed"];
  const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
  const SLOT_SHORT = ["10–1", "1–4", "4–7"];
  const SLOT_HOURS = [[10, 13], [13, 16], [16, 19]];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const COLORS = {
    "New": "#b45309", "Confirmed": "#6d28d9", "In Progress": "#1d4ed8",
    "Completed": "#15803d", "Cancelled": "#64748b", "Slot clash - call": "#b91c1c", "Archived": "#57534e"
  };

  const WARRANTY_STATUSES = ["Submitted", "Under Review", "Inspection Scheduled", "Approved", "Resolved", "Rejected", "Closed"];
  const WC_COLORS = {
    "Submitted": "#b45309", "Under Review": "#6d28d9", "Inspection Scheduled": "#1d4ed8",
    "Approved": "#0f766e", "Resolved": "#15803d", "Rejected": "#b91c1c", "Closed": "#57534e"
  };
  const REVIEW_STATUSES = ["Pending", "Approved", "Rejected"];
  const REV_COLORS = { "Pending": "#b45309", "Approved": "#15803d", "Rejected": "#b91c1c" };

  const AUTO_INTERVAL_MS = 5 * 60 * 1000;
  let token = "", role = "admin", techName = "", demo = false, loginRole = "admin";
  let view = "home", statusFilter = "", wcFilter = "", revFilter = "Pending", dashPeriod = "all", staffPeriod = "all", staffDayOffset = 0, exactDate = "";
  let bulkMode = false;
  const selectedIds = new Set();
  let data = { bookings: [], inquiries: [], warrantyClaims: [], reviews: [], staff: [], settings: { slotCapacity: 1, blockedDates: cfg.blockedDates || [], closedWeekdays: cfg.closedWeekdays || [] } };
  let lastFingerprint = "", lastSyncAt = 0, knownIds = new Set();
  let autoSync = false, soundOn = true, darkTheme = false;
  let syncTimer = null, clockTimer = null, toastTimer = null, undoFn = null, loading = false;

  try { token = sessionStorage.getItem("kv_admin") || ""; } catch {}
  try { role = sessionStorage.getItem("kv_role") || "admin"; } catch {}
  try { techName = sessionStorage.getItem("kv_tech") || ""; } catch {}
  try { autoSync = localStorage.getItem("kv_autosync") === "1"; } catch {}
  try { soundOn = localStorage.getItem("kv_sound") !== "0"; } catch {}
  try { darkTheme = localStorage.getItem("kv_theme") === "dark"; } catch {}

  const applyTheme = () => {
    document.documentElement.dataset.theme = darkTheme ? "dark" : "light";
  };
  applyTheme();

  const remember = (t, r = "admin", tn = "") => {
    token = t; role = r; techName = tn;
    try {
      if (t) {
        sessionStorage.setItem("kv_admin", t);
        sessionStorage.setItem("kv_role", r);
        sessionStorage.setItem("kv_tech", tn || "");
      } else {
        sessionStorage.removeItem("kv_admin");
        sessionStorage.removeItem("kv_role");
        sessionStorage.removeItem("kv_tech");
      }
    } catch {}
  };

  // IST Date/Time Helpers
  const istParts = (d = new Date()) => {
    const out = {};
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(d).forEach(p => { out[p.type] = p.value; });
    return { date: `${out.year}-${out.month}-${out.day}`, hour: Number(out.hour) % 24, minute: Number(out.minute) };
  };
  const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const niceDate = d => /^\d{4}-\d\d-\d\d$/.test(d)
    ? new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })
    : d || "";
  const shortDate = d => /^\d{4}-\d\d-\d\d$/.test(d)
    ? new Date(d + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    : d || "";
  const relDate = d => {
    if (!/^\d{4}-\d\d-\d\d$/.test(d)) return "";
    if (d === day(0)) return "Today";
    if (d === day(1)) return "Tomorrow";
    if (d === day(-1)) return "Yesterday";
    if (d < day(0)) return "Past";
    return "";
  };
  const addDaysIST = (dateStr, days) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(dateStr || "") || !(Number(days) > 0)) return "";
    const dt = new Date(dateStr + "T12:00:00+05:30");
    return new Date(dt.getTime() + Math.floor(Number(days)) * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  };
  const defaultWarrantyDays = svc => {
    if (window.KV_WARRANTY_FOR) return Number(window.KV_WARRANTY_FOR(svc).days) || 30;
    const k = String(svc || "").toLowerCase();
    if (/polish|foam|restoration/.test(k)) return 180;
    if (/wardrobe|cabinet|modular/.test(k)) return 60;
    if (/sofa|bed|chair|recliner|fabric|leather|wood|table/.test(k)) return 90;
    return 30;
  };
  const monthKey = d => /^\d{4}-\d\d/.test(d || "") ? String(d).slice(0, 7) : "";
  const monthLabel = ym => {
    const [y, m] = ym.split("-");
    return new Date(Number(y), Number(m) - 1, 15).toLocaleDateString("en-IN", { month: "short" });
  };
  const getWeekStart = () => {
    const d = new Date(day(0) + "T12:00:00+05:30");
    const wd = d.getUTCDay();
    const diff = wd === 0 ? -6 : 1 - wd;
    return new Date(d.getTime() + diff * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  };
  const money = n => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const cleanPhone = p => String(p || "").replace(/\D/g, "").slice(-10);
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
    return m < 60 ? `Synced ${m}m ago` : `Synced ${Math.floor(m / 60)}h ago`;
  };
  const balDue = r => {
    const amt = Math.max(0, Number(r.amount) || 0);
    const adv = Math.max(0, Number(r.advance) || 0);
    if (r.payment === "Paid") return 0;
    return Math.max(0, amt - adv);
  };
  const isHoliday = dateStr => {
    const s = data.settings || {};
    if ((s.blockedDates || []).includes(dateStr)) return true;
    const wd = new Date(dateStr + "T12:00:00+05:30").getUTCDay();
    return (s.closedWeekdays || []).map(Number).includes(wd);
  };

  // Safe DOM & SVG Builders (Zero innerHTML!)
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

  // Toast with optional Undo action
  const toast = (msg, type = "", onUndo = null) => {
    const t = $("toast");
    t.className = "toast" + (type ? " " + type : "");
    $("toastMsg").textContent = msg;
    const ub = $("toastUndo");
    undoFn = onUndo;
    ub.hidden = !onUndo;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; undoFn = null; }, onUndo ? 6000 : 2800);
  };

  // Gentle Web Audio API chime (no external audio files!)
  function playChime() {
    if (!soundOn) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {}
  }

  // Client-side JPEG Compressor for After-Repair Photos
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const max = 1200;
          const sc = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * sc);
          c.height = Math.round(img.height * sc);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          const url = c.toDataURL("image/jpeg", 0.78);
          resolve({ type: "image/jpeg", base64: url.split(",")[1] });
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  // API Wrapper
  async function api(params) {
    if (demo) return demoApi(params);
    const body = new URLSearchParams();
    Object.entries({ ...params, token }).forEach(([k, v]) => {
      body.set(k, typeof v === "object" ? JSON.stringify(v) : String(v ?? ""));
    });
    const r = await (await fetch(URL_, { method: "POST", body })).json();
    if (r.error === "auth") { show(false, "Session expired. Please sign in again."); throw new Error("auth"); }
    if (r.error) throw new Error(r.error);
    return r;
  }

  function demoApi(p) {
    if (p.action === "list") {
      if (role === "tech") {
        const mine = data.bookings.filter(r => (r.technician || "").toLowerCase() === techName.toLowerCase());
        return Promise.resolve({ ...data, bookings: mine, inquiries: [], role: "tech", techName });
      }
      return Promise.resolve({ ...data, role: "admin", techName: "" });
    }
    if (p.action === "update") {
      const listKey = p.sheet === "Inquiries" ? "inquiries" : "bookings";
      const r = data[listKey].find(x => x.id === p.id);
      if (r) {
        const prevSt = r.status;
        ["status", "notes", "technician", "amount", "payment", "advance", "pay_mode", "followup", "date", "time", "area", "address", "gst_pct", "line_items", "warranty_days", "completed_date"].forEach(k => {
          if (p[k] !== undefined) r[k] = p[k];
        });
        if (listKey === "bookings" && r.status === "Completed") {
          if (!r.completed_date) r.completed_date = day(0);
          if (r.warranty_days === "" || r.warranty_days === undefined || r.warranty_days === null) {
            const autoWd = defaultWarrantyDays(r.service);
            r.warranty_days = String(autoWd);
            r.history = (r.history ? r.history + "\n" : "") + `${shortDate(day(0))} · Auto-warranty: ${autoWd}d from ${r.completed_date}`;
          }
        }
        if (p.status && p.status !== prevSt) {
          r.history = (r.history ? r.history + "\n" : "") + `${shortDate(day(0))} · ${prevSt} → ${p.status}`;
        }
      }
    }
    if (p.action === "bulk_update") {
      const listKey = p.sheet === "Inquiries" ? "inquiries" : "bookings";
      const ids = Array.isArray(p.ids) ? p.ids : [];
      ids.forEach(id => {
        const r = data[listKey].find(x => x.id === id);
        if (r) {
          r.history = (r.history ? r.history + "\n" : "") + `${shortDate(day(0))} · Bulk: ${r.status} → ${p.status}`;
          r.status = p.status;
        }
      });
      return Promise.resolve({ ok: true, updated: ids.length });
    }
    if (p.action === "add") {
      data.bookings.push({
        ...p, status: "Confirmed", received: new Date().toISOString(),
        notes: p.notes || "", technician: p.technician || "", amount: p.amount || "",
        payment: "Unpaid", advance: "", pay_mode: "", followup: "", after_photos: "",
        gst_pct: "", line_items: "", history: `${shortDate(day(0))} · ${p.convert_from ? "Converted from " + p.convert_from : "Added via Admin"}`
      });
      if (p.convert_from) {
        const inq = data.inquiries.find(x => x.id === p.convert_from);
        if (inq) {
          inq.status = "Confirmed";
          inq.history = (inq.history ? inq.history + "\n" : "") + `${shortDate(day(0))} · Converted to ${p.id}`;
        }
      }
    }
    if (p.action === "upload_photo") {
      const r = data.bookings.find(x => x.id === p.id);
      const count = (p.photos || []).length || 1;
      const fake = Array.from({ length: count }, (_, i) => `https://drive.google.com/file/d/demo-after-${i + 1}/view`);
      if (r) {
        r.after_photos = [r.after_photos, ...fake].filter(Boolean).join("\n");
        r.history = (r.history ? r.history + "\n" : "") + `${shortDate(day(0))} · Added ${count} completion photo(s)`;
      }
      return Promise.resolve({ ok: true, urls: fake, after_photos: r?.after_photos || "", history: r?.history || "" });
    }
    if (p.action === "staff_save") {
      const key = (p.oldName || p.name || "").toLowerCase();
      const idx = data.staff.findIndex(s => s.name.toLowerCase() === key);
      const item = { service: p.service || "", name: p.name, phone: cleanPhone(p.phone), commission: Number(p.commission) || 0, hasPin: !!(p.pin || (idx >= 0 && data.staff[idx].hasPin)) };
      if (idx >= 0) data.staff[idx] = item; else data.staff.push(item);
      return Promise.resolve({ ok: true, staff: data.staff });
    }
    if (p.action === "staff_delete") {
      data.staff = data.staff.filter(s => s.name.toLowerCase() !== String(p.name || "").toLowerCase());
      return Promise.resolve({ ok: true, staff: data.staff });
    }
    if (p.action === "settings_save") {
      data.settings = {
        slotCapacity: Math.max(1, Math.min(20, Number(p.slotCapacity) || 1)),
        blockedDates: String(p.blockedDates || "").split(",").filter(Boolean),
        closedWeekdays: String(p.closedWeekdays || "").split(",").filter(x => x !== "").map(Number)
      };
      return Promise.resolve({ ok: true, settings: data.settings });
    }
    if (p.action === "warranty_update") {
      const c = (data.warrantyClaims || []).find(x => x.claim_id === p.claim_id);
      if (c) {
        const old = c.status;
        if (p.status) c.status = p.status;
        if (p.inspection_slot !== undefined) c.inspection_slot = p.inspection_slot;
        if (p.technician !== undefined) c.technician = p.technician;
        if (p.resolution_notes !== undefined) c.resolution_notes = p.resolution_notes;
        if (p.status && p.status !== old) {
          c.history = (c.history ? c.history + "\n" : "") + `${shortDate(day(0))} · ${old} → ${p.status}`;
        }
      }
      return Promise.resolve({ ok: true });
    }
    if (p.action === "review_update") {
      const rv = (data.reviews || []).find(x => x.id === p.id);
      if (rv) {
        rv.status = p.status;
        if (p.status === "Approved") rv.approved_date = day(0);
        else rv.approved_date = "";
      }
      return Promise.resolve({ ok: true });
    }
    if (p.action === "review_delete") {
      data.reviews = (data.reviews || []).filter(x => x.id !== p.id);
      return Promise.resolve({ ok: true });
    }
    return Promise.resolve({ ok: true });
  }

  function demoData() {
    const mk = (id, status, name, phone, service, date, time, area, problem, extra = {}) => ({
      id, status, name, phone, service, date, time, area,
      address: "Sample House 12, " + area, problem,
      notes: "", technician: "", amount: "", payment: "Unpaid",
      advance: "", pay_mode: "", followup: "", history: `${shortDate(date || day(0))} · Created`,
      location_url: "", photos: "", after_photos: "", gst_pct: "", line_items: "",
      warranty_days: "", completed_date: "",
      received: new Date().toISOString(), ...extra
    });
    const lastM = new Date(Date.now() - 35 * 864e5).toISOString();
    const twoM = new Date(Date.now() - 65 * 864e5).toISOString();
    return {
      bookings: [
        mk("KV-DEMO-01", "New", "Aarav Sharma", "9000000011", "Sofa Repair", day(0), SLOTS[0], "Dwarka", "3-seater sofa seat sagging, needs foam check.", { amount: "2800", followup: day(0) }),
        mk("KV-DEMO-02", "Confirmed", "Meera Verma", "9000000012", "Fabric Change", day(0), SLOTS[1], "Noida Sec 62", "New textured fabric for L-shape sofa.", { amount: "5500", advance: "2000", payment: "Advance Paid", pay_mode: "UPI", technician: "Rajesh Kumar", line_items: "L-Shape Fabric Change = 4500\nHigh-density Foam = 1000" }),
        mk("KV-DEMO-03", "In Progress", "Rohan Gupta", "9000000013", "Bed Repair", day(0), SLOTS[2], "Saket", "Hydraulic storage bed lid heavy.", { amount: "1800", technician: "Amit Verma" }),
        mk("KV-DEMO-04", "Completed", "Neha Kapoor", "9000000014", "Chair Repair", day(-2), SLOTS[1], "Rohini", "Loose dining chair joints (4 chairs).", { amount: "1600", advance: "1600", payment: "Paid", pay_mode: "Cash", technician: "Rajesh Kumar", warranty_days: "90", completed_date: day(-2), received: lastM }),
        mk("KV-DEMO-05", "Completed", "Karan Malhotra", "9000000015", "Furniture Polishing", day(-12), SLOTS[0], "Gurugram", "Melamine polish for 6-seater dining table.", { amount: "7200", payment: "Paid", pay_mode: "UPI", technician: "Amit Verma", warranty_days: "180", completed_date: day(-12), received: twoM }),
        mk("KV-DEMO-06", "New", "Vikram Singh", "9000000018", "Recliner Repair", day(1), SLOTS[0], "Gurugram", "Recliner lever cable snapped.")
      ],
      inquiries: [
        mk("KQ-DEMO-01", "New", "Priya Nair", "9000000016", "Furniture Polishing", "", "", "Indirapuram", "Need estimate for 6-seater dining table polish.", { followup: day(0) }),
        mk("KB-DEMO-02", "Confirmed", "Vertex Offices", "9000000017", "Corporate / B2B: AMC", "", "", "Cyber Hub", "20 office chairs gas lift & wheel check.", { gst_pct: "18" })
      ],
      warrantyClaims: [
        {
          received: new Date().toISOString(), status: "Submitted", claim_id: "WC-DEMO-01", booking_id: "KV-DEMO-04",
          name: "Neha Kapoor", phone: "9000000014", service: "Chair Repair",
          completed_date: day(-2), expiry_date: day(88),
          issue_type: "Repair came loose / failed",
          description: "One front dining chair joint started wobbling again within 2 days of repair.",
          photos: "https://drive.google.com/file/d/demo-wc-1/view\nhttps://drive.google.com/file/d/demo-wc-2/view",
          risk_level: "LOW", risk_flags: "", inspection_slot: "", technician: "Rajesh Kumar",
          resolution_notes: "", history: `${shortDate(day(0))} · Claim submitted online · Risk: LOW`
        },
        {
          received: new Date(Date.now() - 864e5).toISOString(), status: "Under Review", claim_id: "WC-DEMO-02", booking_id: "KV-DEMO-05",
          name: "Karan Malhotra", phone: "9000000015", service: "Furniture Polishing",
          completed_date: day(-12), expiry_date: day(168),
          issue_type: "Polish peeling / finish issue",
          description: "Small edge patch looks dull near corner leg.",
          photos: "https://drive.google.com/file/d/demo-wc-3/view",
          risk_level: "HIGH", risk_flags: "Duplicate photo hash (matches WC-OLD-09) | Only 1 evidence photo",
          inspection_slot: "", technician: "Amit Verma",
          resolution_notes: "Verify original before/after photos before approving.",
          history: `${shortDate(day(-1))} · Claim submitted online · Risk: HIGH\n${shortDate(day(0))} · Submitted → Under Review`
        }
      ],
      reviews: [
        {
          received: new Date().toISOString(), status: "Pending", id: "RV-DEMO-01", booking_id: "KV-DEMO-04",
          name: "Neha Kapoor", area: "Rohini", service: "Chair repair", rating: 5,
          text: "Dining chairs feel rock solid again. Arrived on time and cleaned up nicely after work.",
          consent: "Yes", verified: "Yes", admin_notes: "", approved_date: ""
        },
        {
          received: new Date(Date.now() - 3 * 864e5).toISOString(), status: "Approved", id: "RV-DEMO-02", booking_id: "KV-DEMO-05",
          name: "Karan Malhotra", area: "Gurugram", service: "Furniture polishing", rating: 5,
          text: "Dining table polish came out clean with a natural finish. Pricing was confirmed beforehand.",
          consent: "Yes", verified: "Yes", admin_notes: "", approved_date: day(-2)
        }
      ],
      staff: [
        { service: "Sofa & Recliner", name: "Rajesh Kumar", phone: "9000000001", commission: 20, hasPin: true },
        { service: "Bed & Wardrobe", name: "Amit Verma", phone: "9000000002", commission: 15, hasPin: true }
      ],
      settings: { slotCapacity: 1, blockedDates: [], closedWeekdays: [] }
    };
  }

  // Smart Sync Management
  function updateSyncUI() {
    $("syncMeta").textContent = agoLabel() + (autoSync ? " · Auto ON" : "");
    $("deskClock").textContent = clockLabel();
    const hc = $("heroClock"); if (hc) hc.textContent = clockLabel();
    $("autoDot").hidden = !autoSync;
    $("sideDot").classList.toggle("on", autoSync);
    $("sideSyncTxt").textContent = autoSync ? "Auto sync (5m)" : "Manual sync";
  }

  function scheduleAutoSync() {
    clearInterval(syncTimer);
    if (!autoSync) return;
    syncTimer = setInterval(() => {
      if (document.hidden || document.querySelector("dialog[open]") || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) || loading) return;
      load({ silent: true, diffOnly: true });
    }, AUTO_INTERVAL_MS);
  }

  async function load({ silent = false, diffOnly = false } = {}) {
    if (loading) return;
    loading = true;
    $("refreshBtn").classList.add("spinning");
    try {
      const res = await api({ action: "list" });
      if (res.role) role = res.role;
      if (res.techName !== undefined) techName = res.techName;
      const next = {
        bookings: res.bookings || [],
        inquiries: res.inquiries || [],
        warrantyClaims: res.warrantyClaims || [],
        reviews: res.reviews || [],
        staff: res.staff || [],
        settings: res.settings || data.settings
      };
      const fp = JSON.stringify(next);
      lastSyncAt = Date.now();
      if (diffOnly && fp === lastFingerprint) {
        updateSyncUI();
        loading = false;
        $("refreshBtn").classList.remove("spinning");
        return;
      }

      // Detect genuinely NEW bookings/enquiries/claims/reviews on silent background check
      const currentIds = new Set([...next.bookings.map(r => r.id), ...next.inquiries.map(r => r.id), ...next.warrantyClaims.map(c => c.claim_id), ...next.reviews.map(rv => rv.id)]);
      if (diffOnly && knownIds.size > 0) {
        let newCount = 0;
        currentIds.forEach(id => { if (!knownIds.has(id)) newCount++; });
        if (newCount > 0) {
          playChime();
          toast(`🔔 ${newCount} new request${newCount > 1 ? "s" : ""} arrived!`, "ok");
          if (typeof Notification === "function" && Notification.permission === "granted") {
            try { new Notification("KASTHIVO Admin", { body: `${newCount} new booking/enquiry/claim/review received.` }); } catch {}
          }
        }
      }
      knownIds = currentIds;
      data = next;
      lastFingerprint = fp;
      applyRoleUI();
      renderAll();
      updateSyncUI();
      if (!silent) toast("Synced with Google Sheet", "ok");
    } catch (e) {
      if (e.message !== "auth" && !silent) toast("Sync failed — check connection", "err");
    }
    loading = false;
    $("refreshBtn").classList.remove("spinning");
  }

  function applyRoleUI() {
    const isTech = role === "tech";
    $("techNote").hidden = !isTech;
    if (isTech) $("techNote").textContent = `Technician Mode — showing only jobs assigned to ${techName || "you"}.`;
    $("sideAddBtn").hidden = isTech;
    $("addBtn").hidden = isTech || ["staff", "more", "warranty", "reviews"].includes(view);
    $("bulkToggleBtn").hidden = isTech;
    document.querySelectorAll('[data-view="inquiries"], [data-view="staff"], [data-view="warranty"], [data-view="reviews"]').forEach(b => { b.hidden = isTech; });
    if (isTech && ["inquiries", "staff", "warranty", "reviews"].includes(view)) switchView("bookings");
  }

  function show(inside, errMsg = "") {
    $("login").hidden = inside;
    $("app").hidden = !inside;
    $("lerr").textContent = errMsg;
    clearInterval(syncTimer);
    clearInterval(clockTimer);
    if (!inside) {
      remember("", "admin", "");
      demo = false; knownIds = new Set(); selectedIds.clear(); bulkMode = false;
      data = { bookings: [], inquiries: [], warrantyClaims: [], reviews: [], staff: [], settings: { slotCapacity: 1, blockedDates: [], closedWeekdays: [] } };
      lastFingerprint = ""; lastSyncAt = 0;
      ["jobDlg", "dlg", "invDlg", "custDlg", "staffDlg", "wcDlg"].forEach(id => { const d = $(id); if (d && d.open) d.close(); });
      return;
    }
    $("demoNote").hidden = !demo;
    applyRoleUI();
    updateSyncUI();
    scheduleAutoSync();
    clockTimer = setInterval(updateSyncUI, 30000);
  }

  // Navigation & Badges
  function switchView(v, opts = {}) {
    if (role === "tech" && ["inquiries", "staff", "warranty", "reviews"].includes(v)) v = "bookings";
    view = v;
    if (opts.status !== undefined) statusFilter = opts.status;
    if (opts.range && $("range")) $("range").value = opts.range;
    if (opts.exactDate !== undefined) exactDate = opts.exactDate;
    if (opts.clearSearch) $("q").value = "";
    selectedIds.clear();
    bulkMode = false;
    $("bulkToggleBtn").classList.remove("active");
    $("bulkToggleBtn").textContent = "Select";
    updateBulkBar();

    const titles = { home: "Dashboard", bookings: role === "tech" ? "My Assigned Jobs" : "Bookings", inquiries: "Enquiries", warranty: "Warranty Claims", reviews: "Customer Reviews", staff: "Staff & Dispatch", more: "Settings & Tools" };
    $("viewTitle").textContent = titles[v] || "Dashboard";
    $("view-home").hidden = v !== "home";
    $("view-list").hidden = !(v === "bookings" || v === "inquiries");
    $("view-warranty").hidden = v !== "warranty";
    $("view-reviews").hidden = v !== "reviews";
    $("view-staff").hidden = v !== "staff";
    $("view-more").hidden = v !== "more";
    $("range").hidden = v !== "bookings";
    $("addBtn").hidden = role === "tech" || ["staff", "more", "warranty", "reviews"].includes(v);

    document.querySelectorAll("[data-view]").forEach(btn => btn.classList.toggle("active", btn.dataset.view === v));
    renderAll();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function updateBadges() {
    const newBk = data.bookings.filter(r => r.status === "New").length;
    const newInq = data.inquiries.filter(r => r.status === "New").length;
    const openWc = (data.warrantyClaims || []).filter(c => ["Submitted", "Under Review", "Inspection Scheduled", "Approved"].includes(c.status)).length;
    const pendRev = (data.reviews || []).filter(rv => rv.status === "Pending").length;
    const setB = (id, n) => { const e = $(id); if (e) { e.textContent = String(n); e.hidden = !n; } };
    setB("sideBkBadge", newBk); setB("mobBkBadge", newBk);
    setB("sideInqBadge", newInq); setB("mobInqBadge", newInq);
    setB("sideWcBadge", openWc);
    setB("sideRevBadge", pendRev);
  }

  function inPeriod(rec, period) {
    if (period === "all") return true;
    const dStr = rec.date || (rec.received || "").slice(0, 10);
    if (!dStr) return false;
    const today = day(0);
    if (period === "today") return dStr === today;
    if (period === "week") return dStr >= getWeekStart() && dStr <= today;
    const ym = dStr.slice(0, 7);
    const curYm = today.slice(0, 7);
    if (period === "month") return ym === curYm;
    if (period === "lastmonth") {
      const dt = new Date(today + "T12:00:00+05:30");
      dt.setUTCDate(1);
      dt.setUTCMonth(dt.getUTCMonth() - 1);
      const lastYm = dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
      return ym === lastYm;
    }
    return true;
  }

  // ====== HOME / DASHBOARD VIEW ======
  function renderHome() {
    const isTech = role === "tech";
    const allB = data.bookings.filter(r => r.status !== "Archived");
    const periodB = allB.filter(r => inPeriod(r, dashPeriod));
    const active = periodB.filter(r => r.status !== "Cancelled");
    const allActive = allB.filter(r => r.status !== "Cancelled");
    const today = day(0);
    const nowH = istParts().hour;

    const kids = [];

    // Restricted Tech Dashboard (NO revenue numbers!)
    if (isTech) {
      const myToday = allActive.filter(r => r.date === today);
      const myPending = allActive.filter(r => !["Completed", "Cancelled"].includes(r.status));
      kids.push(el("div", { className: "hero-dash" },
        el("div", { className: "hero-top" },
          el("div", {}, el("h3", { textContent: `${greeting()}, ${techName || "Technician"}` }), el("p", { textContent: `${myToday.length} visit(s) today · ${myPending.length} active job(s)` })),
          el("span", { className: "hero-clock", id: "heroClock", textContent: clockLabel() })
        )
      ));
    } else {
      // Period Filter Pills
      const periods = [["all", "All Time"], ["today", "Today"], ["week", "This Week"], ["month", "This Month"], ["lastmonth", "Last Month"]];
      kids.push(el("div", { className: "period-bar" }, ...periods.map(([k, lbl]) => {
        const b = el("button", { type: "button", className: "p-chip" + (dashPeriod === k ? " active" : ""), textContent: lbl });
        b.onclick = () => { dashPeriod = k; renderHome(); };
        return b;
      })));

      const paid = active.reduce((s, r) => s + (r.payment === "Paid" ? (Number(r.amount) || 0) : (Number(r.advance) || 0)), 0);
      const advCount = active.filter(r => r.payment === "Advance Paid").reduce((s, r) => s + (Number(r.advance) || 0), 0);
      const due = active.reduce((s, r) => s + balDue(r), 0);
      const totalVal = paid + due;
      const collectPct = totalVal ? Math.round((paid / totalVal) * 100) : 0;

      kids.push(el("div", { className: "hero-dash" },
        el("div", { className: "hero-top" },
          el("div", {},
            el("h3", { textContent: greeting() + ", Team KASTHIVO" }),
            el("p", { textContent: `${allActive.filter(r => r.date === today).length} visit(s) today · ${active.length} active in period` })
          ),
          el("span", { className: "hero-clock", id: "heroClock", textContent: clockLabel() })
        ),
        el("div", { className: "hero-money" },
          el("div", { className: "hm-item accent" }, el("span", { textContent: "Collected" }), el("b", { textContent: money(paid) })),
          el("div", { className: "hm-item" }, el("span", { textContent: "Advances" }), el("b", { textContent: money(advCount) })),
          el("div", { className: "hm-item" }, el("span", { textContent: "Balance Due" }), el("b", { textContent: money(due) }))
        ),
        el("div", { style: "display:grid;gap:5px" },
          el("div", { className: "collect-meta" }, el("span", { textContent: "Payment collection progress" }), el("span", { textContent: collectPct + "% collected" })),
          el("div", { className: "collect-track" }, el("div", { className: "collect-fill", style: `width:${collectPct}%` }))
        )
      ));

      const newBk = allB.filter(r => r.status === "New").length;
      const overdue = allActive.filter(r => r.date && r.date < today && r.status !== "Completed").length;
      if (newBk > 0 || overdue > 0) {
        const msg = [newBk ? `${newBk} new booking${newBk > 1 ? "s" : ""} to confirm` : "", overdue ? `${overdue} past-due visit${overdue > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
        const strip = el("button", { type: "button", className: "alert-strip" },
          icon("M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"),
          el("span", { textContent: msg }), el("span", { className: "go", textContent: "Review →" })
        );
        strip.onclick = () => switchView("bookings", { status: newBk ? "New" : "", range: newBk ? "all" : "overdue", exactDate: "", clearSearch: true });
        kids.push(strip);
      }

      const fuCount = [...allActive, ...data.inquiries.filter(r => !["Cancelled", "Archived"].includes(r.status))].filter(r => r.followup && r.followup <= today).length;
      if (fuCount > 0) {
        const fuStrip = el("button", { type: "button", className: "alert-strip fu" },
          icon("M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"),
          el("span", { textContent: `${fuCount} follow-up${fuCount > 1 ? "s" : ""} due today` }),
          el("span", { className: "go", textContent: "Open →" })
        );
        fuStrip.onclick = () => switchView("bookings", { status: "", range: "followup", exactDate: "", clearSearch: true });
        kids.push(fuStrip);
      }

      const openClaims = (data.warrantyClaims || []).filter(c => ["Submitted", "Under Review", "Inspection Scheduled", "Approved"].includes(c.status));
      if (openClaims.length > 0) {
        const highCnt = openClaims.filter(c => c.risk_level === "HIGH").length;
        const wcStrip = el("button", { type: "button", className: "alert-strip wc" },
          icon("M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"),
          el("span", { textContent: `${openClaims.length} open warranty claim${openClaims.length > 1 ? "s" : ""}${highCnt ? ` (${highCnt} HIGH risk)` : ""}` }),
          el("span", { className: "go", textContent: "Verify →" })
        );
        wcStrip.onclick = () => switchView("warranty");
        kids.push(wcStrip);
      }

      const pendRevs = (data.reviews || []).filter(rv => rv.status === "Pending");
      if (pendRevs.length > 0) {
        const revStrip = el("button", { type: "button", className: "alert-strip rev" },
          icon("M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"),
          el("span", { textContent: `${pendRevs.length} customer review${pendRevs.length > 1 ? "s" : ""} waiting for approval` }),
          el("span", { className: "go", textContent: "Review →" })
        );
        revStrip.onclick = () => switchView("reviews");
        kids.push(revStrip);
      }
    }

    const todayJobs = allActive.filter(r => r.date === today);
    const upcoming = allActive.filter(r => r.date >= today && r.status !== "Completed").length;
    const newBk = allB.filter(r => r.status === "New").length;
    const newInq = data.inquiries.filter(r => r.status === "New").length;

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
        () => switchView("bookings", { status: "", range: "today", exactDate: "", clearSearch: true })),
      kpi(newBk, "New Bookings", "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0", true,
        () => switchView("bookings", { status: "New", range: "all", exactDate: "", clearSearch: true })),
      kpi(upcoming, "Upcoming Visits", "M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", false,
        () => switchView("bookings", { status: "", range: "upcoming", exactDate: "", clearSearch: true })),
      !isTech && kpi(newInq, "New Enquiries", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", true,
        () => switchView("inquiries", { status: "New", exactDate: "", clearSearch: true }))
    ));

    // 7-Day Mini Calendar Strip
    const cal = el("div", { className: "cal-strip" });
    for (let i = 0; i < 7; i++) {
      const ds = day(i);
      const dt = new Date(ds + "T12:00:00+05:30");
      const cnt = allActive.filter(r => r.date === ds).length;
      const hol = isHoliday(ds);
      const cell = el("button", {
        type: "button",
        className: "cal-day" + (i === 0 ? " today" : "") + (cnt ? " has" : "") + (hol ? " holiday" : "")
      },
        el("small", { textContent: dt.toLocaleDateString("en-IN", { weekday: "short" }) }),
        el("b", { textContent: String(dt.getUTCDate()) }),
        el("span", { className: "cd-cnt", textContent: hol ? "OFF" : String(cnt) })
      );
      cell.onclick = () => switchView("bookings", { status: "", range: "all", exactDate: ds, clearSearch: true });
      cal.append(cell);
    }
    kids.push(el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Next 7 Days" })),
      cal
    ));

    // Today's Time-Slot Schedule Timeline
    const tl = el("div", { className: "timeline" });
    SLOTS.forEach((slot, i) => {
      const [sh, eh] = SLOT_HOURS[i];
      const badge = nowH >= sh && nowH < eh ? el("span", { className: "slot-pill now", textContent: "NOW" })
        : nowH < sh ? el("span", { className: "slot-pill next", textContent: "NEXT" })
          : el("span", { className: "slot-pill past", textContent: "DONE" });
      const items = todayJobs.filter(r => r.time === slot);
      const grp = el("div", { className: "slot-group" },
        el("div", { className: "slot-lbl" }, el("span", { textContent: slot }), badge)
      );
      if (!items.length) grp.append(el("div", { className: "tl-empty", textContent: "No visit scheduled" }));
      else items.forEach(r => {
        const item = el("button", { type: "button", className: "tl-item" },
          el("div", { className: "tl-main" },
            el("b", { textContent: `${r.name} · ${r.service}` }),
            el("span", { textContent: [r.area, !isTech ? (r.technician || "Unassigned") : "", !isTech && r.amount ? money(r.amount) : ""].filter(Boolean).join(" · ") })
          ),
          el("span", { className: "pill", textContent: r.status, style: `background:${COLORS[r.status] || "#64748b"}` })
        );
        item.style.setProperty("--c", COLORS[r.status] || "#a9561b");
        item.onclick = () => openJobSheet(r, "Bookings");
        grp.append(item);
      });
      tl.append(grp);
    });
    const seeAllBtn = el("button", { type: "button", textContent: "All bookings →" });
    seeAllBtn.onclick = () => switchView("bookings", { status: "", range: "all", exactDate: "" });
    kids.push(el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Today's Schedule" }), seeAllBtn),
      tl
    ));

    if (!isTech) {
      // Chart 1: Status Donut
      const groups = ["New", "Confirmed", "In Progress", "Completed", "Cancelled"];
      const counts = groups.map(g => periodB.filter(r => r.status === g).length);
      const total = counts.reduce((a, c) => a + c, 0) || 1;
      const donut = svgEl("svg", { class: "donut-svg", width: 120, height: 120, viewBox: "0 0 120 120" });
      const rad = 42, circ = 2 * Math.PI * rad;
      let off = 0;
      donut.append(svgEl("circle", { cx: 60, cy: 60, r: rad, fill: "none", stroke: "#e6ddd0", "stroke-width": 16 }));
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

      // Chart 2: Top Services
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
          : el("p", { className: "tl-empty", textContent: "No bookings in this period." })
      );

      // Chart 3: Monthly Revenue (Last 6 Months)
      const months = [];
      for (let i = 5; i >= 0; i--) {
        const dt = new Date(today + "T12:00:00+05:30");
        dt.setUTCDate(1);
        dt.setUTCMonth(dt.getUTCMonth() - i);
        months.push(dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7));
      }
      const mVals = months.map(ym => allActive
        .filter(r => monthKey(r.date || r.received) === ym)
        .reduce((s, r) => s + (r.payment === "Paid" ? (Number(r.amount) || 0) : (Number(r.advance) || 0)), 0));
      const maxM = Math.max(...mVals, 1);
      const revCard = el("div", { className: "sec-card" },
        el("div", { className: "sec-head" }, el("h3", { textContent: "Monthly Collected (6M)" })),
        el("div", { className: "mchart" }, ...months.map((ym, i) =>
          el("div", { className: "mbar-col" },
            el("span", { className: "mbar-val", textContent: mVals[i] ? (mVals[i] >= 1000 ? `${Math.round(mVals[i] / 100) / 10}k` : String(mVals[i])) : "—" }),
            el("div", { className: "mbar-track" }, el("div", { className: "mbar-fill", style: `height:${mVals[i] ? Math.max(8, Math.round((mVals[i] / maxM) * 100)) : 0}%` })),
            el("span", { className: "mbar-lbl", textContent: monthLabel(ym) })
          )
        ))
      );

      // Chart 4: Area-wise Demand (Top 6 localities)
      const areaMap = {};
      active.forEach(r => { const a = (r.area || "Unspecified").trim(); areaMap[a] = (areaMap[a] || 0) + 1; });
      const topAreas = Object.entries(areaMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
      const maxA = topAreas[0]?.[1] || 1;
      const areaCard = el("div", { className: "sec-card" },
        el("div", { className: "sec-head" }, el("h3", { textContent: "Area-wise Demand" })),
        topAreas.length
          ? el("div", { className: "svc-bars" }, ...topAreas.map(([name, cnt]) =>
              el("div", { className: "svc-row" },
                el("div", { className: "svc-meta" }, el("span", { textContent: name }), el("span", { textContent: String(cnt) })),
                el("div", { className: "svc-track" }, el("div", { className: "svc-fill", style: `width:${Math.round((cnt / maxA) * 100)}%;background:linear-gradient(90deg,#1d4ed8,#6d28d9)` }))
              )
            ))
          : el("p", { className: "tl-empty", textContent: "No area data yet." })
      );

      kids.push(el("div", { className: "charts-grid" }, donutCard, svcCard));
      kids.push(el("div", { className: "charts-grid charts-grid-4" }, revCard, areaCard));
    }

    $("view-home").replaceChildren(...kids);
  }

  // ====== LIST VIEW (Bookings & Enquiries) ======
  const getListSource = () => view === "inquiries" ? data.inquiries : data.bookings;

  function filteredRows() {
    const src = getListSource();
    const q = $("q").value.trim().toLowerCase();
    const range = view === "bookings" ? $("range").value : "all";
    const today = day(0);
    const rows = src.filter(r => {
      if (statusFilter ? r.status !== statusFilter : r.status === "Archived") return false;
      if (exactDate && view === "bookings" && r.date !== exactDate) return false;
      if (view === "bookings" && !exactDate) {
        if (range === "today" && r.date !== today) return false;
        if (range === "upcoming" && !(r.date >= today && !["Completed", "Cancelled", "Archived"].includes(r.status))) return false;
        if (range === "overdue" && !(r.date && r.date < today && !["Completed", "Cancelled", "Archived"].includes(r.status))) return false;
        if (range === "unpaid" && !(!["Cancelled", "Archived"].includes(r.status) && r.payment !== "Paid" && (Number(r.amount) > 0 || r.status === "Completed"))) return false;
        if (range === "followup" && !(!["Cancelled", "Archived"].includes(r.status) && r.followup && r.followup <= today)) return false;
      }
      if (q && ![r.name, r.phone, r.area, r.id, r.service, r.technician, r.problem].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
    const slotKey = r => (r.date || "9999-99-99") + SLOTS.indexOf(r.time);
    return rows.sort((a, b) => range === "all" && !exactDate ? (b.received || "").localeCompare(a.received || "") : slotKey(a).localeCompare(slotKey(b)));
  }

  function renderChips() {
    const src = getListSource();
    const chips = [
      { val: "", label: "All", count: src.filter(r => r.status !== "Archived").length },
      ...STATUSES.map(s => ({ val: s, label: s, count: src.filter(r => r.status === s).length })).filter(c => c.count > 0 || ["New", "Confirmed", "In Progress", "Completed"].includes(c.val))
    ];
    $("statusChips").replaceChildren(...chips.map(c => {
      const btn = el("button", { type: "button", className: "fchip" + (statusFilter === c.val ? " active" : "") },
        el("span", { textContent: c.label }), el("span", { className: "cnt", textContent: String(c.count) })
      );
      btn.onclick = () => { statusFilter = c.val; renderList(); };
      return btn;
    }));
  }

  function updateBulkBar() {
    const n = selectedIds.size;
    $("bulkBar").hidden = !(bulkMode && n > 0);
    $("bulkCount").textContent = `${n} selected`;
  }

  function jobCard(r, phoneCounts) {
    const isBooking = view === "bookings";
    const isTech = role === "tech";
    const phone = cleanPhone(r.phone);
    const isDup = isBooking && !isTech && !["Cancelled", "Archived"].includes(r.status) && (phoneCounts[phone] || 0) > 1;
    const pin = /^https:\/\/www\.google\.com\/maps(?:\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?|\/)/.test(r.location_url || "") ? r.location_url : "";
    const mapUrl = pin || ((r.address || r.area) ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((r.address || "") + " " + (r.area || "")) : "");
    const hello = `Hello ${r.name}, this is KASTHIVO about your ${isBooking ? `booking ${r.id} on ${niceDate(r.date)}, ${r.time}` : `estimate request ${r.id}`}.`;

    const rTag = isBooking ? relDate(r.date) : "";
    const overdue = isBooking && r.date && r.date < day(0) && !["Completed", "Cancelled", "Archived"].includes(r.status);
    const payCls = r.payment === "Paid" ? "paid" : r.payment === "Advance Paid" ? "adv" : "unpaid";

    const meta = [];
    if (isDup) {
      const db = el("button", { type: "button", className: "meta-pill dup btn", textContent: `Repeat (${phoneCounts[phone]})` });
      db.onclick = () => openCustomerHistory(phone, r.name);
      meta.push(db);
    }
    if (!isTech && r.technician) meta.push(el("span", { className: "meta-pill tech", textContent: "Tech: " + r.technician }));
    if (!isTech && r.amount) meta.push(el("span", { className: "meta-pill " + payCls, textContent: money(r.amount) + " · " + (r.payment || "Unpaid") }));
    if (!isTech && Number(r.advance) > 0 && balDue(r) > 0) meta.push(el("span", { className: "meta-pill bal", textContent: "Bal " + money(balDue(r)) }));
    if (r.followup && !["Cancelled", "Archived"].includes(r.status)) meta.push(el("span", { className: "meta-pill fu", textContent: "FU " + shortDate(r.followup) }));
    const custPhotos = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/")).length;
    const afterPhotos = (r.after_photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/")).length;
    if (custPhotos) meta.push(el("span", { className: "meta-pill", textContent: `📷 ${custPhotos}` }));
    if (afterPhotos) meta.push(el("span", { className: "meta-pill paid", textContent: `After ${afterPhotos}` }));

    const manageBtn = el("button", { type: "button", className: "qa manage", textContent: "Manage →" });
    manageBtn.onclick = () => openJobSheet(r, isBooking ? "Bookings" : "Inquiries");

    const acts = el("div", { className: "jc-acts" + (mapUrl ? "" : " no-map") },
      el("a", { className: "qa", href: "tel:+91" + phone, textContent: "Call" }),
      el("a", { className: "qa wa", href: `https://wa.me/91${phone}?text=${encodeURIComponent(hello)}`, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" }),
      mapUrl && el("a", { className: "qa", href: mapUrl, target: "_blank", rel: "noopener noreferrer", textContent: "Map" }),
      manageBtn
    );

    const cb = bulkMode && !isTech ? el("input", { type: "checkbox", className: "bulk-cb", checked: selectedIds.has(r.id), "aria-label": "Select " + r.id }) : null;
    if (cb) {
      cb.onchange = () => {
        if (cb.checked) selectedIds.add(r.id); else selectedIds.delete(r.id);
        card.classList.toggle("selected", cb.checked);
        updateBulkBar();
      };
    }

    const card = el("article", { className: "jcard" + (selectedIds.has(r.id) ? " selected" : "") },
      el("div", { className: "jc-top" },
        el("div", { className: "jc-when" },
          cb,
          el("span", { textContent: isBooking && r.date ? `${niceDate(r.date)} · ${r.time}` : r.id }),
          overdue ? el("span", { className: "rel-tag overdue", textContent: "Past due" })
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
    $("exactDateBar").hidden = !exactDate || view !== "bookings";
    if (exactDate) $("exactDateTxt").textContent = "Showing: " + niceDate(exactDate);
    const rows = filteredRows();
    $("resCount").textContent = `${rows.length} result${rows.length === 1 ? "" : "s"}`;
    const phoneCounts = {};
    data.bookings.filter(r => !["Cancelled", "Archived"].includes(r.status)).forEach(r => {
      const ph = cleanPhone(r.phone);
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

  // ====== CUSTOMER HISTORY SHEET ======
  function openCustomerHistory(phone, name) {
    const clean = cleanPhone(phone);
    const bk = data.bookings.filter(r => cleanPhone(r.phone) === clean);
    const inq = data.inquiries.filter(r => cleanPhone(r.phone) === clean);
    const active = bk.filter(r => !["Cancelled", "Archived"].includes(r.status));
    const totalSpend = active.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const totalDue = active.reduce((s, r) => s + balDue(r), 0);

    $("custTitle").textContent = name || "Customer History";
    $("custSub").textContent = `+91 ${clean} · ${bk.length} booking(s), ${inq.length} enquiry(s)`;

    const items = [
      el("div", { className: "cust-stats" },
        el("div", { className: "staff-stat" }, el("b", { textContent: String(bk.length + inq.length) }), el("span", { textContent: "Total Jobs" })),
        el("div", { className: "staff-stat" }, el("b", { textContent: money(totalSpend) }), el("span", { textContent: "Total Value" })),
        el("div", { className: "staff-stat" }, el("b", { textContent: money(totalDue), style: totalDue ? "color:var(--red)" : "" }), el("span", { textContent: "Pending Due" }))
      )
    ];

    const all = [...bk.map(r => ({ r, sh: "Bookings" })), ...inq.map(r => ({ r, sh: "Inquiries" }))]
      .sort((a, b) => (b.r.received || "").localeCompare(a.r.received || ""));
    all.forEach(({ r, sh }) => {
      const btn = el("button", { type: "button", className: "cust-row" },
        el("div", {},
          el("strong", { textContent: `${r.id} · ${r.service || "Enquiry"}` }),
          el("p", { className: "jc-sub", textContent: [r.date ? `${niceDate(r.date)} · ${r.time}` : sh, r.amount ? money(r.amount) : ""].filter(Boolean).join(" · ") })
        ),
        el("span", { className: "pill", textContent: r.status, style: `background:${COLORS[r.status] || "#64748b"}` })
      );
      btn.onclick = () => { $("custDlg").close(); openJobSheet(r, sh); };
      items.push(btn);
    });
    $("custBody").replaceChildren(...items);
    $("custDlg").showModal();
  }

  // ====== STAFF & DISPATCH VIEW ======
  function openStaffDlg(member = null) {
    $("sform").reset();
    $("serr").textContent = "";
    $("staffDlgTitle").textContent = member ? "Edit Technician" : "Add Technician";
    $("staffOldName").value = member ? member.name : "";
    if (member) {
      $("sform").name.value = member.name || "";
      $("sform").service.value = member.service || "";
      $("sform").phone.value = member.phone || "";
      $("sform").commission.value = member.commission || "";
    }
    $("staffDlg").showModal();
  }

  function renderStaff() {
    const staff = data.staff || [];
    const addBtn = el("button", { type: "button", className: "btn-mini active", textContent: "+ Add Staff" });
    addBtn.onclick = () => openStaffDlg(null);

    const periodSel = el("div", { className: "period-bar" }, ...[["all", "All Time"], ["month", "This Month"], ["lastmonth", "Last Month"]].map(([k, lbl]) => {
      const b = el("button", { type: "button", className: "p-chip" + (staffPeriod === k ? " active" : ""), textContent: lbl });
      b.onclick = () => { staffPeriod = k; renderStaff(); };
      return b;
    }));

    const out = [el("div", { className: "staff-head-bar" }, periodSel, addBtn)];

    if (!staff.length) {
      out.push(el("div", { className: "empty-state" },
        el("b", { textContent: "No technicians added yet" }),
        el("span", { textContent: "Tap '+ Add Staff' above to add technicians, phones, commission %, and login PIN." })
      ));
      $("view-staff").replaceChildren(...out);
      return;
    }

    // Slot Availability Schedule Board (Today / Tomorrow)
    const targetDay = day(staffDayOffset);
    const dayToggle = el("div", { className: "field-2", style: "width:auto" },
      (() => { const b = el("button", { type: "button", className: "btn-mini" + (staffDayOffset === 0 ? " active" : ""), textContent: "Today" }); b.onclick = () => { staffDayOffset = 0; renderStaff(); }; return b; })(),
      (() => { const b = el("button", { type: "button", className: "btn-mini" + (staffDayOffset === 1 ? " active" : ""), textContent: "Tomorrow" }); b.onclick = () => { staffDayOffset = 1; renderStaff(); }; return b; })()
    );
    const boardRows = [
      el("div", { className: "sched-row" }, el("span", { className: "sched-hdr", style: "text-align:left", textContent: "Technician" }), ...SLOT_SHORT.map(s => el("span", { className: "sched-hdr", textContent: s }))),
      ...staff.map(s => el("div", { className: "sched-row" },
        el("span", { className: "sched-name", textContent: s.name }),
        ...SLOTS.map(slot => {
          const hit = data.bookings.find(r => r.date === targetDay && r.time === slot && (r.technician || "").toLowerCase() === s.name.toLowerCase() && !["Cancelled", "Archived"].includes(r.status));
          return el("span", { className: "sched-slot" + (hit ? " busy" : ""), textContent: hit ? hit.area || hit.name : "Free", title: hit ? `${hit.name} (${hit.service})` : "Available" });
        })
      ))
    ];
    out.push(el("div", { className: "sec-card sched-board" },
      el("div", { className: "sec-head" }, el("h3", { textContent: `Slot Board · ${shortDate(targetDay)}` }), dayToggle),
      ...boardRows
    ));

    // Staff Performance & CRUD Cards
    const cards = staff.map(s => {
      const mine = data.bookings.filter(r => (r.technician || "").toLowerCase() === s.name.toLowerCase() && r.status !== "Archived" && inPeriod(r, staffPeriod));
      const active = mine.filter(r => !["Completed", "Cancelled"].includes(r.status)).length;
      const doneJobs = mine.filter(r => r.status === "Completed");
      const rev = doneJobs.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      const comm = Number(s.commission) || 0;
      const commAmt = comm > 0 ? Math.round((rev * comm) / 100) : 0;

      const editBtn = el("button", { type: "button", className: "btn-mini", textContent: "Edit" });
      editBtn.onclick = () => openStaffDlg(s);
      const delBtn = el("button", { type: "button", className: "btn-mini", style: "color:var(--red)", textContent: "Remove" });
      delBtn.onclick = async () => {
        if (!confirm(`Remove ${s.name} from staff list?`)) return;
        try {
          const res = await api({ action: "staff_delete", name: s.name });
          data.staff = res.staff || data.staff.filter(x => x.name !== s.name);
          lastFingerprint = JSON.stringify(data);
          renderStaff();
          toast(`${s.name} removed`, "ok");
        } catch (e) { toast("Failed: " + e.message, "err"); }
      };

      return el("div", { className: "staff-card" },
        el("div", { className: "staff-top" },
          el("div", { className: "avatar", textContent: (s.name[0] || "T").toUpperCase() }),
          el("div", { style: "flex:1;min-width:0" },
            el("strong", { textContent: s.name, style: "font-size:1rem" }),
            el("p", { className: "jc-sub", textContent: [s.service, s.phone ? "+91 " + s.phone : "", s.hasPin ? "PIN active" : ""].filter(Boolean).join(" · ") })
          ),
          editBtn, delBtn
        ),
        el("div", { className: "cust-stats" },
          el("div", { className: "staff-stat" }, el("b", { textContent: String(active) }), el("span", { textContent: "Active" })),
          el("div", { className: "staff-stat" }, el("b", { textContent: String(doneJobs.length) }), el("span", { textContent: "Done" })),
          el("div", { className: "staff-stat" }, el("b", { textContent: money(rev), style: "font-size:1rem" }), el("span", { textContent: comm > 0 ? `Est. ${money(commAmt)}` : "Revenue" }))
        ),
        s.phone && el("div", { className: "field-2" },
          el("a", { className: "btn-ghost", href: "tel:+91" + s.phone, textContent: "Call" }),
          el("a", { className: "btn-wa", href: "https://wa.me/91" + s.phone, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" })
        )
      );
    });
    out.push(el("div", { className: "staff-grid" }, ...cards));
    $("view-staff").replaceChildren(...out);
  }

  // ====== MORE / SETTINGS VIEW ======
  function renderMore() {
    const isTech = role === "tech";
    const mkSwitchRow = (title, sub, icoD, val, onToggle) => {
      const sw = el("div", { className: "switch" + (val ? " on" : "") });
      const row = el("button", { type: "button", className: "menu-row" },
        icon(icoD), el("div", {}, el("div", { textContent: title }), el("small", { textContent: sub })),
        el("div", { className: "menu-right" }, sw)
      );
      row.setAttribute("role", "switch");
      row.setAttribute("aria-checked", String(val));
      row.onclick = () => { const nv = onToggle(); sw.classList.toggle("on", nv); row.setAttribute("aria-checked", String(nv)); };
      return row;
    };

    const autoRow = mkSwitchRow(
      "Auto-sync (every 5 min)", "Checks quietly in background; alerts on new requests.",
      "M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15",
      autoSync, () => {
        autoSync = !autoSync;
        try { localStorage.setItem("kv_autosync", autoSync ? "1" : "0"); } catch {}
        scheduleAutoSync(); updateSyncUI();
        toast(autoSync ? "Auto-sync enabled (5m)" : "Manual sync mode", "ok");
        return autoSync;
      }
    );
    const soundRow = mkSwitchRow(
      "New-Booking Sound Alert", "Gentle chime when auto-sync finds a new request.",
      "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0",
      soundOn, () => {
        soundOn = !soundOn;
        try { localStorage.setItem("kv_sound", soundOn ? "1" : "0"); } catch {}
        if (soundOn) playChime();
        return soundOn;
      }
    );
    const themeRow = mkSwitchRow(
      "Espresso Dark Mode", "Comfortable low-glare theme for evening use.",
      "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
      darkTheme, () => {
        darkTheme = !darkTheme;
        try { localStorage.setItem("kv_theme", darkTheme ? "dark" : "light"); } catch {}
        applyTheme();
        return darkTheme;
      }
    );

    const rows = [autoRow, soundRow, themeRow];
    if (!isTech) {
      const openWc = (data.warrantyClaims || []).filter(c => ["Submitted", "Under Review", "Inspection Scheduled", "Approved"].includes(c.status)).length;
      const wcRow = el("button", { type: "button", className: "menu-row" },
        icon("M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"),
        el("div", {}, el("div", { textContent: "Warranty Claims" }), el("small", { textContent: "Verify claims, risk flags & private photo evidence." })),
        openWc ? el("div", { className: "menu-right" }, el("span", { className: "menu-badge", textContent: String(openWc) })) : null
      );
      wcRow.onclick = () => switchView("warranty");
      const pendRev = (data.reviews || []).filter(rv => rv.status === "Pending").length;
      const revRow = el("button", { type: "button", className: "menu-row" },
        icon("M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"),
        el("div", {}, el("div", { textContent: "Reviews Approval" }), el("small", { textContent: "Approve, hide, or delete customer reviews before publishing." })),
        pendRev ? el("div", { className: "menu-right" }, el("span", { className: "menu-badge", textContent: String(pendRev) })) : null
      );
      revRow.onclick = () => switchView("reviews");
      rows.unshift(revRow, wcRow);
    }

    if (typeof Notification === "function" && Notification.permission !== "granted") {
      const notifRow = el("button", { type: "button", className: "menu-row" },
        icon("M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"),
        el("div", {}, el("div", { textContent: "Enable Browser Notifications" }), el("small", { textContent: "Show desktop/mobile alert on new bookings." }))
      );
      notifRow.onclick = () => Notification.requestPermission().then(p => toast(p === "granted" ? "Notifications enabled ✓" : "Permission declined"));
      rows.push(notifRow);
    }

    if (!isTech) {
      const addRow = el("button", { type: "button", className: "menu-row" },
        icon("M12 5v14M5 12h14"),
        el("div", {}, el("div", { textContent: "Add Phone Booking" }), el("small", { textContent: "Log a call or WhatsApp visit manually." }))
      );
      addRow.onclick = () => openAddDialog();
      const csvBk = el("button", { type: "button", className: "menu-row" },
        icon("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"),
        el("div", {}, el("div", { textContent: "Download Bookings CSV" }), el("small", { textContent: `${data.bookings.length} records` }))
      );
      csvBk.onclick = () => exportCSV("bookings", data.bookings);
      const csvInq = el("button", { type: "button", className: "menu-row" },
        icon("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"),
        el("div", {}, el("div", { textContent: "Download Enquiries CSV" }), el("small", { textContent: `${data.inquiries.length} records` }))
      );
      csvInq.onclick = () => exportCSV("inquiries", data.inquiries);
      rows.push(addRow, csvBk, csvInq);
    }

    const logoutRow = el("button", { type: "button", className: "menu-row", style: "color:var(--red)" },
      icon("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"),
      el("div", {}, el("div", { textContent: "Log out" }), el("small", { textContent: "Clear session from this device." }))
    );
    logoutRow.onclick = doLogout;
    rows.push(logoutRow);

    const out = [el("div", { className: "menu-list" }, ...rows)];

    // Booking Rules & Holidays Control (Admin only)
    if (!isTech) {
      const s = data.settings || { slotCapacity: 1, blockedDates: [], closedWeekdays: [] };
      let draftClosed = [...(s.closedWeekdays || []).map(Number)];
      let draftBlocked = [...(s.blockedDates || [])];
      const capIn = el("input", { type: "number", min: 1, max: 20, value: s.slotCapacity || 1 });
      const wdWrap = el("div", { className: "wd-pills" });
      const renderWd = () => wdWrap.replaceChildren(...WEEKDAYS.map((name, idx) => {
        const b = el("button", { type: "button", className: "wd-btn" + (draftClosed.includes(idx) ? " closed" : ""), textContent: draftClosed.includes(idx) ? name + " (OFF)" : name });
        b.onclick = () => {
          draftClosed = draftClosed.includes(idx) ? draftClosed.filter(x => x !== idx) : [...draftClosed, idx];
          renderWd();
        };
        return b;
      }));
      renderWd();

      const holWrap = el("div", { className: "chip-pick" });
      const renderHol = () => holWrap.replaceChildren(...(draftBlocked.length
        ? draftBlocked.map(d => {
            const x = el("button", { type: "button", textContent: "×", "aria-label": "Remove " + d });
            x.onclick = () => { draftBlocked = draftBlocked.filter(v => v !== d); renderHol(); };
            return el("span", { className: "hol-chip" }, shortDate(d), x);
          })
        : [el("small", { className: "jc-sub", textContent: "No holiday dates blocked." })]
      ));
      renderHol();

      const holIn = el("input", { type: "date" });
      const holAdd = el("button", { type: "button", className: "btn-ghost", textContent: "+ Block Date" });
      holAdd.onclick = () => {
        if (holIn.value && !draftBlocked.includes(holIn.value)) {
          draftBlocked = [...draftBlocked, holIn.value].sort();
          holIn.value = "";
          renderHol();
        }
      };

      const saveRules = el("button", { type: "button", className: "btn-primary", textContent: "Save Booking Rules" });
      saveRules.onclick = async () => {
        saveRules.disabled = true;
        try {
          const res = await api({
            action: "settings_save",
            slotCapacity: Number(capIn.value) || 1,
            blockedDates: draftBlocked.join(","),
            closedWeekdays: draftClosed.join(",")
          });
          data.settings = res.settings || { slotCapacity: Number(capIn.value) || 1, blockedDates: draftBlocked, closedWeekdays: draftClosed };
          lastFingerprint = JSON.stringify(data);
          toast("Booking rules saved ✓", "ok");
        } catch (e) { toast("Save failed: " + e.message, "err"); }
        saveRules.disabled = false;
      };

      out.push(el("div", { className: "sec-card", style: "display:grid;gap:12px" },
        el("div", { className: "sec-head" }, el("h3", { textContent: "Booking Rules & Holidays" })),
        el("label", { className: "field" }, el("span", { textContent: "Visits allowed per time slot (Capacity)" }), capIn),
        el("div", { className: "field" }, el("span", { textContent: "Weekly Off Days (tap to toggle closed)" }), wdWrap),
        el("div", { className: "field" }, el("span", { textContent: "Blocked Holiday Dates" }), el("div", { className: "field-2" }, holIn, holAdd), holWrap),
        saveRules
      ));
    }

    out.push(el("div", { className: "sec-card" },
      el("div", { className: "sec-head" }, el("h3", { textContent: "Install as Mobile App" })),
      el("p", { style: "font-size:.84rem;color:var(--muted)", textContent: 'Chrome/Safari menu → "Add to Home screen" to install the dedicated KASTHIVO Admin icon.' })
    ));

    $("view-more").replaceChildren(...out);
  }

  // ====== MANAGE JOB BOTTOM SHEET ======
  function openJobSheet(r, sheetName) {
    const isBooking = sheetName === "Bookings";
    const isTech = role === "tech";
    const phone = cleanPhone(r.phone);
    const custPhotos = (r.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    let afterPhotos = (r.after_photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    const pin = /^https:\/\/www\.google\.com\/maps(?:\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?|\/)/.test(r.location_url || "") ? r.location_url : "";
    const mapUrl = pin || ((r.address || r.area) ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((r.address || "") + " " + (r.area || "")) : "");

    const draft = {
      status: r.status,
      technician: r.technician || "",
      amount: r.amount || "",
      advance: r.advance || "",
      payment: r.payment || "Unpaid",
      pay_mode: r.pay_mode || "",
      followup: r.followup || "",
      date: r.date || "",
      time: r.time || SLOTS[0],
      area: r.area || "",
      address: r.address || "",
      gst_pct: r.gst_pct || "",
      line_items: r.line_items || "",
      warranty_days: r.warranty_days || "",
      completed_date: r.completed_date || "",
      notes: r.notes || ""
    };
    const origSnap = JSON.stringify(draft);
    const dirtyTag = el("span", { className: "dirty-tag", textContent: "Unsaved changes", hidden: true });
    const markDirty = () => { dirtyTag.hidden = JSON.stringify(draft) === origSnap; };

    $("jobTitle").textContent = r.name;
    $("jobSub").textContent = [r.id, isBooking && r.date ? `${niceDate(r.date)} · ${r.time}` : "Enquiry"].filter(Boolean).join(" · ");

    const phoneBtn = el("button", { type: "button", className: "phone-link", textContent: "+91 " + phone });
    phoneBtn.onclick = () => openCustomerHistory(phone, r.name);

    const infoBox = el("div", { className: "detail-box" },
      el("div", {}, el("strong", { textContent: "Service: " }), r.service || "Estimate Request"),
      el("div", {}, el("strong", { textContent: "Mobile: " }), isTech ? "+91 " + phone : phoneBtn),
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
          const txt = `${r.id} | ${r.name} (+91 ${phone}) | ${r.service} | ${draft.date} ${draft.time} | ${draft.address || draft.area}${pin ? " | " + pin : ""}`;
          navigator.clipboard?.writeText(txt).then(() => toast("Job details copied")).catch(() => {});
        };
        return cb;
      })()
    );

    const parts = [infoBox, quickRow];

    // Quick WhatsApp Templates (Admin)
    if (!isTech) {
      const waTpl = (label, buildText) => {
        const b = el("button", { type: "button", className: "tpl-btn", textContent: label });
        b.onclick = () => window.open(`https://wa.me/91${phone}?text=${encodeURIComponent(buildText())}`, "_blank", "noopener,noreferrer");
        return b;
      };
      const rawBase = String(cfg.siteUrl || "https://vigupta9246.github.io/KASTHIVO/");
      const siteBase = (/^https:\/\//i.test(rawBase) ? rawBase : "https://vigupta9246.github.io/KASTHIVO/").replace(/\/?$/, "/");
      const trackUrl = siteBase + "track.html";
      const revUrl = `${siteBase}reviews.html?booking=${encodeURIComponent(r.id)}&service=${encodeURIComponent(r.service || "")}&area=${encodeURIComponent(r.area || "")}#write-review`;
      const wcUrl = `${siteBase}warranty-claim.html?booking=${encodeURIComponent(r.id)}`;
      const copyRevBtn = el("button", { type: "button", className: "tpl-btn", textContent: "⧉ Copy Review Link" });
      copyRevBtn.onclick = () => {
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(revUrl).then(() => toast("Review link copied!", "ok")).catch(() => toast("Copy failed — long-press link", "err"));
        } else {
          window.prompt("Copy review link:", revUrl);
        }
      };
      const dueAmt = () => balDue({ amount: draft.amount, advance: draft.advance, payment: draft.payment });
      const tplRow = el("div", { className: "tpl-row" },
        waTpl("✓ Confirm", () => `Hello ${r.name}, your KASTHIVO ${isBooking ? `booking ${r.id} is CONFIRMED for ${niceDate(draft.date)} (${draft.time})` : `enquiry ${r.id} is received`}. Track anytime: ${trackUrl}`),
        isBooking && waTpl("→ On Way", () => `Hello ${r.name}, our technician${draft.technician ? " " + draft.technician : ""} is on the way for your ${r.service} (${r.id}). Please keep the furniture accessible.`),
        waTpl("₹ Estimate", () => `Hello ${r.name}, estimated cost for your ${r.service || "furniture repair"} (${r.id}) is ${draft.amount ? money(draft.amount) : "to be shared after inspection"}. Reply to confirm your slot!`),
        isBooking && waTpl("₹ Pay Remind", () => {
          const d = dueAmt();
          const upiOk = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(String(cfg.upiId || "").trim());
          const upi = (upiOk && d > 0) ? `\nUPI: upi://pay?pa=${encodeURIComponent(cfg.upiId.trim())}&pn=${encodeURIComponent(cfg.upiName || "KASTHIVO")}&am=${d}&cu=INR&tn=${encodeURIComponent("KASTHIVO " + r.id)}` : "";
          return `Hello ${r.name}, gentle reminder for balance payment of ${d ? money(d) : "your bill"} for KASTHIVO ${r.id}. Thank you!${upi}`;
        }),
        isBooking && waTpl("🛡 Warranty Card", () => {
          const wd = Math.floor(Number(draft.warranty_days) || defaultWarrantyDays(r.service));
          const cd = draft.completed_date || day(0);
          const exp = addDaysIST(cd, wd);
          const payNote = draft.payment === "Paid" ? "ACTIVE ✓" : "Activates automatically once full payment is cleared";
          return `Hello ${r.name}, here is your KASTHIVO Digital Warranty Card:\nBooking ID: ${r.id}\nService: ${r.service}\nCompleted: ${cd}\nWarranty: ${wd} days (Valid till: ${exp})\nStatus: ${payNote}\nTrack card: ${trackUrl}?id=${encodeURIComponent(r.id)}\nFile claim (if needed): ${wcUrl}`;
        }),
        waTpl("★ Review", () => `Thank you for choosing KASTHIVO, ${r.name}! We hope you loved our ${r.service || "service"}. Please share a quick review using this link:\n${revUrl}${cfg.googleReviewsUrl ? `\nGoogle Review: ${cfg.googleReviewsUrl}` : ""}`),
        copyRevBtn
      );
      parts.push(el("div", { className: "field" }, el("span", { textContent: "Quick WhatsApp Templates" }), tplRow));
    }

    // Photos (Customer & Completion/After Photos)
    if (custPhotos.length) {
      parts.push(el("div", { className: "field" }, el("span", { textContent: "Customer Photos (Private Drive)" }),
        el("div", { className: "chip-pick" }, ...custPhotos.map((u, i) =>
          el("a", { className: "btn-ghost", href: u, target: "_blank", rel: "noopener noreferrer", textContent: `Customer Photo ${i + 1}` })
        ))
      ));
    }

    if (isBooking) {
      const afterList = el("div", { className: "chip-pick" });
      const renderAfter = () => afterList.replaceChildren(...(afterPhotos.length
        ? afterPhotos.map((u, i) => el("a", { className: "btn-ghost", href: u, target: "_blank", rel: "noopener noreferrer", textContent: `After Photo ${i + 1}` }))
        : [el("small", { className: "jc-sub", textContent: "No completion photos uploaded yet." })]
      ));
      renderAfter();

      const fileIn = el("input", { type: "file", accept: "image/*", multiple: true });
      const upStatus = el("small", { className: "jc-sub" });
      fileIn.onchange = async () => {
        const files = [...(fileIn.files || [])].slice(0, 3);
        if (!files.length) return;
        upStatus.textContent = `Compressing & uploading ${files.length} photo(s)...`;
        try {
          const compressed = await Promise.all(files.map(compressImage));
          const res = await api({ action: "upload_photo", sheet: sheetName, id: r.id, photos: compressed });
          r.after_photos = res.after_photos || r.after_photos;
          if (res.history) r.history = res.history;
          afterPhotos = (r.after_photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
          renderAfter();
          lastFingerprint = JSON.stringify(data);
          upStatus.textContent = `Uploaded ${compressed.length} photo(s) ✓`;
          toast("Completion photo saved to Drive", "ok");
        } catch (e) {
          upStatus.textContent = "Upload failed: " + e.message;
        }
        fileIn.value = "";
      };

      parts.push(el("div", { className: "field" },
        el("span", { textContent: "After-Repair Completion Photos" }),
        afterList,
        el("label", { className: "up-lbl" }, "+ Upload Completion Photo (max 3)", fileIn),
        upStatus
      ));
    }

    // Status Chips
    let refreshWarrantyUI = null;
    const stList = isTech ? TECH_STATUSES : STATUSES;
    const stWrap = el("div", { className: "chip-pick" });
    const renderSt = () => stWrap.replaceChildren(...stList.map(s => {
      const b = el("button", { type: "button", className: "cp-btn" + (draft.status === s ? " active" : ""), textContent: s });
      b.style.setProperty("--c", COLORS[s]);
      b.onclick = () => {
        draft.status = s;
        if (isBooking && !isTech && s === "Completed") {
          if (!draft.completed_date) draft.completed_date = day(0);
          if (draft.warranty_days === "" || draft.warranty_days === undefined || draft.warranty_days === null) {
            const autoWd = defaultWarrantyDays(r.service);
            draft.warranty_days = String(autoWd);
            toast(`Auto-warranty set: ${autoWd} days (editable)`, "ok");
          }
          if (typeof refreshWarrantyUI === "function") refreshWarrantyUI();
        }
        renderSt();
        markDirty();
      };
      return b;
    }));
    renderSt();
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Status" }), stWrap));

    // Reschedule / Technician / Split Billing (Admin only)
    if (isBooking && !isTech) {
      const techIn = el("input", { type: "text", value: draft.technician, placeholder: "Assign technician name", maxLength: 60 });
      const techChips = el("div", { className: "chip-pick" });
      const renderTechChips = () => {
        techChips.replaceChildren(...(data.staff || []).map(s => {
          const busy = data.bookings.find(x => x.id !== r.id && x.date === draft.date && x.time === draft.time && (x.technician || "").toLowerCase() === s.name.toLowerCase() && !["Cancelled", "Archived"].includes(x.status));
          const b = el("button", { type: "button", className: "cp-btn" + (busy ? " busy" : "") + (draft.technician.toLowerCase() === s.name.toLowerCase() ? " active" : ""), textContent: busy ? `⚠ ${s.name} (Busy)` : s.name });
          b.onclick = () => { techIn.value = s.name; draft.technician = s.name; renderTechChips(); markDirty(); };
          return b;
        }));
      };
      techIn.oninput = () => { draft.technician = techIn.value; renderTechChips(); markDirty(); };
      renderTechChips();

      // Reschedule collapsible box
      const dIn = el("input", { type: "date", value: draft.date });
      const tSel = el("select", {}, ...SLOTS.map(sl => el("option", { value: sl, textContent: sl, selected: sl === draft.time })));
      const aIn = el("input", { type: "text", value: draft.area, placeholder: "Area / locality" });
      const addrIn = el("input", { type: "text", value: draft.address, placeholder: "Full address" });
      dIn.onchange = () => { draft.date = dIn.value; renderTechChips(); markDirty(); };
      tSel.onchange = () => { draft.time = tSel.value; renderTechChips(); markDirty(); };
      aIn.oninput = () => { draft.area = aIn.value; markDirty(); };
      addrIn.oninput = () => { draft.address = addrIn.value; markDirty(); };

      const reschedBox = el("details", { className: "details-box" },
        el("summary", { textContent: "✎ Reschedule Date / Slot / Address" }),
        el("div", { style: "display:grid;gap:8px" },
          el("div", { className: "field-2" }, el("label", { className: "field" }, el("span", { textContent: "Visit Date" }), dIn), el("label", { className: "field" }, el("span", { textContent: "Time Slot" }), tSel)),
          el("label", { className: "field" }, el("span", { textContent: "Area" }), aIn),
          el("label", { className: "field" }, el("span", { textContent: "Address" }), addrIn)
        )
      );

      // Split Billing: Total, Advance, Balance Due, Payment Mode
      const amtIn = el("input", { type: "number", min: 0, inputMode: "numeric", value: draft.amount, placeholder: "Total bill ₹" });
      const advIn = el("input", { type: "number", min: 0, inputMode: "numeric", value: draft.advance, placeholder: "Advance ₹" });
      const balLine = el("div", { className: "bal-line" });
      const updateBalLine = () => {
        const due = balDue(draft);
        balLine.replaceChildren(
          el("span", { textContent: "Balance Due:" }),
          el("strong", { className: due > 0 ? "due" : "ok", textContent: draft.payment === "Paid" ? "₹0 (Paid in full)" : money(due) })
        );
      };
      amtIn.oninput = () => { draft.amount = amtIn.value; updateBalLine(); markDirty(); };
      advIn.oninput = () => { draft.advance = advIn.value; updateBalLine(); markDirty(); };

      const payWrap = el("div", { className: "chip-pick" });
      const payColors = { "Unpaid": "#b91c1c", "Advance Paid": "#b45309", "Paid": "#15803d" };
      const renderPay = () => payWrap.replaceChildren(...PAYMENTS.map(p => {
        const b = el("button", { type: "button", className: "cp-btn" + (draft.payment === p ? " active" : ""), textContent: p });
        b.style.setProperty("--c", payColors[p]);
        b.onclick = () => {
          draft.payment = p;
          if (p === "Paid" && draft.amount) { draft.advance = draft.amount; advIn.value = draft.amount; }
          renderPay(); updateBalLine(); markDirty();
        };
        return b;
      }));
      renderPay();
      updateBalLine();

      const modeSel = el("select", {}, ...PAY_MODES.map(m => el("option", { value: m, textContent: m || "Payment Mode (optional)", selected: m === draft.pay_mode })));
      modeSel.onchange = () => { draft.pay_mode = modeSel.value; markDirty(); };

      // Optional GST & Line Items
      const gstIn = el("input", { type: "number", min: 0, max: 28, step: 1, value: draft.gst_pct, placeholder: "e.g. 18 (0 or blank = no GST)" });
      const liIn = el("textarea", { value: draft.line_items, placeholder: "One item per line, e.g.\nSofa Foam Replacement = 2500\nFabric Stitching = 1200", rows: 3 });
      gstIn.oninput = () => { draft.gst_pct = gstIn.value; markDirty(); };
      liIn.oninput = () => { draft.line_items = liIn.value; markDirty(); };
      const gstBox = el("details", { className: "details-box" },
        el("summary", { textContent: "🧾 GST % & Line Items (for Invoice / B2B)" }),
        el("div", { style: "display:grid;gap:8px" },
          el("label", { className: "field" }, el("span", { textContent: "GST %" }), gstIn),
          el("label", { className: "field" }, el("span", { textContent: "Invoice Line Items" }), liIn)
        )
      );

      parts.push(
        reschedBox,
        el("div", { className: "field" }, el("span", { textContent: "Technician" }), techIn, (data.staff || []).length ? techChips : null),
        el("div", { className: "field" },
          el("span", { textContent: "Billing (Total & Advance)" }),
          el("div", { className: "field-2" }, amtIn, advIn),
          balLine, payWrap, modeSel
        ),
        gstBox
      );
    }

    if (isBooking && !isTech) {
      const defDays = defaultWarrantyDays(r.service);
      const wdIn = el("input", { type: "number", min: 0, max: 1825, inputMode: "numeric", value: draft.warranty_days, placeholder: `Auto: ${defDays}d` });
      const cdIn = el("input", { type: "date", value: draft.completed_date });
      const wSum = el("summary", {});
      const wHint = el("small", { className: "jc-sub" });
      const wdChips = el("div", { className: "chip-pick" }, ...[0, 30, 60, 90, 180, 365].map(d => {
        const b = el("button", { type: "button", className: "cp-btn", textContent: d === 0 ? "No Warranty" : `${d}d` });
        b.onclick = () => { draft.warranty_days = String(d); wdIn.value = draft.warranty_days; refreshWarrantyUI(); markDirty(); };
        return b;
      }));
      refreshWarrantyUI = () => {
        wdIn.value = draft.warranty_days;
        cdIn.value = draft.completed_date;
        const dStr = String(draft.warranty_days ?? "").trim();
        const dNum = Math.floor(Number(dStr) || 0);
        const exp = (dNum > 0 && draft.completed_date) ? addDaysIST(draft.completed_date, dNum) : "";
        if (dStr === "0") {
          wSum.textContent = "Warranty Coverage (No Warranty · 0d override)";
          wHint.textContent = "Explicitly disabled — customer cannot file a warranty claim on this booking.";
        } else if (dNum > 0) {
          wSum.textContent = `Warranty Coverage (${dNum} days${exp ? ` · Exp ${exp}` : ""})`;
          wHint.textContent = exp
            ? (draft.payment === "Paid" ? `ACTIVE until ${exp} (${niceDate(exp)})` : `Starts ${draft.completed_date} → Expires ${exp} (activates when Paid)`)
            : `Service default is ${defDays} days. Set Completed Date to compute expiry.`;
        } else {
          wSum.textContent = `Warranty Coverage (Auto: ${defDays}d on Completed)`;
          wHint.textContent = `Blank = automatically assigns ${defDays} days for ${r.service || "this service"} once Completed.`;
        }
      };
      refreshWarrantyUI();
      wdIn.oninput = () => { draft.warranty_days = wdIn.value; refreshWarrantyUI(); markDirty(); };
      cdIn.onchange = () => { draft.completed_date = cdIn.value; refreshWarrantyUI(); markDirty(); };
      const wDetails = el("details", { className: "details-box", open: draft.status === "Completed" },
        wSum,
        el("div", { style: "display:grid;gap:8px" },
          wdChips,
          el("div", { className: "field-2" },
            el("label", { className: "field" }, el("span", { textContent: "Warranty Days (0 = none)" }), wdIn),
            el("label", { className: "field" }, el("span", { textContent: "Completed Date" }), cdIn)
          ),
          wHint
        )
      );
      const prevRefresh = refreshWarrantyUI;
      refreshWarrantyUI = () => {
        prevRefresh();
        if (draft.status === "Completed") wDetails.open = true;
      };
      parts.push(wDetails);
    }

    if (!isTech) {
      const fuIn = el("input", { type: "date", value: draft.followup });
      fuIn.onchange = () => { draft.followup = fuIn.value; markDirty(); };
      parts.push(el("label", { className: "field" }, el("span", { textContent: "Follow-up Date (optional reminder)" }), fuIn));
    }

    const noteIn = el("textarea", { value: draft.notes, placeholder: "Spare parts, fabric code, customer preferences...", maxLength: 500 });
    noteIn.oninput = () => { draft.notes = noteIn.value; markDirty(); };
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Internal Notes" }), noteIn));

    // Activity History Timeline
    const histLines = (r.history || "").split("\n").filter(Boolean).reverse();
    if (histLines.length) {
      parts.push(el("details", { className: "details-box" },
        el("summary", { textContent: `Activity History (${histLines.length})` }),
        el("div", { className: "hist-list" }, ...histLines.map(ln => el("div", { className: "hist-item", textContent: ln })))
      ));
    }

    $("jobBody").replaceChildren(...parts);

    // Footer Save + Action Buttons
    const saveBtn = el("button", { type: "button", className: "btn-primary", textContent: "Save Changes" });
    saveBtn.onclick = async () => {
      saveBtn.disabled = true; saveBtn.textContent = "Saving...";
      const prevStatus = r.status;
      try {
        await api({ action: "update", sheet: sheetName, id: r.id, ...draft });
        Object.assign(r, draft);
        if (draft.status !== prevStatus) {
          r.history = (r.history ? r.history + "\n" : "") + `${shortDate(day(0))} · ${prevStatus} → ${draft.status}`;
        }
        lastFingerprint = JSON.stringify(data);
        lastSyncAt = Date.now();
        $("jobDlg").close();
        renderAll();
        updateSyncUI();
        const canUndo = !isTech && prevStatus !== draft.status && ["Archived", "Cancelled"].includes(draft.status);
        toast(`${r.id} saved ✓`, "ok", canUndo ? async () => {
          await api({ action: "update", sheet: sheetName, id: r.id, status: prevStatus });
          r.status = prevStatus;
          lastFingerprint = JSON.stringify(data);
          renderAll();
          toast(`Restored ${r.id} to ${prevStatus}`, "ok");
        } : null);
      } catch (e) {
        saveBtn.disabled = false; saveBtn.textContent = "Save Changes";
        if (e.message !== "auth") toast("Not saved: " + e.message, "err");
      }
    };

    const footExtras = el("div", { className: "field-2" });
    if (isBooking && !isTech) {
      const dispatchBtn = el("button", { type: "button", className: "btn-tech", textContent: "Dispatch Tech" });
      dispatchBtn.onclick = () => {
        const sm = (data.staff || []).find(s => s.name && draft.technician && s.name.toLowerCase() === draft.technician.toLowerCase());
        const tMsg = [
          `*KASTHIVO Job Dispatch — ${r.id}*`,
          `Customer: ${r.name} (+91 ${phone})`,
          `Service: ${r.service}`,
          draft.date ? `Visit: ${niceDate(draft.date)} (${draft.time})` : "",
          `Area: ${draft.area}`,
          draft.address ? `Address: ${draft.address}` : "",
          pin ? `Map pin: ${pin}` : "",
          r.problem ? `Problem: ${r.problem}` : ""
        ].filter(Boolean).join("\n");
        window.open((sm && sm.phone ? "https://wa.me/91" + sm.phone : "https://wa.me/") + "?text=" + encodeURIComponent(tMsg), "_blank", "noopener,noreferrer");
      };
      const invBtn = el("button", { type: "button", className: "btn-ghost", textContent: "Invoice / PDF" });
      invBtn.onclick = () => openInvoice({ ...r, ...draft });
      footExtras.append(dispatchBtn, invBtn);
    } else if (!isBooking && !isTech) {
      const convBtn = el("button", { type: "button", className: "btn-tech", textContent: "→ Convert to Booking" });
      convBtn.onclick = () => { $("jobDlg").close(); openAddDialog(r); };
      footExtras.append(convBtn);
    }

    $("jobFoot").replaceChildren(...[dirtyTag, saveBtn, footExtras.childNodes.length ? footExtras : null].filter(Boolean));
    $("jobDlg").showModal();
  }

  // ====== PRINTABLE GST / SPLIT-BILLING INVOICE ======
  function parseLineItems(r, amt) {
    const raw = String(r.line_items || "").trim();
    if (!raw) return [{ desc: [r.service || "Furniture repair", r.problem].filter(Boolean).join(" — "), val: amt }];
    const items = raw.split("\n").map(line => {
      const m = line.match(/^(.*?)[=:]\s*₹?\s*([\d,]+(?:\.\d+)?)\s*$/);
      return m ? { desc: m[1].trim(), val: Number(m[2].replace(/,/g, "")) || 0 } : { desc: line.trim(), val: null };
    }).filter(x => x.desc);
    return items.length ? items : [{ desc: r.service || "Furniture repair", val: amt }];
  }

  function openInvoice(r) {
    const subtotal = Math.max(0, Number(r.amount) || 0);
    const gstPct = Math.max(0, Math.min(28, Number(r.gst_pct) || 0));
    const gstAmt = gstPct > 0 ? Math.round((subtotal * gstPct) / 100) : 0;
    const grandTotal = subtotal + gstAmt;
    const adv = Math.max(0, Number(r.advance) || 0);
    const due = r.payment === "Paid" ? 0 : Math.max(0, grandTotal - adv);
    const items = parseLineItems(r, subtotal);

    const tbody = el("tbody", {},
      ...items.map(it => el("tr", {}, el("td", { textContent: it.desc }), el("td", { textContent: it.val !== null ? money(it.val) : "—" }))),
      gstAmt > 0 && el("tr", {}, el("td", { textContent: `CGST (${gstPct / 2}%) + SGST (${gstPct / 2}%)` }), el("td", { textContent: money(gstAmt) })),
      adv > 0 && r.payment !== "Paid" && el("tr", {}, el("td", { textContent: `Advance Paid${r.pay_mode ? " (" + r.pay_mode + ")" : ""}` }), el("td", { textContent: "− " + money(adv) }))
    );

    const inv = el("div", { className: "inv-sheet" },
      el("div", { className: "inv-top" },
        el("div", {}, el("h2", { textContent: "KASTHIVO" }), el("p", { className: "jc-sub", textContent: "Furniture Care & Restoration · Delhi NCR" }), el("p", { className: "jc-sub", textContent: cfg.phoneDisplay + (cfg.email ? " · " + cfg.email : "") })),
        el("div", { style: "text-align:right" }, el("strong", { textContent: r.payment === "Paid" ? "RECEIPT" : gstPct > 0 ? "TAX INVOICE" : "ESTIMATE / INVOICE" }), el("p", { className: "jc-sub", textContent: "ID: " + r.id }), el("p", { className: "jc-sub", textContent: "Date: " + niceDate(day(0)) }))
      ),
      el("div", { className: "inv-grid" },
        el("div", {}, el("strong", { textContent: "Customer" }), el("p", { textContent: r.name }), el("p", { className: "jc-sub", textContent: "+91 " + cleanPhone(r.phone) })),
        el("div", {}, el("strong", { textContent: "Visit" }), el("p", { textContent: r.date ? niceDate(r.date) + " · " + r.time : "Price enquiry" }), el("p", { className: "jc-sub", textContent: [r.address, r.area].filter(Boolean).join(", ") }))
      ),
      el("table", { className: "inv-table" },
        el("thead", {}, el("tr", {}, el("th", { textContent: "Service / Description" }), el("th", { textContent: "Amount" }))),
        tbody
      ),
      el("p", { className: "inv-total", textContent: (grandTotal ? `Grand Total: ${money(grandTotal)}` : "Total: To be confirmed") + (r.payment === "Paid" ? ` (Paid${r.pay_mode ? " via " + r.pay_mode : ""})` : adv > 0 ? ` · Balance Due: ${money(due)}` : ` (${r.payment || "Unpaid"})`) }),
      r.technician && el("p", { className: "jc-sub", textContent: "Technician: " + r.technician }),
      el("p", { className: "jc-sub", textContent: (cfg.warrantyNote || "Workmanship warranty (where applicable) is confirmed on delivery.") + " Thank you for choosing KASTHIVO!" })
    );
    $("invBody").replaceChildren(inv);

    const phone = cleanPhone(r.phone);
    const payNowAmt = due > 0 ? due : grandTotal;
    const upiOk = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(String(cfg.upiId || "").trim());
    const upiUrl = (upiOk && payNowAmt > 0 && r.payment !== "Paid")
      ? `upi://pay?pa=${encodeURIComponent(cfg.upiId.trim())}&pn=${encodeURIComponent(cfg.upiName || "KASTHIVO")}&am=${payNowAmt}&cu=INR&tn=${encodeURIComponent("KASTHIVO " + r.id)}`
      : "";
    const waText = [
      `*KASTHIVO - ${r.payment === "Paid" ? "Payment Receipt" : "Service Invoice / Estimate"}*`,
      `ID: ${r.id}`, `Customer: ${r.name}`, `Service: ${r.service || "Furniture repair"}`,
      `Grand Total: ${grandTotal ? money(grandTotal) : "To be confirmed"}`,
      adv > 0 && r.payment !== "Paid" ? `Advance Paid: ${money(adv)}\nBalance Due: ${money(due)}` : `Status: ${r.payment || "Unpaid"}`,
      upiUrl ? `Pay via UPI: ${upiUrl}` : "",
      "Thank you for choosing KASTHIVO!"
    ].filter(Boolean).join("\n");
    $("invWa").href = `https://wa.me/91${phone}?text=${encodeURIComponent(waText)}`;
    const upiBtn = $("invUpi");
    if (upiUrl) { upiBtn.href = upiUrl; upiBtn.textContent = `Pay ${money(payNowAmt)} UPI`; upiBtn.hidden = false; } else { upiBtn.hidden = true; }
    $("invDlg").showModal();
  }

  function exportCSV(kind, list) {
    const keys = ["id", "status", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url", "photos", "after_photos", "notes", "technician", "amount", "advance", "payment", "pay_mode", "gst_pct", "followup", "received"];
    const cell = v => '"' + String(v || "").replace(/^[\s]*[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const csv = [keys, ...list.map(r => keys.map(k => r[k]))].map(r => r.map(cell).join(",")).join("\r\n");
    const blobUrl = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    el("a", { href: blobUrl, download: `kasthivo-${kind}-${day(0)}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    toast(`Downloaded ${list.length} ${kind} rows`, "ok");
  }

  function openAddDialog(fromEnq = null) {
    const f = $("aform");
    f.reset();
    f.date.value = day(0);
    $("aerr").textContent = "";
    $("convertFrom").value = fromEnq ? fromEnq.id : "";
    $("addDlgTitle").textContent = fromEnq ? "Convert Enquiry → Booking" : "Add Phone Booking";
    $("addDlgSub").textContent = fromEnq ? `Converting ${fromEnq.id} (will mark enquiry Confirmed)` : "Saved directly to your Bookings sheet";
    if (fromEnq) {
      f.name.value = fromEnq.name || "";
      f.phone.value = cleanPhone(fromEnq.phone);
      f.service.value = fromEnq.service || "";
      f.area.value = fromEnq.area || "";
      f.address.value = fromEnq.address || "";
      f.problem.value = fromEnq.problem || "";
    }
    $("dlg").showModal();
  }

  async function doBulkStatus(targetStatus) {
    if (!selectedIds.size) return;
    const sheetName = view === "inquiries" ? "Inquiries" : "Bookings";
    const list = getListSource();
    const ids = [...selectedIds];
    const prevMap = {};
    ids.forEach(id => { const r = list.find(x => x.id === id); if (r) prevMap[id] = r.status; });
    try {
      await api({ action: "bulk_update", sheet: sheetName, ids, status: targetStatus });
      ids.forEach(id => { const r = list.find(x => x.id === id); if (r) r.status = targetStatus; });
      lastFingerprint = JSON.stringify(data);
      selectedIds.clear(); bulkMode = false;
      $("bulkToggleBtn").classList.remove("active"); $("bulkToggleBtn").textContent = "Select";
      updateBulkBar(); renderAll();
      toast(`Updated ${ids.length} to ${targetStatus}`, "ok", ["Archived", "Cancelled"].includes(targetStatus) ? async () => {
        for (const id of ids) {
          await api({ action: "update", sheet: sheetName, id, status: prevMap[id] });
          const r = list.find(x => x.id === id); if (r) r.status = prevMap[id];
        }
        lastFingerprint = JSON.stringify(data);
        renderAll();
        toast(`Restored ${ids.length} record(s)`, "ok");
      } : null);
    } catch (e) { toast("Bulk update failed: " + e.message, "err"); }
  }

  function doLogout() {
    if (!demo) api({ action: "logout" }).catch(() => {});
    show(false);
    toast("Logged out");
  }

  // ====== WARRANTY CLAIMS & ANTI-FRAUD VIEW ======
  function renderWarranty() {
    const src = data.warrantyClaims || [];
    const chips = [
      { val: "", label: "All", count: src.length },
      ...WARRANTY_STATUSES.map(s => ({ val: s, label: s, count: src.filter(c => c.status === s).length }))
        .filter(c => c.count > 0 || ["Submitted", "Under Review", "Inspection Scheduled", "Approved", "Resolved"].includes(c.val))
    ];
    const chipRow = el("div", { className: "chip-scroll" }, ...chips.map(c => {
      const b = el("button", { type: "button", className: "fchip" + (wcFilter === c.val ? " active" : "") },
        el("span", { textContent: c.label }), el("span", { className: "cnt", textContent: String(c.count) })
      );
      b.onclick = () => { wcFilter = c.val; renderWarranty(); };
      return b;
    }));

    const rows = src.filter(c => !wcFilter || c.status === wcFilter)
      .sort((a, b) => {
        const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
        const rd = (rank[a.risk_level] ?? 3) - (rank[b.risk_level] ?? 3);
        return rd !== 0 ? rd : (b.received || "").localeCompare(a.received || "");
      });

    const cards = rows.length ? rows.map(c => {
      const ph = cleanPhone(c.phone);
      const rk = String(c.risk_level || "LOW").toLowerCase();
      const photoCnt = (c.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/")).length;
      const flags = String(c.risk_flags || "").split("|").map(s => s.trim()).filter(Boolean);
      const mBtn = el("button", { type: "button", className: "qa manage", textContent: "Review →" });
      mBtn.onclick = () => openWarrantySheet(c);

      const card = el("article", { className: "jcard" },
        el("div", { className: "jc-top" },
          el("div", { className: "jc-when" },
            el("span", { textContent: c.claim_id }),
            el("span", { className: `risk-pill risk-${rk}`, textContent: `${c.risk_level || "LOW"} RISK` })
          ),
          el("span", { className: "pill", textContent: c.status })
        ),
        el("div", {},
          el("div", { className: "jc-title", textContent: c.name }),
          el("div", { className: "jc-sub", textContent: `${c.service} · Booking ${c.booking_id} · Exp ${c.expiry_date || "—"}` })
        ),
        el("p", { className: "jc-prob", textContent: `${c.issue_type}: ${c.description}` }),
        flags.length > 0 && el("div", { className: "flag-box" }, ...flags.map(fl => el("span", { textContent: "⚠ " + fl }))),
        el("div", { className: "jc-meta" },
          c.technician && el("span", { className: "meta-pill tech", textContent: "Tech: " + c.technician }),
          photoCnt > 0 && el("span", { className: "meta-pill", textContent: `📷 ${photoCnt} evidence` }),
          c.inspection_slot && el("span", { className: "meta-pill fu", textContent: c.inspection_slot })
        ),
        el("div", { className: "jc-acts no-map" },
          el("a", { className: "qa", href: "tel:+91" + ph, textContent: "Call" }),
          el("a", { className: "qa wa", href: `https://wa.me/91${ph}?text=${encodeURIComponent(`Hello ${c.name}, regarding your KASTHIVO warranty claim ${c.claim_id} (${c.status}).`)}`, target: "_blank", rel: "noopener noreferrer", textContent: "WhatsApp" }),
          mBtn
        )
      );
      card.style.setProperty("--c", WC_COLORS[c.status] || "#64748b");
      return card;
    }) : [el("div", { className: "empty-state", style: "grid-column:1/-1" },
      el("b", { textContent: "No warranty claims found" }),
      el("span", { textContent: "Verified customer claims from warranty-claim.html will appear here automatically." })
    )];

    $("view-warranty").replaceChildren(
      el("div", { className: "toolbar" }, chipRow),
      el("div", { className: "cards-grid" }, ...cards)
    );
  }

  function openWarrantySheet(c) {
    const ph = cleanPhone(c.phone);
    const rk = String(c.risk_level || "LOW").toLowerCase();
    const photos = (c.photos || "").split("\n").filter(u => u.startsWith("https://drive.google.com/"));
    const flags = String(c.risk_flags || "").split("|").map(s => s.trim()).filter(Boolean);
    const draft = {
      status: c.status,
      technician: c.technician || "",
      inspection_slot: c.inspection_slot || "",
      resolution_notes: c.resolution_notes || ""
    };

    $("wcDlgTitle").textContent = `${c.claim_id} — ${c.name}`;
    $("wcDlgSub").textContent = `Booking ${c.booking_id} · ${c.service} · Expiry: ${c.expiry_date || "—"}`;

    const parts = [
      el("div", { className: "detail-box" },
        el("div", {}, el("strong", { textContent: "Risk Score: " }), el("span", { className: `risk-pill risk-${rk}`, textContent: `${c.risk_level || "LOW"} RISK` })),
        el("div", {}, el("strong", { textContent: "Mobile: " }), "+91 " + ph),
        el("div", {}, el("strong", { textContent: "Completed: " }), c.completed_date || "—"),
        el("div", {}, el("strong", { textContent: "Issue: " }), c.issue_type),
        el("div", {}, el("strong", { textContent: "Description: " }), c.description)
      )
    ];

    if (flags.length) {
      parts.push(el("div", { className: "flag-box" },
        el("span", { textContent: "Anti-Fraud Risk Flags:" }),
        ...flags.map(fl => el("span", { textContent: "• " + fl }))
      ));
    }

    if (photos.length) {
      parts.push(el("div", { className: "field" },
        el("span", { textContent: "Evidence Photos (Private Google Drive)" }),
        el("div", { className: "chip-pick" }, ...photos.map((u, i) =>
          el("a", { className: "btn-ghost", href: u, target: "_blank", rel: "noopener noreferrer", textContent: `Open Photo ${i + 1}` })
        ))
      ));
    }

    const stWrap = el("div", { className: "chip-pick" });
    const renderSt = () => stWrap.replaceChildren(...WARRANTY_STATUSES.map(s => {
      const b = el("button", { type: "button", className: "cp-btn" + (draft.status === s ? " active" : ""), textContent: s });
      b.style.setProperty("--c", WC_COLORS[s]);
      b.onclick = () => { draft.status = s; renderSt(); };
      return b;
    }));
    renderSt();
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Claim Status" }), stWrap));

    const islIn = el("input", { type: "text", value: draft.inspection_slot, placeholder: "e.g. 28 Dec, 1 PM - 4 PM", maxLength: 60 });
    islIn.oninput = () => { draft.inspection_slot = islIn.value; };
    parts.push(el("label", { className: "field" }, el("span", { textContent: "Inspection Slot / Date (optional)" }), islIn));

    const techIn = el("input", { type: "text", value: draft.technician, placeholder: "Assign technician", maxLength: 60 });
    techIn.oninput = () => { draft.technician = techIn.value; };
    const techChips = (data.staff || []).length ? el("div", { className: "chip-pick" }, ...(data.staff || []).map(s => {
      const b = el("button", { type: "button", className: "cp-btn", textContent: s.name });
      b.onclick = () => { techIn.value = s.name; draft.technician = s.name; };
      return b;
    })) : null;
    parts.push(el("div", { className: "field" }, el("span", { textContent: "Assigned Technician" }), techIn, techChips));

    const resIn = el("textarea", { value: draft.resolution_notes, placeholder: "Customer-visible decision / inspection update / reason if rejected...", maxLength: 600 });
    resIn.oninput = () => { draft.resolution_notes = resIn.value; };
    parts.push(el("label", { className: "field" }, el("span", { textContent: "Resolution Notes (visible on Track Claim)" }), resIn));

    const hist = (c.history || "").split("\n").filter(Boolean).reverse();
    if (hist.length) {
      parts.push(el("details", { className: "details-box" },
        el("summary", { textContent: `Audit History (${hist.length})` }),
        el("div", { className: "hist-list" }, ...hist.map(ln => el("div", { className: "hist-item", textContent: ln })))
      ));
    }

    $("wcDlgBody").replaceChildren(...parts);

    const saveBtn = el("button", { type: "button", className: "btn-primary", textContent: "Save Claim Decision" });
    saveBtn.onclick = async () => {
      saveBtn.disabled = true; saveBtn.textContent = "Saving...";
      try {
        await api({ action: "warranty_update", claim_id: c.claim_id, ...draft });
        const old = c.status;
        Object.assign(c, draft);
        if (draft.status !== old) c.history = (c.history ? c.history + "\n" : "") + `${shortDate(day(0))} · ${old} → ${draft.status}`;
        lastFingerprint = JSON.stringify(data);
        $("wcDlg").close();
        renderAll();
        toast(`${c.claim_id} updated ✓`, "ok");
      } catch (e) {
        saveBtn.disabled = false; saveBtn.textContent = "Save Claim Decision";
        toast("Not saved: " + e.message, "err");
      }
    };

    const waUpdate = el("a", {
      className: "btn-wa",
      href: `https://wa.me/91${ph}?text=${encodeURIComponent(`Hello ${c.name}, update on your KASTHIVO warranty claim ${c.claim_id}:\nStatus: ${draft.status}${draft.inspection_slot ? "\nInspection: " + draft.inspection_slot : ""}${draft.resolution_notes ? "\nNote: " + draft.resolution_notes : ""}`)}`,
      target: "_blank", rel: "noopener noreferrer",
      textContent: "Send Status on WhatsApp"
    });
    $("wcDlgFoot").replaceChildren(saveBtn, waUpdate);
    $("wcDlg").showModal();
  }

  function renderReviews() {
    const src = data.reviews || [];
    const chips = [
      { val: "Pending", label: "Pending", count: src.filter(rv => rv.status === "Pending").length },
      { val: "Approved", label: "Approved", count: src.filter(rv => rv.status === "Approved").length },
      { val: "Rejected", label: "Rejected", count: src.filter(rv => rv.status === "Rejected").length },
      { val: "", label: "All", count: src.length }
    ];
    const chipRow = el("div", { className: "chip-scroll" }, ...chips.map(c => {
      const b = el("button", { type: "button", className: "fchip" + (revFilter === c.val ? " active" : "") },
        el("span", { textContent: c.label }), el("span", { className: "cnt", textContent: String(c.count) })
      );
      b.onclick = () => { revFilter = c.val; renderReviews(); };
      return b;
    }));

    const rows = src.filter(rv => !revFilter || rv.status === revFilter)
      .sort((a, b) => (b.received || "").localeCompare(a.received || ""));

    const setStatus = async (rv, status, btn) => {
      btn.disabled = true;
      try {
        await api({ action: "review_update", id: rv.id, status });
        rv.status = status;
        rv.approved_date = status === "Approved" ? day(0) : "";
        lastFingerprint = JSON.stringify(data);
        updateBadges();
        renderReviews();
        toast(status === "Approved" ? `${rv.id} published on reviews.html ✓` : `${rv.id} marked ${status}`, "ok");
      } catch (e) {
        btn.disabled = false;
        toast("Update failed: " + e.message, "err");
      }
    };

    const delReview = async (rv, btn) => {
      if (!confirm(`Delete review ${rv.id} by ${rv.name}? This cannot be undone.`)) return;
      btn.disabled = true;
      try {
        await api({ action: "review_delete", id: rv.id });
        data.reviews = (data.reviews || []).filter(x => x.id !== rv.id);
        lastFingerprint = JSON.stringify(data);
        updateBadges();
        renderReviews();
        toast(`${rv.id} deleted`, "ok");
      } catch (e) {
        btn.disabled = false;
        toast("Delete failed: " + e.message, "err");
      }
    };

    const cards = rows.length ? rows.map(rv => {
      const rating = Math.max(1, Math.min(5, Number(rv.rating) || 5));
      const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
      const acts = [];
      if (rv.status !== "Approved") {
        const b = el("button", { type: "button", className: "qa manage", textContent: "Approve & Publish" });
        b.onclick = () => setStatus(rv, "Approved", b);
        acts.push(b);
      }
      if (rv.status !== "Rejected") {
        const b = el("button", { type: "button", className: "qa", textContent: rv.status === "Approved" ? "Hide" : "Reject" });
        b.onclick = () => setStatus(rv, "Rejected", b);
        acts.push(b);
      } else {
        const b = el("button", { type: "button", className: "qa", textContent: "Move to Pending" });
        b.onclick = () => setStatus(rv, "Pending", b);
        acts.push(b);
      }
      const dBtn = el("button", { type: "button", className: "qa danger", textContent: "Delete" });
      dBtn.onclick = () => delReview(rv, dBtn);
      acts.push(dBtn);

      const card = el("article", { className: "jcard" },
        el("div", { className: "jc-top" },
          el("div", { className: "jc-when" },
            el("span", { className: "rev-stars", textContent: stars, title: `${rating} out of 5` }),
            rv.verified === "Yes" && el("span", { className: "verified-pill", textContent: "✓ Verified Booking" })
          ),
          el("span", { className: "pill", textContent: rv.status })
        ),
        el("div", {},
          el("div", { className: "jc-title", textContent: rv.name || "Customer" }),
          el("div", { className: "jc-sub", textContent: `${rv.service || "Furniture Repair"} · ${rv.area || "Delhi NCR"}${rv.booking_id ? ` · ${rv.booking_id}` : ""} · ${rv.id}` })
        ),
        el("p", { className: "jc-prob", textContent: `"${rv.text || ""}"` }),
        el("div", { className: "jc-meta" },
          el("span", { className: "meta-pill", textContent: `Consent: ${rv.consent || "Yes"}` }),
          rv.approved_date && el("span", { className: "meta-pill paid", textContent: `Published: ${niceDate(rv.approved_date)}` }),
          rv.received && el("span", { className: "meta-pill", textContent: `Received: ${niceDate(String(rv.received).slice(0, 10))}` })
        ),
        el("div", { className: "jc-acts no-map" }, ...acts)
      );
      card.style.setProperty("--c", REV_COLORS[rv.status] || "#64748b");
      return card;
    }) : [el("div", { className: "empty-state" },
      el("b", { textContent: revFilter === "Pending" ? "No pending reviews" : "No reviews in this filter" }),
      el("span", { textContent: "Customer reviews submitted from reviews.html will appear here for approval before going live." })
    )];

    $("view-reviews").replaceChildren(
      el("div", { className: "toolbar" }, chipRow),
      el("div", { className: "cards-grid" }, ...cards)
    );
  }

  function renderAll() {
    updateBadges();
    if (view === "home") renderHome();
    else if (view === "bookings" || view === "inquiries") renderList();
    else if (view === "warranty") renderWarranty();
    else if (view === "reviews") renderReviews();
    else if (view === "staff") renderStaff();
    else if (view === "more") renderMore();
  }

  // Event Bindings
  document.querySelectorAll("[data-view]").forEach(btn => { btn.onclick = () => switchView(btn.dataset.view); });
  $("themeBtn").onclick = () => {
    darkTheme = !darkTheme;
    try { localStorage.setItem("kv_theme", darkTheme ? "dark" : "light"); } catch {}
    applyTheme();
  };
  $("refreshBtn").onclick = () => load({ silent: false, diffOnly: false });
  $("quickSearchBtn").onclick = () => {
    if (view !== "bookings" && view !== "inquiries") switchView("bookings");
    setTimeout(() => $("q").focus(), 40);
  };
  $("q").oninput = renderList;
  $("range").onchange = () => { exactDate = ""; renderList(); };
  $("exactDateClear").onclick = () => { exactDate = ""; renderList(); };
  $("bulkToggleBtn").onclick = () => {
    bulkMode = !bulkMode;
    selectedIds.clear();
    $("bulkToggleBtn").classList.toggle("active", bulkMode);
    $("bulkToggleBtn").textContent = bulkMode ? "Done" : "Select";
    updateBulkBar(); renderList();
  };
  $("bulkDoneBtn").onclick = () => doBulkStatus("Completed");
  $("bulkArchBtn").onclick = () => doBulkStatus("Archived");
  $("bulkCancelBtn").onclick = () => doBulkStatus("Cancelled");
  $("bulkCsvBtn").onclick = () => {
    const picked = getListSource().filter(r => selectedIds.has(r.id));
    if (picked.length) exportCSV("selected-" + view, picked);
  };
  $("toastUndo").onclick = () => { if (undoFn) { const fn = undoFn; undoFn = null; $("toast").hidden = true; fn(); } };

  $("addBtn").onclick = () => openAddDialog();
  $("sideAddBtn").onclick = () => openAddDialog();
  $("sideLogout").onclick = doLogout;
  $("jobClose").onclick = () => $("jobDlg").close();
  $("cancel").onclick = () => $("dlg").close();
  $("invClose").onclick = () => $("invDlg").close();
  $("custClose").onclick = () => $("custDlg").close();
  $("staffClose").onclick = () => $("staffDlg").close();
  $("wcClose").onclick = () => $("wcDlg").close();
  $("invPrint").onclick = () => window.print();

  ["jobDlg", "dlg", "invDlg", "custDlg", "staffDlg", "wcDlg"].forEach(id => {
    $(id).addEventListener("click", e => { if (e.target === $(id)) $(id).close(); });
  });

  // Login Role Tabs
  document.querySelectorAll(".ltab").forEach(tab => {
    tab.onclick = () => {
      loginRole = tab.dataset.role;
      document.querySelectorAll(".ltab").forEach(t => {
        const active = t.dataset.role === loginRole;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      $("adminLoginFields").hidden = loginRole !== "admin";
      $("techLoginFields").hidden = loginRole !== "tech";
      $("loginSubmitBtn").textContent = loginRole === "tech" ? "Sign in as Technician" : "Sign in to Dashboard";
      $("lerr").textContent = "";
    };
  });

  // Password eye
  $("pwEye").onclick = () => {
    const inp = $("pwInput"), s = inp.type === "password";
    inp.type = s ? "text" : "password";
    $("pwEye").setAttribute("aria-label", s ? "Hide password" : "Show password");
  };

  // Keyboard shortcuts
  document.addEventListener("keydown", e => {
    if ($("app").hidden || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.key === "/") { e.preventDefault(); $("quickSearchBtn").click(); }
    if (e.key.toLowerCase() === "r") load({ silent: false, diffOnly: false });
    if (e.key.toLowerCase() === "n" && role === "admin") openAddDialog();
  });

  // Login submit (Admin OR Technician PIN)
  $("lform").onsubmit = async e => {
    e.preventDefault();
    if (!URL_) return $("lerr").textContent = "Google Sheet URL not set in config.js.";
    const btn = e.submitter;
    btn.disabled = true; $("lerr").textContent = "";
    try {
      const payload = loginRole === "tech"
        ? { action: "login", role: "tech", phone: cleanPhone($("techPhone").value), pin: $("techPin").value.trim() }
        : { action: "login", role: "admin", password: $("pwInput").value };
      const res = await api(payload);
      remember(res.token, res.role || "admin", res.techName || "");
      e.target.reset();
      show(true);
      await load({ silent: true });
      toast(role === "tech" ? `Welcome, ${techName}!` : "Welcome back!", "ok");
    } catch (err) {
      $("lerr").textContent = err instanceof TypeError || err instanceof SyntaxError ? "Could not reach server." : err.message;
    }
    btn.disabled = false;
  };

  // Demo Mode Buttons (only shown when sheetUrl blank)
  $("demoBtns").hidden = !!URL_;
  $("demoBtn").onclick = () => {
    demo = true; role = "admin"; techName = "";
    data = demoData(); lastFingerprint = JSON.stringify(data); knownIds = new Set([...data.bookings.map(x => x.id), ...data.inquiries.map(x => x.id)]);
    lastSyncAt = Date.now(); show(true); switchView("home");
  };
  $("demoTechBtn").onclick = () => {
    demo = true; role = "tech"; techName = "Rajesh Kumar";
    const d = demoData();
    data = {
      ...d,
      bookings: d.bookings.filter(r => (r.technician || "").toLowerCase() === techName.toLowerCase()),
      inquiries: []
    };
    lastFingerprint = JSON.stringify(data); knownIds = new Set(data.bookings.map(x => x.id));
    lastSyncAt = Date.now(); view = "bookings"; show(true); switchView("bookings");
  };

  // Add Phone Booking / Convert Enquiry Submit
  $("aform").onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true; $("aerr").textContent = "";
    try {
      const payload = Object.fromEntries(new FormData(e.target));
      await api({ action: "add", ...payload, id: KV_ID("KV") });
      $("dlg").close();
      await load({ silent: true });
      toast(payload.convert_from ? "Enquiry converted to booking ✓" : "Booking confirmed ✓", "ok");
    } catch (err) {
      $("aerr").textContent = err.message;
    }
    btn.disabled = false;
  };

  // Save Staff Submit
  $("sform").onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter;
    btn.disabled = true; $("serr").textContent = "";
    try {
      const payload = Object.fromEntries(new FormData(e.target));
      const res = await api({ action: "staff_save", ...payload });
      data.staff = res.staff || data.staff;
      lastFingerprint = JSON.stringify(data);
      $("staffDlg").close();
      renderStaff();
      toast("Technician saved ✓", "ok");
    } catch (err) {
      $("serr").textContent = err.message;
    }
    btn.disabled = false;
  };

  if (token && URL_) {
    show(true);
    load({ silent: true });
  }
})();
