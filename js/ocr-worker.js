/* PDF·MIX — riconoscimento del testo (OCR) con Tesseract, tutto nel dispositivo.
   Funziona in due modi:
   - come Web Worker (sul sito): non blocca la pagina;
   - come script normale (aprendo index.html dal disco, dove i browser non avviano worker).
   Riceve l'immagine di una pagina (PNG) e restituisce il testo. Nessun dato esce dal dispositivo. */
(function () {
  "use strict";
  var isWorker = typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope;
  var SIMD = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
  ]);
  var CORE = function () {
    var simd = false;
    try {
      simd = WebAssembly.validate(SIMD);
    } catch (e) {}
    return simd ? "tesseract-core-simd-lstm-7.0.0.wasm.js" : "tesseract-core-lstm-7.0.0.wasm.js";
  };
  var mod = null,
    api = null,
    cur = "",
    queue = Promise.resolve(),
    have = {};

  /* prepara il motore per una lingua ("ita", "eng" o "ita+eng"); i modelli si scaricano solo quando servono.
     load(nome) carica uno script della cartella ocr/ (importScripts nel worker, <script> nella pagina) */
  function start(load, lang) {
    var r = queue.then(function () {
      return prepare(load, lang);
    });
    queue = r.catch(function () {});
    return r;
  }
  async function prepare(load, lang) {
    if (!/^(ita|eng|ita\+eng)$/.test(lang)) throw new Error("lingua non prevista");
    if (!mod) {
      await load(CORE());
      mod = await self.TesseractCore({});
    }
    var ls = lang.split("+");
    for (var k = 0; k < ls.length; k++) {
      if (have[ls[k]]) continue;
      await load(ls[k] + ".traineddata.js");
      var bin = atob(self.OCR_DATA[ls[k]]),
        u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      delete self.OCR_DATA[ls[k]];
      mod.FS.writeFile("/" + ls[k] + ".traineddata", u);
      have[ls[k]] = true;
    }
    if (cur === lang) return;
    if (!api) api = new mod.TessBaseAPI();
    cur = "";
    if (api.Init(null, lang)) throw new Error("modello di lingua non caricato");
    api.SetVariable("tessedit_pageseg_mode", "3");
    api.SetVariable("user_defined_dpi", "300");
    cur = lang;
  }
  /* ---- pulizia del testo riconosciuto ----
     Granelli, bordi e pieghe di una scansione diventano segni sparsi (; . * | ‘). Il motore se ne dice spesso sicuro,
     ma li tradisce la dimensione: sono molto più piccoli (o molto più alti) delle lettere della stessa riga.
     tsv = una riga per parola, con posizione, misure e sicurezza. La punteggiatura vera è attaccata a una parola. */
  function median(a) {
    a.sort(function (x, y) {
      return x - y;
    });
    return a.length ? a[a.length >> 1] : 0;
  }
  function wordHeights(words) {
    return words
      .filter(function (w) {
        return /[\p{L}\p{N}]{3}/u.test(w.t);
      })
      .map(function (w) {
        return w.h;
      });
  }
  function isNoise(w, H) {
    var size = Math.max(w.w, w.h);
    if (/[\p{L}\p{N}]/u.test(w.t))
      return w.t.length < 3 && w.h < H * 0.3; /* prudente: meglio un segno in più che una parola in meno */
    if (/^[-–—]+$/.test(w.t)) return w.w < H * 0.3 || w.h > H;
    if (/^[.,;:|¦'’‘`´~_^·]+$/.test(w.t)) return !/^(\.{3,}|…)$/.test(w.t);
    return size < H * 0.4 || w.h > H * 2.2 || w.c < 60;
  }
  function cleanTsv(tsv) {
    var lines = [],
      last = "";
    tsv.split("\n").forEach(function (row) {
      var c = row.split("\t");
      if (c[0] !== "5" || !(c[11] || "").trim()) return;
      var key = c[2] + "." + c[3] + "." + c[4];
      if (key !== last) lines.push({ par: c[2] + "." + c[3], words: [] });
      last = key;
      lines[lines.length - 1].words.push({ x: +c[6], w: +c[8], h: +c[9], c: +c[10], t: c[11].trim() });
    });
    var all = [];
    lines.forEach(function (l) {
      all = all.concat(wordHeights(l.words));
    });
    var page = median(all),
      out = "",
      par = null;
    lines.forEach(function (l) {
      var H = median(wordHeights(l.words)) || page,
        ws = l.words,
        first = ws[0],
        /* pallino di un elenco: segno piccolo ma non un granello, a inizio riga e vicino al testo */
        bullet =
          ws.length > 1 &&
          /^[^\p{L}\p{N}\-–—(«"“]$/u.test(first.t) &&
          first.h > H * 0.2 &&
          first.h < H * 0.7 &&
          ws[1].x - first.x - first.w < H * 2;
      if (bullet) ws = ws.slice(1);
      ws = ws.filter(function (w) {
        return !isNoise(w, H);
      });
      if (!ws.length) return;
      if (par !== null) out += par === l.par ? "\n" : "\n\n";
      par = l.par;
      out +=
        (bullet ? "• " : "") +
        ws
          .map(function (w) {
            return w.t;
          })
          .join(" ");
    });
    /* virgolette solo chiuse, mai aperte in tutta la pagina: macchie accanto alla punteggiatura */
    if (!/[«“"]/.test(out)) out = out.replace(/([.,;:!?])[»”]/g, "$1");
    return out;
  }
  function recognize(png) {
    mod.FS.writeFile("/input", png);
    if (api.SetImageFile(1, 0) === 1) throw new Error("immagine non leggibile");
    api.Recognize(null);
    var tsv = api.GetTSVText(0),
      text = tsv ? cleanTsv(tsv) : api.GetUTF8Text() || "",
      conf = api.MeanTextConf();
    api.Clear();
    try {
      mod.FS.unlink("/input");
    } catch (e) {}
    return { text: text, conf: conf };
  }

  if (isWorker) {
    var base = "../ocr/";
    self.onmessage = async function (e) {
      var m = e.data;
      try {
        await start(function (n) {
          importScripts(base + n);
          return Promise.resolve();
        }, m.lang);
        if (m.type === "init") {
          self.postMessage({ id: m.id, ok: true });
          return;
        }
        var r = recognize(new Uint8Array(m.png));
        self.postMessage({ id: m.id, ok: true, text: r.text, conf: r.conf });
      } catch (err) {
        self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) });
      }
    };
  } else {
    self.OcrLocal = {
      start: function (lang) {
        return start(function (n) {
          return new Promise(function (ok, ko) {
            var s = document.createElement("script");
            s.src = "ocr/" + n;
            s.onload = function () {
              ok();
            };
            s.onerror = function () {
              ko(new Error("file mancante: ocr/" + n));
            };
            document.head.appendChild(s);
          });
        }, lang);
      },
      recognize: function (png) {
        return recognize(png);
      }
    };
  }
})();
