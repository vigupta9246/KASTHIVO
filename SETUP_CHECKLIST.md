# KASTHIVO — External Setup Checklist

All website code, backend handlers, PWA files, blog guides, B2B/AMC page, booking tracker, and admin dashboard upgrades are ready in this repository. Complete these optional one-time account steps whenever ready (zero fake placeholders are live):

1. **Redeploy Google Apps Script (`apps-script/Code.gs`)**
   - Open your Apps Script project → paste latest `apps-script/Code.gs` → **Deploy → Manage deployments → Edit → New version → Deploy**.
   - Approve Google Drive permission once (for private `KASTHIVO Uploads` photo folder).
   - Optional Script Properties (`Project Settings → Script properties`):
     - `ADMIN_PASSWORD` (required for `admin.html`, 10+ chars)
     - `CALENDAR_SYNC_ENABLED` = `"true"` (auto-adds Confirmed bookings to Google Calendar)
     - `BLOCKED_DATES` = `"2027-01-26,2027-08-15"` (holidays to block)
     - `CLOSED_WEEKDAYS` = `"0"` (0=Sunday, 1=Monday... to block weekly off)
     - `TURNSTILE_SECRET` (Cloudflare Turnstile bot-check secret)
   - Fill technician names & 10-digit WhatsApp numbers in the **`Services & Staff`** Sheet tab to power the Admin dropdown + 1-tap WhatsApp job dispatch!

2. **Optional Settings in `config.js`**
   - `social`: Instagram, Facebook, YouTube URLs (auto-shown once filled)
   - `upiId` / `upiName`: Enables 1-tap `upi://pay` link inside Admin Invoice modal
   - `razorpayKeyId`: Hook ready for future online checkout
   - `googleReviewsUrl`: Auto-shows Google Reviews CTA on `reviews.html` & `index.html`
   - `warrantyNote` / `visitFeeNote`: Displays fixed warranty & inspection fee badge
   - `gaId`, `clarityId`, `metaPixelId`: Activates analytics (zero scripts loaded while blank)
   - `turnstileSiteKey`: Matches `TURNSTILE_SECRET` if you enable bot protection

3. **Real Content & Photos**
   - Add verified customer reviews to `REVIEWS` and completed projects to `PROJECTS` inside `reviews-data.js` (auto-injects `AggregateRating` schema once real reviews exist).
   - Add real photos for the remaining 8 services (`Wardrobe`, `Polishing`, `Wooden`, `Modular`, `Restoration`, `Recliner`, `Foam`, `Office Chair`) + set the exact Office Chair Repair starting rate in `pricing.html` & `fx.js`.

4. **Custom Domain (`kasthivo.com`) & HTTP Security Headers**
   - Add a `CNAME` file containing `kasthivo.com`, point DNS (`A` / `CNAME`) to GitHub Pages (or Cloudflare Pages/Netlify, which also enforces `_headers` HTTP CSP/HSTS automatically).
   - Update `siteUrl` in `config.js`, canonicals/URLs in HTML, and run `python3 scripts/sync-site.py` to regenerate `sitemap.xml`!

5. **Google Business Profile**
   - Claim/verify KASTHIVO on Google Business Profile for `"sofa repair near me"` Maps rankings and paste your review link into `config.js` (`googleReviewsUrl`).
