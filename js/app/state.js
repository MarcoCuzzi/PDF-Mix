/* PDF·MIX — stato condiviso (file, pagine, selezione) e funzioni di base */
const $ = s => document.querySelector(s);
const THUMB_W = 150,
  THUMB_H = 190;
const selection = new Set(),
  redactions = new Map(),
  formValues = new Map(),
  autosave = { on: false, files: null, hold: true, other: false };
let textBoxes = [],
  textBoxUid = 0;
let selMode = false,
  selAnchor = null;
let sources = [],
  pages = [],
  lastUid = 0,
  dragId = null,
  undoSteps = [],
  redoSteps = [],
  rowDef = 0,
  sizes = [],
  hintUndo = false,
  grpSeen = false;
const thumbs = {};
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker-3.11.174.min.js";
} catch (e) {}
/* il worker di pdf.js parte subito, così al primo PDF è già scaricato e pronto */
let pdfWorker = null;
try {
  pdfWorker = new pdfjsLib.PDFWorker();
} catch (e) {}
const pdfOpen = (data, password) => {
  const o = { data, isEvalSupported: false };
  if (password) o.password = password;
  if (pdfWorker && !pdfWorker.destroyed) o.worker = pdfWorker;
  return pdfjsLib.getDocument(o).promise;
};
const escapeHtml = s =>
  String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function toast(m) {
  const t = $("#toast");
  t.textContent = m;
  t.classList.add("on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("on"), 3200);
}
