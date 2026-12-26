(() => {
  // Booking form: service page se aaye customer ke liye service pehle se chuni ho
  const form = document.getElementById("form"), q = new URLSearchParams(location.search).get("service");
  if (form && q) {
    const map = { "sofa-repair": "Sofa repair", "bed-repair": "Bed repair", "furniture-polishing": "Furniture polishing", "wardrobe-repair": "Wardrobe and cabinet", "chair-repair": "Chair repair", "wooden-furniture-repair": "Wooden furniture repair", "modular-furniture-repair": "Modular furniture repair", "furniture-restoration": "Furniture restoration", "recliner-repair": "Recliner repair", "foam-replacement": "Foam replacement", "office-chair-repair": "Office chair repair" };
    if (map[q]) form.service.value = map[q];
  }
  // Service page: sirf is service ke asli project photos
  const box = document.getElementById("work");
  if (!box || !box.dataset.service || typeof PROJECTS === "undefined") return;
  PROJECTS.filter(p => p.service === box.dataset.service).forEach(p => {
    const card = document.createElement("article"); card.className = "card";
    [[p.before, "before"], [p.after, "after"]].forEach(([src, label]) => {
      const i = document.createElement("img"); i.src = "../" + src; i.alt = p.title + ", " + label; i.loading = "lazy"; i.style.width = "100%"; card.append(i);
    });
    const h = document.createElement("h3"); h.textContent = p.title; card.append(h);
    box.querySelector(".grid").append(card); box.hidden = false;
  });
})();
