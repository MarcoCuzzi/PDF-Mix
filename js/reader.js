/* PDF·MIX — «📖 Leggi»: il testo delle pagine e la lettura ad alta voce.
   - Pagine con testo vero: il testo si prende dal PDF (pdf.js).
   - Pagine scansionate o da foto: riconoscimento del testo (OCR) con Tesseract, nel dispositivo
     (js/ocr-worker.js + cartella ocr/, scaricati solo la prima volta che servono).
   - Lettura ad alta voce con la sintesi vocale del dispositivo (speechSynthesis).
   Usa le funzioni e i dati di js/app/ (pages, sources, $, toast, escapeHtml, selectedIndexes…). */
(() => {
  "use strict";

  /* ---------- testo dalle pagine ---------- */
  const TXT = new Map(); /* cache: "file:pagina:rotazione" → {kind,text} */
  const keyOf = p => `${p.src}:${p.n}:${p.rot}`;

  /* ricompone le righe in paragrafi: unisce le parole spezzate col trattino e le righe dello stesso paragrafo */
  const BULLET = /^[•●▪■◦‣]\s/;
  /* toglie da una riga i caratteri che non sono testo: invisibili, simboli di font speciali, puntini degli indici */
  function cleanLine(l) {
    return l
      .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
      .replace(/[\uFB00-\uFB06]/g, c => c.normalize("NFKC"))
      .replace(/^\s*[\uE000-\uF8FF]\s*/, "• ")
      .replace(/[\uE000-\uF8FF]/g, " ")
      .replace(/(?:\s*[.·_…]){5,}/g, " … ")
      .replace(/\s+([,;.])(?=\s|$)/g, "$1")
      .replace(/([,;])(?:\s*[,;])+/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }
  function tidy(lines) {
    const L = lines.map(cleanLine);
    const max = Math.max(1, ...L.map(l => l.length));
    const paras = [];
    let cur = "",
      gap = false;
    L.forEach((l, i) => {
      if (!l) {
        gap = true;
        return;
      }
      /* riga vuota: nuovo paragrafo, a meno che la frase prima non sia finita e quella dopo cominci minuscola */
      if (gap && cur && !(!/[.!?…:]$/.test(cur) && /^[a-zà-ÿ]/.test(l))) {
        paras.push(cur);
        cur = "";
      }
      gap = false;
      if (cur && BULLET.test(l)) {
        paras.push(cur);
        cur = "";
      }
      if (!cur) cur = l;
      else if (/[A-Za-zÀ-ÿ]-$/.test(cur) && /^[a-zà-ÿ]/.test(l)) cur = cur.slice(0, -1) + l;
      else cur += " " + l;
      const short = l.length < max * 0.72,
        end = /[.!?…:»"”)]$/.test(l),
        nx = L[i + 1] || "";
      /* titolo: riga corta, senza punteggiatura finale, seguita da una riga che comincia maiuscola */
      const title =
        l.length < max * 0.5 && !/[,;:\-–]$/.test(l) && !end && /^[A-ZÀ-Ý0-9«"“]/.test(nx) && /^[A-ZÀ-Ý0-9]/.test(l);
      if ((end && short) || title) {
        paras.push(cur);
        cur = "";
      }
    });
    if (cur) paras.push(cur);
    return paras.join("\n\n");
  }
  async function pdfText(pg) {
    const tc = await pg.getTextContent(),
      lines = [];
    let cur = "";
    for (const it of tc.items) {
      if (!("str" in it)) continue;
      cur += it.str;
      if (it.hasEOL) {
        lines.push(cur);
        cur = "";
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /* ---------- motore OCR: nel worker sul sito, nella pagina aprendo il file dal disco ---------- */
  const OCR = { w: null, ready: null, q: new Map(), id: 0 };
  function ocrCall(msg, tr) {
    return new Promise((ok, ko) => {
      const id = ++OCR.id;
      OCR.q.set(id, { ok, ko });
      OCR.w.postMessage({ ...msg, id }, tr || []);
    });
  }
  /* lingua delle scansioni: "ita", "eng" o "ita+eng" */
  const OLANG = { ita: "Italiano", eng: "Inglese", "ita+eng": "Italiano + inglese" };
  let ocrLang = "ita";
  try {
    const l = localStorage.getItem("pdfmix_ocrlang");
    if (OLANG[l]) ocrLang = l;
  } catch (e) {}
  function ocrReady() {
    if (OCR.ready) return OCR.ready;
    OCR.ready = (async () => {
      if (location.protocol.startsWith("http")) {
        try {
          const w = new Worker("js/ocr-worker.js");
          OCR.w = w;
          w.onmessage = e => {
            const r = OCR.q.get(e.data.id);
            if (!r) return;
            OCR.q.delete(e.data.id);
            e.data.ok ? r.ok(e.data) : r.ko(new Error(e.data.error));
          };
          w.onerror = e => {
            for (const r of OCR.q.values()) r.ko(new Error(e.message || "errore del riconoscimento"));
            OCR.q.clear();
          };
          await ocrCall({ type: "init", lang: ocrLang });
          return;
        } catch (e) {
          if (OCR.w) OCR.w.terminate();
          OCR.w = null;
        }
      }
      await new Promise((ok, ko) => {
        const s = document.createElement("script");
        s.src = "js/ocr-worker.js";
        s.onload = ok;
        s.onerror = () => ko(new Error("file mancante"));
        document.head.appendChild(s);
      });
    })();
    OCR.ready.catch(() => {
      OCR.ready = null;
    });
    return OCR.ready;
  }
  async function ocrPage(pg, rot) {
    const v1 = pg.getViewport({ scale: 1, rotation: rot }),
      sc = Math.min(4, 2200 / Math.max(v1.width, v1.height)),
      v = pg.getViewport({ scale: sc, rotation: rot });
    const c = document.createElement("canvas");
    c.width = Math.round(v.width);
    c.height = Math.round(v.height);
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: x, viewport: v }).promise;
    pg.cleanup();
    const buf = await (await new Promise(r => c.toBlob(r, "image/png"))).arrayBuffer();
    c.width = c.height = 0;
    await ocrReady();
    if (OCR.w) return (await ocrCall({ type: "rec", lang: ocrLang, png: buf }, [buf])).text;
    await self.OcrLocal.start(ocrLang);
    await new Promise(r => setTimeout(r, 30));
    return self.OcrLocal.recognize(new Uint8Array(buf)).text;
  }
  const ocrOk = () => {
    try {
      return localStorage.getItem("pdfmix_ocr") === "1";
    } catch (e) {
      return false;
    }
  };

  /* ---------- finestra del lettore ---------- */
  let RTok = 0,
    RIdx = [];
  const LR = () => $("#lr");
  function splitSent(par) {
    const out = [];
    for (const s of par.split(/(?<=[.!?…;:])\s+(?=[«"“A-ZÀ-Ý0-9(])/)) {
      if (s.length <= 220) {
        if (s.trim()) out.push(s.trim());
        continue;
      }
      let rest = s;
      while (rest.length > 220) {
        let k = rest.lastIndexOf(", ", 200);
        if (k < 80) k = rest.lastIndexOf(" ", 200);
        if (k < 40) k = 200;
        out.push(rest.slice(0, k + 1).trim());
        rest = rest.slice(k + 1);
      }
      if (rest.trim()) out.push(rest.trim());
    }
    return out;
  }
  function secHTML(i, r) {
    const head = `<h4>Pagina ${i + 1}${r.kind === "ocr" ? ' <small title="Testo riconosciuto dall’immagine: può contenere errori">· riconosciuto</small>' : ""}</h4>`;
    if (r.kind === "blank") return head + `<p class="lrnote">Pagina bianca.</p>`;
    if (!r.text.trim()) return head + `<p class="lrnote">Nessun testo trovato.</p>`;
    return (
      head +
      r.text
        .split(/\n{2,}/)
        .map(
          par =>
            `<p>${splitSent(par)
              .map(s => `<span class="s">${escapeHtml(s)}</span>`)
              .join(" ")}</p>`
        )
        .join("")
    );
  }
  function setSec(i, html) {
    const s = $("#lrText").querySelector(`section[data-i="${i}"]`);
    if (s) s.innerHTML = html;
  }
  function prog(t) {
    $("#lrProg").innerHTML = t;
  }

  async function openReader(opt = {}) {
    if (!pages.length) return;
    ttsStop();
    const sel = Array.isArray(opt.idx) ? opt.idx : selectedIndexes();
    RIdx = sel.length ? sel : pages.map((_, i) => i);
    const tok = ++RTok;
    LR().classList.remove("hide");
    $("#lrSub").textContent = sel.length
      ? `${RIdx.length} pagin${RIdx.length === 1 ? "a selezionata" : "e selezionate"}`
      : `tutte le ${RIdx.length} pagine`;
    $("#lrText").innerHTML = RIdx.map(
      i => `<section data-i="${i}"><h4>Pagina ${i + 1}</h4><p class="lrnote">⏳</p></section>`
    ).join("");
    voicesFill();
    const need = [];
    for (const i of RIdx) {
      if (tok !== RTok) return;
      const p = pages[i];
      if (p.blank) {
        setSec(i, secHTML(i, { kind: "blank", text: "" }));
        continue;
      }
      const k = keyOf(p);
      if (TXT.has(k)) {
        setSec(i, secHTML(i, TXT.get(k)));
        continue;
      }
      try {
        const pg = await sources[p.src].doc.getPage(p.n),
          lines = await pdfText(pg),
          t = lines.join("");
        if (t.replace(/\s/g, "").length >= 25) {
          const r = { kind: "pdf", text: tidy(lines) };
          TXT.set(k, r);
          setSec(i, secHTML(i, r));
        } else {
          need.push(i);
          setSec(
            i,
            `<h4>Pagina ${i + 1}</h4><p class="lrnote">🖼 È un’immagine: serve il riconoscimento del testo.</p>`
          );
        }
      } catch (e) {
        setSec(i, `<h4>Pagina ${i + 1}</h4><p class="lrnote">Non riesco a leggere questa pagina.</p>`);
      }
    }
    prog("");
    if (need.length) {
      if (ocrOk()) runOcr(need, tok);
      else ocrAsk(need, tok);
      return;
    }
    ocrDone(tok);
  }
  /* scelta della lingua delle scansioni, con il pulsante per avviare (o rifare) il riconoscimento */
  function ocrBar(text, label, ix, tok) {
    prog(
      `${text} <label>Il documento è scritto in <select id="lrOcrL">${Object.entries(OLANG)
        .map(([k, v]) => `<option value="${k}"${k === ocrLang ? " selected" : ""}>${v}</option>`)
        .join("")}</select></label> <button class="btn cool" id="lrOcrGo">${label}</button>`
    );
    $("#lrOcrGo").onclick = () => {
      ocrLang = $("#lrOcrL").value;
      try {
        localStorage.setItem("pdfmix_ocr", "1");
        localStorage.setItem("pdfmix_ocrlang", ocrLang);
      } catch (e) {}
      ttsStop();
      runOcr(ix, tok);
    };
  }
  function ocrAsk(need, tok) {
    ocrBar(
      `<b>${need.length} pagin${need.length === 1 ? "a è un’immagine" : "e sono immagini"}</b> (scansioni o foto). Per leggerle serve il riconoscimento del testo: da 7 a 14 MB da scaricare una volta sola, secondo la lingua, poi funziona anche senza internet. Tutto resta sul tuo dispositivo. Scegli la lingua in cui è scritto: il testo non viene tradotto.`,
      "🔍 Riconosci il testo",
      need,
      tok
    );
  }
  /* a lavoro finito si può rifare con un'altra lingua */
  function ocrDone(tok) {
    const ix = RIdx.filter(i => {
      const p = pages[i];
      return p && !p.blank && (TXT.get(keyOf(p)) || {}).kind === "ocr";
    });
    if (tok !== RTok || !ix.length) return;
    ocrBar(
      `✓ Testo riconosciuto in ${ix.length} pagin${ix.length === 1 ? "a" : "e"}: può contenere errori. Se è in un’altra lingua, cambiala e riprova.`,
      "🔍 Riconosci di nuovo",
      ix,
      tok
    );
  }
  async function runOcr(need, tok) {
    let k = 0,
      fails = 0;
    for (const i of need) {
      if (tok !== RTok) return;
      k++;
      const p = pages[i];
      prog(
        k === 1 && !OCR.ready
          ? `⏳ Preparo il riconoscimento del testo (la prima volta scarica alcuni MB)…`
          : `⏳ Riconosco il testo: pagina ${k} di ${need.length}…`
      );
      try {
        const S = sources[p.src],
          pg = await S.doc.getPage(p.n);
        const txt = await ocrPage(pg, (pg.rotate + p.rot) % 360);
        if (tok !== RTok) return;
        const r = { kind: "ocr", text: tidy(txt.split("\n")) };
        TXT.set(keyOf(p), r);
        setSec(i, secHTML(i, r));
      } catch (e) {
        if (tok !== RTok) return;
        fails++;
        setSec(
          i,
          `<h4>Pagina ${i + 1}</h4><p class="lrnote">Riconoscimento non riuscito${e && e.message ? ": " + escapeHtml(e.message) : ""}.</p>`
        );
      }
    }
    if (!fails) ocrDone(tok);
    else if (tok === RTok)
      ocrBar(`Riconoscimento non riuscito in ${fails} pagin${fails === 1 ? "a" : "e"}.`, "🔍 Riprova", need, tok);
  }
  function closeReader() {
    RTok++;
    ttsStop();
    LR().classList.add("hide");
  }

  /* ---------- lettura ad alta voce ----------
   Usa le voci del dispositivo e del browser (speechSynthesis). Due famiglie:
   📱 sul dispositivo: il testo non esce dal dispositivo (scelta di base);
   ☁ online: più naturali, ma il browser manda il testo al suo servizio vocale (Microsoft, Google, Apple).
   Le voci online si usano solo dopo che l'utente le attiva leggendo l'avviso (VS.cloud). */
  const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const IT =
    /\b(il|lo|la|gli|le|che|di|del|della|dei|delle|per|non|una|uno|sono|con|nel|nella|anche|questo|questa|come|più|è)\b/gi;
  const EN = /\b(the|and|of|to|is|that|with|for|are|this|it|was|be|on|as|by|from|have|which|not|you)\b/gi;
  function detLang(t, def = "it") {
    const a = (t.match(IT) || []).length,
      b = (t.match(EN) || []).length;
    return b > a * 1.3 && b >= 3 ? "en" : a > b * 1.3 && a >= 3 ? "it" : def;
  }
  const LANGS = { it: "Italiano", en: "English" };
  const VQ = v =>
    /natural|neural|premium|enhanced|siri|wavenet|studio|journey/i.test(v.name + " " + v.voiceURI)
      ? 3
      : /google|microsoft/i.test(v.name)
        ? 2
        : 1;
  function voicesOf(l) {
    if (!canSpeak) return [];
    return speechSynthesis
      .getVoices()
      .filter(v => v.lang && v.lang.toLowerCase().startsWith(l))
      .sort(
        (a, b) => VQ(b) - VQ(a) || (b.localService ? 1 : 0) - (a.localService ? 1 : 0) || a.name.localeCompare(b.name)
      );
  }
  const VS = { lang: "auto", it: "", en: "", cloud: false };
  try {
    Object.assign(VS, JSON.parse(localStorage.getItem("pdfmix_tts") || "{}"));
  } catch (e) {}
  const vsSave = () => {
    try {
      localStorage.setItem("pdfmix_tts", JSON.stringify(VS));
    } catch (e) {}
  };
  const usable = v => v.localService || VS.cloud;
  const anyCloud = () =>
    canSpeak && speechSynthesis.getVoices().some(v => !v.localService && /^(it|en)/i.test(v.lang || ""));
  /* voce per una lingua: quella scelta (se permessa); altrimenti, con le voci online attive, la più naturale;
   altrimenti la migliore sul dispositivo */
  function voiceFor(l) {
    const vs = voicesOf(l).filter(usable);
    return vs.find(v => v.name === VS[l]) || vs[0] || null;
  }
  const vLabel = v =>
    v.name
      .replace(/^(Microsoft|Apple)\s+/, "")
      .replace(/\s*-\s*(Italian|English).*$/i, "")
      .replace(/\bOnline\b\s*/, "")
      .replace(/\s*\(Natural\)/i, "");
  const BRAND = () =>
    /Edg\//.test(navigator.userAgent)
      ? "Microsoft (Edge)"
      : /Chrome\//.test(navigator.userAgent)
        ? "Google (Chrome)"
        : /Safari\//.test(navigator.userAgent)
          ? "Apple (Safari)"
          : "il fornitore del browser";
  const UA = navigator.userAgent;
  const PLAT =
    /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1)
      ? "ios"
      : /Android/.test(UA)
        ? "android"
        : /Firefox\//.test(UA)
          ? "firefox"
          : "desk";
  /* dove si trovano voci migliori, per ogni tipo di dispositivo */
  const MORE = {
    ios: "<b>☁ Le voci online sono disponibili solo sul computer</b> (con Microsoft Edge o Google Chrome). Su iPhone e iPad si usano le voci 📱 locali di Apple. Per una voce più naturale scaricala: Impostazioni → Accessibilità → Contenuto letto ad alta voce → Voci → Italiano → una voce (es. Federica o Luca) in versione «Migliorata» o «Premium». Poi riapri PDF·MIX e sceglila qui sotto.",
    android:
      "<b>☁ Le voci online sono disponibili solo sul computer</b> (con Microsoft Edge o Google Chrome). Su Android si usano le voci 📱 locali installate sul telefono. Per una voce più naturale: Impostazioni → cerca «Sintesi vocale» → Servizi di sintesi vocale di Google → Installa dati vocali → Italiano → scarica una voce di qualità alta. Poi riapri PDF·MIX e sceglila qui sotto.",
    firefox:
      "<b>☁ Firefox non ha voci online.</b> Per attivarle apri PDF·MIX sul computer con Microsoft Edge (voci «Natural», le più realistiche) o con Google Chrome, poi 📖 Leggi → 🎙 Voce → tocca una voce con la scritta ☁ online e conferma.",
    desk: "<b>☁ Questo browser non ha voci online.</b> Per attivarle apri PDF·MIX con Microsoft Edge (voci «Natural», le più realistiche) o con Google Chrome, poi 📖 Leggi → 🎙 Voce → tocca una voce con la scritta ☁ online e conferma. Su Windows puoi anche aggiungere voci locali: Impostazioni → Ora e lingua → Voce."
  };
  function voiceBtnSync() {
    const b = $("#lrVoiceBtn");
    if (!b || !canSpeak) return;
    const l = VS.lang === "auto" ? "it" : VS.lang,
      v = voiceFor(l);
    b.innerHTML = `🎙 Voce: <span class="vn">${v ? escapeHtml(vLabel(v)) : "predefinita"}</span> <span class="vk">${!v ? "" : v.localService ? "📱 locale" : "☁ online"}</span>`;
    const h = $("#lrCloudHint");
    if (h) {
      const c = anyCloud(),
        open = !$("#lrVoices").classList.contains("hide");
      h.classList.toggle("hide", open || VS.cloud || VS.seen);
      $("#lrHintTxt").textContent = c
        ? "✦ Ci sono voci ☁ online più naturali: per attivarle tocca una di esse e conferma."
        : PLAT === "ios" || PLAT === "android"
          ? "🎙 Sul telefono ci sono solo voci 📱 locali: le voci ☁ online sono disponibili solo sul computer."
          : "🎙 Questo browser ha solo voci 📱 locali: le voci ☁ online ci sono con Edge o Chrome.";
      $("#lrCloudGo").textContent = c ? "Mostra le voci" : "Come avere una voce migliore";
    }
  }
  /* pannello voci: per ogni lingua l'elenco di TUTTE le voci, ognuna con l'etichetta 📱 locale o ☁ online.
   Si sceglie toccando la voce. Scegliere una voce online la prima volta apre l'avviso privacy:
   la voce si usa solo dopo «Usa questa voce». PEND = voce online in attesa di conferma. */
  let PEND = null;
  const voRow = (l, v, cur) => {
    const on = cur && v.name === cur.name,
      pend = PEND && PEND.v === v.name;
    return `<label class="vo${on ? " on" : ""}${pend ? " pend" : ""}"><input type="radio" name="vo_${l}" value="${escapeHtml(v.name)}"${on ? " checked" : ""}><span>${escapeHtml(vLabel(v))}</span>${VQ(v) >= 3 ? '<em title="Voce di qualità alta">✦ naturale</em>' : ""}${v.localService ? '<em class="lo" title="Funziona sul dispositivo: il testo non esce">📱 locale</em>' : '<em class="cl" title="Il testo va al servizio vocale del browser">☁ online</em>'}<button type="button" class="chip" data-try="${l}" data-v="${escapeHtml(v.name)}" title="Ascolta una frase di prova">▶ prova</button></label>`;
  };
  function voicesFill() {
    if (!canSpeak) {
      $("#lrPlay").disabled = true;
      $("#lrPlay").title = "Questo browser non sa leggere ad alta voce";
      $("#lrVoiceBtn").disabled = true;
      return;
    }
    $("#lrLang").value = VS.lang;
    voiceBtnSync();
    const box = $("#lrVoices");
    if (box.classList.contains("hide")) return;
    const vs = Object.keys(LANGS).map(l => ({ l, vs: voicesOf(l), cur: voiceFor(l) }));
    const nL = vs.reduce((a, x) => a + x.vs.filter(v => v.localService).length, 0),
      nC = vs.reduce((a, x) => a + x.vs.filter(v => !v.localService).length, 0);
    const ask = PEND
      ? `<div class="vask" id="vAsk"><p><b>☁ «${escapeHtml(PEND.label)}» è una voce online.</b> Il testo che ascolti verrà inviato, un paragrafo alla volta, al servizio vocale di <b>${BRAND()}</b>. PDF·MIX non lo riceve né lo conserva. Evitala per documenti riservati. <a href="#" data-priv>Informativa privacy</a></p><div class="pf"><button type="button" class="btn" id="vNo">Annulla</button><button type="button" class="btn cool" id="vYes">Usa questa voce</button></div></div>`
      : "";
    box.innerHTML =
      ask +
      (nC ? "" : `<p class="vnone">${MORE[PLAT]}</p>`) +
      `<p class="vstat">Su questo browser: <b>${nL} ${nL === 1 ? "voce locale" : "voci locali"}</b> 📱 (il testo non esce dal dispositivo) e <b>${nC} ${nC === 1 ? "voce online" : "voci online"}</b> ☁ (il testo va a ${BRAND()}).${VS.cloud ? ' Voci online consentite. <button type="button" class="chip" id="vOff">Torna alle sole voci locali</button>' : nC ? " <b>Per attivare una voce online:</b> tocca una voce con la scritta ☁ online qui sotto e conferma." : ""}</p>` +
      vs
        .map(
          ({ l, vs, cur }) =>
            `<div class="vg"><b>${LANGS[l]}</b>` +
            (vs.length
              ? vs.map(v => voRow(l, v, cur)).join("")
              : `<p class="lrnote">Nessuna voce ${LANGS[l].toLowerCase()} su questo browser.</p>`) +
            "</div>"
        )
        .join("") +
      `<p class="lrnote">✦ naturale = voce di qualità alta, più fluida. <a href="#" data-priv>Informativa privacy</a></p>`;
    if (PEND) $("#vAsk").scrollIntoView({ block: "nearest" });
  }
  function cloudSet(on) {
    VS.cloud = on;
    if (!on)
      for (const l of Object.keys(LANGS)) {
        const cur = voicesOf(l).find(v => v.name === VS[l]);
        if (cur && !cur.localService) VS[l] = "";
      }
    vsSave();
    voicesFill();
    ttsRestart();
    toast(on ? "☁ Voce online attiva" : "📱 Solo voci locali");
  }
  let VSIG = "";
  if (canSpeak)
    speechSynthesis.addEventListener?.("voiceschanged", () => {
      const g = speechSynthesis
        .getVoices()
        .map(v => v.name + (v.localService ? 1 : 0))
        .join("|");
      if (g === VSIG) return;
      VSIG = g;
      if (!LR().classList.contains("hide")) voicesFill();
    });
  const voicesToggle = open => {
    const b = $("#lrVoices");
    if (!VS.seen) {
      VS.seen = true;
      vsSave();
    }
    b.classList.toggle("hide", open === undefined ? undefined : !open);
    $("#lrVoiceBtn").setAttribute("aria-expanded", String(!b.classList.contains("hide")));
    voicesFill();
  };
  $("#lrVoiceBtn").onclick = () => voicesToggle();
  $("#lrCloudGo").onclick = () => voicesToggle(true);
  $("#lrVoices").addEventListener("change", e => {
    const r = e.target;
    if (!(r.name && r.name.startsWith("vo_"))) return;
    const l = r.name.slice(3),
      v = voicesOf(l).find(x => x.name === r.value);
    if (!v) return;
    if (!v.localService && !VS.cloud) {
      PEND = { l, v: v.name, label: vLabel(v) };
      voicesFill();
      return;
    }
    PEND = null;
    VS[l] = v.name;
    vsSave();
    voicesFill();
    ttsRestart();
    toast(`🎙 ${vLabel(v)} · ${v.localService ? "📱 locale" : "☁ online"}`);
  });
  $("#lrVoices").addEventListener("click", e => {
    if (e.target.closest("[data-priv]")) {
      e.preventDefault();
      window.openPrivacy && window.openPrivacy();
      return;
    }
    if (e.target.id === "vYes" && PEND) {
      const p = PEND;
      PEND = null;
      VS[p.l] = p.v;
      cloudSet(true);
      return;
    }
    if (e.target.id === "vNo") {
      PEND = null;
      voicesFill();
      return;
    }
    if (e.target.id === "vOff") {
      PEND = null;
      cloudSet(false);
      return;
    }
    const b = e.target.closest("[data-try]");
    if (!b) return;
    e.preventDefault();
    const v = speechSynthesis.getVoices().find(x => x.name === b.dataset.v);
    speechSynthesis.cancel();
    TTS.u = null;
    const u = new SpeechSynthesisUtterance(
      b.dataset.try === "en" ? "Hello! This is how I read your documents." : "Ciao! Così leggo i tuoi documenti."
    );
    if (v) {
      try {
        u.voice = v;
        u.lang = v.lang;
      } catch (err) {}
    }
    u.rate = +$("#lrRate").value || 1;
    speechSynthesis.speak(u);
    if (TTS.on) {
      TTS.on = false;
      $("#lrPlay").textContent = "▶ Continua";
      ttsMark();
    }
  });
  $("#lrLang").onchange = e => {
    VS.lang = e.target.value;
    vsSave();
    voiceBtnSync();
    ttsRestart();
  };

  /* la lettura procede a blocchi di frasi dello stesso paragrafo (meno pause tra una frase e l'altra);
   la frase evidenziata segue la voce quando il browser lo comunica (eventi «boundary») */
  const TTS = { on: false, i: 0, u: null };
  const spans = () => [...$("#lrText").querySelectorAll(".s")];
  /* lingua di un paragrafo, dal testo che si vede adesso: se il browser ha tradotto la pagina, è quella della traduzione */
  function paraLang(par) {
    const page = detLang(par.closest("section").textContent);
    return par.textContent.length > 60 ? detLang(par.textContent, page) : page;
  }
  /* testo da pronunciare: senza i simboli che la voce leggerebbe ad alta voce o che la farebbero inciampare */
  function spoken(t) {
    return t
      .replace(/[•●▪■◦‣*|¦_#~^`<>{}[\]\\]+/g, " ")
      .replace(/(^|\s)[^\p{L}\p{N}\s&%€$£+=]+(?=\s|$)/gu, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }
  function ttsMark(k) {
    const all = spans();
    all.forEach(s => s.classList.remove("now"));
    if (!TTS.on) return;
    const s = all[k === undefined ? TTS.i : k];
    if (!s) return;
    s.classList.add("now");
    const r = s.getBoundingClientRect(),
      box = $("#lrText").getBoundingClientRect();
    if (r.top < box.top + 20 || r.bottom > box.bottom - 30) s.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function ttsNext() {
    const all = spans();
    if (!TTS.on) return;
    if (TTS.i >= all.length) {
      ttsStop();
      toast("📖 Lettura finita");
      return;
    }
    const first = all[TTS.i],
      par = first.parentElement,
      grp = [first];
    let len = first.textContent.length;
    for (
      let k = TTS.i + 1;
      k < all.length && all[k].parentElement === par && len + all[k].textContent.length < 300;
      k++
    ) {
      grp.push(all[k]);
      len += all[k].textContent.length + 1;
    }
    const l = VS.lang === "auto" ? paraLang(par) : VS.lang,
      v = voiceFor(l);
    let text = "";
    const starts = [];
    for (const g of grp) {
      starts.push(text.length);
      const t = spoken(g.textContent);
      if (t) text += t + " ";
    }
    const base = TTS.i;
    if (!text) {
      TTS.i = base + grp.length;
      ttsNext();
      return;
    }
    ttsMark(base);
    const u = new SpeechSynthesisUtterance(text.trim());
    u.lang = l === "en" ? "en-US" : "it-IT";
    if (v) {
      try {
        u.voice = v;
        u.lang = v.lang;
      } catch (e) {}
    }
    u.rate = +$("#lrRate").value || 1;
    u.onboundary = e => {
      if (TTS.u !== u) return;
      let k = 0;
      while (k + 1 < starts.length && starts[k + 1] <= e.charIndex) k++;
      ttsMark(base + k);
    };
    u.onend = () => {
      if (TTS.on && TTS.u === u) {
        TTS.i = base + grp.length;
        ttsNext();
      }
    };
    u.onerror = e => {
      if (TTS.on && TTS.u === u && e.error !== "interrupted" && e.error !== "canceled") {
        TTS.i = base + grp.length;
        ttsNext();
      }
    };
    TTS.u = u;
    speechSynthesis.speak(u);
  }
  function ttsPlay(from) {
    if (!canSpeak) return;
    if (!spans().length) {
      toast("Non c’è ancora testo da leggere");
      return;
    }
    if (TTS.on && from === undefined) {
      ttsPause();
      return;
    }
    speechSynthesis.cancel();
    if (from !== undefined) TTS.i = from;
    TTS.on = true;
    $("#lrPlay").textContent = "⏸ Pausa";
    ttsNext();
  }
  /* la pausa ricomincia dalla frase evidenziata */
  function ttsPause() {
    const now = spans().findIndex(s => s.classList.contains("now"));
    if (now >= 0) TTS.i = now;
    TTS.on = false;
    TTS.u = null;
    if (canSpeak) speechSynthesis.cancel();
    $("#lrPlay").textContent = "▶ Continua";
    ttsMark();
  }
  function ttsStop() {
    TTS.on = false;
    TTS.u = null;
    TTS.i = 0;
    if (canSpeak) speechSynthesis.cancel();
    const b = $("#lrPlay");
    if (b) b.textContent = "▶ Ascolta";
    ttsMark();
  }
  function ttsRestart() {
    if (TTS.on) {
      const now = spans().findIndex(s => s.classList.contains("now"));
      if (now >= 0) TTS.i = now;
      speechSynthesis.cancel();
      TTS.u = null;
      ttsNext();
    }
  }

  $("#lrPlay").onclick = () => ttsPlay();
  $("#lrStop").onclick = ttsStop;
  $("#lrRate").onchange = e => {
    try {
      localStorage.setItem("pdfmix_rate", e.target.value);
    } catch (err) {}
    ttsRestart();
  };
  try {
    const r = localStorage.getItem("pdfmix_rate");
    if (r) $("#lrRate").value = r;
  } catch (e) {}
  $("#lrText").addEventListener("click", e => {
    const s = e.target.closest(".s");
    if (!s) return;
    ttsPlay(spans().indexOf(s));
  });
  $("#lrCopy").onclick = async () => {
    const t = RIdx.map(i => {
      const p = pages[i],
        r = p && !p.blank ? TXT.get(keyOf(p)) : null;
      return `— Pagina ${i + 1} —\n${r ? r.text : ""}`;
    }).join("\n\n");
    try {
      await navigator.clipboard.writeText(t);
      toast("Testo copiato ✦");
    } catch (e) {
      toast("Copia non riuscita");
    }
  };
  $("#lrbtn").onclick = () => openReader();
  $("#lrx").onclick = closeReader;
  LR().addEventListener("click", e => {
    if (e.target === LR()) closeReader();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && TTS.on && !/Android/i.test(navigator.userAgent)) ttsPause();
  });

  /* per gli altri file (menu della pagina, agenti IA, tasto Esc) */
  window.PdfReader = {
    open: openReader,
    close: closeReader,
    play: ttsPlay,
    stop: ttsStop,
    isOpen: () => !LR().classList.contains("hide"),
    speaking: () => TTS.on
  };
})();
