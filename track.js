// Customer booking lookup, reschedule, and cancel handler for track.html.
(() => {
  const form = document.getElementById("tform");
  const out = document.getElementById("tresult");
  if (!form || !out) return;

  const cfg = window.KV_CONFIG || {};
  const URL_ = window.KV_SHEET_URL || cfg.sheetUrl || "";
  const PHONE = cfg.phone || "917031245975";
  const SLOTS = ["10 AM - 1 PM", "1 PM - 4 PM", "4 PM - 7 PM"];
  const STATUS_STEPS = ["New", "Confirmed", "In Progress", "Completed"];

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter(Boolean));
    return n;
  };

  const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  // Prefill from ?id= query param if present
  const qid = new URLSearchParams(location.search).get("id");
  if (qid) form.id.value = qid.toUpperCase();

  async function post(params) {
    if (!URL_) throw new Error("Tracking backend is not connected yet. Please check your booking on WhatsApp.");
    const res = await fetch(URL_, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(params)
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return data;
  }

  function showError(msg) {
    out.replaceChildren(el("div", { className: "status-card warn" }, el("p", { textContent: msg })));
  }

  function renderBooking(b, last4, flash = "") {
    out.textContent = "";
    const card = el("div", { className: "track-card" });
    if (flash) card.append(el("p", { className: "track-flash", textContent: flash }));

    const head = el("div", { className: "track-head" },
      el("div", {},
        el("strong", { textContent: b.id }),
        el("p", { className: "muted-text", textContent: b.service || (b.type === "inquiry" ? "Estimate request" : "Furniture repair") })
      ),
      el("span", { className: "status-badge s-" + b.status.toLowerCase().replace(/[^a-z]+/g, "-"), textContent: b.status })
    );
    card.append(head);

    // Visual progress tracker for normal bookings
    if (b.type === "booking" && b.status !== "Cancelled" && b.status !== "Archived") {
      const idx = STATUS_STEPS.indexOf(b.status);
      const prog = el("ol", { className: "track-steps" }, ...STATUS_STEPS.map((step, i) =>
        el("li", { className: i <= idx ? "done" : "", textContent: step })
      ));
      card.append(prog);
    }

    const details = el("dl", { className: "track-dl" });
    const addRow = (k, v) => { if (v) details.append(el("dt", { textContent: k }), el("dd", { textContent: v })); };
    addRow("Visit date", b.date);
    addRow("Time slot", b.time);
    addRow("Area", b.area);
    addRow("Technician", b.technician);
    addRow("Amount", b.amount ? "₹" + Number(b.amount).toLocaleString("en-IN") + (b.payment ? " (" + b.payment + ")" : "") : "");
    card.append(details);

    // Digital Warranty Card (auto-activated on Completed + Paid)
    if (b.type === "booking" && b.status !== "Cancelled" && b.status !== "Archived") {
      const pol = window.KV_WARRANTY_FOR ? window.KV_WARRANTY_FOR(b.service) : { days: 30, label: "30 Days", covers: "Repair workmanship" };
      const wDays = Number(b.warranty_days) || 0;
      const wState = b.warranty_state || (b.status === "Completed"
        ? (wDays > 0 && b.expiry_date ? (b.payment === "Paid" ? "active" : "pending_payment") : "none")
        : "upcoming");

      if (wState === "upcoming") {
        const expDays = Number(b.service_warranty_days) || pol.days || 30;
        card.append(el("div", { className: "w-card upcoming" },
          el("div", { className: "w-card-head" },
            el("strong", { textContent: `Warranty included: ${expDays} days` }),
            el("span", { className: "w-state", textContent: "Auto-activates on delivery" })
          ),
          el("p", { textContent: `Starts automatically from the service completion date once full payment is cleared. Covers: ${pol.covers}.` }),
          el("div", { className: "row" }, el("a", { className: "btn alt sm", href: "warranty.html", textContent: "View Warranty Policy →" }))
        ));
      } else if (wState === "active") {
        const left = Number(b.warranty_days_left) || 0;
        const pct = wDays > 0 ? Math.max(4, Math.min(100, Math.round((left / wDays) * 100))) : 0;
        const bar = el("div", { className: "w-bar" });
        const fill = el("div", { className: "w-bar-fill" });
        fill.style.width = pct + "%";
        bar.append(fill);
        card.append(el("div", { className: "w-card active" },
          el("div", { className: "w-card-head" },
            el("strong", { textContent: `✓ Digital Warranty Active (${wDays} days)` }),
            el("span", { className: "w-state", textContent: `${left} day${left === 1 ? "" : "s"} left` })
          ),
          bar,
          el("p", { textContent: `Completed: ${b.completed_date || "—"} · Valid till: ${b.expiry_date || "—"}` }),
          el("p", { className: "w-cov", textContent: `Covers: ${pol.covers}` }),
          el("div", { className: "row" },
            el("a", { className: "btn sm", href: `warranty-claim.html?booking=${encodeURIComponent(b.id)}`, textContent: "File Warranty Claim →" }),
            el("a", { className: "btn alt sm", href: "warranty.html", textContent: "Policy & Rules" })
          )
        ));
      } else if (wState === "pending_payment") {
        card.append(el("div", { className: "w-card pending" },
          el("div", { className: "w-card-head" },
            el("strong", { textContent: `⏳ Warranty Ready (${wDays} days)` }),
            el("span", { className: "w-state", textContent: "Awaiting Full Payment" })
          ),
          el("p", { textContent: `Valid from ${b.completed_date || "completion"} till ${b.expiry_date || "—"} — auto-activates the moment full payment is marked Paid.` })
        ));
      } else if (wState === "expired") {
        card.append(el("div", { className: "w-card expired" },
          el("div", { className: "w-card-head" },
            el("strong", { textContent: "Warranty Expired" }),
            el("span", { className: "w-state", textContent: b.expiry_date || "" })
          ),
          el("p", { textContent: `Completed ${b.completed_date || "—"} (${wDays}-day coverage ended on ${b.expiry_date || "—"}). Need a follow-up visit? Message us on WhatsApp for a paid inspection.` })
        ));
      }
    }

    // Reschedule / Cancel controls for open bookings
    if (b.type === "booking" && !["Completed", "Cancelled", "Archived"].includes(b.status)) {
      const controls = el("div", { className: "track-actions" });

      const rForm = el("form", { className: "track-mini-form" });
      rForm.append(el("h3", { className: "full", textContent: "Reschedule visit" }));
      const dIn = el("input", { type: "date", required: true, min: todayIST(), value: b.date >= todayIST() ? b.date : todayIST() });
      const tSel = el("select", { required: true }, ...SLOTS.map(s => el("option", { value: s, textContent: s, selected: s === b.time })));
      const rBtn = el("button", { type: "submit", className: "btn sm full", textContent: "Update visit slot" });
      rForm.append(el("label", {}, "New date", dIn), el("label", {}, "New slot", tSel), rBtn);
      rForm.onsubmit = async ev => {
        ev.preventDefault();
        rBtn.disabled = true;
        try {
          const outRes = await post({ action: "reschedule", id: b.id, last4, date: dIn.value, time: tSel.value });
          renderBooking(outRes.booking, last4, outRes.message || "Visit rescheduled!");
          if (window.KV_TRACK) window.KV_TRACK("booking_rescheduled", { id: b.id });
        } catch (err) {
          rBtn.disabled = false;
          alert(err.message);
        }
      };

      const cForm = el("form", { className: "track-mini-form" });
      cForm.append(el("h3", { className: "full", textContent: "Need to cancel?" }));
      const reason = el("input", { type: "text", placeholder: "Optional reason", maxLength: 200 });
      const cBtn = el("button", { type: "submit", className: "btn alt sm full", textContent: "Cancel booking" });
      cForm.append(el("label", { className: "full" }, "Reason (optional)", reason), cBtn);
      cForm.onsubmit = async ev => {
        ev.preventDefault();
        if (!confirm("Are you sure you want to cancel booking " + b.id + "?")) return;
        cBtn.disabled = true;
        try {
          const outRes = await post({ action: "cancel", id: b.id, last4, reason: reason.value });
          renderBooking(outRes.booking, last4, outRes.message || "Booking cancelled.");
          if (window.KV_TRACK) window.KV_TRACK("booking_cancelled", { id: b.id });
        } catch (err) {
          cBtn.disabled = false;
          alert(err.message);
        }
      };

      controls.append(rForm, cForm);
      card.append(controls);
    }

    const waMsg = "Hello KASTHIVO, I am checking my booking " + b.id + " (" + b.status + ").";
    const waLink = el("a", {
      className: "btn wa sm",
      href: "https://wa.me/" + PHONE + "?text=" + encodeURIComponent(waMsg),
      target: "_blank",
      rel: "noopener noreferrer",
      textContent: "Chat on WhatsApp about this booking"
    });
    card.append(el("div", { className: "row", style: "margin-top:14px" }, waLink));

    out.append(card);
  }

  form.onsubmit = async e => {
    e.preventDefault();
    const id = form.id.value.trim().toUpperCase();
    const last4 = form.last4.value.replace(/\D/g, "").slice(-4);
    if (!id || last4.length !== 4) {
      showError("Please enter your Booking ID (e.g. KV-261227-ABCD) and the last 4 digits of your mobile number.");
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    out.replaceChildren(el("p", { textContent: "Checking your booking..." }));
    try {
      const res = await post({ action: "track", id, last4 });
      renderBooking(res.booking, last4);
      if (window.KV_TRACK) window.KV_TRACK("booking_tracked", { id });
    } catch (err) {
      showError(err.message || "Could not look up booking right now.");
    }
    btn.disabled = false;
  };
})();
