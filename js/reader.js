/* PDF·MIX — «📖 Leggi»: il testo delle pagine e la lettura ad alta voce.
   - Pagine con testo vero: il testo si prende dal PDF (pdf.js).
   - Pagine scansionate o da foto: riconoscimento del testo (OCR) con Tesseract, nel dispositivo
     (js/ocr-worker.js + cartella ocr/, scaricati solo la prima volta che servono).
   - Lettura ad alta voce con la sintesi vocale del dispositivo (speechSynthesis).
   Usa le funzioni e i dati di js/app.js (pages, sources, $, toast, esc, selIdx…). */
(()=>{
"use strict";

/* ---------- testo dalle pagine ---------- */
const TXT=new Map();              /* cache: "file:pagina:rotazione" → {kind,text} */
const keyOf=p=>`${p.src}:${p.n}:${p.rot}`;

/* ricompone le righe in paragrafi: unisce le parole spezzate col trattino e le righe dello stesso paragrafo */
function tidy(lines){
  const L=lines.map(l=>l.replace(/\s+/g," ").trim());
  const max=Math.max(1,...L.map(l=>l.length));
  const paras=[];let cur="",gap=false;
  L.forEach((l,i)=>{
    if(!l){gap=true;return}
    /* riga vuota: nuovo paragrafo, a meno che la frase prima non sia finita e quella dopo cominci minuscola */
    if(gap&&cur&&!(!/[.!?…:]$/.test(cur)&&/^[a-zà-ÿ]/.test(l))){paras.push(cur);cur=""}
    gap=false;
    if(!cur)cur=l;
    else if(/[A-Za-zÀ-ÿ]-$/.test(cur)&&/^[a-zà-ÿ]/.test(l))cur=cur.slice(0,-1)+l;
    else cur+=" "+l;
    const short=l.length<max*.72,end=/[.!?…:»"”)]$/.test(l),nx=L[i+1]||"";
    /* titolo: riga corta, senza punteggiatura finale, seguita da una riga che comincia maiuscola */
    const title=l.length<max*.5&&!/[,;:\-–]$/.test(l)&&!end&&/^[A-ZÀ-Ý0-9«"“]/.test(nx)&&/^[A-ZÀ-Ý0-9]/.test(l);
    if((end&&short)||title){paras.push(cur);cur=""}
  });
  if(cur)paras.push(cur);
  return paras.join("\n\n");
}
async function pdfText(pg){
  const tc=await pg.getTextContent(),lines=[];let cur="";
  for(const it of tc.items){if(!("str" in it))continue;cur+=it.str;if(it.hasEOL){lines.push(cur);cur=""}}
  if(cur)lines.push(cur);
  return lines;
}

/* ---------- motore OCR: nel worker sul sito, nella pagina aprendo il file dal disco ---------- */
const OCR={w:null,ready:null,q:new Map(),id:0};
function ocrCall(msg,tr){return new Promise((ok,ko)=>{const id=++OCR.id;OCR.q.set(id,{ok,ko});OCR.w.postMessage({...msg,id},tr||[])})}
function ocrReady(){
  if(OCR.ready)return OCR.ready;
  OCR.ready=(async()=>{
    if(location.protocol.startsWith("http")){
      try{
        const w=new Worker("js/ocr-worker.js");OCR.w=w;
        w.onmessage=e=>{const r=OCR.q.get(e.data.id);if(!r)return;OCR.q.delete(e.data.id);e.data.ok?r.ok(e.data):r.ko(new Error(e.data.error))};
        w.onerror=e=>{for(const r of OCR.q.values())r.ko(new Error(e.message||"errore del riconoscimento"));OCR.q.clear()};
        await ocrCall({type:"init"});return;
      }catch(e){if(OCR.w)OCR.w.terminate();OCR.w=null}
    }
    await new Promise((ok,ko)=>{const s=document.createElement("script");s.src="js/ocr-worker.js";s.onload=ok;s.onerror=()=>ko(new Error("file mancante"));document.head.appendChild(s)});
    await self.OcrLocal.start();
  })();
  OCR.ready.catch(()=>{OCR.ready=null});
  return OCR.ready;
}
async function ocrPage(pg,rot){
  const v1=pg.getViewport({scale:1,rotation:rot}),sc=Math.min(4,2200/Math.max(v1.width,v1.height)),v=pg.getViewport({scale:sc,rotation:rot});
  const c=document.createElement("canvas");c.width=Math.round(v.width);c.height=Math.round(v.height);
  const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);
  await pg.render({canvasContext:x,viewport:v}).promise;
  const buf=await(await new Promise(r=>c.toBlob(r,"image/png"))).arrayBuffer();c.width=c.height=0;
  await ocrReady();
  if(OCR.w)return(await ocrCall({type:"rec",png:buf},[buf])).text;
  await new Promise(r=>setTimeout(r,30));
  return self.OcrLocal.recognize(new Uint8Array(buf)).text;
}
const ocrOk=()=>{try{return localStorage.getItem("pdfmix_ocr")==="1"}catch(e){return false}};

/* ---------- finestra del lettore ---------- */
let RTok=0,RIdx=[];
const LR=()=>$("#lr");
function splitSent(par){
  const out=[];
  for(const s of par.split(/(?<=[.!?…;:])\s+(?=[«"“A-ZÀ-Ý0-9(])/)){
    if(s.length<=220){if(s.trim())out.push(s.trim());continue}
    let rest=s;while(rest.length>220){let k=rest.lastIndexOf(", ",200);if(k<80)k=rest.lastIndexOf(" ",200);if(k<40)k=200;out.push(rest.slice(0,k+1).trim());rest=rest.slice(k+1)}
    if(rest.trim())out.push(rest.trim());
  }
  return out;
}
function secHTML(i,r){
  const head=`<h4>Pagina ${i+1}${r.kind==="ocr"?' <small title="Testo riconosciuto dall’immagine: può contenere errori">· riconosciuto</small>':""}</h4>`;
  if(r.kind==="blank")return head+`<p class="lrnote">Pagina bianca.</p>`;
  if(!r.text.trim())return head+`<p class="lrnote">Nessun testo trovato.</p>`;
  return head+r.text.split(/\n{2,}/).map(par=>`<p>${splitSent(par).map(s=>`<span class="s">${esc(s)}</span>`).join(" ")}</p>`).join("");
}
function setSec(i,html){const s=$("#lrText").querySelector(`section[data-i="${i}"]`);if(s)s.innerHTML=html}
function prog(t){$("#lrProg").innerHTML=t}

async function openReader(opt={}){
  if(!pages.length)return;
  ttsStop();
  const sel=Array.isArray(opt.idx)?opt.idx:selIdx();
  RIdx=sel.length?sel:pages.map((_,i)=>i);
  const tok=++RTok;
  LR().classList.remove("hide");
  $("#lrSub").textContent=sel.length?`${RIdx.length} pagin${RIdx.length===1?"a selezionata":"e selezionate"}`:`tutte le ${RIdx.length} pagine`;
  $("#lrText").innerHTML=RIdx.map(i=>`<section data-i="${i}"><h4>Pagina ${i+1}</h4><p class="lrnote">⏳</p></section>`).join("");
  voicesFill();
  const need=[];
  for(const i of RIdx){
    if(tok!==RTok)return;
    const p=pages[i];
    if(p.blank){setSec(i,secHTML(i,{kind:"blank",text:""}));continue}
    const k=keyOf(p);
    if(TXT.has(k)){setSec(i,secHTML(i,TXT.get(k)));continue}
    try{
      const pg=await sources[p.src].doc.getPage(p.n),lines=await pdfText(pg),t=lines.join("");
      if(t.replace(/\s/g,"").length>=25){const r={kind:"pdf",text:tidy(lines)};TXT.set(k,r);setSec(i,secHTML(i,r))}
      else{need.push(i);setSec(i,`<h4>Pagina ${i+1}</h4><p class="lrnote">🖼 È un’immagine: serve il riconoscimento del testo.</p>`)}
    }catch(e){setSec(i,`<h4>Pagina ${i+1}</h4><p class="lrnote">Non riesco a leggere questa pagina.</p>`)}
  }
  prog("");
  if(!need.length)return;
  if(!ocrOk()){
    prog(`<b>${need.length} pagin${need.length===1?"a è un’immagine":"e sono immagini"}</b> (scansioni o foto). Per leggerle serve il riconoscimento del testo: circa 7 MB da scaricare una volta sola, poi funziona anche senza internet. Tutto resta sul tuo dispositivo. <button class="btn cool" id="lrOcrGo">🔍 Riconosci il testo</button>`);
    $("#lrOcrGo").onclick=()=>{try{localStorage.setItem("pdfmix_ocr","1")}catch(e){}runOcr(need,tok)};
    return;
  }
  runOcr(need,tok);
}
async function runOcr(need,tok){
  let k=0;
  for(const i of need){
    if(tok!==RTok)return;
    k++;const p=pages[i];
    prog(k===1&&!OCR.ready?`⏳ Preparo il riconoscimento del testo (la prima volta scarica circa 7 MB)…`:`⏳ Riconosco il testo: pagina ${k} di ${need.length}…`);
    try{
      const S=sources[p.src],pg=await S.doc.getPage(p.n);
      const txt=await ocrPage(pg,(pg.rotate+p.rot)%360);
      if(tok!==RTok)return;
      const r={kind:"ocr",text:tidy(txt.split("\n"))};TXT.set(keyOf(p),r);setSec(i,secHTML(i,r));
    }catch(e){if(tok!==RTok)return;setSec(i,`<h4>Pagina ${i+1}</h4><p class="lrnote">Riconoscimento non riuscito${e&&e.message?": "+esc(e.message):""}.</p>`)}
  }
  if(tok===RTok)prog(`✓ Testo riconosciuto in ${need.length} pagin${need.length===1?"a":"e"}. Il riconoscimento può contenere errori.`);
}
function closeReader(){RTok++;ttsStop();LR().classList.add("hide")}

/* ---------- lettura ad alta voce ---------- */
const TTS={on:false,i:0,u:null};
const canSpeak="speechSynthesis" in window&&"SpeechSynthesisUtterance" in window;
function voicesFill(){
  const sel=$("#lrVoice");if(!canSpeak){$("#lrPlay").disabled=true;$("#lrPlay").title="Questo browser non sa leggere ad alta voce";sel.innerHTML="";return}
  const vs=speechSynthesis.getVoices(),it=vs.filter(v=>/^it/i.test(v.lang)),list=it.length?it:vs;
  let saved="";try{saved=localStorage.getItem("pdfmix_voice")||""}catch(e){}
  sel.innerHTML=list.map(v=>`<option value="${esc(v.name)}"${v.name===saved?" selected":""}>${esc(v.name.replace(/^(Microsoft|Google)\s+/,""))}</option>`).join("")||"<option>Voce del sistema</option>";
}
if(canSpeak)speechSynthesis.addEventListener?.("voiceschanged",()=>{if(!LR().classList.contains("hide"))voicesFill()});
const spans=()=>[...$("#lrText").querySelectorAll(".s")];
function ttsMark(){spans().forEach((s,k)=>s.classList.toggle("now",TTS.on&&k===TTS.i))}
function ttsNext(){
  const all=spans();
  if(!TTS.on)return;
  if(TTS.i>=all.length){ttsStop();toast("📖 Lettura finita");return}
  const s=all[TTS.i];ttsMark();
  const r=s.getBoundingClientRect(),box=$("#lrText").getBoundingClientRect();
  if(r.top<box.top+20||r.bottom>box.bottom-20)s.scrollIntoView({block:"center",behavior:"smooth"});
  const u=new SpeechSynthesisUtterance(s.textContent);
  const v=speechSynthesis.getVoices().find(x=>x.name===$("#lrVoice").value);
  u.lang="it-IT";if(v){try{u.voice=v;u.lang=v.lang}catch(e){}}
  u.rate=+$("#lrRate").value||1;
  u.onend=()=>{if(TTS.on&&TTS.u===u){TTS.i++;ttsNext()}};
  u.onerror=e=>{if(TTS.on&&TTS.u===u&&e.error!=="interrupted"&&e.error!=="canceled"){TTS.i++;ttsNext()}};
  TTS.u=u;speechSynthesis.speak(u);
}
function ttsPlay(from){
  if(!canSpeak)return;
  if(!spans().length){toast("Non c’è ancora testo da leggere");return}
  if(TTS.on&&from===undefined){ttsPause();return}
  speechSynthesis.cancel();
  if(from!==undefined)TTS.i=from;
  TTS.on=true;$("#lrPlay").textContent="⏸ Pausa";ttsNext();
}
function ttsPause(){TTS.on=false;TTS.u=null;if(canSpeak)speechSynthesis.cancel();$("#lrPlay").textContent="▶ Continua";ttsMark()}
function ttsStop(){TTS.on=false;TTS.u=null;TTS.i=0;if(canSpeak)speechSynthesis.cancel();const b=$("#lrPlay");if(b)b.textContent="▶ Ascolta";ttsMark()}
function ttsRestart(){if(TTS.on){speechSynthesis.cancel();TTS.u=null;ttsNext()}}

$("#lrPlay").onclick=()=>ttsPlay();
$("#lrStop").onclick=ttsStop;
$("#lrRate").onchange=e=>{try{localStorage.setItem("pdfmix_rate",e.target.value)}catch(err){}ttsRestart()};
$("#lrVoice").onchange=e=>{try{localStorage.setItem("pdfmix_voice",e.target.value)}catch(err){}ttsRestart()};
try{const r=localStorage.getItem("pdfmix_rate");if(r)$("#lrRate").value=r}catch(e){}
$("#lrText").addEventListener("click",e=>{const s=e.target.closest(".s");if(!s)return;ttsPlay(spans().indexOf(s))});
$("#lrCopy").onclick=async()=>{
  const t=RIdx.map(i=>{const p=pages[i],r=p&&!p.blank?TXT.get(keyOf(p)):null;return`— Pagina ${i+1} —\n${r?r.text:""}`}).join("\n\n");
  try{await navigator.clipboard.writeText(t);toast("Testo copiato ✦")}catch(e){toast("Copia non riuscita")}
};
$("#lrbtn").onclick=()=>openReader();
$("#lrx").onclick=closeReader;
LR().addEventListener("click",e=>{if(e.target===LR())closeReader()});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"&&TTS.on&&!/Android/i.test(navigator.userAgent))ttsPause()});

/* per gli altri file (menu della pagina, agenti IA, tasto Esc) */
window.PdfReader={open:openReader,close:closeReader,play:ttsPlay,stop:ttsStop,isOpen:()=>!LR().classList.contains("hide"),speaking:()=>TTS.on};
})();
