// Booking form handler for index.html:
// IST timezone, live slot/holiday check, multi-item builder, fabric/finish selector,
// optional confirmation email, photo upload, GPS map pin, and safe confirmation card.
(() => {
  const form = document.getElementById("form");
  const statusEl = document.getElementById("status");
  if (!form || !statusEl) return;

  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "";
  const SHEET_URL = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const SLOT_HOURS = [10, 13, 16];
  const LOCAL_BLOCKED = Array.isArray(cfg.blockedDates) ? cfg.blockedDates : [];
  const LOCAL_CLOSED = Array.isArray(cfg.closedWeekdays) ? cfg.closedWeekdays : [];

  const photosCtrl = window.KV_EXTRAS ? window.KV_EXTRAS.initPhotos(form.querySelector("[data-photo-uploader]")) : null;
  const locCtrl = window.KV_EXTRAS ? window.KV_EXTRAS.initLocation(form.querySelector("[data-loc-picker]")) : null;

  // Multi-item helper (keeps Sheet schema 100% backward-compatible by joining items cleanly)
  const addItemBtn = document.getElementById("add-item-btn");
  const extraItemsBox = document.getElementById("extra-items");
  const SERVICE_OPTIONS = form.service ? [...form.service.options].map(o => o.value).filter(Boolean) : [];
  if (addItemBtn && extraItemsBox) {
    addItemBtn.addEventListener("click", () => {
      if (extraItemsBox.children.length >= 4) return;
      const row = document.createElement("div");
      row.className = "extra-item-row";
      const sel = document.createElement("select");
      sel.className = "extra-svc";
      sel.setAttribute("aria-label", "Additional service");
      SERVICE_OPTIONS.forEach(s => {
        const opt = document.createElement("option");
        opt.value = s; opt.textContent = s;
        sel.append(opt);
      });
      const note = document.createElement("input");
      note.type = "text"; note.className = "extra-note";
      note.placeholder = "Qty / note (e.g. 2 chairs)";
      const rm = document.createElement("button");
      rm.type = "button"; rm.className = "copy-btn"; rm.textContent = "Remove";
      rm.onclick = () => row.remove();
      row.append(sel, note, rm);
      extraItemsBox.append(row);
    });
  }

  // Contextual Fabric / Polish Finish preference box
  const finishBox = document.getElementById("finish-box");
  const finishSel = form.querySelector('select[name="finish_pref"]');
  const toggleFinish = () => {
    if (!finishBox) return;
    const val = (form.service.value || "").toLowerCase();
    const show = /sofa|fabric|leather|chair|polish|wood|restoration|recliner|foam/.test(val);
    finishBox.hidden = !show;
  };
  if (form.service) {
    form.service.addEventListener("change", toggleFinish);
    toggleFinish();
  }

  const getISTParts = (d = new Date()) => {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hour12: false
    }).formatToParts(d);
    const map = {};
    fmt.forEach(p => { map[p.type] = p.value; });
    return {
      date: `${map.year}-${map.month}-${map.day}`,
      hour: Number(map.hour) % 24
    };
  };

  const istNow = getISTParts();
  const minDateObj = new Date();
  if (istNow.hour >= 16) minDateObj.setDate(minDateObj.getDate() + 1);
  form.date.min = getISTParts(minDateObj).date;

  form.phone.maxLength = 10;
  form.phone.oninput = () => {
    let v = form.phone.value.replace(/\D/g, "");
    if (v.length > 10) v = v.replace(/^(91|0)+/, "").slice(0, 10);
    form.phone.value = v;
  };

  const selectFirstOpen = () => {
    const cur = form.time.selectedOptions[0];
    if (!cur || cur.disabled) {
      const open = [...form.time.options].find(o => !o.disabled);
      form.time.value = open ? open.value : "";
    }
  };

  const isLocalClosed = dateStr => {
    if (LOCAL_BLOCKED.includes(dateStr)) return true;
    const wd = new Date(dateStr + "T12:00:00+05:30").getUTCDay();
    return LOCAL_CLOSED.includes(wd);
  };

  form.date.onchange = async () => {
    const nowIST = getISTParts();
    const pickedDate = form.date.value;
    const isToday = pickedDate === nowIST.date;
    [...form.time.options].forEach((o, i) => {
      o.textContent = o.value;
      o.disabled = isToday && nowIST.hour >= SLOT_HOURS[i];
    });
    if (isLocalClosed(pickedDate)) {
      [...form.time.options].forEach(o => { o.disabled = true; o.textContent = o.value + " (closed)"; });
    }
    selectFirstOpen();

    if (!form.time.value) {
      window.KV_SHOW_STATUS(statusEl, {
        title: isLocalClosed(pickedDate) ? "We are closed on this date" : "No slots left for this date",
        detail: "Please choose another visit date.",
        warn: true
      });
      return;
    }

    if (!SHEET_URL) {
      statusEl.textContent = "";
      return;
    }

    try {
      const res = await fetch(SHEET_URL + "?date=" + encodeURIComponent(pickedDate));
      if (!res.ok) throw new Error("slot_fetch_failed");
      const data = await res.json();
      if (pickedDate !== form.date.value) return;
      const full = Array.isArray(data.full) ? data.full : [];
      [...form.time.options].forEach(o => {
        if (full.includes(o.value)) {
          o.disabled = true;
          o.textContent = o.value + (data.holiday ? " (holiday)" : " (booked)");
        }
      });
      selectFirstOpen();
      if (!form.time.value) {
        window.KV_SHOW_STATUS(statusEl, {
          title: data.holiday ? "Closed / holiday on this date" : "All slots are booked on this date",
          detail: "Please select a different date.",
          warn: true
        });
      } else {
        statusEl.textContent = "";
      }
    } catch {
      statusEl.textContent = "";
    }
  };

  document.querySelectorAll("[data-service]").forEach(a => {
    a.addEventListener("click", () => {
      form.service.value = a.dataset.service;
      toggleFinish();
      if (window.KV_TRACK) window.KV_TRACK("service_card_book_click", { service: a.dataset.service });
    });
  });

  const floatBtn = document.querySelector(".float");
  const bookSection = document.getElementById("book");
  if (floatBtn && bookSection && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      floatBtn.hidden = entry.isIntersecting;
    }).observe(bookSection);
  }

  form.onsubmit = e => {
    e.preventDefault();
    if (!form.time.value) {
      window.KV_SHOW_STATUS(statusEl, {
        title: "Select an available slot",
        detail: "Please choose a date with an open visit slot.",
        warn: true
      });
      return;
    }

    const d = Object.fromEntries(new FormData(form));
    if (d.website) return; // honeypot

    if (!PHONE) {
      window.KV_SHOW_STATUS(statusEl, {
        title: "WhatsApp number not configured",
        detail: "Demo mode: your booking was not sent.",
        warn: true
      });
      return;
    }

    // Collect additional items
    const extraList = extraItemsBox
      ? [...extraItemsBox.querySelectorAll(".extra-item-row")].map(r => {
          const s = r.querySelector(".extra-svc").value;
          const n = r.querySelector(".extra-note").value.trim();
          return s + (n ? " (" + n + ")" : "");
        })
      : [];
    if (extraList.length) {
      d.service = d.service + " + " + extraList.join(" + ");
    }

    const finishVal = finishSel && !finishBox.hidden ? finishSel.value : "";
    if (finishVal) {
      d.problem = d.problem.trim() + " [Material/Finish: " + finishVal + "]";
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn && submitBtn.dataset.busy === "1") return;
    if (submitBtn) {
      submitBtn.dataset.busy = "1";
      submitBtn.disabled = true;
      setTimeout(() => { submitBtn.dataset.busy = ""; submitBtn.disabled = false; }, 2500);
    }

    d.type = "booking";
    d.id = window.KV_ID ? window.KV_ID("KV") : "KV-" + Date.now();
    const loc = locCtrl ? locCtrl.getLocation() : null;
    if (loc && /^https:\/\/www\.google\.com\/maps\?q=-?\d{1,3}(?:\.\d{1,7})?,-?\d{1,3}(?:\.\d{1,7})?$/.test(loc.url)) {
      d.location_url = loc.url;
    }
    const photoItems = photosCtrl ? photosCtrl.getItems() : [];
    const photoFiles = photosCtrl ? photosCtrl.getFiles() : [];

    let sheetNotice = "";
    if (SHEET_URL) {
      const payload = Object.assign({}, d, { photos: photoItems });
      fetch(SHEET_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: photoItems.length === 0,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(() => {
        sheetNotice = " Note: please be sure to tap Send in WhatsApp so we receive your request.";
      });
    }

    const msg = [
      "*KASTHIVO - new repair booking*",
      "Booking ID: " + d.id,
      "Name: " + d.name,
      "Mobile: " + d.phone,
      d.customer_email ? "Email: " + d.customer_email : "",
      "Service: " + d.service,
      finishVal ? "Finish preference: " + finishVal : "",
      "Date: " + d.date + " (" + d.time + ")",
      "Area: " + d.area,
      d.address ? "Address: " + d.address : "",
      loc ? "Map pin: " + loc.url : "",
      "Problem: " + d.problem,
      photoFiles.length ? "Photos selected: " + photoFiles.length + " (sending/attaching)" : ""
    ].filter(Boolean).join("\n");

    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);
    if (window.KV_TRACK) {
      window.KV_TRACK("booking_submit", {
        service: d.service,
        area: d.area,
        has_location: Boolean(loc),
        photo_count: photoFiles.length,
        items_count: 1 + extraList.length
      });
    }

    const photoHint = photoFiles.length
      ? (SHEET_URL
          ? " " + photoFiles.length + " photo(s) uploaded with your booking. You can also share them directly to WhatsApp below."
          : " Selected " + photoFiles.length + " photo(s) — tap Share below on mobile or attach them inside WhatsApp.")
      : " Attach a photo in WhatsApp if helpful.";

    const wPol = window.KV_WARRANTY_FOR ? window.KV_WARRANTY_FOR(d.service) : null;
    const wNote = wPol ? " Includes automatic " + wPol.days + "-day workmanship warranty once completed & paid." : "";

    window.KV_SHOW_STATUS(statusEl, {
      id: d.id,
      title: "Booking ready!",
      detail: 'Tap "Send" in WhatsApp to confirm ' + d.service + ' on ' + d.date + ' (' + d.time + ').' + wNote + photoHint + sheetNotice,
      waUrl: url,
      shareFiles: photoFiles,
      shareText: msg,
      trackLink: "track.html?id=" + encodeURIComponent(d.id)
    });

    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
