/* PDF·MIX — differenze telefono/computer, menu, installazione come app */
/* ---- interfaccia: telefono o computer (la scelta la fa js/early.js) ---- */
const isPhone = () => document.documentElement.classList.contains("ui-phone");
/* sul computer nome del file e «Unisci e scarica» stanno in alto a destra, accanto all'ingranaggio; sul telefono nella barra */
function placeEnd() {
  const e = $(".endgrp");
  if (isPhone()) {
    if (e.parentElement.id !== "bar") $("#bar").append(e);
  } else if (e.parentElement.tagName !== "HEADER") $("header .hbtns").before(e);
}
placeEnd();
try {
  matchMedia("(max-width:700px)").addEventListener("change", () => {
    placeEnd();
    render();
  });
} catch (e) {}
/* ---- anteprima: grandezza delle pagine (zoom) e pagina ingrandita ---- */
const previewZoom = { w: 360 };
try {
  previewZoom.w = +localStorage.getItem("pdfmix_pvz") || 360;
} catch (e) {}
const previewWidth = () => (isPhone() ? Math.max(150, (innerWidth - 60) / 2) : previewZoom.w);
const previewPixels = () => Math.min(1800, Math.max(previewWidth(), 300) * Math.min(2, devicePixelRatio || 1));
function applyPreviewZoom() {
  $("#pbody").style.setProperty("--pvw", previewZoom.w + "px");
}
let previewZoomTimer;
$("#pvz").addEventListener("input", e => {
  previewZoom.w = +e.target.value;
  applyPreviewZoom();
  try {
    localStorage.setItem("pdfmix_pvz", previewZoom.w);
  } catch (err) {}
  clearTimeout(previewZoomTimer);
  previewZoomTimer = setTimeout(() => {
    if (preview && previewZoom.w > preview.rw * 1.15) renderPreview();
  }, 350);
});
applyPreviewZoom();
$("#pbody").addEventListener("click", e => {
  const f = e.target.closest("figure");
  if (!f || !previewDoc) return;
  if (!f.classList.toggle("big")) return;
  f.scrollIntoView({ block: "nearest", behavior: "smooth" });
  previewQueue.add(f);
  runPreviewQueue();
});
/* ---- menu che salgono dal basso (telefono) o finestre (computer) ---- */
function openSheet(title, items, head) {
  $("#shT").textContent = title;
  $("#shHead").innerHTML = head || "";
  $("#shHead").style.display = head ? "" : "none";
  const b = $("#shBody");
  b.innerHTML = "";
  for (const it of items) {
    const x = document.createElement("button");
    x.type = "button";
    if (it.hot) x.className = "hot";
    x.disabled = !!it.off;
    x.innerHTML = `<span class="i">${it.i}</span><span>${escapeHtml(it.t)}</span>`;
    x.onclick = () => {
      closeSheet();
      it.go();
    };
    b.append(x);
  }
  $("#sheet").classList.remove("hide");
}
function closeSheet() {
  $("#sheet").classList.add("hide");
}
$("#shX").onclick = closeSheet;
$("#sheet").addEventListener("click", e => {
  if (e.target.id === "sheet") closeSheet();
});
/* «Altro»: prende da sola gli strumenti della barra segnati con data-tool, così un pulsante nuovo compare anche qui */
function moreSheet() {
  const items = [...document.querySelectorAll("#bar [data-tool]")]
    .filter(b => !b.classList.contains("hide"))
    .map(b => {
      const t = b.textContent.trim(),
        sp = t.indexOf(" ");
      return {
        i: sp > 0 ? t.slice(0, sp) : "•",
        t: sp > 0 ? t.slice(sp + 1) : t,
        go: () => b.click(),
        hot: b.id === "clear"
      };
    });
  if (!standalone()) items.push({ i: "📲", t: "Installa come app", go: install });
  items.push({ i: "⚙", t: "Impostazioni", go: () => $("#gear").click() });
  openSheet("Altro", items);
}
function pageSheet(id) {
  const i = pages.findIndex(p => p.id === id),
    p = pages[i];
  if (!p) return;
  const t = p.blank ? null : thumbs[p.src + ":" + p.n],
    n = pages.length;
  const head = `${t && t.img ? `<img src="${t.img}" alt="" style="transform:rotate(${p.rot}deg)">` : `<span class="blankth"></span>`}<div><b>Pagina ${i + 1} di ${n}</b><br><small>${p.blank ? "pagina bianca" : escapeHtml(sources[p.src].name) + " · p." + p.n}</small></div>`;
  openSheet(
    "Pagina " + (i + 1),
    [
      { i: "↺", t: "Ruota a sinistra", go: () => askPageAction(id, "ccw") },
      { i: "↻", t: "Ruota a destra", go: () => askPageAction(id, "cw") },
      { i: "◀", t: "Sposta prima", off: i === 0, go: () => askPageAction(id, "l") },
      { i: "▶", t: "Sposta dopo", off: i === n - 1, go: () => askPageAction(id, "r") },
      {
        i: "⇤",
        t: "All’inizio",
        off: i === 0,
        go: () => guard(`Sposta la pagina ${i + 1} all’inizio`, () => move(i, 0))
      },
      {
        i: "⇥",
        t: "In fondo",
        off: i === n - 1,
        go: () => guard(`Sposta la pagina ${i + 1} in fondo`, () => move(i, n - 1))
      },
      { i: "⧉", t: "Duplica", go: () => askPageAction(id, "dup") },
      { i: "T", t: "Scrivi sopra", go: () => openTextEditor(i) },
      { i: "📖", t: "Leggi ad alta voce", off: p.blank, go: () => PdfReader.open({ idx: [i] }) },
      {
        i: "▮",
        t: "Oscura",
        off: p.blank,
        go: () => {
          selection.clear();
          selection.add(id);
          openRedact();
          selection.clear();
          syncSelection();
        }
      },
      { i: "🪶", t: p.lite ? "Alleggerita: cambia" : "Alleggerisci", off: p.blank, go: () => openLite([id]) },
      {
        i: "⇩",
        t: "Estrai come PDF",
        go: () => guard(`Estrai la pagina ${i + 1} in un nuovo PDF`, () => doMerge({ idx: [i] }))
      },
      {
        i: "☑",
        t: "Seleziona",
        go: () => {
          selMode = true;
          selection.add(id);
          selAnchor = id;
          syncSelection();
        }
      },
      { i: "✕", t: "Elimina", hot: true, go: () => askPageAction(id, "del") }
    ],
    head
  );
}
$("#dkSel").onclick = () => $("#selbtn").click();
$("#dkMore").onclick = moreSheet;
$("#dkMerge").onclick = () => $("#merge").click();
/* ---- app installabile (PWA) ---- */
const installState = { ev: null };
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/* il pulsante in Impostazioni è sempre visibile: installa subito se il browser lo permette, altrimenti spiega come fare */
function syncInstallUi() {
  const b = $("#instBtn"),
    t = $("#instTxt");
  $("#instRow").classList.remove("hide");
  if (standalone()) {
    b.textContent = "✓ Installata";
    b.disabled = true;
    t.textContent = "Stai già usando PDF·MIX come app.";
    return;
  }
  b.disabled = false;
  if (!location.protocol.startsWith("http")) {
    b.textContent = "Come fare";
    t.textContent = "Si installa dal sito (pdf-mix.pages.dev), non dal file aperto dal disco.";
    return;
  }
  b.textContent = installState.ev ? "Installa" : "Come fare";
  t.textContent =
    "PDF·MIX sul telefono o sul computer come un’app: icona sua, finestra sua, funziona anche senza internet.";
}
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  installState.ev = e;
  syncInstallUi();
});
window.addEventListener("appinstalled", () => {
  installState.ev = null;
  syncInstallUi();
  toast("📲 PDF·MIX installata ✦");
});
function installHelp() {
  const ua = navigator.userAgent,
    n = () => {},
    st = (i, t) => ({ i, t, go: n });
  if (!location.protocol.startsWith("http"))
    return openSheet("Installa come app", [
      st("1", "Apri pdf-mix.pages.dev nel browser"),
      st("2", "Torna qui in ⚙ Impostazioni e premi «Installa»")
    ]);
  if (isIOS())
    return openSheet("Installa su iPhone o iPad", [
      st("1", "Apri il sito in Safari"),
      st("⬆", "Tocca Condividi in basso"),
      st("＋", "Scegli «Aggiungi alla schermata Home»"),
      st("✓", "Conferma con «Aggiungi»")
    ]);
  if (/Android/i.test(ua))
    return openSheet("Installa su Android", [
      st("⋮", "Apri il menu del browser (in alto a destra)"),
      st("📲", "Scegli «Installa app» o «Aggiungi a schermata Home»"),
      st("✓", "Conferma")
    ]);
  if (/Firefox/i.test(ua))
    return openSheet("Installa sul computer", [
      st("!", "Firefox per computer non installa le web app"),
      st("→", "Apri il sito con Chrome o Edge e premi di nuovo «Installa»")
    ]);
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua))
    return openSheet("Installa sul Mac", [
      st("1", "In Safari apri il menu File (o Condividi)"),
      st("2", "Scegli «Aggiungi al Dock»")
    ]);
  openSheet("Installa sul computer", [
    st("⊕", "Clicca l’icona di installazione a destra nella barra degli indirizzi"),
    st("⋮", "Oppure menu del browser → «Installa PDF·MIX» (Chrome) o «App → Installa» (Edge)"),
    st("✓", "Conferma")
  ]);
}
async function install() {
  if (installState.ev) {
    const e = installState.ev;
    installState.ev = null;
    e.prompt();
    try {
      await e.userChoice;
    } catch (err) {}
    syncInstallUi();
    return;
  }
  installHelp();
}
$("#instBtn").onclick = install;
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
/* aperta dal sistema con «Apri con PDF·MIX» (app installata sul computer) */
if ("launchQueue" in window) {
  try {
    launchQueue.setConsumer(async p => {
      if (!p.files || !p.files.length) return;
      const fl = [];
      for (const h of p.files) {
        try {
          fl.push(await h.getFile());
        } catch (e) {}
      }
      if (fl.length) addGuard(fl);
    });
  } catch (e) {}
}
syncInstallUi();
