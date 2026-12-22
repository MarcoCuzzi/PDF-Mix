/* PDF·MIX — campi dei moduli */
/* ---- moduli PDF: valori in formValues (indice del file → Map nome→valore) ---- */
const formOptions = { mode: "flat" };
function syncFormButton() {
  const b = $("#fmbtn");
  if (b) b.classList.toggle("hide", !sources.some(S => S.nf > 0));
}
function fieldsOf(si) {
  const S = sources[si],
    L = PDFLib,
    out = [];
  if (!S || !S.lib || !S.nf) return out;
  let form;
  try {
    form = S.lib.getForm();
  } catch (e) {
    return out;
  }
  const val = formValues.get(si) || new Map();
  for (const f of form.getFields()) {
    const name = f.getName(),
      ro = f.isReadOnly && f.isReadOnly();
    let type = null,
      value,
      options;
    try {
      if (f instanceof L.PDFTextField) {
        type = "text";
        value = f.getText() || "";
      } else if (f instanceof L.PDFCheckBox) {
        type = "checkbox";
        value = f.isChecked();
      } else if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList) {
        type = "choice";
        options = f.getOptions();
        value = (f.getSelected() || [])[0] || "";
      } else if (f instanceof L.PDFRadioGroup) {
        type = "radio";
        options = f.getOptions();
        value = f.getSelected() || "";
      }
    } catch (e) {
      type = null;
    }
    if (!type) continue;
    if (val.has(name)) value = val.get(name);
    out.push({ name, type, value, options, readOnly: !!ro });
  }
  return out;
}
function setField(si, name, v) {
  let m = formValues.get(si);
  if (!m) {
    m = new Map();
    formValues.set(si, m);
  }
  m.set(name, v);
}
/* copia del file con i valori inseriti (ed eventualmente i campi fissati), una per costruzione */
async function filledLib(si, FL) {
  const S = sources[si],
    vals = formValues.get(si);
  if (!S.nf || !vals || !vals.size) return S.lib;
  if (FL.has(si)) return FL.get(si);
  const L = PDFLib,
    D = await L.PDFDocument.load(S.plain || S.buf, { ignoreEncryption: true, updateMetadata: false }),
    form = D.getForm();
  for (const [name, v] of vals || new Map()) {
    try {
      const f = form.getField(name);
      if (f instanceof L.PDFTextField) f.setText(String(v));
      else if (f instanceof L.PDFCheckBox) v ? f.check() : f.uncheck();
      else if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList) {
        if (v) f.select(String(v));
        else f.clear();
      } else if (f instanceof L.PDFRadioGroup) {
        if (v) f.select(String(v));
        else f.clear();
      }
    } catch (e) {}
  }
  try {
    formOptions.mode === "flat" ? form.flatten() : form.updateFieldAppearances();
  } catch (e) {
    try {
      form.updateFieldAppearances();
    } catch (e2) {}
  }
  /* pdf-lib, fissando i campi, può lasciare nelle pagine riferimenti a note cancellate: li togliamo */
  for (const pg of D.getPages()) {
    const an = pg.node.Annots();
    if (!an) continue;
    for (let i = an.size() - 1; i >= 0; i--) {
      const r = an.get(i);
      if (r instanceof PDFLib.PDFRef && !D.context.lookup(r)) an.remove(i);
    }
  }
  FL.set(si, D);
  return D;
}
/* documento da disegnare per le pagine che diventano immagine: con i campi del modulo già compilati, se ce ne sono */
async function rasterDoc(si, FL, RL) {
  const S = sources[si],
    vals = formValues.get(si);
  if (!S.nf || !vals || !vals.size) return S.doc;
  if (!RL.has(si)) RL.set(si, await pdfOpen(await (await filledLib(si, FL)).save({ updateFieldAppearances: false })));
  return RL.get(si);
}
/* campi da registrare nel modulo del PDF finale, se restano compilabili */
function widgetTops(out, page, set) {
  const P = PDFLib.PDFName,
    an = page.node.Annots();
  if (!an) return;
  for (let i = 0; i < an.size(); i++) {
    let ref = an.get(i),
      o = out.context.lookup(ref);
    if (!o || !o.get || o.get(P.of("Subtype")) !== P.of("Widget")) continue;
    let guard = 0;
    while (o.get(P.of("Parent")) && guard++ < 20) {
      ref = o.get(P.of("Parent"));
      o = out.context.lookup(ref);
    }
    if (ref instanceof PDFLib.PDFRef) set.add(ref);
  }
}
function renderForms() {
  const box = $("#fmlist"),
    parts = [];
  sources.forEach((S, si) => {
    const fs = fieldsOf(si);
    if (!fs.length) return;
    parts.push(
      `<h4>${escapeHtml(S.name)}</h4><div class="ff">` +
        fs
          .map((f, k) => {
            const id = `fm_${si}_${k}`,
              lab = `<label for="${id}">${escapeHtml(f.name)}</label>`,
              dis = f.readOnly ? " disabled" : "",
              d = `data-si="${si}" data-n="${escapeHtml(f.name)}"`;
            if (f.type === "text")
              return lab + `<input type="text" id="${id}" ${d} value="${escapeHtml(String(f.value))}"${dis}>`;
            if (f.type === "checkbox")
              return lab + `<input type="checkbox" id="${id}" ${d}${f.value ? " checked" : ""}${dis}>`;
            return (
              lab +
              `<select id="${id}" ${d}${dis}><option value="">—</option>${f.options.map(o => `<option${o === f.value ? " selected" : ""}>${escapeHtml(o)}</option>`).join("")}</select>`
            );
          })
          .join("") +
        "</div>"
    );
  });
  box.innerHTML = parts.join("") || "<p>Nessun campo da compilare nei file aggiunti.</p>";
  document
    .querySelectorAll("#fmMode [data-m]")
    .forEach(b => b.classList.toggle("on", b.dataset.m === formOptions.mode));
}
$("#fmlist").addEventListener("input", e => {
  const t = e.target;
  if (!t.dataset.n) return;
  setField(+t.dataset.si, t.dataset.n, t.type === "checkbox" ? t.checked : t.value);
});
$("#fmlist").addEventListener("change", e => {
  const t = e.target;
  if (!t.dataset.n) return;
  setField(+t.dataset.si, t.dataset.n, t.type === "checkbox" ? t.checked : t.value);
});
$("#fmMode").addEventListener("click", e => {
  const b = e.target.closest("[data-m]");
  if (b) {
    formOptions.mode = b.dataset.m;
    renderForms();
  }
});
function openForms() {
  editStart();
  $("#fm").classList.remove("hide");
  renderForms();
}
function closeForms() {
  $("#fm").classList.add("hide");
  editEnd();
  render();
}
$("#fmbtn").onclick = openForms;
$("#fmx").onclick = closeForms;
$("#fm").addEventListener("click", e => {
  if (e.target.id === "fm") closeForms();
});
