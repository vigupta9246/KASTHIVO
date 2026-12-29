// KASTHIVO Verified Warranty Claim & Anti-Fraud Portal (zero innerHTML, strict validation)
(() => {
  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const PHONE = cfg.phone || "917031245975";
  const CLAIM_STEPS = ["Submitted", "Under Review", "Inspection Scheduled", "Approved", "Resolved"];

  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(Boolean));
    return n;
  };
  const cleanPhone = v => String(v || "").replace(/\D/g, "").slice(-10);

  let verified = null;
  let photos = []; // { name, type, base64, sizeKB, previewUrl }

  // Tab switching
  const switchTab = mode => {
    document.querySelectorAll(".wc-tab").forEach(t => {
      const on = t.dataset.wtab === mode;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", String(on));
    });
    $("wc-panel-file").hidden = mode !== "file";
    $("wc-panel-track").hidden = mode !== "track";
  };
  document.querySelectorAll(".wc-tab").forEach(t => {
    t.onclick = () => switchTab(t.dataset.wtab);
  });

  // Prefill query params (?claim= or ?booking= or ?tab=track)
  const qs = new URLSearchParams(location.search);
  if (qs.get("tab") === "track" || qs.get("claim")) switchTab("track");
  if (qs.get("claim")) $("wcTrackForm").claim_id.value = qs.get("claim").toUpperCase();
  if (qs.get("booking")) $("wcVerifyForm").booking_id.value = qs.get("booking").toUpperCase();

  async function post(params) {
    if (!URL_) throw new Error("Warranty backend is not connected yet. Please contact us on WhatsApp.");
    const res = await fetch(URL_, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (data.error === "auth") {
      throw new Error("Warranty backend update is pending deployment on the server. Please message us on WhatsApp while we enable it.");
    }
    if (data.error) throw new Error(data.error);
    return data;
  }

  function showCard(target, msg, isWarn = false, extras = []) {
    target.replaceChildren(el("div", { className: "status-card" + (isWarn ? " warn" : "") },
      el("p", { textContent: msg }),
      ...extras.filter(Boolean)
    ));
  }

  // Client-side JPEG compression (<= 1200px, max 3 photos)
  function compressPhoto(file) {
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
          const dataUrl = c.toDataURL("image/jpeg", 0.78);
          const b64 = dataUrl.split(",")[1];
          resolve({
            name: file.name || "defect.jpg",
            type: "image/jpeg",
            base64: b64,
            sizeKB: Math.round((b64.length * 0.75) / 1024),
            previewUrl: dataUrl
          });
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  function renderPhotos() {
    const list = $("wcPhotoList");
    list.replaceChildren(...photos.map((p, idx) => {
      const rm = el("button", { type: "button", className: "photo-rm", textContent: "×", "aria-label": "Remove photo " + (idx + 1) });
      rm.onclick = () => { photos.splice(idx, 1); renderPhotos(); };
      return el("div", { className: "photo-item" },
        el("img", { src: p.previewUrl, alt: "Defect photo " + (idx + 1) }),
        el("span", { className: "photo-kb", textContent: p.sizeKB + " KB" }),
        rm
      );
    }));
  }

  const ALLOWED_IMG_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
  const MAX_RAW_BYTES = 15 * 1024 * 1024;
  $("wc-photos").onchange = async () => {
    const files = [...($("wc-photos").files || [])];
    const room = 3 - photos.length;
    if (room <= 0) { $("wcPhotoMsg").textContent = "Maximum 3 photos allowed."; $("wc-photos").value = ""; return; }
    const picked = files.slice(0, room);
    $("wcPhotoMsg").textContent = "Compressing " + picked.length + " photo(s)...";
    try {
      for (const f of picked) {
        if (!ALLOWED_IMG_TYPES.includes((f.type || "").toLowerCase())) continue;
        if (f.size > MAX_RAW_BYTES) throw new Error("size");
        photos.push(await compressPhoto(f));
      }
      renderPhotos();
      $("wcPhotoMsg").textContent = photos.length + " photo(s) ready for verification.";
    } catch {
      $("wcPhotoMsg").textContent = "Please upload clear JPG, PNG or WebP photos under 15 MB each.";
    }
    $("wc-photos").value = "";
  };

  // Step 1: Verify Booking Eligibility
  $("wcVerifyForm").onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const bid = f.booking_id.value.trim().toUpperCase();
    const phone = cleanPhone(f.phone.value);
    if (!bid || !/^[6-9]\d{9}$/.test(phone)) {
      showCard($("wcVerifyResult"), "Enter a valid Booking ID and your registered 10-digit mobile number.", true);
      return;
    }
    verified = null;
    $("wcSubmitForm").hidden = true;
    const btn = $("wcVerifyBtn");
    btn.disabled = true; btn.textContent = "Verifying securely...";
    $("wcVerifyResult").replaceChildren(el("p", { textContent: "Checking booking record & warranty status..." }));
    try {
      const res = await post({ action: "warranty_check", booking_id: bid, phone });
      const b = res.booking;
      const pol = window.KV_WARRANTY_FOR ? window.KV_WARRANTY_FOR(b.service) : { days: b.service_default_days || 30, covers: "Repair workmanship" };
      const dl = el("dl", { className: "track-dl" },
        el("dt", { textContent: "Booking ID" }), el("dd", { textContent: b.id }),
        el("dt", { textContent: "Service" }), el("dd", { textContent: b.service }),
        el("dt", { textContent: "Status / Payment" }), el("dd", { textContent: `${b.status} · ${b.payment}` }),
        b.completed_date && el("dt", { textContent: "Completed" }), b.completed_date && el("dd", { textContent: b.completed_date }),
        b.expiry_date && el("dt", { textContent: "Warranty Expiry" }), b.expiry_date && el("dd", { textContent: `${b.expiry_date} (${b.days_remaining} day(s) left)` }),
        el("dt", { textContent: "Covered Scope" }), el("dd", { textContent: pol.covers }),
        el("dt", { textContent: "Prior Claims" }), el("dd", { textContent: String(b.prior_claims || 0) })
      );

      if (res.eligible) {
        verified = { booking_id: bid, phone };
        const wDays = Number(b.warranty_days) || pol.days || 30;
        const left = Number(b.days_remaining) || 0;
        const pct = wDays > 0 ? Math.max(4, Math.min(100, Math.round((left / wDays) * 100))) : 0;
        const bar = el("div", { className: "w-bar" });
        const fill = el("div", { className: "w-bar-fill" });
        fill.style.width = pct + "%";
        bar.append(fill);
        $("wcVerifyResult").replaceChildren(el("div", { className: "w-card active" },
          el("div", { className: "w-card-head" },
            el("strong", { textContent: `✓ Eligible for Warranty Claim (${wDays} days)` }),
            el("span", { className: "w-state", textContent: `${left} day${left === 1 ? "" : "s"} left` })
          ),
          bar,
          dl
        ));
        $("wcSubmitForm").hidden = false;
        $("wcSubmitForm").scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        const extras = [dl, el("div", { className: "row" },
          b.open_claim_id && (() => {
            const tb = el("button", { type: "button", className: "btn sm", textContent: "Track " + b.open_claim_id + " →" });
            tb.onclick = () => { $("wcTrackForm").claim_id.value = b.open_claim_id; switchTab("track"); };
            return tb;
          })(),
          el("a", {
            className: "btn wa sm",
            href: `https://wa.me/${PHONE}?text=${encodeURIComponent("Hello KASTHIVO, I need help with warranty for booking " + bid)}`,
            target: "_blank", rel: "noopener noreferrer",
            textContent: "Contact on WhatsApp"
          }),
          el("a", { className: "btn alt sm", href: "warranty.html", textContent: "Warranty Policy →" })
        )];
        showCard($("wcVerifyResult"), res.reason || "This booking is not eligible for a warranty claim.", true, extras);
      }
    } catch (err) {
      showCard($("wcVerifyResult"), err.message, true);
    }
    btn.disabled = false; btn.textContent = "Verify Warranty Eligibility";
  };

  // Step 2: Submit Validated Claim
  $("wcSubmitForm").onsubmit = async e => {
    e.preventDefault();
    if (!verified) {
      showCard($("wcSubmitResult"), "Please verify your booking first.", true);
      return;
    }
    if (!photos.length) {
      showCard($("wcSubmitResult"), "At least 1 clear defect photo is required to validate your claim.", true);
      return;
    }
    if (!$("wcDecl").checked) {
      showCard($("wcSubmitResult"), "Please confirm the warranty integrity declaration checkbox.", true);
      return;
    }
    const f = e.target;
    const btn = $("wcSubmitBtn");
    btn.disabled = true; btn.textContent = "Uploading & verifying...";
    $("wcSubmitResult").textContent = "";
    try {
      const res = await post({
        action: "warranty_submit",
        booking_id: verified.booking_id,
        phone: verified.phone,
        issue_type: f.issue_type.value,
        description: f.description.value.trim(),
        declaration: "true",
        photos: photos.map(p => ({ type: p.type, base64: p.base64 }))
      });

      const cid = res.claim_id;
      const copyBtn = el("button", { type: "button", className: "copy-btn", textContent: "Copy Claim ID" });
      copyBtn.onclick = () => navigator.clipboard?.writeText(cid).then(() => { copyBtn.textContent = "Copied!"; setTimeout(() => { copyBtn.textContent = "Copy Claim ID"; }, 2000); }).catch(() => {});
      const trBtn = el("button", { type: "button", className: "btn alt sm", textContent: "Track Claim Status →" });
      trBtn.onclick = () => { $("wcTrackForm").claim_id.value = cid; $("wcTrackForm").last4.value = verified.phone.slice(-4); switchTab("track"); };
      const waBtn = el("a", {
        className: "btn wa sm",
        href: `https://wa.me/${PHONE}?text=${encodeURIComponent(`Hello KASTHIVO, I just submitted warranty claim ${cid} for booking ${verified.booking_id}.`)}`,
        target: "_blank", rel: "noopener noreferrer",
        textContent: "Share on WhatsApp"
      });

      $("wcSubmitResult").replaceChildren(el("div", { className: "status-card" },
        el("div", { className: "status-id" }, el("strong", { textContent: "Claim Submitted Securely!" }), el("code", { textContent: cid }), copyBtn),
        el("p", { textContent: "Our team will review your photos and update your claim status shortly. Keep your Claim ID safe to track progress." }),
        el("div", { className: "row" }, waBtn, trBtn)
      ));
      photos = []; renderPhotos(); f.reset(); verified = null;
      btn.textContent = "Submitted ✓";
      return;
    } catch (err) {
      showCard($("wcSubmitResult"), err.message, true);
    }
    btn.disabled = false; btn.textContent = "Submit Verified Warranty Claim";
  };

  // Track Claim Status
  $("wcTrackForm").onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const claim_id = f.claim_id.value.trim().toUpperCase();
    const last4 = f.last4.value.replace(/\D/g, "").slice(-4);
    if (!claim_id || last4.length !== 4) {
      showCard($("wcTrackResult"), "Enter a valid Claim ID (WC-...) and last 4 digits of your mobile number.", true);
      return;
    }
    const btn = $("wcTrackBtn");
    btn.disabled = true; btn.textContent = "Checking...";
    $("wcTrackResult").replaceChildren(el("p", { textContent: "Looking up claim..." }));
    try {
      const res = await post({ action: "warranty_track", claim_id, last4 });
      const c = res.claim;
      const card = el("div", { className: "track-card" },
        el("div", { className: "track-head" },
          el("div", {}, el("strong", { textContent: c.claim_id }), el("p", { className: "muted-text", textContent: `${c.service} · Booking ${c.booking_id}` })),
          el("span", { className: "status-badge s-" + c.status.toLowerCase().replace(/[^a-z]+/g, "-"), textContent: c.status })
        )
      );
      if (CLAIM_STEPS.includes(c.status)) {
        const idx = CLAIM_STEPS.indexOf(c.status);
        card.append(el("ol", { className: "track-steps wc-steps" }, ...CLAIM_STEPS.map((s, i) =>
          el("li", { className: i <= idx ? "done" : "", textContent: s })
        )));
      }
      const dl = el("dl", { className: "track-dl" },
        el("dt", { textContent: "Issue" }), el("dd", { textContent: c.issue_type }),
        c.expiry_date && el("dt", { textContent: "Warranty Expiry" }), c.expiry_date && el("dd", { textContent: c.expiry_date }),
        c.inspection_slot && el("dt", { textContent: "Inspection" }), c.inspection_slot && el("dd", { textContent: c.inspection_slot }),
        c.technician && el("dt", { textContent: "Technician" }), c.technician && el("dd", { textContent: c.technician }),
        c.resolution_notes && el("dt", { textContent: "Team Update" }), c.resolution_notes && el("dd", { textContent: c.resolution_notes })
      );
      card.append(dl, el("div", { className: "row" },
        el("a", {
          className: "btn wa sm",
          href: `https://wa.me/${PHONE}?text=${encodeURIComponent(`Hello KASTHIVO, checking my warranty claim ${c.claim_id} (${c.status}).`)}`,
          target: "_blank", rel: "noopener noreferrer",
          textContent: "Chat on WhatsApp"
        })
      ));
      $("wcTrackResult").replaceChildren(card);
    } catch (err) {
      showCard($("wcTrackResult"), err.message, true);
    }
    btn.disabled = false; btn.textContent = "Check Claim Status";
  };
})();
