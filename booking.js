// Booking form handler for index.html (IST timezone, live slot check, safe confirmation card).
(() => {
  const form = document.getElementById("form");
  const statusEl = document.getElementById("status");
  if (!form || !statusEl) return;

  const cfg = window.KV_CONFIG || {};
  const PHONE = cfg.phone || "";
  const SHEET_URL = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const SLOT_HOURS = [10, 13, 16];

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

  form.date.onchange = async () => {
    const nowIST = getISTParts();
    const isToday = form.date.value === nowIST.date;
    [...form.time.options].forEach((o, i) => {
      o.textContent = o.value;
      o.disabled = isToday && nowIST.hour >= SLOT_HOURS[i];
    });
    selectFirstOpen();

    if (!form.time.value) {
      window.KV_SHOW_STATUS(statusEl, {
        title: "No slots left for this date",
        detail: "Please choose another visit date.",
        warn: true
      });
      return;
    }

    if (!SHEET_URL) {
      statusEl.textContent = "";
      return;
    }

    const pickedDate = form.date.value;
    try {
      const res = await fetch(SHEET_URL + "?date=" + encodeURIComponent(pickedDate));
      if (!res.ok) throw new Error("slot_fetch_failed");
      const data = await res.json();
      if (pickedDate !== form.date.value) return;
      const full = Array.isArray(data.full) ? data.full : [];
      [...form.time.options].forEach(o => {
        if (full.includes(o.value)) {
          o.disabled = true;
          o.textContent = o.value + " (booked)";
        }
      });
      selectFirstOpen();
      if (!form.time.value) {
        window.KV_SHOW_STATUS(statusEl, {
          title: "All slots are booked on this date",
          detail: "Please select a different date.",
          warn: true
        });
      } else {
        statusEl.textContent = "";
      }
    } catch {
      // Slot lookup unavailable; allow request and confirm manually on WhatsApp
      statusEl.textContent = "";
    }
  };

  document.querySelectorAll("[data-service]").forEach(a => {
    a.addEventListener("click", () => {
      form.service.value = a.dataset.service;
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

    d.type = "booking";
    d.id = window.KV_ID ? window.KV_ID("KV") : "KV-" + Date.now();

    let sheetNotice = "";
    if (SHEET_URL) {
      fetch(SHEET_URL, {
        method: "POST",
        mode: "no-cors",
        keepalive: true,
        body: new URLSearchParams(d)
      }).catch(() => {
        sheetNotice = " Note: please be sure to tap Send in WhatsApp so we receive your request.";
      });
    }

    const msg = [
      "*KASTHIVO - new repair booking*",
      "Booking ID: " + d.id,
      "Name: " + d.name,
      "Mobile: " + d.phone,
      "Service: " + d.service,
      "Date: " + d.date + " (" + d.time + ")",
      "Area: " + d.area,
      d.address ? "Address: " + d.address : "",
      "Problem: " + d.problem
    ].filter(Boolean).join("\n");

    const url = "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(msg);
    if (window.KV_TRACK) window.KV_TRACK("booking_submit", { service: d.service, area: d.area });

    window.KV_SHOW_STATUS(statusEl, {
      id: d.id,
      title: "Booking ready!",
      detail: 'Tap "Send" in WhatsApp to confirm ' + d.service + ' on ' + d.date + ' (' + d.time + '). Attach a photo if possible.' + sheetNotice,
      waUrl: url
    });

    window.open(url, "_blank", "noopener,noreferrer");
  };
})();
