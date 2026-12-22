/* PDF·MIX — numeri di pagina, intestazione, opzioni delle foto e metadati */
/* ---- numeri di pagina, intestazione e piè di pagina ---- */
const pageLabels = {
  pn: false,
  pos: "bc",
  fmt: "n",
  from: 1,
  start: 1,
  hf: false,
  head: "",
  ha: "c",
  foot: "",
  fa: "c",
  size: 10,
  color: "#333333"
};
const labelsOn = () => pageLabels.pn || (pageLabels.hf && !!(pageLabels.head.trim() || pageLabels.foot.trim()));
/* testi per ogni posizione della pagina k (0-based) su tot: {tl:"…",bc:"…"} */
function labelTexts(k, tot, file) {
  const sl = {},
    add = (p, t) => {
      t = t.trim();
      if (t) sl[p] = sl[p] ? sl[p] + "   ·   " + t : t;
    };
  if (k + 1 < pageLabels.from) return sl;
  const num = pageLabels.start + (k + 1 - pageLabels.from),
    last = pageLabels.start + (tot - pageLabels.from);
  const fill = t =>
    t
      .replace(/\{data\}/gi, new Date().toLocaleDateString("it-IT"))
      .replace(/\{file\}/gi, file)
      .replace(/\{pagina\}/gi, String(num))
      .replace(/\{totale\}/gi, String(last));
  if (pageLabels.hf) {
    add("t" + pageLabels.ha, fill(pageLabels.head));
    add("b" + pageLabels.fa, fill(pageLabels.foot));
  }
  if (pageLabels.pn)
    add(
      pageLabels.pos,
      { n: `${num}`, nt: `${num} / ${last}`, p: `Pagina ${num}`, pt: `Pagina ${num} di ${last}` }[pageLabels.fmt]
    );
  return sl;
}
/* posizioni in coordinate «come si vede la pagina» (origine in basso a sinistra) */
function labelPosition(p, tw, size, vw, vh) {
  const m = Math.max(18, Math.min(vw, vh) * 0.045),
    c = p[1],
    x = c === "l" ? m : c === "c" ? (vw - tw) / 2 : vw - m - tw,
    y = p[0] === "t" ? vh - m - size * 0.75 : m;
  return [x, y];
}
let labelFont = null;
async function drawPageLabels(out, page, k, tot, R) {
  if (!labelsOn()) return;
  const sl = labelTexts(k, tot, baseName());
  if (!Object.keys(sl).length) return;
  if (!labelFont || labelFont.doc !== out)
    labelFont = { doc: out, f: await out.embedFont(PDFLib.StandardFonts.Helvetica) };
  const f = labelFont.f,
    cs = new Set(f.getCharacterSet()),
    hx = pageLabels.color.replace("#", ""),
    col = PDFLib.rgb(
      parseInt(hx.slice(0, 2), 16) / 255,
      parseInt(hx.slice(2, 4), 16) / 255,
      parseInt(hx.slice(4, 6), 16) / 255
    );
  R = ((Math.round(R) % 360) + 360) % 360;
  const cb = page.getCropBox(),
    Wd = cb.width,
    Hd = cb.height,
    vw = R % 180 ? Hd : Wd,
    vh = R % 180 ? Wd : Hd;
  for (const [p, raw] of Object.entries(sl)) {
    const t = [...raw].map(ch => (cs.has(ch.codePointAt(0)) ? ch : "?")).join(""),
      size = pageLabels.size,
      tw = f.widthOfTextAtSize(t, size);
    const [vx, vy] = labelPosition(p, Math.min(tw, vw * 0.9), size, vw, vh);
    let x, y;
    if (R === 0) {
      x = vx;
      y = vy;
    } else if (R === 90) {
      x = Wd - vy;
      y = vx;
    } else if (R === 180) {
      x = Wd - vx;
      y = Hd - vy;
    } else {
      x = vy;
      y = Hd - vx;
    }
    page.drawText(t, { x: x + cb.x, y: y + cb.y, size, font: f, color: col, rotate: PDFLib.degrees(R) });
  }
}
function previewLabels() {
  const cv = $("#txprev"),
    x = cv.getContext("2d"),
    w0 = cv.width,
    h0 = cv.height,
    k = w0 / 595,
    tot = Math.max(pages.length, 1),
    pi = Math.min(Math.max(pageLabels.from, 1), tot) - 1;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, w0, h0);
  x.fillStyle = "#d6dae3";
  for (let y = 40, i = 0; y < h0 - 40; y += 11, i++)
    x.fillRect(16, y, (w0 - 32) * (0.55 + (0.45 * ((i * 7) % 5)) / 5), 4);
  const sl = labelTexts(pi, tot, baseName());
  x.fillStyle = pageLabels.color;
  x.font = `${pageLabels.size * k}px Helvetica,Arial,sans-serif`;
  x.textBaseline = "alphabetic";
  for (const [p, t] of Object.entries(sl)) {
    const tw = x.measureText(t).width / k,
      [vx, vy] = labelPosition(p, Math.min(tw, 595 * 0.9), pageLabels.size, 595, 842);
    x.fillText(t, vx * k, (842 - vy) * k, 595 * 0.9 * k);
  }
  $("#txinfo").textContent = pages.length
    ? `Anteprima della pagina ${pi + 1}. Si aggiunge al PDF finale, a quello estratto e ai file divisi (numerati ciascuno da sé).`
    : "";
}
function syncLabels(full = true) {
  $("#pnOn").checked = pageLabels.pn;
  $("#pnset").classList.toggle("hide", !pageLabels.pn);
  $("#hfOn").checked = pageLabels.hf;
  $("#hfset").classList.toggle("hide", !pageLabels.hf);
  $("#txtcommon").classList.toggle("hide", !(pageLabels.pn || pageLabels.hf));
  document.querySelectorAll("#pnpos [data-p]").forEach(b => b.classList.toggle("on", b.dataset.p === pageLabels.pos));
  document.querySelectorAll("#pnfmt [data-f]").forEach(b => b.classList.toggle("on", b.dataset.f === pageLabels.fmt));
  document
    .querySelectorAll(".hfal")
    .forEach(r =>
      r.querySelectorAll("[data-a]").forEach(b => b.classList.toggle("on", b.dataset.a === pageLabels[r.dataset.w]))
    );
  if (full) {
    $("#pnFrom").value = pageLabels.from;
    $("#pnStart").value = pageLabels.start;
    $("#hfHead").value = pageLabels.head;
    $("#hfFoot").value = pageLabels.foot;
    $("#txSize").value = pageLabels.size;
    $("#txColor").value = pageLabels.color;
  }
  $("#txSizeV").textContent = pageLabels.size + " pt";
  if (pageLabels.pn || pageLabels.hf) previewLabels();
}
$("#pnOn").onchange = e => {
  pageLabels.pn = e.target.checked;
  syncLabels();
};
$("#hfOn").onchange = e => {
  pageLabels.hf = e.target.checked;
  syncLabels();
};
$("#pnpos").addEventListener("click", e => {
  const b = e.target.closest("[data-p]");
  if (b) {
    pageLabels.pos = b.dataset.p;
    syncLabels(false);
  }
});
$("#pnfmt").addEventListener("click", e => {
  const b = e.target.closest("[data-f]");
  if (b) {
    pageLabels.fmt = b.dataset.f;
    syncLabels(false);
  }
});
document.querySelectorAll(".hfal").forEach(r =>
  r.addEventListener("click", e => {
    const b = e.target.closest("[data-a]");
    if (b) {
      pageLabels[r.dataset.w] = b.dataset.a;
      syncLabels(false);
    }
  })
);
$("#st").addEventListener("input", e => {
  const t = e.target,
    id = t.id;
  if (id === "pnFrom") pageLabels.from = Math.max(1, Math.floor(+t.value) || 1);
  else if (id === "pnStart") pageLabels.start = Math.max(0, Math.floor(+t.value) || 0);
  else if (id === "hfHead") pageLabels.head = t.value;
  else if (id === "hfFoot") pageLabels.foot = t.value;
  else if (id === "txSize") pageLabels.size = +t.value;
  else if (id === "txColor") pageLabels.color = t.value;
  else return;
  syncLabels(false);
});
function syncImageOptions() {
  document.querySelectorAll("#imfmt [data-f]").forEach(b => b.classList.toggle("on", b.dataset.f === imageOptions.fmt));
  document
    .querySelectorAll("#immar [data-m]")
    .forEach(b => b.classList.toggle("on", +b.dataset.m === +imageOptions.margin));
}
function saveImageOptions() {
  try {
    localStorage.setItem("pdfmix_img", JSON.stringify(imageOptions));
  } catch (e) {}
  syncImageOptions();
}
$("#imfmt").addEventListener("click", e => {
  const b = e.target.closest("[data-f]");
  if (b) {
    imageOptions.fmt = b.dataset.f;
    saveImageOptions();
  }
});
$("#immar").addEventListener("click", e => {
  const b = e.target.closest("[data-m]");
  if (b) {
    imageOptions.margin = +b.dataset.m;
    saveImageOptions();
  }
});
if (matchMedia("(pointer:coarse)").matches) document.querySelectorAll(".camb").forEach(b => b.classList.remove("hide"));
document.querySelectorAll("[data-cam]").forEach(b => (b.onclick = () => $("#cam").click()));
$("#cam").onchange = e => {
  const fl = [...e.target.files];
  e.target.value = "";
  if (fl.length) addGuard(fl);
};
/* ---- informazioni nascoste (metadati) ---- */
const outputMeta = { clean: true, title: "", author: "" };
try {
  const v = JSON.parse(localStorage.getItem("pdfmix_md") || "{}");
  if (typeof v.clean === "boolean") outputMeta.clean = v.clean;
} catch (e) {}
function syncMeta() {
  $("#mdClean").checked = outputMeta.clean;
  $("#mdTitle").value = outputMeta.title;
  $("#mdAuthor").value = outputMeta.author;
}
$("#mdClean").onchange = e => {
  outputMeta.clean = e.target.checked;
  try {
    localStorage.setItem("pdfmix_md", JSON.stringify({ clean: outputMeta.clean }));
  } catch (err) {}
};
$("#mdTitle").oninput = e => {
  outputMeta.title = e.target.value;
};
$("#mdAuthor").oninput = e => {
  outputMeta.author = e.target.value;
};
function fileMeta(S) {
  const L = S.lib,
    d = x => (x ? x.toLocaleString("it-IT") : ""),
    o = {};
  if (!L) return o;
  const g = (k, f) => {
    try {
      const v = f();
      if (v) o[k] = String(v);
    } catch (e) {}
  };
  g("Titolo", () => L.getTitle());
  g("Autore", () => L.getAuthor());
  g("Oggetto", () => L.getSubject());
  g("Parole chiave", () => L.getKeywords());
  g("Creato con", () => L.getCreator());
  g("Prodotto da", () => L.getProducer());
  g("Creato il", () => d(L.getCreationDate()));
  g("Modificato il", () => d(L.getModificationDate()));
  g("Metadati XMP", () => (L.catalog.get(PDFLib.PDFName.of("Metadata")) ? "presenti" : ""));
  let an = 0;
  try {
    for (const pg of L.getPages()) {
      const a = pg.node.Annots();
      if (a) an += a.size();
    }
  } catch (e) {}
  if (an) o["Note e link nelle pagine"] = String(an);
  return o;
}
$("#mdShow").onclick = () => {
  const box = $("#mdlist");
  box.classList.remove("hide");
  if (!sources.length) {
    box.textContent = "Aggiungi prima dei file.";
    return;
  }
  box.innerHTML =
    sources
      .filter(S => !S.dead)
      .map(S => {
        const m = fileMeta(S),
          e = Object.entries(m);
        return `<div class="mf"><b>${escapeHtml(S.name)}</b>${S.img ? " <small>(da immagine)</small>" : ""}${e.length ? `<dl>${e.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>` : "<div><small>Nessuna informazione nascosta trovata.</small></div>"}</div>`;
      })
      .join("") +
    "<small>Nel PDF finale non passano autore, titolo, date e programmi dei file originali. Le note e i link restano sulle pagine.</small>";
};
