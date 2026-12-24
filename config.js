// Google Apps Script ka Web app URL yahan paste karein (khali ho to sirf WhatsApp chalega)
window.KV_SHEET_URL = "";
window.KV_ID = p => p + "-" + new Date().toLocaleDateString("en-CA").slice(2).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
