/* PDF·MIX — salvataggio del lavoro sul dispositivo e modalità anonima */
/* ---- avviso prima di chiudere o ricaricare la pagina con del lavoro aperto ---- */
window.addEventListener("beforeunload", e => {
  if (pages.length && !(autosave.on && !autosave.other)) {
    e.preventDefault();
    e.returnValue = "";
  }
});
/* ---- ricorda il lavoro: salvataggio automatico in IndexedDB, attivo tranne che in modalità anonima ----
   - autosave.hold: finché l'utente non ha risposto a «Riprendi il lavoro?» non si scrive niente, altrimenti si cancellerebbe;
   - autosave.other: PDF·MIX è già aperto in un'altra scheda, che è l'unica a salvare (due schede si sovrascriverebbero);
   - autosave.files: indici dei file già su disco (null = da verificare: al primo salvataggio si riparte da zero). */
const database = {
  db: null,
  open() {
    return (
      this.db ||
      (this.db = new Promise((ok, ko) => {
        const r = indexedDB.open("pdfmix", 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore("kv");
          d.createObjectStore("files");
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      }))
    );
  },
  async run(store, mode, fn) {
    const d = await this.open();
    return new Promise((ok, ko) => {
      const t = d.transaction(store, mode),
        st = t.objectStore(store);
      let res;
      const q = fn(st);
      if (q)
        q.onsuccess = () => {
          res = q.result;
        };
      t.oncomplete = () => ok(res);
      t.onerror = t.onabort = () => ko(t.error);
    });
  },
  get(s, k) {
    return this.run(s, "readonly", st => st.get(k));
  },
  put(s, k, v) {
    return this.run(s, "readwrite", st => st.put(v, k));
  },
  del(s, k) {
    return this.run(s, "readwrite", st => st.delete(k));
  },
  clear(s) {
    return this.run(s, "readwrite", st => st.clear());
  }
};
autosave.on = true;
try {
  autosave.on = localStorage.getItem("pdfmix_anon") !== "1";
} catch (e) {}
const AUTOSAVE_DAYS = 7,
  OTHER_TAB_MSG =
    "PDF·MIX è già aperto in un’altra scheda: il lavoro di questa scheda non viene salvato. Chiudi l’altra e ricarica per salvarlo.";
let autosaveTimer = null,
  autosaveBusy = false,
  autosaveAgain = false,
  autosaveWarned = false;
const canAutosave = () => autosave.on && !autosave.hold && !autosave.other;
async function wipeSavedWork() {
  await database.clear("files");
  await database.put("kv", "state", null);
  try {
    localStorage.removeItem("pdfmix_state");
  } catch (e) {}
  autosave.files = new Set();
}
function autosaveSoon() {
  if (!canAutosave()) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(writeWork, 300);
}
function workState() {
  const wm = { ...watermark };
  delete wm.cv;
  if (watermark.kind === "image" && watermark.cv) {
    try {
      wm.img = watermark.cv.toDataURL("image/png");
    } catch (e) {}
  }
  return {
    v: 1,
    t: Date.now(),
    nsrc: sources.length,
    names: sources.map(S => S.name),
    pages,
    uid: lastUid,
    rowDef,
    sizes,
    fname: $("#fname").value,
    TB: textBoxes,
    tbUid: textBoxUid,
    RD: [...redactions],
    sig: signatures.items,
    FV: [...formValues].map(([k, m]) => [k, [...m]]),
    FM: { ...formOptions },
    TX: { ...pageLabels },
    WM: wm,
    MD: { title: outputMeta.title, author: outputMeta.author },
    CMP: compression.level
  };
}
async function writeWork() {
  if (!canAutosave()) return;
  if (autosaveBusy) {
    autosaveAgain = true;
    return;
  }
  autosaveBusy = true;
  try {
    if (!pages.length) await wipeSavedWork();
    else {
      /* su disco restano solo i file usati dalle pagine di adesso: quelli tolti o svuotati si cancellano */
      if (!autosave.files) {
        await database.clear("files");
        autosave.files = new Set();
      }
      const st = workState(),
        done = autosave.files,
        need = new Set(pages.filter(p => !p.blank).map(p => p.src));
      for (const i of need)
        if (!done.has(i)) {
          const F = sources[i];
          await database.put("files", i, { name: F.name, buf: F.buf, img: !!F.img });
          done.add(i);
        }
      await database.put("kv", "state", st);
      for (const i of [...done])
        if (!need.has(i)) {
          await database.del("files", i);
          done.delete(i);
        }
    }
  } catch (e) {
    if (!autosaveWarned) {
      autosaveWarned = true;
      toast("⚠ Non riesco a salvare il lavoro su questo dispositivo (spazio pieno?)");
    }
  } finally {
    autosaveBusy = false;
    if (autosaveAgain) {
      autosaveAgain = false;
      autosaveSoon();
    }
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && canAutosave()) {
    quickSave();
    clearTimeout(autosaveTimer);
    writeWork();
  }
});
/* alla chiusura l'IndexedDB può non fare in tempo: lo stato (piccolo) va anche in localStorage, in modo sincrono */
function quickSave() {
  if (!canAutosave()) return;
  try {
    if (!pages.length) {
      localStorage.removeItem("pdfmix_state");
      return;
    }
    const st = workState();
    if (st.WM) delete st.WM.img;
    st.quick = 1;
    localStorage.setItem("pdfmix_state", JSON.stringify(st));
  } catch (e) {}
}
window.addEventListener("pagehide", () => {
  if (canAutosave()) {
    quickSave();
    clearTimeout(autosaveTimer);
    writeWork();
  }
});
async function setAutosave(on, quiet) {
  autosave.on = on;
  try {
    localStorage.setItem("pdfmix_anon", on ? "0" : "1");
  } catch (e) {}
  syncAutosaveUi();
  if (on) {
    autosave.files = null;
    autosaveSoon();
    saveSignatures();
    if (!quiet) toast("💾 Il lavoro viene ricordato su questo dispositivo");
  } else {
    clearTimeout(autosaveTimer);
    try {
      await wipeSavedWork();
    } catch (e) {}
    if (!quiet) toast("🕶 Modalità anonima: niente viene salvato qui, e il lavoro salvato è stato cancellato");
  }
}
function syncAutosaveUi() {
  const a = $("#anon");
  a.classList.toggle("on", !autosave.on);
  document.documentElement.classList.toggle("anon-on", !autosave.on);
  a.setAttribute("aria-pressed", String(!autosave.on));
  const t = $("#asTag"),
    oth = autosave.on && autosave.other;
  t.innerHTML = oth
    ? "⚠<span> non salvato</span>"
    : autosave.on
      ? "💾<span> salvato qui</span>"
      : "🕶<span> anonima</span>";
  t.classList.toggle("anon-on", !autosave.on);
  t.title = oth
    ? OTHER_TAB_MSG
    : autosave.on
      ? "Il lavoro è salvato su questo dispositivo per 7 giorni. Tocca per passare alla modalità anonima."
      : "Modalità anonima: niente viene salvato. Tocca per tornare a ricordare il lavoro.";
  const c = $("#asOn");
  if (c) c.checked = autosave.on;
}
$("#anon").onclick = () => setAutosave(!autosave.on);
$("#asTag").onclick = () => {
  if (autosave.on && autosave.other) toast(OTHER_TAB_MSG);
  else setAutosave(!autosave.on);
};
$("#asOn").onchange = e => setAutosave(e.target.checked);
/* modalità anonima cambiata in un'altra scheda: vale anche qui */
window.addEventListener("storage", e => {
  if (e.key !== "pdfmix_anon") return;
  const on = e.newValue !== "1";
  if (on === autosave.on) return;
  autosave.on = on;
  autosave.files = null;
  clearTimeout(autosaveTimer);
  syncAutosaveUi();
  if (on) autosaveSoon();
});
async function restoreWork(st) {
  const lost = [],
    kept = new Set(),
    used = new Set((st.pages || []).filter(p => !p.blank).map(p => p.src));
  for (let i = 0; i < st.nsrc; i++) {
    if (!used.has(i)) {
      sources[i] = { name: "?", dead: true, buf: new ArrayBuffer(0) };
      continue;
    }
    let f = null;
    try {
      f = await database.get("files", i);
    } catch (e) {}
    let r = null;
    if (f && f.buf) {
      try {
        r = await openSource(f.name, f.buf, f.img);
      } catch (e) {
        r = null;
      }
    }
    if (!r || r.si !== i) {
      if (r && r.si !== i) sources.splice(r.si, 1);
      while (sources.length < i) sources.push({ name: "?", dead: true });
      sources[i] = { name: (f && f.name) || st.names[i] || "?", dead: true, buf: new ArrayBuffer(0) };
      lost.push(sources[i].name);
      continue;
    }
    kept.add(i);
  }
  const live = si => sources[si] && !sources[si].dead;
  pages = (st.pages || []).filter(p => p.blank || live(p.src));
  lastUid = Math.max(st.uid || 0, ...pages.map(p => p.id), 0);
  rowDef = st.rowDef || 0;
  sizes = st.sizes || [];
  undoSteps = [];
  redoSteps = [];
  if (st.fname) $("#fname").value = st.fname;
  textBoxes = st.TB || [];
  textBoxUid = st.tbUid || 0;
  redactions.clear();
  (st.RD || []).forEach(([k, v]) => {
    const p = pages.find(p => p.id === k);
    redactions.set(k, p ? v.map(r => ({ ...r, o: r.o ?? p.rot })) : v);
  });
  signatures.items = (st.sig || []).filter(it => signatures.list.some(s => s.id === it.sid));
  for (const it of [...textBoxes, ...signatures.items]) it.o ??= (pages.find(p => p.id === it.pid) || { rot: 0 }).rot;
  formValues.clear();
  (st.FV || []).forEach(([k, arr]) => formValues.set(k, new Map(arr)));
  Object.assign(formOptions, st.FM || {});
  Object.assign(pageLabels, st.TX || {});
  Object.assign(outputMeta, st.MD || {});
  compression.level = st.CMP || "none";
  if (st.WM) {
    const w = { ...st.WM },
      img = w.img;
    delete w.img;
    Object.assign(watermark, w);
    watermark.cv = null;
    if (img) {
      try {
        const im = new Image();
        await new Promise((a, b) => {
          im.onload = a;
          im.onerror = b;
          im.src = img;
        });
        const c = document.createElement("canvas");
        c.width = im.naturalWidth;
        c.height = im.naturalHeight;
        c.getContext("2d").drawImage(im, 0, 0);
        watermark.cv = c;
      } catch (e) {
        watermark.on = false;
      }
    } else if (watermark.kind === "image") watermark.on = false;
  }
  autosave.files = kept;
  render();
  sources.forEach((S, si) => {
    if (S.doc)
      queueThumbs(
        S.doc,
        pages.filter(p => !p.blank && p.src === si)
      );
  });
  toast(
    lost.length
      ? `Ripreso il lavoro. Non recuperati: ${lost.join(", ")}`
      : `Ripreso il lavoro: ${pages.length} pagine ✦`
  );
}
/* una sola scheda alla volta salva il lavoro: chi arriva prima tiene il «lucchetto» finché resta aperta
   (l'attesa serve quando si ricarica: la pagina vecchia lo lascia dopo un attimo) */
function lockWork() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise(ok => {
    const ac = new AbortController(),
      t = setTimeout(() => ac.abort(), 1500);
    navigator.locks
      .request("pdfmix-lavoro", { signal: ac.signal }, () => {
        clearTimeout(t);
        ok(true);
        return new Promise(() => {});
      })
      .catch(e => ok(!e || e.name !== "AbortError"));
  });
}
/* fine dell'attesa: da qui si può salvare e aggiungere file */
function releaseWork() {
  autosave.hold = false;
  autosave.go();
  syncAutosaveUi();
  if (pages.length) autosaveSoon();
}
async function startAutosave() {
  let ask = false;
  try {
    if (!(await lockWork())) {
      autosave.other = true;
      if (autosave.on) toast(OTHER_TAB_MSG);
      return;
    }
    if (autosave.on && window.indexedDB) ask = await offerSavedWork();
  } catch (e) {
  } finally {
    if (!ask) releaseWork();
  }
}
/* propone di riprendere il lavoro salvato; true se la finestra è aperta e si aspetta la risposta */
async function offerSavedWork() {
  let st = null;
  try {
    st = await Promise.race([database.get("kv", "state"), new Promise((_, ko) => setTimeout(ko, 4000))]);
  } catch (e) {
    return false;
  }
  /* se lo stato rapido (localStorage) è più recente, vale quello; i file restano quelli in IndexedDB */
  try {
    const q = JSON.parse(localStorage.getItem("pdfmix_state") || "null");
    if (q && q.pages && q.pages.length && (!st || q.t > st.t)) {
      if (st && st.WM && st.WM.img && q.WM) q.WM.img = st.WM.img;
      st = q;
    }
  } catch (e) {}
  if (!st || !st.pages || !st.pages.length) return false;
  if (Date.now() - st.t > AUTOSAVE_DAYS * 864e5) {
    try {
      await wipeSavedWork();
    } catch (e) {}
    toast(`Il lavoro salvato più di ${AUTOSAVE_DAYS} giorni fa è stato cancellato`);
    return false;
  }
  const d = new Date(st.t),
    files = new Set(st.pages.filter(p => !p.blank).map(p => p.src)).size;
  $("#asrmsg").textContent =
    `Hai un lavoro salvato su questo dispositivo: ${st.pages.length} pagin${st.pages.length === 1 ? "a" : "e"} da ${files} file, del ${d.toLocaleDateString("it-IT")} alle ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}.`;
  $("#asr").classList.remove("hide");
  $("#asrYes").onclick = async () => {
    $("#asr").classList.add("hide");
    try {
      await restoreWork(st);
    } finally {
      releaseWork();
    }
  };
  $("#asrNo").onclick = async () => {
    $("#asr").classList.add("hide");
    try {
      await wipeSavedWork();
    } catch (e) {
    } finally {
      releaseWork();
    }
  };
  return true;
}
