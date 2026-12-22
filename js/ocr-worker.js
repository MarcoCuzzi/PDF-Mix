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
  function recognize(png) {
    mod.FS.writeFile("/input", png);
    if (api.SetImageFile(1, 0) === 1) throw new Error("immagine non leggibile");
    api.Recognize(null);
    var text = api.GetUTF8Text() || "",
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
