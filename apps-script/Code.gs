// KASTHIVO: Google Sheet > Extensions > Apps Script mein ye poora code paste karein.
// First time (or after updating this code):
//   Deploy > Manage deployments > Edit > Version: New version > Deploy
//   Execute as: Me | Who has access: Anyone (Drive permission approve karein photo save ke liye).
// Deployment URL ko website ke config.js (KV_CONFIG.sheetUrl) mein paste karein.

const SLOT_CAPACITY = 1; // ek time slot mein kitni visit le sakte hain
const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
const FIELDS = ["id", "name", "phone", "service", "date", "time", "area", "address", "problem", "location_url"];
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem", "Map Pin", "Photos", "Notes"];
const STATUSES = ["New", "Confirmed", "Completed", "Cancelled", "Slot clash - call"];
const TZ = "Asia/Kolkata";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[6-9]\d{9}$/;
const MAPS_RE = /^https:\/\/www\.google\.com\/maps\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/;
const ALLOWED_MIME = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1500000; // ~1.5 MB per compressed photo
const UPLOAD_FOLDER_NAME = "KASTHIVO Uploads";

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
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(STATUSES).build();
    s.getRange("B2:B1000").setDataValidation(rule);
  } else {
    // Ensure new "Map Pin" & "Photos" headers exist on existing sheets without touching data
    if (!s.getRange(1, 12).getValue()) s.getRange(1, 12).setValue("Map Pin");
    if (!s.getRange(1, 13).getValue()) s.getRange(1, 13).setValue("Photos");
    if (!s.getRange(1, 14).getValue()) s.getRange(1, 14).setValue("Notes");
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
  if (p.action) return json_(admin_(p));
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
  let photoUrls = [];
  try {
    photoUrls = savePhotos_(p.id, p.photos);
  } catch (err) {
    console.error("Photo save failed: " + err); // photo fail ho to bhi booking save ho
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

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ===== Admin page (admin.html) =====
// Project Settings > Script properties > ADMIN_PASSWORD (kam se kam 10 characters) zaroor set karein.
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
  if (p.action === "list") return { bookings: rows_("Bookings"), inquiries: rows_("Inquiries") };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (p.action === "update") {
      const s = sheet_(p.sheet === "Inquiries" ? "Inquiries" : "Bookings");
      const ids = s.getDataRange().getValues().map(function (r) { return String(r[2]); });
      const row = ids.indexOf(String(p.id)) + 1;
      if (row < 2) return { error: "Record not found. Refresh the page." };
      if (STATUSES.indexOf(p.status) >= 0) s.getRange(row, 2).setValue(p.status);
      if (p.notes !== undefined) s.getRange(row, 14).setValue("'" + String(p.notes).slice(0, 500));
      cache.remove("slots_" + String(s.getRange(row, 7).getValue()).replace(/^'/, ""));
      return { ok: true };
    }
    if (p.action === "add") { // phone par aayi booking
      if (!PHONE_RE.test(String(p.phone)) || !DATE_RE.test(String(p.date)) || SLOTS.indexOf(p.time) < 0) return { error: "Check phone, date and time slot." };
      if ((booked_()[p.date + "|" + p.time] || 0) >= SLOT_CAPACITY) return { error: "This slot is already full." };
      const row = FIELDS.map(function (k) { return "'" + String(p[k] || "").slice(0, 500); });
      row.push("'");
      sheet_("Bookings").appendRow([new Date(), "Confirmed"].concat(row));
      cache.remove("slots_" + p.date);
      return { ok: true };
    }
  } finally {
    lock.releaseLock();
  }
  return { error: "Unknown action." };
}

function rows_(name) {
  const keys = ["received", "status"].concat(FIELDS, ["photos", "notes"]);
  return sheet_(name).getDataRange().getValues().slice(1).map(function (r) {
    const o = {};
    keys.forEach(function (k, i) {
      const v = r[i];
      o[k] = v instanceof Date
        ? (k === "received" ? v.toISOString() : Utilities.formatDate(v, "Asia/Kolkata", "yyyy-MM-dd"))
        : String(v === undefined ? "" : v);
    });
    return o;
  });
}

// ===== Sheet design: editor mein "design" chunkar Run karein. Data nahi badalta. =====
const BRAND = { dark: "#2a1c14", rust: "#a9561b", cream: "#f7f2e9", line: "#e3d9c8" };
const STATUS_STYLE = { // status: [badge colour, row tint]
  "New": ["#a9561b", "#fdf0e3"],
  "Confirmed": ["#2563a8", "#e8f1fb"],
  "Completed": ["#1f7a4a", "#e6f4ec"],
  "Cancelled": ["#8b8178", "#efedeb"],
  "Slot clash - call": ["#b3261e", "#fde8e7"]
};

function design() {
  const ss = book_();
  ss.setSpreadsheetTimeZone(TZ);
  styleData_(sheet_("Bookings"), BRAND.rust);
  styleData_(sheet_("Inquiries"), "#2563a8");
  dashboard_(ss);
  Logger.log("Design ready: " + ss.getUrl());
}

function styleData_(s, tab) {
  s.setTabColor(tab);
  s.setFrozenRows(1);
  s.setHiddenGridlines(false);
  [130, 140, 130, 160, 110, 180, 100, 110, 130, 220, 220, 120, 120, 200]
    .forEach(function (w, i) { s.setColumnWidth(i + 1, w); });
  const all = s.getRange(1, 1, s.getMaxRows(), HEAD.length);
  all.setFontFamily("Manrope").setVerticalAlignment("middle").setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  s.getRange(1, 1, 1, HEAD.length).setBackground(BRAND.dark).setFontColor("#ffffff").setFontWeight("bold");
  s.setRowHeight(1, 40);
  s.getRange(2, 1, s.getMaxRows() - 1, 1).setNumberFormat("dd MMM, h:mm am/pm");
  const status = s.getRange(2, 2, s.getMaxRows() - 1, 1);
  const rows = s.getRange(2, 1, s.getMaxRows() - 1, HEAD.length);
  const rules = [];
  STATUSES.forEach(function (name) {
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(name)
      .setBackground(STATUS_STYLE[name][0]).setFontColor("#ffffff").setBold(true).setRanges([status]).build());
  });
  STATUSES.forEach(function (name) {
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$B2="' + name + '"')
      .setBackground(STATUS_STYLE[name][1]).setRanges([rows]).build());
  });
  s.setConditionalFormatRules(rules);
  if (!s.getFilter()) all.createFilter();
}

function dashboard_(ss) {
  const d = ss.getSheetByName("Dashboard") || ss.insertSheet("Dashboard", 0);
  d.getCharts().forEach(function (c) { d.removeChart(c); });
  d.clear();
  d.setHiddenGridlines(true);
  d.setTabColor(BRAND.dark);
  for (let c = 1; c <= 7; c++) d.setColumnWidth(c, 150);
  d.getRange(1, 1, d.getMaxRows(), 7).setFontFamily("Manrope").setVerticalAlignment("middle");

  d.getRange("A1:G1").merge().setValue("KASTHIVO  |  Booking Dashboard")
    .setBackground(BRAND.dark).setFontColor("#ffffff").setFontSize(20).setFontWeight("bold").setHorizontalAlignment("center");
  d.setRowHeight(1, 60);

  const today = 'TEXT(TODAY(),"yyyy-mm-dd")';
  const cards = [
    ["Total bookings", "=COUNTA(Bookings!C2:C)", BRAND.dark],
    ["New (call now)", '=COUNTIF(Bookings!B2:B,"New")', STATUS_STYLE["New"][0]],
    ["Confirmed", '=COUNTIF(Bookings!B2:B,"Confirmed")', STATUS_STYLE["Confirmed"][0]],
    ["Completed", '=COUNTIF(Bookings!B2:B,"Completed")', STATUS_STYLE["Completed"][0]],
    ["Visits today", '=SUMPRODUCT((TO_TEXT(Bookings!G2:G)=' + today + ')*(Bookings!B2:B<>"Cancelled"))', "#6b4a8e"],
    ["New estimates", '=COUNTIF(Inquiries!B2:B,"New")', "#0f766e"]
  ];
  cards.forEach(function (c, i) {
    d.getRange(3, i + 1).setValue(c[0]).setBackground(c[2]).setFontColor("#ffffff").setFontSize(10).setHorizontalAlignment("center");
    d.getRange(4, i + 1).setFormula(c[1]).setBackground(c[2]).setFontColor("#ffffff").setFontSize(32).setFontWeight("bold").setHorizontalAlignment("center");
  });
  d.setRowHeight(4, 70);

  const title = function (a1, text) {
    d.getRange(a1).merge().setValue(text).setFontSize(13).setFontWeight("bold").setFontColor(BRAND.rust)
      .setBorder(false, false, true, false, false, false, BRAND.rust, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  };
  const head = function (a1, values) {
    d.getRange(a1).setValues([values]).setBackground(BRAND.cream).setFontWeight("bold");
  };

  title("A6:G6", "Today and upcoming visits");
  head("A7:G7", ["Date", "Time", "Name", "Phone", "Service", "Area", "Status"]);
  d.getRange("A8").setFormula('=IFERROR(QUERY(Bookings!B2:I,"select G,H,D,E,F,I,B where G >= \'"&' + today +
    '&"\' and B <> \'Cancelled\' and B <> \'Completed\' order by G limit 10",0),"No upcoming visits")');
  d.getRange("A8:G17").setBorder(false, false, true, false, false, true, BRAND.line, SpreadsheetApp.BorderStyle.SOLID);

  title("A19:B19", "Bookings by status");
  head("A20:B20", ["Status", "Count"]);
  STATUSES.forEach(function (name, i) {
    d.getRange(21 + i, 1).setValue(name).setFontColor(STATUS_STYLE[name][0]).setFontWeight("bold");
    d.getRange(21 + i, 2).setFormula('=COUNTIF(Bookings!B2:B,"' + name + '")');
  });
  title("D19:E19", "Most booked services");
  head("D20:E20", ["Service", "Bookings"]);
  d.getRange("D21").setFormula('=IFERROR(QUERY(Bookings!F2:F,"select F, count(F) where F is not null group by F order by count(F) desc limit 8 label count(F) \'\'",0),"")');

  d.insertChart(d.newChart().setChartType(Charts.ChartType.PIE).addRange(d.getRange("A20:B25")).setNumHeaders(1)
    .setPosition(30, 1, 0, 0).setOption("title", "Status share").setOption("pieHole", 0.55)
    .setOption("colors", STATUSES.map(function (n) { return STATUS_STYLE[n][0]; }))
    .setOption("width", 450).setOption("height", 300).build());
  d.insertChart(d.newChart().setChartType(Charts.ChartType.BAR).addRange(d.getRange("D20:E28")).setNumHeaders(1)
    .setPosition(30, 4, 30, 0).setOption("title", "Services in demand").setOption("colors", [BRAND.rust])
    .setOption("legend", { position: "none" }).setOption("width", 520).setOption("height", 300).build());
  ss.setActiveSheet(d);
}
