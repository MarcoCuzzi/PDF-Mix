/* PDF·MIX — firme: creazione e posizionamento */
/* ---- firme ---- */
const signatures = { list: [], items: [], sel: null, cur: 0, emb: {} };
const signaturePad = { mode: "draw", strokes: [], ink: "#111111", font: "hand", src: null, imgc: null, cur: null };
let signatureToken = 0,
  signatureTask = null,
  signatureDrag = null;
/*SIGGEO*/
const hasSignature = p => signatures.items.some(i => i.pid === p.id);
const signatureCount = () => signatures.items.filter(i => pages.some(p => p.id === i.pid)).length;
function rangeSet(str, t) {
  const st = new Set();
  for (const tok of str
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    if (tok === "tutte" || tok === "tutti") {
      for (let i = 0; i < t; i++) st.add(i);
    } else if (tok === "pari") {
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
  return st;
}
async function drawSignatures(out, page, p, R) {
  const its = signatures.items.filter(i => i.pid === p.id);
  if (!its.length) return;
  const cb = page.getCropBox(),
    Wd = cb.width,
    Hd = cb.height,
    R0 = R;
  for (const it of its) {
    const R = itemRot(R0, it, p),
      vw = R % 180 ? Hd : Wd,
      vh = R % 180 ? Wd : Hd;
    const sg = signatures.list.find(s => s.id === it.sid);
    if (!sg) continue;
    if (!signatures.emb[sg.id]) {
      const bl = await new Promise(r => sg.cv.toBlob(r, "image/png"));
      signatures.emb[sg.id] = await out.embedPng(await bl.arrayBuffer());
    }
    const w = it.w * vw,
      h = w / sg.ar,
      cxv = it.cx * vw,
      cyv = (1 - it.cy) * vh;
    let cx, cy;
    if (R === 0) {
      cx = cxv;
      cy = cyv;
    } else if (R === 90) {
      cx = Wd - cyv;
      cy = cxv;
    } else if (R === 180) {
      cx = Wd - cxv;
      cy = Hd - cyv;
    } else {
      cx = cyv;
      cy = Hd - cxv;
    }
    cx += cb.x;
    cy += cb.y;
    const th = (R * Math.PI) / 180;
    page.drawImage(signatures.emb[sg.id], {
      x: cx - ((w / 2) * Math.cos(th) - (h / 2) * Math.sin(th)),
      y: cy - ((w / 2) * Math.sin(th) + (h / 2) * Math.cos(th)),
      width: w,
      height: h,
      rotate: PDFLib.degrees(R)
    });
  }
}
/*ENDSIGGEO*/
/* in modalità anonima le firme nuove restano solo in memoria; dalle vecchie si può solo togliere */
function saveSignatures() {
  if (!autosave.on) {
    try {
      const old = JSON.parse(localStorage.getItem("pdfmix_sigs") || "[]"),
        k = old.filter(o => signatures.list.some(s => s.id === o.id));
      if (k.length !== old.length) localStorage.setItem("pdfmix_sigs", JSON.stringify(k));
    } catch (e) {}
    return true;
  }
  try {
    localStorage.setItem("pdfmix_sigs", JSON.stringify(signatures.list.map(s => ({ id: s.id, url: s.url }))));
    return true;
  } catch (e) {
    toast(
      "⚠ Spazio del browser pieno: le firme restano solo finché non chiudi la pagina. Elimina qualche firma vecchia per salvarle."
    );
    return false;
  }
}
function loadSignatures() {
  let a = [];
  try {
    a = JSON.parse(localStorage.getItem("pdfmix_sigs") || "[]");
  } catch (e) {}
  for (const o of a) {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement("canvas");
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      c.getContext("2d").drawImage(im, 0, 0);
      signatures.list.push({ id: o.id, cv: c, ar: c.width / c.height, url: o.url });
      renderSigs();
    };
    im.src = o.url;
  }
}
function renderSigs() {
  const h = del =>
    signatures.list
      .map(
        s =>
          `<span style="position:relative;display:inline-block"><button class="sgt" data-sid="${s.id}" aria-label="Firma"><img src="${s.url}" alt="Firma"></button>${del ? `<button class="sgd" data-del="${s.id}" aria-label="Elimina firma">✕</button>` : ""}</span>`
      )
      .join("");
  $("#sigl").innerHTML = signatures.list.length
    ? h(true)
    : '<small style="color:var(--soft)">Nessuna firma salvata.</small>';
  $("#plsig").innerHTML = h(false);
  const n = signatureCount();
  $("#sigc").textContent = n
    ? `${n} firm${n === 1 ? "a posizionata" : "e posizionate"} sul PDF. Compaiono nel file finale e hanno il simbolo ✍ nella griglia.`
    : "";
}
/* --- creazione firma --- */
const padCanvas = () => $("#spad");
function spPt(e) {
  const c = padCanvas(),
    r = c.getBoundingClientRect();
  return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height];
}
function spDraw() {
  const c = padCanvas(),
    x = c.getContext("2d");
  x.clearRect(0, 0, c.width, c.height);
  if (signaturePad.mode === "draw") {
    x.strokeStyle = x.fillStyle = signaturePad.ink;
    x.lineCap = x.lineJoin = "round";
    for (const s of signaturePad.strokes) {
      x.lineWidth = s.w;
      const q = s.pts;
      if (q.length === 1) {
        x.beginPath();
        x.arc(q[0][0], q[0][1], s.w / 2, 0, 7);
        x.fill();
        continue;
      }
      x.beginPath();
      x.moveTo(q[0][0], q[0][1]);
      for (let i = 1; i < q.length - 1; i++)
        x.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
      x.lineTo(q[q.length - 1][0], q[q.length - 1][1]);
      x.stroke();
    }
  } else if (signaturePad.mode === "type") {
    const t = $("#spT").value.trim();
    if (!t) return;
    const f =
      signaturePad.font === "hand"
        ? '700 SZpx "Caveat",cursive'
        : 'italic 600 SZpx "Segoe Script","Brush Script MT","Snell Roundhand",cursive';
    let sz = 260;
    x.font = f.replace("SZ", sz);
    const w = x.measureText(t).width;
    if (w > c.width - 80) sz = Math.floor((sz * (c.width - 80)) / w);
    x.font = f.replace("SZ", sz);
    x.fillStyle = signaturePad.ink;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(t, c.width / 2, c.height / 2);
  } else if (signaturePad.imgc) {
    const i = signaturePad.imgc,
      k = Math.min(c.width / i.width, c.height / i.height) * 0.95;
    x.drawImage(i, (c.width - i.width * k) / 2, (c.height - i.height * k) / 2, i.width * k, i.height * k);
  }
}
function spProc() {
  if (!signaturePad.src) return;
  const s = signaturePad.src,
    k = Math.min(1, 1600 / s.width),
    w = Math.round(s.width * k),
    h = Math.round(s.height * k),
    c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d");
  x.drawImage(s, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h),
    D = d.data,
    ink = signaturePad.ink,
    r = parseInt(ink.slice(1, 3), 16),
    g = parseInt(ink.slice(3, 5), 16),
    b = parseInt(ink.slice(5, 7), 16);
  for (let i = 0; i < D.length; i += 4) {
    const L = 0.299 * D[i] + 0.587 * D[i + 1] + 0.114 * D[i + 2],
      a = L >= 225 ? 0 : L <= 110 ? 1 : (225 - L) / 115;
    D[i] = r;
    D[i + 1] = g;
    D[i + 2] = b;
    D[i + 3] = Math.round((255 * a * D[i + 3]) / 255);
  }
  x.putImageData(d, 0, 0);
  signaturePad.imgc = c;
}
function cropSignature(src) {
  const w = src.width,
    h = src.height,
    d = src.getContext("2d").getImageData(0, 0, w, h).data;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 2;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad);
  y1 = Math.min(h - 1, y1 + pad);
  const c = document.createElement("canvas");
  c.width = x1 - x0 + 1;
  c.height = y1 - y0 + 1;
  c.getContext("2d").drawImage(src, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}
function openSignaturePad() {
  Object.assign(signaturePad, { mode: "draw", strokes: [], src: null, imgc: null, cur: null });
  $("#spT").value = "";
  $("#spFn").textContent = "";
  spMode("draw");
  $("#sp").classList.remove("hide");
}
function closeSignaturePad() {
  $("#sp").classList.add("hide");
}
function spMode(m) {
  signaturePad.mode = m;
  document.querySelectorAll("#sp [data-m]").forEach(b => b.classList.toggle("on", b.dataset.m === m));
  $("#sdraw").classList.toggle("hide", m !== "draw");
  $("#stype").classList.toggle("hide", m !== "type");
  $("#simg").classList.toggle("hide", m !== "img");
  padCanvas().style.cursor = m === "draw" ? "crosshair" : "default";
  if (m === "type")
    document.fonts
      .load('700 100px "Caveat"')
      .then(spDraw)
      .catch(() => {});
  spDraw();
}
$("#sp").addEventListener("click", e => {
  if (e.target === $("#sp")) return closeSignaturePad();
  const b = e.target.closest("[data-m],[data-f],[data-i]");
  if (!b) return;
  if (b.dataset.m) spMode(b.dataset.m);
  else if (b.dataset.f) {
    signaturePad.font = b.dataset.f;
    document.querySelectorAll("#sp [data-f]").forEach(x => x.classList.toggle("on", x === b));
    spDraw();
  } else {
    signaturePad.ink = b.dataset.i;
    document.querySelectorAll("#sp [data-i]").forEach(x => x.classList.toggle("on", x === b));
    spProc();
    spDraw();
  }
});
padCanvas().addEventListener("pointerdown", e => {
  if (signaturePad.mode !== "draw") return;
  e.preventDefault();
  padCanvas().setPointerCapture(e.pointerId);
  signaturePad.cur = { pts: [spPt(e)], w: +$("#spW").value * 1.6 };
  signaturePad.strokes.push(signaturePad.cur);
  spDraw();
});
padCanvas().addEventListener("pointermove", e => {
  if (!signaturePad.cur) return;
  signaturePad.cur.pts.push(spPt(e));
  spDraw();
});
["pointerup", "pointercancel"].forEach(t =>
  padCanvas().addEventListener(t, () => {
    signaturePad.cur = null;
  })
);
$("#spT").addEventListener("input", spDraw);
$("#spUndo").onclick = () => {
  signaturePad.strokes.pop();
  spDraw();
};
$("#spClr").onclick = () => {
  signaturePad.strokes = [];
  spDraw();
};
$("#spPick").onclick = () => $("#spFile").click();
$("#spFile").onchange = e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const u = URL.createObjectURL(f),
    im = new Image();
  im.onload = () => {
    if (!im.naturalWidth) {
      toast("Immagine non leggibile");
      return;
    }
    const c = document.createElement("canvas");
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    c.getContext("2d").drawImage(im, 0, 0);
    signaturePad.src = c;
    $("#spFn").textContent = f.name;
    spProc();
    spDraw();
    URL.revokeObjectURL(u);
  };
  im.onerror = () => {
    toast("Immagine non leggibile");
    URL.revokeObjectURL(u);
  };
  im.src = u;
};
$("#spx").onclick = closeSignaturePad;
$("#spNo").onclick = closeSignaturePad;
$("#spSave").onclick = () => {
  const src = signaturePad.mode === "img" ? signaturePad.imgc : padCanvas(),
    c = src && cropSignature(src);
  if (!c) {
    toast("Prima crea la firma");
    return;
  }
  signatures.list.push({
    id: "s" + Date.now().toString(36),
    cv: c,
    ar: c.width / c.height,
    url: c.toDataURL("image/png")
  });
  const ok = saveSignatures();
  renderSigs();
  closeSignaturePad();
  if (ok)
    toast(
      autosave.on ? "Firma salvata ✦" : "Firma pronta. In modalità anonima non viene salvata: sparisce quando chiudi"
    );
};
$("#sigNew").onclick = openSignaturePad;
$("#plNew").onclick = openSignaturePad;
$("#sigl").addEventListener("click", e => {
  const d = e.target.closest("[data-del]");
  if (!d) return;
  guard("Elimina la firma salvata e rimuovila da tutte le pagine dove l’hai posizionata", () => {
    signatures.list = signatures.list.filter(s => s.id !== d.dataset.del);
    signatures.items = signatures.items.filter(i => i.sid !== d.dataset.del);
    saveSignatures();
    renderSigs();
    render();
  });
});
/* --- posizionamento su anteprima --- */
function openSignatureEditor() {
  if (!signatures.list.length) {
    toast("Crea prima una firma");
    return;
  }
  if (!pages.length) {
    toast("Aggiungi prima un PDF");
    return;
  }
  const f = pages.findIndex(p => hasSignature(p));
  signatures.cur = f >= 0 ? f : pages.length - 1;
  signatures.sel = null;
  editStart();
  $("#pl").classList.remove("hide");
  showSignaturePage();
}
function closeSignatureEditor() {
  signatureToken++;
  editEnd();
  $("#pl").classList.add("hide");
  renderSigs();
  render();
}
async function showSignaturePage() {
  const tok = ++signatureToken,
    p = pages[signatures.cur];
  if (!p) return;
  if (signatureTask) {
    try {
      signatureTask.cancel();
    } catch (e) {}
    signatureTask = null;
  }
  $("#plNum").textContent = `Pagina ${signatures.cur + 1} di ${pages.length}`;
  const cv = $("#plcv"),
    dpr = Math.min(2, devicePixelRatio || 1),
    cw = $("#plwrap").clientWidth || 360;
  let vw = 595,
    vh = 842,
    pg = null;
  try {
    if (!p.blank && sources[p.src].doc) {
      pg = await sources[p.src].doc.getPage(p.n);
      const v = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
      vw = v.width;
      vh = v.height;
    } else if (p.blank) {
      const z = blankSize(pages.indexOf(p));
      vw = p.rot % 180 ? z[1] : z[0];
      vh = p.rot % 180 ? z[0] : z[1];
    } else if (p.rot % 180) {
      vw = 842;
      vh = 595;
    }
  } catch (e) {
    pg = null;
  }
  if (tok !== signatureToken) return;
  signaturePageRatio = vh / vw;
  const sc = (cw * dpr) / vw;
  cv.width = Math.round(vw * sc);
  cv.height = Math.round(vh * sc);
  const x = cv.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, cv.width, cv.height);
  showSignatures();
  if (pg) {
    try {
      signatureTask = pg.render({
        canvasContext: x,
        viewport: pg.getViewport({ scale: sc, rotation: (pg.rotate + p.rot) % 360 })
      });
      await signatureTask.promise;
    } catch (e) {}
  }
}
let signaturePageRatio = 1.41; /* altezza/larghezza della pagina mostrata */
/* larghezza della firma in % della pagina mostrata: se la pagina è girata di lato, w si riferisce all'altra misura */
const signatureWidth = (it, q) => it.w * (q % 2 ? signaturePageRatio : 1) * 100 + "%";
function showSignatures() {
  const ov = $("#plov"),
    p = pages[signatures.cur];
  ov.innerHTML = "";
  if (!p) return;
  for (const it of signatures.items.filter(i => i.pid === p.id)) {
    const sg = signatures.list.find(s => s.id === it.sid);
    if (!sg) continue;
    const d = document.createElement("div");
    d.className = "sgi" + (signatures.sel === it.id ? " sel" : "");
    d.dataset.id = it.id;
    const q = turns(it, p),
      [x, y] = toView(it.cx, it.cy, q);
    d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${signatureWidth(it, q)};transform:translate(-50%,-50%) rotate(${q * 90}deg)`;
    d.innerHTML = `<img src="${sg.url}" alt="Firma" draggable="false"><button class="sgx" aria-label="Rimuovi">✕</button><span class="sgr"></span>`;
    ov.appendChild(d);
  }
  selectSignature(signatures.sel && signatures.items.some(i => i.id === signatures.sel) ? signatures.sel : null);
}
function selectSignature(id) {
  signatures.sel = id;
  document.querySelectorAll("#plov .sgi").forEach(x => x.classList.toggle("sel", x.dataset.id === id));
  $("#plcopy").classList.toggle("hide", !id);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
$("#plov").addEventListener("pointerdown", e => {
  const d = e.target.closest(".sgi");
  if (!d) {
    selectSignature(null);
    return;
  }
  if (e.target.closest(".sgx")) return;
  const it = signatures.items.find(i => i.id === d.dataset.id);
  if (!it) return;
  selectSignature(it.id);
  const r = $("#plov").getBoundingClientRect(),
    q = turns(it, pages[signatures.cur]),
    [vx, vy] = toView(it.cx, it.cy, q);
  signatureDrag = {
    it,
    d,
    r,
    q,
    vx,
    vy,
    rs: !!e.target.closest(".sgr"),
    ox: (e.clientX - r.left) / r.width - vx,
    oy: (e.clientY - r.top) / r.height - vy
  };
  d.setPointerCapture(e.pointerId);
  e.preventDefault();
});
$("#plov").addEventListener("pointermove", e => {
  if (!signatureDrag) return;
  const { it, d, r, q } = signatureDrag,
    x = (e.clientX - r.left) / r.width,
    y = (e.clientY - r.top) / r.height;
  if (signatureDrag.rs) {
    it.w = clamp(2 * Math.abs(q % 2 ? y - signatureDrag.vy : x - signatureDrag.vx), 0.06, 0.95);
    d.style.width = signatureWidth(it, q);
  } else {
    const nx = clamp(x - signatureDrag.ox, 0, 1),
      ny = clamp(y - signatureDrag.oy, 0, 1);
    [it.cx, it.cy] = fromView(nx, ny, q);
    d.style.left = nx * 100 + "%";
    d.style.top = ny * 100 + "%";
  }
});
["pointerup", "pointercancel"].forEach(t =>
  $("#plov").addEventListener(t, () => {
    signatureDrag = null;
  })
);
$("#plov").addEventListener("click", e => {
  const b = e.target.closest(".sgx");
  if (!b) return;
  const id = b.closest(".sgi").dataset.id;
  guard(`Rimuovi la firma dalla pagina ${signatures.cur + 1}`, () => {
    signatures.items = signatures.items.filter(i => i.id !== id);
    signatures.sel = null;
    showSignatures();
  });
});
$("#plsig").addEventListener("click", e => {
  const b = e.target.closest("[data-sid]");
  if (!b) return;
  const p = pages[signatures.cur];
  if (!p) return;
  const n = signatures.items.filter(i => i.pid === p.id).length,
    id = "i" + ++lastUid;
  signatures.items.push({
    id,
    sid: b.dataset.sid,
    pid: p.id,
    o: p.rot,
    cx: clamp(0.7 - n * 0.03, 0.2, 0.8),
    cy: clamp(0.86 - n * 0.05, 0.15, 0.9),
    w: 0.3
  });
  signatures.sel = id;
  showSignatures();
});
$("#plCp").onclick = () => {
  const it = signatures.items.find(i => i.id === signatures.sel);
  if (!it) return;
  const tg = [...rangeSet($("#plRg").value, pages.length)].filter(i => pages[i] && pages[i].id !== it.pid);
  if (!tg.length) {
    toast("Scrivi le pagine, per esempio: tutte, 2-4, ultima");
    return;
  }
  guard(`Copia la firma sulle pagine: ${tg.map(i => i + 1).join(", ")}`, () => {
    for (const i of tg) {
      const pid = pages[i].id;
      if (
        !signatures.items.some(
          x => x.pid === pid && x.sid === it.sid && Math.abs(x.cx - it.cx) < 0.02 && Math.abs(x.cy - it.cy) < 0.02
        )
      )
        signatures.items.push({
          id: "i" + ++lastUid,
          sid: it.sid,
          pid,
          o: (pages[i].rot - turns(it, pages[signatures.cur]) * 90 + 360) % 360,
          cx: it.cx,
          cy: it.cy,
          w: it.w
        });
    }
    toast(`Firma copiata su ${tg.length} pagin${tg.length === 1 ? "a" : "e"}`);
  });
};
$("#plPrev").onclick = () => {
  if (signatures.cur > 0) {
    signatures.cur--;
    signatures.sel = null;
    showSignaturePage();
  }
};
$("#plNext").onclick = () => {
  if (signatures.cur < pages.length - 1) {
    signatures.cur++;
    signatures.sel = null;
    showSignaturePage();
  }
};
$("#plx").onclick = closeSignatureEditor;
$("#pl").onclick = e => {
  if (e.target === $("#pl")) closeSignatureEditor();
};
$("#sigPlace").onclick = openSignatureEditor;
let signatureResizeTimer;
window.addEventListener("resize", () => {
  if (!$("#pl").classList.contains("hide")) {
    clearTimeout(signatureResizeTimer);
    signatureResizeTimer = setTimeout(showSignaturePage, 250);
  }
});
