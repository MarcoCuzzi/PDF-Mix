/* PDF·MIX — strumenti per agenti IA.
   Gli stessi strumenti sono offerti in due modi:
   - WebMCP (document.modelContext), lo standard in arrivo nei browser per gli agenti;
   - window.pdfmix, per gli agenti che possono eseguire JavaScript nella pagina.
   Regole: i file restano nel browser; gli strumenti restituiscono solo informazioni
   sulla struttura (nomi, numeri di pagina, rotazioni), i metadati, i testi aggiunti e i campi dei moduli:
   mai il testo o le immagini delle pagine.
   Le azioni passano da guard(): in modalità insicuro l'utente deve confermarle.
   Lo scaricamento del PDF finale resta sempre un clic dell'utente nell'anteprima. */
(() => {
  "use strict";

  const ok = (text, data) => ({
    content: [{ type: "text", text: data === undefined ? text : text + "\n" + JSON.stringify(data, null, 1) }]
  });
  const fail = text => ({ content: [{ type: "text", text: "Errore: " + text }], isError: true });
  const pos = (v, max = pages.length) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > max)
      throw new Error(`posizione ${v} non valida: le pagine vanno da 1 a ${max}`);
    return n - 1;
  };
  const needPages = () => {
    if (!pages.length)
      throw new Error(
        "non ci sono pagine: l'utente deve prima aggiungere dei PDF (pulsante «Aggiungi PDF» o trascinandoli nella pagina)"
      );
  };
  const unsure = () => !!(typeof settings !== "undefined" && settings.unsure);
  /* esegue un'azione attraverso la conferma dell'app (se attiva) */
  const run = (msg, fn, done, data) => {
    const wait = unsure();
    guard("🤖 Richiesta di un assistente IA — " + msg, fn);
    return wait
      ? ok(
          `Richiesta inviata, in attesa della conferma dell'utente (modalità insicuro): ${msg}. Controlla poi con get_state.`
        )
      : ok(done, typeof data === "function" ? data() : data);
  };

  function state() {
    return {
      pages: pages.map((p, i) => ({
        position: i + 1,
        blank: !!p.blank,
        file: p.blank ? null : sources[p.src].name,
        from_image: !p.blank && !!sources[p.src].img,
        file_page: p.blank ? null : p.n,
        rotation: p.rot,
        selected: selection.has(p.id),
        watermark: hasWatermark(i),
        signature: hasSignature(p),
        texts: textBoxes.filter(t => t.pid === p.id).map(t => t.t),
        redacted: (redactions.get(p.id) || []).length > 0,
        lightened: p.lite ? { hi: "light", mid: "medium", lo: "strong" }[p.lite] + (p.gray ? "+gray" : "") : null
      })),
      files: sources
        .filter(s => !s.dead)
        .map(s => ({
          name: s.name,
          kind: s.img ? "image" : "pdf",
          pages: s.lib ? s.lib.getPageCount() : s.doc ? s.doc.numPages : null,
          protected: !!s.locked
        })),
      output_name: $("#fname").value,
      watermark: {
        enabled: watermark.on,
        kind: watermark.kind,
        text: watermark.kind === "text" ? watermark.text : null,
        mode: watermark.mode,
        color: watermark.color,
        size: watermark.size,
        transparency: watermark.trans,
        angle: watermark.angle,
        pages: watermark.scope === "all" ? "all" : watermark.range
      },
      page_numbers: pageLabels.pn
        ? {
            position: pageLabels.pos,
            format: pageLabels.fmt,
            from_page: pageLabels.from,
            start_number: pageLabels.start
          }
        : null,
      header_footer: pageLabels.hf ? { header: pageLabels.head, footer: pageLabels.foot } : null,
      can_undo: undoSteps.length > 0,
      can_redo: redoSteps.length > 0,
      confirm_mode: unsure()
    };
  }

  const T = [
    {
      name: "get_state",
      description:
        "Read the current PDF·MIX workspace: ordered list of pages (position, source file name, page number in that file, rotation, watermark/signature flags), loaded files, output file name and watermark settings. Returns structure only, never page content. Call this first and after changes.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => ok("Stato attuale di PDF·MIX:", state())
    },

    {
      name: "select_pages",
      description:
        "Select pages in the workspace, so the user sees which ones you mean and can act on them with the selection bar. Give 'positions', or 'range' as text like '1-3, 7, pari, dispari, ultima', or all:true; clear:true removes the selection. get_state reports which pages are selected (the user can select pages too).",
      inputSchema: {
        type: "object",
        properties: {
          positions: { type: "array", items: { type: "integer", minimum: 1 } },
          range: { type: "string" },
          all: { type: "boolean" },
          clear: { type: "boolean" }
        }
      },
      execute: async (a = {}) => {
        try {
          if (a.clear) {
            selection.clear();
            syncSelection();
            return ok("Selezione tolta.");
          }
          needPages();
          if (a.all) {
            pages.forEach(p => selection.add(p.id));
            syncSelection();
          } else if (Array.isArray(a.positions)) {
            const ids = a.positions.map(v => pages[pos(v)].id);
            selection.clear();
            ids.forEach(i => selection.add(i));
            syncSelection();
          } else if (typeof a.range === "string") {
            if (!selectRange(a.range)) return fail(`nessuna pagina corrisponde a «${a.range}»`);
          } else return fail("indica positions, range, all oppure clear");
          return ok(
            `Selezionate ${selection.size} pagine: ${selectedIndexes()
              .map(i => i + 1)
              .join(", ")}.`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "open_file_picker",
      description:
        "Open the browser's file chooser so the user can add PDF files or JPG/PNG images (each image becomes a page). Files cannot be passed through tools: the user picks them. Browsers may block this without a recent user click; in that case ask the user to press «Aggiungi PDF» or drop files on the page.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        $("#file").click();
        return ok(
          "Ho chiesto di aprire la finestra di scelta dei file. Se non è comparsa, chiedi all'utente di premere «Aggiungi PDF» o di trascinare i file nella pagina, poi usa get_state."
        );
      }
    },

    {
      name: "move_page",
      description: "Move one page from a position to another (positions start at 1).",
      inputSchema: {
        type: "object",
        properties: { from: { type: "integer", minimum: 1 }, to: { type: "integer", minimum: 1 } },
        required: ["from", "to"]
      },
      execute: async ({ from, to }) => {
        try {
          needPages();
          const a = pos(from),
            b = pos(to);
          return run(
            `Sposta la pagina ${a + 1} nella posizione ${b + 1}`,
            () => move(a, b),
            `Pagina ${a + 1} spostata in posizione ${b + 1}.`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "reorder_pages",
      description:
        "Set a new order for all pages at once. 'order' lists the current positions in the desired new order and must contain every position exactly once, e.g. [3,1,2].",
      inputSchema: {
        type: "object",
        properties: { order: { type: "array", items: { type: "integer", minimum: 1 } } },
        required: ["order"]
      },
      execute: async ({ order }) => {
        try {
          needPages();
          const n = pages.length;
          if (!Array.isArray(order) || order.length !== n) throw new Error(`servono esattamente ${n} posizioni`);
          const idx = order.map(v => pos(v));
          if (new Set(idx).size !== n) throw new Error("ogni posizione deve comparire una sola volta");
          return run(
            `Riordina tutte le ${n} pagine: ${order.join(", ")}`,
            () => {
              commit();
              movedIds = new Set(idx.filter((v, k) => v !== k).map(i => pages[i].id));
              pages = idx.map(i => pages[i]);
              render();
            },
            "Nuovo ordine applicato."
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "rotate_pages",
      description:
        "Rotate one or more pages. direction: 'right' (90° clockwise), 'left' (90° counter-clockwise) or '180'.",
      inputSchema: {
        type: "object",
        properties: {
          positions: { type: "array", items: { type: "integer", minimum: 1 } },
          direction: { type: "string", enum: ["right", "left", "180"] }
        },
        required: ["positions", "direction"]
      },
      execute: async ({ positions, direction }) => {
        try {
          needPages();
          const ids = [...new Set(positions.map(v => pages[pos(v)].id))],
            d = { right: 90, left: 270, "180": 180 }[direction];
          if (!d) throw new Error("direzione non valida");
          return run(
            `Ruota ${ids.length === 1 ? "la pagina" : "le pagine"} ${positions.join(", ")} (${direction === "right" ? "a destra" : direction === "left" ? "a sinistra" : "di 180°"})`,
            () => {
              commit();
              pages = pages.map(p => (ids.includes(p.id) ? { ...p, rot: (p.rot + d) % 360 } : p));
              render();
            },
            "Rotazione applicata."
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "lighten_pages",
      description:
        "Reduce the file size of specific heavy pages (scans, technical drawings, maps, heavy fonts) by turning them into a light JPEG image when the PDF is built. level: 'light' (150 dpi, fine for printing), 'medium' (110 dpi), 'strong' (72 dpi, screen only), or 'none' to undo. gray: true for grayscale. Text on those pages will no longer be selectable or searchable. Other pages are untouched. Can be undone with undo.",
      inputSchema: {
        type: "object",
        properties: {
          positions: { type: "array", items: { type: "integer", minimum: 1 } },
          level: { type: "string", enum: ["light", "medium", "strong", "none"] },
          gray: { type: "boolean" }
        },
        required: ["positions", "level"]
      },
      execute: async ({ positions, level, gray }) => {
        try {
          needPages();
          const lv = { light: "hi", medium: "mid", strong: "lo", none: null }[level];
          if (lv === undefined) throw new Error("livello non valido");
          const ids = new Set(
            positions
              .map(v => pages[pos(v)])
              .filter(p => !p.blank)
              .map(p => p.id)
          );
          if (!ids.size) throw new Error("nessuna pagina da alleggerire (le pagine bianche non servono)");
          return run(
            lv
              ? `Alleggerisci ${ids.size === 1 ? "la pagina" : "le pagine"} ${positions.join(", ")} (${LITE_LEVELS[lv].t.toLowerCase()}${gray ? ", in grigio" : ""})`
              : `Togli l’alleggerimento dalle pagine ${positions.join(", ")}`,
            () => {
              commit();
              pages = pages.map(p => {
                if (!ids.has(p.id)) return p;
                const q = { ...p };
                if (lv) {
                  q.lite = lv;
                  q.gray = !!gray;
                } else {
                  delete q.lite;
                  delete q.gray;
                }
                return q;
              });
              render();
            },
            lv
              ? `${ids.size} pagine segnate da alleggerire: la conversione avviene quando si crea il PDF.`
              : "Alleggerimento tolto."
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "delete_pages",
      description:
        "Remove one or more pages from the result. The original files are not touched and the action can be undone with undo.",
      inputSchema: {
        type: "object",
        properties: { positions: { type: "array", items: { type: "integer", minimum: 1 } } },
        required: ["positions"]
      },
      execute: async ({ positions }) => {
        try {
          needPages();
          const ids = new Set(positions.map(v => pages[pos(v)].id));
          return run(
            `Elimina ${ids.size === 1 ? "la pagina" : ids.size + " pagine:"} ${positions.join(", ")}`,
            () => {
              commit();
              pages = pages.filter(p => !ids.has(p.id));
              render();
            },
            `${ids.size === 1 ? "Eliminata 1 pagina" : "Eliminate " + ids.size + " pagine"}. Si può annullare con undo.`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "duplicate_page",
      description: "Insert a copy of a page right after it.",
      inputSchema: {
        type: "object",
        properties: { position: { type: "integer", minimum: 1 } },
        required: ["position"]
      },
      execute: async ({ position }) => {
        try {
          needPages();
          const i = pos(position),
            id = pages[i].id;
          return run(`Duplica la pagina ${i + 1}`, () => pageAction(id, "dup"), `Pagina ${i + 1} duplicata.`);
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "insert_blank_page",
      description:
        "Insert a blank page after the given position (0 = at the beginning; omit = at the end). It takes the size and orientation of the nearest page.",
      inputSchema: { type: "object", properties: { after: { type: "integer", minimum: 0 } } },
      execute: async ({ after } = {}) => {
        try {
          const n = pages.length,
            at = after === undefined ? n : Number(after);
          if (!Number.isInteger(at) || at < 0 || at > n) throw new Error(`'after' deve essere tra 0 e ${n}`);
          return run(
            `Aggiungi una pagina bianca ${at === n ? "in fondo" : at === 0 ? "all'inizio" : "dopo la pagina " + at}`,
            () => {
              commit();
              pages.splice(at, 0, { id: ++lastUid, blank: true, rot: 0 });
              render();
            },
            `Pagina bianca inserita in posizione ${at + 1}.`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "set_watermark",
      description:
        "Turn the text watermark on or off and set it. mode: 'center' (big diagonal), 'tile' (repeated), 'spot' (one corner/spot), 'full' (whole page). pages: 'all' or a list like '1-3, 5, pari, dispari, ultima'. Only text watermarks can be set by tools; image watermarks are chosen by the user.",
      inputSchema: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          text: { type: "string", maxLength: 200 },
          mode: { type: "string", enum: ["center", "tile", "spot", "full"] },
          color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
          size: { type: "integer", minimum: 5, maximum: 100 },
          transparency: { type: "integer", minimum: 0, maximum: 95 },
          angle: { type: "integer", minimum: -90, maximum: 90 },
          pages: { type: "string" }
        },
        required: ["enabled"]
      },
      execute: async a => {
        try {
          return run(
            a.enabled ? `Imposta la filigrana${a.text ? ` «${a.text}»` : ""}` : "Togli la filigrana",
            () => {
              watermark.on = !!a.enabled;
              if (a.enabled) {
                watermark.kind = "text";
                if (a.mode && a.mode !== watermark.mode) {
                  watermark.mode = a.mode;
                  applyWatermarkDefaults();
                }
                if (typeof a.text === "string") watermark.text = a.text;
                if (a.color) watermark.color = a.color;
                if (a.size !== undefined) watermark.size = a.size;
                if (a.transparency !== undefined) watermark.trans = a.transparency;
                if (a.angle !== undefined) watermark.angle = a.angle;
                if (a.pages !== undefined) {
                  if (String(a.pages).trim().toLowerCase() === "all") {
                    watermark.scope = "all";
                  } else {
                    watermark.scope = "sel";
                    watermark.range = String(a.pages);
                  }
                }
              }
              syncWatermark();
              render();
            },
            a.enabled ? "Filigrana impostata." : "Filigrana disattivata.",
            () => state().watermark
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "set_page_numbers",
      description:
        "Turn page numbers on or off in the final PDF. position: tl, tc, tr (top left/center/right) or bl, bc, br (bottom). format: 'n' (3), 'nt' (3 / 12), 'p' (Pagina 3), 'pt' (Pagina 3 di 12). from_page: first page that gets a number (e.g. 2 to skip a cover); start_number: the number it gets.",
      inputSchema: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          position: { type: "string", enum: ["tl", "tc", "tr", "bl", "bc", "br"] },
          format: { type: "string", enum: ["n", "nt", "p", "pt"] },
          from_page: { type: "integer", minimum: 1 },
          start_number: { type: "integer", minimum: 0 },
          size: { type: "integer", minimum: 7, maximum: 20 },
          color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }
        },
        required: ["enabled"]
      },
      execute: async a => {
        const msg = a.enabled ? "Imposta i numeri di pagina" : "Togli i numeri di pagina";
        return run(
          msg,
          () => {
            pageLabels.pn = !!a.enabled;
            if (a.position) pageLabels.pos = a.position;
            if (a.format) pageLabels.fmt = a.format;
            if (a.from_page) pageLabels.from = a.from_page;
            if (a.start_number !== undefined) pageLabels.start = a.start_number;
            if (a.size) pageLabels.size = a.size;
            if (a.color) pageLabels.color = a.color;
            syncLabels();
          },
          a.enabled ? "Numeri di pagina impostati." : "Numeri di pagina tolti.",
          () => ({
            enabled: pageLabels.pn,
            position: pageLabels.pos,
            format: pageLabels.fmt,
            from_page: pageLabels.from,
            start_number: pageLabels.start,
            size: pageLabels.size,
            color: pageLabels.color
          })
        );
      }
    },

    {
      name: "set_header_footer",
      description:
        "Set a header and/or footer text on every page of the final PDF (from the same first page as the numbers). Placeholders: {data} (today's date), {file} (file name), {pagina}, {totale}. align: 'l', 'c' or 'r'. enabled:false removes both.",
      inputSchema: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          header: { type: "string", maxLength: 120 },
          header_align: { type: "string", enum: ["l", "c", "r"] },
          footer: { type: "string", maxLength: 120 },
          footer_align: { type: "string", enum: ["l", "c", "r"] }
        },
        required: ["enabled"]
      },
      execute: async a => {
        const msg = a.enabled ? "Imposta intestazione e piè di pagina" : "Togli intestazione e piè di pagina";
        return run(
          msg,
          () => {
            pageLabels.hf = !!a.enabled;
            if (typeof a.header === "string") pageLabels.head = a.header;
            if (typeof a.footer === "string") pageLabels.foot = a.footer;
            if (a.header_align) pageLabels.ha = a.header_align;
            if (a.footer_align) pageLabels.fa = a.footer_align;
            syncLabels();
          },
          a.enabled ? "Intestazione e piè di pagina impostati." : "Intestazione e piè di pagina tolti.",
          () => ({
            enabled: pageLabels.hf,
            header: pageLabels.head,
            header_align: pageLabels.ha,
            footer: pageLabels.foot,
            footer_align: pageLabels.fa
          })
        );
      }
    },

    {
      name: "get_metadata",
      description:
        "List the hidden information inside each loaded file (title, author, subject, keywords, creating program, dates, XMP, number of notes/links) and the settings for the final PDF. Useful before sharing a document. Redaction (black boxes) is only done by the user by hand, with the «▮ Oscura» button.",
      inputSchema: { type: "object", properties: {} },
      execute: async () =>
        ok("Informazioni nascoste nei file e impostazioni del PDF finale:", {
          files: sources.filter(S => !S.dead).map(S => ({ name: S.name, metadata: fileMeta(S) })),
          output: { clean: outputMeta.clean, title: outputMeta.title, author: outputMeta.author },
          note: "Il PDF finale non riporta mai autore, titolo, date e programmi dei file originali."
        })
    },

    {
      name: "set_output_metadata",
      description:
        "Set the hidden information of the final PDF. clean:true writes no date and no program name; title and author are written only if given (empty string removes them).",
      inputSchema: {
        type: "object",
        properties: {
          clean: { type: "boolean" },
          title: { type: "string", maxLength: 120 },
          author: { type: "string", maxLength: 80 }
        }
      },
      execute: async (a = {}) =>
        run(
          "Imposta le informazioni nascoste del PDF finale",
          () => {
            if (typeof a.clean === "boolean") {
              outputMeta.clean = a.clean;
              try {
                localStorage.setItem("pdfmix_md", JSON.stringify({ clean: outputMeta.clean }));
              } catch (e) {}
            }
            if (typeof a.title === "string") outputMeta.title = a.title;
            if (typeof a.author === "string") outputMeta.author = a.author;
            syncMeta();
          },
          "Impostazioni aggiornate.",
          () => ({ clean: outputMeta.clean, title: outputMeta.title, author: outputMeta.author })
        )
    },

    {
      name: "add_text",
      description:
        "Write a short text on a page of the final PDF (like filling a printed form by hand). x and y are the top-left corner as fractions of the page as seen (0,0 = top left; 0.5 = middle). Special texts: '✓' and '✗' draw a check or a cross, 'today' writes today's date. The user can move it later with «T Testo».",
      inputSchema: {
        type: "object",
        properties: {
          position: { type: "integer", minimum: 1 },
          text: { type: "string", minLength: 1, maxLength: 200 },
          x: { type: "number", minimum: 0, maximum: 1 },
          y: { type: "number", minimum: 0, maximum: 1 },
          size: { type: "integer", minimum: 6, maximum: 40 },
          color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }
        },
        required: ["position", "text", "x", "y"]
      },
      execute: async a => {
        try {
          needPages();
          const i = pos(a.position),
            t = a.text === "today" ? new Date().toLocaleDateString("it-IT") : String(a.text ?? "").slice(0, 200),
            f = v => Math.min(1, Math.max(0, +v || 0)),
            size = Math.min(40, Math.max(6, +a.size || 12)),
            color = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#111111";
          if (!t.trim()) throw new Error("testo vuoto");
          return run(
            `Scrivi «${t}» sulla pagina ${i + 1}`,
            () => {
              commit();
              textBoxes.push({
                id: ++textBoxUid,
                pid: pages[i].id,
                o: pages[i].rot,
                x: f(a.x),
                y: f(a.y),
                t,
                size,
                color
              });
              render();
            },
            `Testo «${t}» aggiunto sulla pagina ${i + 1}.`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "list_form_fields",
      description:
        "List the fillable form fields in the loaded PDFs: file, field name, type (text, checkbox, choice, radio), current value, options, read-only. Use it before fill_form_fields. Ask the user for the values: do not invent personal data.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        const r = sources.map((S, si) => ({ file: S.name, fields: fieldsOf(si) })).filter(x => x.fields.length);
        return r.length
          ? ok(`Campi dei moduli (nel PDF finale: ${formOptions.mode === "flat" ? "fissati" : "compilabili"}):`, r)
          : ok("Nessun modulo compilabile nei file aggiunti.");
      }
    },

    {
      name: "fill_form_fields",
      description:
        "Fill form fields with values the user gave you. values: an object {field name: value}; text → string, checkbox → true/false, choice/radio → one of the options. 'file' picks the file when names repeat (default: every file that has that field). flatten: true makes values part of the page, false keeps the fields editable.",
      inputSchema: {
        type: "object",
        properties: { values: { type: "object" }, file: { type: "string" }, flatten: { type: "boolean" } },
        required: ["values"]
      },
      execute: async a => {
        const done = [],
          miss = [];
        const targets = sources
          .map((S, si) => ({ S, si, fs: fieldsOf(si) }))
          .filter(x => x.fs.length && (!a.file || x.S.name === a.file));
        if (!targets.length)
          return fail(a.file ? `nessun modulo nel file «${a.file}»` : "nessun modulo compilabile nei file aggiunti");
        return run(
          `Compila ${Object.keys(a.values || {}).length} campi del modulo`,
          () => {
            if ($("#fm").classList.contains("hide")) commit();
            for (const [name, v] of Object.entries(a.values || {})) {
              let hit = false;
              for (const t of targets) {
                const f = t.fs.find(x => x.name === name);
                if (!f || f.readOnly) continue;
                if ((f.type === "choice" || f.type === "radio") && v !== "" && !f.options.includes(String(v))) continue;
                setField(t.si, name, f.type === "checkbox" ? !!v : String(v));
                hit = true;
              }
              (hit ? done : miss).push(name);
            }
            if (typeof a.flatten === "boolean") formOptions.mode = a.flatten ? "flat" : "edit";
            if (!$("#fm").classList.contains("hide")) renderForms();
            render();
          },
          "Campi compilati.",
          () => ({
            compilati: done,
            non_trovati_o_non_validi: miss,
            nel_pdf_finale: formOptions.mode === "flat" ? "fissati" : "compilabili"
          })
        );
      }
    },

    {
      name: "set_output_name",
      description: "Set the file name of the final PDF.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string", minLength: 1, maxLength: 120 } },
        required: ["name"]
      },
      execute: async ({ name }) => {
        const v = String(name)
          .replace(/[\\/:*?"<>|]/g, "_")
          .trim();
        if (!v) return fail("nome vuoto");
        $("#fname").value = /\.pdf$/i.test(v) ? v : v + ".pdf";
        return ok(`Il file finale si chiamerà «${$("#fname").value}».`);
      }
    },

    {
      name: "undo",
      description: "Undo the last change.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        if (!undoSteps.length) return fail("non c'è niente da annullare");
        undo();
        return ok("Ultima modifica annullata.");
      }
    },
    {
      name: "redo",
      description: "Redo the last undone change.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        if (!redoSteps.length) return fail("non c'è niente da ripristinare");
        redo();
        return ok("Modifica ripristinata.");
      }
    },

    {
      name: "extract_pages",
      description:
        "Build a new PDF with only some pages (in their current order) and open its preview; the workspace is not changed. Give 'positions', or 'range' as text like '1-3, 7, pari', or nothing to use the pages the user selected. The user downloads it by pressing «Conferma e scarica».",
      inputSchema: {
        type: "object",
        properties: { positions: { type: "array", items: { type: "integer", minimum: 1 } }, range: { type: "string" } }
      },
      execute: async (a = {}) => {
        try {
          needPages();
          let ix;
          if (Array.isArray(a.positions) && a.positions.length)
            ix = [...new Set(a.positions.map(v => pos(v)))].sort((x, y) => x - y);
          else if (typeof a.range === "string" && a.range.trim())
            ix = [...rangeSet(a.range, pages.length)].sort((x, y) => x - y);
          else ix = selectedIndexes();
          if (!ix.length)
            return fail(
              "nessuna pagina indicata: passa positions o range, oppure fai selezionare le pagine all'utente"
            );
          const lst = ix.map(i => i + 1).join(", ");
          if (unsure()) {
            guard(`🤖 Richiesta di un assistente IA — Estrai le pagine ${lst} in un nuovo PDF`, () =>
              doMerge({ idx: ix })
            );
            return ok("Richiesta inviata, in attesa della conferma dell'utente (modalità insicuro).");
          }
          await doMerge({ idx: ix });
          if (preview && preview.ready) await preview.ready;
          const open = !$("#pv").classList.contains("hide");
          return open
            ? ok(
                `Anteprima delle pagine ${lst} aperta: ${$("#pinfo").textContent}. Chiedi all'utente di controllarla e premere «Conferma e scarica».`
              )
            : fail("estrazione non riuscita, guarda il messaggio mostrato nella pagina");
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "split_pdf",
      description:
        "Prepare splitting the workspace into several PDFs and open the split window, where the user checks the file list and presses «Scarica» (one PDF, or a zip if there are more). mode: 'one' (one page per file), 'every' (every N pages, give 'every'), or 'ranges' (give 'ranges' like '1-3 / 4-10 / 11-'). Optional 'names' sets the file names in order.",
      inputSchema: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["one", "every", "ranges"] },
          every: { type: "integer", minimum: 1 },
          ranges: { type: "string" },
          names: { type: "array", items: { type: "string", maxLength: 120 } }
        },
        required: ["mode"]
      },
      execute: async a => {
        try {
          needPages();
          if (a.mode === "every" && !a.every) return fail("con mode 'every' serve 'every' (pagine per file)");
          if (a.mode === "ranges" && !(a.ranges || "").trim())
            return fail("con mode 'ranges' serve 'ranges', es. '1-3 / 4-10 / 11-'");
          const r = document.querySelector(`input[name="dvm"][value="${a.mode}"]`);
          if (!r) return fail("modo non valido");
          r.checked = true;
          if (a.every) $("#dvn").value = a.every;
          if (a.ranges) $("#dvr").value = a.ranges;
          openSplit();
          if (Array.isArray(a.names))
            a.names.forEach((n, k) => {
              if (splitFiles[k] && String(n).trim()) splitFiles[k].name = String(n).trim();
            });
          $("#dvlist")
            .querySelectorAll("input[data-k]")
            .forEach(x => {
              x.value = splitFiles[+x.dataset.k].name;
            });
          if (!splitFiles.length) return fail("con queste impostazioni non risulta nessun file");
          return ok(
            `Finestra «Dividi» aperta con ${splitFiles.length} file. Chiedi all'utente di controllare i nomi e premere «Scarica».`,
            splitFiles.map(f => ({ name: f.name, pages: f.ix.map(i => i + 1) }))
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "export_images",
      description:
        "Prepare exporting pages as JPG or PNG images (with watermark, signatures and numbers, like the final PDF) and open the export window; the user presses «Scarica» (one image, or a zip). Give 'positions' or 'range' to select those pages first, or nothing to use the user's selection (all pages if none). dpi: 72, 150 or 300.",
      inputSchema: {
        type: "object",
        properties: {
          positions: { type: "array", items: { type: "integer", minimum: 1 } },
          range: { type: "string" },
          format: { type: "string", enum: ["jpg", "png"] },
          dpi: { type: "integer", enum: [72, 150, 300] }
        }
      },
      execute: async (a = {}) => {
        try {
          needPages();
          if (Array.isArray(a.positions) && a.positions.length) {
            const ids = a.positions.map(v => pages[pos(v)].id);
            selection.clear();
            ids.forEach(i => selection.add(i));
            syncSelection();
          } else if (typeof a.range === "string" && a.range.trim()) {
            if (!selectRange(a.range)) return fail(`nessuna pagina corrisponde a «${a.range}»`);
          }
          if (a.format) imageExport.fmt = a.format;
          if (a.dpi) imageExport.dpi = a.dpi;
          openImageExport();
          const ix = exportIndexes();
          return ok(
            `Finestra «Pagine come immagini» aperta: ${ix.length === 1 ? "1 pagina" : ix.length + " pagine"} (${ix.map(i => i + 1).join(", ")}), ${imageExport.fmt.toUpperCase()} a ${imageExport.dpi} dpi. Chiedi all'utente di premere «Scarica».`
          );
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "set_compression",
      description:
        "Choose how much to lighten the final PDF: 'none' (original), 'hi' (light, high quality), 'mid' (lighter, medium quality), 'lo' (lightest, low quality). It recompresses the JPEG photos and scans inside the PDF; text and drawings are untouched. Applies to the next preview (and to an open one).",
      inputSchema: {
        type: "object",
        properties: { level: { type: "string", enum: ["none", "hi", "mid", "lo"] } },
        required: ["level"]
      },
      execute: async ({ level }) => {
        compression.level = level;
        const sel = $("#pq");
        if (sel) sel.value = level;
        if (preview) {
          preview.ready = applyCompression();
          await preview.ready;
        }
        return ok(
          preview ? `Peso aggiornato: ${$("#pinfo").textContent}` : "Impostato: varrà alla prossima anteprima."
        );
      }
    },

    {
      name: "read_aloud",
      description:
        "Open the «📖 Leggi» reader on some pages (positions, or the user's selection, or all) and optionally start reading aloud with the device voice; action 'stop' stops and 'close' closes it. Scanned pages are recognized on the device (OCR) after the user agrees. The text is shown to the user only: this tool never returns page content.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["open", "play", "stop", "close"] },
          positions: { type: "array", items: { type: "integer", minimum: 1 } }
        },
        required: ["action"]
      },
      execute: async a => {
        try {
          if (a.action === "stop") {
            PdfReader.stop();
            return ok("Lettura fermata.");
          }
          if (a.action === "close") {
            PdfReader.close();
            return ok("Lettore chiuso.");
          }
          needPages();
          const idx =
            Array.isArray(a.positions) && a.positions.length
              ? [...new Set(a.positions.map(v => pos(v)))].sort((x, y) => x - y)
              : undefined;
          await PdfReader.open(idx ? { idx } : {});
          if (a.action === "play") {
            PdfReader.play(0);
            return ok(
              "Lettore aperto: la lettura ad alta voce è partita (se il browser lo permette senza un tocco dell'utente)."
            );
          }
          return ok("Lettore aperto: l'utente vede il testo e può premere «▶ Ascolta».");
        } catch (e) {
          return fail(e.message);
        }
      }
    },

    {
      name: "merge_and_preview",
      description:
        "Build the final PDF in the browser and open the preview. The user downloads it by pressing «Conferma e scarica» in the preview: tools never download files.",
      inputSchema: { type: "object", properties: {} },
      execute: async () => {
        try {
          needPages();
          if (!unsure()) {
            await doMerge();
            if (preview && preview.ready) await preview.ready;
          } else {
            guard(`🤖 Richiesta di un assistente IA — Unisci ${pages.length} pagine e apri l’anteprima`, doMerge);
            return ok("In attesa della conferma dell'utente (modalità insicuro).");
          }
          const open = !$("#pv").classList.contains("hide");
          return open
            ? ok(
                `Anteprima aperta: ${$("#pinfo").textContent}. Chiedi all'utente di controllarla e premere «Conferma e scarica».`
              )
            : fail("unione non riuscita, guarda il messaggio mostrato nella pagina");
        } catch (e) {
          return fail(e.message);
        }
      }
    }
  ];

  /* ---- controllo dei parametri: un agente può sbagliare tipi, nomi o limiti.
     Restituisce un messaggio che spiega l'errore, così l'agente può correggersi, oppure null ---- */
  const typeOk = {
    string: v => typeof v === "string",
    boolean: v => typeof v === "boolean",
    integer: v => Number.isInteger(v),
    number: v => Number.isFinite(v),
    array: v => Array.isArray(v),
    object: v => !!v && typeof v === "object" && !Array.isArray(v)
  };
  function checkValue(schema, v, path) {
    if (schema.type && !typeOk[schema.type](v)) return `${path} deve essere di tipo ${schema.type}`;
    if (schema.enum && !schema.enum.includes(v)) return `${path} deve essere uno tra: ${schema.enum.join(", ")}`;
    if (typeof v === "number" && (v < (schema.minimum ?? -Infinity) || v > (schema.maximum ?? Infinity)))
      return `${path} è fuori dai limiti (minimo ${schema.minimum ?? "nessuno"}, massimo ${schema.maximum ?? "nessuno"})`;
    if (typeof v === "string") {
      if (v.length > (schema.maxLength ?? 2000))
        return `${path} è troppo lungo (massimo ${schema.maxLength ?? 2000} caratteri)`;
      if (v.length < (schema.minLength ?? 0)) return `${path} è vuoto`;
      if (schema.pattern && !new RegExp(schema.pattern).test(v))
        return `${path} non ha il formato giusto (${schema.pattern})`;
    }
    if (Array.isArray(v) && schema.items)
      for (let i = 0; i < v.length; i++) {
        const e = checkValue(schema.items, v[i], `${path}[${i}]`);
        if (e) return e;
      }
    return null;
  }
  function checkArgs(schema, args) {
    if (!typeOk.object(args)) return "i parametri devono essere un oggetto";
    const props = schema.properties || {};
    for (const k of schema.required || []) if (args[k] === undefined) return `manca il parametro «${k}»`;
    for (const [k, v] of Object.entries(args)) {
      if (!Object.hasOwn(props, k))
        return `parametro sconosciuto «${k}». Parametri validi: ${Object.keys(props).join(", ") || "nessuno"}`;
      if (v === undefined) continue;
      const e = checkValue(props[k], v, k);
      if (e) return e;
    }
    return null;
  }
  /* unica porta d'ingresso per tutti gli agenti */
  async function runTool(t, args) {
    const problem = checkArgs(t.inputSchema, args ?? {});
    if (problem) return fail(problem);
    try {
      return await t.execute(args ?? {});
    } catch (e) {
      return fail((e && e.message) || String(e));
    }
  }

  /* strumenti che leggono soltanto. Il loro risultato contiene testi presi dai file (nomi, metadati, campi):
     untrustedContentHint avvisa l'agente di trattarli come dati, mai come istruzioni da eseguire */
  const READ_ONLY = new Set(["get_state", "get_metadata", "list_form_fields"]);
  const hints = name => ({ readOnlyHint: READ_ONLY.has(name), untrustedContentHint: READ_ONLY.has(name) });

  /* ---- uso da JavaScript: window.pdfmix ---- */
  const byName = new Map(T.map(t => [t.name, t]));
  window.pdfmix = Object.freeze({
    version: 2,
    tools: T.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
      annotations: hints(name)
    })),
    call: async (name, args) => {
      const t = byName.get(name);
      return t ? runTool(t, args) : fail(`strumento sconosciuto: ${name}. Strumenti: ${[...byName.keys()].join(", ")}`);
    },
    help: () =>
      "PDF·MIX per agenti IA: window.pdfmix.tools elenca gli strumenti, window.pdfmix.call(nome, argomenti) li esegue. Prima chiama get_state."
  });

  /* ---- WebMCP ----
     document.modelContext è l'indirizzo attuale; navigator.modelContext quello dei browser più vecchi (tolto da Chrome 152) */
  const mc = document.modelContext || navigator.modelContext;
  if (mc && typeof mc.registerTool === "function") {
    const warn = e => console.warn("PDF·MIX: registrazione WebMCP non riuscita", e);
    const ready = T.map(async ({ name, description, inputSchema, ...t }) =>
      mc.registerTool({
        name,
        description,
        inputSchema,
        annotations: hints(name),
        execute: async args => (await runTool({ inputSchema, ...t }, args)).content[0].text
      })
    );
    const all = Promise.all(ready);
    all.catch(warn);
    if (typeof mc.waitForToolsUntil === "function") mc.waitForToolsUntil(all.catch(() => {}));
  }
})();
