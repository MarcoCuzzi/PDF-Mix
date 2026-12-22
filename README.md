# PDF-Mix
Work with PDF merge and edit. With special function for bigger files!

# PDF·MIX 📑

> Unisci, riordina, ruota e ritocca i tuoi file PDF direttamente nel browser. Senza caricare nulla su server esterni.

🔗 **Usa l'app online:** 
[https://pdf-mix.pages.dev/](https://pdf-mix.pages.dev/)
---

## ⚡ Caratteristiche

- **100% Client-Side & Riservato:** I tuoi documenti non lasciano mai il tuo dispositivo. L'intera elaborazione PDF avviene localmente tramite JavaScript nel tuo browser. Zero upload, zero log, zero rischi per la privacy.
- **Unisci e Riordina:** Trascina e rilascia per cambiare l'ordine delle pagine o unire documenti multipli in pochi secondi.
- **Strumenti Pagina:** Ruota (↺ / ↻), duplica o elimina pagine singole con anteprima visuale immediata.
- **Inserimento Pagine Bianche:** Aggiungi separatori o pagine vuote dove serve.
- **Zero Installazione:** Funziona su qualsiasi browser moderno desktop e mobile.

---

## 🛠️ Tecnologie utilizzate

- **HTML5 / CSS3** (layout flessibile, responsive e dark/light theme integrato)
- **Vanilla JavaScript** (architettura reattiva client-side priva di build step pesanti)
- **[pdf-lib](https://github.com/Hopding/pdf-lib)** (manipolazione e parsing dei documenti PDF)
- **[PDF.js](https://github.com/mozilla/pdf.js)** (lettura e disegno delle pagine: miniature e anteprima)
- **[pako](https://github.com/nodeca/pako)** (inclusa in pdf-lib: compressione e decompressione zlib/deflate)

---

## 💻 Utilizzo in locale

Se desideri utilizzarlo offline sul tuo computer:

1. Clona il repository:
   ```bash
git clone https://github.com/MarcoCuzzi/pdf-mix.git
```


## 🗂️ Struttura dei file

```
index.html          pagina e struttura dell'interfaccia
css/style.css       stile comune (temi chiaro/scuro, font, componenti)
css/phone.css       solo telefono (fino a 700 px): barra in basso, menu che salgono dal basso
css/desktop.css     solo computer (oltre 700 px): tutta la larghezza, anteprima grande, impostazioni laterali
js/app/             codice dell'app, un file per argomento, caricati in quest'ordine:
  state.js          stato condiviso (file, pagine, selezione) e funzioni di base
  import.js         aggiunta di PDF, immagini e foto
  pages.js          miniature e griglia delle pagine, Indietro/Avanti, azioni e selezione
  drag.js           trascinamento con mouse e tocco, scelta dei file, scorciatoie
  preview.js        anteprima del PDF finale e compressione delle foto
  build.js          creazione del PDF finale
  split.js          «Dividi» e creazione dello zip
  labels.js         numeri di pagina, intestazione, opzioni delle foto e metadati
  redact.js         «Oscura»: rettangoli neri
  export-images.js  esportazione delle pagine come immagini
  text.js           «Testo»: scritte sulle pagine
  forms.js          campi dei moduli
  password.js       PDF protetti da password
  autosave.js       salvataggio del lavoro sul dispositivo e modalità anonima
  ui.js             differenze telefono/computer, menu, installazione come app
  settings.js       impostazioni, conferme, informativa e avvisi
  watermark.js      filigrana
  signatures.js     firme: creazione e posizionamento
  start.js          avvio: si carica per ultimo tra i file dell'app
js/early.js         tema e modalità anonima applicati prima che la pagina si disegni
js/reader.js        «📖 Leggi»: testo delle pagine e lettura ad alta voce
js/lite.js          «🪶 Alleggerisci»: peso di ogni pagina e conversione in immagini leggere
js/ocr-worker.js    riconoscimento del testo (OCR) in un worker, o nella pagina aprendo il file dal disco
ocr/                Tesseract (WebAssembly) e modelli italiano e inglese, scaricati solo al primo uso
js/agent.js         strumenti per agenti IA (WebMCP e window.pdfmix)
llms.txt            istruzioni per gli agenti IA
lib/                librerie: pdf-lib (e una variante per i PDF protetti, caricata solo se serve) e pdf.js (3.11.174, con il suo worker)
fonts/              font Caveat e Space Mono (woff2) e relative licenze OFL
_headers            cache lunga su Cloudflare Pages per librerie e font
manifest.webmanifest e sw.js   app installabile (PWA) e funzionamento senza internet
icons/              icone dell'app e del browser
tests/              test automatici (Playwright), non servono per usare l'app
```

Per migliorare solo il telefono o solo il computer basta toccare il suo file CSS.
Gli strumenti della barra segnati con `data-tool` compaiono da soli nel menu «Altro» del telefono.

Nessun passaggio di build: i file vengono pubblicati così come sono.
Funziona anche senza internet: scarica il progetto e apri `index.html` con un doppio clic.
Per questo pdf.js resta alla 3.11.174 (le versioni nuove richiedono moduli JavaScript, che i browser non caricano dal disco):
la falla CVE-2024-4367 è chiusa con `isEvalSupported:false`, e una Content-Security-Policy nella pagina impedisce
`eval` e qualsiasi collegamento verso altri siti, anche aprendo il file dal disco.
Per aggiornare pdf.js cambia il numero di versione nel nome dei file in `lib/`
e nei riferimenti in `index.html` e `js/app/state.js`, così i browser scaricano la versione nuova.

## 🧪 Test

```bash
cd tests
npm install
npx playwright install chromium
npm test
```

Aprono l'app in un browser vero e controllano il PDF finale: oscuramento, rotazioni, firme, «Indietro», salvataggio,
modalità anonima. Partono da soli su GitHub a ogni modifica (`.github/workflows/test.yml`). Serve anche Python 3, per il server locale.

## ⚖️ Licenza e Proprietà Intellettuale
Un progetto di [Ciuchino's Team](https://ciuchinos-team-website.ciuchinosteam.workers.dev/).

Copyright © 2026 Marco Cuzzi (Github: @MarcoCuzzi). Tutti i diritti riservati.

Questo repository è reso pubblico a solo scopo dimostrativo, di studio personale e portfolio.

Non è consentito copiare, ridistribuire, modificare, concedere in sublicenza o ospitare questa applicazione su altri domini web o per scopi commerciali senza preventiva autorizzazione scritta dell'autore.

Le librerie e i font di terze parti inclusi (pdf-lib con pako e tslib al suo interno, PDF.js di Mozilla, font Caveat e Space Mono) rimangono di proprietà dei rispettivi autori e sono soggetti alle rispettive licenze open source permissive indicate nel file LICENSE.md.
