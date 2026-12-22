/* PDF·MIX — filigrana */
/* ---- filigrana ---- */
const watermark = {
  on: false,
  kind: "text",
  text: "BOZZA",
  style: "sans",
  color: "#555555",
  mode: "center",
  size: 70,
  trans: 75,
  angle: -35,
  pos: 4,
  scope: "all",
  range: "",
  cv: null,
  fname: ""
};
const WATERMARK_DEFAULTS = {
  center: { size: 70, trans: 75, angle: -35 },
  tile: { size: 22, trans: 82, angle: -30 },
  spot: { size: 22, trans: 55, angle: 0 },
  full: { size: 100, trans: 80, angle: 0 }
};
const WATERMARK_HINTS = {
  center: "Classica: scritta grande in diagonale, ideale per BOZZA, RISERVATO, COPIA.",
  tile: "Ripetuta: piccola e diffusa su tutto il foglio, difficile da ritagliare. Ideale per nome, data o «uso personale».",
  spot: "In un punto: discreta, ideale per un logo o una firma in un angolo.",
  full: "Pagina intera: adatta a carta intestata o immagini di sfondo a tutto foglio."
};
const WATERMARK_FONTS = {
  sans: '700 200px "Helvetica Neue",Helvetica,Arial,sans-serif',
  mono: '700 190px "Space Mono",ui-monospace,monospace',
  hand: '700 230px "Caveat",cursive'
};
let watermarkImage = null,
  watermarkMemo = { k: "", s: null },
  watermarkTimer,
  watermarkToken = 0;
/*WMGEO*/
function watermarkPages() {
  const t = pages.length,
    k = watermark.scope + "|" + watermark.range + "|" + t;
  if (watermarkMemo.k === k) return watermarkMemo.s;
  const st = new Set();
  if (watermark.scope === "all") {
    for (let i = 0; i < t; i++) st.add(i);
  } else
    for (const tok of watermark.range
      .toLowerCase()
      .split(/[\s,;]+/)
      .filter(Boolean)) {
      if (tok === "pari") {
        for (let i = 1; i < t; i += 2) st.add(i);
      } else if (tok === "dispari") {
        for (let i = 0; i < t; i += 2) st.add(i);
      } else if (tok === "ultima") {
        if (t) st.add(t - 1);
      } else {
        const m = tok.match(/^(\d*)-(\d*)$/);
        if (m && (m[1] || m[2])) {
          const a = m[1] ? +m[1] : 1,
            b = m[2] ? +m[2] : t;
          for (let i = Math.max(1, a); i <= Math.min(t, b); i++) st.add(i - 1);
        } else if (/^\d+$/.test(tok) && +tok >= 1 && +tok <= t) st.add(+tok - 1);
      }
    }
  watermarkMemo = { k, s: st };
  return st;
}
const hasWatermark = i => watermark.on && watermarkPages().has(i);
function placeWatermark(vw, vh, a) {
  const th = (watermark.angle * Math.PI) / 180,
    cs = Math.abs(Math.cos(th)),
    sn = Math.abs(Math.sin(th)),
    out = [];
  const bw = w => w * (cs + sn / a),
    bh = w => w * (sn + cs / a);
  if (watermark.mode === "full") {
    const w = Math.min(vw / (cs + sn / a), vh / (sn + cs / a));
    out.push({ cx: vw / 2, cy: vh / 2, w, h: w / a, ang: watermark.angle });
  } else if (watermark.mode === "center") {
    const w = (vw * watermark.size) / 100;
    out.push({ cx: vw / 2, cy: vh / 2, w, h: w / a, ang: watermark.angle });
  } else if (watermark.mode === "spot") {
    const w = (vw * watermark.size) / 100,
      m = Math.min(vw, vh) * 0.04,
      bW = bw(w),
      bH = bh(w),
      c = watermark.pos % 3,
      r = Math.floor(watermark.pos / 3);
    out.push({
      cx: c === 0 ? m + bW / 2 : c === 1 ? vw / 2 : vw - m - bW / 2,
      cy: r === 0 ? vh - m - bH / 2 : r === 1 ? vh / 2 : m + bH / 2,
      w,
      h: w / a,
      ang: watermark.angle
    });
  } else {
    const w = (vw * watermark.size) / 100,
      bW = bw(w),
      bH = bh(w);
    let sx = bW * 1.3,
      sy = bH * 1.4,
      nx,
      ny;
    const cnt = () => {
      nx = Math.ceil(vw / sx) + 2;
      ny = Math.ceil(vh / sy) + 2;
      return nx * ny;
    };
    while (cnt() > 300) {
      sx *= 1.15;
      sy *= 1.15;
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const cx = -sx / 2 + i * sx + (j % 2 ? sx / 2 : 0),
          cy = -sy / 2 + j * sy;
        if (cx + bW / 2 > 0 && cx - bW / 2 < vw && cy + bH / 2 > 0 && cy - bH / 2 < vh)
          out.push({ cx, cy, w, h: w / a, ang: watermark.angle });
      }
  }
  return out;
}
function drawWatermark(page, pi, R) {
  if (!watermarkImage || !hasWatermark(pi)) return;
  R = ((Math.round(R) % 360) + 360) % 360;
  const cb = page.getCropBox(),
    Wd = cb.width,
    Hd = cb.height,
    sw = R % 180 ? Hd : Wd,
    sh = R % 180 ? Wd : Hd;
  for (const q of placeWatermark(sw, sh, watermarkImage.w / watermarkImage.h)) {
    let cx, cy;
    if (R === 0) {
      cx = q.cx;
      cy = q.cy;
    } else if (R === 90) {
      cx = Wd - q.cy;
      cy = q.cx;
    } else if (R === 180) {
      cx = Wd - q.cx;
      cy = Hd - q.cy;
    } else {
      cx = q.cy;
      cy = Hd - q.cx;
    }
    cx += cb.x;
    cy += cb.y;
    const d = q.ang + R,
      th = (d * Math.PI) / 180;
    page.drawImage(watermarkImage.img, {
      x: cx - ((q.w / 2) * Math.cos(th) - (q.h / 2) * Math.sin(th)),
      y: cy - ((q.w / 2) * Math.sin(th) + (q.h / 2) * Math.cos(th)),
      width: q.w,
      height: q.h,
      rotate: PDFLib.degrees(d),
      opacity: 1 - watermark.trans / 100
    });
  }
}
/*ENDWMGEO*/
async function watermarkCanvas() {
  if (watermark.kind === "image") return watermark.cv;
  const t = watermark.text.trim();
  if (!t) return null;
  const f = WATERMARK_FONTS[watermark.style],
    sz = +f.match(/(\d+)px/)[1];
  try {
    await document.fonts.load(f.replace(/\d+px/, "100px"), t);
  } catch (e) {}
  const c = document.createElement("canvas"),
    x = c.getContext("2d");
  x.font = f;
  const w0 = Math.ceil(x.measureText(t).width + sz * 0.4),
    h0 = Math.ceil(sz * 1.4),
    k = Math.min(1, 3600 / w0);
  c.width = Math.max(1, Math.round(w0 * k));
  c.height = Math.max(1, Math.round(h0 * k));
  x.scale(k, k);
  x.font = f;
  x.fillStyle = watermark.color;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(t, w0 / 2, h0 / 2 + sz * 0.05);
  return c;
}
async function previewWatermark() {
  const tok = ++watermarkToken,
    c = await watermarkCanvas();
  if (tok !== watermarkToken) return;
  const cv = $("#wmprev"),
    x = cv.getContext("2d"),
    w0 = cv.width,
    h0 = cv.height,
    k = w0 / 595;
  x.globalAlpha = 1;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, w0, h0);
  x.fillStyle = "#d6dae3";
  for (let y = 26, i = 0; y < h0 - 22; y += 11, i++)
    x.fillRect(16, y, (w0 - 32) * (0.55 + (0.45 * ((i * 7) % 5)) / 5), 4);
  if (!c) return;
  x.globalAlpha = 1 - watermark.trans / 100;
  for (const q of placeWatermark(595, 842, c.width / c.height)) {
    x.save();
    x.translate(q.cx * k, (842 - q.cy) * k);
    x.rotate((-q.ang * Math.PI) / 180);
    x.drawImage(c, (-q.w * k) / 2, (-q.h * k) / 2, q.w * k, q.h * k);
    x.restore();
  }
  x.globalAlpha = 1;
}
function applyWatermarkDefaults() {
  const d = { ...WATERMARK_DEFAULTS[watermark.mode] };
  if (watermark.kind === "image") d.angle = 0;
  else if (watermark.mode === "full") d.angle = -35;
  Object.assign(watermark, d);
}
function syncWatermark(full = true) {
  $("#wmOn").checked = watermark.on;
  $("#wmset").classList.toggle("hide", !watermark.on);
  if (!watermark.on) return;
  document.querySelectorAll("#wmset [data-k]").forEach(b => {
    const k = b.dataset.k,
      v = b.dataset.v;
    b.classList.toggle("on", k === "pos" ? +v === watermark.pos : watermark[k] === v);
  });
  $("#wmtxt").classList.toggle("hide", watermark.kind !== "text");
  $("#wmimg").classList.toggle("hide", watermark.kind !== "image");
  $("#wmpos").classList.toggle("hide", watermark.mode !== "spot");
  $("#wmsizeRow").classList.toggle("hide", watermark.mode === "full");
  $("#wmrg").classList.toggle("hide", watermark.scope !== "sel");
  $("#wmSizeL").textContent = watermark.mode === "tile" ? "Dimensione ripetizione" : "Dimensione";
  $("#wmhint").textContent = WATERMARK_HINTS[watermark.mode];
  if (full) {
    $("#wmText").value = watermark.text;
    $("#wmColor").value = watermark.color;
    $("#wmSize").value = watermark.size;
    $("#wmTrans").value = watermark.trans;
    $("#wmAngle").value = watermark.angle;
    $("#wmRange").value = watermark.range;
  }
  $("#wmSizeV").textContent = watermark.size + "%";
  $("#wmTransV").textContent = watermark.trans + "%";
  $("#wmAngleV").textContent = watermark.angle + "°";
  $("#wmFile").textContent = watermark.fname || "nessun file";
  const n = watermarkPages().size,
    t = pages.length;
  $("#wmcnt").textContent = t
    ? `Interessa ${n} pagin${n === 1 ? "a" : "e"} su ${t}. Le pagine con filigrana hanno il simbolo ◈.`
    : "Aggiungi dei PDF per vedere quali pagine interessa.";
  previewWatermark();
}
$("#wmpos .pg3").innerHTML = [...Array(9)]
  .map((_, i) => `<button class="chip" data-k="pos" data-v="${i}" aria-label="Posizione ${i + 1}">▪</button>`)
  .join("");
$("#wmOn").onchange = e => {
  watermark.on = e.target.checked;
  syncWatermark();
  render();
};
$("#wmset").addEventListener("click", e => {
  const b = e.target.closest("[data-k]");
  if (!b) return;
  const k = b.dataset.k,
    v = b.dataset.v;
  if (k === "pos") watermark.pos = +v;
  else watermark[k] = v;
  if (k === "kind" || k === "mode") applyWatermarkDefaults();
  syncWatermark();
  if (k === "scope") render();
});
$("#wmset").addEventListener("input", e => {
  const t = e.target,
    id = t.id;
  if (id === "wmText") watermark.text = t.value;
  else if (id === "wmColor") watermark.color = t.value;
  else if (id === "wmSize") watermark.size = +t.value;
  else if (id === "wmTrans") watermark.trans = +t.value;
  else if (id === "wmAngle") watermark.angle = +t.value;
  else if (id === "wmRange") {
    watermark.range = t.value;
    clearTimeout(watermarkTimer);
    watermarkTimer = setTimeout(render, 250);
  } else return;
  syncWatermark(false);
});
$("#wmPick").onclick = () => $("#wmFileIn").click();
$("#wmFileIn").onchange = async e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const u = URL.createObjectURL(f);
  try {
    const im = await new Promise((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = ko;
      i.src = u;
    });
    if (!im.naturalWidth || !im.naturalHeight) throw 0;
    const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)),
      c = document.createElement("canvas");
    c.width = Math.round(im.naturalWidth * k);
    c.height = Math.round(im.naturalHeight * k);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    watermark.cv = c;
    watermark.fname = f.name;
    syncWatermark();
  } catch (err) {
    toast("Immagine non leggibile");
  }
  URL.revokeObjectURL(u);
};
