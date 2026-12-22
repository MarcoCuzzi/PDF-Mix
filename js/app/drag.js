/* PDF·MIX — trascinamento con mouse e tocco, scelta dei file, scorciatoie */
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 200);
});
const grid = $("#grid");
grid.addEventListener("dragstart", e => {
  const c = e.target.closest(".pg");
  if (!c) return;
  dragId = +c.dataset.id;
  c.classList.add("drag");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", "x");
});
grid.addEventListener("dragend", () => {
  dragId = null;
  render();
});
grid.addEventListener("dragover", e => {
  if (dragId === null) return;
  e.preventDefault();
  grid.querySelectorAll(".target").forEach(x => x.classList.remove("target"));
  const c = e.target.closest(".pg");
  if (c && +c.dataset.id !== dragId) c.classList.add("target");
});
grid.addEventListener("drop", e => {
  if (dragId === null) return;
  e.preventDefault();
  e.stopPropagation();
  const c = e.target.closest(".pg");
  if (!c) return;
  const from = pages.findIndex(p => p.id === dragId),
    to = pages.findIndex(p => p.id === +c.dataset.id);
  dragId = null;
  if (from < 0 || to < 0 || from === to) return;
  guard(`Sposta la pagina ${from + 1} nella posizione ${to + 1}`, () => move(from, to));
});
/* ---- riordino al tocco: tieni premuta una pagina e trascinala ---- */
const TOUCH = matchMedia("(pointer:coarse)").matches;
let touchDrag = null,
  touchStartTime = 0,
  touchScrollFrame = 0;
let touchDropTime = 0;
function endTouchDrag(drop) {
  if (!touchDrag) return;
  const s = touchDrag;
  touchDrag = null;
  clearTimeout(s.timer);
  cancelAnimationFrame(touchScrollFrame);
  document.removeEventListener("touchmove", onTouchDragMove);
  if (s.on) touchDropTime = Date.now();
  if (s.ghost) s.ghost.remove();
  grid.querySelectorAll(".target,.drag").forEach(x => x.classList.remove("target", "drag"));
  if (!s.on || !drop) return;
  const el = document.elementFromPoint(s.x, s.y),
    c = el && el.closest("#grid .pg");
  if (!c) return;
  const from = pages.findIndex(p => p.id === s.id),
    to = pages.findIndex(p => p.id === +c.dataset.id);
  if (from < 0 || to < 0 || from === to) return;
  guard(`Sposta la pagina ${from + 1} nella posizione ${to + 1}`, () => move(from, to));
}
function touchHover() {
  const el = document.elementFromPoint(touchDrag.x, touchDrag.y),
    c = el && el.closest("#grid .pg");
  touchDrag.car = el && el.closest("#grid .car");
  grid.querySelectorAll(".target").forEach(x => {
    if (x !== c) x.classList.remove("target");
  });
  if (c && +c.dataset.id !== touchDrag.id) c.classList.add("target");
}
function moveTouchGhost() {
  if (touchDrag && touchDrag.ghost)
    touchDrag.ghost.style.transform = `translate(${touchDrag.x - touchDrag.dx}px,${touchDrag.y - touchDrag.dy}px) rotate(-3deg) scale(1.04)`;
}
function touchAutoScroll() {
  if (!touchDrag || !touchDrag.on) return;
  const { x, y } = touchDrag,
    m = 70,
    h = innerHeight;
  if (y < m) scrollBy(0, -Math.ceil((m - y) / 4));
  else if (y > h - m) scrollBy(0, Math.ceil((y - (h - m)) / 4));
  const car = touchDrag.car;
  if (car) {
    const r = car.getBoundingClientRect();
    if (x < r.left + m) car.scrollLeft -= Math.ceil((r.left + m - x) / 4);
    else if (x > r.right - m) car.scrollLeft += Math.ceil((x - (r.right - m)) / 4);
  }
  touchHover();
  touchScrollFrame = requestAnimationFrame(touchAutoScroll);
}
grid.addEventListener(
  "touchstart",
  e => {
    touchStartTime = Date.now();
    if (touchDrag || e.touches.length !== 1) return endTouchDrag(false);
    const c = e.target.closest(".pg");
    if (!c || e.target.closest("button")) return;
    const t = e.touches[0];
    touchDrag = { id: +c.dataset.id, x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, on: false, car: null };
    touchDrag.timer = setTimeout(() => {
      if (!touchDrag) return;
      touchDrag.on = true;
      c.classList.add("drag");
      const r = c.getBoundingClientRect(),
        gh = c.cloneNode(true);
      gh.classList.remove("drag");
      gh.classList.add("tghost");
      gh.style.width = r.width + "px";
      gh.removeAttribute("data-id");
      touchDrag.dx = touchDrag.x0 - r.left;
      touchDrag.dy = touchDrag.y0 - r.top;
      document.body.append(gh);
      touchDrag.ghost = gh;
      moveTouchGhost();
      try {
        navigator.vibrate && navigator.vibrate(15);
      } catch (err) {}
      document.addEventListener("touchmove", onTouchDragMove, { passive: false });
      touchScrollFrame = requestAnimationFrame(touchAutoScroll);
    }, 380);
  },
  { passive: true }
);
/* l'ascoltatore normale è «passivo»: lo scorrimento della pagina non aspetta mai il codice (più fluido sul telefono).
   Solo durante il trascinamento di una pagina se ne aggiunge uno che blocca lo scorrimento. */
grid.addEventListener(
  "touchmove",
  e => {
    if (!touchDrag || touchDrag.on) return;
    const t = e.touches[0];
    touchDrag.x = t.clientX;
    touchDrag.y = t.clientY;
    if (Math.hypot(touchDrag.x - touchDrag.x0, touchDrag.y - touchDrag.y0) > 10) endTouchDrag(false);
  },
  { passive: true }
);
function onTouchDragMove(e) {
  if (!touchDrag || !touchDrag.on) return;
  const t = e.touches[0];
  touchDrag.x = t.clientX;
  touchDrag.y = t.clientY;
  e.preventDefault();
  moveTouchGhost();
}
grid.addEventListener("touchend", () => endTouchDrag(true));
grid.addEventListener("touchcancel", () => endTouchDrag(false));
grid.addEventListener("contextmenu", e => {
  if (Date.now() - touchStartTime < 1500) e.preventDefault();
});
grid.addEventListener(
  "dragstart",
  e => {
    if (Date.now() - touchStartTime < 1500) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  },
  true
);

document.querySelectorAll("[data-pick]").forEach(b => (b.onclick = () => $("#file").click()));
$("#file").onchange = e => {
  const fl = [...e.target.files];
  e.target.value = "";
  if (fl.length) addGuard(fl);
};
["dragenter", "dragover"].forEach(t =>
  window.addEventListener(t, e => {
    if (dragId === null && e.dataTransfer && [...e.dataTransfer.types].includes("Files")) {
      e.preventDefault();
      document.body.classList.add("over");
    }
  })
);
["dragleave", "drop"].forEach(t =>
  window.addEventListener(t, e => {
    if (t === "drop" || !e.relatedTarget) document.body.classList.remove("over");
  })
);
window.addEventListener("drop", e => {
  if (dragId === null && e.dataTransfer && e.dataTransfer.files.length) {
    e.preventDefault();
    addGuard([...e.dataTransfer.files]);
  }
});
$("#blank").onclick = () =>
  guard("Aggiungi una pagina bianca in fondo al documento", () => {
    commit();
    pages.push({ id: ++lastUid, blank: true, rot: 0 });
    render();
  });
$("#clear").onclick = () => {
  if (!pages.length) return;
  guard(`Svuota tutto: verranno rimosse ${pages.length} pagine (potrai recuperarle con Indietro)`, () => {
    commit();
    pages = [];
    sizes = [];
    hintUndo = true;
    render();
    toast("Svuotato. Premi ↶ Indietro per recuperare tutto");
  });
};
$("#undo").onclick = () => guard(`Annulla l’ultima modifica (${undoSteps.length} disponibili)`, undo);
$("#redo").onclick = () => guard("Ripristina la modifica appena annullata", redo);
window.addEventListener("keydown", e => {
  if (!(e.ctrlKey || e.metaKey) || /INPUT|TEXTAREA/.test(document.activeElement.tagName) || modalOpen()) return;
  const k = e.key.toLowerCase();
  if (k === "z" && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if (k === "y" || (k === "z" && e.shiftKey)) {
    e.preventDefault();
    redo();
  }
});
