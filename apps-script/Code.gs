// KASTHIVO: Google Sheet > Extensions > Apps Script mein ye poora code paste karein.
// Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone.
// Deployment ke baad Web app URL ko website ke config.js (KV_CONFIG.sheetUrl) mein paste karein.

const SLOT_CAPACITY = 1; // ek time slot mein kitni visit le sakte hain
const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
const FIELDS = ["id", "name", "phone", "service", "date", "time", "area", "address", "problem"];
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem"];
const TZ = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[6-9]\d{9}$/;

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.appendRow(HEAD);
    s.setFrozenRows(1);
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(["New", "Confirmed", "Completed", "Cancelled", "Slot clash - call"]).build();
    s.getRange("B2:B1000").setDataValidation(rule);
  }
  return s;
}

function todayIST_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
}

function booked_() {
  const count = {};
  sheet_("Bookings").getDataRange().getValues().slice(1).forEach(function (r) {
    if (r[1] === "Cancelled" || r[1] === "Slot clash - call") return;
    const d = r[6] instanceof Date ? Utilities.formatDate(r[6], TZ, "yyyy-MM-dd") : String(r[6]).replace(/^'/, "");
    const key = d + "|" + String(r[7]).replace(/^'/, "");
    count[key] = (count[key] || 0) + 1;
  });
  return count;
}

// Website sirf ye poochti hai ki kaun se slot bhar gaye. Koi customer detail nahi jati.
function doGet(e) {
  const date = String((e && e.parameter && e.parameter.date) || "").trim();
  if (!DATE_RE.test(date)) {
    return ContentService.createTextOutput(JSON.stringify({ full: [], error: "invalid_date" }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = "slots_" + date;
  const cached = cache.get(cacheKey);
  if (cached) {
    return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
  }

  const count = booked_();
  const full = SLOTS.filter(function (t) { return (count[date + "|" + t] || 0) >= SLOT_CAPACITY; });
  const payload = JSON.stringify({ full: full });
  cache.put(cacheKey, payload, 30); // 30s cache to protect Sheet read quotas
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  // Honeypot & phone validation
  if (p.website || !PHONE_RE.test(String(p.phone || ""))) {
    return ContentService.createTextOutput("ignored");
  }

  const booking = p.type === "booking";
  const dateStr = String(p.date || "").trim();
  const timeStr = String(p.time || "").trim();

  // Strict server-side date & slot validation for bookings
  if (booking) {
    if (!DATE_RE.test(dateStr) || dateStr < todayIST_() || SLOTS.indexOf(timeStr) === -1) {
      return ContentService.createTextOutput("invalid_slot");
    }
  }

  // Basic per-phone burst cooldown (60 seconds) to limit spam submissions
  const cache = CacheService.getScriptCache();
  const coolKey = "cool_" + String(p.phone);
  if (cache.get(coolKey)) {
    return ContentService.createTextOutput("rate_limited");
  }
  cache.put(coolKey, "1", 60);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let status = "New";
    if (booking && (booked_()[dateStr + "|" + timeStr] || 0) >= SLOT_CAPACITY) {
      status = "Slot clash - call";
    }
    // Single-quote prefix prevents spreadsheet formula injection
    const row = FIELDS.map(function (k) {
      return "'" + String(p[k] || "").trim().slice(0, 500);
    });
    sheet_(booking ? "Bookings" : "Inquiries").appendRow([new Date(), status].concat(row));
    if (booking) {
      cache.remove("slots_" + dateStr);
    }
  } finally {
    lock.releaseLock();
  }

  // Guard MailApp with try/catch & remaining daily quota reserve so email exhaustion never breaks bookings
  try {
    if (MailApp.getRemainingDailyQuota() > 5) {
      const refId = String(p.id || "").slice(0, 24);
      const body = FIELDS.map(function (k) {
        return k + ": " + String(p[k] || "").trim().slice(0, 500);
      }).join("\n");
      MailApp.sendEmail(
        Session.getEffectiveUser().getEmail(),
        "KASTHIVO: new " + (booking ? "booking " : "inquiry ") + refId,
        body
      );
    }
  } catch (err) {
    // Email alert failed or quota hit — booking is already safely stored in Google Sheet.
  }

  return ContentService.createTextOutput("ok");
}
