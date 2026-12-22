/* PDF·MIX — PDF protetti da password */
/* ---- richiesta della password ---- */
let passwordResolve = null;
function askPassword(msg) {
  return new Promise(res => {
    passwordResolve = res;
    $("#pwmsg").textContent = msg;
    $("#pwIn").value = "";
    $("#pw").classList.remove("hide");
    setTimeout(() => $("#pwIn").focus(), 30);
  });
}
function passwordDone(v) {
  $("#pw").classList.add("hide");
  const r = passwordResolve;
  passwordResolve = null;
  $("#pwIn").value = "";
  if (r) r(v);
}
$("#pwf").onsubmit = e => {
  e.preventDefault();
  passwordDone($("#pwIn").value);
};
$("#pwno").onclick = () => passwordDone(null);
/* ---- apertura dei PDF protetti ----
   pdf-lib non sa togliere la cifratura: lo fa una sua variante (@cantoo/pdf-lib), caricata solo la prima volta che serve.
   Se non ci riesce, o se il file vieta di copiare o modificare, le pagine diventano immagini come ripiego. */
const UNLOCK_LIB = "lib/pdf-lib-cantoo-2.11.1.min.js";
let unlockLib = null;
function loadUnlockLib() {
  if (unlockLib) return unlockLib;
  unlockLib = new Promise((resolve, reject) => {
    const main = window.PDFLib,
      script = document.createElement("script");
    script.src = UNLOCK_LIB;
    /* anche la variante si chiama PDFLib: si tiene da parte e si rimette quella normale */
    script.onload = () => {
      const variant = window.PDFLib;
      window.PDFLib = main;
      resolve(variant);
    };
    script.onerror = () => reject(new Error("file mancante"));
    document.head.append(script);
  });
  unlockLib.catch(() => (unlockLib = null));
  return unlockLib;
}
/* il file permette di riusare le sue pagine? (null = nessuna limitazione) */
async function allowsReuse(doc) {
  const allowed = await doc.getPermissions(),
    flag = pdfjsLib.PermissionFlag;
  if (!allowed) return true;
  return allowed.includes(flag.COPY) && (allowed.includes(flag.ASSEMBLE) || allowed.includes(flag.MODIFY_CONTENTS));
}
/* prepara la copia senza cifratura, solo in memoria: su disco resta il file originale protetto */
async function unlockSource(source) {
  try {
    if (!(await allowsReuse(source.doc))) return;
    const { PDFDocument } = await loadUnlockLib(),
      opened = await PDFDocument.load(source.buf, { password: source.pw || "", updateMetadata: false }),
      plain = await opened.save({ updateFieldAppearances: false }),
      lib = await PDFLib.PDFDocument.load(plain, { updateMetadata: false });
    if (lib.isEncrypted || lib.getPageCount() !== source.doc.numPages) return;
    let fields = 0;
    try {
      fields = lib.getForm().getFields().length;
    } catch (e) {}
    Object.assign(source, { lib, plain, enc: false, nf: fields });
    syncFormButton();
  } catch (e) {
    console.warn("PDF·MIX: file protetto usato come immagini", e);
  }
}
