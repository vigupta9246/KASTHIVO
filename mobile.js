(() => {
  const root = document.currentScript.getAttribute("src").replace("mobile.js", "");
  const nav = document.querySelector("header nav");
  if (nav) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "menu"; b.textContent = "Menu";
    b.setAttribute("aria-expanded", "false");
    const set = open => { nav.classList.toggle("open", open); b.setAttribute("aria-expanded", open); b.textContent = open ? "Close" : "Menu"; };
    b.onclick = () => set(!nav.classList.contains("open"));
    nav.prepend(b);
    nav.addEventListener("click", e => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") set(false); });
  }
  const book = document.getElementById("book");
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.innerHTML = '<a href="tel:+917031245975">Call</a><a href="https://wa.me/917031245975">WhatsApp</a><a href="' + (book && book.tagName === "SECTION" ? "" : root + "index.html") + '#book">Book repair</a>';
  document.body.append(bar);
  if (book) new IntersectionObserver(([x]) => bar.hidden = x.isIntersecting).observe(book);
})();
