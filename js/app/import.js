/* PDF·MIX — aggiunta di PDF, immagini e foto */
/* ---- immagini e foto → pagine PDF ---- */
const imageOptions = { fmt: "a4", margin: 18 };
try {
  Object.assign(imageOptions, JSON.parse(localStorage.getItem("pdfmix_img") || "{}"));
} catch (e) {}
const isPdf = f => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
const isImg = f => /^image\/(jpeg|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
/* l'immagine diventa un PDF di una pagina; il browser applica già l'orientamento delle foto (EXIF) */
async function imgToPdf(f) {
  const u = URL.createObjectURL(f);
  try {
    const im = await new Promise((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = ko;
      i.src = u;
    });
    const w0 = im.naturalWidth,
      h0 = im.naturalHeight;
    if (!w0 || !h0) throw new Error("immagine vuota");
    const k = Math.min(1, 2400 / Math.max(w0, h0)),
      c = document.createElement("canvas");
    c.width = Math.round(w0 * k);
    c.height = Math.round(h0 * k);
    const png = /png$/i.test(f.type) || /\.png$/i.test(f.name),
      x = c.getContext("2d");
    if (!png) {
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
    }
    x.drawImage(im, 0, 0, c.width, c.height);
    const bl = await new Promise(r => c.toBlob(r, png ? "image/png" : "image/jpeg", 0.9));
    if (!bl) throw new Error("conversione non riuscita");
    const d = await PDFLib.PDFDocument.create(),
      ab = await bl.arrayBuffer(),
      e = png ? await d.embedPng(ab) : await d.embedJpg(ab);
    const m = +imageOptions.margin || 0,
      land = c.width > c.height;
    let pw, ph, iw, ih;
    if (imageOptions.fmt === "fit") {
      const s = 842 / Math.max(c.width, c.height);
      iw = c.width * s;
      ih = c.height * s;
      pw = iw + 2 * m;
      ph = ih + 2 * m;
    } else {
      const [a, b] = imageOptions.fmt === "letter" ? [612, 792] : [595.28, 841.89];
      [pw, ph] = land ? [b, a] : [a, b];
      const s = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height);
      iw = c.width * s;
      ih = c.height * s;
    }
    d.addPage([pw, ph]).drawImage(e, { x: (pw - iw) / 2, y: (ph - ih) / 2, width: iw, height: ih });
    d.setTitle(f.name);
    return (await d.save()).buffer;
  } finally {
    URL.revokeObjectURL(u);
  }
}
/* apre un file (PDF o immagine già convertita) come nuova fonte; null se l'utente rinuncia alla password */
async function openSource(name, buf, img) {
  const si = sources.push({ name, buf, doc: null, lib: null, enc: false, img }) - 1;
  try {
    const L = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
    sources[si].lib = L;
    sources[si].enc = !!L.isEncrypted;
    try {
      sources[si].nf = L.isEncrypted ? 0 : L.getForm().getFields().length;
    } catch (e) {
      sources[si].nf = 0;
    }
    syncFormButton();
  } catch (e) {}
  let doc = null,
    n;
  try {
    doc = await pdfOpen(new Uint8Array(buf.slice(0)));
    n = doc.numPages;
    sources[si].doc = doc;
  } catch (e) {
    if (e && e.name === "PasswordException") {
      /* chiede la password finché è giusta o l'utente rinuncia */
      let msg = `«${name}» è protetto: scrivi la password per aprirlo.`;
      for (;;) {
        const pw = await askPassword(msg);
        if (pw === null) {
          sources.splice(si, 1);
          syncFormButton();
          return null;
        }
        try {
          doc = await pdfOpen(new Uint8Array(buf.slice(0)), pw);
          n = doc.numPages;
          Object.assign(sources[si], { doc, pw, enc: true, nf: 0 });
          break;
        } catch (e2) {
          msg =
            e2 && e2.name === "PasswordException" ? "Password sbagliata, riprova." : `Non riesco ad aprire «${name}».`;
        }
      }
    } else n = (await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true })).getPageCount();
  }
  if (doc && (sources[si].enc || !sources[si].lib)) {
    sources[si].locked = sources[si].enc;
    await unlockSource(sources[si]);
  }
  return { si, doc, n };
}
/* i file si aggiungono uno alla volta (le aggiunte si mettono in coda) e solo dopo che l'utente ha deciso
   se riprendere il lavoro salvato: così gli indici di "sources" non si mescolano mai */
autosave.ready = new Promise(r => {
  autosave.go = r;
});
let addQueue = autosave.ready;
function addFiles(files) {
  const r = addQueue.then(() => addFilesNow(files));
  addQueue = r.catch(() => {});
  return r;
}
async function addFilesNow(files) {
  let committed = false;
  for (const f of files) {
    const n0 = sources.length;
    const img = !isPdf(f) && isImg(f);
    if (!isPdf(f) && !img) {
      toast(`«${f.name}» non è un PDF né un’immagine JPG o PNG`);
      continue;
    }
    try {
      const buf = img ? await imgToPdf(f) : await f.arrayBuffer();
      const r = await openSource(f.name, buf, img);
      if (!r) {
        toast(`«${f.name}» non aggiunto`);
        continue;
      }
      const { si, doc, n } = r,
        mine = [];
      if (!committed) {
        commit();
        committed = true;
      }
      for (let i = 1; i <= n; i++) {
        const p = { id: ++lastUid, src: si, n: i, rot: 0 };
        pages.push(p);
        mine.push(p);
      }
      render();
      if (doc) queueThumbs(doc, mine);
    } catch (e) {
      if (!pages.some(p => p.src >= n0)) sources.length = n0;
      syncFormButton();
      toast(
        img
          ? `Non riesco a leggere l’immagine «${f.name}» (formato non supportato?)`
          : `Non riesco a leggere «${f.name}» (protetto o danneggiato?)`
      );
    }
  }
}
