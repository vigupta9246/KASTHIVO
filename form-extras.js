// KASTHIVO reusable photo uploader (client-side compression) & GPS current-location helper.
// Used on booking (#form) and free estimate (#iform) forms. Zero external dependencies.
window.KV_EXTRAS = (() => {
  const MAX_PHOTOS = 3;
  const MAX_RAW_BYTES = 15 * 1024 * 1024; // 15 MB per selected image
  const MAX_DIM = 1280;
  const JPEG_QUALITY = 0.78;
  const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      if (!ALLOWED_TYPES.includes((file.type || "").toLowerCase())) {
        return reject(new Error("Please select JPG, PNG, WebP or HEIC image files only."));
      }
      if (file.size > MAX_RAW_BYTES) {
        return reject(new Error("Photo is too large (max 15 MB each)."));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read this photo."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("This image format is not supported by your browser. Please pick a JPG or PNG photo."));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > MAX_DIM || h > MAX_DIM) {
            if (w >= h) { h = Math.round((h * MAX_DIM) / w); w = MAX_DIM; }
            else { w = Math.round((w * MAX_DIM) / h); h = MAX_DIM; }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
          canvas.toBlob(blob => {
            if (!blob) return reject(new Error("Could not process photo."));
            const safeName = (file.name || "furniture-photo").replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) + ".jpg";
            const compressedFile = new File([blob], safeName, { type: "image/jpeg" });
            resolve({
              name: safeName,
              type: "image/jpeg",
              dataUrl,
              base64: dataUrl.split(",")[1] || "",
              sizeKB: Math.max(1, Math.round(blob.size / 1024)),
              file: compressedFile
            });
          }, "image/jpeg", JPEG_QUALITY);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function initPhotos(container) {
    if (!container) return { getItems: () => [], getFiles: () => [], reset: () => {} };
    const input = container.querySelector('input[type="file"]');
    const drop = container.querySelector(".upload-drop");
    const list = container.querySelector(".photo-list");
    const msg = container.querySelector(".upload-msg");
    let items = [];

    const setMsg = (text, isErr = false) => {
      if (!msg) return;
      msg.textContent = text || "";
      msg.classList.toggle("err", isErr);
    };

    const render = () => {
      if (!list) return;
      list.textContent = "";
      items.forEach((item, idx) => {
        const card = document.createElement("div");
        card.className = "photo-item";

        const img = document.createElement("img");
        img.src = item.dataUrl;
        img.alt = "Selected furniture photo " + (idx + 1);

        const size = document.createElement("span");
        size.className = "photo-size";
        size.textContent = item.sizeKB + " KB";

        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "photo-rm";
        rm.setAttribute("aria-label", "Remove photo " + (idx + 1));
        rm.textContent = "×";
        rm.onclick = () => {
          items.splice(idx, 1);
          render();
          setMsg(items.length ? items.length + " of " + MAX_PHOTOS + " photo(s) ready." : "");
        };

        card.append(img, size, rm);
        list.append(card);
      });
    };

    const handleFiles = async fileList => {
      const files = [...fileList];
      if (!files.length) return;
      const room = MAX_PHOTOS - items.length;
      if (room <= 0) {
        setMsg("You can attach up to " + MAX_PHOTOS + " photos.", true);
        return;
      }
      const picked = files.slice(0, room);
      setMsg("Preparing photo(s)...");
      let errors = [];
      for (const f of picked) {
        if (f.type && !ALLOWED_TYPES.includes(f.type) && !f.type.startsWith("image/")) {
          errors.push("Unsupported file: " + f.name);
          continue;
        }
        try {
          const compressed = await compressImage(f);
          items.push(compressed);
        } catch (err) {
          errors.push(err.message);
        }
      }
      render();
      if (files.length > room) {
        errors.push("Only first " + MAX_PHOTOS + " photos kept.");
      }
      if (errors.length) {
        setMsg(errors.join(" "), true);
      } else {
        setMsg(items.length + " of " + MAX_PHOTOS + " photo(s) ready.");
      }
      if (input) input.value = "";
      if (window.KV_TRACK) window.KV_TRACK("photo_added", { count: items.length });
    };

    if (input) {
      input.addEventListener("change", () => handleFiles(input.files));
    }
    if (drop) {
      ["dragenter", "dragover"].forEach(ev => {
        drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("drag"); });
      });
      ["dragleave", "drop"].forEach(ev => {
        drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("drag"); });
      });
      drop.addEventListener("drop", e => {
        if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
      });
    }

    return {
      getItems: () => items.map(({ name, type, base64 }) => ({ name, type, base64 })),
      getFiles: () => items.map(i => i.file),
      count: () => items.length,
      reset: () => { items = []; render(); setMsg(""); if (input) input.value = ""; }
    };
  }

  function initLocation(container) {
    if (!container) return { getLocation: () => null, reset: () => {} };
    const btn = container.querySelector(".loc-btn");
    const chip = container.querySelector(".loc-chip");
    const info = container.querySelector(".loc-info");
    const mapLink = container.querySelector(".loc-map");
    const rmBtn = container.querySelector(".loc-rm");
    const msg = container.querySelector(".loc-msg");
    const form = container.closest("form");
    const latInput = form ? form.querySelector('input[name="location_lat"]') : null;
    const lngInput = form ? form.querySelector('input[name="location_lng"]') : null;
    const urlInput = form ? form.querySelector('input[name="location_url"]') : null;
    let loc = null;

    const setMsg = (text, isErr = false) => {
      if (!msg) return;
      msg.textContent = text || "";
      msg.classList.toggle("err", isErr);
    };

    const syncUI = () => {
      if (latInput) latInput.value = loc ? String(loc.lat) : "";
      if (lngInput) lngInput.value = loc ? String(loc.lng) : "";
      if (urlInput) urlInput.value = loc ? loc.url : "";
      if (chip) chip.hidden = !loc;
      if (loc && info && mapLink) {
        info.textContent = "Location pin attached" + (loc.accuracy ? " (±" + loc.accuracy + " m)" : "");
        mapLink.href = loc.url;
      }
    };

    if (rmBtn) {
      rmBtn.addEventListener("click", () => {
        loc = null;
        syncUI();
        setMsg("");
      });
    }

    if (btn) {
      btn.addEventListener("click", () => {
        if (!navigator.geolocation) {
          setMsg("Location sharing is not supported on this browser. Please type your area manually.", true);
          return;
        }
        const origText = btn.dataset.label || btn.textContent;
        btn.dataset.label = origText;
        btn.disabled = true;
        btn.textContent = "Getting your location...";
        setMsg("");

        navigator.geolocation.getCurrentPosition(
          pos => {
            btn.disabled = false;
            btn.textContent = origText;
            const lat = Number(pos.coords.latitude.toFixed(6));
            const lng = Number(pos.coords.longitude.toFixed(6));
            const accuracy = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : 0;
            loc = {
              lat,
              lng,
              accuracy,
              url: "https://www.google.com/maps?q=" + lat + "," + lng
            };
            syncUI();
            setMsg("Exact pin ready — it will be included with your booking.");
            if (window.KV_TRACK) window.KV_TRACK("location_shared", { accuracy });
          },
          err => {
            btn.disabled = false;
            btn.textContent = origText;
            let text = "Could not get your location. Please type your area/address manually.";
            if (err && err.code === 1) {
              text = "Location permission denied. Allow location access in browser settings or type your area manually.";
            } else if (err && err.code === 2) {
              text = "GPS signal unavailable right now. Please type your area/address manually.";
            } else if (err && err.code === 3) {
              text = "Location request timed out. Please try again or enter your area manually.";
            }
            setMsg(text, true);
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
        );
      });
    }

    return {
      getLocation: () => loc,
      reset: () => { loc = null; syncUI(); setMsg(""); }
    };
  }

  return { initPhotos, initLocation };
})();
