// Specular sheen: every .glass surface gets --mx/--my (cursor position relative to itself).
document.addEventListener("pointermove", (e) => {
  for (const el of document.querySelectorAll(".glass")) {
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left - 200 || e.clientX > r.right + 200 || e.clientY < r.top - 200 || e.clientY > r.bottom + 200) continue;
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }
}, { passive: true });
