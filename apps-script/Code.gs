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
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem", "Map Pin", "Photos", "Notes", "Technician", "Amount", "Payment"];
const PAYMENTS = ["Unpaid", "Advance Paid", "Paid"];
const STATUSES = ["New", "Confirmed", "In Progress", "Completed", "Cancelled", "Slot clash - call", "Archived"];
const TZ = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAPS_RE = /^https:\/\/www\.google\.com\/maps\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/;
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
      if (bytes.length > MAX_PHOTO_BYTES) return;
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

function staffList_() {
  const ss = book_();
  const s = ss.getSheetByName("Services & Staff");
  if (!s) return [];
  return s.getDataRange().getValues().slice(1).filter(function (r) { return String(r[1] || "").trim(); }).map(function (r) {
    return {
      service: String(r[0] || "").trim(),
      name: String(r[1] || "").trim(),
      phone: String(r[2] || "").replace(/\D/g, "").slice(-10)
    };
  });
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
  const full = closedDay ? SLOTS.slice() : SLOTS.filter(function (t) { return (count[date + "|" + t] || 0) >= SLOT_CAPACITY; });
  const payload = JSON.stringify({ full: full, holiday: closedDay, blocked: getBlockedDates_(), closed: getClosedWeekdays_() });
  cache.put(cacheKey, payload, 30);
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}

// Customer self-service booking lookup / reschedule / cancel (requires Booking ID + last 4 digits of mobile)
function customerAction_(p) {
  const action = String(p.action || "");
  const id = String(p.id || "").trim().toUpperCase();
  const last4 = String(p.last4 || "").replace(/\D/g, "");
  if (!id || last4.length !== 4) {
    return { error: "Please enter a valid Booking ID and last 4 digits of your mobile number." };
  }

  const sheetName = id.indexOf("KQ-") === 0 ? "Inquiries" : "Bookings";
  const s = sheet_(sheetName);
  const vals = s.getDataRange().getValues();
  let rowIdx = -1;
  for (let i = 1; i < vals.length; i++) {
    const rid = String(vals[i][2] || "").replace(/^'/, "").trim().toUpperCase();
    const rphone = String(vals[i][4] || "").replace(/\D/g, "").slice(-4);
    if (rid === id && rphone === last4) { rowIdx = i + 1; break; }
  }
  if (rowIdx < 2) return { error: "Booking not found. Please check your Booking ID and last 4 digits." };

  const r = vals[rowIdx - 1];
  const record = {
    id: String(r[2] || "").replace(/^'/, ""),
    status: String(r[1] || "New"),
    service: String(r[5] || "").replace(/^'/, ""),
    date: formatDateCell_(r[6]),
    time: String(r[7] || "").replace(/^'/, ""),
    area: String(r[8] || "").replace(/^'/, ""),
    technician: String(r[14] || "").replace(/^'/, ""),
    amount: String(r[15] || ""),
    payment: String(r[16] || "Unpaid"),
    type: sheetName === "Inquiries" ? "inquiry" : "booking"
  };

  if (action === "track") return { ok: true, booking: record };

  if (sheetName !== "Bookings") return { error: "Only visit bookings can be rescheduled or cancelled online." };
  if (record.status === "Completed" || record.status === "Cancelled" || record.status === "Archived") {
    return { error: "This booking is already " + record.status.toLowerCase() + " and cannot be changed online." };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const cache = CacheService.getScriptCache();
  try {
    if (action === "cancel") {
      const reason = String(p.reason || "").trim().slice(0, 200);
      const oldNote = String(r[13] || "").replace(/^'/, "");
      const newNote = (oldNote ? oldNote + " | " : "") + "Customer cancelled online" + (reason ? ": " + reason : "");
      s.getRange(rowIdx, 2).setValue("Cancelled");
      s.getRange(rowIdx, 14).setValue("'" + newNote.slice(0, 500));
      if (record.date) cache.remove("slots_" + record.date);
      try {
        if (MailApp.getRemainingDailyQuota() > 5) {
          MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "KASTHIVO: booking cancelled " + record.id,
            "Booking " + record.id + " (" + record.date + " " + record.time + ") cancelled by customer.\nReason: " + (reason || "Not specified"));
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
      if ((newDate !== record.date || newTime !== record.time) && (booked_()[newDate + "|" + newTime] || 0) >= SLOT_CAPACITY) {
        return { error: "That slot is already booked. Please choose another slot." };
      }
      const oldSlot = record.date + " " + record.time;
      const oldNote = String(r[13] || "").replace(/^'/, "");
      const newNote = (oldNote ? oldNote + " | " : "") + "Rescheduled from " + oldSlot + " to " + newDate + " " + newTime;
      s.getRange(rowIdx, 7).setValue("'" + newDate);
      s.getRange(rowIdx, 8).setValue("'" + newTime);
      s.getRange(rowIdx, 2).setValue("New");
      s.getRange(rowIdx, 14).setValue("'" + newNote.slice(0, 500));
      if (record.date) cache.remove("slots_" + record.date);
      cache.remove("slots_" + newDate);
      try {
        if (MailApp.getRemainingDailyQuota() > 5) {
          MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "KASTHIVO: booking rescheduled " + record.id,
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

function doPost(e) {
  const p = parsePayload_(e);
  if (p.action === "track" || p.action === "reschedule" || p.action === "cancel") {
    return json_(customerAction_(p));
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
  const coolKey = "cool_" + String(p.phone);
  if (cache.get(coolKey)) {
    return ContentService.createTextOutput("rate_limited");
  }
  cache.put(coolKey, "1", 60);

  let photoUrls = [];
  try {
    photoUrls = savePhotos_(p.id, p.photos);
  } catch (err) {
    console.error("Photo save failed: " + err);
  }
  const photoCell = photoUrls.join("\n");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let status = "New";
    if (booking && (booked_()[dateStr + "|" + timeStr] || 0) >= SLOT_CAPACITY) {
      status = "Slot clash - call";
    }
    const clean = Object.assign({}, p, { location_url: safeMapUrl });
    const row = FIELDS.map(function (k) {
      return "'" + String(clean[k] || "").trim().slice(0, 500);
    });
    row.push("'" + photoCell.slice(0, 1500));
    sheet_(booking ? "Bookings" : "Inquiries").appendRow([new Date(), status].concat(row));
    if (booking) cache.remove("slots_" + dateStr);
  } finally {
    lock.releaseLock();
  }

  // Owner email notification
  try {
    if (MailApp.getRemainingDailyQuota() > 5) {
      const refId = String(p.id || "").slice(0, 24);
      const clean = Object.assign({}, p, { location_url: safeMapUrl });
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
        const refId = String(p.id || "").slice(0, 24);
        const trackUrl = "https://vigupta9246.github.io/KASTHIVO/track.html";
        const body = [
          "Hello " + String(p.name || "").trim() + ",",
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
function admin_(p) {
  const cache = CacheService.getScriptCache();
  if (p.action === "login") {
    const fails = Number(cache.get("fails") || 0);
    if (fails >= 10) return { error: "Too many wrong attempts. Try again after 15 minutes." };
    const pass = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD") || "";
    if (pass.length < 10) return { error: "Set ADMIN_PASSWORD (10+ characters) in Apps Script first." };
    if (p.password !== pass) {
      cache.put("fails", String(fails + 1), 900);
      return { error: "Wrong password." };
    }
    cache.remove("fails");
    const token = Utilities.getUuid();
    cache.put("t_" + token, "1", 21600);
    return { token: token };
  }
  if (!p.token || !cache.get("t_" + p.token)) return { error: "auth" };
  if (p.action === "logout") { cache.remove("t_" + p.token); return { ok: true }; }
  if (p.action === "list") return { bookings: rows_("Bookings"), inquiries: rows_("Inquiries"), staff: staffList_() };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (p.action === "update") {
      const s = sheet_(p.sheet === "Inquiries" ? "Inquiries" : "Bookings");
      const vals = s.getDataRange().getValues();
      const ids = vals.map(function (r) { return String(r[2]); });
      const row = ids.indexOf(String(p.id)) + 1;
      if (row < 2) return { error: "Record not found. Refresh the page." };
      const oldStatus = String(vals[row - 1][1] || "");
      if (STATUSES.indexOf(p.status) >= 0) s.getRange(row, 2).setValue(p.status);
      if (p.notes !== undefined) s.getRange(row, 14).setValue("'" + String(p.notes).slice(0, 500));
      if (p.technician !== undefined) s.getRange(row, 15).setValue("'" + String(p.technician).slice(0, 60));
      if (p.amount !== undefined) s.getRange(row, 16).setValue(p.amount === "" ? "" : Math.max(0, Number(p.amount) || 0));
      if (PAYMENTS.indexOf(p.payment) >= 0) s.getRange(row, 17).setValue(p.payment);
      const visitVal = s.getRange(row, 7).getValue();
      const visitKey = formatDateCell_(visitVal);
      if (visitKey) cache.remove("slots_" + visitKey);

      // Optional Google Calendar sync when newly marked Confirmed
      if (p.status === "Confirmed" && oldStatus !== "Confirmed" && p.sheet !== "Inquiries") {
        const cur = vals[row - 1];
        syncCalendarEvent_({
          id: String(cur[2] || "").replace(/^'/, ""),
          name: String(cur[3] || "").replace(/^'/, ""),
          phone: String(cur[4] || "").replace(/^'/, ""),
          service: String(cur[5] || "").replace(/^'/, ""),
          date: visitKey,
          time: String(cur[7] || "").replace(/^'/, ""),
          area: String(cur[8] || "").replace(/^'/, ""),
          address: String(cur[9] || "").replace(/^'/, ""),
          problem: String(cur[10] || "").replace(/^'/, ""),
          location_url: String(cur[11] || "").replace(/^'/, "")
        });
      }
      return { ok: true };
    }
    if (p.action === "add") {
      if (!PHONE_RE.test(String(p.phone)) || !DATE_RE.test(String(p.date)) || SLOTS.indexOf(p.time) < 0) return { error: "Check phone, date and time slot." };
      if ((booked_()[p.date + "|" + p.time] || 0) >= SLOT_CAPACITY) return { error: "This slot is already full." };
      const row = FIELDS.map(function (k) { return "'" + String(p[k] || "").slice(0, 500); });
      row.push("'");
      sheet_("Bookings").appendRow([new Date(), "Confirmed"].concat(row));
      cache.remove("slots_" + p.date);
      syncCalendarEvent_(p);
      return { ok: true };
    }
  } finally {
    lock.releaseLock();
  }
  return { error: "Unknown action." };
}

function rows_(name) {
  const keys = ["received", "status"].concat(FIELDS, ["photos", "notes", "technician", "amount", "payment"]);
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
      s.getRange(c[1]).merge().setFormula('=SUMIFS(Bookings!P2:P,Bookings!Q2:Q,"' + c[3] + '",Bookings!B2:B,"<>Cancelled")')
        .setNumberFormat("₹#,##0").setBackground(style[1]).setFontColor(style[0]).setFontSize(22).setFontWeight("bold").setHorizontalAlignment("center");
    });
  s.getRange("A5:G5").setValues([["Booking ID", "Customer", "Mobile", "Service", "Amount (₹)", "Payment", "Booking status"]]);
  header_(s.getRange("A5:G5"));
  s.getRange("A6").setFormula('=IFERROR(FILTER({Bookings!C2:F,Bookings!P2:Q,Bookings!B2:B},Bookings!C2:C<>"",Bookings!B2:B<>"Cancelled"),"No bookings yet")');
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
    ["A", "B", "📅  Total Bookings", "=COUNTA(Bookings!C2:C)", "#14663a", "#e3f5e8"],
    ["C", "D", "⏳  Pending (New)", '=COUNTIF(Bookings!B2:B,"New")', "#b25e00", "#ffefd6"],
    ["E", "E", "🔧  In Progress", '=COUNTIF(Bookings!B2:B,"In Progress")', "#0b4f9c", "#ddebfd"],
    ["F", "F", "✅  Completed", '=COUNTIF(Bookings!B2:B,"Completed")', "#14663a", "#e3f5e8"],
    ["G", "H", "❌  Cancelled", '=COUNTIF(Bookings!B2:B,"Cancelled")', "#a11d1d", "#fde0de"],
    ["I", "K", "💰  Revenue (paid)", '=SUMIFS(Bookings!P2:P,Bookings!Q2:Q,"Paid",Bookings!B2:B,"<>Cancelled")', "#5b2a86", "#eee3fa"]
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
  d.getRange("A19").setFormula('=IFERROR(ARRAY_CONSTRAIN(SORT(FILTER({Bookings!C2:C,Bookings!A2:A,Bookings!D2:D,Bookings!E2:E,Bookings!I2:I,Bookings!F2:F,Bookings!G2:G,Bookings!O2:O,Bookings!B2:B,Bookings!P2:P,Bookings!Q2:Q},Bookings!C2:C<>""),2,FALSE),12,11),"No bookings yet")');
  d.getRange("B19:B30").setNumberFormat("dd-mm-yyyy");
  d.getRange("J19:J30").setNumberFormat("₹#,##0");
  d.getRange("A18:K30").setBorder(true, true, true, true, true, true, UI.line, SpreadsheetApp.BorderStyle.SOLID);
  d.getRange("A19:K30").setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  for (let r = 18; r <= 30; r++) d.setRowHeight(r, 30);
  d.setConditionalFormatRules(colour_(STATUS_STYLE, d.getRange("I19:I30")).concat(colour_(PAY_STYLE, d.getRange("K19:K30"))));
  ss.setActiveSheet(d);
}
