/* PDF·MIX — creazione del PDF finale */
/* ---- pagine alleggerite: la pagina diventa un'immagine JPEG alla risoluzione scelta.
   Serve per i casi in cui la compressione delle foto non basta: scansioni in altri formati,
   disegni tecnici e mappe con moltissimi vettori, pagine con font molto pesanti. ---- */
const LITE_LEVELS = {
  hi: { dpi: 150, q: 0.8, t: "Leggera", d: "150 dpi · buona anche per stampare" },
  mid: { dpi: 110, q: 0.7, t: "Media", d: "110 dpi · da leggere a schermo e stampe semplici" },
  lo: { dpi: 72, q: 0.55, t: "Forte", d: "72 dpi · solo da guardare a schermo" }
};
/* disegna la pagina p su un canvas: con l'alleggerimento usa la sua risoluzione (ed eventualmente il grigio),
   altrimenti la qualità alta usata per l'oscuramento; rr = rettangoli neri da bruciare */
async function liteCanvas(doc, p, rr, lvKey, grayOpt) {
  const lv = LITE_LEVELS[lvKey || p.lite],
    gray = grayOpt !== undefined ? grayOpt : !!p.gray;
  const pg = await doc.getPage(p.n),
    rot = (pg.rotate + p.rot) % 360,
    v1 = pg.getViewport({ scale: 1, rotation: rot });
  const sc = lv
      ? Math.min(lv.dpi / 72, 3000 / Math.max(v1.width, v1.height))
      : Math.min(2.5, 3000 / Math.max(v1.width, v1.height)),
    v = pg.getViewport({ scale: sc, rotation: rot });
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(v.width));
  c.height = Math.max(1, Math.ceil(v.height));
  const cx = c.getContext("2d");
  cx.fillStyle = "#fff";
  cx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: cx, viewport: v }).promise;
  pg.cleanup();
  if (rr && rr.length) {
    cx.fillStyle = "#000";
    for (const r of rr)
      cx.fillRect(
        Math.floor(r.x * c.width) - 1,
        Math.floor(r.y * c.height) - 1,
        Math.ceil(r.w * c.width) + 2,
        Math.ceil(r.h * c.height) + 2
      );
  }
  if (lv && gray) {
    const d = cx.getImageData(0, 0, c.width, c.height),
      a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const y = (a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29) >> 8;
      a[i] = a[i + 1] = a[i + 2] = y;
    }
    cx.putImageData(d, 0, 0);
  }
  return { c, v1 };
}
/* costruisce un PDF con le pagine del lavoro (tutte, o solo le posizioni in "only") */
/* una costruzione alla volta: filigrana, font e firme incorporate sono condivisi */
let buildQueue = Promise.resolve();
function buildPdf(only, onProg) {
  const r = buildQueue.then(() => buildPdfNow(only, onProg));
  buildQueue = r.catch(() => {});
  return r;
}
async function buildPdfNow(only, onProg) {
  const list = pages.slice(); /* fotografia dell'ordine: le modifiche fatte intanto non toccano questo PDF */
  const { PDFDocument, degrees } = PDFLib,
    out = await PDFDocument.create({ updateMetadata: !outputMeta.clean });
  let raster = 0;
  if (outputMeta.title.trim()) out.setTitle(outputMeta.title.trim());
  if (outputMeta.author.trim()) out.setAuthor(outputMeta.author.trim());
  watermarkImage = null;
  signatures.emb = {};
  if (watermark.on) {
    const c = await watermarkCanvas();
    if (!c) throw new Error("filigrana attiva ma senza testo o immagine");
    const bl = await new Promise(r => c.toBlob(r, "image/png"));
    watermarkImage = { img: await out.embedPng(await bl.arrayBuffer()), w: c.width, h: c.height };
  }
  const tot = only ? only.size : list.length;
  let k = -1;
  labelFont = null;
  textFonts = null;
  const FL = new Map(),
    RL = new Map(),
    fieldTops = new Set();
  try {
    for (const [pi, p] of list.entries()) {
      if (only && !only.has(pi)) continue;
      k++;
      if (onProg) onProg(k + 1, tot);
      if (k % 3 === 2) await new Promise(r => setTimeout(r));
      if (p.blank) {
        const pg = out.addPage(blankSize(pi));
        pg.setRotation(degrees(p.rot));
        await drawWatermark(pg, pi, p.rot);
        await drawSignatures(out, pg, p, p.rot);
        await drawTextBoxes(out, pg, p, p.rot);
        await drawPageLabels(out, pg, k, tot, p.rot);
        continue;
      }
      const rr = redactRects(p);
      if (rr.length || p.lite) {
        /* pagina oscurata o alleggerita: diventa un'immagine (con i rettangoli neri «bruciati» dentro) */
        const S = sources[p.src];
        if (!S.doc) throw new Error("file non leggibile: " + S.name);
        const { c, v1 } = await liteCanvas(await rasterDoc(p.src, FL, RL), p, rr),
          lv = LITE_LEVELS[p.lite] || { q: 0.9 };
        const jb = await new Promise(r => c.toBlob(r, "image/jpeg", lv.q)),
          im = await out.embedJpg(await jb.arrayBuffer());
        c.width = c.height = 0;
        const np = out.addPage([v1.width, v1.height]);
        np.drawImage(im, { x: 0, y: 0, width: v1.width, height: v1.height });
        await drawWatermark(np, pi, 0);
        await drawSignatures(out, np, p, 0);
        await drawTextBoxes(out, np, p, 0);
        await drawPageLabels(out, np, k, tot, 0);
        raster++;
        continue;
      }
      const S = sources[p.src];
      if (S.enc || !S.lib) {
        if (!S.doc) throw new Error("file non leggibile: " + S.name);
        const pg = await S.doc.getPage(p.n),
          v1 = pg.getViewport({ scale: 1 }),
          sc = Math.min(2, 2400 / Math.max(v1.width, v1.height)),
          v = pg.getViewport({ scale: sc });
        const c = document.createElement("canvas");
        c.width = Math.ceil(v.width);
        c.height = Math.ceil(v.height);
        const cx = c.getContext("2d");
        cx.fillStyle = "#fff";
        cx.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: cx, viewport: v }).promise;
        pg.cleanup();
        const jb = await new Promise(r => c.toBlob(r, "image/jpeg", 0.88));
        c.width = c.height = 0;
        const im = await out.embedJpg(await jb.arrayBuffer());
        const np = out.addPage([v1.width, v1.height]);
        np.drawImage(im, { x: 0, y: 0, width: v1.width, height: v1.height });
        np.setRotation(degrees(p.rot));
        await drawWatermark(np, pi, p.rot);
        await drawSignatures(out, np, p, p.rot);
        await drawTextBoxes(out, np, p, p.rot);
        await drawPageLabels(out, np, k, tot, p.rot);
        raster++;
        continue;
      }
      const [cp] = await out.copyPages(await filledLib(p.src, FL), [p.n - 1]);
      if (formOptions.mode === "edit" && S.nf) widgetTops(out, cp, fieldTops);
      const ex = cp.getRotation().angle;
      cp.setRotation(degrees((ex + p.rot) % 360));
      out.addPage(cp);
      await drawWatermark(cp, pi, ex + p.rot);
      await drawSignatures(out, cp, p, ex + p.rot);
      await drawTextBoxes(out, cp, p, ex + p.rot);
      await drawPageLabels(out, cp, k, tot, ex + p.rot);
    }
  } finally {
    for (const d of RL.values()) d.destroy().catch(() => {});
  }
  if (fieldTops.size) {
    try {
      const af = out.catalog.getOrCreateAcroForm();
      for (const r of fieldTops) af.addField(r);
      af.dict.set(PDFLib.PDFName.of("NeedAppearances"), PDFLib.PDFBool.True);
    } catch (e) {}
  }
  const bytes = await out.save({ updateFieldAppearances: false });
  if (!bytes || bytes.length < 200 || !out.getPageCount()) throw new Error("il file risultante è vuoto");
  return { bytes, count: out.getPageCount(), raster };
}
async function doMerge(opt = {}) {
  const btn = $("#merge");
  if (!pages.length) return;
  const only = Array.isArray(opt.idx) ? new Set(opt.idx) : null;
  if (only && !only.size) return;
  btn.disabled = true;
  btn.textContent = "⏳ Un attimo…";
  try {
    const { bytes, count, raster } = await buildPdf(only, (a, b) => {
      if (b > 6) btn.textContent = `⏳ ${a} / ${b}…`;
    });
    let name = baseName();
    if (only) name += "_pagine-" + rangeTag([...only].sort((a, b) => a - b));
    name += ".pdf";
    showPreview(bytes, name, count, raster, only ? "Anteprima delle pagine estratte" : "");
  } catch (e) {
    toast((only ? "Estrazione" : "Unione") + " non riuscita: " + ((e && e.message) || e));
  } finally {
    btn.disabled = false;
    btn.textContent = "⬇ Unisci e scarica";
  }
}
const baseName = () => ($("#fname").value.trim() || "unito").replace(/[\\/:*?"<>|]/g, "_").replace(/\.pdf$/i, "");
$("#merge").onclick = () => {
  const nm = ($("#fname").value.trim() || "unito").replace(/\.pdf$/i, "");
  guard(
    `Unisci ${pages.length} pagine in «${nm}.pdf» e apri l’anteprima${watermark.on ? ` (con filigrana su ${watermarkPages().size} pagine)` : ""}${signatureCount() ? ` · con ${signatureCount()} ${signatureCount() === 1 ? "firma" : "firme"}` : ""}`,
    doMerge
  );
};
