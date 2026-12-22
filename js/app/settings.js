/* PDF·MIX — impostazioni, conferme, informativa e avvisi */
/* ---- impostazioni e modalità insicuro ---- */
const settings = { unsure: false, anim: true, theme: "auto" };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem("pdfmix") || "{}"));
} catch (e) {}
function saveSettings() {
  try {
    localStorage.setItem("pdfmix", JSON.stringify(settings));
  } catch (e) {}
}
function applySettings() {
  document.body.classList.toggle("noanim", !settings.anim);
  const r = document.documentElement;
  settings.theme === "auto" ? r.removeAttribute("data-theme") : r.setAttribute("data-theme", settings.theme);
  $("#optU").checked = settings.unsure;
  $("#optA").checked = settings.anim;
  $("#gear").classList.toggle("on", settings.unsure);
  document.querySelectorAll("#st [data-t]").forEach(x => x.classList.toggle("on", x.dataset.t === settings.theme));
}
let confirmAction = null;
function guard(msg, fn) {
  if (!settings.unsure) return fn();
  confirmAction = fn;
  $("#cfmsg").textContent = msg;
  $("#cf").classList.remove("hide");
  $("#cfok").focus();
}
function closeConfirm() {
  $("#cf").classList.add("hide");
  confirmAction = null;
}
function addGuard(fl) {
  guard(`Aggiungi ${fl.length} ${fl.length === 1 ? "file" : "file"}: ${fl.map(f => f.name).join(", ")}`, () =>
    addFiles(fl)
  );
}
$("#cfok").onclick = () => {
  const f = confirmAction;
  closeConfirm();
  if (f) f();
};
$("#cfno").onclick = closeConfirm;
$("#cf").onclick = e => {
  if (e.target === $("#cf")) closeConfirm();
};
const closeSettings = () => $("#st").classList.add("hide");
/* informativa privacy: dalle impostazioni e dal pannello delle voci */
const closePrivacy = () => $("#pr").classList.add("hide");
/* Titolare del trattamento: da completare con nome e contatto reali (obbligatori per l'art. 13 GDPR) */
const OWNER = { titolare: "Marco Cuzzi", email: "ciuchinos-team@googlegroups.com" };
const fillPrivacy = () => {
  document.querySelectorAll("[data-priv-tit]").forEach(x => (x.textContent = OWNER.titolare || "[nome del titolare]"));
  document.querySelectorAll("[data-priv-mail]").forEach(x => {
    x.textContent = "";
    if (OWNER.email) {
      const a = document.createElement("a");
      a.href = "mailto:" + OWNER.email;
      a.textContent = OWNER.email;
      x.append(a);
    } else x.textContent = "e-mail presto disponibile";
  });
};
window.openPrivacy = () => {
  fillPrivacy();
  $("#pr").classList.remove("hide");
  $("#prOk").focus();
};
/* avviso privacy: compare alla prima visita e di nuovo quando cambia la versione dell'app o dell'informativa.
   AD OGNI PUBBLICAZIONE SUL SITO PRINCIPALE aggiornare APP_VER (e APP_NEWS);
   quando cambia il testo dell'informativa aggiornare anche PRIV_VER (data mostrata nell'informativa). */
const APP_VER = "2026-12-22",
  APP_NEWS =
    "🪶 Alleggerisci le pagine pesanti, OCR in inglese, «Indietro» completo, oscuramento e salvataggio più sicuri.";
const PRIV_VER = "2026-12-22";
const NOTICE_KEY = "pdfmix_notice";
const itDate = d => {
  try {
    return new Date(d + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  } catch (e) {
    return d;
  }
};
document.querySelectorAll("[data-priv-date]").forEach(x => (x.textContent = itDate(PRIV_VER)));
const closeNotice = () => {
  $("#pbn").classList.add("hide");
  try {
    localStorage.setItem(NOTICE_KEY, APP_VER + "|" + PRIV_VER);
  } catch (e) {}
};
{
  let seen = null;
  try {
    seen = localStorage.getItem(NOTICE_KEY);
  } catch (e) {}
  const [sa, sp] = (seen || "").split("|"),
    h = $("#pbnHead");
  if (!seen) {
    h.textContent = "";
  } else if (sp !== PRIV_VER) {
    h.textContent = `🆕 Informativa privacy aggiornata (${itDate(PRIV_VER)}). `;
  } else if (sa !== APP_VER) {
    h.textContent = `✨ PDF·MIX è stato aggiornato: ${APP_NEWS} `;
  }
  if (seen !== APP_VER + "|" + PRIV_VER) {
    h.classList.toggle("hide", !h.textContent);
    $("#pbn").classList.remove("hide");
  }
}
$("#pbnOk").onclick = closeNotice;
document.querySelectorAll("[data-open-priv]").forEach(
  a =>
    (a.onclick = e => {
      e.preventDefault();
      window.openPrivacy();
    })
);
$("#pbnInfo").onclick = () => {
  closeNotice();
  window.openPrivacy();
};
$("#privBtn").onclick = window.openPrivacy;
$("#prx").onclick = closePrivacy;
$("#prOk").onclick = closePrivacy;
$("#pr").onclick = e => {
  if (e.target === $("#pr")) closePrivacy();
};
$("#gear").onclick = () => {
  applySettings();
  syncWatermark();
  syncLabels();
  syncImageOptions();
  syncMeta();
  $("#asOn").checked = autosave.on;
  $("#st").classList.remove("hide");
};
$("#stx").onclick = closeSettings;
$("#st").onclick = e => {
  if (e.target === $("#st")) closeSettings();
};
$("#optU").onchange = e => {
  settings.unsure = e.target.checked;
  saveSettings();
  applySettings();
  toast(
    settings.unsure
      ? "Modalità insicuro attiva: chiederò conferma prima di ogni azione"
      : "Modalità insicuro disattivata"
  );
};
$("#optA").onchange = e => {
  settings.anim = e.target.checked;
  saveSettings();
  applySettings();
};
$("#st").addEventListener("click", e => {
  const t = e.target.closest("[data-t]");
  if (t) {
    settings.theme = t.dataset.t;
    saveSettings();
    applySettings();
  }
});
window.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const o = id => !$(id).classList.contains("hide");
  if (o("#pr")) closePrivacy();
  else if (o("#lt")) closeLite();
  else if (o("#pw")) passwordDone(null);
  else if (o("#cf")) closeConfirm();
  else if (o("#sheet")) closeSheet();
  else if (o("#lr")) PdfReader.close();
  else if (o("#tb")) closeTextEditor();
  else if (o("#fm")) closeForms();
  else if (o("#ex")) closeImageExport();
  else if (o("#dv")) closeSplit();
  else if (o("#rd")) closeRedact();
  else if (o("#sp")) closeSignaturePad();
  else if (o("#pl")) closeSignatureEditor();
  else if (o("#st")) closeSettings();
});
/* la forma dell'ingranaggio è già scritta in index.html, così appare subito */
