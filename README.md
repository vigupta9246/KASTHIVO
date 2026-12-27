# KASTHIVO — Furniture Care & Restoration Website

Static, mobile-first website for KASTHIVO Furniture Repair & Restoration across Delhi NCR (33 HTML pages, zero build step required).

## Quick Configuration (`config.js`)

Edit **`config.js`** to update site-wide settings across all 33 pages in one place:
- `phone` / `phoneDisplay`: Call & WhatsApp number
- `sheetUrl`: Deployed Google Apps Script Web App URL (enables Sheets logging + live slot blocking)
- `email`: Optional business email (automatically shown in footer and Contact page when filled)
- `hours`: Service hours text
- `gaId`: Optional Google Analytics 4 Measurement ID (`G-XXXXXXXXXX`)
- `social`: `instagram`, `facebook`, `youtube` URLs (empty links are automatically hidden)

## Google Sheets Booking Setup (`apps-script/Code.gs`)

1. Open a Google Sheet → **Extensions → Apps Script**.
2. Paste the contents of `apps-script/Code.gs` and save.
3. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the Web App URL into `window.KV_CONFIG.sheetUrl` inside `config.js`.
   - When deploying (or updating) `Code.gs`, approve Google Drive permission once so optional customer photos save privately to your **`KASTHIVO Uploads`** Drive folder and links appear in the **`Photos`** column alongside the **`Map Pin`** column.

## Adding Real Reviews & Projects (`reviews-data.js`)

Add verified customer reviews to `REVIEWS` and before/after projects to `PROJECTS` inside `reviews-data.js`. They automatically appear on `reviews.html` and matching service pages.
