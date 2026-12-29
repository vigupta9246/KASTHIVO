// KASTHIVO: Google Sheet > Extensions > Apps Script mein ye poora code paste karein.
// First time (or after updating this code):
//   Deploy > Manage deployments > Edit > Version: New version > Deploy
//   Execute as: Me | Who has access: Anyone (Drive permission approve karein photo save ke liye).
// Deployment URL ko website ke config.js (KV_CONFIG.sheetUrl) mein paste karein.
//
// Optional Script Properties (Project Settings > Script properties):
//   ADMIN_PASSWORD        -> Admin login password (10+ characters required)
//   TURNSTILE_SECRET      -> Cloudflare Turnstile secret key (enables server-side bot check)
//   CALENDAR_SYNC_ENABLED -> "true" to auto-create Calendar events for Confirmed bookings
//   BLOCKED_DATES         -> Comma-separated holidays, e.g. "2027-01-26,2027-08-15"
//   CLOSED_WEEKDAYS       -> Comma-separated weekday numbers (0=Sun..6=Sat), e.g. "0"

const SLOT_CAPACITY = 1; // ek time slot mein kitni visit le sakte hain
const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
const FIELDS = ["id", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url"];
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem", "Map Pin", "Photos", "Notes", "Technician", "Amount", "Payment", "Advance", "Pay Mode", "Follow-up", "History", "After Photos", "GST %", "Line Items", "Warranty Days", "Completed Date"];
const WARRANTY_HEAD = ["Received", "Status", "Claim ID", "Booking ID", "Customer Name", "Mobile", "Service", "Completed Date", "Warranty Expiry", "Issue Type", "Description", "Evidence Photos", "Photo Hashes", "Risk Level", "Risk Flags", "Inspection Slot", "Assigned Tech", "Resolution Notes", "Audit History"];
const WARRANTY_STATUSES = ["Submitted", "Under Review", "Inspection Scheduled", "Approved", "Resolved", "Rejected", "Closed"];
const WARRANTY_ISSUES = ["Repair came loose / failed", "Stitching / fabric issue", "Foam sagging again", "Hardware / hinge / hydraulic issue", "Polish peeling / finish issue", "Other covered defect"];
// Service-wise automatic workmanship warranty days (mirrors config.js KV_CONFIG.warrantyPolicy)
const SERVICE_WARRANTY_DAYS = {
  "sofa repair": 90,
  "fabric and leather change": 90,
  "fabric change": 90,
  "foam replacement": 180,
  "recliner repair": 90,
  "bed repair": 90,
  "chair repair": 90,
  "office chair repair": 90,
  "wardrobe and cabinet": 60,
  "wardrobe repair": 60,
  "modular furniture repair": 60,
  "furniture polishing": 180,
  "table and wood polish": 180,
  "wooden furniture repair": 90,
  "furniture restoration": 180,
  "other damage / something else": 30
};
function defaultWarrantyDays_(service) {
  const k = String(service || "").trim().toLowerCase();
  if (!k) return 30;
  if (SERVICE_WARRANTY_DAYS[k] !== undefined) return SERVICE_WARRANTY_DAYS[k];
  for (const name in SERVICE_WARRANTY_DAYS) {
    if (k.indexOf(name) >= 0 || name.indexOf(k) >= 0) return SERVICE_WARRANTY_DAYS[name];
  }
  if (/polish|melamine|\bpu\b|duco/.test(k)) return 180;
  if (/foam/.test(k)) return 180;
  if (/restoration/.test(k)) return 180;
  if (/wardrobe|cabinet|kitchen|shutter|hinge|drawer|sliding|modular/.test(k)) return 60;
  if (/fabric|leather|upholst|recliner|chair|bed|hydraulic|sofa|couch|wood|table/.test(k)) return 90;
  return 30;
}
const REVIEW_HEAD = ["Received", "Status", "Review ID", "Booking ID", "Name", "Area", "Service", "Rating", "Feedback", "Consent", "Verified", "Admin Notes", "Approved Date"];
const REVIEW_STATUSES = ["Pending", "Approved", "Rejected"];
const PAYMENTS = ["Unpaid", "Advance Paid", "Paid"];
const PAY_MODES = ["", "Cash", "UPI", "Card", "Bank Transfer", "Mixed"];
const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call", "Archived"];
const TZ = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAPS_RE = /^https:\/\/www\.google\.com\/maps\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/;
const ID_RE = /^(?:KV|KQ|KB|WC|RV)-\d{6}-[A-Z0-9]{4,8}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PIN_RE = /^[A-Za-z0-9]{4,12}$/;
const ALLOWED_MIME = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1500000; // ~1.5 MB per compressed photo
const UPLOAD_FOLDER_NAME = "KASTHIVO Uploads";
const BLOCKED_DATES_DEFAULT = [];   // e.g. ["2027-01-26"]
const CLOSED_WEEKDAYS_DEFAULT = []; // e.g. [0] for Sunday

// Script sheet ke andar bani ho ya alag, dono mein chalega.
function book_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("SHEET_ID");
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create("KASTHIVO Bookings");
  props.setProperty("SHEET_ID", ss.getId());
  return ss;
}

// ===== Security Helpers (constant-time compare, salted PIN hashing, magic-byte check, CRLF & formula guards) =====
function safeEq_(a, b) {
  const ha = sha256Hex_(Utilities.newBlob(String(a === undefined || a === null ? "" : a)).getBytes());
  const hb = sha256Hex_(Utilities.newBlob(String(b === undefined || b === null ? "" : b)).getBytes());
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function hashPin_(pin) {
  const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  const digest = sha256Hex_(Utilities.newBlob(salt + ":" + String(pin)).getBytes());
  return "h1$" + salt + "$" + digest;
}

function verifyPin_(stored, supplied) {
  const st = String(stored || "").replace(/^'/, "").trim();
  const sp = String(supplied || "").trim();
  if (!st || !sp) return { ok: false, legacy: false };
  if (st.indexOf("h1$") === 0) {
    const parts = st.split("$");
    if (parts.length !== 3 || !parts[1] || !parts[2]) return { ok: false, legacy: false };
    const digest = sha256Hex_(Utilities.newBlob(parts[1] + ":" + sp).getBytes());
    return { ok: safeEq_(digest, parts[2]), legacy: false };
  }
  return { ok: st.length >= 4 && safeEq_(st, sp), legacy: true };
}

function hasValidImageMagic_(bytes, mime) {
  if (!bytes || bytes.length < 12) return false;
  const u = function (idx) { return bytes[idx] < 0 ? bytes[idx] + 256 : bytes[idx]; };
  if (mime === "image/jpeg") return u(0) === 0xFF && u(1) === 0xD8 && u(2) === 0xFF;
  if (mime === "image/png") return u(0) === 0x89 && u(1) === 0x50 && u(2) === 0x4E && u(3) === 0x47 && u(4) === 0x0D && u(5) === 0x0A && u(6) === 0x1A && u(7) === 0x0A;
  if (mime === "image/webp") {
    return u(0) === 0x52 && u(1) === 0x49 && u(2) === 0x46 && u(3) === 0x46 &&
           u(8) === 0x57 && u(9) === 0x45 && u(10) === 0x42 && u(11) === 0x50;
  }
  return false;
}

function cleanLine_(v, maxLen) {
  return String(v === undefined || v === null ? "" : v).replace(/[\r\n\x00-\x1f\x7f]+/g, " ").trim().slice(0, maxLen || 200);
}

function cellSafe_(v, maxLen) {
  const s = String(v === undefined || v === null ? "" : v).trim().slice(0, maxLen || 500);
  if (!s) return "";
  return /^[=+\-@\t\r]/.test(s) ? ("'" + s) : s;
}

function genId_(prefix) {
  return prefix + "-" + Utilities.formatDate(new Date(), TZ, "yyMMdd") + "-" + Utilities.getUuid().replace(/-/g, "").slice(0, 6).toUpperCase();
}

function burstLimit_(cache, key, maxCount, ttlSec) {
  const cur = Number(cache.get(key) || 0);
  if (cur >= maxCount) return false;
  cache.put(key, String(cur + 1), ttlSec);
  return true;
}

function getBlockedDates_() {
  const raw = PropertiesService.getScriptProperties().getProperty("BLOCKED_DATES") || "";
  const extra = raw.split(",").map(function (s) { return s.trim(); }).filter(function (s) { return DATE_RE.test(s); });
  return BLOCKED_DATES_DEFAULT.concat(extra);
}

function getClosedWeekdays_() {
  const raw = PropertiesService.getScriptProperties().getProperty("CLOSED_WEEKDAYS") || "";
  const extra = raw.split(",").map(function (s) { return s.trim(); }).filter(function (s) { return /^[0-6]$/.test(s); }).map(Number);
  return CLOSED_WEEKDAYS_DEFAULT.concat(extra);
}

function isDateClosed_(dateStr) {
  if (getBlockedDates_().indexOf(dateStr) >= 0) return true;
  const wd = new Date(dateStr + "T12:00:00+05:30").getUTCDay();
  return getClosedWeekdays_().indexOf(wd) >= 0;
}

function getSlotCapacity_() {
  const raw = Number(PropertiesService.getScriptProperties().getProperty("SLOT_CAPACITY_OVERRIDE") || "");
  return (raw >= 1 && raw <= 20) ? Math.floor(raw) : SLOT_CAPACITY;
}

function getSettingsObj_() {
  return {
    slotCapacity: getSlotCapacity_(),
    blockedDates: getBlockedDates_(),
    closedWeekdays: getClosedWeekdays_()
  };
}

function istStamp_() {
  return Utilities.formatDate(new Date(), TZ, "d MMM h:mm a");
}

function appendHistory_(oldText, entry) {
  const prev = String(oldText || "").replace(/^'/, "").trim();
  const next = (prev ? prev + "\n" : "") + istStamp_() + " · " + entry;
  return next.split("\n").slice(-25).join("\n").slice(0, 1500);
}

function verifyTurnstile_(token) {
  const secret = PropertiesService.getScriptProperties().getProperty("TURNSTILE_SECRET") || "";
  if (!secret) return true; // optional: only enforced when secret is configured
  if (!token) return false;
  try {
    const res = UrlFetchApp.fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "post",
      payload: { secret: secret, response: String(token) },
      muteHttpExceptions: true
    });
    const out = JSON.parse(res.getContentText() || "{}");
    return Boolean(out.success);
  } catch (err) {
    return false;
  }
}

function formatDateCell_(v) {
  return v instanceof Date ? Utilities.formatDate(v, TZ, "yyyy-MM-dd") : String(v === undefined || v === null ? "" : v).replace(/^'/, "");
}

// Optional Google Calendar sync when CALENDAR_SYNC_ENABLED === "true"
function syncCalendarEvent_(rowObj) {
  if (PropertiesService.getScriptProperties().getProperty("CALENDAR_SYNC_ENABLED") !== "true") return;
  if (!rowObj || !DATE_RE.test(rowObj.date) || SLOTS.indexOf(rowObj.time) === -1) return;
  try {
    const cal = CalendarApp.getDefaultCalendar();
    const hours = { "10 AM - 1 PM": [10, 13], "1 PM - 4 PM": [13, 16], "4 PM - 7 PM": [16, 19] }[rowObj.time];
    const start = new Date(rowObj.date + "T" + String(hours[0]).padStart(2, "0") + ":00:00+05:30");
    const end = new Date(rowObj.date + "T" + String(hours[1]).padStart(2, "0") + ":00:00+05:30");
    const title = "KASTHIVO: " + rowObj.service + " (" + rowObj.name + ")";
    const desc = [
      "ID: " + rowObj.id,
      "Phone: " + rowObj.phone,
      "Area: " + rowObj.area,
      rowObj.address ? "Address: " + rowObj.address : "",
      rowObj.location_url ? "Map pin: " + rowObj.location_url : "",
      "Problem: " + rowObj.problem
    ].filter(Boolean).join("\n");
    cal.createEvent(title, start, end, { location: rowObj.address || rowObj.area, description: desc });
  } catch (err) {
    console.error("Calendar sync skipped: " + err);
  }
}

// Editor mein upar "setup" chunkar Run dabayein: permission maangega aur Execution log mein result dikhayega.
function setup() {
  sheet_("Bookings");
  sheet_("Inquiries");
  getUploadFolder_();
  const mail = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(mail, "KASTHIVO setup OK", "Sheet: " + book_().getUrl());
  const pass = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD") || "";
  Logger.log("Sheet: " + book_().getUrl());
  Logger.log("Email bheja: " + mail);
  Logger.log(pass.length >= 10 ? "Admin password: OK" : "Admin password: ADMIN_PASSWORD (10+ characters) set karein");
}

function sheet_(name) {
  const ss = book_();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.appendRow(HEAD);
    s.setFrozenRows(1);
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES).build();
    s.getRange("B2:B1000").setDataValidation(rule);
  } else {
    if (!s.getRange(1, 12).getValue()) s.getRange(1, 12).setValue("Map Pin");
    if (!s.getRange(1, 13).getValue()) s.getRange(1, 13).setValue("Photos");
    for (let c = 14; c <= HEAD.length; c++) if (!s.getRange(1, c).getValue()) s.getRange(1, c).setValue(HEAD[c - 1]);
  }
  return s;
}

function getUploadFolder_() {
  const it = DriveApp.getFoldersByName(UPLOAD_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(UPLOAD_FOLDER_NAME);
}

// Saves up to 3 validated photos into a private Drive folder owned by the account (no public exposure).
function savePhotos_(refId, photos) {
  if (!Array.isArray(photos) || !photos.length) return [];
  const safeId = String(refId || "KV").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "KV";
  const folder = getUploadFolder_();
  const urls = [];
  photos.slice(0, MAX_PHOTOS).forEach(function (ph, i) {
    if (!ph || !ph.base64) return;
    const mime = String(ph.type || "image/jpeg");
    const ext = ALLOWED_MIME[mime];
    if (!ext) return;
    const b64 = String(ph.base64);
    if (b64.length > MAX_PHOTO_BYTES * 1.4) return;
    try {
      const bytes = Utilities.base64Decode(b64);
      if (bytes.length < 12 || bytes.length > MAX_PHOTO_BYTES || !hasValidImageMagic_(bytes, mime)) return;
      const blob = Utilities.newBlob(bytes, mime, safeId + "-" + (i + 1) + ext);
      const file = folder.createFile(blob);
      urls.push(file.getUrl());
    } catch (err) {
      // Skip malformed image without failing booking
    }
  });
  return urls;
}

function todayIST_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
}

function booked_() {
  const count = {};
  sheet_("Bookings").getDataRange().getValues().slice(1).forEach(function (r) {
    if (r[1] === "Cancelled" || r[1] === "Slot clash - call" || r[1] === "Archived") return;
    const d = formatDateCell_(r[6]);
    const key = d + "|" + String(r[7]).replace(/^'/, "");
    count[key] = (count[key] || 0) + 1;
  });
  return count;
}

function staffList_(includePin) {
  const ss = book_();
  const s = ss.getSheetByName("Services & Staff");
  if (!s) return [];
  const vals = s.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i];
    const name = String(r[1] || "").replace(/^'/, "").trim();
    if (!name) continue;
    const rawPin = String(r[4] || "").replace(/^'/, "").trim();
    const o = {
      service: String(r[0] || "").replace(/^'/, "").trim(),
      name: name,
      phone: String(r[2] || "").replace(/\D/g, "").slice(-10),
      commission: Math.max(0, Math.min(100, Number(r[3]) || 0)),
      hasPin: rawPin.indexOf("h1$") === 0 || rawPin.length >= 4
    };
    if (includePin) { o._pin = rawPin; o._rowIdx = i + 1; }
    out.push(o);
  }
  return out;
}

function parsePayload_(e) {
  if (e && e.postData && e.postData.contents) {
    try {
      const parsed = JSON.parse(e.postData.contents);
      if (parsed && typeof parsed === "object") return parsed;
    } catch (err) {
      // Fall back to form parameters
    }
  }
  return (e && e.parameter) || {};
}

// Public slot availability endpoint (no customer details ever returned).
function doGet(e) {
  const date = String((e && e.parameter && e.parameter.date) || "").trim();
  if (!DATE_RE.test(date)) {
    return json_({ full: [], error: "invalid_date", blocked: getBlockedDates_(), closed: getClosedWeekdays_() });
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = "slots_" + date;
  const cached = cache.get(cacheKey);
  if (cached) {
    return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
  }

  const closedDay = isDateClosed_(date);
  const count = booked_();
  const full = closedDay ? SLOTS.slice() : SLOTS.filter(function (t) { return (count[date + "|" + t] || 0) >= getSlotCapacity_(); });
  const payload = JSON.stringify({ full: full, holiday: closedDay, blocked: getBlockedDates_(), closed: getClosedWeekdays_() });
  cache.put(cacheKey, payload, 30);
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}

// Customer self-service booking lookup / reschedule / cancel (requires Booking ID + last 4 digits of mobile)
function customerAction_(p) {
  const action = String(p.action || "");
  const id = String(p.id || "").trim().toUpperCase();
  const last4 = String(p.last4 || "").replace(/\D/g, "");
  if (!id || id.length > 32 || last4.length !== 4) {
    return { error: "Please enter a valid Booking ID and last 4 digits of your mobile number." };
  }
  const cache = CacheService.getScriptCache();
  const failKey = "ctfail_" + id.replace(/[^A-Z0-9-]/g, "").slice(0, 28);
  if (Number(cache.get(failKey) || 0) >= 8) {
    return { error: "Too many failed attempts. Please try again after 15 minutes." };
  }

  const sheetName = id.indexOf("KQ-") === 0 ? "Inquiries" : "Bookings";
  const s = sheet_(sheetName);
  const findRow_ = function () {
    const vals = s.getDataRange().getValues();
    for (let i = 1; i < vals.length; i++) {
      const rid = String(vals[i][2] || "").replace(/^'/, "").trim().toUpperCase();
      const rphone = String(vals[i][4] || "").replace(/\D/g, "").slice(-4);
      if (rid === id && rphone === last4) return { rowIdx: i + 1, r: vals[i] };
    }
    return null;
  };
  let hit = findRow_();
  if (!hit) {
    cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), 900);
    return { error: "Booking not found. Please check your Booking ID and last 4 digits." };
  }
  cache.remove(failKey);
  const rowIdx = hit.rowIdx;
  const r = hit.r;
  const st = String(r[1] || "New");
  const svc = String(r[5] || "").replace(/^'/, "");
  const pay = String(r[16] || "Unpaid");
  const isBk = sheetName !== "Inquiries";
  const wDays = isBk ? Math.max(0, Math.floor(Number(r[24]) || 0)) : 0;
  const compDate = isBk ? formatDateCell_(r[25]) : "";
  const expiry = (isBk && wDays > 0 && DATE_RE.test(compDate)) ? addDaysIST_(compDate, wDays) : "";
  const today = todayIST_();
  let wState = "none";
  let wLeft = 0;
  if (isBk) {
    if (st === "Completed") {
      if (wDays <= 0 || !expiry) wState = "none";
      else if (today > expiry) wState = "expired";
      else if (pay !== "Paid") { wState = "pending_payment"; wLeft = daysBetweenIST_(today, expiry); }
      else { wState = "active"; wLeft = daysBetweenIST_(today, expiry); }
    } else if (st !== "Cancelled" && st !== "Archived") {
      wState = "upcoming";
    }
  }
  const record = {
    id: String(r[2] || "").replace(/^'/, ""),
    status: st,
    service: svc,
    date: formatDateCell_(r[6]),
    time: String(r[7] || "").replace(/^'/, ""),
    area: String(r[8] || "").replace(/^'/, ""),
    technician: String(r[14] || "").replace(/^'/, ""),
    amount: String(r[15] || ""),
    payment: pay,
    type: isBk ? "booking" : "inquiry",
    completed_date: compDate,
    warranty_days: wDays,
    expiry_date: expiry,
    warranty_state: wState,
    warranty_active: wState === "active",
    warranty_days_left: wLeft,
    service_warranty_days: isBk ? defaultWarrantyDays_(svc) : 0
  };

  if (action === "track") return { ok: true, booking: record };

  if (sheetName !== "Bookings") return { error: "Only visit bookings can be rescheduled or cancelled online." };
  if (record.status === "Completed" || record.status === "Cancelled" || record.status === "Archived") {
    return { error: "This booking is already " + record.status.toLowerCase() + " and cannot be changed online." };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Re-read row inside lock to prevent TOCTOU race overwriting Completed/Cancelled status
    const fresh = findRow_();
    if (!fresh) return { error: "Booking not found. Please refresh and try again." };
    const fr = fresh.r;
    const fIdx = fresh.rowIdx;
    const fStatus = String(fr[1] || "New");
    if (fStatus === "Completed" || fStatus === "Cancelled" || fStatus === "Archived") {
      return { error: "This booking is already " + fStatus.toLowerCase() + " and cannot be changed online." };
    }
    const fDate = formatDateCell_(fr[6]);
    const fTime = String(fr[7] || "").replace(/^'/, "");

    if (action === "cancel") {
      const reason = cleanLine_(p.reason, 200);
      const oldNote = String(fr[13] || "").replace(/^'/, "");
      const newNote = (oldNote ? oldNote + " | " : "") + "Customer cancelled online" + (reason ? ": " + reason : "");
      s.getRange(fIdx, 2).setValue("Cancelled");
      s.getRange(fIdx, 14).setValue("'" + newNote.slice(0, 500));
      if (fDate) cache.remove("slots_" + fDate);
      try {
        if (MailApp.getRemainingDailyQuota() > 5) {
          MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "KASTHIVO: booking cancelled " + cleanLine_(record.id, 30),
            "Booking " + record.id + " (" + fDate + " " + fTime + ") cancelled by customer.\nReason: " + (reason || "Not specified"));
        }
      } catch (err) {}
      record.status = "Cancelled";
      return { ok: true, booking: record, message: "Your booking has been cancelled." };
    }

    if (action === "reschedule") {
      const newDate = String(p.date || "").trim();
      const newTime = String(p.time || "").trim();
      if (!DATE_RE.test(newDate) || newDate < todayIST_() || SLOTS.indexOf(newTime) === -1) {
        return { error: "Please select a valid upcoming date and time slot." };
      }
      if (isDateClosed_(newDate)) {
        return { error: "We are closed on this date. Please pick another date." };
      }
      if ((newDate !== fDate || newTime !== fTime) && (booked_()[newDate + "|" + newTime] || 0) >= getSlotCapacity_()) {
        return { error: "That slot is already booked. Please choose another slot." };
      }
      const oldSlot = fDate + " " + fTime;
      const oldNote = String(fr[13] || "").replace(/^'/, "");
      const newNote = (oldNote ? oldNote + " | " : "") + "Rescheduled from " + oldSlot + " to " + newDate + " " + newTime;
      s.getRange(fIdx, 7).setValue("'" + newDate);
      s.getRange(fIdx, 8).setValue("'" + newTime);
      s.getRange(fIdx, 2).setValue("New");
      s.getRange(fIdx, 14).setValue("'" + newNote.slice(0, 500));
      if (fDate) cache.remove("slots_" + fDate);
      cache.remove("slots_" + newDate);
      try {
        if (MailApp.getRemainingDailyQuota() > 5) {
          MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "KASTHIVO: booking rescheduled " + cleanLine_(record.id, 30),
            "Booking " + record.id + " moved from " + oldSlot + " to " + newDate + " (" + newTime + ").");
        }
      } catch (err) {}
      record.date = newDate;
      record.time = newTime;
      record.status = "New";
      return { ok: true, booking: record, message: "Your booking has been rescheduled to " + newDate + " (" + newTime + ")." };
    }
  } finally {
    lock.releaseLock();
  }
  return { error: "Unknown action." };
}

// ===== Secure Warranty Claim & Anti-Fraud Verification System =====
function warrantySheet_() {
  const ss = book_();
  let s = ss.getSheetByName("Warranty Claims");
  if (!s) {
    s = ss.insertSheet("Warranty Claims");
    s.setTabColor("#0f3d2e");
    s.appendRow(WARRANTY_HEAD);
    s.setFrozenRows(1);
    header_(s.getRange(1, 1, 1, WARRANTY_HEAD.length));
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(WARRANTY_STATUSES).build();
    s.getRange("B2:B1000").setDataValidation(rule);
  } else {
    for (let c = 1; c <= WARRANTY_HEAD.length; c++) {
      if (!s.getRange(1, c).getValue()) s.getRange(1, c).setValue(WARRANTY_HEAD[c - 1]);
    }
  }
  return s;
}

function addDaysIST_(dateStr, days) {
  if (!DATE_RE.test(dateStr)) return "";
  const ms = new Date(dateStr + "T12:00:00+05:30").getTime() + Math.floor(Number(days) || 0) * 86400000;
  return Utilities.formatDate(new Date(ms), TZ, "yyyy-MM-dd");
}

function daysBetweenIST_(fromDate, toDate) {
  if (!DATE_RE.test(fromDate) || !DATE_RE.test(toDate)) return 0;
  const a = new Date(fromDate + "T12:00:00+05:30").getTime();
  const b = new Date(toDate + "T12:00:00+05:30").getTime();
  return Math.round((b - a) / 86400000);
}

function sha256Hex_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes).map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return ("0" + v.toString(16)).slice(-2);
  }).join("");
}

function savePhotosWithHashes_(refId, photos) {
  if (!Array.isArray(photos) || !photos.length) return { urls: [], hashes: [] };
  const safeId = String(refId || "WC").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "WC";
  const folder = getUploadFolder_();
  const urls = [], hashes = [];
  photos.slice(0, MAX_PHOTOS).forEach(function (ph, i) {
    if (!ph || !ph.base64) return;
    const mime = String(ph.type || "image/jpeg");
    const ext = ALLOWED_MIME[mime];
    if (!ext) return;
    const b64 = String(ph.base64);
    if (b64.length > MAX_PHOTO_BYTES * 1.4) return;
    try {
      const bytes = Utilities.base64Decode(b64);
      if (bytes.length > MAX_PHOTO_BYTES || bytes.length < 500 || !hasValidImageMagic_(bytes, mime)) return;
      const hash = sha256Hex_(bytes);
      const blob = Utilities.newBlob(bytes, mime, safeId + "-" + (i + 1) + ext);
      const file = folder.createFile(blob);
      urls.push(file.getUrl());
      hashes.push(hash);
    } catch (err) {
      // Skip invalid photo
    }
  });
  return { urls: urls, hashes: hashes };
}

function warrantyRows_(includeHashes) {
  const keys = ["received", "status", "claim_id", "booking_id", "name", "phone", "service", "completed_date", "expiry_date", "issue_type", "description", "photos", "photo_hashes", "risk_level", "risk_flags", "inspection_slot", "technician", "resolution_notes", "history"];
  return warrantySheet_().getDataRange().getValues().slice(1).map(function (r) {
    const o = {};
    keys.forEach(function (k, i) {
      if (k === "photo_hashes" && !includeHashes) return;
      const v = r[i];
      o[k] = v instanceof Date
        ? (k === "received" ? v.toISOString() : Utilities.formatDate(v, TZ, "yyyy-MM-dd"))
        : String(v === undefined ? "" : v).replace(/^'/, "");
    });
    return o;
  });
}

function findVerifiedBooking_(bookingId, phone10) {
  const vals = sheet_("Bookings").getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i];
    const rid = String(r[2] || "").replace(/^'/, "").trim().toUpperCase();
    const rph = String(r[4] || "").replace(/\D/g, "").slice(-10);
    if (rid === bookingId && rph === phone10) {
      const wDays = Math.max(0, Math.floor(Number(r[24]) || 0));
      const compDate = formatDateCell_(r[25]) || (String(r[1] || "") === "Completed" ? formatDateCell_(r[6]) : "");
      const expiry = (wDays > 0 && DATE_RE.test(compDate)) ? addDaysIST_(compDate, wDays) : "";
      return {
        rowIdx: i + 1,
        id: rid,
        status: String(r[1] || ""),
        name: String(r[3] || "").replace(/^'/, ""),
        phone: rph,
        service: String(r[5] || "").replace(/^'/, ""),
        area: String(r[8] || "").replace(/^'/, ""),
        payment: String(r[16] || "Unpaid"),
        technician: String(r[14] || "").replace(/^'/, ""),
        warranty_days: wDays,
        completed_date: compDate,
        expiry_date: expiry
      };
    }
  }
  return null;
}

function warrantyPublicAction_(p) {
  const action = String(p.action || "");
  const cache = CacheService.getScriptCache();

  if (action === "warranty_track") {
    const cid = String(p.claim_id || "").trim().toUpperCase();
    const last4 = String(p.last4 || "").replace(/\D/g, "");
    if (!cid || last4.length !== 4) {
      return { error: "Enter your Claim ID (e.g. WC-261227-XXXX) and last 4 digits of your mobile number." };
    }
    const fkey = "wtfail_" + cid;
    if (Number(cache.get(fkey) || 0) >= 8) {
      return { error: "Too many failed attempts. Please try again after 15 minutes." };
    }
    const rows = warrantyRows_(false);
    const match = rows.filter(function (r) {
      return r.claim_id.toUpperCase() === cid && r.phone.slice(-4) === last4;
    })[0];
    if (!match) {
      cache.put(fkey, String(Number(cache.get(fkey) || 0) + 1), 900);
      return { error: "Claim not found. Please check your Claim ID and last 4 digits." };
    }
    cache.remove(fkey);
    return {
      ok: true,
      claim: {
        claim_id: match.claim_id,
        booking_id: match.booking_id,
        status: match.status,
        service: match.service,
        issue_type: match.issue_type,
        expiry_date: match.expiry_date,
        inspection_slot: match.inspection_slot,
        technician: match.technician,
        resolution_notes: match.resolution_notes,
        received: match.received
      }
    };
  }

  // Verify Booking ID + full 10-digit Mobile (strict anti-impersonation)
  const bid = String(p.booking_id || "").trim().toUpperCase();
  const phone = String(p.phone || "").replace(/\D/g, "").slice(-10);
  if (!bid || !PHONE_RE.test(phone)) {
    return { error: "Enter a valid Booking ID (e.g. KV-261227-ABCD) and your registered 10-digit mobile number." };
  }
  const failKey = "wfail_" + bid;
  if (Number(cache.get(failKey) || 0) >= 5) {
    return { error: "Too many failed verification attempts. Please try again after 15 minutes." };
  }
  const bk = findVerifiedBooking_(bid, phone);
  if (!bk) {
    cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), 900);
    return { error: "No matching booking found for that Booking ID and mobile number." };
  }
  cache.remove(failKey);

  const today = todayIST_();
  const existingClaims = warrantyRows_(true).filter(function (c) { return c.booking_id.toUpperCase() === bid; });
  const openClaim = existingClaims.filter(function (c) {
    return ["Submitted", "Under Review", "Inspection Scheduled", "Approved"].indexOf(c.status) >= 0;
  })[0];

  let eligible = true;
  let reason = "";
  if (bk.status !== "Completed") {
    eligible = false;
    reason = "Warranty claims are only available for Completed bookings (current status: " + bk.status + ").";
  } else if (bk.payment !== "Paid") {
    eligible = false;
    reason = "Full payment must be cleared on this booking before filing a warranty claim (current payment: " + bk.payment + ").";
  } else if (bk.warranty_days <= 0 || !bk.expiry_date) {
    eligible = false;
    reason = "No active warranty period is recorded for this booking yet. If your estimate included warranty, please message us on WhatsApp.";
  } else if (today > bk.expiry_date) {
    eligible = false;
    reason = "This warranty expired on " + bk.expiry_date + ". Contact us on WhatsApp for a paid repair inspection.";
  } else if (openClaim) {
    eligible = false;
    reason = "An active claim (" + openClaim.claim_id + " — " + openClaim.status + ") already exists for this booking.";
  }

  const daysLeft = (bk.expiry_date && today <= bk.expiry_date) ? daysBetweenIST_(today, bk.expiry_date) : 0;
  let wState = "active";
  if (bk.status !== "Completed") wState = "incomplete";
  else if (bk.payment !== "Paid") wState = "pending_payment";
  else if (bk.warranty_days <= 0 || !bk.expiry_date) wState = "none";
  else if (today > bk.expiry_date) wState = "expired";
  else if (openClaim) wState = "open_claim";

  if (action === "warranty_check") {
    return {
      ok: true,
      eligible: eligible,
      reason: reason,
      warranty_state: wState,
      booking: {
        id: bk.id,
        service: bk.service,
        status: bk.status,
        payment: bk.payment,
        completed_date: bk.completed_date,
        warranty_days: bk.warranty_days,
        service_default_days: defaultWarrantyDays_(bk.service),
        expiry_date: bk.expiry_date,
        days_remaining: daysLeft,
        prior_claims: existingClaims.length,
        open_claim_id: openClaim ? openClaim.claim_id : ""
      }
    };
  }

  if (action === "warranty_submit") {
    if (!eligible) return { error: reason || "This booking is not eligible for a warranty claim." };
    if (!verifyTurnstile_(p.turnstile_token)) {
      return { error: "Security check failed. Please refresh and try again." };
    }
    if (String(p.declaration) !== "true") {
      return { error: "Please accept the warranty integrity declaration before submitting." };
    }
    const issue = WARRANTY_ISSUES.indexOf(String(p.issue_type || "")) >= 0 ? String(p.issue_type) : "";
    const desc = String(p.description || "").trim().slice(0, 600);
    if (!issue || desc.length < 15) {
      return { error: "Please select an issue category and describe the defect clearly (at least 15 characters)." };
    }

    const coolKey = "wcool_" + phone;
    if (cache.get(coolKey)) {
      return { error: "Please wait 2 minutes before submitting another claim." };
    }

    let photosArr = [];
    try { photosArr = Array.isArray(p.photos) ? p.photos : JSON.parse(String(p.photos || "[]")); } catch (err) {}
    if (!photosArr.length) {
      return { error: "At least 1 clear defect photo is mandatory to validate your warranty claim." };
    }

    const claimId = genId_("WC");
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      // Re-check for race-condition duplicate open claim inside lock
      const allClaims = warrantyRows_(true);
      const lockedPrior = allClaims.filter(function (c) { return c.booking_id.toUpperCase() === bid; });
      const raceOpen = lockedPrior.filter(function (c) {
        return ["Submitted", "Under Review", "Inspection Scheduled", "Approved"].indexOf(c.status) >= 0;
      })[0];
      if (raceOpen) {
        return { error: "An active claim (" + raceOpen.claim_id + ") already exists for this booking." };
      }

      const saved = savePhotosWithHashes_(claimId, photosArr);
      if (!saved.urls.length) {
        return { error: "Uploaded photo(s) were invalid or too large. Please upload clear JPG/PNG/WebP photos (max 1.5 MB each)." };
      }

      // Anti-Fraud Risk Scoring Engine
      const knownHashes = {};
      allClaims.forEach(function (c) {
        String(c.photo_hashes || "").split(",").forEach(function (h) {
          const clean = h.trim();
          if (clean) knownHashes[clean] = c.claim_id;
        });
      });

      const flags = [];
      let score = 0;
      const dupMatch = saved.hashes.filter(function (h) { return !!knownHashes[h]; });
      if (dupMatch.length) {
        flags.push("Duplicate photo hash (matches " + knownHashes[dupMatch[0]] + ")");
        score += 3;
      }
      if (lockedPrior.length >= 2) {
        flags.push("Repeat claim (" + (lockedPrior.length + 1) + " total on booking)");
        score += 2;
      } else if (lockedPrior.length === 1) {
        flags.push("2nd claim on same booking");
        score += 1;
      }
      if (saved.urls.length < 2) {
        flags.push("Only 1 evidence photo");
        score += 1;
      }
      if (daysLeft <= 3) {
        flags.push("Filed within final 3 days before expiry");
        score += 1;
      }
      const riskLevel = score >= 3 ? "HIGH" : score >= 1 ? "MEDIUM" : "LOW";
      const auditInit = appendHistory_("", "Claim submitted online · Risk: " + riskLevel + (flags.length ? " (" + flags.join("; ") + ")" : ""));

      warrantySheet_().appendRow([
        new Date(), "Submitted", "'" + claimId, "'" + bk.id, "'" + bk.name, "'" + bk.phone,
        "'" + bk.service, "'" + bk.completed_date, "'" + bk.expiry_date,
        "'" + issue, "'" + desc, "'" + saved.urls.join("\n"), "'" + saved.hashes.join(","),
        riskLevel, "'" + flags.join(" | "), "", "'" + bk.technician, "", "'" + auditInit
      ]);
      cache.put(coolKey, "1", 120);

      // Owner alert email with Risk badge & private Drive photo links
      try {
        if (MailApp.getRemainingDailyQuota() > 5) {
          const mailBody = [
            "New Warranty Claim: " + claimId,
            "Risk Level: " + riskLevel + (flags.length ? " [" + flags.join(", ") + "]" : ""),
            "Booking ID: " + bk.id,
            "Customer: " + bk.name + " (+91 " + bk.phone + ")",
            "Service: " + bk.service,
            "Completed: " + bk.completed_date + " | Expiry: " + bk.expiry_date,
            "Issue: " + issue,
            "Description: " + desc,
            "Photos (Private Drive):\n" + saved.urls.join("\n"),
            "",
            "Review in Admin Studio → Warranty tab."
          ].join("\n");
          MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "KASTHIVO Warranty [" + cleanLine_(riskLevel, 10) + "]: " + cleanLine_(claimId, 30), mailBody);
        }
      } catch (err) {}

      return {
        ok: true,
        claim_id: claimId,
        risk_level: riskLevel,
        status: "Submitted",
        expiry_date: bk.expiry_date,
        message: "Warranty claim submitted securely! Save your Claim ID to track progress."
      };
    } finally {
      lock.releaseLock();
    }
  }

  return { error: "Unknown warranty action." };
}

// ===== Moderated Customer Reviews (Pending -> Admin Approved -> Public) =====
function reviewSheet_() {
  const ss = book_();
  let s = ss.getSheetByName("Reviews");
  if (!s) {
    s = ss.insertSheet("Reviews");
    s.setTabColor("#b45309");
    s.appendRow(REVIEW_HEAD);
    s.setFrozenRows(1);
    header_(s.getRange(1, 1, 1, REVIEW_HEAD.length));
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(REVIEW_STATUSES).build();
    s.getRange("B2:B1000").setDataValidation(rule);
  } else {
    for (let c = 1; c <= REVIEW_HEAD.length; c++) {
      if (!s.getRange(1, c).getValue()) s.getRange(1, c).setValue(REVIEW_HEAD[c - 1]);
    }
  }
  return s;
}

function reviewRows_() {
  const keys = ["received", "status", "id", "booking_id", "name", "area", "service", "rating", "text", "consent", "verified", "admin_notes", "approved_date"];
  return reviewSheet_().getDataRange().getValues().slice(1).map(function (r) {
    const o = {};
    keys.forEach(function (k, i) {
      const v = r[i];
      o[k] = v instanceof Date
        ? (k === "received" ? v.toISOString() : Utilities.formatDate(v, TZ, "yyyy-MM-dd"))
        : String(v === undefined ? "" : v).replace(/^'/, "");
    });
    o.rating = Math.max(1, Math.min(5, Math.floor(Number(o.rating) || 5)));
    return o;
  });
}

function publicApprovedReviews_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get("public_reviews");
  if (cached) {
    try { return JSON.parse(cached); } catch (err) {}
  }
  const approved = reviewRows_().filter(function (r) {
    return r.status === "Approved";
  }).map(function (r) {
    return {
      name: r.name,
      area: r.area,
      service: r.service,
      rating: r.rating,
      text: r.text,
      verified: r.verified === "Yes",
      date: r.approved_date || String(r.received || "").slice(0, 10)
    };
  });
  const out = { ok: true, reviews: approved };
  try { cache.put("public_reviews", JSON.stringify(out), 60); } catch (err) {}
  return out;
}

function reviewPublicAction_(p) {
  if (p.action === "reviews_public") {
    return publicApprovedReviews_();
  }
  if (p.action === "review_submit") {
    if (p.website) return { ok: true, id: "RV-IGNORED", status: "Pending" }; // honeypot
    if (!verifyTurnstile_(p.turnstile_token)) {
      return { error: "Security check failed. Please refresh and try again." };
    }
    const name = String(p.name || "").trim().slice(0, 60);
    const area = String(p.area || "").trim().slice(0, 60);
    const service = String(p.service || "").trim().slice(0, 80);
    const text = String(p.text || "").trim().slice(0, 800);
    const rating = Math.floor(Number(p.rating) || 0);
    const bid = String(p.booking_id || "").trim().toUpperCase().slice(0, 28);
    if (name.length < 2 || area.length < 2 || rating < 1 || rating > 5 || text.length < 10) {
      return { error: "Please fill name, area, rating (1–5), and feedback (at least 10 characters)." };
    }
    if (String(p.consent) !== "true") {
      return { error: "Please tick the permission checkbox before submitting your review." };
    }
    const cache = CacheService.getScriptCache();
    if (!burstLimit_(cache, "rev_burst", 20, 300)) {
      return { error: "Too many review submissions right now. Please try again in a few minutes." };
    }
    const coolKey = "rcool_" + (name + "_" + area).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
    if (cache.get(coolKey)) {
      return { error: "Your review was just submitted. Please wait a minute before sending another." };
    }
    // Check if optional Booking ID matches a real non-cancelled booking (and hasn't already been reviewed)
    let verified = "No";
    if (bid) {
      const bVals = sheet_("Bookings").getDataRange().getValues();
      for (let i = 1; i < bVals.length; i++) {
        const bSt = String(bVals[i][1] || "");
        if (String(bVals[i][2] || "").replace(/^'/, "").trim().toUpperCase() === bid && bSt !== "Cancelled" && bSt !== "Archived") {
          verified = "Yes";
          break;
        }
      }
      const existingRv = reviewRows_().filter(function (rv) { return rv.booking_id.toUpperCase() === bid; });
      if (existingRv.length > 0) {
        return { error: "A review for this Booking ID has already been submitted." };
      }
    }
    const rid = genId_("RV");
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      reviewSheet_().appendRow([
        new Date(), "Pending", "'" + rid, "'" + bid, "'" + name, "'" + area,
        "'" + service, rating, "'" + text, "Yes", verified, "", ""
      ]);
      cache.put(coolKey, "1", 60);
    } finally {
      lock.releaseLock();
    }
    try {
      if (MailApp.getRemainingDailyQuota() > 5) {
        MailApp.sendEmail(
          Session.getEffectiveUser().getEmail(),
          "KASTHIVO: New Review Pending Approval (" + cleanLine_(rid, 30) + " · " + rating + "★)",
          "Name: " + name + "\nArea: " + area + "\nService: " + service +
          "\nRating: " + rating + "/5\nBooking ID: " + (bid || "—") + " (Verified: " + verified + ")" +
          "\nFeedback: " + text + "\n\nApprove or reject in Admin Studio → Reviews tab."
        );
      }
    } catch (err) {}
    return {
      ok: true,
      id: rid,
      status: "Pending",
      message: "Thank you! Your review has been submitted successfully and will appear on our website after admin approval."
    };
  }
  return { error: "Unknown review action." };
}

function doPost(e) {
  const p = parsePayload_(e);
  if (p.action === "track" || p.action === "reschedule" || p.action === "cancel") {
    return json_(customerAction_(p));
  }
  if (p.action === "warranty_check" || p.action === "warranty_submit" || p.action === "warranty_track") {
    return json_(warrantyPublicAction_(p));
  }
  if (p.action === "review_submit" || p.action === "reviews_public") {
    return json_(reviewPublicAction_(p));
  }
  if (p.action) return json_(admin_(p));
  if (p.website || !PHONE_RE.test(String(p.phone || ""))) {
    return ContentService.createTextOutput("ignored");
  }
  if (!verifyTurnstile_(p.turnstile_token)) {
    return ContentService.createTextOutput("bot_check_failed");
  }

  const booking = p.type === "booking";
  const dateStr = String(p.date || "").trim();
  const timeStr = String(p.time || "").trim();

  if (booking) {
    if (!DATE_RE.test(dateStr) || dateStr < todayIST_() || SLOTS.indexOf(timeStr) === -1) {
      return ContentService.createTextOutput("invalid_slot");
    }
    if (isDateClosed_(dateStr)) {
      return ContentService.createTextOutput("holiday_closed");
    }
  }

  const rawMapUrl = String(p.location_url || "").trim();
  const safeMapUrl = MAPS_RE.test(rawMapUrl) ? rawMapUrl : "";
  const customerEmail = EMAIL_RE.test(String(p.customer_email || "").trim()) ? String(p.customer_email).trim() : "";

  const cache = CacheService.getScriptCache();
  if (!burstLimit_(cache, "pub_burst", 40, 60)) {
    return ContentService.createTextOutput("rate_limited");
  }
  const coolKey = "cool_" + String(p.phone);
  if (cache.get(coolKey)) {
    return ContentService.createTextOutput("rate_limited");
  }
  cache.put(coolKey, "1", 60);

  const expectedPrefix = p.type === "corporate" ? "KB" : booking ? "KV" : "KQ";
  let reqId = String(p.id || "").trim().toUpperCase();
  if (!ID_RE.test(reqId) || reqId.indexOf(expectedPrefix + "-") !== 0) {
    reqId = genId_(expectedPrefix);
  }

  let photoUrls = [];
  try {
    photoUrls = savePhotos_(reqId, p.photos);
  } catch (err) {
    console.error("Photo save failed: " + err);
  }
  const photoCell = photoUrls.join("\n");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const targetSheet = sheet_(booking ? "Bookings" : "Inquiries");
    const existingIds = targetSheet.getDataRange().getValues().slice(1).map(function (r) {
      return String(r[2] || "").replace(/^'/, "").trim().toUpperCase();
    });
    if (existingIds.indexOf(reqId) >= 0) reqId = genId_(expectedPrefix);

    let status = "New";
    if (booking && (booked_()[dateStr + "|" + timeStr] || 0) >= getSlotCapacity_()) {
      status = "Slot clash - call";
    }
    const clean = Object.assign({}, p, { id: reqId, location_url: safeMapUrl });
    const row = FIELDS.map(function (k) {
      return "'" + String(clean[k] || "").trim().slice(0, 500);
    });
    row.push("'" + photoCell.slice(0, 1500));
    targetSheet.appendRow([new Date(), status].concat(row));
    if (booking) cache.remove("slots_" + dateStr);
  } finally {
    lock.releaseLock();
  }

  // Owner email notification
  try {
    if (MailApp.getRemainingDailyQuota() > 5) {
      const refId = cleanLine_(reqId, 28);
      const clean = Object.assign({}, p, { id: reqId, location_url: safeMapUrl });
      const lines = FIELDS.map(function (k) {
        return k + ": " + String(clean[k] || "").trim().slice(0, 500);
      });
      if (customerEmail) lines.push("customer_email: " + customerEmail);
      if (photoUrls.length) lines.push("photos:\n" + photoUrls.join("\n"));
      MailApp.sendEmail(
        Session.getEffectiveUser().getEmail(),
        "KASTHIVO: new " + (p.type === "corporate" ? "corporate enquiry " : booking ? "booking " : "inquiry ") + refId,
        lines.join("\n")
      );
    }
  } catch (err) {}

  // Optional customer confirmation email (only sent when customer provides a valid email)
  if (customerEmail) {
    try {
      if (MailApp.getRemainingDailyQuota() > 10) {
        const refId = cleanLine_(reqId, 28);
        const trackUrl = "https://vigupta9246.github.io/KASTHIVO/track.html";
        const body = [
          "Hello " + cleanLine_(p.name, 80) + ",",
          "",
          "Thank you for contacting KASTHIVO Furniture Care & Restoration.",
          "Your reference ID is: " + refId,
          booking ? ("Service: " + String(p.service || "") + "\nPreferred visit: " + dateStr + " (" + timeStr + ")") : ("Service: " + String(p.service || "Estimate Request")),
          "",
          "Our team will confirm your visit shortly on WhatsApp/call (+91 70312 45975).",
          "Track or reschedule your booking online: " + trackUrl,
          "",
          "— Team KASTHIVO",
          "Restore. Renew. Reimagine."
        ].join("\n");
        MailApp.sendEmail(customerEmail, "KASTHIVO Request Received (" + refId + ")", body);
      }
    } catch (err) {}
  }

  return ContentService.createTextOutput("ok");
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ===== Admin page (admin.html) =====
function getSession_(token) {
  const t = String(token || "").trim();
  if (!UUID_RE.test(t)) return null;
  const raw = CacheService.getScriptCache().get("t_" + t);
  if (!raw) return null;
  if (raw === "1") return { role: "admin" }; // backward compat
  try { return JSON.parse(raw); } catch (err) { return null; }
}

function admin_(p) {
  const cache = CacheService.getScriptCache();
  if (p.action === "login") {
    if (p.role === "tech") {
      const ph = String(p.phone || "").replace(/\D/g, "").slice(-10);
      const pin = String(p.pin || "").trim();
      const globalFails = Number(cache.get("fails_tech_all") || 0);
      if (globalFails >= 40) return { error: "Too many failed technician attempts. Try again after 15 minutes." };
      const tfKey = "fails_tech_" + (PHONE_RE.test(ph) ? ph : "bad");
      const tFails = Number(cache.get(tfKey) || 0);
      if (tFails >= 5) return { error: "Too many wrong PIN attempts for this number. Try again after 15 minutes." };
      if (!PHONE_RE.test(ph) || !PIN_RE.test(pin)) {
        cache.put(tfKey, String(tFails + 1), 900);
        cache.put("fails_tech_all", String(globalFails + 1), 900);
        return { error: "Enter valid 10-digit phone and 4+ character PIN." };
      }
      const candidates = staffList_(true).filter(function (s) { return s.phone === ph && s._pin; });
      let match = null;
      let needsUpgrade = false;
      for (let i = 0; i < candidates.length; i++) {
        const res = verifyPin_(candidates[i]._pin, pin);
        if (res.ok) { match = candidates[i]; needsUpgrade = res.legacy; break; }
      }
      if (!match) {
        cache.put(tfKey, String(tFails + 1), 900);
        cache.put("fails_tech_all", String(globalFails + 1), 900);
        return { error: "Wrong technician phone or PIN." };
      }
      // Transparently upgrade any legacy plaintext PIN in the Sheet to salted SHA-256
      if (needsUpgrade && match._rowIdx >= 2) {
        try {
          const staffSheet = book_().getSheetByName("Services & Staff");
          if (staffSheet) staffSheet.getRange(match._rowIdx, 5).setValue("'" + hashPin_(pin));
        } catch (err) {}
      }
      cache.remove(tfKey);
      const token = Utilities.getUuid();
      cache.put("t_" + token, JSON.stringify({ role: "tech", name: match.name, phone: match.phone }), 21600);
      return { token: token, role: "tech", techName: match.name };
    }

    const aFails = Number(cache.get("fails_admin") || 0);
    if (aFails >= 10) return { error: "Too many wrong attempts. Try again after 15 minutes." };
    const pass = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD") || "";
    if (pass.length < 10) return { error: "Set ADMIN_PASSWORD (10+ characters) in Apps Script first." };
    if (!safeEq_(p.password, pass)) {
      cache.put("fails_admin", String(aFails + 1), 900);
      return { error: "Wrong password." };
    }
    cache.remove("fails_admin");
    const token = Utilities.getUuid();
    cache.put("t_" + token, JSON.stringify({ role: "admin" }), 21600);
    return { token: token, role: "admin", techName: "" };
  }

  const sess = getSession_(p.token);
  if (!sess) return { error: "auth" };
  const isAdmin = sess.role === "admin";
  if (p.action === "logout") { cache.remove("t_" + p.token); return { ok: true }; }

  if (p.action === "list") {
    if (!isAdmin) {
      const myName = String(sess.name || "").toLowerCase();
      const myJobs = rows_("Bookings").filter(function (r) {
        return String(r.technician || "").toLowerCase() === myName && r.status !== "Archived";
      }).map(function (r) {
        // Hide revenue/payment fields in restricted technician view
        return Object.assign({}, r, { amount: "", advance: "", pay_mode: "", gst_pct: "", line_items: "" });
      });
      return {
        bookings: myJobs,
        inquiries: [],
        warrantyClaims: [],
        staff: staffList_(false).filter(function (s) { return s.name.toLowerCase() === myName; }),
        role: "tech",
        techName: sess.name,
        settings: getSettingsObj_()
      };
    }
    return {
      bookings: rows_("Bookings"),
      inquiries: rows_("Inquiries"),
      warrantyClaims: warrantyRows_(false),
      reviews: reviewRows_(),
      staff: staffList_(false),
      role: "admin",
      techName: "",
      settings: getSettingsObj_()
    };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (p.action === "upload_photo") {
      const sheetName = p.sheet === "Inquiries" ? "Inquiries" : "Bookings";
      if (!isAdmin && sheetName !== "Bookings") return { error: "Forbidden." };
      const s = sheet_(sheetName);
      const vals = s.getDataRange().getValues();
      const targetId = String(p.id || "").replace(/^'/, "").trim();
      const row = vals.map(function (r) { return String(r[2] || "").replace(/^'/, "").trim(); }).indexOf(targetId) + 1;
      if (row < 2) return { error: "Record not found." };
      if (!isAdmin && String(vals[row - 1][14] || "").toLowerCase() !== String(sess.name || "").toLowerCase()) {
        return { error: "Not assigned to you." };
      }
      let photosArr = [];
      try { photosArr = Array.isArray(p.photos) ? p.photos : JSON.parse(String(p.photos || "[]")); } catch (err) {}
      if (!photosArr.length) return { error: "No valid photo data." };
      const saved = savePhotos_(String(p.id) + "-after", photosArr);
      if (!saved.length) return { error: "Could not save photo to Drive." };
      const prev = String(vals[row - 1][21] || "").replace(/^'/, "").trim();
      const combined = (prev ? prev + "\n" : "") + saved.join("\n");
      s.getRange(row, 22).setValue("'" + combined.slice(0, 2000));
      const nextHist = appendHistory_(vals[row - 1][20], "Added " + saved.length + " completion photo(s)" + (isAdmin ? "" : " (" + sess.name + ")"));
      s.getRange(row, 21).setValue("'" + nextHist);
      return { ok: true, urls: saved, after_photos: combined, history: nextHist };
    }

    if (p.action === "update") {
      const sheetName = p.sheet === "Inquiries" ? "Inquiries" : "Bookings";
      if (!isAdmin && sheetName !== "Bookings") return { error: "Forbidden." };
      const s = sheet_(sheetName);
      const vals = s.getDataRange().getValues();
      const targetId = String(p.id || "").replace(/^'/, "").trim();
      const row = vals.map(function (r) { return String(r[2] || "").replace(/^'/, "").trim(); }).indexOf(targetId) + 1;
      if (row < 2) return { error: "Record not found. Refresh the page." };
      const cur = vals[row - 1];
      const oldStatus = String(cur[1] || "");
      const oldDate = formatDateCell_(cur[6]);
      const oldTime = String(cur[7] || "").replace(/^'/, "");
      const oldTech = String(cur[14] || "").replace(/^'/, "");

      if (!isAdmin) {
        if (oldTech.toLowerCase() !== String(sess.name || "").toLowerCase()) return { error: "Not assigned to you." };
        if (["Completed", "Cancelled", "Archived"].indexOf(oldStatus) >= 0) return { error: "Completed or closed jobs can only be modified by Admin." };
        const allowedTech = ["Confirmed", "In Progress", "Completed"];
        const changes = [];
        if (allowedTech.indexOf(p.status) >= 0 && p.status !== oldStatus) {
          s.getRange(row, 2).setValue(p.status);
          changes.push(oldStatus + " → " + p.status + " (" + sess.name + ")");
          if (p.status === "Completed") {
            const existingComp = formatDateCell_(cur[25]);
            const compDate = existingComp || todayIST_();
            if (!existingComp) s.getRange(row, 26).setValue("'" + compDate);
            const existingWd = Math.floor(Number(cur[24]) || 0);
            if (existingWd <= 0 && (cur[24] === "" || cur[24] === null || cur[24] === undefined)) {
              const autoWd = defaultWarrantyDays_(cur[5]);
              if (autoWd > 0) {
                s.getRange(row, 25).setValue(autoWd);
                changes.push("Auto-warranty: " + autoWd + "d from " + compDate + " (activates on full payment)");
              }
            }
          }
        }
        if (p.notes !== undefined) s.getRange(row, 14).setValue("'" + String(p.notes).slice(0, 500));
        if (changes.length) {
          const h = appendHistory_(cur[20], changes.join("; "));
          s.getRange(row, 21).setValue("'" + h);
        }
        return { ok: true };
      }

      const changes = [];
      if (STATUSES.indexOf(p.status) >= 0 && p.status !== oldStatus) {
        s.getRange(row, 2).setValue(p.status);
        changes.push(oldStatus + " → " + p.status);
      } else if (STATUSES.indexOf(p.status) >= 0) {
        s.getRange(row, 2).setValue(p.status);
      }
      if (p.notes !== undefined) s.getRange(row, 14).setValue("'" + String(p.notes).slice(0, 500));
      if (p.technician !== undefined) {
        const nt = String(p.technician).trim().slice(0, 60);
        s.getRange(row, 15).setValue("'" + nt);
        if (nt !== oldTech) changes.push("Tech: " + (nt || "Unassigned"));
      }
      if (p.amount !== undefined) s.getRange(row, 16).setValue(p.amount === "" ? "" : Math.max(0, Number(p.amount) || 0));
      if (PAYMENTS.indexOf(p.payment) >= 0) s.getRange(row, 17).setValue(p.payment);
      if (p.advance !== undefined) s.getRange(row, 18).setValue(p.advance === "" ? "" : Math.max(0, Number(p.advance) || 0));
      if (p.pay_mode !== undefined && PAY_MODES.indexOf(String(p.pay_mode)) >= 0) s.getRange(row, 19).setValue(String(p.pay_mode));
      if (p.followup !== undefined) {
        const fu = String(p.followup).trim();
        s.getRange(row, 20).setValue(DATE_RE.test(fu) ? "'" + fu : "");
      }
      if (p.gst_pct !== undefined) s.getRange(row, 23).setValue(p.gst_pct === "" ? "" : Math.max(0, Math.min(28, Number(p.gst_pct) || 0)));
      if (p.line_items !== undefined) s.getRange(row, 24).setValue("'" + String(p.line_items).slice(0, 1000));
      if (sheetName === "Bookings") {
        const existingComp = formatDateCell_(cur[25]);
        let compDate = existingComp;
        if (p.completed_date !== undefined && DATE_RE.test(String(p.completed_date))) {
          compDate = String(p.completed_date);
          s.getRange(row, 26).setValue("'" + compDate);
        } else if (p.status === "Completed" && !existingComp) {
          compDate = todayIST_();
          s.getRange(row, 26).setValue("'" + compDate);
        }

        const wdStr = p.warranty_days !== undefined ? String(p.warranty_days).trim() : undefined;
        const curWd = Math.floor(Number(cur[24]) || 0);
        if (wdStr === "0") {
          s.getRange(row, 25).setValue(0);
          if (curWd > 0) changes.push("Warranty overridden: None (0d)");
        } else if (wdStr !== undefined && wdStr !== "") {
          const wd = Math.max(0, Math.min(1825, Math.floor(Number(wdStr) || 0)));
          s.getRange(row, 25).setValue(wd > 0 ? wd : "");
          if (wd > 0 && wd !== curWd) changes.push("Warranty: " + wd + "d");
        } else if (p.status === "Completed" && curWd <= 0 && (cur[24] === "" || cur[24] === null || cur[24] === undefined)) {
          const autoWd = defaultWarrantyDays_(cur[5]);
          if (autoWd > 0) {
            s.getRange(row, 25).setValue(autoWd);
            changes.push("Auto-warranty: " + autoWd + "d from " + (compDate || todayIST_()));
          }
        }
      }

      let newDate = oldDate, newTime = oldTime;
      if (sheetName === "Bookings") {
        if (p.date !== undefined && DATE_RE.test(String(p.date))) { newDate = String(p.date); s.getRange(row, 7).setValue("'" + newDate); }
        if (p.time !== undefined && SLOTS.indexOf(String(p.time)) >= 0) { newTime = String(p.time); s.getRange(row, 8).setValue("'" + newTime); }
        if (p.area !== undefined) s.getRange(row, 9).setValue("'" + String(p.area).slice(0, 120));
        if (p.address !== undefined) s.getRange(row, 10).setValue("'" + String(p.address).slice(0, 300));
        if (newDate !== oldDate || newTime !== oldTime) changes.push("Rescheduled: " + newDate + " " + newTime);
      }

      if (changes.length) {
        s.getRange(row, 21).setValue("'" + appendHistory_(cur[20], changes.join(" | ")));
      }
      if (oldDate) cache.remove("slots_" + oldDate);
      if (newDate) cache.remove("slots_" + newDate);

      if (p.status === "Confirmed" && oldStatus !== "Confirmed" && sheetName !== "Inquiries") {
        syncCalendarEvent_({
          id: String(cur[2] || "").replace(/^'/, ""),
          name: String(cur[3] || "").replace(/^'/, ""),
          phone: String(cur[4] || "").replace(/^'/, ""),
          service: String(cur[5] || "").replace(/^'/, ""),
          date: newDate,
          time: newTime,
          area: p.area !== undefined ? String(p.area) : String(cur[8] || "").replace(/^'/, ""),
          address: p.address !== undefined ? String(p.address) : String(cur[9] || "").replace(/^'/, ""),
          problem: String(cur[10] || "").replace(/^'/, ""),
          location_url: String(cur[11] || "").replace(/^'/, "")
        });
      }
      return { ok: true };
    }

    if (!isAdmin) return { error: "Admin access required." };

    if (p.action === "bulk_update") {
      if (STATUSES.indexOf(p.status) < 0) return { error: "Invalid status." };
      const s = sheet_(p.sheet === "Inquiries" ? "Inquiries" : "Bookings");
      let ids = [];
      try { ids = Array.isArray(p.ids) ? p.ids : JSON.parse(String(p.ids || "[]")); } catch (err) {}
      if (!ids.length) return { error: "No records selected." };
      const idSet = {};
      ids.slice(0, 100).forEach(function (x) { idSet[String(x)] = true; });
      const vals = s.getDataRange().getValues();
      let updated = 0;
      for (let i = 1; i < vals.length; i++) {
        const rid = String(vals[i][2] || "").replace(/^'/, "").trim();
        if (!idSet[rid]) continue;
        const oldSt = String(vals[i][1] || "");
        s.getRange(i + 1, 2).setValue(p.status);
        s.getRange(i + 1, 21).setValue("'" + appendHistory_(vals[i][20], "Bulk: " + oldSt + " → " + p.status));
        const dKey = formatDateCell_(vals[i][6]);
        if (dKey) cache.remove("slots_" + dKey);
        updated++;
      }
      return { ok: true, updated: updated };
    }

    if (p.action === "add") {
      if (!PHONE_RE.test(String(p.phone)) || !DATE_RE.test(String(p.date)) || SLOTS.indexOf(p.time) < 0) return { error: "Check phone, date and time slot." };
      if ((booked_()[p.date + "|" + p.time] || 0) >= getSlotCapacity_()) return { error: "This slot is already full." };
      const addId = (ID_RE.test(String(p.id || "").trim().toUpperCase())) ? String(p.id).trim().toUpperCase() : genId_("KV");
      const safeAddMap = MAPS_RE.test(String(p.location_url || "").trim()) ? String(p.location_url).trim() : "";
      const cleanAdd = Object.assign({}, p, { id: addId, location_url: safeAddMap });
      const row = FIELDS.map(function (k) { return "'" + String(cleanAdd[k] || "").slice(0, 500); });
      const hist = appendHistory_("", p.convert_from ? ("Converted from " + p.convert_from) : "Added via Admin");
      row.push("'"); // Photos (13)
      row.push("'" + String(p.notes || "").slice(0, 500)); // Notes (14)
      row.push("'" + String(p.technician || "").slice(0, 60)); // Technician (15)
      row.push(p.amount ? Math.max(0, Number(p.amount) || 0) : ""); // Amount (16)
      row.push(PAYMENTS.indexOf(p.payment) >= 0 ? p.payment : "Unpaid"); // Payment (17)
      row.push(p.advance ? Math.max(0, Number(p.advance) || 0) : ""); // Advance (18)
      row.push(PAY_MODES.indexOf(String(p.pay_mode || "")) >= 0 ? String(p.pay_mode || "") : ""); // Pay Mode (19)
      row.push(DATE_RE.test(String(p.followup || "")) ? "'" + p.followup : ""); // Follow-up (20)
      row.push("'" + hist); // History (21)
      row.push("'"); // After Photos (22)
      row.push(p.gst_pct ? Math.max(0, Math.min(28, Number(p.gst_pct) || 0)) : ""); // GST % (23)
      row.push("'" + String(p.line_items || "").slice(0, 1000)); // Line Items (24)
      row.push(""); // Warranty Days (25)
      row.push(""); // Completed Date (26)
      sheet_("Bookings").appendRow([new Date(), "Confirmed"].concat(row));
      cache.remove("slots_" + p.date);
      syncCalendarEvent_(cleanAdd);

      // Mark source enquiry as Confirmed if converted
      if (p.convert_from) {
        const inqS = sheet_("Inquiries");
        const ivals = inqS.getDataRange().getValues();
        const srcId = String(p.convert_from || "").replace(/^'/, "").trim();
        const irow = ivals.map(function (r) { return String(r[2] || "").replace(/^'/, "").trim(); }).indexOf(srcId) + 1;
        if (irow >= 2) {
          inqS.getRange(irow, 2).setValue("Confirmed");
          inqS.getRange(irow, 21).setValue("'" + appendHistory_(ivals[irow - 1][20], "Converted to booking " + p.id));
        }
      }
      return { ok: true };
    }

    if (p.action === "staff_save") {
      const ss = book_();
      const s = staff_(ss);
      const name = String(p.name || "").trim().slice(0, 60);
      const phone = String(p.phone || "").replace(/\D/g, "").slice(-10);
      const service = String(p.service || "").trim().slice(0, 80);
      const comm = Math.max(0, Math.min(100, Number(p.commission) || 0));
      const newPin = String(p.pin || "").trim();
      if (!name) return { error: "Technician name required." };
      if (phone && !PHONE_RE.test(phone)) return { error: "Enter valid 10-digit mobile number." };
      if (!s.getRange(1, 4).getValue()) s.getRange(1, 4).setValue("Commission %");
      if (!s.getRange(1, 5).getValue()) s.getRange(1, 5).setValue("Tech PIN");
      const vals = s.getDataRange().getValues();
      const targetKey = String(p.oldName || name).trim().toLowerCase();
      let found = -1;
      for (let i = 1; i < vals.length; i++) {
        if (String(vals[i][1] || "").trim().toLowerCase() === targetKey) { found = i + 1; break; }
      }
      if (newPin && newPin !== "CLEAR" && !PIN_RE.test(newPin)) {
        return { error: "PIN must be 4–12 letters or digits." };
      }
      const hashedPin = (newPin && newPin !== "CLEAR") ? ("'" + hashPin_(newPin)) : "";
      if (found >= 2) {
        s.getRange(found, 1).setValue(cellSafe_(service, 80));
        s.getRange(found, 2).setValue(cellSafe_(name, 60));
        s.getRange(found, 3).setValue(phone ? "'" + phone : "");
        s.getRange(found, 4).setValue(comm || "");
        if (newPin === "CLEAR") s.getRange(found, 5).setValue("");
        else if (hashedPin) s.getRange(found, 5).setValue(hashedPin);
      } else {
        s.appendRow([cellSafe_(service, 80), cellSafe_(name, 60), phone ? "'" + phone : "", comm || "", hashedPin]);
      }
      return { ok: true, staff: staffList_(false) };
    }

    if (p.action === "staff_delete") {
      const s = book_().getSheetByName("Services & Staff");
      if (!s) return { error: "Staff sheet not found." };
      const target = String(p.name || "").trim().toLowerCase();
      const vals = s.getDataRange().getValues();
      for (let i = vals.length - 1; i >= 1; i--) {
        if (String(vals[i][1] || "").trim().toLowerCase() === target) {
          s.deleteRow(i + 1);
          return { ok: true, staff: staffList_(false) };
        }
      }
      return { error: "Technician not found." };
    }

    if (p.action === "settings_save") {
      const props = PropertiesService.getScriptProperties();
      const cap = Math.floor(Number(p.slotCapacity) || SLOT_CAPACITY);
      if (cap >= 1 && cap <= 20) props.setProperty("SLOT_CAPACITY_OVERRIDE", String(cap));
      const blocked = String(p.blockedDates || "").split(",").map(function (x) { return x.trim(); }).filter(function (x) { return DATE_RE.test(x); });
      props.setProperty("BLOCKED_DATES", blocked.join(","));
      const closed = String(p.closedWeekdays || "").split(",").map(function (x) { return x.trim(); }).filter(function (x) { return /^[0-6]$/.test(x); });
      props.setProperty("CLOSED_WEEKDAYS", closed.join(","));
      return { ok: true, settings: getSettingsObj_() };
    }
    if (p.action === "warranty_update") {
      const s = warrantySheet_();
      const vals = s.getDataRange().getValues();
      const cid = String(p.claim_id || "").trim().toUpperCase();
      let row = -1;
      for (let i = 1; i < vals.length; i++) {
        if (String(vals[i][2] || "").replace(/^'/, "").trim().toUpperCase() === cid) { row = i + 1; break; }
      }
      if (row < 2) return { error: "Warranty claim not found." };
      const cur = vals[row - 1];
      const oldSt = String(cur[1] || "");
      const changes = [];
      if (p.status !== undefined && p.status !== "" && WARRANTY_STATUSES.indexOf(p.status) < 0) {
        return { error: "Invalid warranty status." };
      }
      if (WARRANTY_STATUSES.indexOf(p.status) >= 0 && p.status !== oldSt) {
        s.getRange(row, 2).setValue(p.status);
        changes.push(oldSt + " → " + p.status);
      }
      if (p.inspection_slot !== undefined) {
        const isl = String(p.inspection_slot).trim().slice(0, 60);
        s.getRange(row, 16).setValue("'" + isl);
        if (isl !== String(cur[15] || "").replace(/^'/, "")) changes.push("Inspection: " + (isl || "Cleared"));
      }
      if (p.technician !== undefined) {
        const tn = String(p.technician).trim().slice(0, 60);
        s.getRange(row, 17).setValue("'" + tn);
        if (tn !== String(cur[16] || "").replace(/^'/, "")) changes.push("Tech: " + (tn || "Unassigned"));
      }
      if (p.resolution_notes !== undefined) {
        s.getRange(row, 18).setValue("'" + String(p.resolution_notes).trim().slice(0, 600));
      }
      if (changes.length) {
        s.getRange(row, 19).setValue("'" + appendHistory_(cur[18], changes.join(" | ")));
      }
      return { ok: true };
    }
    if (p.action === "review_update") {
      if (REVIEW_STATUSES.indexOf(p.status) < 0) return { error: "Invalid review status." };
      const s = reviewSheet_();
      const vals = s.getDataRange().getValues();
      const rid = String(p.id || "").trim().toUpperCase();
      let row = -1;
      for (let i = 1; i < vals.length; i++) {
        if (String(vals[i][2] || "").replace(/^'/, "").trim().toUpperCase() === rid) { row = i + 1; break; }
      }
      if (row < 2) return { error: "Review not found." };
      s.getRange(row, 2).setValue(p.status);
      if (p.admin_notes !== undefined) s.getRange(row, 12).setValue("'" + String(p.admin_notes).trim().slice(0, 300));
      if (p.status === "Approved") {
        s.getRange(row, 13).setValue("'" + todayIST_());
      } else {
        s.getRange(row, 13).setValue("");
      }
      cache.remove("public_reviews");
      return { ok: true };
    }
    if (p.action === "review_delete") {
      const s = reviewSheet_();
      const vals = s.getDataRange().getValues();
      const rid = String(p.id || "").trim().toUpperCase();
      for (let i = vals.length - 1; i >= 1; i--) {
        if (String(vals[i][2] || "").replace(/^'/, "").trim().toUpperCase() === rid) {
          s.deleteRow(i + 1);
          cache.remove("public_reviews");
          return { ok: true };
        }
      }
      return { error: "Review not found." };
    }
  } finally {
    lock.releaseLock();
  }
  return { error: "Unknown action." };
}

function rows_(name) {
  const keys = ["received", "status"].concat(FIELDS, ["photos", "notes", "technician", "amount", "payment", "advance", "pay_mode", "followup", "history", "after_photos", "gst_pct", "line_items", "warranty_days", "completed_date"]);
  return sheet_(name).getDataRange().getValues().slice(1).map(function (r) {
    const o = {};
    keys.forEach(function (k, i) {
      const v = r[i];
      o[k] = v instanceof Date
        ? (k === "received" ? v.toISOString() : Utilities.formatDate(v, TZ, "yyyy-MM-dd"))
        : String(v === undefined ? "" : v);
    });
    return o;
  });
}

// ===== Sheet design: editor mein "design" chunkar Run karein. Customer data nahi badalta. =====
const UI = { green: "#0f3d2e", brown: "#6b3a14", line: "#dddddd", admin: "https://vigupta9246.github.io/KASTHIVO/admin.html" };
const STATUS_STYLE = {
  "New": ["#8a5a00", "#fff0b8"],
  "Confirmed": ["#5b2a86", "#ecdcfa"],
  "In Progress": ["#0b4f9c", "#cfe3fb"],
  "Completed": ["#14663a", "#cdefd8"],
  "Cancelled": ["#a11d1d", "#fbd3d0"],
  "Slot clash - call": ["#8a3b00", "#ffd9b8"],
  "Archived": ["#525252", "#e8e8e8"]
};
const PAY_STYLE = { "Unpaid": ["#a11d1d", "#fbd3d0"], "Advance Paid": ["#8a5a00", "#fff0b8"], "Paid": ["#14663a", "#cdefd8"] };

function design() {
  const ss = book_();
  ss.setSpreadsheetTimeZone(TZ);
  const bookings = sheet_("Bookings"), inquiries = sheet_("Inquiries");
  const staff = staff_(ss);
  styleData_(bookings, UI.brown, staff);
  styleData_(inquiries, "#2563a8", staff);
  const pay = payments_(ss);
  dashboard_(ss, staff, pay);
  Logger.log("Design ready: " + ss.getUrl());
}

function colour_(map, range) {
  return Object.keys(map).map(function (name) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(name)
      .setBackground(map[name][1]).setFontColor(map[name][0]).setBold(true).setRanges([range]).build();
  });
}

function list_(range, values) {
  range.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(values).build());
}

function header_(range) {
  range.setBackground(UI.brown).setFontColor("#ffffff").setFontWeight("bold").setHorizontalAlignment("center");
}

function banner_(s, a1, text, size) {
  s.getRange(a1).merge().setValue(text).setBackground(UI.green).setFontColor("#ffffff")
    .setFontSize(size).setFontWeight("bold").setHorizontalAlignment("center");
}

function staff_(ss) {
  let s = ss.getSheetByName("Services & Staff");
  if (s) return s;
  s = ss.insertSheet("Services & Staff");
  s.setTabColor(UI.green);
  s.getRange("A1:C1").setValues([["Service", "Technician name", "Technician phone"]]);
  header_(s.getRange("A1:C1"));
  const services = ["Sofa repair", "Fabric and leather change", "Chair repair", "Bed repair", "Table repair", "Wardrobe repair", "Furniture polishing"];
  s.getRange(2, 1, services.length, 1).setValues(services.map(function (x) { return [x]; }));
  [240, 200, 160].forEach(function (w, i) { s.setColumnWidth(i + 1, w); });
  s.setFrozenRows(1);
  return s;
}

function styleData_(s, tab, staff) {
  const last = s.getMaxRows() - 1;
  s.setTabColor(tab);
  s.setFrozenRows(1);
  [130, 140, 130, 160, 110, 180, 100, 110, 130, 220, 220, 120, 120, 200, 140, 100, 130]
    .forEach(function (w, i) { s.setColumnWidth(i + 1, w); });
  const all = s.getRange(1, 1, s.getMaxRows(), HEAD.length);
  all.setFontFamily("Roboto").setVerticalAlignment("middle").setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  header_(s.getRange(1, 1, 1, HEAD.length));
  s.setRowHeight(1, 36);
  s.getRange(2, 1, last, 1).setNumberFormat("dd-mm-yyyy h:mm am/pm");
  s.getRange(2, 16, last, 1).setNumberFormat("₹#,##0");
  list_(s.getRange(2, 2, last, 1), STATUSES);
  list_(s.getRange(2, 17, last, 1), PAYMENTS);
  s.getRange(2, 15, last, 1).setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(staff.getRange("B2:B50")).build());
  s.setConditionalFormatRules(colour_(STATUS_STYLE, s.getRange(2, 2, last, 1))
    .concat(colour_(PAY_STYLE, s.getRange(2, 17, last, 1))));
  if (s.getFilter()) s.getFilter().remove();
  all.createFilter();
}

function fresh_(ss, name, index) {
  const s = ss.getSheetByName(name) || ss.insertSheet(name, index);
  s.getCharts().forEach(function (c) { s.removeChart(c); });
  s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).breakApart();
  s.clear();
  s.clearConditionalFormatRules();
  s.setHiddenGridlines(true);
  s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).setFontFamily("Roboto").setVerticalAlignment("middle");
  return s;
}

function payments_(ss) {
  const s = fresh_(ss, "Payment Tracker", ss.getSheets().length);
  s.setTabColor("#5b2a86");
  [130, 180, 130, 200, 130, 140, 150].forEach(function (w, i) { s.setColumnWidth(i + 1, w); });
  banner_(s, "A1:G1", "💰  Payment Tracker", 18);
  s.setRowHeight(1, 46);
  [["A2:B2", "A3:B3", "Paid", "Paid"], ["C2:D2", "C3:D3", "Bills with advance", "Advance Paid"], ["E2:G2", "E3:G3", "Unpaid", "Unpaid"]]
    .forEach(function (c) {
      const style = PAY_STYLE[c[3]];
      s.getRange(c[0]).merge().setValue(c[2]).setBackground(style[1]).setFontColor(style[0]).setFontWeight("bold").setHorizontalAlignment("center");
      s.getRange(c[1]).merge().setFormula('=SUMIFS(Bookings!P2:P,Bookings!Q2:Q,"' + c[3] + '",Bookings!B2:B,"<>Cancelled",Bookings!B2:B,"<>Archived")')
        .setNumberFormat("₹#,##0").setBackground(style[1]).setFontColor(style[0]).setFontSize(22).setFontWeight("bold").setHorizontalAlignment("center");
    });
  s.getRange("A5:G5").setValues([["Booking ID", "Customer", "Mobile", "Service", "Amount (₹)", "Payment", "Booking status"]]);
  header_(s.getRange("A5:G5"));
  s.getRange("A6").setFormula('=IFERROR(FILTER({Bookings!C2:F,Bookings!P2:Q,Bookings!B2:B},Bookings!C2:C<>"",Bookings!B2:B<>"Cancelled",Bookings!B2:B<>"Archived"),"No bookings yet")');
  s.getRange("E6:E").setNumberFormat("₹#,##0");
  s.setConditionalFormatRules(colour_(PAY_STYLE, s.getRange("F6:F500")).concat(colour_(STATUS_STYLE, s.getRange("G6:G500"))));
  s.setFrozenRows(5);
  return s;
}

function dashboard_(ss, staff, pay) {
  const d = fresh_(ss, "Dashboard", 0);
  d.setTabColor("#14663a");
  if (d.getMaxColumns() < 17) d.insertColumnsAfter(d.getMaxColumns(), 17 - d.getMaxColumns());
  d.showColumns(1, 17);
  [110, 130, 140, 110, 130, 180, 100, 120, 120, 110, 120].forEach(function (w, i) { d.setColumnWidth(i + 1, w); });

  banner_(d, "A1:C2", "🪑  KASTHIVO\nFurniture Care & Restoration", 20);
  banner_(d, "D1:K2", "Booking Management Dashboard\nManage enquiries, bookings, services and payments", 18);
  d.setRowHeight(1, 40).setRowHeight(2, 40);

  const cards = [
    ["A", "B", "📅  Total Bookings", '=COUNTIFS(Bookings!C2:C,"<>",Bookings!B2:B,"<>Archived")', "#14663a", "#e3f5e8"],
    ["C", "D", "⏳  Pending (New)", '=COUNTIF(Bookings!B2:B,"New")', "#b25e00", "#ffefd6"],
    ["E", "E", "🔧  In Progress", '=COUNTIF(Bookings!B2:B,"In Progress")', "#0b4f9c", "#ddebfd"],
    ["F", "F", "✅  Completed", '=COUNTIF(Bookings!B2:B,"Completed")', "#14663a", "#e3f5e8"],
    ["G", "H", "❌  Cancelled", '=COUNTIF(Bookings!B2:B,"Cancelled")', "#a11d1d", "#fde0de"],
    ["I", "K", "💰  Revenue (paid)", '=SUMIFS(Bookings!P2:P,Bookings!Q2:Q,"Paid",Bookings!B2:B,"<>Cancelled",Bookings!B2:B,"<>Archived")', "#5b2a86", "#eee3fa"]
  ];
  cards.forEach(function (c) {
    const label = d.getRange(c[0] + "3:" + c[1] + "3").merge().setValue(c[2]).setFontSize(11).setFontWeight("bold");
    const value = d.getRange(c[0] + "4:" + c[1] + "4").merge().setFormula(c[3]).setFontSize(26).setFontWeight("bold");
    [label, value].forEach(function (r) { r.setBackground(c[5]).setFontColor(c[4]).setHorizontalAlignment("center"); });
    d.getRange(c[0] + "3:" + c[1] + "4").setBorder(true, true, true, true, false, false, "#ffffff", SpreadsheetApp.BorderStyle.SOLID_THICK);
  });
  d.getRange("I4").setNumberFormat("₹#,##0");
  d.setRowHeight(3, 30).setRowHeight(4, 56).setRowHeight(5, 10);
  for (let r = 6; r <= 16; r++) d.setRowHeight(r, 25);

  const shown = ["Completed", "In Progress", "New", "Confirmed", "Cancelled"];
  d.getRange("M1:N1").setValues([["Status", "Count"]]);
  shown.forEach(function (n, i) {
    d.getRange(2 + i, 13).setValue(n);
    d.getRange(2 + i, 14).setFormula('=COUNTIF(Bookings!B2:B,"' + n + '")');
  });
  d.getRange("P1:Q1").setValues([["Day", "Bookings"]]);
  for (let i = 0; i < 7; i++) {
    const day = "(TODAY()-" + (6 - i) + ")";
    d.getRange(2 + i, 16).setFormula('=TEXT(' + day + ',"d mmm")');
    d.getRange(2 + i, 17).setFormula('=COUNTIFS(Bookings!A2:A,">="&' + day + ',Bookings!A2:A,"<"&(' + day + '+1))');
  }

  const show = Charts.ChartHiddenDimensionStrategy.SHOW_BOTH;
  d.insertChart(d.newChart().setChartType(Charts.ChartType.PIE).addRange(d.getRange("M1:N6")).setNumHeaders(1)
    .setHiddenDimensionStrategy(show).setPosition(6, 1, 5, 5).setOption("title", "Booking Status Overview")
    .setOption("pieHole", 0.6).setOption("colors", ["#1e9e4a", "#2b7de9", "#f5b81f", "#8b5cc4", "#e5483f"])
    .setOption("width", 370).setOption("height", 265).build());
  d.insertChart(d.newChart().setChartType(Charts.ChartType.AREA).addRange(d.getRange("P1:Q8")).setNumHeaders(1)
    .setHiddenDimensionStrategy(show).setPosition(6, 4, 5, 5).setOption("title", "Bookings (Last 7 Days)")
    .setOption("colors", ["#1e9e4a"]).setOption("pointSize", 7).setOption("legend", { position: "none" })
    .setOption("vAxis", { minValue: 0, format: "0" }).setOption("width", 520).setOption("height", 265).build());
  d.hideColumns(13, 5);

  const action = function (row, text, url, fg, bg) {
    d.getRange("I" + row + ":K" + (row + 1)).merge().setFormula('=HYPERLINK("' + url + '","' + text + '")')
      .setBackground(bg).setFontColor(fg).setFontWeight("bold").setHorizontalAlignment("center")
      .setBorder(true, true, true, true, false, false, "#ffffff", SpreadsheetApp.BorderStyle.SOLID_THICK);
  };
  d.getRange("I6:K6").merge().setValue("Quick Actions").setFontSize(13).setFontWeight("bold");
  action(7, "➕  New Booking (Admin page)", UI.admin, "#14663a", "#cdefd8");
  action(9, "👥  View Services & Staff", "#gid=" + staff.getSheetId(), "#0b4f9c", "#cfe3fb");
  action(11, "₹  View Payment Tracker", "#gid=" + pay.getSheetId(), "#5b2a86", "#ecdcfa");
  action(13, "📋  Open Booking Register", "#gid=" + ss.getSheetByName("Bookings").getSheetId(), "#6b3a14", "#f6e6d3");

  d.getRange("A17:K17").merge().setValue("📋  Booking Register (latest 12)").setBackground(UI.green)
    .setFontColor("#ffffff").setFontSize(13).setFontWeight("bold");
  d.setRowHeight(17, 34);
  d.getRange("A18:K18").setValues([["Booking ID", "Booking Date", "Customer Name", "Mobile No.", "Area", "Service Type", "Visit Date", "Technician", "Status", "Amount (₹)", "Payment"]]);
  header_(d.getRange("A18:K18"));
  d.getRange("A19").setFormula('=IFERROR(ARRAY_CONSTRAIN(SORT(FILTER({Bookings!C2:C,Bookings!A2:A,Bookings!D2:D,Bookings!E2:E,Bookings!I2:I,Bookings!F2:F,Bookings!G2:G,Bookings!O2:O,Bookings!B2:B,Bookings!P2:P,Bookings!Q2:Q},Bookings!C2:C<>"",Bookings!B2:B<>"Archived"),2,FALSE),12,11),"No bookings yet")');
  d.getRange("B19:B30").setNumberFormat("dd-mm-yyyy");
  d.getRange("J19:J30").setNumberFormat("₹#,##0");
  d.getRange("A18:K30").setBorder(true, true, true, true, true, true, UI.line, SpreadsheetApp.BorderStyle.SOLID);
  d.getRange("A19:K30").setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  for (let r = 18; r <= 30; r++) d.setRowHeight(r, 30);
  d.setConditionalFormatRules(colour_(STATUS_STYLE, d.getRange("I19:I30")).concat(colour_(PAY_STYLE, d.getRange("K19:K30"))));

  // Most booked services table & chart (preserved from live PR #19 dashboard)
  d.getRange("A32:K32").merge().setValue("📊  Most Booked Services").setBackground(UI.brown)
    .setFontColor("#ffffff").setFontSize(13).setFontWeight("bold");
  d.setRowHeight(32, 32);
  d.getRange("A33:B33").setValues([["Service", "Bookings"]]);
  header_(d.getRange("A33:B33"));
  d.getRange("A34").setFormula('=IFERROR(QUERY(Bookings!F2:F,"select F, count(F) where F is not null group by F order by count(F) desc limit 8 label count(F) \'\'",0),"")');
  d.getRange("A33:B41").setBorder(true, true, true, true, true, true, UI.line, SpreadsheetApp.BorderStyle.SOLID);
  d.insertChart(d.newChart().setChartType(Charts.ChartType.BAR).addRange(d.getRange("A33:B41")).setNumHeaders(1)
    .setPosition(33, 4, 10, 0).setOption("title", "Services in Demand").setOption("colors", ["#a9561b"])
    .setOption("legend", { position: "none" }).setOption("width", 560).setOption("height", 240).build());
  ss.setActiveSheet(d);
}
