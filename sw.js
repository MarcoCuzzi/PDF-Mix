/* PDF·MIX — service worker: rende l'app installabile e utilizzabile senza internet.
   Strategia:
   - librerie, font e icone (nomi con versione, non cambiano): prima la copia salvata;
   - pagina, stile e codice dell'app: prima la rete (così si ha sempre l'ultima versione),
     la copia salvata solo se si è senza connessione.
   Non serve cambiare numeri di versione a ogni aggiornamento. Nessun PDF passa di qui:
   i file dell'utente non vengono mai salvati nella cache. */
const CACHE = "pdfmix-app";
const CORE = [
  "./",
  "manifest.webmanifest",
  "css/style.css",
  "css/phone.css",
  "css/desktop.css",
  "js/early.js",
  "js/app/state.js",
  "js/app/import.js",
  "js/app/pages.js",
  "js/app/drag.js",
  "js/app/preview.js",
  "js/app/build.js",
  "js/app/split.js",
  "js/app/labels.js",
  "js/app/redact.js",
  "js/app/export-images.js",
  "js/app/text.js",
  "js/app/forms.js",
  "js/app/password.js",
  "js/app/autosave.js",
  "js/app/ui.js",
  "js/app/settings.js",
  "js/app/watermark.js",
  "js/app/signatures.js",
  "js/app/start.js",
  "js/reader.js",
  "js/lite.js",
  "js/ocr-worker.js",
  "js/agent.js",
  "lib/pdf-lib.min.js",
  "lib/pdf-3.11.174.min.js",
  "lib/pdf.worker-3.11.174.min.js",
  "fonts/caveat-600.woff2",
  "fonts/caveat-700.woff2",
  "fonts/spacemono-400.woff2",
  "fonts/spacemono-700.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/favicon.svg",
  "llms.txt"
];
const STATIC = /\/(lib|fonts|icons|ocr)\//; /* ocr/: scaricata solo quando serve, poi resta per l'uso senza internet */

self.addEventListener("install", e => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches
      .keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", e => {
  const r = e.request,
    u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  if (STATIC.test(u.pathname)) {
    e.respondWith(
      caches.match(r).then(
        hit =>
          hit ||
          fetch(r).then(res => {
            if (res.ok) {
              const cp = res.clone();
              caches.open(CACHE).then(c => c.put(r, cp));
            }
            return res;
          })
      )
    );
    return;
  }
  /* solo la pagina dell'app si salva come "./": altri indirizzi aperti nel browser (llms.txt, README…) non la sostituiscono */
  const nav = r.mode === "navigate",
    home = nav && /\/(index\.html)?$/.test(u.pathname),
    key = home ? "./" : r;
  e.respondWith(
    fetch(r, { cache: "no-cache" })
      .then(res => {
        if (res.ok && !res.redirected && (home || !nav)) {
          const cp = res.clone();
          caches.open(CACHE).then(c => c.put(key, cp));
        }
        return res;
      })
      .catch(() =>
        caches
          .match(key, { ignoreSearch: true })
          .then(hit => hit || (nav ? caches.match("./") : undefined) || Response.error())
      )
  );
});
