/* PDF·MIX — miniature e griglia delle pagine, Indietro/Avanti, azioni e selezione */
/* coda delle miniature: più worker in parallelo (uno per core, max 3), prima quelle visibili */
/* sul telefono al massimo 2 miniature alla volta: il disegno avviene anche sulla pagina e non deve rubare fluidità */
const isPhoneNow = () => document.documentElement.classList.contains("ui-phone");
const THUMB_WORKERS = Math.max(
    1,
    Math.min(matchMedia("(max-width:700px)").matches ? 2 : 3, navigator.hardwareConcurrency || 2)
  ),
  thumbQueue = [],
  thumbSlots = [];
function thumbWorker(k) {
  if (k === 0) return pdfWorker;
  if (!thumbSlots[k]) thumbSlots[k] = {};
  if (thumbSlots[k].w === undefined) {
    try {
      thumbSlots[k].w = new pdfjsLib.PDFWorker();
    } catch (e) {
      thumbSlots[k].w = null;
    }
  }
  return thumbSlots[k].w;
}
function srcDoc(src, k) {
  const S = sources[src];
  if (k === 0 || !S.buf) return Promise.resolve(S.doc);
  S.tdocs = S.tdocs || [];
  if (!S.tdocs[k]) {
    const w = thumbWorker(k);
    S.tdocs[k] = w
      ? pdfjsLib
          .getDocument({
            data: new Uint8Array(S.buf.slice(0)),
            isEvalSupported: false,
            worker: w,
            password: S.pw || undefined
          })
          .promise.catch(() => S.doc)
      : Promise.resolve(S.doc);
  }
  return S.tdocs[k];
}
function queueThumbs(doc, ps) {
  for (const p of ps) thumbQueue.push(p);
  runThumbQueue();
}
function nextThumb(k) {
  const H = innerHeight,
    Wd = innerWidth,
    vis = new Set();
  for (const el of document.querySelectorAll("#grid .pg")) {
    const r = el.getBoundingClientRect();
    if (r.bottom > -150 && r.top < H + 300 && r.right > -150 && r.left < Wd + 300) vis.add(+el.dataset.id);
  }
  const ok = p => k === 0 || sources[p.src].buf.byteLength < 80e6;
  let i = thumbQueue.findIndex(p => ok(p) && vis.has(p.id));
  if (i < 0) i = thumbQueue.findIndex(ok);
  return i;
}
function runThumbQueue() {
  for (let k = 0; k < THUMB_WORKERS; k++) {
    thumbSlots[k] = thumbSlots[k] || {};
    while (!thumbSlots[k].busy && thumbQueue.length) {
      const i = nextThumb(k);
      if (i < 0) break;
      const [p] = thumbQueue.splice(i, 1),
        key = p.src + ":" + p.n;
      if (thumbs[key]) continue;
      thumbs[key] = { w: 0, h: 0 };
      thumbSlots[k].busy = 1;
      srcDoc(p.src, k)
        .then(d => thumb(d || sources[p.src].doc, p))
        .finally(() => {
          thumbSlots[k].busy = 0;
          setTimeout(runThumbQueue, isPhoneNow() ? 24 : 0);
        });
    }
  }
  /* finite le miniature, le copie extra dei PDF nei worker non servono più: libera memoria */
  if (!thumbQueue.length && thumbSlots.every(x => !x || !x.busy))
    for (const S of sources) {
      if (!S.tdocs) continue;
      for (const d of S.tdocs.slice(1))
        d &&
          d.then(x => {
            if (x && x !== S.doc) x.destroy().catch(() => {});
          });
      S.tdocs = null;
    }
}
let thumbScrollTimer;
addEventListener(
  "scroll",
  () => {
    clearTimeout(thumbScrollTimer);
    thumbScrollTimer = setTimeout(runThumbQueue, 80);
  },
  { passive: true }
);
async function thumb(doc, p) {
  try {
    const pg = await doc.getPage(p.n),
      v0 = pg.getViewport({ scale: 1 }),
      sc = Math.min(300 / v0.width, 380 / v0.height),
      v = pg.getViewport({ scale: sc });
    const c = document.createElement("canvas");
    c.width = v.width;
    c.height = v.height;
    await pg.render({ canvasContext: c.getContext("2d"), viewport: v }).promise;
    pg.cleanup(); /* libera le immagini decodificate */
    const bl = await new Promise(r => c.toBlob(r, "image/jpeg", 0.8));
    thumbs[p.src + ":" + p.n] = {
      img: bl ? URL.createObjectURL(bl) : c.toDataURL("image/jpeg", 0.8),
      w: c.width,
      h: c.height
    };
    c.width = c.height = 0;
  } catch (e) {
    thumbs[p.src + ":" + p.n] = { w: 210, h: 297 };
  }
  for (const q of pages) {
    if (q.blank || q.src !== p.src || q.n !== p.n) continue;
    const th = document.querySelector(`.pg[data-id="${q.id}"] .th`);
    if (th && th.firstElementChild) th.firstElementChild.outerHTML = thumbHTML(q);
  }
}
/* pagina bianca: stesse misure (e orientamento) della pagina vera più vicina, altrimenti A4 */
function blankSize(pi) {
  let best = null,
    bd = 1e9;
  pages.forEach((q, k) => {
    if (q.blank || !sources[q.src] || !sources[q.src].lib) return;
    const d = Math.abs(k - pi) * 2 + (k > pi ? 1 : 0);
    if (d < bd) {
      bd = d;
      best = q;
    }
  });
  if (!best) return [595, 842];
  try {
    const lp = sources[best.src].lib.getPage(best.n - 1),
      cb = lp.getCropBox(),
      r = (((lp.getRotation().angle + best.rot) % 360) + 360) % 360;
    return r % 180 ? [cb.height, cb.width] : [cb.width, cb.height];
  } catch (e) {
    return [595, 842];
  }
}
function thumbHTML(p) {
  const t = p.blank ? (z => ({ w: z[0], h: z[1] }))(blankSize(pages.indexOf(p))) : thumbs[p.src + ":" + p.n] || {},
    w = t.w || 210,
    h = t.h || 297,
    q = p.rot % 180 !== 0,
    s = Math.min(THUMB_W / (q ? h : w), THUMB_H / (q ? w : h));
  const st = `width:${((w * s) / THUMB_W) * 100}%;height:${((h * s) / THUMB_H) * 100}%;left:${((THUMB_W - w * s) / 2 / THUMB_W) * 100}%;top:${((THUMB_H - h * s) / 2 / THUMB_H) * 100}%;transform:rotate(${p.rot}deg)`;
  return p.blank
    ? `<div class="bl" style="${st}">vuota</div>`
    : t.img
      ? `<img src="${t.img}" alt="" draggable="false" decoding="async" style="${st}">`
      : `<div class="bl" style="${st}">…</div>`;
}
function card(p, i) {
  return `<div class="pg sk${selection.has(p.id) ? " sel" : ""}" draggable="true" data-id="${p.id}"><span class="n">${i + 1}</span><span class="ck" aria-hidden="true">✓</span>${hasWatermark(i) ? '<span class="wmk" title="Filigrana su questa pagina">◈</span>' : ""}<div class="th">${thumbHTML(p)}${hasSignature(p) ? '<span class="sgk" title="Firma su questa pagina">✍</span>' : ""}${(redactions.get(p.id) || []).length ? '<span class="rdk" title="Pagina con parti oscurate">▮</span>' : ""}${p.lite ? `<span class="ltk" title="Pagina alleggerita: ${LITE_LEVELS[p.lite].t}${p.gray ? ", in grigio" : ""}">🪶</span>` : ""}${textBoxes.some(t => t.pid === p.id) ? '<span class="tbk" title="Testo aggiunto su questa pagina">T</span>' : ""}</div><div class="src">${p.blank ? "pagina bianca" : escapeHtml(sources[p.src].name) + " · p." + p.n}</div><div class="act"><button data-a="l" title="Sposta indietro" aria-label="Sposta indietro">◀</button><button data-a="ccw" title="Ruota a sinistra" aria-label="Ruota a sinistra">↺</button><button data-a="cw" title="Ruota a destra" aria-label="Ruota a destra">↻</button><button data-a="dup" title="Duplica" aria-label="Duplica">⧉</button><button data-a="del" title="Elimina" aria-label="Elimina">✕</button><button data-a="r" title="Sposta avanti" aria-label="Sposta avanti">▶</button></div></div>`;
}
function render() {
  autosaveSoon();
  document.documentElement.classList.toggle("has-pages", pages.length > 0);
  const has = pages.length > 0;
  $("#drop").classList.toggle("hide", has);
  $("#work").classList.toggle("hide", !(has || undoSteps.length || redoSteps.length));
  $("#undo").disabled = !undoSteps.length;
  $("#redo").disabled = !redoSteps.length;
  $("#merge").disabled = !has;
  $("#merge").classList.toggle("pulse", has);
  $("#undo").classList.toggle("pulse", hintUndo && undoSteps.length > 0);
  $("#drop [data-pick]").classList.toggle("pulse", !hintUndo);
  $("#grpbtn").classList.toggle("pulse", pages.length > 30 && !rowDef && !grpSeen);
  fit();
  const gr = $("#grid"),
    sc = [...gr.querySelectorAll(".car")].map(c => c.scrollLeft),
    fl = flipBefore(gr);
  if (rowDef) {
    let at = 0;
    gr.className = "rows";
    gr.innerHTML = sizes
      .map((n, r) => {
        const h = `<section class="row" data-r="${r}"><div class="rh"><b>Riga ${r + 1}</b><span>pag. ${at + 1}–${at + n}</span><span class="sp"></span><button class="chip st" data-rs="-1" aria-label="Meno pagine in questa riga"${n < 2 ? " disabled" : ""}>−</button><b class="rc">${n}</b><button class="chip st" data-rs="1" aria-label="Più pagine in questa riga"${r >= sizes.length - 1 ? " disabled" : ""}>+</button></div><div class="car">${pages
          .slice(at, at + n)
          .map((p, k) => card(p, at + k))
          .join("")}</div></section>`;
        at += n;
        return h;
      })
      .join("");
    gr.querySelectorAll(".car").forEach((c, k) => {
      c.scrollLeft = sc[k] || 0;
    });
  } else {
    gr.className = "";
    gr.innerHTML = pages.map(card).join("");
  }
  syncSelection();
  flipAfter(gr, fl);
  $("#hint").textContent = isPhone()
    ? rowDef
      ? "Scorri ogni riga di lato. Tocca una pagina per le azioni, tienila premuta per spostarla."
      : "Tocca una pagina per ruotarla, duplicarla, spostarla… Tienila premuta per trascinarla. ↶ rimedia a tutto."
    : rowDef
      ? "Scorri ogni riga di lato come un carosello. Con − e + scegli quante pagine stanno in quella riga. " +
        (TOUCH ? "Tieni premuta una pagina e trascinala per riordinare." : "Trascina per riordinare.")
      : (TOUCH
          ? "Tieni premuta una pagina e trascinala per cambiare l’ordine"
          : "Trascina le pagine per cambiare l’ordine") +
        " (o usa ◀ ▶). ↺ ↻ ruota · ⧉ duplica · ✕ elimina. Hai sbagliato? ↶ Indietro rimedia a tutto.";
}
/* ---- animazione degli spostamenti: ogni pagina scivola dal vecchio al nuovo posto;
   quella spostata si illumina e mostra «1 → 5» per un paio di secondi ---- */
let movedIds = null,
  lastOrder = new Map();
function flipBefore(gr) {
  const r = new Map();
  if (matchMedia("(prefers-reduced-motion:reduce)").matches) return r;
  gr.querySelectorAll(".pg[data-id]").forEach(c => {
    const b = c.getBoundingClientRect();
    if (b.bottom > -200 && b.top < innerHeight + 200) r.set(+c.dataset.id, b);
  });
  return r;
}
function flipAfter(gr, before) {
  const prev = lastOrder,
    mv = movedIds;
  movedIds = null;
  lastOrder = new Map(pages.map((p, i) => [p.id, i]));
  if (!before.size) return;
  let n = 0;
  gr.querySelectorAll(".pg[data-id]").forEach(c => {
    const id = +c.dataset.id,
      a = before.get(id);
    if (!a) return;
    const b = c.getBoundingClientRect(),
      dx = a.left - b.left,
      dy = a.top - b.top;
    const big = mv && mv.has(id);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      if (++n > 80 && !big) return;
      try {
        c.animate(
          [
            { transform: `translate(${dx}px,${dy}px)` + (big ? " scale(1.06)" : ""), zIndex: big ? 5 : 1 },
            { transform: "none", zIndex: big ? 5 : 1 }
          ],
          { duration: big ? 480 : 320, easing: "cubic-bezier(.2,.8,.2,1)" }
        );
      } catch (e) {}
    }
    if (big && prev.has(id) && prev.get(id) !== lastOrder.get(id)) {
      c.classList.add("moved");
      {
        const r = b;
        /* posizione finale, misurata prima dell'animazione */ if (
          r.top < 0 ||
          r.bottom > innerHeight - (isPhone() ? 110 : 0)
        ) {
          const go = bh => c.isConnected && c.scrollIntoView({ block: "center", behavior: bh });
          setTimeout(() => go(matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"), 120);
          /* le schede fuori schermo hanno un'altezza stimata: un secondo passaggio corregge */ setTimeout(() => {
            const q = c.getBoundingClientRect();
            if (q.top < 0 || q.bottom > innerHeight - (isPhone() ? 100 : 0)) go("smooth");
          }, 900);
        }
      }
      const t = document.createElement("span");
      t.className = "mvk";
      t.textContent = `${prev.get(id) + 1} → ${lastOrder.get(id) + 1}`;
      c.append(t);
      setTimeout(() => {
        c.classList.remove("moved");
        t.remove();
      }, 3000);
    }
  });
}
/* ---- Indietro / Avanti: ogni passo ricorda pagine, righe, oscuramenti, testi, firme e campi dei moduli ---- */
function takeSnapshot() {
  return {
    p: pages.slice(),
    r: sizes.slice(),
    rd: new Map(redactions),
    tb: textBoxes.map(t => ({ ...t })),
    sg: signatures.items.map(i => ({ ...i })),
    fv: new Map([...formValues].map(([k, m]) => [k, new Map(m)]))
  };
}
function restoreSnapshot(h) {
  pages = h.p;
  sizes = h.r;
  textBoxes = h.tb;
  signatures.items = h.sg.filter(i => signatures.list.some(s => s.id === i.sid));
  redactions.clear();
  for (const [k, v] of h.rd) redactions.set(k, v);
  formValues.clear();
  for (const [k, v] of h.fv) formValues.set(k, v);
}
function pushStep(h) {
  undoSteps.push(h);
  if (undoSteps.length > 60) undoSteps.shift();
  redoSteps = [];
  hintUndo = false;
}
function commit() {
  pushStep(takeSnapshot());
}
/* finestre di modifica (Oscura, Testo, Firme, Modulo): tutto quello che si fa lì dentro è un solo passo */
let editFrom = null;
const editKey = h => JSON.stringify([[...h.rd], h.tb, h.sg, [...h.fv].map(([k, m]) => [k, [...m]])]);
function editStart() {
  if (!editFrom) editFrom = takeSnapshot();
}
function editEnd() {
  const h = editFrom;
  editFrom = null;
  if (h && editKey(h) !== editKey(takeSnapshot())) pushStep(h);
}
const MODALS = "#pw,#pr,#lt,#sheet,#lr,#pv,#cf,#tb,#fm,#ex,#dv,#rd,#sp,#pl,#st,#asr".split(",");
const modalOpen = () =>
  MODALS.some(id => {
    const x = $(id);
    return x && !x.classList.contains("hide");
  });
function rowOf(i) {
  let a = 0;
  for (let r = 0; r < sizes.length; r++) {
    a += sizes[r];
    if (i < a) return r;
  }
  return -1;
}
function fit() {
  if (!rowDef) return;
  let sum = 0;
  const out = [];
  for (const n of sizes) {
    if (n <= 0) continue;
    if (sum + n >= pages.length) {
      if (pages.length > sum) out.push(pages.length - sum);
      sum = pages.length;
      break;
    }
    out.push(n);
    sum += n;
  }
  while (sum < pages.length) {
    const n = Math.min(rowDef, pages.length - sum);
    out.push(n);
    sum += n;
  }
  sizes = out;
}
function resize(r, d) {
  if (d > 0) {
    if (r + 1 >= sizes.length) return;
    commit();
    sizes[r]++;
    sizes[r + 1]--;
  } else {
    if (sizes[r] < 2) return;
    commit();
    sizes[r]--;
    if (r + 1 < sizes.length) sizes[r + 1]++;
    else sizes.push(1);
  }
  render();
}
function flick(s) {
  const b = $(s);
  b.classList.remove("pop");
  void b.offsetWidth;
  b.classList.add("pop");
}
function undo() {
  if (!undoSteps.length) return;
  hintUndo = false;
  redoSteps.push(takeSnapshot());
  restoreSnapshot(undoSteps.pop());
  flick("#undo");
  toast("↶ Annullato");
  render();
}
function redo() {
  if (!redoSteps.length) return;
  hintUndo = false;
  undoSteps.push(takeSnapshot());
  restoreSnapshot(redoSteps.pop());
  flick("#redo");
  toast("↷ Ripristinato");
  render();
}
function move(i, j) {
  if (j < 0 || j >= pages.length || i === j) return;
  movedIds = new Set([pages[i].id]);
  const ra = rowDef ? rowOf(i) : -1,
    rb = rowDef ? rowOf(j) : -1;
  commit();
  const [p] = pages.splice(i, 1);
  pages.splice(j, 0, p);
  if (ra >= 0 && rb >= 0 && ra !== rb) {
    sizes[ra]--;
    sizes[rb]++;
  }
  render();
}

function askPageAction(id, a) {
  const i = pages.findIndex(p => p.id === id),
    p = pages[i];
  if (!p) return;
  if ((a === "l" && i === 0) || (a === "r" && i === pages.length - 1)) return;
  const n = i + 1,
    w = `la pagina ${n} (${p.blank ? "bianca" : sources[p.src].name + " · p." + p.n})`;
  const T = {
    cw: `Ruota ${w} di 90° a destra`,
    ccw: `Ruota ${w} di 90° a sinistra`,
    del: `Elimina ${w}`,
    dup: `Duplica ${w}: ne verrà creata una copia subito dopo`,
    l: `Sposta ${w} indietro, dalla posizione ${n} alla ${n - 1}`,
    r: `Sposta ${w} avanti, dalla posizione ${n} alla ${n + 1}`
  };
  guard(T[a], () => pageAction(id, a));
}
/* copia di una pagina: porta con sé oscuramenti, testi e firme (senza, i dati coperti tornerebbero visibili nella copia) */
function clonePage(p) {
  const q = { ...p, id: ++lastUid };
  if (redactions.has(p.id))
    redactions.set(
      q.id,
      redactions.get(p.id).map(r => ({ ...r }))
    );
  for (const t of textBoxes.filter(t => t.pid === p.id)) textBoxes.push({ ...t, id: ++textBoxUid, pid: q.id });
  for (const i of signatures.items.filter(i => i.pid === p.id))
    signatures.items.push({ ...i, id: "i" + ++lastUid, pid: q.id });
  return q;
}
function pageAction(id, a) {
  const i = pages.findIndex(p => p.id === id),
    p = pages[i];
  if (!p) return;
  if (a === "l") return move(i, i - 1);
  if (a === "r") return move(i, i + 1);
  const r = rowDef ? rowOf(i) : -1;
  commit();
  if (a === "cw") pages[i] = { ...p, rot: (p.rot + 90) % 360 };
  else if (a === "ccw") pages[i] = { ...p, rot: (p.rot + 270) % 360 };
  else if (a === "del") {
    pages.splice(i, 1);
    if (r >= 0) sizes[r]--;
  } else if (a === "dup") {
    pages.splice(i + 1, 0, clonePage(p));
    if (r >= 0) sizes[r]++;
  }
  render();
}
$("#grid").addEventListener("click", e => {
  const rs = e.target.closest("[data-rs]");
  if (rs && !rs.disabled) {
    const r = +rs.closest(".row").dataset.r,
      d = +rs.dataset.rs,
      n = sizes[r];
    return guard(
      `Riga ${r + 1}: da ${n} a ${n + d} pagine (${d > 0 ? "prende la prima pagina della riga successiva" : "passa l’ultima pagina alla riga successiva"})`,
      () => resize(r, d)
    );
  }
  const b = e.target.closest("button[data-a]"),
    c = e.target.closest(".pg");
  if (b && c) askPageAction(+c.dataset.id, b.dataset.a);
});
/* ---- selezione multipla ---- */
function syncSelection() {
  for (const id of [...selection]) if (!pages.some(p => p.id === id)) selection.delete(id);
  const n = selection.size,
    show = pages.length > 0 && (selMode || n > 0);
  $("#selbar").classList.toggle("hide", !show);
  $("#grid").classList.toggle("selm", show);
  document.documentElement.classList.toggle("sel-on", show);
  $("#selbtn").classList.toggle("on", selMode);
  $("#selbtn").setAttribute("aria-pressed", String(selMode));
  $("#selcount").textContent = n
    ? `${n} selezionat${n === 1 ? "a" : "e"}`
    : TOUCH
      ? "Tocca le pagine da selezionare"
      : "Clicca le pagine da selezionare";
  document.querySelectorAll("#selbar [data-b]").forEach(b => (b.disabled = !n));
  document.querySelectorAll("#grid .pg").forEach(c => {
    const on = selection.has(+c.dataset.id);
    c.classList.toggle("sel", on);
    c.setAttribute("aria-selected", String(on));
  });
}
const selectedIndexes = () => pages.map((p, i) => (selection.has(p.id) ? i : -1)).filter(i => i >= 0);
function pickPage(e, c) {
  const id = +c.dataset.id;
  if (e.shiftKey && selAnchor !== null && selection.size) {
    const a = pages.findIndex(p => p.id === selAnchor),
      b = pages.findIndex(p => p.id === id);
    if (a >= 0 && b >= 0) {
      if (!(e.ctrlKey || e.metaKey)) selection.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) selection.add(pages[i].id);
    }
  } else if (selMode || e.ctrlKey || e.metaKey || (TOUCH && selection.size)) {
    selection.has(id) ? selection.delete(id) : selection.add(id);
    selAnchor = id;
  } else {
    const only = selection.size === 1 && selection.has(id);
    selection.clear();
    if (!only) {
      selection.add(id);
      selAnchor = id;
    }
  }
  syncSelection();
}
$("#grid").addEventListener("click", e => {
  if (e.target.closest("button,input")) return;
  const c = e.target.closest(".pg");
  if (c && Date.now() - touchDropTime < 500) return;
  if (c && isPhone() && !selMode && !selection.size) return pageSheet(+c.dataset.id);
  if (c) return pickPage(e, c);
  if (!selMode && selection.size && e.target === e.currentTarget) {
    selection.clear();
    syncSelection();
  }
});
function selectRange(str) {
  const st = rangeSet(String(str), pages.length);
  selection.clear();
  st.forEach(i => selection.add(pages[i].id));
  syncSelection();
  return st.size;
}
function askBulkAction(a) {
  const ix = selectedIndexes();
  if (!ix.length) return;
  const n = ix.length,
    l = ix.map(i => i + 1).join(", "),
    w = n === 1 ? `la pagina ${l}` : `${n} pagine (${l.length > 40 ? l.slice(0, 40) + "…" : l})`;
  if (a === "img") return openImageExport();
  if (a === "read") return PdfReader.open({ idx: ix });
  if (a === "lite") return openLite(ix.map(i => pages[i].id));
  if (a === "ext")
    return guard(`Estrai ${w} in un nuovo PDF e apri l’anteprima (le pagine restano anche qui)`, () =>
      doMerge({ idx: ix })
    );
  const T = {
    cw: `Ruota ${w} di 90° a destra`,
    ccw: `Ruota ${w} di 90° a sinistra`,
    dup: `Duplica ${w}`,
    first: `Sposta ${w} all’inizio`,
    last: `Sposta ${w} in fondo`,
    del: `Elimina ${w}`
  };
  guard(T[a], () => bulkAction(a));
}
function bulkAction(a) {
  const ids = new Set(selectedIndexes().map(i => pages[i].id)),
    n = ids.size;
  if (!n) return;
  commit();
  if (a === "cw" || a === "ccw") {
    const d = a === "cw" ? 90 : 270;
    pages = pages.map(p => (ids.has(p.id) ? { ...p, rot: (p.rot + d) % 360 } : p));
  } else if (a === "del") {
    pages = pages.filter(p => !ids.has(p.id));
    selection.clear();
    hintUndo = true;
  } else if (a === "dup") {
    const out = [];
    for (const p of pages) {
      out.push(p);
      if (ids.has(p.id)) out.push(clonePage(p));
    }
    pages = out;
  } else if (a === "first" || a === "last") {
    movedIds = new Set(ids);
    const s = pages.filter(p => ids.has(p.id)),
      o = pages.filter(p => !ids.has(p.id));
    pages = a === "first" ? [...s, ...o] : [...o, ...s];
  }
  render();
  const m = n === 1 ? "1 pagina" : n + " pagine";
  toast(
    {
      cw: `↻ Ruotate ${m}`,
      ccw: `↺ Ruotate ${m}`,
      dup: `⧉ Duplicate ${m}`,
      first: `⇤ ${m} all’inizio`,
      last: `⇥ ${m} in fondo`,
      del: `✕ Eliminate ${m}. ↶ Indietro per recuperarle`
    }[a]
  );
}
$("#selbar").addEventListener("click", e => {
  const b = e.target.closest("[data-b]");
  if (b && !b.disabled) askBulkAction(b.dataset.b);
});
$("#selbtn").onclick = () => {
  selMode = !selMode;
  if (!selMode) selection.clear();
  syncSelection();
};
$("#selAll").onclick = () => {
  pages.forEach(p => selection.add(p.id));
  syncSelection();
};
$("#selNone").onclick = () => {
  selection.clear();
  syncSelection();
};
const selectTypedRange = () => {
  const v = $("#selRange").value.trim();
  if (!v) return;
  const k = selectRange(v);
  if (!k) toast("Nessuna pagina corrisponde a «" + v + "»");
};
$("#selGo").onclick = selectTypedRange;
$("#selRange").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    selectTypedRange();
  }
});
window.addEventListener("keydown", e => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || !pages.length) return;
  if (modalOpen()) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "a") {
    e.preventDefault();
    pages.forEach(p => selection.add(p.id));
    syncSelection();
  } else if (e.key === "Escape" && (selection.size || selMode)) {
    selection.clear();
    selMode = false;
    syncSelection();
  } else if ((e.key === "Delete" || e.key === "Backspace") && selection.size) {
    e.preventDefault();
    askBulkAction("del");
  }
});
$("#grpbtn").onclick = () => {
  const pn = $("#grp");
  pn.classList.toggle("hide");
  $("#grpbtn").setAttribute("aria-expanded", String(!pn.classList.contains("hide")));
  grpSeen = true;
  render();
};
$("#grp").addEventListener("click", e => {
  const c = e.target.closest("[data-c]");
  if (!c) return;
  const v = +c.dataset.c;
  guard(v ? `Raggruppa le pagine in righe da ${v}` : "Torna alla vista a griglia", () => {
    rowDef = v;
    sizes = [];
    document.querySelectorAll("#grp [data-c]").forEach(x => x.classList.toggle("on", x === c));
    render();
  });
});
