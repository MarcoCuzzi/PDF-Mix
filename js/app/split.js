/* PDF·MIX — «Dividi» e creazione dello zip */
/* ---- dividi in più file, con zip creato nel browser ---- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(u) {
  let c = 0xffffffff;
  for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/* zip senza compressione (i PDF sono già compressi): files = [{name, data:Uint8Array}] */
function makeZip(files) {
  const enc = new TextEncoder(),
    parts = [],
    cen = [],
    d = new Date();
  let off = 0;
  const tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const nm = enc.encode(f.name),
      crc = crc32(f.data),
      sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);
    h.setUint16(10, tm, true);
    h.setUint16(12, dt, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, sz, true);
    h.setUint32(22, sz, true);
    h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(12, tm, true);
    c.setUint16(14, dt, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, sz, true);
    c.setUint32(24, sz, true);
    c.setUint16(28, nm.length, true);
    c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + sz;
  }
  const cs = cen.reduce((a, b) => a + b.length, 0),
    e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cs, true);
  e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: "application/zip" });
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/* gruppi di posizioni (0-based) secondo il modo scelto */
function splitGroups(mode, n, ranges) {
  const t = pages.length,
    g = [];
  if (mode === "one") for (let i = 0; i < t; i++) g.push([i]);
  else if (mode === "every") {
    const k = Math.max(1, Math.floor(+n) || 1);
    for (let i = 0; i < t; i += k) g.push(Array.from({ length: Math.min(k, t - i) }, (_, j) => i + j));
  } else
    for (const seg of String(ranges || "").split(/[\/;|\n]+/)) {
      const st = [...rangeSet(seg, t)].sort((a, b) => a - b);
      if (st.length) g.push(st);
    }
  return g;
}
let splitFiles = [];
function splitMode() {
  return (document.querySelector('input[name="dvm"]:checked') || {}).value || "every";
}
function updateSplit() {
  const mode = splitMode(),
    g = splitGroups(mode, $("#dvn").value, $("#dvr").value),
    b = baseName();
  splitFiles = g.map(ix => ({ ix, name: `${b}_${rangeTag(ix)}.pdf` }));
  const used = new Set(g.flat()),
    miss = pages.length - used.size;
  $("#dvinfo").textContent = g.length
    ? `${g.length} file` +
      (mode === "ranges" && miss > 0
        ? ` · ${miss} pagin${miss === 1 ? "a" : "e"} non inclus${miss === 1 ? "a" : "e"}`
        : "") +
      " · puoi cambiare i nomi qui sotto"
    : mode === "ranges"
      ? "Scrivi gli intervalli, es. 1-3 / 4-10 / 11-"
      : "Nessun file da creare";
  $("#dvlist").innerHTML = splitFiles
    .map(
      (f, k) =>
        `<li><input data-k="${k}" value="${escapeHtml(f.name)}" aria-label="Nome del file ${k + 1}" spellcheck="false"><small>${f.ix.length === 1 ? "pag. " + (f.ix[0] + 1) : "pag. " + rangeTag(f.ix).replace(/_/g, ", ") + " · " + f.ix.length}</small></li>`
    )
    .join("");
  $("#dvok").disabled = !g.length;
  $("#dvok").textContent = g.length > 1 ? `⬇ Scarica ${g.length} file (zip)` : "⬇ Scarica";
}
function openSplit() {
  if (!pages.length) return;
  $("#dvq").value = compression.level;
  $("#dv").classList.remove("hide");
  updateSplit();
}
function closeSplit() {
  $("#dv").classList.add("hide");
}
$("#splitbtn").onclick = openSplit;
$("#dvx").onclick = closeSplit;
$("#dvno").onclick = closeSplit;
$("#dv").addEventListener("click", e => {
  if (e.target.id === "dv") closeSplit();
});
$("#dv").addEventListener("input", e => {
  if (e.target.dataset.k !== undefined) {
    splitFiles[+e.target.dataset.k].name = e.target.value;
    return;
  }
  if (e.target.id === "dvq") {
    compression.level = e.target.value;
    return;
  }
  if (e.target.id === "dvn") document.querySelector('input[name="dvm"][value="every"]').checked = true;
  if (e.target.id === "dvr") document.querySelector('input[name="dvm"][value="ranges"]').checked = true;
  updateSplit();
});
$("#dv").addEventListener("change", e => {
  if (e.target.name === "dvm") updateSplit();
});
async function runSplit() {
  const list = splitFiles.slice(),
    btn = $("#dvok");
  if (!list.length) return;
  const seen = new Map(),
    files = [];
  btn.disabled = true;
  try {
    for (const [k, f] of list.entries()) {
      btn.textContent = `⏳ ${k + 1} / ${list.length}…`;
      const { bytes } = await compressPdf((await buildPdf(new Set(f.ix))).bytes, compression.level);
      let nm = (f.name.trim() || `${baseName()}_${k + 1}`).replace(/[\\/:*?"<>|]/g, "_");
      if (!/\.pdf$/i.test(nm)) nm += ".pdf";
      const c = seen.get(nm.toLowerCase()) || 0;
      seen.set(nm.toLowerCase(), c + 1);
      if (c) nm = nm.replace(/\.pdf$/i, `_${c + 1}.pdf`);
      files.push({ name: nm, data: bytes });
    }
    if (files.length === 1) saveBytes(files[0].data, files[0].name);
    else saveBlob(makeZip(files), `${baseName()}_divisi.zip`);
    closeSplit();
    toast(files.length === 1 ? "Fatto! PDF pronto ✦" : `Fatto! ${files.length} PDF nello zip ✦`);
  } catch (e) {
    toast("Divisione non riuscita: " + ((e && e.message) || e));
  } finally {
    btn.disabled = false;
    updateSplit();
  }
}
$("#dvok").onclick = () => {
  const k = splitFiles.length;
  if (!k) return;
  guard(`Dividi ${pages.length} pagine in ${k} file e scarica ${k > 1 ? "uno zip" : "il PDF"}`, runSplit);
};
