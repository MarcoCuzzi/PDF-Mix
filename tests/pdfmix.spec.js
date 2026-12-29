/* Test automatici di PDF·MIX. Aprono l'app in un browser vero, usano le funzioni come farebbe un utente
   e controllano il PDF finale contando i pixel di un colore. Si avviano con: cd tests && npm install && npm test */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const FILE = "input[type=file][multiple]";

let errors, outside;
test.beforeEach(async ({ context }) => {
  errors = [];
  outside = [];
  context.on("weberror", e => errors.push(String(e.error())));
  context.on("request", r => {
    if (!/^(http:\/\/127\.0\.0\.1:8123|blob:|data:)/.test(r.url())) outside.push(r.url());
  });
});
test.afterEach(() => {
  expect(errors, "errori JavaScript").toEqual([]);
  expect(outside, "collegamenti verso l'esterno").toEqual([]);
});

async function open(context) {
  const page = await context.newPage();
  await page.goto("index.html");
  if (await page.locator("#pbnOk").isVisible()) await page.click("#pbnOk");
  return page;
}
/* PDF di prova creati con pdf-lib: kind = "secret" (blocco rosso), "form" (campo «nome»), "photo" (JPEG pesante) */
async function make(page, kind) {
  return Buffer.from(
    await page.evaluate(async kind => {
      const d = await PDFLib.PDFDocument.create(),
        p = d.addPage([595, 842]);
      if (kind === "secret") {
        p.drawRectangle({ x: 60, y: 740, width: 200, height: 50, color: PDFLib.rgb(1, 0, 0) });
        d.addPage([595, 842]);
      }
      if (kind === "form") {
        const f = d.getForm().createTextField("nome");
        f.addToPage(p, { x: 60, y: 700, width: 300, height: 30 });
      }
      if (kind === "scan") {
        /* due pagine «scansionate»: solo immagini di testo, una in inglese e una in italiano */
        for (const [pg, rows] of [
          [
            p,
            [
              "The weather was beautiful yesterday,",
              "so we walked through the old bridge",
              "and thought about knowledge."
            ]
          ],
          [
            d.addPage([595, 842]),
            ["Perché la città è così bella?", "Più tardi andrà al caffè,", "però non c'è la verità."]
          ]
        ]) {
          const c = document.createElement("canvas");
          c.width = 1600;
          c.height = 1000;
          const x = c.getContext("2d");
          x.fillStyle = "#fff";
          x.fillRect(0, 0, 1600, 1000);
          x.fillStyle = "#111";
          x.font = "64px serif";
          rows.forEach((t, i) => x.fillText(t, 100, 200 + i * 120));
          const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92));
          pg.drawImage(await d.embedJpg(await b.arrayBuffer()), { x: 0, y: 400, width: 595, height: 372 });
        }
      }
      if (kind === "many")
        for (let i = 1; i < 60; i++) d.addPage([595, 842]).drawText("pagina " + (i + 1), { x: 60, y: 700 });
      if (kind === "photo") {
        const c = document.createElement("canvas");
        c.width = 2000;
        c.height = 1500;
        const x = c.getContext("2d"),
          im = x.createImageData(2000, 1500);
        let s = 1;
        for (let i = 0; i < im.data.length; i++) {
          s = (s * 16807) % 2147483647;
          im.data[i] = i % 4 === 3 ? 255 : s % 256;
        }
        x.putImageData(im, 0, 0);
        const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.95));
        p.drawImage(await d.embedJpg(await b.arrayBuffer()), { x: 0, y: 0, width: 595, height: 446 });
        d.addPage([595, 842]);
      }
      return [...(await d.save())];
    }, kind)
  );
}
async function add(page, kind, name = kind + ".pdf") {
  const n = await page.evaluate(() => pages.length);
  await page.setInputFiles(FILE, { name, mimeType: "application/pdf", buffer: await make(page, kind) });
  await expect.poll(() => page.evaluate(() => pages.length)).toBeGreaterThan(n);
}
/* per ogni pagina del PDF finale: pixel del colore cercato e loro centro (0-1), con la pagina girata di "turn" gradi rispetto a come si vede */
const look = (page, color, turn = 0) =>
  page.evaluate(
    async ([color, turn]) => {
      const d = await pdfOpen((await buildPdf()).bytes.slice()),
        out = [];
      for (let i = 1; i <= d.numPages; i++) {
        const pg = await d.getPage(i),
          v = pg.getViewport({ scale: 1, rotation: (((pg.rotate + turn) % 360) + 360) % 360 }),
          c = document.createElement("canvas");
        c.width = Math.round(v.width);
        c.height = Math.round(v.height);
        const x = c.getContext("2d");
        x.fillStyle = "#fff";
        x.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: x, viewport: v }).promise;
        const a = x.getImageData(0, 0, c.width, c.height).data;
        let n = 0,
          sx = 0,
          sy = 0;
        for (let k = 0; k < a.length; k += 4) {
          const r = a[k],
            g = a[k + 1],
            b = a[k + 2];
          if (
            color === "red"
              ? r > 180 && g < 90 && b < 90
              : color === "green"
                ? g > 130 && r < 90 && b < 90
                : r < 130 && g < 130 && b < 130
          ) {
            n++;
            sx += (k / 4) % c.width;
            sy += Math.floor(k / 4 / c.width);
          }
        }
        out.push({ n, x: n ? sx / n / c.width : 0, y: n ? sy / n / c.height : 0 });
      }
      return out;
    },
    [color, turn]
  );
const count = async (page, color) => (await look(page, color)).map(p => p.n);
const act = (page, a, i = 0) => page.evaluate(([a, i]) => pageAction(pages[i].id, a), [a, i]);
async function drag(page, sel, x0, y0, x1, y1) {
  const b = await page.locator(sel).boundingBox();
  await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 5 });
  await page.mouse.up();
}
/* oscura il blocco rosso della prima pagina, con il mouse */
async function redact(page) {
  await page.click("#rdbtn");
  await page.waitForTimeout(300);
  await drag(page, "#rdov", 0.08, 0.05, 0.48, 0.14);
  await page.click("#rdx");
}
const addSign = page =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 200;
    c.height = 100;
    const x = c.getContext("2d");
    x.fillStyle = "#00b400";
    x.fillRect(0, 0, 200, 100);
    signatures.list.push({ id: "t", cv: c, ar: 2, url: c.toDataURL() });
    renderSigs();
  });
const close = (a, b) => {
  expect(Math.abs(a.x - b.x)).toBeLessThan(0.012);
  expect(Math.abs(a.y - b.y)).toBeLessThan(0.012);
};
const undo = page => page.evaluate(() => undo());

test.describe("oscuramento", () => {
  test("copre il dato anche dopo ogni rotazione", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    expect((await count(p, "red"))[0]).toBeGreaterThan(5000);
    await redact(p);
    expect((await count(p, "red"))[0]).toBe(0);
    for (let i = 0; i < 4; i++) {
      await act(p, "cw");
      expect((await count(p, "red"))[0], `giro ${i + 1}`).toBe(0);
    }
  });
  test("disegnato su una pagina già ruotata, resta giusto se la si raddrizza", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    await act(p, "cw");
    await p.click("#rdbtn");
    await p.waitForTimeout(300);
    await drag(p, "#rdov", 0.85, 0.08, 0.96, 0.48);
    await p.click("#rdx");
    expect((await count(p, "red"))[0]).toBe(0);
    await act(p, "ccw");
    expect((await count(p, "red"))[0]).toBe(0);
  });
  test("vale anche per la copia della pagina", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    await redact(p);
    await act(p, "dup");
    expect(await count(p, "red")).toEqual([0, 0, 0]);
  });
});

test.describe("testi e firme", () => {
  for (const lite of [false, true])
    test("seguono il foglio quando ruota" + (lite ? " (pagina alleggerita)" : ""), async ({ context }) => {
      const p = await open(context);
      await add(p, "form");
      await addSign(p);
      if (lite)
        await p.evaluate(() => {
          pages[0] = { ...pages[0], lite: "hi" };
          render();
        });
      await p.evaluate(() => {
        signatures.items.push({ id: "i1", sid: "t", pid: pages[0].id, o: 0, cx: 0.7, cy: 0.8, w: 0.3 });
        textBoxes.push({
          id: ++textBoxUid,
          pid: pages[0].id,
          o: 0,
          x: 0.2,
          y: 0.5,
          t: "MMMMMM",
          size: 30,
          color: "#ff0000"
        });
        render();
      });
      const s0 = (await look(p, "green"))[0],
        t0 = (await look(p, "red"))[0];
      expect(s0.n).toBeGreaterThan(5000);
      expect(t0.n).toBeGreaterThan(300);
      for (let i = 1; i < 4; i++) {
        await act(p, "cw");
        const s = (await look(p, "green", -90 * i))[0],
          t = (await look(p, "red", -90 * i))[0]; /* si riguarda il foglio dritto */
        close(s, s0);
        close(t, t0);
        expect(Math.abs(s.n - s0.n) / s0.n).toBeLessThan(0.05);
      }
    });
  test("l'editor mostra e sposta la firma dove finisce nel PDF, anche a pagina girata", async ({ context }) => {
    const p = await open(context);
    await add(p, "form");
    await addSign(p);
    await p.evaluate(() => {
      signatures.items.push({ id: "i1", sid: "t", pid: pages[0].id, o: 0, cx: 0.7, cy: 0.8, w: 0.3 });
      textBoxes.push({
        id: ++textBoxUid,
        pid: pages[0].id,
        o: 0,
        x: 0.2,
        y: 0.5,
        t: "MMMMMM",
        size: 30,
        color: "#ff0000"
      });
      render();
    });
    await act(p, "cw");
    const mid = async (ov, el) => {
      const o = await p.locator(ov).boundingBox(),
        b = await p.locator(el).boundingBox();
      return { x: (b.x + b.width / 2 - o.x) / o.width, y: (b.y + b.height / 2 - o.y) / o.height, w: b.width / o.width };
    };
    await p.evaluate(() => openSignatureEditor());
    await p.waitForTimeout(400);
    close(await mid("#plov", ".sgi img"), (await look(p, "green"))[0]);
    const m = await mid("#plov", ".sgi img");
    await drag(p, "#plov", m.x, m.y, 0.5, 0.4);
    const m2 = await mid("#plov", ".sgi img");
    close(m2, { x: 0.5, y: 0.4 });
    close(m2, (await look(p, "green"))[0]);
    await p.click("#plx");
    await p.click("#tbbtn");
    await p.waitForTimeout(400);
    const t = await mid("#tbov", "#tbov .ti");
    close(t, (await look(p, "red"))[0]);
    await drag(p, "#tbov", t.x, t.y, 0.6, 0.6);
    close(await mid("#tbov", "#tbov .ti"), (await look(p, "red"))[0]);
  });
});

test.describe("Indietro", () => {
  test("annulla e ripristina oscuramento, testo, firma e modulo", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    await add(p, "form");
    await addSign(p);
    const st = () =>
      p.evaluate(() => [
        [...redactions.values()].flat().length,
        textBoxes.length,
        signatures.items.length,
        (formValues.get(1) || new Map()).get("nome") || ""
      ]);
    await redact(p);
    await p.click("#tbbtn");
    await p.fill("#tbIn", "ciao");
    await p.click("#tbAdd");
    await p.click("#tbx");
    await p.evaluate(() => openSignatureEditor());
    await p.click("#plsig [data-sid]");
    await p.click("#plx");
    await p.click("#fmbtn");
    await p.fill("#fmlist input[type=text]", "MARIO");
    await p.click("#fmx");
    expect(await st()).toEqual([1, 1, 1, "MARIO"]);
    await undo(p);
    expect(await st()).toEqual([1, 1, 1, ""]);
    await undo(p);
    expect(await st()).toEqual([1, 1, 0, ""]);
    await undo(p);
    expect(await st()).toEqual([1, 0, 0, ""]);
    await undo(p);
    expect(await st()).toEqual([0, 0, 0, ""]);
    expect(await p.evaluate(() => pages.length)).toBe(3);
    for (let i = 0; i < 4; i++) await p.evaluate(() => redo());
    expect(await st()).toEqual([1, 1, 1, "MARIO"]);
  });
  test("aprire e chiudere una finestra senza cambiare niente non aggiunge passi", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    const n = await p.evaluate(() => undoSteps.length);
    await p.click("#rdbtn");
    await p.click("#rdx");
    await p.click("#tbbtn");
    await p.click("#tbx");
    expect(await p.evaluate(() => undoSteps.length)).toBe(n);
  });
});

test.describe("PDF finale", () => {
  test("le pagine alleggerite conservano i campi compilati", async ({ context }) => {
    const p = await open(context);
    await add(p, "form");
    await p.evaluate(() => {
      pages[0] = { ...pages[0], lite: "hi" };
    });
    const empty = (await count(p, "dark"))[0];
    await p.evaluate(() => setField(0, "nome", "MARIO ROSSI MARIO"));
    expect((await count(p, "dark"))[0]).toBeGreaterThan(empty + 50);
  });
  test("modificare le pagine durante la creazione non cambia il risultato", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    expect(
      await p.evaluate(async () => {
        for (let i = 0; i < 4; i++) pages.push(...pages.map(q => ({ ...q, id: ++lastUid })));
        const r = buildPdf();
        setTimeout(() => pages.splice(0, 3), 5);
        return (await r).count;
      })
    ).toBe(32);
  });
  test("«Dividi» rispetta il peso scelto", async ({ context }) => {
    const p = await open(context);
    await add(p, "photo");
    const size = async lv => {
      await p.click("#splitbtn");
      await p.check("input[name=dvm][value=every]");
      await p.fill("#dvn", "5");
      await p.selectOption("#dvq", lv);
      const [d] = await Promise.all([p.waitForEvent("download"), p.click("#dvok")]);
      return fs.statSync(await d.path()).size;
    };
    const full = await size("none"),
      small = await size("lo");
    expect(small).toBeLessThan(full * 0.4);
  });
});

test.describe("salvataggio sul dispositivo", () => {
  for (const how of ["resize", "hidden"])
    test(`«Riprendi il lavoro» non perde niente (${how})`, async ({ context }) => {
      const p = await open(context);
      await add(p, "secret");
      await p.waitForTimeout(800);
      await p.reload();
      await expect(p.locator("#asr")).toBeVisible();
      if (how === "resize") await p.setViewportSize({ width: 850, height: 1000 });
      else
        await p.evaluate(() => {
          Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
          document.dispatchEvent(new Event("visibilitychange"));
        });
      await p.waitForTimeout(800);
      await p.click("#asrYes");
      await expect.poll(() => p.evaluate(() => pages.length)).toBe(2);
    });
  test("dopo «Svuota» il vecchio file non torna su disco", async ({ context }) => {
    const p = await open(context);
    await add(p, "secret");
    await p.waitForTimeout(600);
    await p.click("#clear");
    await p.waitForTimeout(600);
    await add(p, "form");
    await expect
      .poll(() => p.evaluate(async () => (await database.run("files", "readonly", s => s.getAll())).map(f => f.name)))
      .toEqual(["form.pdf"]);
  });
  test("due schede non si sovrascrivono", async ({ context }) => {
    const a = await open(context);
    await add(a, "secret");
    await a.waitForTimeout(600);
    const b = await open(context);
    await expect(b.locator("#asTag")).toContainText("non salvato");
    await add(b, "form");
    await b.waitForTimeout(600);
    expect(
      await a.evaluate(async () => (await database.run("files", "readonly", s => s.getAll())).map(f => f.name))
    ).toEqual(["secret.pdf"]);
  });
  test("in modalità anonima non resta niente, nemmeno le firme", async ({ context }) => {
    const p = await open(context);
    await p.click("#anon");
    await add(p, "secret");
    await addSign(p);
    await p.evaluate(() => saveSignatures());
    await p.waitForTimeout(600);
    expect(
      await p.evaluate(async () => [
        (await database.run("files", "readonly", s => s.getAll())).length,
        localStorage.pdfmix_sigs ?? null,
        localStorage.pdfmix_state ?? null
      ])
    ).toEqual([0, null, null]);
  });
});

test("l'anteprima tiene in memoria solo le pagine vicine a quelle visibili", async ({ context }) => {
  const p = await open(context);
  await add(p, "many");
  await p.evaluate(() => doMerge());
  const drawn = () =>
    p.evaluate(() => [...document.querySelectorAll("#pbody figure")].filter(f => f.dataset.on).map(f => +f.dataset.n));
  await expect(p.locator("#pbody figure")).toHaveCount(60);
  await expect.poll(async () => (await drawn()).includes(1)).toBe(true);
  await p.waitForTimeout(500);
  expect((await drawn()).length).toBeLessThan(30);
  await p.evaluate(() => {
    const b = document.querySelector("#pbody");
    b.scrollTop = b.scrollHeight;
  });
  await expect.poll(async () => (await drawn()).includes(60)).toBe(true);
  await p.waitForTimeout(500);
  expect(await drawn()).not.toContain(1);
  await p.locator("#pbody figure").last().click();
  await expect
    .poll(() => p.evaluate(() => document.querySelector("#pbody figure.big canvas").width))
    .toBeGreaterThan(800);
});

test("riconosce il testo delle scansioni in inglese e in italiano", async ({ context }) => {
  test.setTimeout(120000);
  const p = await open(context);
  await add(p, "scan");
  await p.click("#lrbtn");
  await p.selectOption("#lrOcrL", "ita+eng");
  await p.click("#lrOcrGo");
  await expect(p.locator("#lrProg")).toContainText("✓", { timeout: 90000 });
  const t = await p.locator("#lrText").innerText();
  expect(t).toContain("thought about knowledge");
  expect(t).toContain("città è così bella");
  await p.selectOption("#lrOcrL", "eng");
  await p.click("#lrOcrGo");
  await expect(p.locator("#lrProg")).toContainText("⏳");
  await expect(p.locator("#lrProg")).toContainText("✓", { timeout: 90000 });
  expect(await p.locator("#lrText").innerText()).toContain("walked through the old bridge");
});

test("gli strumenti per agenti non possono inserire HTML nella pagina", async ({ context }) => {
  const p = await open(context);
  await add(p, "secret");
  const text = '<b class="hack">';
  const rejected = await call(p, "add_text", { position: 1, text, x: 0.1, y: 0.1, color: 'red">' + text });
  expect(rejected.err).toBe(true);
  expect((await call(p, "add_text", { position: 1, text, x: 0.1, y: 0.1 })).err).toBe(false);
  await p.click("#tbbtn");
  await expect(p.locator("#tbov .ti")).toHaveCount(1);
  await expect(p.locator(".hack")).toHaveCount(0);
});

/* tests/files: lo stesso modulo cifrato AES-256 con password «ciao»; "vietato" permette solo la stampa */
for (const [file, images] of [
  ["protetto.pdf", 0],
  ["vietato.pdf", 1]
])
  test(`PDF con password: ${file}`, async ({ context }) => {
    const p = await open(context);
    await p.setInputFiles(FILE, __dirname + "/files/" + file);
    await p.fill("#pwIn", "sbagliata");
    await p.keyboard.press("Enter");
    await expect(p.locator("#pwmsg")).toContainText("sbagliata");
    await p.fill("#pwIn", "ciao");
    await p.keyboard.press("Enter");
    await expect.poll(() => p.evaluate(() => pages.length)).toBe(1);
    const r = await p.evaluate(async () => {
      const b = await buildPdf(),
        d = await pdfOpen(b.bytes.slice());
      return [b.raster, (await (await d.getPage(1)).getTextContent()).items.map(i => i.str).join(" ")];
    });
    expect(r[0]).toBe(images);
    expect(r[1].includes("Nome:")).toBe(!images);
    /* su disco resta la versione cifrata, senza password */
    await expect
      .poll(() =>
        p.evaluate(async () =>
          (await database.run("files", "readonly", s => s.getAll())).map(f =>
            new TextDecoder("latin1").decode(f.buf).includes("/Encrypt")
          )
        )
      )
      .toEqual([true]);
    expect(await p.evaluate(async () => JSON.stringify(await database.get("kv", "state")))).not.toContain("ciao");
  });

/* scansione sporca: testo con granelli, bordo scuro e riga verticale */
test("Leggi: i granelli di una scansione non diventano punteggiatura", async ({ context }) => {
  test.setTimeout(120000);
  const p = await open(context);
  const jpg = await p.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 1240;
    c.height = 900;
    const x = c.getContext("2d");
    x.fillStyle = "#f4f4f4";
    x.fillRect(0, 0, 1240, 900);
    x.fillStyle = "#222";
    x.font = "36px serif";
    [
      "The city was slowly waking up; the sun rose",
      "behind the hills, and the streets were empty.",
      "Mark walked to the station with a bag."
    ].forEach((t, i) => x.fillText(t, 110, 150 + i * 62));
    x.fillText("He thought about the journey - a long one.", 110, 460);
    let s = 7;
    const r = n => (s = (s * 16807) % 2147483647) % n;
    x.fillStyle = "#444";
    for (let i = 0; i < 260; i++) {
      x.beginPath();
      x.arc(r(1240), r(900), 1 + r(3), 0, 7);
      x.fill();
    }
    x.fillRect(0, 0, 24, 900);
    x.fillRect(62, 0, 2, 900);
    const b = await new Promise(k => c.toBlob(k, "image/jpeg", 0.8));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await p.setInputFiles(FILE, { name: "sporca.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpg) });
  await expect.poll(() => p.evaluate(() => pages.length)).toBe(1);
  await p.click("#lrbtn");
  await p.selectOption("#lrOcrL", "eng");
  await p.click("#lrOcrGo");
  await expect(p.locator("#lrProg")).toContainText("✓", { timeout: 90000 });
  const t = await p.locator("#lrText section").innerText();
  expect(t).toContain("waking up; the sun"); /* la punteggiatura vera resta */
  /* e resta anche ogni parola, comprese quelle corte e basse */
  const words = t.toLowerCase().match(/[a-z]+/g);
  for (const w of "the city was slowly waking up the sun rose behind the hills and the streets were empty to the station with a bag he thought about the journey a long one".split(
    " "
  ))
    expect(words, "manca: " + w).toContain(w);
  expect(t).toMatch(/behind the hills,\s+and/);
  expect(t.replace(/^.*riconosciuto/, "").match(/(^|\s)[^\p{L}\p{N}\s-]+(?=\s|$)/gu)).toBeNull();
});

test("Leggi: la voce salta i simboli e segue la lingua anche se la pagina viene tradotta", async ({ context }) => {
  await context.addInitScript(() => {
    window.said = [];
    const V = [
      ["Elsa", "it-IT"],
      ["Zira", "en-US"]
    ].map(([name, lang]) => ({ name, lang, localService: true, voiceURI: name }));
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => V,
        cancel() {},
        addEventListener() {},
        speak(u) {
          said.push([u.voice.name, u.text]);
          setTimeout(() => u.onend(), 5);
        }
      }
    });
    window.SpeechSynthesisUtterance = function (text) {
      this.text = text;
    };
  });
  const p = await open(context);
  const pdf = await p.evaluate(async () => {
    const d = await PDFLib.PDFDocument.create(),
      g = d.addPage([595, 842]);
    [
      "La citta si svegliava e il sole era sopra le colline. Marco",
      "camminava verso la stazione con una borsa ; * | era felice.",
      "",
      "Indice ............................ 12"
    ].forEach((t, i) => t && g.drawText(t, { x: 50, y: 760 - i * 20, size: 12 }));
    return [...(await d.save())];
  });
  await p.setInputFiles(FILE, { name: "testo.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) });
  await expect.poll(() => p.evaluate(() => pages.length)).toBe(1);
  await p.click("#lrbtn");
  await expect(p.locator("#lrText .s").first()).toBeVisible();
  const listen = async () => {
    await p.evaluate(() => (said.length = 0));
    await p.click("#lrPlay");
    await expect(p.locator("#lrPlay")).toHaveText("▶ Ascolta");
    return p.evaluate(() => said);
  };
  let said = await listen();
  expect(said.every(s => s[0] === "Elsa")).toBe(true);
  expect(said.map(s => s[1]).join(" ")).not.toMatch(/[*|]|\.{3}|\s;/);
  expect(said.map(s => s[1]).join(" ")).toContain("Indice 12");
  /* come fa la traduzione di Chrome: cambia il testo dentro gli elementi */
  await p.evaluate(() => {
    const en = "The city was waking up and the sun was over the hills. Mark was at the station with a bag.";
    document
      .querySelectorAll("#lrText .s")
      .forEach((s, i) => (s.innerHTML = "<font><font>" + (i ? "The end." : en) + "</font></font>"));
  });
  said = await listen();
  expect(said.length).toBeGreaterThan(0);
  expect(said.every(s => s[0] === "Zira")).toBe(true);
});

/* giro completo: ogni finestra si apre e si chiude senza errori, con filigrana, numeri e intestazione nel PDF */
for (const phone of [false, true])
  test("tutte le finestre si aprono e si chiudono" + (phone ? " (telefono)" : ""), async ({ browser }) => {
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1280, height: 850 } }
    );
    context.on("weberror", e => errors.push(String(e.error())));
    const p = await open(context);
    await add(p, "secret");
    await add(p, "form");
    const shown = () => p.evaluate(() => MODALS.filter(id => !document.querySelector(id).classList.contains("hide")));
    for (const [btn, dlg] of [
      ["#splitbtn", "#dv"],
      ["#lrbtn", "#lr"],
      ["#tbbtn", "#tb"],
      ["#fmbtn", "#fm"],
      ["#rdbtn", "#rd"],
      ["#ltbtn", "#lt"],
      ["#gear", "#st"]
    ]) {
      await p.evaluate(b => document.querySelector(b).click(), btn);
      await expect.poll(shown, btn).toEqual([dlg]);
      await p.waitForTimeout(150);
      await p.keyboard.press("Escape");
      await expect.poll(shown, "chiusura " + btn).toEqual([]);
    }
    await p.evaluate(() => {
      openImageExport();
    });
    expect(await shown()).toEqual(["#ex"]);
    await p.keyboard.press("Escape");
    if (phone) {
      await p.click("#dkMore");
      expect(await shown()).toEqual(["#sheet"]);
      await p.keyboard.press("Escape");
      await p.locator("#grid .pg").first().tap();
      await expect.poll(shown).toEqual(["#sheet"]);
      await p.keyboard.press("Escape");
    }
    await p.evaluate(() => document.querySelector("#gear").click());
    await p.evaluate(() => {
      for (const id of ["#pnOn", "#hfOn"]) {
        const c = document.querySelector(id);
        c.checked = true;
        c.dispatchEvent(new Event("change"));
      }
      const h = document.querySelector("#hfHead");
      h.value = "{file} {data}";
      h.dispatchEvent(new Event("input", { bubbles: true }));
      watermark.on = true;
    });
    await p.keyboard.press("Escape");
    for (const a of ["cw", "dup", "r", "l", "del"]) await act(p, a, a === "l" ? 1 : 0);
    const r = await p.evaluate(async () => {
      const b = await buildPdf(),
        d = await pdfOpen(b.bytes.slice()),
        t = await (await d.getPage(2)).getTextContent();
      return [b.count, t.items.map(i => i.str).join(" ")];
    });
    expect(r[0]).toBe(3);
    expect(r[1]).toMatch(/unito .*20\d\d/);
    await p.evaluate(() => doMerge());
    await expect(p.locator("#pbody figure")).toHaveCount(3);
    const [d] = await Promise.all([
      p.waitForEvent("download"),
      p.evaluate(() => document.querySelector("#pok").click())
    ]);
    expect(d.suggestedFilename()).toBe("unito.pdf");
    await context.close();
  });

/* ---- agenti IA ---- */
const call = (page, name, args) =>
  page.evaluate(
    async ([n, a]) => {
      const r = await pdfmix.call(n, a);
      return { err: !!r.isError, text: r.content[0].text };
    },
    [name, args]
  );
test("agenti: ogni strumento funziona con parametri giusti", async ({ context }) => {
  const p = await open(context);
  await add(p, "secret");
  await add(p, "form");
  const good = [
    ["get_state"],
    ["select_pages", { range: "1-2" }],
    ["move_page", { from: 3, to: 1 }],
    ["reorder_pages", { order: [2, 3, 1] }],
    ["rotate_pages", { positions: [1], direction: "right" }],
    ["duplicate_page", { position: 1 }],
    ["insert_blank_page", { after: 0 }],
    ["delete_pages", { positions: [1] }],
    ["undo"],
    ["redo"],
    ["set_watermark", { enabled: true, text: "BOZZA", mode: "tile" }],
    ["set_page_numbers", { enabled: true }],
    ["set_header_footer", { enabled: true, header: "{file}" }],
    ["get_metadata"],
    ["set_output_metadata", { clean: true, title: "Prova" }],
    ["add_text", { position: 1, text: "✓", x: 0.5, y: 0.5 }],
    ["list_form_fields"],
    ["fill_form_fields", { values: { nome: "MARIO" } }],
    ["set_output_name", { name: "risultato" }],
    ["set_compression", { level: "mid" }],
    ["lighten_pages", { positions: [2], level: "medium" }],
    ["merge_and_preview"]
  ];
  for (const [n, a] of good) {
    const r = await call(p, n, a);
    expect(r.err, n + ": " + r.text).toBe(false);
  }
  await p.click("#pback");
  for (const [n, a, close] of [
    ["extract_pages", { positions: [1, 2] }, "#pback"],
    ["split_pdf", { mode: "one" }, "#dvno"],
    ["export_images", { format: "png" }, "#exno"],
    ["read_aloud", { action: "open" }, "#lrx"]
  ]) {
    const r = await call(p, n, a);
    expect(r.err, n + ": " + r.text).toBe(false);
    await p.click(close);
  }
  const st = JSON.parse((await call(p, "get_state")).text.replace(/^[^{]*/, ""));
  expect(st.output_name).toContain("risultato");
  expect(st.pages.length).toBe(4);
  const names = await p.evaluate(() => pdfmix.tools.map(t => t.name));
  const used = new Set([
    ...good.map(g => g[0]),
    "extract_pages",
    "split_pdf",
    "export_images",
    "read_aloud",
    "open_file_picker"
  ]);
  expect(names.filter(n => !used.has(n))).toEqual([]);
});
test("agenti: parametri sbagliati danno un errore chiaro e non toccano il lavoro", async ({ context }) => {
  const p = await open(context);
  await add(p, "secret");
  const before = await p.evaluate(() => JSON.stringify([pages, undoSteps.length, textBoxes]));
  const bad = [
    ["non_esiste", {}],
    ["constructor", {}],
    ["move_page", {}],
    ["move_page", { from: "1", to: 2 }],
    ["move_page", { from: 1, to: 99 }],
    ["move_page", { from: 1.5, to: 1 }],
    ["move_page", { from: 1, to: 2, extra: 1 }],
    ["reorder_pages", { order: [1, 1] }],
    ["reorder_pages", { order: "2,1" }],
    ["rotate_pages", { positions: [1], direction: "su" }],
    ["rotate_pages", { positions: [null], direction: "left" }],
    ["delete_pages", { positions: [0] }],
    ["add_text", { position: 1, text: "", x: 0, y: 0 }],
    ["add_text", { position: 1, text: "a", x: 5, y: 0 }],
    ["add_text", { position: 1, text: "a", x: 0.1, y: 0.1, color: "red" }],
    ["set_watermark", { enabled: "si" }],
    ["set_compression", { level: "boh" }],
    ["fill_form_fields", { values: [] }],
    ["set_output_name", { name: "x".repeat(5000) }],
    ["get_state", []],
    ["get_state", "ciao"]
  ];
  for (const [n, a] of bad) {
    const r = await call(p, n, a);
    expect(r.err, n + JSON.stringify(a).slice(0, 80) + " → " + r.text).toBe(true);
    expect(r.text.length).toBeGreaterThan(12);
  }
  expect(await p.evaluate(() => JSON.stringify([pages, undoSteps.length, textBoxes]))).toBe(before);
});
test("agenti: strumenti registrati con WebMCP nel browser", async ({ playwright }) => {
  const exe = process.env.CHROMIUM_PATH,
    b = await playwright.chromium.launch({
      ...(exe ? { executablePath: exe } : {}),
      args: ["--enable-features=WebMCP,WebMCPTesting", "--enable-blink-features=WebMCP"]
    });
  const p = await b.newPage();
  await p.goto("http://127.0.0.1:8123/index.html");
  const has = await p.evaluate(() => !!document.modelContext);
  if (!has) {
    await b.close();
    test.skip(true, "questo browser non ha WebMCP");
  }
  if (await p.locator("#pbnOk").isVisible()) await p.click("#pbnOk");
  await add(p, "secret");
  const r = await p.evaluate(async () => {
    const mc = document.modelContext,
      ts = await mc.getTools(),
      f = n => ts.find(t => t.name === n),
      run = async (n, a) => {
        /* i browser più vecchi vogliono i parametri come testo JSON */
        const o = await mc.executeTool(f(n), a).catch(() => mc.executeTool(f(n), JSON.stringify(a)));
        return typeof o === "string" ? o : JSON.stringify(o);
      };
    return {
      n: ts.length,
      ann: f("get_state").annotations,
      state: await run("get_state", {}),
      dup: await run("duplicate_page", { position: 1 }),
      bad: await run("duplicate_page", { position: "x" }),
      pages: pages.length
    };
  });
  expect(r.n).toBe(27);
  expect(r.ann.readOnlyHint).toBe(true);
  expect(r.ann.untrustedContentHint).toBe(true);
  expect(r.state).toContain("secret.pdf");
  expect(r.dup).toContain("duplicata");
  expect(r.bad).toContain("Errore");
  expect(r.pages).toBe(3);
  await b.close();
});
