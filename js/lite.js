/* 🪶 Alleggerisci pagine
   Misura quanto pesa ogni pagina, stima quanto peserà trasformata in immagine leggera
   e lascia scegliere quali alleggerire. La scelta resta sulla pagina (p.lite = livello, p.gray = grigio):
   la conversione vera avviene in buildPdf (js/app/build.js), con liteCanvas.
   Usa le variabili di js/app/: pages, sources, selection, LITE_LEVELS, liteCanvas, commit, render, toast, formatSize, escapeHtml, $. */
(() => {
  const LT = { ids: [], on: new Set(), lv: "mid", gray: false, run: 0, explicit: false };
  const OSZ = new Map(),
    ESZ = new Map(); /* cache: peso originale per pagina del file, stima per pagina+livello */
  const okPage = p => p && !p.blank;
  const byId = id => pages.find(p => p.id === id);

  /* peso di una pagina presa da sola (compresi i font e le immagini che usa): una stima, ma affidabile per confrontare */
  async function origSize(p) {
    const k = p.src + ":" + p.n;
    if (OSZ.has(k)) return OSZ.get(k);
    const S = sources[p.src];
    let n = null;
    try {
      if (S.lib) {
        const D = await PDFLib.PDFDocument.create();
        const [cp] = await D.copyPages(S.lib, [p.n - 1]);
        D.addPage(cp);
        n = (await D.save({ useObjectStreams: true })).length;
      } else if (S.buf && S.doc) n = Math.round(S.buf.byteLength / S.doc.numPages);
    } catch (e) {}
    OSZ.set(k, n);
    return n;
  }
  /* peso stimato dopo l'alleggerimento: si disegna davvero la pagina e si misura il JPEG */
  async function liteSize(p, lv, gray) {
    const k = `${p.src}:${p.n}:${p.rot}:${lv}:${gray ? 1 : 0}`;
    if (ESZ.has(k)) return ESZ.get(k);
    const S = sources[p.src];
    let n = null;
    try {
      if (S.doc) {
        const { c } = await liteCanvas(S.doc, p, redactRects(p), lv, gray);
        const b = await new Promise(r => c.toBlob(r, "image/jpeg", LITE_LEVELS[lv].q));
        n = b.size + 700;
        c.width = c.height = 0;
      }
    } catch (e) {}
    ESZ.set(k, n);
    return n;
  }

  function rowHTML(id) {
    const p = byId(id),
      i = pages.indexOf(p),
      o = OSZ.get(p.src + ":" + p.n),
      e = ESZ.get(`${p.src}:${p.n}:${p.rot}:${LT.lv}:${LT.gray ? 1 : 0}`);
    const on = LT.on.has(id),
      bad = on && o && e && e >= o * 0.9;
    return `<label class="ltr${on ? " on" : ""}${heavy(o) ? " heavy" : ""}" data-id="${id}"><input type="checkbox"${on ? " checked" : ""}><b>p. ${i + 1}</b><span class="ltsrc">${escapeHtml(sources[p.src].name)} · p.${p.n}</span><span class="ltw">${o == null ? "…" : formatSize(o)}</span><span class="lte">${!on ? "" : e == null ? "→ …" : bad ? `→ ${formatSize(e)} <em>non conviene</em>` : `→ <b>${formatSize(e)}</b>`}</span></label>`;
  }
  let MED = 0;
  const heavy = o => o != null && o >= 300 * 1024 && o >= MED * 1.5;
  function sumSync() {
    let a = 0,
      b = 0,
      n = 0,
      miss = false;
    for (const id of LT.on) {
      const p = byId(id);
      if (!p) continue;
      n++;
      const o = OSZ.get(p.src + ":" + p.n),
        e = ESZ.get(`${p.src}:${p.n}:${p.rot}:${LT.lv}:${LT.gray ? 1 : 0}`);
      if (o == null || e == null) {
        miss = true;
        continue;
      }
      a += o;
      b += Math.min(o, e);
    }
    $("#ltSum").innerHTML = !n
      ? "Nessuna pagina scelta"
      : `${n} pagin${n === 1 ? "a" : "e"} scelt${n === 1 ? "a" : "e"}` +
        (a ? ` · circa ${formatSize(a)} → <b>${formatSize(b)}</b>` : "") +
        (miss ? " · calcolo…" : "");
    $("#ltGo").disabled = !n && !LT.ids.some(id => byId(id) && byId(id).lite);
    $("#ltGo").textContent = n ? `🪶 Alleggerisci ${n} pagin${n === 1 ? "a" : "e"}` : "🪶 Applica";
  }
  const rowsDraw = () => {
    $("#ltRows").innerHTML = LT.ids.map(rowHTML).join("");
    sumSync();
  };
  const rowSync = id => {
    const r = $(`#ltRows .ltr[data-id="${id}"]`);
    if (r) r.outerHTML = rowHTML(id);
    sumSync();
  };

  /* misura in sottofondo: prima i pesi originali di tutte le pagine, poi le stime delle pagine scelte.
   Se l'utente cambia livello o scelta, il giro vecchio si ferma (LT.run). */
  async function measure() {
    const run = ++LT.run;
    for (const id of LT.ids) {
      const p = byId(id);
      if (!p || OSZ.has(p.src + ":" + p.n)) continue;
      await origSize(p);
      if (run !== LT.run) return;
      rowSync(id);
      await new Promise(r => setTimeout(r));
    }
    const ws = LT.ids
      .map(id => OSZ.get(byId(id).src + ":" + byId(id).n))
      .filter(x => x != null)
      .sort((a, b) => a - b);
    MED = ws.length ? ws[(ws.length - 1) >> 1] : 0;
    if (!LT.explicit && !LT.on.size && run === LT.run) {
      LT.ids.filter(id => heavy(OSZ.get(byId(id).src + ":" + byId(id).n))).forEach(id => LT.on.add(id));
    }
    if (run !== LT.run) return;
    rowsDraw();
    if (!LT.explicit && !LT.on.size)
      $("#ltSum").innerHTML = "Nessuna pagina molto più pesante delle altre: scegli tu quali alleggerire";
    for (const id of LT.ids) {
      if (!LT.on.has(id)) continue;
      const p = byId(id);
      await liteSize(p, LT.lv, LT.gray);
      if (run !== LT.run) return;
      rowSync(id);
      await new Promise(r => setTimeout(r));
    }
  }

  function lvDraw() {
    $("#ltLv").innerHTML = Object.entries(LITE_LEVELS)
      .map(
        ([k, v]) =>
          `<label class="ltl${LT.lv === k ? " on" : ""}"><input type="radio" name="ltlv" value="${k}"${LT.lv === k ? " checked" : ""}><b>${v.t}</b><small>${v.d}</small></label>`
      )
      .join("");
    $("#ltGray").checked = LT.gray;
  }
  /* apre il pannello per le pagine indicate (id); senza pagine: tutte, e propone da sole le più pesanti */
  function openLite(ids) {
    const all = !ids || !ids.length;
    LT.ids = (all ? pages.map(p => p.id) : ids).filter(id => okPage(byId(id)));
    if (!LT.ids.length) {
      toast("Non ci sono pagine da alleggerire (le pagine bianche pesano già pochissimo)");
      return;
    }
    LT.explicit = !all;
    const cur = LT.ids.map(byId).find(p => p.lite);
    LT.lv = cur ? cur.lite : "mid";
    LT.gray = cur ? !!cur.gray : false;
    LT.on = new Set(LT.ids.filter(id => !all || byId(id).lite));
    $("#ltt").textContent = all
      ? "🪶 Alleggerisci pagine"
      : `🪶 Alleggerisci ${LT.ids.length === 1 ? "la pagina " + (pages.indexOf(byId(LT.ids[0])) + 1) : LT.ids.length + " pagine"}`;
    $("#ltHeavy").classList.toggle("hide", LT.ids.length < 3);
    $("#ltOff").classList.toggle("hide", !LT.ids.some(id => byId(id).lite));
    lvDraw();
    rowsDraw();
    $("#lt").classList.remove("hide");
    $("#ltGo").focus();
    measure();
  }
  function closeLite() {
    LT.run++;
    $("#lt").classList.add("hide");
  }
  function apply(clear) {
    const scope = new Set(LT.ids),
      ch = pages.filter(
        p =>
          scope.has(p.id) && (clear ? !!p.lite : LT.on.has(p.id) ? p.lite !== LT.lv || !!p.gray !== LT.gray : !!p.lite)
      );
    closeLite();
    if (!ch.length) {
      toast("Nessuna modifica");
      return;
    }
    commit();
    pages = pages.map(p => {
      if (!scope.has(p.id)) return p;
      const q = { ...p };
      if (!clear && LT.on.has(p.id)) {
        q.lite = LT.lv;
        q.gray = LT.gray;
      } else {
        delete q.lite;
        delete q.gray;
      }
      return q;
    });
    render();
    const n = clear ? ch.length : LT.on.size;
    toast(
      clear || !LT.on.size
        ? `Alleggerimento tolto da ${ch.length} pagin${ch.length === 1 ? "a" : "e"}. ↶ Indietro per annullare`
        : `🪶 ${n} pagin${n === 1 ? "a" : "e"} alleggerit${n === 1 ? "a" : "e"} (${LITE_LEVELS[LT.lv].t.toLowerCase()}${LT.gray ? ", in grigio" : ""}): il peso finale lo vedi nell’anteprima`
    );
  }

  $("#ltbtn").onclick = () => openLite(selection.size ? pages.filter(p => selection.has(p.id)).map(p => p.id) : null);
  $("#ltx").onclick = closeLite;
  $("#lt").addEventListener("click", e => {
    if (e.target === $("#lt")) closeLite();
  });
  $("#ltLv").addEventListener("change", e => {
    LT.lv = e.target.value;
    lvDraw();
    rowsDraw();
    measure();
  });
  $("#ltGray").onchange = e => {
    LT.gray = e.target.checked;
    rowsDraw();
    measure();
  };
  $("#ltRows").addEventListener("change", e => {
    const r = e.target.closest(".ltr");
    if (!r) return;
    const id = +r.dataset.id;
    e.target.checked ? LT.on.add(id) : LT.on.delete(id);
    rowSync(id);
    measure();
  });
  $("#ltAllOn").onclick = () => {
    LT.ids.forEach(id => LT.on.add(id));
    rowsDraw();
    measure();
  };
  $("#ltAllOff").onclick = () => {
    LT.on.clear();
    rowsDraw();
  };
  $("#ltHeavy").onclick = () => {
    LT.on = new Set(LT.ids.filter(id => heavy(OSZ.get(byId(id).src + ":" + byId(id).n))));
    rowsDraw();
    if (!LT.on.size) $("#ltSum").textContent = "Nessuna pagina è molto più pesante delle altre";
    measure();
  };
  $("#ltGo").onclick = () => apply(false);
  $("#ltOff").onclick = () => apply(true);
  window.openLite = openLite;
  window.closeLite = closeLite;
})();
