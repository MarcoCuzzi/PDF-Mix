/* PDF·MIX — «Testo»: scritte sulle pagine */
/* ---- testi e firme «attaccati» al foglio ----
   Ogni elemento ricorda la rotazione della pagina quando è stato messo (o); le sue coordinate valgono in quella vista.
   turns = quarti di giro (in senso orario) fatti dalla pagina da allora; toView/fromView passano da una vista all'altra. */
const turns = (it, p) => ((((p.rot - (it.o ?? p.rot)) % 360) + 360) % 360) / 90;
const toView = (x, y, k) => {
  for (; k > 0; k--) [x, y] = [1 - y, x];
  return [x, y];
};
const fromView = (x, y, k) => toView(x, y, (4 - k) % 4);
/* rotazione da usare nel PDF per un elemento, partendo da quella R con cui si vede la pagina */
const itemRot = (R, it, p) => (((Math.round(R) - turns(it, p) * 90) % 360) + 360) % 360;
/* ---- testo libero sulle pagine: textBoxes = [{id,pid,x,y,t,size,color}] (x,y = angolo in alto a sinistra, in frazioni della pagina come si vede) ---- */
let textFonts = null,
  textPageIndex = 0,
  textToken = 0,
  textTask = null,
  selectedText = null,
  textDrag = null,
  textPageWidth = 595,
  textDefaults = { size: 12, color: "#111111" };
const isSymbol = t => /^[✓✔✗✘]$/.test(t.trim());
async function drawTextBoxes(out, page, p, R) {
  const its = textBoxes.filter(t => t.pid === p.id && t.t.trim());
  if (!its.length) return;
  if (!textFonts || textFonts.doc !== out) {
    const h = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    textFonts = {
      doc: out,
      h,
      z: await out.embedFont(PDFLib.StandardFonts.ZapfDingbats),
      cs: new Set(h.getCharacterSet())
    };
  }
  const cb = page.getCropBox(),
    Wd = cb.width,
    Hd = cb.height,
    R0 = R;
  for (const it of its) {
    const R = itemRot(R0, it, p),
      vw = R % 180 ? Hd : Wd,
      vh = R % 180 ? Wd : Hd;
    const sym = isSymbol(it.t),
      f = sym ? textFonts.z : textFonts.h,
      t = sym ? it.t.trim() : [...it.t].map(ch => (textFonts.cs.has(ch.codePointAt(0)) ? ch : "?")).join("");
    const hx = it.color.replace("#", ""),
      col = PDFLib.rgb(
        parseInt(hx.slice(0, 2), 16) / 255,
        parseInt(hx.slice(2, 4), 16) / 255,
        parseInt(hx.slice(4, 6), 16) / 255
      );
    const vx = it.x * vw,
      vy = vh - it.y * vh - it.size * 0.8;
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
    page.drawText(t, { x: x + cb.x, y: y + cb.y, size: it.size, font: f, color: col, rotate: PDFLib.degrees(R) });
  }
}
function openTextEditor(at) {
  if (!pages.length) return;
  const ix = selectedIndexes();
  textPageIndex = at !== undefined ? at : ix.length ? ix[0] : 0;
  selectedText = null;
  editStart();
  $("#tb").classList.remove("hide");
  syncTextEditor();
  showTextPage();
}
function closeTextEditor() {
  textToken++;
  editEnd();
  selectedText = null;
  $("#tb").classList.add("hide");
  render();
}
function syncTextEditor() {
  const it = textBoxes.find(t => t.id === selectedText),
    cur = it || textDefaults;
  $("#tbSize").value = cur.size;
  $("#tbSizeV").textContent = cur.size + " pt";
  document.querySelectorAll("#tbCol [data-c]").forEach(b => b.classList.toggle("on", b.dataset.c === cur.color));
  $("#tbAdd").textContent = it ? "＋ Aggiungi un altro" : "＋ Aggiungi";
}
function showTextBoxes() {
  const p = pages[textPageIndex],
    ov = $("#tbov"),
    k = (ov.clientWidth || 1) / textPageWidth;
  if (!p) return;
  ov.innerHTML = textBoxes
    .filter(t => t.pid === p.id)
    .map(t => {
      const q = turns(t, p),
        [x, y] = toView(t.x, t.y, q);
      return `<div class="ti${t.id === selectedText ? " on" : ""}" data-id="${t.id}" style="left:${x * 100}%;top:${y * 100}%;transform:rotate(${q * 90}deg);font-size:${t.size * k}px;color:${t.color}">${escapeHtml(t.t || " ")}<button data-del="${t.id}" aria-label="Togli questo testo">✕</button></div>`;
    })
    .join("");
}
async function showTextPage() {
  const tok = ++textToken,
    p = pages[textPageIndex];
  if (!p) return;
  if (textTask) {
    try {
      textTask.cancel();
    } catch (e) {}
    textTask = null;
  }
  $("#tbNum").textContent = `Pagina ${textPageIndex + 1} di ${pages.length}`;
  const cv = $("#tbcv"),
    dpr = Math.min(2, devicePixelRatio || 1),
    cw = $("#tbwrap").clientWidth || 360;
  let pg = null,
    vw = 595,
    vh = 842;
  try {
    if (!p.blank && sources[p.src].doc) {
      pg = await sources[p.src].doc.getPage(p.n);
      const v = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
      vw = v.width;
      vh = v.height;
    } else if (p.blank) {
      const z = blankSize(textPageIndex);
      vw = p.rot % 180 ? z[1] : z[0];
      vh = p.rot % 180 ? z[0] : z[1];
    }
  } catch (e) {
    pg = null;
  }
  if (tok !== textToken) return;
  textPageWidth = vw;
  const sc = (cw * dpr) / vw;
  cv.width = Math.round(vw * sc);
  cv.height = Math.round(vh * sc);
  const x = cv.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, cv.width, cv.height);
  showTextBoxes();
  if (pg) {
    try {
      textTask = pg.render({
        canvasContext: x,
        viewport: pg.getViewport({ scale: sc, rotation: (pg.rotate + p.rot) % 360 })
      });
      await textTask.promise;
    } catch (e) {}
  }
}
function newTextBox(t) {
  const p = pages[textPageIndex];
  if (!p) return;
  const n = textBoxes.filter(q => q.pid === p.id).length,
    it = {
      id: ++textBoxUid,
      pid: p.id,
      o: p.rot,
      x: 0.1,
      y: Math.min(0.85, 0.12 + n * 0.06),
      t,
      size: textDefaults.size,
      color: textDefaults.color
    };
  textBoxes.push(it);
  selectedText = it.id;
  syncTextEditor();
  showTextBoxes();
}
$("#tbAdd").onclick = () => {
  const v = $("#tbIn").value;
  selectedText = null;
  newTextBox(v.trim() ? v : "Testo");
  $("#tbIn").value = textBoxes.find(t => t.id === selectedText).t;
  $("#tbIn").focus();
  $("#tbIn").select();
};
$("#tbQ").addEventListener("click", e => {
  const b = e.target.closest("[data-q]");
  if (!b) return;
  const q = b.dataset.q;
  selectedText = null;
  newTextBox(q === "today" ? new Date().toLocaleDateString("it-IT") : q);
  $("#tbIn").value = textBoxes.find(t => t.id === selectedText).t;
});
$("#tbIn").addEventListener("input", e => {
  const it = textBoxes.find(t => t.id === selectedText);
  if (it) {
    it.t = e.target.value;
    showTextBoxes();
  }
});
$("#tbIn").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (!textBoxes.find(t => t.id === selectedText)) $("#tbAdd").click();
    else e.target.blur();
  }
});
$("#tbSize").addEventListener("input", e => {
  const v = +e.target.value,
    it = textBoxes.find(t => t.id === selectedText);
  textDefaults.size = v;
  if (it) it.size = v;
  syncTextEditor();
  showTextBoxes();
});
$("#tbCol").addEventListener("click", e => {
  const b = e.target.closest("[data-c]");
  if (!b) return;
  const it = textBoxes.find(t => t.id === selectedText);
  textDefaults.color = b.dataset.c;
  if (it) it.color = b.dataset.c;
  syncTextEditor();
  showTextBoxes();
});
$("#tbov").addEventListener("pointerdown", e => {
  const del = e.target.closest("[data-del]");
  if (del) {
    e.preventDefault();
    textBoxes = textBoxes.filter(t => t.id !== +del.dataset.del);
    selectedText = null;
    $("#tbIn").value = "";
    syncTextEditor();
    showTextBoxes();
    return;
  }
  const el = e.target.closest(".ti");
  if (!el) {
    selectedText = null;
    $("#tbIn").value = "";
    syncTextEditor();
    showTextBoxes();
    return;
  }
  e.preventDefault();
  const it = textBoxes.find(t => t.id === +el.dataset.id);
  if (!it) return;
  selectedText = it.id;
  $("#tbIn").value = it.t;
  syncTextEditor();
  const r = $("#tbov").getBoundingClientRect(),
    q = turns(it, pages[textPageIndex]),
    [x, y] = toView(it.x, it.y, q);
  textDrag = { it, q, dx: (e.clientX - r.left) / r.width - x, dy: (e.clientY - r.top) / r.height - y };
  $("#tbov").setPointerCapture(e.pointerId);
  showTextBoxes();
});
$("#tbov").addEventListener("pointermove", e => {
  if (!textDrag) return;
  const r = $("#tbov").getBoundingClientRect(),
    { it } = textDrag;
  const x = Math.min(0.98, Math.max(0, (e.clientX - r.left) / r.width - textDrag.dx)),
    y = Math.min(0.98, Math.max(0, (e.clientY - r.top) / r.height - textDrag.dy));
  [it.x, it.y] = fromView(x, y, textDrag.q);
  const el = $("#tbov").querySelector(`.ti[data-id="${it.id}"]`);
  if (el) {
    el.style.left = x * 100 + "%";
    el.style.top = y * 100 + "%";
  }
});
["pointerup", "pointercancel"].forEach(t =>
  $("#tbov").addEventListener(t, () => {
    textDrag = null;
  })
);
$("#tbPrev").onclick = () => {
  if (textPageIndex > 0) {
    textPageIndex--;
    selectedText = null;
    syncTextEditor();
    showTextPage();
  }
};
$("#tbNext").onclick = () => {
  if (textPageIndex < pages.length - 1) {
    textPageIndex++;
    selectedText = null;
    syncTextEditor();
    showTextPage();
  }
};
$("#tbbtn").onclick = () => openTextEditor();
$("#tbx").onclick = closeTextEditor;
