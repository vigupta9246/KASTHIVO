// KASTHIVO: Google Sheet > Extensions > Apps Script mein ye poora code paste karein.
// First time (or after updating this code):
//   Deploy > Manage deployments > Edit > Version: New version > Deploy
//   Execute as: Me | Who has access: Anyone (Drive permission approve karein photo save ke liye).
// Deployment URL ko website ke config.js (KV_CONFIG.sheetUrl) mein paste karein.

const SLOT_CAPACITY = 1; // ek time slot mein kitni visit le sakte hain
const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
const FIELDS = ["id", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url"];
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem", "Map Pin", "Photos"];
const TZ = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const MAPS_RE = /^https:\/\/www\.google\.com\/maps\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/;
const ALLOWED_MIME = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1500000; // ~1.5 MB per compressed photo
const UPLOAD_FOLDER_NAME = "KASTHIVO Uploads";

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
  } else {
    // Ensure new "Map Pin" & "Photos" headers exist on existing sheets without touching data
    if (!s.getRange(1, 12).getValue()) s.getRange(1, 12).setValue("Map Pin");
    if (!s.getRange(1, 13).getValue()) s.getRange(1, 13).setValue("Photos");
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
      // Keep Drive file private to the business owner for customer privacy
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
    if (r[1] === "Cancelled" || r[1] === "Slot clash - call") return;
    const d = r[6] instanceof Date ? Utilities.formatDate(r[6], TZ, "yyyy-MM-dd") : String(r[6]).replace(/^'/, "");
    const key = d + "|" + String(r[7]).replace(/^'/, "");
    count[key] = (count[key] || 0) + 1;
  });
  return count;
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
  cache.put(cacheKey, payload, 30);
  return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const p = parsePayload_(e);
  if (p.website || !PHONE_RE.test(String(p.phone || ""))) {
    return ContentService.createTextOutput("ignored");
  }

  const booking = p.type === "booking";
  const dateStr = String(p.date || "").trim();
  const timeStr = String(p.time || "").trim();

  if (booking) {
    if (!DATE_RE.test(dateStr) || dateStr < todayIST_() || SLOTS.indexOf(timeStr) === -1) {
      return ContentService.createTextOutput("invalid_slot");
    }
  }

  // Strictly validate optional Google Maps pin URL to prevent link injection
  const rawMapUrl = String(p.location_url || "").trim();
  const safeMapUrl = MAPS_RE.test(rawMapUrl) ? rawMapUrl : "";

  const cache = CacheService.getScriptCache();
  const coolKey = "cool_" + String(p.phone);
  if (cache.get(coolKey)) {
    return ContentService.createTextOutput("rate_limited");
  }
  cache.put(coolKey, "1", 60);

  // Save optional compressed photos to private Drive folder before acquiring Sheet lock
  const photoUrls = savePhotos_(p.id, p.photos);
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
    if (booking) {
      cache.remove("slots_" + dateStr);
    }
  } finally {
    lock.releaseLock();
  }

  try {
    if (MailApp.getRemainingDailyQuota() > 5) {
      const refId = String(p.id || "").slice(0, 24);
      const clean = Object.assign({}, p, { location_url: safeMapUrl });
      const lines = FIELDS.map(function (k) {
        return k + ": " + String(clean[k] || "").trim().slice(0, 500);
      });
      if (photoUrls.length) {
        lines.push("photos:\n" + photoUrls.join("\n"));
      }
      MailApp.sendEmail(
        Session.getEffectiveUser().getEmail(),
        "KASTHIVO: new " + (booking ? "booking " : "inquiry ") + refId,
        lines.join("\n")
      );
    }
  } catch (err) {
    // Email failed or quota hit — booking & photos are already stored safely.
  }

  return ContentService.createTextOutput("ok");
}
