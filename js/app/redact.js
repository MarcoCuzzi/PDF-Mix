/* PDF·MIX — «Oscura»: rettangoli neri */
/* ---- oscuramento: rettangoli neri per pagina, in frazioni della pagina come si vede ---- */
let redactIndex = 0,
  redactToken = 0,
  redactTask = null,
  redactDrawing = null;
function openRedact() {
  if (!pages.length) return;
  const ix = selectedIndexes().filter(i => !pages[i].blank),
    first = pages.findIndex(p => !p.blank);
  if (first < 0) {
    toast("Non ci sono pagine da oscurare");
    return;
  }
  redactIndex = ix.length ? ix[0] : first;
  editStart();
  $("#rd").classList.remove("hide");
  showRedactPage();
}
function closeRedact() {
  redactToken++;
  editEnd();
  $("#rd").classList.add("hide");
  render();
}
function stepRedact(d) {
  let i = redactIndex;
  do {
    i += d;
  } while (i >= 0 && i < pages.length && pages[i].blank);
  if (i >= 0 && i < pages.length) {
    redactIndex = i;
    showRedactPage();
  }
}
/* ogni rettangolo ricorda la rotazione che aveva la pagina quando è stato disegnato (r.o):
   qui si riporta alla rotazione di adesso, così copre sempre lo stesso punto del foglio */
function redactRects(p) {
  return (redactions.get(p.id) || []).map(r => {
    let { x, y, w, h } = r;
    for (let k = ((((p.rot - (r.o ?? p.rot)) % 360) + 360) % 360) / 90; k > 0; k--) [x, y, w, h] = [1 - y - h, x, h, w];
    return { x, y, w, h };
  });
}
function drawRedactBoxes() {
  const p = pages[redactIndex],
    rr = p ? redactRects(p) : [];
  $("#rdov").innerHTML = rr
    .map(
      (r, k) =>
        `<div class="rr" style="left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%"><button data-k="${k}" aria-label="Togli questo rettangolo">✕</button></div>`
    )
    .join("");
  $("#rdCnt").textContent = rr.length ? `${rr.length} rettangol${rr.length === 1 ? "o" : "i"} su questa pagina` : "";
}
async function showRedactPage() {
  const tok = ++redactToken,
    p = pages[redactIndex];
  if (!p) return;
  if (redactTask) {
    try {
      redactTask.cancel();
    } catch (e) {}
    redactTask = null;
  }
  $("#rdNum").textContent = `Pagina ${redactIndex + 1} di ${pages.length}`;
  drawRedactBoxes();
  const cv = $("#rdcv"),
    dpr = Math.min(2, devicePixelRatio || 1),
    cw = $("#rdwrap").clientWidth || 360,
    S = sources[p.src];
  let pg = null,
    vw = 595,
    vh = 842;
  try {
    pg = await S.doc.getPage(p.n);
    const v = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
    vw = v.width;
    vh = v.height;
  } catch (e) {
    pg = null;
  }
  if (tok !== redactToken) return;
  const sc = (cw * dpr) / vw;
  cv.width = Math.round(vw * sc);
  cv.height = Math.round(vh * sc);
  const x = cv.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, cv.width, cv.height);
  if (pg) {
    try {
      redactTask = pg.render({
        canvasContext: x,
        viewport: pg.getViewport({ scale: sc, rotation: (pg.rotate + p.rot) % 360 })
      });
      await redactTask.promise;
    } catch (e) {}
  }
}
const redactPoint = e => {
  const r = $("#rdov").getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
    y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
  };
};
$("#rdov").addEventListener("pointerdown", e => {
  if (e.target.closest("button")) return;
  e.preventDefault();
  const a = redactPoint(e),
    el = document.createElement("div");
  el.className = "rr tmp";
  $("#rdov").appendChild(el);
  redactDrawing = { a, b: a, el };
  $("#rdov").setPointerCapture(e.pointerId);
});
$("#rdov").addEventListener("pointermove", e => {
  if (!redactDrawing) return;
  redactDrawing.b = redactPoint(e);
  const { a, b, el } = redactDrawing;
  Object.assign(el.style, {
    left: Math.min(a.x, b.x) * 100 + "%",
    top: Math.min(a.y, b.y) * 100 + "%",
    width: Math.abs(b.x - a.x) * 100 + "%",
    height: Math.abs(b.y - a.y) * 100 + "%"
  });
});
const endRedactDrawing = e => {
  if (!redactDrawing) return;
  const { a, b } = redactDrawing;
  redactDrawing = null;
  const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) },
    p = pages[redactIndex];
  if (p) r.o = p.rot;
  if (p && r.w > 0.01 && r.h > 0.005) {
    redactions.set(p.id, [...(redactions.get(p.id) || []), r]);
  }
  drawRedactBoxes();
};
$("#rdov").addEventListener("pointerup", endRedactDrawing);
$("#rdov").addEventListener("pointercancel", () => {
  redactDrawing = null;
  drawRedactBoxes();
});
$("#rdov").addEventListener("click", e => {
  const b = e.target.closest("button[data-k]");
  if (!b) return;
  const p = pages[redactIndex],
    rr = [...(redactions.get(p.id) || [])];
  rr.splice(+b.dataset.k, 1);
  rr.length ? redactions.set(p.id, rr) : redactions.delete(p.id);
  drawRedactBoxes();
});
$("#rdUndo").onclick = () => {
  const p = pages[redactIndex],
    rr = [...(redactions.get(p.id) || [])];
  rr.pop();
  rr.length ? redactions.set(p.id, rr) : redactions.delete(p.id);
  drawRedactBoxes();
};
$("#rdClr").onclick = () => {
  redactions.delete(pages[redactIndex].id);
  drawRedactBoxes();
};
$("#rdPrev").onclick = () => stepRedact(-1);
$("#rdNext").onclick = () => stepRedact(1);
$("#rdbtn").onclick = openRedact;
$("#rdx").onclick = closeRedact;
