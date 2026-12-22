/* PDF·MIX — anteprima del PDF finale e compressione delle foto */
let previewToken = 0,
  previewDoc = null;
function saveBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function closePreview() {
  previewToken++;
  preview = null;
  if (previewDoc) {
    previewDoc.destroy().catch(() => {});
    previewDoc = null;
  }
  $("#pv").classList.add("hide");
  clearPreview();
}
window.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("#pv").classList.contains("hide")) closePreview();
});
/* ---- anteprima, con scelta del peso (compressione delle immagini JPEG dentro il PDF) ---- */
const compression = { level: "none" };
let preview = null;
const formatSize = n =>
  n < 1048576
    ? Math.max(1, Math.round(n / 1024)) + " KB"
    : (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(".", ",") + " MB";
async function compressPdf(bytes, level) {
  const lim = { hi: [2400, 0.85], mid: [1600, 0.7], lo: [1100, 0.55] }[level];
  if (!lim) return { bytes, n: 0 };
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber } = PDFLib,
    L = await PDFDocument.load(bytes, { updateMetadata: false });
  const N = k => PDFName.of(k);
  let n = 0;
  for (const [ref, obj] of L.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(N("Subtype")) !== N("Image") || d.get(N("Filter")) !== N("DCTDecode") || d.get(N("Decode"))) continue;
    const cs = d.get(N("ColorSpace"));
    if (cs !== N("DeviceRGB") && cs !== N("DeviceGray")) continue;
    try {
      const w = d.get(N("Width")).asNumber(),
        h = d.get(N("Height")).asNumber(),
        k = Math.min(1, lim[0] / Math.max(w, h));
      const bm = await createImageBitmap(new Blob([obj.contents], { type: "image/jpeg" }));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
      bm.close && bm.close();
      const nb = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", lim[1]))).arrayBuffer());
      const cw = c.width,
        ch = c.height;
      c.width = c.height = 0;
      if (nb.length >= obj.contents.length * 0.95) continue;
      d.set(N("Width"), PDFNumber.of(cw));
      d.set(N("Height"), PDFNumber.of(ch));
      d.set(N("ColorSpace"), N("DeviceRGB"));
      d.set(N("BitsPerComponent"), PDFNumber.of(8));
      L.context.assign(ref, PDFRawStream.of(d, nb));
      n++;
    } catch (e) {}
  }
  if (!n) return { bytes, n: 0 };
  const out = await L.save({ useObjectStreams: true });
  return out.length < bytes.length ? { bytes: out, n } : { bytes, n: 0 };
}
function previewInfo() {
  if (!preview) return;
  const o = preview.orig.length,
    c = preview.cur.length;
  $("#pinfo").innerHTML =
    `${preview.count} pagin${preview.count === 1 ? "a" : "e"} · ` +
    (c < o ? `${formatSize(o)} → <b>${formatSize(c)}</b> (−${Math.round((1 - c / o) * 100)}%)` : formatSize(o)) +
    (preview.raster ? ` · ${preview.raster} convertite in immagine` : "") +
    (preview.note ? ` · ${preview.note}` : "");
}
async function applyCompression() {
  if (!preview) return;
  const me = preview,
    sel = $("#pq");
  sel.disabled = true;
  me.note = compression.level === "none" ? "" : "comprimo…";
  previewInfo();
  try {
    const r = await compressPdf(me.orig, compression.level);
    if (preview !== me) return;
    me.cur = r.bytes;
    me.note = compression.level !== "none" && !r.n ? "nessuna foto da alleggerire" : "";
  } catch (e) {
    if (preview !== me) return;
    me.cur = me.orig;
    me.note = "compressione non riuscita";
  }
  sel.disabled = false;
  previewInfo();
  renderPreview();
}
/* L'anteprima disegna solo le pagine vicine a quelle che si vedono e libera le altre:
   con centinaia di pagine, tenerle tutte in memoria bloccherebbe il telefono.
   Un <canvas> con le misure giuste ma mai disegnato occupa il suo posto senza consumare memoria. */
let previewObserver = null,
  previewBusy = false;
const previewQueue = new Set();
const emptyCanvas = (w, h) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
const swapCanvas = (f, c) => {
  const old = f.querySelector("canvas");
  old.replaceWith(c);
  if (f.dataset.on) old.width = old.height = 0;
};
function clearPreview() {
  if (previewObserver) previewObserver.disconnect();
  previewObserver = null;
  previewQueue.clear();
  $("#pbody")
    .querySelectorAll("canvas")
    .forEach(c => {
      c.width = c.height = 0;
    });
  $("#pbody").innerHTML = "";
}
async function runPreviewQueue() {
  if (previewBusy) return;
  previewBusy = true;
  try {
    while (previewQueue.size && previewDoc) {
      const tok = previewToken,
        f = previewQueue.values().next().value;
      previewQueue.delete(f);
      if (!f.isConnected) continue;
      const big = f.classList.contains("big"),
        w = big
          ? Math.min(2400, Math.min(1100, $("#pbody").clientWidth) * Math.min(2, devicePixelRatio || 1))
          : previewPixels();
      try {
        const pg = await previewDoc.getPage(+f.dataset.n),
          v0 = pg.getViewport({ scale: 1 }),
          v = pg.getViewport({ scale: Math.min(big ? 8 : 4, w / v0.width) }),
          c = emptyCanvas(v.width, v.height);
        await pg.render({ canvasContext: c.getContext("2d"), viewport: v }).promise;
        pg.cleanup();
        if (tok === previewToken && f.isConnected && !f.dataset.far) {
          swapCanvas(f, c);
          f.dataset.on = 1;
        } else c.width = c.height = 0;
      } catch (e) {}
    }
  } finally {
    previewBusy = false;
  }
}
async function renderPreview() {
  const tok = ++previewToken,
    body = $("#pbody");
  clearPreview();
  preview.rw = previewWidth();
  if (previewDoc) {
    previewDoc.destroy().catch(() => {});
    previewDoc = null;
  }
  try {
    const doc = await pdfOpen(preview.cur.slice());
    if (tok !== previewToken) {
      doc.destroy().catch(() => {});
      return;
    }
    previewDoc = doc;
    previewObserver = new IntersectionObserver(
      es => {
        for (const e of es) {
          const f = e.target;
          if (e.isIntersecting) {
            delete f.dataset.far;
            if (!f.dataset.on) previewQueue.add(f);
          } else {
            f.dataset.far = 1;
            previewQueue.delete(f);
            if (f.dataset.on) {
              const c = f.querySelector("canvas");
              swapCanvas(f, emptyCanvas(c.width, c.height));
              delete f.dataset.on;
            }
          }
        }
        runPreviewQueue();
      },
      { root: body, rootMargin: "900px 0px" }
    );
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      if (tok !== previewToken) return;
      const v0 = pg.getViewport({ scale: 1 }),
        k = previewPixels() / v0.width,
        f = document.createElement("figure"),
        cap = document.createElement("figcaption");
      cap.textContent = "pag. " + i;
      f.dataset.n = i;
      f.append(emptyCanvas(v0.width * k, v0.height * k), cap);
      body.append(f);
      previewObserver.observe(f);
    }
  } catch (e) {
    if (tok === previewToken) body.textContent = "Anteprima non disponibile, ma il PDF è pronto: puoi scaricarlo.";
  }
}
async function showPreview(bytes, name, count, raster, title) {
  const pv = $("#pv");
  $("#ptitle").textContent = title || "Anteprima del PDF finale";
  preview = { orig: bytes, cur: bytes, name, count, raster, note: "" };
  pv.classList.remove("hide");
  $("#pq").value = compression.level;
  $("#pvz").value = previewWidth();
  previewInfo();
  $("#pback").onclick = closePreview;
  pv.onclick = e => {
    if (e.target === pv) closePreview();
  };
  $("#pok").onclick = () => {
    if (!preview) return;
    saveBytes(preview.cur, preview.name);
    closePreview();
    toast("Fatto! PDF pronto ✦");
  };
  preview.ready = compression.level !== "none" ? applyCompression() : Promise.resolve();
  if (compression.level === "none") renderPreview();
  await preview.ready;
}
$("#pq").onchange = e => {
  compression.level = e.target.value;
  if (preview) preview.ready = applyCompression();
};
/* testo breve per un elenco di posizioni (0-based): [0,1,2,6] → "1-3_7" */
function rangeTag(ix) {
  const r = [];
  for (let k = 0; k < ix.length; ) {
    let j = k;
    while (j + 1 < ix.length && ix[j + 1] === ix[j] + 1) j++;
    r.push(j > k ? `${ix[k] + 1}-${ix[j] + 1}` : `${ix[k] + 1}`);
    k = j + 1;
  }
  const t = r.join("_");
  return t.length > 40 ? t.slice(0, 40) + "…" : t;
}
