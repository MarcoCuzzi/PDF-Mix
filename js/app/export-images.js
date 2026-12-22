/* PDF·MIX — esportazione delle pagine come immagini */
/* ---- pagine come immagini JPG/PNG (con filigrana, firme e numeri, come nel PDF finale) ---- */
const imageExport = { which: "sel", fmt: "jpg", dpi: 150 };
const exportIndexes = () =>
  imageExport.which === "sel" && selection.size ? selectedIndexes() : pages.map((_, i) => i);
function syncImageExport() {
  if (!selection.size) imageExport.which = "all";
  document.querySelectorAll("#exw [data-w]").forEach(b => {
    b.classList.toggle("on", b.dataset.w === imageExport.which);
    if (b.dataset.w === "sel") {
      b.disabled = !selection.size;
      b.textContent = `Selezionate (${selection.size})`;
    }
  });
  document.querySelectorAll("#exw [data-w=all]").forEach(b => (b.textContent = `Tutte (${pages.length})`));
  document.querySelectorAll("#exf [data-f]").forEach(b => b.classList.toggle("on", b.dataset.f === imageExport.fmt));
  document.querySelectorAll("#exd [data-d]").forEach(b => b.classList.toggle("on", +b.dataset.d === imageExport.dpi));
  const n = exportIndexes().length;
  $("#exinfo").textContent =
    `${n} immagin${n === 1 ? "e" : "i"} ${imageExport.fmt.toUpperCase()} a ${imageExport.dpi} dpi` +
    (n > 1 ? " in uno zip" : "") +
    (imageExport.fmt === "png" && imageExport.dpi === 300 ? " · i PNG a 300 dpi sono pesanti" : "");
  $("#exok").textContent = n > 1 ? `⬇ Scarica ${n} immagini (zip)` : "⬇ Scarica";
  $("#exok").disabled = !n;
}
function openImageExport() {
  if (!pages.length) return;
  imageExport.which = selection.size ? "sel" : "all";
  $("#ex").classList.remove("hide");
  syncImageExport();
}
function closeImageExport() {
  $("#ex").classList.add("hide");
}
$("#ex").addEventListener("click", e => {
  if (e.target.id === "ex") return closeImageExport();
  const b = e.target.closest("[data-w],[data-f],[data-d]");
  if (!b || b.disabled) return;
  if (b.dataset.w) imageExport.which = b.dataset.w;
  if (b.dataset.f) imageExport.fmt = b.dataset.f;
  if (b.dataset.d) imageExport.dpi = +b.dataset.d;
  syncImageExport();
});
$("#exx").onclick = closeImageExport;
$("#exno").onclick = closeImageExport;
async function runImageExport() {
  const ix = exportIndexes(),
    btn = $("#exok");
  if (!ix.length) return;
  btn.disabled = true;
  const ext = imageExport.fmt === "png" ? "png" : "jpg",
    mime = imageExport.fmt === "png" ? "image/png" : "image/jpeg",
    files = [],
    b = baseName(),
    w = String(pages.length).length;
  let doc = null;
  try {
    btn.textContent = "⏳ Preparo…";
    const { bytes } = await buildPdf(new Set(ix));
    doc = await pdfOpen(bytes.slice());
    for (let k = 1; k <= doc.numPages; k++) {
      btn.textContent = `⏳ ${k} / ${doc.numPages}…`;
      const pg = await doc.getPage(k),
        v0 = pg.getViewport({ scale: 1 }),
        sc = Math.min(imageExport.dpi / 72, 6000 / Math.max(v0.width, v0.height)),
        v = pg.getViewport({ scale: sc });
      const c = document.createElement("canvas");
      c.width = Math.round(v.width);
      c.height = Math.round(v.height);
      const x = c.getContext("2d");
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: x, viewport: v }).promise;
      pg.cleanup();
      const bl = await new Promise(r => c.toBlob(r, mime, 0.9));
      if (!bl) throw new Error("immagine troppo grande");
      files.push({
        name: `${b}_p${String(ix[k - 1] + 1).padStart(w, "0")}.${ext}`,
        data: new Uint8Array(await bl.arrayBuffer()),
        blob: bl
      });
      c.width = c.height = 0;
    }
    if (files.length === 1) saveBlob(files[0].blob, files[0].name);
    else saveBlob(makeZip(files), `${b}_immagini.zip`);
    closeImageExport();
    toast(files.length === 1 ? "Fatto! Immagine pronta ✦" : `Fatto! ${files.length} immagini nello zip ✦`);
  } catch (e) {
    toast("Esportazione non riuscita: " + ((e && e.message) || e));
  } finally {
    if (doc) doc.destroy().catch(() => {});
    btn.disabled = false;
    syncImageExport();
  }
}
$("#exok").onclick = () => {
  const n = exportIndexes().length;
  if (!n) return;
  guard(
    `Scarica ${n} pagin${n === 1 ? "a" : "e"} come immagin${n === 1 ? "e" : "i"} ${imageExport.fmt.toUpperCase()} a ${imageExport.dpi} dpi`,
    runImageExport
  );
};
