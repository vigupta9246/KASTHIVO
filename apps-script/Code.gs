// KASTHIVO: Google Sheet > Extensions > Apps Script mein ye poora code paste karein.
const SLOT_CAPACITY = 1;   // ek time slot mein kitni visit le sakte hain
const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
const FIELDS = ["id", "name", "phone", "service", "date", "time", "area", "address", "problem"];
const HEAD = ["Received", "Status", "ID", "Name", "Phone", "Service", "Date", "Time", "Area", "Address", "Problem"];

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

function booked_() {
  const count = {};
  sheet_("Bookings").getDataRange().getValues().slice(1).forEach(function (r) {
    if (r[1] === "Cancelled" || r[1] === "Slot clash - call") return;
    const d = r[6] instanceof Date ? Utilities.formatDate(r[6], "Asia/Kolkata", "yyyy-MM-dd") : String(r[6]);
    const key = d + "|" + r[7];
    count[key] = (count[key] || 0) + 1;
  });
  return count;
}

// Website sirf ye poochti hai ki kaun se slot bhar gaye. Koi customer detail nahi jati.
function doGet(e) {
  const date = String((e && e.parameter.date) || "");
  const count = booked_();
  const full = SLOTS.filter(function (t) { return (count[date + "|" + t] || 0) >= SLOT_CAPACITY; });
  return ContentService.createTextOutput(JSON.stringify({ full: full })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p.website || !/^[6-9]\d{9}$/.test(p.phone || "")) return ContentService.createTextOutput("ignored");
  const booking = p.type === "booking";
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let status = "New";
    if (booking && (booked_()[p.date + "|" + p.time] || 0) >= SLOT_CAPACITY) status = "Slot clash - call";
    // har value text ki tarah save hoti hai, formula nahi banti
    const row = FIELDS.map(function (k) { return "'" + String(p[k] || "").slice(0, 500); });
    sheet_(booking ? "Bookings" : "Inquiries").appendRow([new Date(), status].concat(row));
  } finally {
    lock.releaseLock();
  }
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
    "KASTHIVO: new " + (booking ? "booking " : "inquiry ") + String(p.id || "").slice(0, 20),
    FIELDS.map(function (k) { return k + ": " + String(p[k] || "").slice(0, 500); }).join("\n"));
  return ContentService.createTextOutput("ok");
}
