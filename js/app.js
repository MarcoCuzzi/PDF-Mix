/* PDF·MIX — codice dell'app. Le librerie sono in lib/, lo stile in css/style.css */
const $=s=>document.querySelector(s);
const BW=150,BH=190;
const SEL=new Set(),RD=new Map(),FV=new Map(),AS={on:false,files:null,hold:true,other:false};let TB=[],tbUid=0;let selMode=false,selAnchor=null;
let sources=[],pages=[],uid=0,dragId=null,hist=[],fut=[],rowDef=0,sizes=[],hintUndo=false,grpSeen=false;const TH={};
try{pdfjsLib.GlobalWorkerOptions.workerSrc="lib/pdf.worker-3.11.174.min.js"}catch(e){}
/* il worker di pdf.js parte subito, così al primo PDF è già scaricato e pronto */
let PW=null;try{PW=new pdfjsLib.PDFWorker()}catch(e){}
const pdfOpen=(data,password)=>{const o={data,isEvalSupported:false};if(password)o.password=password;if(PW&&!PW.destroyed)o.worker=PW;return pdfjsLib.getDocument(o).promise};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("on");clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove("on"),3200)}

/* ---- immagini e foto → pagine PDF ---- */
const IM={fmt:"a4",margin:18};
try{Object.assign(IM,JSON.parse(localStorage.getItem("pdfmix_img")||"{}"))}catch(e){}
const isPdf=f=>/\.pdf$/i.test(f.name)||f.type==="application/pdf";
const isImg=f=>/^image\/(jpeg|png|webp)$/i.test(f.type)||/\.(jpe?g|png|webp)$/i.test(f.name);
/* l'immagine diventa un PDF di una pagina; il browser applica già l'orientamento delle foto (EXIF) */
async function imgToPdf(f){
  const u=URL.createObjectURL(f);
  try{
    const im=await new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ko;i.src=u});
    const w0=im.naturalWidth,h0=im.naturalHeight;if(!w0||!h0)throw new Error("immagine vuota");
    const k=Math.min(1,2400/Math.max(w0,h0)),c=document.createElement("canvas");c.width=Math.round(w0*k);c.height=Math.round(h0*k);
    const png=/png$/i.test(f.type)||/\.png$/i.test(f.name),x=c.getContext("2d");
    if(!png){x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height)}
    x.drawImage(im,0,0,c.width,c.height);
    const bl=await new Promise(r=>c.toBlob(r,png?"image/png":"image/jpeg",.9));if(!bl)throw new Error("conversione non riuscita");
    const d=await PDFLib.PDFDocument.create(),ab=await bl.arrayBuffer(),e=png?await d.embedPng(ab):await d.embedJpg(ab);
    const m=+IM.margin||0,land=c.width>c.height;let pw,ph,iw,ih;
    if(IM.fmt==="fit"){const s=842/Math.max(c.width,c.height);iw=c.width*s;ih=c.height*s;pw=iw+2*m;ph=ih+2*m}
    else{const[a,b]=IM.fmt==="letter"?[612,792]:[595.28,841.89];[pw,ph]=land?[b,a]:[a,b];const s=Math.min((pw-2*m)/c.width,(ph-2*m)/c.height);iw=c.width*s;ih=c.height*s}
    d.addPage([pw,ph]).drawImage(e,{x:(pw-iw)/2,y:(ph-ih)/2,width:iw,height:ih});
    d.setTitle(f.name);
    return(await d.save()).buffer;
  }finally{URL.revokeObjectURL(u)}
}
/* apre un file (PDF o immagine già convertita) come nuova fonte; null se l'utente rinuncia alla password */
async function openSource(name,buf,img){
  const si=sources.push({name,buf,doc:null,lib:null,enc:false,img})-1;
  try{const L=await PDFLib.PDFDocument.load(buf,{ignoreEncryption:true});sources[si].lib=L;sources[si].enc=!!L.isEncrypted;try{sources[si].nf=L.isEncrypted?0:L.getForm().getFields().length}catch(e){sources[si].nf=0};fmSyncBtn()}catch(e){}
  let doc=null,n;
  try{doc=await pdfOpen(new Uint8Array(buf.slice(0)));n=doc.numPages;sources[si].doc=doc}
  catch(e){
    if(e&&e.name==="PasswordException"){
      /* chiede la password finché è giusta o l'utente rinuncia */
      let msg=`«${name}» è protetto: scrivi la password per aprirlo.`;
      for(;;){
        const pw=await askPassword(msg);
        if(pw===null){sources.splice(si,1);fmSyncBtn();return null}
        try{doc=await pdfOpen(new Uint8Array(buf.slice(0)),pw);n=doc.numPages;Object.assign(sources[si],{doc,pw,enc:true,nf:0});break}
        catch(e2){msg=e2&&e2.name==="PasswordException"?"Password sbagliata, riprova.":`Non riesco ad aprire «${name}».`}
      }
    }else n=(await PDFLib.PDFDocument.load(buf,{ignoreEncryption:true})).getPageCount();
  }
  return{si,doc,n};
}
/* i file si aggiungono uno alla volta (le aggiunte si mettono in coda) e solo dopo che l'utente ha deciso
   se riprendere il lavoro salvato: così gli indici di "sources" non si mescolano mai */
AS.ready=new Promise(r=>{AS.go=r});
let addQ=AS.ready;
function addFiles(files){const r=addQ.then(()=>addFilesNow(files));addQ=r.catch(()=>{});return r}
async function addFilesNow(files){
  let committed=false;
  for(const f of files){
    const n0=sources.length;
    const img=!isPdf(f)&&isImg(f);
    if(!isPdf(f)&&!img){toast(`«${f.name}» non è un PDF né un’immagine JPG o PNG`);continue}
    try{
      const buf=img?await imgToPdf(f):await f.arrayBuffer();
      const r=await openSource(f.name,buf,img);
      if(!r){toast(`«${f.name}» non aggiunto`);continue}
      const{si,doc,n}=r,mine=[];if(!committed){commit();committed=true}
      for(let i=1;i<=n;i++){const p={id:++uid,src:si,n:i,rot:0};pages.push(p);mine.push(p)}
      render();
      if(doc)tqAdd(doc,mine);
    }catch(e){if(!pages.some(p=>p.src>=n0))sources.length=n0;fmSyncBtn();toast(img?`Non riesco a leggere l’immagine «${f.name}» (formato non supportato?)`:`Non riesco a leggere «${f.name}» (protetto o danneggiato?)`)}
  }
}
/* coda delle miniature: più worker in parallelo (uno per core, max 3), prima quelle visibili */
/* sul telefono al massimo 2 miniature alla volta: il disegno avviene anche sulla pagina e non deve rubare fluidità */
const isPhoneNow=()=>document.documentElement.classList.contains("ui-phone");
const NW=Math.max(1,Math.min(matchMedia("(max-width:700px)").matches?2:3,navigator.hardwareConcurrency||2)),TQ=[],SLOT=[];
function poolW(k){if(k===0)return PW;if(!SLOT[k])SLOT[k]={};if(SLOT[k].w===undefined){try{SLOT[k].w=new pdfjsLib.PDFWorker()}catch(e){SLOT[k].w=null}}return SLOT[k].w}
function srcDoc(src,k){
  const S=sources[src];if(k===0||!S.buf)return Promise.resolve(S.doc);
  S.tdocs=S.tdocs||[];
  if(!S.tdocs[k]){const w=poolW(k);S.tdocs[k]=w?pdfjsLib.getDocument({data:new Uint8Array(S.buf.slice(0)),isEvalSupported:false,worker:w,password:S.pw||undefined}).promise.catch(()=>S.doc):Promise.resolve(S.doc)}
  return S.tdocs[k];
}
function tqAdd(doc,ps){for(const p of ps)TQ.push(p);tqPump()}
function tqPick(k){
  const H=innerHeight,Wd=innerWidth,vis=new Set();
  for(const el of document.querySelectorAll("#grid .pg")){const r=el.getBoundingClientRect();if(r.bottom>-150&&r.top<H+300&&r.right>-150&&r.left<Wd+300)vis.add(+el.dataset.id)}
  const ok=p=>k===0||sources[p.src].buf.byteLength<80e6;
  let i=TQ.findIndex(p=>ok(p)&&vis.has(p.id));if(i<0)i=TQ.findIndex(ok);return i;
}
function tqPump(){
  for(let k=0;k<NW;k++){
    SLOT[k]=SLOT[k]||{};
    while(!SLOT[k].busy&&TQ.length){
      const i=tqPick(k);if(i<0)break;
      const[p]=TQ.splice(i,1),key=p.src+":"+p.n;if(TH[key])continue;
      TH[key]={w:0,h:0};SLOT[k].busy=1;
      srcDoc(p.src,k).then(d=>thumb(d||sources[p.src].doc,p)).finally(()=>{SLOT[k].busy=0;setTimeout(tqPump,isPhoneNow()?24:0)});
    }
  }
  /* finite le miniature, le copie extra dei PDF nei worker non servono più: libera memoria */
  if(!TQ.length&&SLOT.every(x=>!x||!x.busy))for(const S of sources){if(!S.tdocs)continue;for(const d of S.tdocs.slice(1))d&&d.then(x=>{if(x&&x!==S.doc)x.destroy().catch(()=>{})});S.tdocs=null}
}
let tqS;addEventListener("scroll",()=>{clearTimeout(tqS);tqS=setTimeout(tqPump,80)},{passive:true});
async function thumb(doc,p){
  try{
    const pg=await doc.getPage(p.n),v0=pg.getViewport({scale:1}),sc=Math.min(300/v0.width,380/v0.height),v=pg.getViewport({scale:sc});
    const c=document.createElement("canvas");c.width=v.width;c.height=v.height;
    await pg.render({canvasContext:c.getContext("2d"),viewport:v}).promise;pg.cleanup();   /* libera le immagini decodificate */
    const bl=await new Promise(r=>c.toBlob(r,"image/jpeg",.8));
    TH[p.src+":"+p.n]={img:bl?URL.createObjectURL(bl):c.toDataURL("image/jpeg",.8),w:c.width,h:c.height};c.width=c.height=0;
  }catch(e){TH[p.src+":"+p.n]={w:210,h:297}}
  for(const q of pages){if(q.blank||q.src!==p.src||q.n!==p.n)continue;const th=document.querySelector(`.pg[data-id="${q.id}"] .th`);if(th&&th.firstElementChild)th.firstElementChild.outerHTML=thumbHTML(q)}
}
/* pagina bianca: stesse misure (e orientamento) della pagina vera più vicina, altrimenti A4 */
function blankSize(pi){
  let best=null,bd=1e9;
  pages.forEach((q,k)=>{if(q.blank||!sources[q.src]||!sources[q.src].lib)return;const d=Math.abs(k-pi)*2+(k>pi?1:0);if(d<bd){bd=d;best=q}});
  if(!best)return[595,842];
  try{const lp=sources[best.src].lib.getPage(best.n-1),cb=lp.getCropBox(),r=(((lp.getRotation().angle+best.rot)%360)+360)%360;return r%180?[cb.height,cb.width]:[cb.width,cb.height]}catch(e){return[595,842]}
}
function thumbHTML(p){
  const t=p.blank?(z=>({w:z[0],h:z[1]}))(blankSize(pages.indexOf(p))):(TH[p.src+":"+p.n]||{}),w=t.w||210,h=t.h||297,q=p.rot%180!==0,s=Math.min(BW/(q?h:w),BH/(q?w:h));
  const st=`width:${w*s/BW*100}%;height:${h*s/BH*100}%;left:${(BW-w*s)/2/BW*100}%;top:${(BH-h*s)/2/BH*100}%;transform:rotate(${p.rot}deg)`;
  return p.blank?`<div class="bl" style="${st}">vuota</div>`:t.img?`<img src="${t.img}" alt="" draggable="false" decoding="async" style="${st}">`:`<div class="bl" style="${st}">…</div>`;
}
function card(p,i){return `<div class="pg sk${SEL.has(p.id)?" sel":""}" draggable="true" data-id="${p.id}"><span class="n">${i+1}</span><span class="ck" aria-hidden="true">✓</span>${wmHit(i)?'<span class="wmk" title="Filigrana su questa pagina">◈</span>':""}<div class="th">${thumbHTML(p)}${sigHit(p)?'<span class="sgk" title="Firma su questa pagina">✍</span>':""}${(RD.get(p.id)||[]).length?'<span class="rdk" title="Pagina con parti oscurate">▮</span>':""}${p.lite?`<span class="ltk" title="Pagina alleggerita: ${LITE[p.lite].t}${p.gray?", in grigio":""}">🪶</span>`:""}${TB.some(t=>t.pid===p.id)?'<span class="tbk" title="Testo aggiunto su questa pagina">T</span>':""}</div><div class="src">${p.blank?"pagina bianca":esc(sources[p.src].name)+" · p."+p.n}</div><div class="act"><button data-a="l" title="Sposta indietro" aria-label="Sposta indietro">◀</button><button data-a="ccw" title="Ruota a sinistra" aria-label="Ruota a sinistra">↺</button><button data-a="cw" title="Ruota a destra" aria-label="Ruota a destra">↻</button><button data-a="dup" title="Duplica" aria-label="Duplica">⧉</button><button data-a="del" title="Elimina" aria-label="Elimina">✕</button><button data-a="r" title="Sposta avanti" aria-label="Sposta avanti">▶</button></div></div>`}
function render(){
  asSave();document.documentElement.classList.toggle("has-pages",pages.length>0);
  const has=pages.length>0;
  $("#drop").classList.toggle("hide",has);$("#work").classList.toggle("hide",!(has||hist.length||fut.length));
  $("#undo").disabled=!hist.length;$("#redo").disabled=!fut.length;
  $("#merge").disabled=!has;$("#merge").classList.toggle("pulse",has);
  $("#undo").classList.toggle("pulse",hintUndo&&hist.length>0);$("#drop [data-pick]").classList.toggle("pulse",!hintUndo);
  $("#grpbtn").classList.toggle("pulse",pages.length>30&&!rowDef&&!grpSeen);
  fit();
  const gr=$("#grid"),sc=[...gr.querySelectorAll(".car")].map(c=>c.scrollLeft),fl=flipBefore(gr);
  if(rowDef){
    let at=0;gr.className="rows";
    gr.innerHTML=sizes.map((n,r)=>{const h=`<section class="row" data-r="${r}"><div class="rh"><b>Riga ${r+1}</b><span>pag. ${at+1}–${at+n}</span><span class="sp"></span><button class="chip st" data-rs="-1" aria-label="Meno pagine in questa riga"${n<2?" disabled":""}>−</button><b class="rc">${n}</b><button class="chip st" data-rs="1" aria-label="Più pagine in questa riga"${r>=sizes.length-1?" disabled":""}>+</button></div><div class="car">${pages.slice(at,at+n).map((p,k)=>card(p,at+k)).join("")}</div></section>`;at+=n;return h}).join("");
    gr.querySelectorAll(".car").forEach((c,k)=>{c.scrollLeft=sc[k]||0});
  }else{gr.className="";gr.innerHTML=pages.map(card).join("")}
  selSync();flipAfter(gr,fl);
  $("#hint").textContent=isPhone()?(rowDef?"Scorri ogni riga di lato. Tocca una pagina per le azioni, tienila premuta per spostarla.":"Tocca una pagina per ruotarla, duplicarla, spostarla… Tienila premuta per trascinarla. ↶ rimedia a tutto."):rowDef?"Scorri ogni riga di lato come un carosello. Con − e + scegli quante pagine stanno in quella riga. "+(TOUCH?"Tieni premuta una pagina e trascinala per riordinare.":"Trascina per riordinare."):(TOUCH?"Tieni premuta una pagina e trascinala per cambiare l’ordine":"Trascina le pagine per cambiare l’ordine")+" (o usa ◀ ▶). ↺ ↻ ruota · ⧉ duplica · ✕ elimina. Hai sbagliato? ↶ Indietro rimedia a tutto.";
}
/* ---- animazione degli spostamenti: ogni pagina scivola dal vecchio al nuovo posto;
   quella spostata si illumina e mostra «1 → 5» per un paio di secondi ---- */
let MOVED=null,lastOrder=new Map();
function flipBefore(gr){
  const r=new Map();if(matchMedia("(prefers-reduced-motion:reduce)").matches)return r;
  gr.querySelectorAll(".pg[data-id]").forEach(c=>{const b=c.getBoundingClientRect();if(b.bottom>-200&&b.top<innerHeight+200)r.set(+c.dataset.id,b)});
  return r;
}
function flipAfter(gr,before){
  const prev=lastOrder,mv=MOVED;MOVED=null;
  lastOrder=new Map(pages.map((p,i)=>[p.id,i]));
  if(!before.size)return;
  let n=0;
  gr.querySelectorAll(".pg[data-id]").forEach(c=>{
    const id=+c.dataset.id,a=before.get(id);if(!a)return;
    const b=c.getBoundingClientRect(),dx=a.left-b.left,dy=a.top-b.top;
    const big=mv&&mv.has(id);
    if(Math.abs(dx)>1||Math.abs(dy)>1){
      if(++n>80&&!big)return;
      try{c.animate([{transform:`translate(${dx}px,${dy}px)`+(big?" scale(1.06)":""),zIndex:big?5:1},{transform:"none",zIndex:big?5:1}],{duration:big?480:320,easing:"cubic-bezier(.2,.8,.2,1)"})}catch(e){}
    }
    if(big&&prev.has(id)&&prev.get(id)!==lastOrder.get(id)){
      c.classList.add("moved");
      {const r=b;/* posizione finale, misurata prima dell'animazione */if(r.top<0||r.bottom>innerHeight-(isPhone()?110:0)){const go=bh=>c.isConnected&&c.scrollIntoView({block:"center",behavior:bh});setTimeout(()=>go(matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"),120);/* le schede fuori schermo hanno un'altezza stimata: un secondo passaggio corregge */setTimeout(()=>{const q=c.getBoundingClientRect();if(q.top<0||q.bottom>innerHeight-(isPhone()?100:0))go("smooth")},900)}}
      const t=document.createElement("span");t.className="mvk";t.textContent=`${prev.get(id)+1} → ${lastOrder.get(id)+1}`;c.append(t);
      setTimeout(()=>{c.classList.remove("moved");t.remove()},3000);
    }
  });
}
/* ---- Indietro / Avanti: ogni passo ricorda pagine, righe, oscuramenti, testi, firme e campi dei moduli ---- */
function snap(){return{p:pages.slice(),r:sizes.slice(),rd:new Map(RD),tb:TB.map(t=>({...t})),sg:SIG.items.map(i=>({...i})),fv:new Map([...FV].map(([k,m])=>[k,new Map(m)]))}}
function putBack(h){
  pages=h.p;sizes=h.r;TB=h.tb;SIG.items=h.sg.filter(i=>SIG.list.some(s=>s.id===i.sid));
  RD.clear();for(const[k,v]of h.rd)RD.set(k,v);FV.clear();for(const[k,v]of h.fv)FV.set(k,v);
}
function pushStep(h){hist.push(h);if(hist.length>60)hist.shift();fut=[];hintUndo=false}
function commit(){pushStep(snap())}
/* finestre di modifica (Oscura, Testo, Firme, Modulo): tutto quello che si fa lì dentro è un solo passo */
let editFrom=null;
const editKey=h=>JSON.stringify([[...h.rd],h.tb,h.sg,[...h.fv].map(([k,m])=>[k,[...m]])]);
function editStart(){if(!editFrom)editFrom=snap()}
function editEnd(){const h=editFrom;editFrom=null;if(h&&editKey(h)!==editKey(snap()))pushStep(h)}
const MODALS="#pw,#pr,#lt,#sheet,#lr,#pv,#cf,#tb,#fm,#ex,#dv,#rd,#sp,#pl,#st,#asr".split(",");
const modalOpen=()=>MODALS.some(id=>{const x=$(id);return x&&!x.classList.contains("hide")});
function rowOf(i){let a=0;for(let r=0;r<sizes.length;r++){a+=sizes[r];if(i<a)return r}return -1}
function fit(){
  if(!rowDef)return;
  let sum=0;const out=[];
  for(const n of sizes){if(n<=0)continue;if(sum+n>=pages.length){if(pages.length>sum)out.push(pages.length-sum);sum=pages.length;break}out.push(n);sum+=n}
  while(sum<pages.length){const n=Math.min(rowDef,pages.length-sum);out.push(n);sum+=n}
  sizes=out;
}
function resize(r,d){
  if(d>0){if(r+1>=sizes.length)return;commit();sizes[r]++;sizes[r+1]--}
  else{if(sizes[r]<2)return;commit();sizes[r]--;if(r+1<sizes.length)sizes[r+1]++;else sizes.push(1)}
  render();
}
function flick(s){const b=$(s);b.classList.remove("pop");void b.offsetWidth;b.classList.add("pop")}
function undo(){if(!hist.length)return;hintUndo=false;fut.push(snap());putBack(hist.pop());flick("#undo");toast("↶ Annullato");render()}
function redo(){if(!fut.length)return;hintUndo=false;hist.push(snap());putBack(fut.pop());flick("#redo");toast("↷ Ripristinato");render()}
function move(i,j){if(j<0||j>=pages.length||i===j)return;MOVED=new Set([pages[i].id]);const ra=rowDef?rowOf(i):-1,rb=rowDef?rowOf(j):-1;commit();const[p]=pages.splice(i,1);pages.splice(j,0,p);if(ra>=0&&rb>=0&&ra!==rb){sizes[ra]--;sizes[rb]++}render()}

function act(id,a){
  const i=pages.findIndex(p=>p.id===id),p=pages[i];if(!p)return;
  if((a==="l"&&i===0)||(a==="r"&&i===pages.length-1))return;
  const n=i+1,w=`la pagina ${n} (${p.blank?"bianca":sources[p.src].name+" · p."+p.n})`;
  const T={cw:`Ruota ${w} di 90° a destra`,ccw:`Ruota ${w} di 90° a sinistra`,del:`Elimina ${w}`,dup:`Duplica ${w}: ne verrà creata una copia subito dopo`,l:`Sposta ${w} indietro, dalla posizione ${n} alla ${n-1}`,r:`Sposta ${w} avanti, dalla posizione ${n} alla ${n+1}`};
  guard(T[a],()=>doAct(id,a));
}
/* copia di una pagina: porta con sé oscuramenti, testi e firme (senza, i dati coperti tornerebbero visibili nella copia) */
function clonePage(p){
  const q={...p,id:++uid};
  if(RD.has(p.id))RD.set(q.id,RD.get(p.id).map(r=>({...r})));
  for(const t of TB.filter(t=>t.pid===p.id))TB.push({...t,id:++tbUid,pid:q.id});
  for(const i of SIG.items.filter(i=>i.pid===p.id))SIG.items.push({...i,id:"i"+(++uid),pid:q.id});
  return q;
}
function doAct(id,a){
  const i=pages.findIndex(p=>p.id===id),p=pages[i];if(!p)return;
  if(a==="l")return move(i,i-1);
  if(a==="r")return move(i,i+1);
  const r=rowDef?rowOf(i):-1;commit();
  if(a==="cw")pages[i]={...p,rot:(p.rot+90)%360};
  else if(a==="ccw")pages[i]={...p,rot:(p.rot+270)%360};
  else if(a==="del"){pages.splice(i,1);if(r>=0)sizes[r]--}
  else if(a==="dup"){pages.splice(i+1,0,clonePage(p));if(r>=0)sizes[r]++}
  render();
}
$("#grid").addEventListener("click",e=>{
  const rs=e.target.closest("[data-rs]");
  if(rs&&!rs.disabled){const r=+rs.closest(".row").dataset.r,d=+rs.dataset.rs,n=sizes[r];return guard(`Riga ${r+1}: da ${n} a ${n+d} pagine (${d>0?"prende la prima pagina della riga successiva":"passa l’ultima pagina alla riga successiva"})`,()=>resize(r,d))}
  const b=e.target.closest("button[data-a]"),c=e.target.closest(".pg");
  if(b&&c)act(+c.dataset.id,b.dataset.a);
});
/* ---- selezione multipla ---- */
function selSync(){
  for(const id of [...SEL])if(!pages.some(p=>p.id===id))SEL.delete(id);
  const n=SEL.size,show=pages.length>0&&(selMode||n>0);
  $("#selbar").classList.toggle("hide",!show);$("#grid").classList.toggle("selm",show);document.documentElement.classList.toggle("sel-on",show);
  $("#selbtn").classList.toggle("on",selMode);$("#selbtn").setAttribute("aria-pressed",String(selMode));
  $("#selcount").textContent=n?`${n} selezionat${n===1?"a":"e"}`:(TOUCH?"Tocca le pagine da selezionare":"Clicca le pagine da selezionare");
  document.querySelectorAll("#selbar [data-b]").forEach(b=>b.disabled=!n);
  document.querySelectorAll("#grid .pg").forEach(c=>{const on=SEL.has(+c.dataset.id);c.classList.toggle("sel",on);c.setAttribute("aria-selected",String(on))});
}
const selIdx=()=>pages.map((p,i)=>SEL.has(p.id)?i:-1).filter(i=>i>=0);
function selPick(e,c){
  const id=+c.dataset.id;
  if(e.shiftKey&&selAnchor!==null&&SEL.size){const a=pages.findIndex(p=>p.id===selAnchor),b=pages.findIndex(p=>p.id===id);if(a>=0&&b>=0){if(!(e.ctrlKey||e.metaKey))SEL.clear();for(let i=Math.min(a,b);i<=Math.max(a,b);i++)SEL.add(pages[i].id)}}
  else if(selMode||e.ctrlKey||e.metaKey||(TOUCH&&SEL.size)){SEL.has(id)?SEL.delete(id):SEL.add(id);selAnchor=id}
  else{const only=SEL.size===1&&SEL.has(id);SEL.clear();if(!only){SEL.add(id);selAnchor=id}}
  selSync();
}
$("#grid").addEventListener("click",e=>{
  if(e.target.closest("button,input"))return;
  const c=e.target.closest(".pg");
  if(c&&Date.now()-tDropT<500)return;
  if(c&&isPhone()&&!selMode&&!SEL.size)return pageSheet(+c.dataset.id);
  if(c)return selPick(e,c);
  if(!selMode&&SEL.size&&e.target===e.currentTarget){SEL.clear();selSync()}
});
function selRange(str){const st=rangeSet(String(str),pages.length);SEL.clear();st.forEach(i=>SEL.add(pages[i].id));selSync();return st.size}
function bulk(a){
  const ix=selIdx();if(!ix.length)return;
  const n=ix.length,l=ix.map(i=>i+1).join(", "),w=n===1?`la pagina ${l}`:`${n} pagine (${l.length>40?l.slice(0,40)+"…":l})`;
  if(a==="img")return openEx();
  if(a==="read")return PdfReader.open({idx:ix});
  if(a==="lite")return openLite(ix.map(i=>pages[i].id));
  if(a==="ext")return guard(`Estrai ${w} in un nuovo PDF e apri l’anteprima (le pagine restano anche qui)`,()=>doMerge({idx:ix}));
  const T={cw:`Ruota ${w} di 90° a destra`,ccw:`Ruota ${w} di 90° a sinistra`,dup:`Duplica ${w}`,first:`Sposta ${w} all’inizio`,last:`Sposta ${w} in fondo`,del:`Elimina ${w}`};
  guard(T[a],()=>doBulk(a));
}
function doBulk(a){
  const ids=new Set(selIdx().map(i=>pages[i].id)),n=ids.size;if(!n)return;commit();
  if(a==="cw"||a==="ccw"){const d=a==="cw"?90:270;pages=pages.map(p=>ids.has(p.id)?{...p,rot:(p.rot+d)%360}:p)}
  else if(a==="del"){pages=pages.filter(p=>!ids.has(p.id));SEL.clear();hintUndo=true}
  else if(a==="dup"){const out=[];for(const p of pages){out.push(p);if(ids.has(p.id))out.push(clonePage(p))}pages=out}
  else if(a==="first"||a==="last"){MOVED=new Set(ids);const s=pages.filter(p=>ids.has(p.id)),o=pages.filter(p=>!ids.has(p.id));pages=a==="first"?[...s,...o]:[...o,...s]}
  render();
  const m=n===1?"1 pagina":n+" pagine";
  toast({cw:`↻ Ruotate ${m}`,ccw:`↺ Ruotate ${m}`,dup:`⧉ Duplicate ${m}`,first:`⇤ ${m} all’inizio`,last:`⇥ ${m} in fondo`,del:`✕ Eliminate ${m}. ↶ Indietro per recuperarle`}[a]);
}
$("#selbar").addEventListener("click",e=>{const b=e.target.closest("[data-b]");if(b&&!b.disabled)bulk(b.dataset.b)});
$("#selbtn").onclick=()=>{selMode=!selMode;if(!selMode)SEL.clear();selSync()};
$("#selAll").onclick=()=>{pages.forEach(p=>SEL.add(p.id));selSync()};
$("#selNone").onclick=()=>{SEL.clear();selSync()};
const selGo=()=>{const v=$("#selRange").value.trim();if(!v)return;const k=selRange(v);if(!k)toast("Nessuna pagina corrisponde a «"+v+"»")};
$("#selGo").onclick=selGo;
$("#selRange").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();selGo()}});
window.addEventListener("keydown",e=>{
  if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||!pages.length)return;
  if(modalOpen())return;
  const k=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&k==="a"){e.preventDefault();pages.forEach(p=>SEL.add(p.id));selSync()}
  else if(e.key==="Escape"&&(SEL.size||selMode)){SEL.clear();selMode=false;selSync()}
  else if((e.key==="Delete"||e.key==="Backspace")&&SEL.size){e.preventDefault();bulk("del")}
});
$("#grpbtn").onclick=()=>{const pn=$("#grp");pn.classList.toggle("hide");$("#grpbtn").setAttribute("aria-expanded",String(!pn.classList.contains("hide")));grpSeen=true;render()};
$("#grp").addEventListener("click",e=>{const c=e.target.closest("[data-c]");if(!c)return;const v=+c.dataset.c;guard(v?`Raggruppa le pagine in righe da ${v}`:"Torna alla vista a griglia",()=>{rowDef=v;sizes=[];document.querySelectorAll("#grp [data-c]").forEach(x=>x.classList.toggle("on",x===c));render()})});
let rzT;window.addEventListener("resize",()=>{clearTimeout(rzT);rzT=setTimeout(render,200)});
const g=$("#grid");
g.addEventListener("dragstart",e=>{const c=e.target.closest(".pg");if(!c)return;dragId=+c.dataset.id;c.classList.add("drag");e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain","x")});
g.addEventListener("dragend",()=>{dragId=null;render()});
g.addEventListener("dragover",e=>{if(dragId===null)return;e.preventDefault();g.querySelectorAll(".target").forEach(x=>x.classList.remove("target"));const c=e.target.closest(".pg");if(c&&+c.dataset.id!==dragId)c.classList.add("target")});
g.addEventListener("drop",e=>{if(dragId===null)return;e.preventDefault();e.stopPropagation();const c=e.target.closest(".pg");if(!c)return;const from=pages.findIndex(p=>p.id===dragId),to=pages.findIndex(p=>p.id===+c.dataset.id);dragId=null;if(from<0||to<0||from===to)return;guard(`Sposta la pagina ${from+1} nella posizione ${to+1}`,()=>move(from,to))});
/* ---- riordino al tocco: tieni premuta una pagina e trascinala ---- */
const TOUCH=matchMedia("(pointer:coarse)").matches;
let tP=null,tT=0,tRaf=0;
let tDropT=0;
function tEnd(drop){
  if(!tP)return;const s=tP;tP=null;clearTimeout(s.timer);cancelAnimationFrame(tRaf);document.removeEventListener("touchmove",tDragMove);if(s.on)tDropT=Date.now();
  if(s.ghost)s.ghost.remove();
  g.querySelectorAll(".target,.drag").forEach(x=>x.classList.remove("target","drag"));
  if(!s.on||!drop)return;
  const el=document.elementFromPoint(s.x,s.y),c=el&&el.closest("#grid .pg");if(!c)return;
  const from=pages.findIndex(p=>p.id===s.id),to=pages.findIndex(p=>p.id===+c.dataset.id);
  if(from<0||to<0||from===to)return;
  guard(`Sposta la pagina ${from+1} nella posizione ${to+1}`,()=>move(from,to));
}
function tHover(){
  const el=document.elementFromPoint(tP.x,tP.y),c=el&&el.closest("#grid .pg");tP.car=el&&el.closest("#grid .car");
  g.querySelectorAll(".target").forEach(x=>{if(x!==c)x.classList.remove("target")});
  if(c&&+c.dataset.id!==tP.id)c.classList.add("target");
}
function tMove(){if(tP&&tP.ghost)tP.ghost.style.transform=`translate(${tP.x-tP.dx}px,${tP.y-tP.dy}px) rotate(-3deg) scale(1.04)`}
function tScroll(){
  if(!tP||!tP.on)return;
  const{x,y}=tP,m=70,h=innerHeight;
  if(y<m)scrollBy(0,-Math.ceil((m-y)/4));else if(y>h-m)scrollBy(0,Math.ceil((y-(h-m))/4));
  const car=tP.car;if(car){const r=car.getBoundingClientRect();if(x<r.left+m)car.scrollLeft-=Math.ceil((r.left+m-x)/4);else if(x>r.right-m)car.scrollLeft+=Math.ceil((x-(r.right-m))/4)}
  tHover();tRaf=requestAnimationFrame(tScroll);
}
g.addEventListener("touchstart",e=>{
  tT=Date.now();
  if(tP||e.touches.length!==1)return tEnd(false);
  const c=e.target.closest(".pg");if(!c||e.target.closest("button"))return;
  const t=e.touches[0];
  tP={id:+c.dataset.id,x:t.clientX,y:t.clientY,x0:t.clientX,y0:t.clientY,on:false,car:null};
  tP.timer=setTimeout(()=>{
    if(!tP)return;tP.on=true;c.classList.add("drag");
    const r=c.getBoundingClientRect(),gh=c.cloneNode(true);
    gh.classList.remove("drag");gh.classList.add("tghost");gh.style.width=r.width+"px";gh.removeAttribute("data-id");
    tP.dx=tP.x0-r.left;tP.dy=tP.y0-r.top;document.body.append(gh);tP.ghost=gh;tMove();
    try{navigator.vibrate&&navigator.vibrate(15)}catch(err){}
    document.addEventListener("touchmove",tDragMove,{passive:false});
    tRaf=requestAnimationFrame(tScroll);
  },380);
},{passive:true});
/* l'ascoltatore normale è «passivo»: lo scorrimento della pagina non aspetta mai il codice (più fluido sul telefono).
   Solo durante il trascinamento di una pagina se ne aggiunge uno che blocca lo scorrimento. */
g.addEventListener("touchmove",e=>{
  if(!tP||tP.on)return;const t=e.touches[0];tP.x=t.clientX;tP.y=t.clientY;
  if(Math.hypot(tP.x-tP.x0,tP.y-tP.y0)>10)tEnd(false);
},{passive:true});
function tDragMove(e){if(!tP||!tP.on)return;const t=e.touches[0];tP.x=t.clientX;tP.y=t.clientY;e.preventDefault();tMove()}
g.addEventListener("touchend",()=>tEnd(true));
g.addEventListener("touchcancel",()=>tEnd(false));
g.addEventListener("contextmenu",e=>{if(Date.now()-tT<1500)e.preventDefault()});
g.addEventListener("dragstart",e=>{if(Date.now()-tT<1500){e.preventDefault();e.stopImmediatePropagation()}},true);

document.querySelectorAll("[data-pick]").forEach(b=>b.onclick=()=>$("#file").click());
$("#file").onchange=e=>{const fl=[...e.target.files];e.target.value="";if(fl.length)addGuard(fl)};
["dragenter","dragover"].forEach(t=>window.addEventListener(t,e=>{if(dragId===null&&e.dataTransfer&&[...e.dataTransfer.types].includes("Files")){e.preventDefault();document.body.classList.add("over")}}));
["dragleave","drop"].forEach(t=>window.addEventListener(t,e=>{if(t==="drop"||!e.relatedTarget)document.body.classList.remove("over")}));
window.addEventListener("drop",e=>{if(dragId===null&&e.dataTransfer&&e.dataTransfer.files.length){e.preventDefault();addGuard([...e.dataTransfer.files])}});
$("#blank").onclick=()=>guard("Aggiungi una pagina bianca in fondo al documento",()=>{commit();pages.push({id:++uid,blank:true,rot:0});render()});
$("#clear").onclick=()=>{if(!pages.length)return;guard(`Svuota tutto: verranno rimosse ${pages.length} pagine (potrai recuperarle con Indietro)`,()=>{commit();pages=[];sizes=[];hintUndo=true;render();toast("Svuotato. Premi ↶ Indietro per recuperare tutto")})};
$("#undo").onclick=()=>guard(`Annulla l’ultima modifica (${hist.length} disponibili)`,undo);$("#redo").onclick=()=>guard("Ripristina la modifica appena annullata",redo);
window.addEventListener("keydown",e=>{
  if(!(e.ctrlKey||e.metaKey)||/INPUT|TEXTAREA/.test(document.activeElement.tagName)||modalOpen())return;
  const k=e.key.toLowerCase();
  if(k==="z"&&!e.shiftKey){e.preventDefault();undo()}else if(k==="y"||(k==="z"&&e.shiftKey)){e.preventDefault();redo()}
});

let pvTok=0,pvDoc=null;
function saveBytes(bytes,name){const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function closePv(){pvTok++;PV=null;if(pvDoc){pvDoc.destroy().catch(()=>{});pvDoc=null}$("#pv").classList.add("hide");pvClear()}
window.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#pv").classList.contains("hide"))closePv()});
/* ---- anteprima, con scelta del peso (compressione delle immagini JPEG dentro il PDF) ---- */
const CMP={level:"none"};let PV=null;
const kb=n=>n<1048576?Math.max(1,Math.round(n/1024))+" KB":(n/1048576).toFixed(n<10485760?1:0).replace(".",",")+" MB";
async function compressPdf(bytes,level){
  const lim={hi:[2400,.85],mid:[1600,.7],lo:[1100,.55]}[level];if(!lim)return{bytes,n:0};
  const{PDFDocument,PDFName,PDFRawStream,PDFNumber}=PDFLib,L=await PDFDocument.load(bytes,{updateMetadata:false});
  const N=k=>PDFName.of(k);let n=0;
  for(const[ref,obj]of L.context.enumerateIndirectObjects()){
    if(!(obj instanceof PDFRawStream))continue;const d=obj.dict;
    if(d.get(N("Subtype"))!==N("Image")||d.get(N("Filter"))!==N("DCTDecode")||d.get(N("Decode")))continue;
    const cs=d.get(N("ColorSpace"));if(cs!==N("DeviceRGB")&&cs!==N("DeviceGray"))continue;
    try{
      const w=d.get(N("Width")).asNumber(),h=d.get(N("Height")).asNumber(),k=Math.min(1,lim[0]/Math.max(w,h));
      const bm=await createImageBitmap(new Blob([obj.contents],{type:"image/jpeg"}));
      const c=document.createElement("canvas");c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));
      c.getContext("2d").drawImage(bm,0,0,c.width,c.height);bm.close&&bm.close();
      const nb=new Uint8Array(await(await new Promise(r=>c.toBlob(r,"image/jpeg",lim[1]))).arrayBuffer());
      const cw=c.width,ch=c.height;c.width=c.height=0;if(nb.length>=obj.contents.length*.95)continue;
      d.set(N("Width"),PDFNumber.of(cw));d.set(N("Height"),PDFNumber.of(ch));d.set(N("ColorSpace"),N("DeviceRGB"));d.set(N("BitsPerComponent"),PDFNumber.of(8));
      L.context.assign(ref,PDFRawStream.of(d,nb));n++;
    }catch(e){}
  }
  if(!n)return{bytes,n:0};
  const out=await L.save({useObjectStreams:true});
  return out.length<bytes.length?{bytes:out,n}:{bytes,n:0};
}
function pvInfo(){
  if(!PV)return;const o=PV.orig.length,c=PV.cur.length;
  $("#pinfo").innerHTML=`${PV.count} pagin${PV.count===1?"a":"e"} · `+(c<o?`${kb(o)} → <b>${kb(c)}</b> (−${Math.round((1-c/o)*100)}%)`:kb(o))+(PV.raster?` · ${PV.raster} convertite in immagine`:"")+(PV.note?` · ${PV.note}`:"");
}
async function pvApplyLevel(){
  if(!PV)return;const me=PV,sel=$("#pq");sel.disabled=true;me.note=CMP.level==="none"?"":"comprimo…";pvInfo();
  try{const r=await compressPdf(me.orig,CMP.level);if(PV!==me)return;me.cur=r.bytes;me.note=CMP.level!=="none"&&!r.n?"nessuna foto da alleggerire":"";}
  catch(e){if(PV!==me)return;me.cur=me.orig;me.note="compressione non riuscita"}
  sel.disabled=false;pvInfo();pvRender();
}
/* L'anteprima disegna solo le pagine vicine a quelle che si vedono e libera le altre:
   con centinaia di pagine, tenerle tutte in memoria bloccherebbe il telefono.
   Un <canvas> con le misure giuste ma mai disegnato occupa il suo posto senza consumare memoria. */
let pvObs=null,pvBusy=false;const pvNeed=new Set();
const pvBlank=(w,h)=>{const c=document.createElement("canvas");c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c};
const pvSwap=(f,c)=>{const old=f.querySelector("canvas");old.replaceWith(c);if(f.dataset.on)old.width=old.height=0};
function pvClear(){if(pvObs)pvObs.disconnect();pvObs=null;pvNeed.clear();$("#pbody").querySelectorAll("canvas").forEach(c=>{c.width=c.height=0});$("#pbody").innerHTML=""}
async function pvPump(){
  if(pvBusy)return;pvBusy=true;
  try{
    while(pvNeed.size&&pvDoc){
      const tok=pvTok,f=pvNeed.values().next().value;pvNeed.delete(f);if(!f.isConnected)continue;
      const big=f.classList.contains("big"),w=big?Math.min(2400,Math.min(1100,$("#pbody").clientWidth)*Math.min(2,devicePixelRatio||1)):pvPx();
      try{
        const pg=await pvDoc.getPage(+f.dataset.n),v0=pg.getViewport({scale:1}),v=pg.getViewport({scale:Math.min(big?8:4,w/v0.width)}),c=pvBlank(v.width,v.height);
        await pg.render({canvasContext:c.getContext("2d"),viewport:v}).promise;pg.cleanup();
        if(tok===pvTok&&f.isConnected&&!f.dataset.far){pvSwap(f,c);f.dataset.on=1}else c.width=c.height=0;
      }catch(e){}
    }
  }finally{pvBusy=false}
}
async function pvRender(){
  const tok=++pvTok,body=$("#pbody");pvClear();PV.rw=pvW();
  if(pvDoc){pvDoc.destroy().catch(()=>{});pvDoc=null}
  try{
    const doc=await pdfOpen(PV.cur.slice());if(tok!==pvTok){doc.destroy().catch(()=>{});return}
    pvDoc=doc;
    pvObs=new IntersectionObserver(es=>{
      for(const e of es){const f=e.target;
        if(e.isIntersecting){delete f.dataset.far;if(!f.dataset.on)pvNeed.add(f)}
        else{f.dataset.far=1;pvNeed.delete(f);if(f.dataset.on){const c=f.querySelector("canvas");pvSwap(f,pvBlank(c.width,c.height));delete f.dataset.on}}}
      pvPump();
    },{root:body,rootMargin:"900px 0px"});
    for(let i=1;i<=doc.numPages;i++){
      const pg=await doc.getPage(i);if(tok!==pvTok)return;
      const v0=pg.getViewport({scale:1}),k=pvPx()/v0.width,f=document.createElement("figure"),cap=document.createElement("figcaption");
      cap.textContent="pag. "+i;f.dataset.n=i;f.append(pvBlank(v0.width*k,v0.height*k),cap);body.append(f);pvObs.observe(f);
    }
  }catch(e){if(tok===pvTok)body.textContent="Anteprima non disponibile, ma il PDF è pronto: puoi scaricarlo."}
}
async function showPreview(bytes,name,count,raster,title){
  const pv=$("#pv");$("#ptitle").textContent=title||"Anteprima del PDF finale";
  PV={orig:bytes,cur:bytes,name,count,raster,note:""};
  pv.classList.remove("hide");$("#pq").value=CMP.level;$("#pvz").value=pvW();pvInfo();
  $("#pback").onclick=closePv;
  pv.onclick=e=>{if(e.target===pv)closePv()};
  $("#pok").onclick=()=>{if(!PV)return;saveBytes(PV.cur,PV.name);closePv();toast("Fatto! PDF pronto ✦")};
  PV.ready=CMP.level!=="none"?pvApplyLevel():Promise.resolve();if(CMP.level==="none")pvRender();await PV.ready;
}
$("#pq").onchange=e=>{CMP.level=e.target.value;if(PV)PV.ready=pvApplyLevel()};
/* testo breve per un elenco di posizioni (0-based): [0,1,2,6] → "1-3_7" */
function rangeTag(ix){const r=[];for(let k=0;k<ix.length;){let j=k;while(j+1<ix.length&&ix[j+1]===ix[j]+1)j++;r.push(j>k?`${ix[k]+1}-${ix[j]+1}`:`${ix[k]+1}`);k=j+1}const t=r.join("_");return t.length>40?t.slice(0,40)+"…":t}
/* ---- pagine alleggerite: la pagina diventa un'immagine JPEG alla risoluzione scelta.
   Serve per i casi in cui la compressione delle foto non basta: scansioni in altri formati,
   disegni tecnici e mappe con moltissimi vettori, pagine con font molto pesanti. ---- */
const LITE={
  hi:{dpi:150,q:.8,t:"Leggera",d:"150 dpi · buona anche per stampare"},
  mid:{dpi:110,q:.7,t:"Media",d:"110 dpi · da leggere a schermo e stampe semplici"},
  lo:{dpi:72,q:.55,t:"Forte",d:"72 dpi · solo da guardare a schermo"},
};
/* disegna la pagina p su un canvas: con l'alleggerimento usa la sua risoluzione (ed eventualmente il grigio),
   altrimenti la qualità alta usata per l'oscuramento; rr = rettangoli neri da bruciare */
async function liteCanvas(doc,p,rr,lvKey,grayOpt){
  const lv=LITE[lvKey||p.lite],gray=grayOpt!==undefined?grayOpt:!!p.gray;
  const pg=await doc.getPage(p.n),rot=(pg.rotate+p.rot)%360,v1=pg.getViewport({scale:1,rotation:rot});
  const sc=lv?Math.min(lv.dpi/72,3000/Math.max(v1.width,v1.height)):Math.min(2.5,3000/Math.max(v1.width,v1.height)),v=pg.getViewport({scale:sc,rotation:rot});
  const c=document.createElement("canvas");c.width=Math.max(1,Math.ceil(v.width));c.height=Math.max(1,Math.ceil(v.height));
  const cx=c.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,c.width,c.height);
  await pg.render({canvasContext:cx,viewport:v}).promise;pg.cleanup();
  if(rr&&rr.length){cx.fillStyle="#000";for(const r of rr)cx.fillRect(Math.floor(r.x*c.width)-1,Math.floor(r.y*c.height)-1,Math.ceil(r.w*c.width)+2,Math.ceil(r.h*c.height)+2)}
  if(lv&&gray){const d=cx.getImageData(0,0,c.width,c.height),a=d.data;for(let i=0;i<a.length;i+=4){const y=(a[i]*77+a[i+1]*150+a[i+2]*29)>>8;a[i]=a[i+1]=a[i+2]=y}cx.putImageData(d,0,0)}
  return{c,v1};
}
/* costruisce un PDF con le pagine del lavoro (tutte, o solo le posizioni in "only") */
/* una costruzione alla volta: filigrana, font e firme incorporate sono condivisi */
let buildQ=Promise.resolve();
function buildPdf(only,onProg){const r=buildQ.then(()=>buildPdfNow(only,onProg));buildQ=r.catch(()=>{});return r}
async function buildPdfNow(only,onProg){
  const list=pages.slice();   /* fotografia dell'ordine: le modifiche fatte intanto non toccano questo PDF */
  const{PDFDocument,degrees}=PDFLib,out=await PDFDocument.create({updateMetadata:!MD.clean});let raster=0;
  if(MD.title.trim())out.setTitle(MD.title.trim());if(MD.author.trim())out.setAuthor(MD.author.trim());
  W=null;SIG.emb={};
  if(WM.on){const c=await wmCanvas();if(!c)throw new Error("filigrana attiva ma senza testo o immagine");const bl=await new Promise(r=>c.toBlob(r,"image/png"));W={img:await out.embedPng(await bl.arrayBuffer()),w:c.width,h:c.height}}
  const tot=only?only.size:list.length;let k=-1;TXF=null;TBF=null;const FL=new Map(),RL=new Map(),fieldTops=new Set();
  try{
  for(const [pi,p] of list.entries()){
    if(only&&!only.has(pi))continue;
    k++;if(onProg)onProg(k+1,tot);if(k%3===2)await new Promise(r=>setTimeout(r));
    if(p.blank){const pg=out.addPage(blankSize(pi));pg.setRotation(degrees(p.rot));await wmApply(pg,pi,p.rot);await sigApply(out,pg,p,p.rot);await tbApply(out,pg,p,p.rot);await txApply(out,pg,k,tot,p.rot);continue}
    const rr=rdRects(p);
    if(rr.length||p.lite){
      /* pagina oscurata o alleggerita: diventa un'immagine (con i rettangoli neri «bruciati» dentro) */
      const S=sources[p.src];if(!S.doc)throw new Error("file non leggibile: "+S.name);
      const{c,v1}=await liteCanvas(await rasterDoc(p.src,FL,RL),p,rr),lv=LITE[p.lite]||{q:.9};
      const jb=await new Promise(r=>c.toBlob(r,"image/jpeg",lv.q)),im=await out.embedJpg(await jb.arrayBuffer());c.width=c.height=0;
      const np=out.addPage([v1.width,v1.height]);np.drawImage(im,{x:0,y:0,width:v1.width,height:v1.height});
      await wmApply(np,pi,0);await sigApply(out,np,p,0);await tbApply(out,np,p,0);await txApply(out,np,k,tot,0);raster++;continue;
    }
    const S=sources[p.src];
    if(S.enc||!S.lib){
      if(!S.doc)throw new Error("file non leggibile: "+S.name);
      const pg=await S.doc.getPage(p.n),v1=pg.getViewport({scale:1}),sc=Math.min(2,2400/Math.max(v1.width,v1.height)),v=pg.getViewport({scale:sc});
      const c=document.createElement("canvas");c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);
      const cx=c.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,c.width,c.height);
      await pg.render({canvasContext:cx,viewport:v}).promise;pg.cleanup();
      const jb=await new Promise(r=>c.toBlob(r,"image/jpeg",.88));c.width=c.height=0;
      const im=await out.embedJpg(await jb.arrayBuffer());
      const np=out.addPage([v1.width,v1.height]);np.drawImage(im,{x:0,y:0,width:v1.width,height:v1.height});
      np.setRotation(degrees(p.rot));await wmApply(np,pi,p.rot);await sigApply(out,np,p,p.rot);await tbApply(out,np,p,p.rot);await txApply(out,np,k,tot,p.rot);raster++;continue;
    }
    const[cp]=await out.copyPages(await libOf(p.src,FL),[p.n-1]);if(FM.mode==="edit"&&S.nf)widgetTops(out,cp,fieldTops);
    const ex=cp.getRotation().angle;cp.setRotation(degrees((ex+p.rot)%360));
    out.addPage(cp);await wmApply(cp,pi,ex+p.rot);await sigApply(out,cp,p,ex+p.rot);await tbApply(out,cp,p,ex+p.rot);await txApply(out,cp,k,tot,ex+p.rot);
  }
  }finally{for(const d of RL.values())d.destroy().catch(()=>{})}
  if(fieldTops.size){try{const af=out.catalog.getOrCreateAcroForm();for(const r of fieldTops)af.addField(r);af.dict.set(PDFLib.PDFName.of("NeedAppearances"),PDFLib.PDFBool.True)}catch(e){}}
  const bytes=await out.save({updateFieldAppearances:false});
  if(!bytes||bytes.length<200||!out.getPageCount())throw new Error("il file risultante è vuoto");
  return{bytes,count:out.getPageCount(),raster};
}
async function doMerge(opt={}){
  const btn=$("#merge");if(!pages.length)return;
  const only=Array.isArray(opt.idx)?new Set(opt.idx):null;if(only&&!only.size)return;
  btn.disabled=true;btn.textContent="⏳ Un attimo…";
  try{
    const{bytes,count,raster}=await buildPdf(only,(a,b)=>{if(b>6)btn.textContent=`⏳ ${a} / ${b}…`});
    let name=baseName();
    if(only)name+="_pagine-"+rangeTag([...only].sort((a,b)=>a-b));
    name+=".pdf";
    showPreview(bytes,name,count,raster,only?"Anteprima delle pagine estratte":"");
  }catch(e){toast((only?"Estrazione":"Unione")+" non riuscita: "+(e&&e.message||e))}
  finally{btn.disabled=false;btn.textContent="⬇ Unisci e scarica"}
}
const baseName=()=>($("#fname").value.trim()||"unito").replace(/[\\/:*?"<>|]/g,"_").replace(/\.pdf$/i,"");
$("#merge").onclick=()=>{const nm=($("#fname").value.trim()||"unito").replace(/\.pdf$/i,"");guard(`Unisci ${pages.length} pagine in «${nm}.pdf» e apri l’anteprima${WM.on?` (con filigrana su ${wmSet().size} pagine)`:""}${sigN()?` · con ${sigN()} ${sigN()===1?"firma":"firme"}`:""}`,doMerge)};

/* ---- dividi in più file, con zip creato nel browser ---- */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(u){let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=CRC[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}
/* zip senza compressione (i PDF sono già compressi): files = [{name, data:Uint8Array}] */
function makeZip(files){
  const enc=new TextEncoder(),parts=[],cen=[],d=new Date();let off=0;
  const tm=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),dt=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
  for(const f of files){
    const nm=enc.encode(f.name),crc=crc32(f.data),sz=f.data.length;
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(10,tm,true);h.setUint16(12,dt,true);
    h.setUint32(14,crc,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);
    parts.push(new Uint8Array(h.buffer),nm,f.data);
    const c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(12,tm,true);c.setUint16(14,dt,true);
    c.setUint32(16,crc,true);c.setUint32(20,sz,true);c.setUint32(24,sz,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
    cen.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+sz;
  }
  const cs=cen.reduce((a,b)=>a+b.length,0),e=new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);
  return new Blob([...parts,...cen,new Uint8Array(e.buffer)],{type:"application/zip"});
}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}
/* gruppi di posizioni (0-based) secondo il modo scelto */
function splitGroups(mode,n,ranges){
  const t=pages.length,g=[];
  if(mode==="one")for(let i=0;i<t;i++)g.push([i]);
  else if(mode==="every"){const k=Math.max(1,Math.floor(+n)||1);for(let i=0;i<t;i+=k)g.push(Array.from({length:Math.min(k,t-i)},(_,j)=>i+j))}
  else for(const seg of String(ranges||"").split(/[\/;|\n]+/)){const st=[...rangeSet(seg,t)].sort((a,b)=>a-b);if(st.length)g.push(st)}
  return g;
}
let DV=[];
function dvMode(){return(document.querySelector('input[name="dvm"]:checked')||{}).value||"every"}
function dvCalc(){
  const mode=dvMode(),g=splitGroups(mode,$("#dvn").value,$("#dvr").value),b=baseName();
  DV=g.map(ix=>({ix,name:`${b}_${rangeTag(ix)}.pdf`}));
  const used=new Set(g.flat()),miss=pages.length-used.size;
  $("#dvinfo").textContent=g.length?`${g.length} file`+(mode==="ranges"&&miss>0?` · ${miss} pagin${miss===1?"a":"e"} non inclus${miss===1?"a":"e"}`:"")+" · puoi cambiare i nomi qui sotto":(mode==="ranges"?"Scrivi gli intervalli, es. 1-3 / 4-10 / 11-":"Nessun file da creare");
  $("#dvlist").innerHTML=DV.map((f,k)=>`<li><input data-k="${k}" value="${esc(f.name)}" aria-label="Nome del file ${k+1}" spellcheck="false"><small>${f.ix.length===1?"pag. "+(f.ix[0]+1):"pag. "+rangeTag(f.ix).replace(/_/g,", ")+" · "+f.ix.length}</small></li>`).join("");
  $("#dvok").disabled=!g.length;$("#dvok").textContent=g.length>1?`⬇ Scarica ${g.length} file (zip)`:"⬇ Scarica";
}
function openDv(){if(!pages.length)return;$("#dvq").value=CMP.level;$("#dv").classList.remove("hide");dvCalc()}
function closeDv(){$("#dv").classList.add("hide")}
$("#splitbtn").onclick=openDv;$("#dvx").onclick=closeDv;$("#dvno").onclick=closeDv;
$("#dv").addEventListener("click",e=>{if(e.target.id==="dv")closeDv()});
$("#dv").addEventListener("input",e=>{
  if(e.target.dataset.k!==undefined){DV[+e.target.dataset.k].name=e.target.value;return}
  if(e.target.id==="dvq"){CMP.level=e.target.value;return}
  if(e.target.id==="dvn")document.querySelector('input[name="dvm"][value="every"]').checked=true;
  if(e.target.id==="dvr")document.querySelector('input[name="dvm"][value="ranges"]').checked=true;
  dvCalc();
});
$("#dv").addEventListener("change",e=>{if(e.target.name==="dvm")dvCalc()});
async function dvRun(){
  const list=DV.slice(),btn=$("#dvok");if(!list.length)return;
  const seen=new Map(),files=[];
  btn.disabled=true;
  try{
    for(const[k,f]of list.entries()){
      btn.textContent=`⏳ ${k+1} / ${list.length}…`;
      const{bytes}=await compressPdf((await buildPdf(new Set(f.ix))).bytes,CMP.level);
      let nm=(f.name.trim()||`${baseName()}_${k+1}`).replace(/[\\/:*?"<>|]/g,"_");if(!/\.pdf$/i.test(nm))nm+=".pdf";
      const c=seen.get(nm.toLowerCase())||0;seen.set(nm.toLowerCase(),c+1);if(c)nm=nm.replace(/\.pdf$/i,`_${c+1}.pdf`);
      files.push({name:nm,data:bytes});
    }
    if(files.length===1)saveBytes(files[0].data,files[0].name);
    else saveBlob(makeZip(files),`${baseName()}_divisi.zip`);
    closeDv();toast(files.length===1?"Fatto! PDF pronto ✦":`Fatto! ${files.length} PDF nello zip ✦`);
  }catch(e){toast("Divisione non riuscita: "+(e&&e.message||e))}
  finally{btn.disabled=false;dvCalc()}
}
$("#dvok").onclick=()=>{const k=DV.length;if(!k)return;guard(`Dividi ${pages.length} pagine in ${k} file e scarica ${k>1?"uno zip":"il PDF"}`,dvRun)};
/* ---- numeri di pagina, intestazione e piè di pagina ---- */
const TX={pn:false,pos:"bc",fmt:"n",from:1,start:1,hf:false,head:"",ha:"c",foot:"",fa:"c",size:10,color:"#333333"};
const txOn=()=>TX.pn||(TX.hf&&!!(TX.head.trim()||TX.foot.trim()));
/* testi per ogni posizione della pagina k (0-based) su tot: {tl:"…",bc:"…"} */
function txSlots(k,tot,file){
  const sl={},add=(p,t)=>{t=t.trim();if(t)sl[p]=sl[p]?sl[p]+"   ·   "+t:t};
  if(k+1<TX.from)return sl;
  const num=TX.start+(k+1-TX.from),last=TX.start+(tot-TX.from);
  const fill=t=>t.replace(/\{data\}/gi,new Date().toLocaleDateString("it-IT")).replace(/\{file\}/gi,file).replace(/\{pagina\}/gi,String(num)).replace(/\{totale\}/gi,String(last));
  if(TX.hf){add("t"+TX.ha,fill(TX.head));add("b"+TX.fa,fill(TX.foot))}
  if(TX.pn)add(TX.pos,{n:`${num}`,nt:`${num} / ${last}`,p:`Pagina ${num}`,pt:`Pagina ${num} di ${last}`}[TX.fmt]);
  return sl;
}
/* posizioni in coordinate «come si vede la pagina» (origine in basso a sinistra) */
function txXY(p,tw,size,vw,vh){const m=Math.max(18,Math.min(vw,vh)*.045),c=p[1],x=c==="l"?m:c==="c"?(vw-tw)/2:vw-m-tw,y=p[0]==="t"?vh-m-size*.75:m;return[x,y]}
let TXF=null;
async function txApply(out,page,k,tot,R){
  if(!txOn())return;
  const sl=txSlots(k,tot,baseName());if(!Object.keys(sl).length)return;
  if(!TXF||TXF.doc!==out)TXF={doc:out,f:await out.embedFont(PDFLib.StandardFonts.Helvetica)};
  const f=TXF.f,cs=new Set(f.getCharacterSet()),hx=TX.color.replace("#",""),col=PDFLib.rgb(parseInt(hx.slice(0,2),16)/255,parseInt(hx.slice(2,4),16)/255,parseInt(hx.slice(4,6),16)/255);
  R=((Math.round(R)%360)+360)%360;
  const cb=page.getCropBox(),Wd=cb.width,Hd=cb.height,vw=R%180?Hd:Wd,vh=R%180?Wd:Hd;
  for(const[p,raw]of Object.entries(sl)){
    const t=[...raw].map(ch=>cs.has(ch.codePointAt(0))?ch:"?").join(""),size=TX.size,tw=f.widthOfTextAtSize(t,size);
    const[vx,vy]=txXY(p,Math.min(tw,vw*.9),size,vw,vh);let x,y;
    if(R===0){x=vx;y=vy}else if(R===90){x=Wd-vy;y=vx}else if(R===180){x=Wd-vx;y=Hd-vy}else{x=vy;y=Hd-vx}
    page.drawText(t,{x:x+cb.x,y:y+cb.y,size,font:f,color:col,rotate:PDFLib.degrees(R)});
  }
}
function txPrev(){
  const cv=$("#txprev"),x=cv.getContext("2d"),w0=cv.width,h0=cv.height,k=w0/595,tot=Math.max(pages.length,1),pi=Math.min(Math.max(TX.from,1),tot)-1;
  x.fillStyle="#fff";x.fillRect(0,0,w0,h0);
  x.fillStyle="#d6dae3";for(let y=40,i=0;y<h0-40;y+=11,i++)x.fillRect(16,y,(w0-32)*(.55+.45*((i*7)%5)/5),4);
  const sl=txSlots(pi,tot,baseName());x.fillStyle=TX.color;x.font=`${TX.size*k}px Helvetica,Arial,sans-serif`;x.textBaseline="alphabetic";
  for(const[p,t]of Object.entries(sl)){const tw=x.measureText(t).width/k,[vx,vy]=txXY(p,Math.min(tw,595*.9),TX.size,595,842);x.fillText(t,vx*k,(842-vy)*k,595*.9*k)}
  $("#txinfo").textContent=pages.length?`Anteprima della pagina ${pi+1}. Si aggiunge al PDF finale, a quello estratto e ai file divisi (numerati ciascuno da sé).`:"";
}
function syncTx(full=true){
  $("#pnOn").checked=TX.pn;$("#pnset").classList.toggle("hide",!TX.pn);
  $("#hfOn").checked=TX.hf;$("#hfset").classList.toggle("hide",!TX.hf);
  $("#txtcommon").classList.toggle("hide",!(TX.pn||TX.hf));
  document.querySelectorAll("#pnpos [data-p]").forEach(b=>b.classList.toggle("on",b.dataset.p===TX.pos));
  document.querySelectorAll("#pnfmt [data-f]").forEach(b=>b.classList.toggle("on",b.dataset.f===TX.fmt));
  document.querySelectorAll(".hfal").forEach(r=>r.querySelectorAll("[data-a]").forEach(b=>b.classList.toggle("on",b.dataset.a===TX[r.dataset.w])));
  if(full){$("#pnFrom").value=TX.from;$("#pnStart").value=TX.start;$("#hfHead").value=TX.head;$("#hfFoot").value=TX.foot;$("#txSize").value=TX.size;$("#txColor").value=TX.color}
  $("#txSizeV").textContent=TX.size+" pt";
  if(TX.pn||TX.hf)txPrev();
}
$("#pnOn").onchange=e=>{TX.pn=e.target.checked;syncTx()};
$("#hfOn").onchange=e=>{TX.hf=e.target.checked;syncTx()};
$("#pnpos").addEventListener("click",e=>{const b=e.target.closest("[data-p]");if(b){TX.pos=b.dataset.p;syncTx(false)}});
$("#pnfmt").addEventListener("click",e=>{const b=e.target.closest("[data-f]");if(b){TX.fmt=b.dataset.f;syncTx(false)}});
document.querySelectorAll(".hfal").forEach(r=>r.addEventListener("click",e=>{const b=e.target.closest("[data-a]");if(b){TX[r.dataset.w]=b.dataset.a;syncTx(false)}}));
$("#st").addEventListener("input",e=>{
  const t=e.target,id=t.id;
  if(id==="pnFrom")TX.from=Math.max(1,Math.floor(+t.value)||1);else if(id==="pnStart")TX.start=Math.max(0,Math.floor(+t.value)||0);
  else if(id==="hfHead")TX.head=t.value;else if(id==="hfFoot")TX.foot=t.value;
  else if(id==="txSize")TX.size=+t.value;else if(id==="txColor")TX.color=t.value;else return;
  syncTx(false);
});
function syncIm(){
  document.querySelectorAll("#imfmt [data-f]").forEach(b=>b.classList.toggle("on",b.dataset.f===IM.fmt));
  document.querySelectorAll("#immar [data-m]").forEach(b=>b.classList.toggle("on",+b.dataset.m===+IM.margin));
}
function saveIm(){try{localStorage.setItem("pdfmix_img",JSON.stringify(IM))}catch(e){}syncIm()}
$("#imfmt").addEventListener("click",e=>{const b=e.target.closest("[data-f]");if(b){IM.fmt=b.dataset.f;saveIm()}});
$("#immar").addEventListener("click",e=>{const b=e.target.closest("[data-m]");if(b){IM.margin=+b.dataset.m;saveIm()}});
if(matchMedia("(pointer:coarse)").matches)document.querySelectorAll(".camb").forEach(b=>b.classList.remove("hide"));
document.querySelectorAll("[data-cam]").forEach(b=>b.onclick=()=>$("#cam").click());
$("#cam").onchange=e=>{const fl=[...e.target.files];e.target.value="";if(fl.length)addGuard(fl)};
/* ---- informazioni nascoste (metadati) ---- */
const MD={clean:true,title:"",author:""};
try{const v=JSON.parse(localStorage.getItem("pdfmix_md")||"{}");if(typeof v.clean==="boolean")MD.clean=v.clean}catch(e){}
function syncMd(){$("#mdClean").checked=MD.clean;$("#mdTitle").value=MD.title;$("#mdAuthor").value=MD.author}
$("#mdClean").onchange=e=>{MD.clean=e.target.checked;try{localStorage.setItem("pdfmix_md",JSON.stringify({clean:MD.clean}))}catch(err){}};
$("#mdTitle").oninput=e=>{MD.title=e.target.value};$("#mdAuthor").oninput=e=>{MD.author=e.target.value};
function fileMeta(S){
  const L=S.lib,d=x=>x?x.toLocaleString("it-IT"):"",o={};if(!L)return o;
  const g=(k,f)=>{try{const v=f();if(v)o[k]=String(v)}catch(e){}};
  g("Titolo",()=>L.getTitle());g("Autore",()=>L.getAuthor());g("Oggetto",()=>L.getSubject());g("Parole chiave",()=>L.getKeywords());
  g("Creato con",()=>L.getCreator());g("Prodotto da",()=>L.getProducer());g("Creato il",()=>d(L.getCreationDate()));g("Modificato il",()=>d(L.getModificationDate()));
  g("Metadati XMP",()=>L.catalog.get(PDFLib.PDFName.of("Metadata"))?"presenti":"");
  let an=0;try{for(const pg of L.getPages()){const a=pg.node.Annots();if(a)an+=a.size()}}catch(e){}if(an)o["Note e link nelle pagine"]=String(an);
  return o;
}
$("#mdShow").onclick=()=>{
  const box=$("#mdlist");box.classList.remove("hide");
  if(!sources.length){box.textContent="Aggiungi prima dei file.";return}
  box.innerHTML=sources.filter(S=>!S.dead).map(S=>{const m=fileMeta(S),e=Object.entries(m);return `<div class="mf"><b>${esc(S.name)}</b>${S.img?" <small>(da immagine)</small>":""}${e.length?`<dl>${e.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`:"<div><small>Nessuna informazione nascosta trovata.</small></div>"}</div>`}).join("")+"<small>Nel PDF finale non passano autore, titolo, date e programmi dei file originali. Le note e i link restano sulle pagine.</small>";
};
/* ---- oscuramento: rettangoli neri per pagina, in frazioni della pagina come si vede ---- */
let rdCur=0,rdTok=0,rdTask=null,rdDraw=null;
function openRd(){
  if(!pages.length)return;
  const ix=selIdx().filter(i=>!pages[i].blank),first=pages.findIndex(p=>!p.blank);
  if(first<0){toast("Non ci sono pagine da oscurare");return}
  rdCur=ix.length?ix[0]:first;editStart();$("#rd").classList.remove("hide");rdPage();
}
function closeRd(){rdTok++;editEnd();$("#rd").classList.add("hide");render()}
function rdStep(d){let i=rdCur;do{i+=d}while(i>=0&&i<pages.length&&pages[i].blank);if(i>=0&&i<pages.length){rdCur=i;rdPage()}}
/* ogni rettangolo ricorda la rotazione che aveva la pagina quando è stato disegnato (r.o):
   qui si riporta alla rotazione di adesso, così copre sempre lo stesso punto del foglio */
function rdRects(p){
  return(RD.get(p.id)||[]).map(r=>{
    let{x,y,w,h}=r;
    for(let k=(((p.rot-(r.o??p.rot))%360+360)%360)/90;k>0;k--)[x,y,w,h]=[1-y-h,x,h,w];
    return{x,y,w,h};
  });
}
function rdBoxes(){
  const p=pages[rdCur],rr=p?rdRects(p):[];
  $("#rdov").innerHTML=rr.map((r,k)=>`<div class="rr" style="left:${r.x*100}%;top:${r.y*100}%;width:${r.w*100}%;height:${r.h*100}%"><button data-k="${k}" aria-label="Togli questo rettangolo">✕</button></div>`).join("");
  $("#rdCnt").textContent=rr.length?`${rr.length} rettangol${rr.length===1?"o":"i"} su questa pagina`:"";
}
async function rdPage(){
  const tok=++rdTok,p=pages[rdCur];if(!p)return;
  if(rdTask){try{rdTask.cancel()}catch(e){}rdTask=null}
  $("#rdNum").textContent=`Pagina ${rdCur+1} di ${pages.length}`;rdBoxes();
  const cv=$("#rdcv"),dpr=Math.min(2,devicePixelRatio||1),cw=$("#rdwrap").clientWidth||360,S=sources[p.src];
  let pg=null,vw=595,vh=842;
  try{pg=await S.doc.getPage(p.n);const v=pg.getViewport({scale:1,rotation:(pg.rotate+p.rot)%360});vw=v.width;vh=v.height}catch(e){pg=null}
  if(tok!==rdTok)return;
  const sc=cw*dpr/vw;cv.width=Math.round(vw*sc);cv.height=Math.round(vh*sc);
  const x=cv.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,cv.width,cv.height);
  if(pg){try{rdTask=pg.render({canvasContext:x,viewport:pg.getViewport({scale:sc,rotation:(pg.rotate+p.rot)%360})});await rdTask.promise}catch(e){}}
}
const rdPt=e=>{const r=$("#rdov").getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}};
$("#rdov").addEventListener("pointerdown",e=>{
  if(e.target.closest("button"))return;e.preventDefault();
  const a=rdPt(e),el=document.createElement("div");el.className="rr tmp";$("#rdov").appendChild(el);
  rdDraw={a,b:a,el};$("#rdov").setPointerCapture(e.pointerId);
});
$("#rdov").addEventListener("pointermove",e=>{
  if(!rdDraw)return;rdDraw.b=rdPt(e);const{a,b,el}=rdDraw;
  Object.assign(el.style,{left:Math.min(a.x,b.x)*100+"%",top:Math.min(a.y,b.y)*100+"%",width:Math.abs(b.x-a.x)*100+"%",height:Math.abs(b.y-a.y)*100+"%"});
});
const rdEnd=e=>{
  if(!rdDraw)return;const{a,b}=rdDraw;rdDraw=null;
  const r={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)},p=pages[rdCur];if(p)r.o=p.rot;
  if(p&&r.w>.01&&r.h>.005){RD.set(p.id,[...(RD.get(p.id)||[]),r])}
  rdBoxes();
};
$("#rdov").addEventListener("pointerup",rdEnd);$("#rdov").addEventListener("pointercancel",()=>{rdDraw=null;rdBoxes()});
$("#rdov").addEventListener("click",e=>{const b=e.target.closest("button[data-k]");if(!b)return;const p=pages[rdCur],rr=[...(RD.get(p.id)||[])];rr.splice(+b.dataset.k,1);rr.length?RD.set(p.id,rr):RD.delete(p.id);rdBoxes()});
$("#rdUndo").onclick=()=>{const p=pages[rdCur],rr=[...(RD.get(p.id)||[])];rr.pop();rr.length?RD.set(p.id,rr):RD.delete(p.id);rdBoxes()};
$("#rdClr").onclick=()=>{RD.delete(pages[rdCur].id);rdBoxes()};
$("#rdPrev").onclick=()=>rdStep(-1);$("#rdNext").onclick=()=>rdStep(1);
$("#rdbtn").onclick=openRd;$("#rdx").onclick=closeRd;
/* ---- pagine come immagini JPG/PNG (con filigrana, firme e numeri, come nel PDF finale) ---- */
const EX={which:"sel",fmt:"jpg",dpi:150};
const exIdx=()=>EX.which==="sel"&&SEL.size?selIdx():pages.map((_,i)=>i);
function syncEx(){
  if(!SEL.size)EX.which="all";
  document.querySelectorAll("#exw [data-w]").forEach(b=>{b.classList.toggle("on",b.dataset.w===EX.which);if(b.dataset.w==="sel"){b.disabled=!SEL.size;b.textContent=`Selezionate (${SEL.size})`}});
  document.querySelectorAll("#exw [data-w=all]").forEach(b=>b.textContent=`Tutte (${pages.length})`);
  document.querySelectorAll("#exf [data-f]").forEach(b=>b.classList.toggle("on",b.dataset.f===EX.fmt));
  document.querySelectorAll("#exd [data-d]").forEach(b=>b.classList.toggle("on",+b.dataset.d===EX.dpi));
  const n=exIdx().length;
  $("#exinfo").textContent=`${n} immagin${n===1?"e":"i"} ${EX.fmt.toUpperCase()} a ${EX.dpi} dpi`+(n>1?" in uno zip":"")+(EX.fmt==="png"&&EX.dpi===300?" · i PNG a 300 dpi sono pesanti":"");
  $("#exok").textContent=n>1?`⬇ Scarica ${n} immagini (zip)`:"⬇ Scarica";$("#exok").disabled=!n;
}
function openEx(){if(!pages.length)return;EX.which=SEL.size?"sel":"all";$("#ex").classList.remove("hide");syncEx()}
function closeEx(){$("#ex").classList.add("hide")}
$("#ex").addEventListener("click",e=>{
  if(e.target.id==="ex")return closeEx();
  const b=e.target.closest("[data-w],[data-f],[data-d]");if(!b||b.disabled)return;
  if(b.dataset.w)EX.which=b.dataset.w;if(b.dataset.f)EX.fmt=b.dataset.f;if(b.dataset.d)EX.dpi=+b.dataset.d;syncEx();
});
$("#exx").onclick=closeEx;$("#exno").onclick=closeEx;
async function exRun(){
  const ix=exIdx(),btn=$("#exok");if(!ix.length)return;btn.disabled=true;
  const ext=EX.fmt==="png"?"png":"jpg",mime=EX.fmt==="png"?"image/png":"image/jpeg",files=[],b=baseName(),w=String(pages.length).length;
  let doc=null;
  try{
    btn.textContent="⏳ Preparo…";
    const{bytes}=await buildPdf(new Set(ix));doc=await pdfOpen(bytes.slice());
    for(let k=1;k<=doc.numPages;k++){
      btn.textContent=`⏳ ${k} / ${doc.numPages}…`;
      const pg=await doc.getPage(k),v0=pg.getViewport({scale:1}),sc=Math.min(EX.dpi/72,6000/Math.max(v0.width,v0.height)),v=pg.getViewport({scale:sc});
      const c=document.createElement("canvas");c.width=Math.round(v.width);c.height=Math.round(v.height);
      const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);
      await pg.render({canvasContext:x,viewport:v}).promise;pg.cleanup();
      const bl=await new Promise(r=>c.toBlob(r,mime,.9));if(!bl)throw new Error("immagine troppo grande");
      files.push({name:`${b}_p${String(ix[k-1]+1).padStart(w,"0")}.${ext}`,data:new Uint8Array(await bl.arrayBuffer()),blob:bl});
      c.width=c.height=0;
    }
    if(files.length===1)saveBlob(files[0].blob,files[0].name);else saveBlob(makeZip(files),`${b}_immagini.zip`);
    closeEx();toast(files.length===1?"Fatto! Immagine pronta ✦":`Fatto! ${files.length} immagini nello zip ✦`);
  }catch(e){toast("Esportazione non riuscita: "+(e&&e.message||e))}
  finally{if(doc)doc.destroy().catch(()=>{});btn.disabled=false;syncEx()}
}
$("#exok").onclick=()=>{const n=exIdx().length;if(!n)return;guard(`Scarica ${n} pagin${n===1?"a":"e"} come immagin${n===1?"e":"i"} ${EX.fmt.toUpperCase()} a ${EX.dpi} dpi`,exRun)};
/* ---- testi e firme «attaccati» al foglio ----
   Ogni elemento ricorda la rotazione della pagina quando è stato messo (o); le sue coordinate valgono in quella vista.
   turns = quarti di giro (in senso orario) fatti dalla pagina da allora; toView/fromView passano da una vista all'altra. */
const turns=(it,p)=>(((p.rot-(it.o??p.rot))%360+360)%360)/90;
const toView=(x,y,k)=>{for(;k>0;k--)[x,y]=[1-y,x];return[x,y]};
const fromView=(x,y,k)=>toView(x,y,(4-k)%4);
/* rotazione da usare nel PDF per un elemento, partendo da quella R con cui si vede la pagina */
const itemRot=(R,it,p)=>((Math.round(R)-turns(it,p)*90)%360+360)%360;
/* ---- testo libero sulle pagine: TB = [{id,pid,x,y,t,size,color}] (x,y = angolo in alto a sinistra, in frazioni della pagina come si vede) ---- */
let TBF=null,tbCur=0,tbTok=0,tbTask=null,tbSel=null,tbDrag=null,tbVW=595,tbDef={size:12,color:"#111111"};
const tbSym=t=>/^[✓✔✗✘]$/.test(t.trim());
async function tbApply(out,page,p,R){
  const its=TB.filter(t=>t.pid===p.id&&t.t.trim());if(!its.length)return;
  if(!TBF||TBF.doc!==out){const h=await out.embedFont(PDFLib.StandardFonts.Helvetica);TBF={doc:out,h,z:await out.embedFont(PDFLib.StandardFonts.ZapfDingbats),cs:new Set(h.getCharacterSet())}}
  const cb=page.getCropBox(),Wd=cb.width,Hd=cb.height,R0=R;
  for(const it of its){
    const R=itemRot(R0,it,p),vw=R%180?Hd:Wd,vh=R%180?Wd:Hd;
    const sym=tbSym(it.t),f=sym?TBF.z:TBF.h,t=sym?it.t.trim():[...it.t].map(ch=>TBF.cs.has(ch.codePointAt(0))?ch:"?").join("");
    const hx=it.color.replace("#",""),col=PDFLib.rgb(parseInt(hx.slice(0,2),16)/255,parseInt(hx.slice(2,4),16)/255,parseInt(hx.slice(4,6),16)/255);
    const vx=it.x*vw,vy=vh-it.y*vh-it.size*.8;let x,y;
    if(R===0){x=vx;y=vy}else if(R===90){x=Wd-vy;y=vx}else if(R===180){x=Wd-vx;y=Hd-vy}else{x=vy;y=Hd-vx}
    page.drawText(t,{x:x+cb.x,y:y+cb.y,size:it.size,font:f,color:col,rotate:PDFLib.degrees(R)});
  }
}
function openTb(at){
  if(!pages.length)return;const ix=selIdx();tbCur=at!==undefined?at:ix.length?ix[0]:0;tbSel=null;
  editStart();$("#tb").classList.remove("hide");tbSync();tbPage();
}
function closeTb(){tbTok++;editEnd();tbSel=null;$("#tb").classList.add("hide");render()}
function tbSync(){
  const it=TB.find(t=>t.id===tbSel),cur=it||tbDef;
  $("#tbSize").value=cur.size;$("#tbSizeV").textContent=cur.size+" pt";
  document.querySelectorAll("#tbCol [data-c]").forEach(b=>b.classList.toggle("on",b.dataset.c===cur.color));
  $("#tbAdd").textContent=it?"＋ Aggiungi un altro":"＋ Aggiungi";
}
function tbBoxes(){
  const p=pages[tbCur],ov=$("#tbov"),k=(ov.clientWidth||1)/tbVW;if(!p)return;
  ov.innerHTML=TB.filter(t=>t.pid===p.id).map(t=>{const q=turns(t,p),[x,y]=toView(t.x,t.y,q);return `<div class="ti${t.id===tbSel?" on":""}" data-id="${t.id}" style="left:${x*100}%;top:${y*100}%;transform:rotate(${q*90}deg);font-size:${t.size*k}px;color:${t.color}">${esc(t.t||" ")}<button data-del="${t.id}" aria-label="Togli questo testo">✕</button></div>`}).join("");
}
async function tbPage(){
  const tok=++tbTok,p=pages[tbCur];if(!p)return;
  if(tbTask){try{tbTask.cancel()}catch(e){}tbTask=null}
  $("#tbNum").textContent=`Pagina ${tbCur+1} di ${pages.length}`;
  const cv=$("#tbcv"),dpr=Math.min(2,devicePixelRatio||1),cw=$("#tbwrap").clientWidth||360;
  let pg=null,vw=595,vh=842;
  try{
    if(!p.blank&&sources[p.src].doc){pg=await sources[p.src].doc.getPage(p.n);const v=pg.getViewport({scale:1,rotation:(pg.rotate+p.rot)%360});vw=v.width;vh=v.height}
    else if(p.blank){const z=blankSize(tbCur);vw=p.rot%180?z[1]:z[0];vh=p.rot%180?z[0]:z[1]}
  }catch(e){pg=null}
  if(tok!==tbTok)return;
  tbVW=vw;const sc=cw*dpr/vw;cv.width=Math.round(vw*sc);cv.height=Math.round(vh*sc);
  const x=cv.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,cv.width,cv.height);tbBoxes();
  if(pg){try{tbTask=pg.render({canvasContext:x,viewport:pg.getViewport({scale:sc,rotation:(pg.rotate+p.rot)%360})});await tbTask.promise}catch(e){}}
}
function tbNew(t){
  const p=pages[tbCur];if(!p)return;
  const n=TB.filter(q=>q.pid===p.id).length,it={id:++tbUid,pid:p.id,o:p.rot,x:.1,y:Math.min(.85,.12+n*.06),t,size:tbDef.size,color:tbDef.color};
  TB.push(it);tbSel=it.id;tbSync();tbBoxes();
}
$("#tbAdd").onclick=()=>{const v=$("#tbIn").value;tbSel=null;tbNew(v.trim()?v:"Testo");$("#tbIn").value=TB.find(t=>t.id===tbSel).t;$("#tbIn").focus();$("#tbIn").select()};
$("#tbQ").addEventListener("click",e=>{const b=e.target.closest("[data-q]");if(!b)return;const q=b.dataset.q;tbSel=null;tbNew(q==="today"?new Date().toLocaleDateString("it-IT"):q);$("#tbIn").value=TB.find(t=>t.id===tbSel).t});
$("#tbIn").addEventListener("input",e=>{const it=TB.find(t=>t.id===tbSel);if(it){it.t=e.target.value;tbBoxes()}});
$("#tbIn").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();if(!TB.find(t=>t.id===tbSel))$("#tbAdd").click();else e.target.blur()}});
$("#tbSize").addEventListener("input",e=>{const v=+e.target.value,it=TB.find(t=>t.id===tbSel);tbDef.size=v;if(it)it.size=v;tbSync();tbBoxes()});
$("#tbCol").addEventListener("click",e=>{const b=e.target.closest("[data-c]");if(!b)return;const it=TB.find(t=>t.id===tbSel);tbDef.color=b.dataset.c;if(it)it.color=b.dataset.c;tbSync();tbBoxes()});
$("#tbov").addEventListener("pointerdown",e=>{
  const del=e.target.closest("[data-del]");
  if(del){e.preventDefault();TB=TB.filter(t=>t.id!==+del.dataset.del);tbSel=null;$("#tbIn").value="";tbSync();tbBoxes();return}
  const el=e.target.closest(".ti");
  if(!el){tbSel=null;$("#tbIn").value="";tbSync();tbBoxes();return}
  e.preventDefault();const it=TB.find(t=>t.id===+el.dataset.id);if(!it)return;
  tbSel=it.id;$("#tbIn").value=it.t;tbSync();
  const r=$("#tbov").getBoundingClientRect(),q=turns(it,pages[tbCur]),[x,y]=toView(it.x,it.y,q);tbDrag={it,q,dx:(e.clientX-r.left)/r.width-x,dy:(e.clientY-r.top)/r.height-y};
  $("#tbov").setPointerCapture(e.pointerId);tbBoxes();
});
$("#tbov").addEventListener("pointermove",e=>{
  if(!tbDrag)return;const r=$("#tbov").getBoundingClientRect(),{it}=tbDrag;
  const x=Math.min(.98,Math.max(0,(e.clientX-r.left)/r.width-tbDrag.dx)),y=Math.min(.98,Math.max(0,(e.clientY-r.top)/r.height-tbDrag.dy));[it.x,it.y]=fromView(x,y,tbDrag.q);
  const el=$("#tbov").querySelector(`.ti[data-id="${it.id}"]`);if(el){el.style.left=x*100+"%";el.style.top=y*100+"%"}
});
["pointerup","pointercancel"].forEach(t=>$("#tbov").addEventListener(t,()=>{tbDrag=null}));
$("#tbPrev").onclick=()=>{if(tbCur>0){tbCur--;tbSel=null;tbSync();tbPage()}};
$("#tbNext").onclick=()=>{if(tbCur<pages.length-1){tbCur++;tbSel=null;tbSync();tbPage()}};
$("#tbbtn").onclick=()=>openTb();$("#tbx").onclick=closeTb;
/* ---- moduli PDF: valori in FV (indice del file → Map nome→valore) ---- */
const FM={mode:"flat"};
function fmSyncBtn(){const b=$("#fmbtn");if(b)b.classList.toggle("hide",!sources.some(S=>S.nf>0))}
function fieldsOf(si){
  const S=sources[si],L=PDFLib,out=[];if(!S||!S.lib||!S.nf)return out;
  let form;try{form=S.lib.getForm()}catch(e){return out}
  const val=FV.get(si)||new Map();
  for(const f of form.getFields()){
    const name=f.getName(),ro=f.isReadOnly&&f.isReadOnly();let type=null,value,options;
    try{
      if(f instanceof L.PDFTextField){type="text";value=f.getText()||""}
      else if(f instanceof L.PDFCheckBox){type="checkbox";value=f.isChecked()}
      else if(f instanceof L.PDFDropdown||f instanceof L.PDFOptionList){type="choice";options=f.getOptions();value=(f.getSelected()||[])[0]||""}
      else if(f instanceof L.PDFRadioGroup){type="radio";options=f.getOptions();value=f.getSelected()||""}
    }catch(e){type=null}
    if(!type)continue;
    if(val.has(name))value=val.get(name);
    out.push({name,type,value,options,readOnly:!!ro});
  }
  return out;
}
function setField(si,name,v){let m=FV.get(si);if(!m){m=new Map();FV.set(si,m)}m.set(name,v)}
/* copia del file con i valori inseriti (ed eventualmente i campi fissati), una per costruzione */
async function libOf(si,FL){
  const S=sources[si],vals=FV.get(si);
  if(!S.nf||!vals||!vals.size)return S.lib;
  if(FL.has(si))return FL.get(si);
  const L=PDFLib,D=await L.PDFDocument.load(S.buf,{ignoreEncryption:true,updateMetadata:false}),form=D.getForm();
  for(const[name,v]of(vals||new Map())){
    try{const f=form.getField(name);
      if(f instanceof L.PDFTextField)f.setText(String(v));
      else if(f instanceof L.PDFCheckBox)v?f.check():f.uncheck();
      else if(f instanceof L.PDFDropdown||f instanceof L.PDFOptionList){if(v)f.select(String(v));else f.clear()}
      else if(f instanceof L.PDFRadioGroup){if(v)f.select(String(v));else f.clear()}
    }catch(e){}
  }
  try{FM.mode==="flat"?form.flatten():form.updateFieldAppearances()}catch(e){try{form.updateFieldAppearances()}catch(e2){}}
  /* pdf-lib, fissando i campi, può lasciare nelle pagine riferimenti a note cancellate: li togliamo */
  for(const pg of D.getPages()){const an=pg.node.Annots();if(!an)continue;for(let i=an.size()-1;i>=0;i--){const r=an.get(i);if(r instanceof PDFLib.PDFRef&&!D.context.lookup(r))an.remove(i)}}
  FL.set(si,D);return D;
}
/* documento da disegnare per le pagine che diventano immagine: con i campi del modulo già compilati, se ce ne sono */
async function rasterDoc(si,FL,RL){
  const S=sources[si],vals=FV.get(si);
  if(!S.nf||!vals||!vals.size)return S.doc;
  if(!RL.has(si))RL.set(si,await pdfOpen(await(await libOf(si,FL)).save({updateFieldAppearances:false})));
  return RL.get(si);
}
/* campi da registrare nel modulo del PDF finale, se restano compilabili */
function widgetTops(out,page,set){
  const P=PDFLib.PDFName,an=page.node.Annots();if(!an)return;
  for(let i=0;i<an.size();i++){
    let ref=an.get(i),o=out.context.lookup(ref);
    if(!o||!o.get||o.get(P.of("Subtype"))!==P.of("Widget"))continue;
    let guard=0;while(o.get(P.of("Parent"))&&guard++<20){ref=o.get(P.of("Parent"));o=out.context.lookup(ref)}
    if(ref instanceof PDFLib.PDFRef)set.add(ref);
  }
}
function fmRender(){
  const box=$("#fmlist"),parts=[];
  sources.forEach((S,si)=>{
    const fs=fieldsOf(si);if(!fs.length)return;
    parts.push(`<h4>${esc(S.name)}</h4><div class="ff">`+fs.map((f,k)=>{
      const id=`fm_${si}_${k}`,lab=`<label for="${id}">${esc(f.name)}</label>`,dis=f.readOnly?" disabled":"",d=`data-si="${si}" data-n="${esc(f.name)}"`;
      if(f.type==="text")return lab+`<input type="text" id="${id}" ${d} value="${esc(String(f.value))}"${dis}>`;
      if(f.type==="checkbox")return lab+`<input type="checkbox" id="${id}" ${d}${f.value?" checked":""}${dis}>`;
      return lab+`<select id="${id}" ${d}${dis}><option value="">—</option>${f.options.map(o=>`<option${o===f.value?" selected":""}>${esc(o)}</option>`).join("")}</select>`;
    }).join("")+"</div>");
  });
  box.innerHTML=parts.join("")||"<p>Nessun campo da compilare nei file aggiunti.</p>";
  document.querySelectorAll("#fmMode [data-m]").forEach(b=>b.classList.toggle("on",b.dataset.m===FM.mode));
}
$("#fmlist").addEventListener("input",e=>{const t=e.target;if(!t.dataset.n)return;setField(+t.dataset.si,t.dataset.n,t.type==="checkbox"?t.checked:t.value)});
$("#fmlist").addEventListener("change",e=>{const t=e.target;if(!t.dataset.n)return;setField(+t.dataset.si,t.dataset.n,t.type==="checkbox"?t.checked:t.value)});
$("#fmMode").addEventListener("click",e=>{const b=e.target.closest("[data-m]");if(b){FM.mode=b.dataset.m;fmRender()}});
function openFm(){editStart();$("#fm").classList.remove("hide");fmRender()}
function closeFm(){$("#fm").classList.add("hide");editEnd();render()}
$("#fmbtn").onclick=openFm;$("#fmx").onclick=closeFm;$("#fm").addEventListener("click",e=>{if(e.target.id==="fm")closeFm()});
/* ---- password dei PDF protetti ---- */
let pwRes=null;
function askPassword(msg){
  return new Promise(res=>{pwRes=res;$("#pwmsg").textContent=msg;$("#pwIn").value="";$("#pw").classList.remove("hide");setTimeout(()=>$("#pwIn").focus(),30)});
}
function pwDone(v){$("#pw").classList.add("hide");const r=pwRes;pwRes=null;$("#pwIn").value="";if(r)r(v)}
$("#pwf").onsubmit=e=>{e.preventDefault();pwDone($("#pwIn").value)};
$("#pwno").onclick=()=>pwDone(null);
/* ---- avviso prima di chiudere o ricaricare la pagina con del lavoro aperto ---- */
window.addEventListener("beforeunload",e=>{if(pages.length&&!(AS.on&&!AS.other)){e.preventDefault();e.returnValue=""}});
/* ---- ricorda il lavoro: salvataggio automatico in IndexedDB, attivo tranne che in modalità anonima ----
   - AS.hold: finché l'utente non ha risposto a «Riprendi il lavoro?» non si scrive niente, altrimenti si cancellerebbe;
   - AS.other: PDF·MIX è già aperto in un'altra scheda, che è l'unica a salvare (due schede si sovrascriverebbero);
   - AS.files: indici dei file già su disco (null = da verificare: al primo salvataggio si riparte da zero). */
const IDB={db:null,
  open(){return this.db||(this.db=new Promise((ok,ko)=>{const r=indexedDB.open("pdfmix",1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore("kv");d.createObjectStore("files")};r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error)}))},
  async run(store,mode,fn){const d=await this.open();return new Promise((ok,ko)=>{const t=d.transaction(store,mode),st=t.objectStore(store);let res;const q=fn(st);if(q)q.onsuccess=()=>{res=q.result};t.oncomplete=()=>ok(res);t.onerror=t.onabort=()=>ko(t.error)})},
  get(s,k){return this.run(s,"readonly",st=>st.get(k))},put(s,k,v){return this.run(s,"readwrite",st=>st.put(v,k))},del(s,k){return this.run(s,"readwrite",st=>st.delete(k))},clear(s){return this.run(s,"readwrite",st=>st.clear())}
};
AS.on=true;try{AS.on=localStorage.getItem("pdfmix_anon")!=="1"}catch(e){}
const AS_DAYS=7,AS_OTHER="PDF·MIX è già aperto in un’altra scheda: il lavoro di questa scheda non viene salvato. Chiudi l’altra e ricarica per salvarlo.";
let asT=null,asBusy=false,asAgain=false,asWarned=false;
const asCan=()=>AS.on&&!AS.hold&&!AS.other;
async function asWipe(){await IDB.clear("files");await IDB.put("kv","state",null);try{localStorage.removeItem("pdfmix_state")}catch(e){}AS.files=new Set()}
function asSave(){if(!asCan())return;clearTimeout(asT);asT=setTimeout(asWrite,300)}
function asState(){
  const wm={...WM};delete wm.cv;if(WM.kind==="image"&&WM.cv){try{wm.img=WM.cv.toDataURL("image/png")}catch(e){}}
  return{v:1,t:Date.now(),nsrc:sources.length,names:sources.map(S=>S.name),pages,uid,rowDef,sizes,fname:$("#fname").value,
    TB,tbUid,RD:[...RD],sig:SIG.items,FV:[...FV].map(([k,m])=>[k,[...m]]),FM:{...FM},TX:{...TX},WM:wm,MD:{title:MD.title,author:MD.author},CMP:CMP.level};
}
async function asWrite(){
  if(!asCan())return;if(asBusy){asAgain=true;return}asBusy=true;
  try{
    if(!pages.length)await asWipe();
    else{
      /* su disco restano solo i file usati dalle pagine di adesso: quelli tolti o svuotati si cancellano */
      if(!AS.files){await IDB.clear("files");AS.files=new Set()}
      const st=asState(),done=AS.files,need=new Set(pages.filter(p=>!p.blank).map(p=>p.src));
      for(const i of need)if(!done.has(i)){const F=sources[i];await IDB.put("files",i,{name:F.name,buf:F.buf,img:!!F.img});done.add(i)}
      await IDB.put("kv","state",st);
      for(const i of [...done])if(!need.has(i)){await IDB.del("files",i);done.delete(i)}
    }
  }catch(e){if(!asWarned){asWarned=true;toast("⚠ Non riesco a salvare il lavoro su questo dispositivo (spazio pieno?)")}}
  finally{asBusy=false;if(asAgain){asAgain=false;asSave()}}
}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"&&asCan()){asQuick();clearTimeout(asT);asWrite()}});
/* alla chiusura l'IndexedDB può non fare in tempo: lo stato (piccolo) va anche in localStorage, in modo sincrono */
function asQuick(){if(!asCan())return;try{if(!pages.length){localStorage.removeItem("pdfmix_state");return}const st=asState();if(st.WM)delete st.WM.img;st.quick=1;localStorage.setItem("pdfmix_state",JSON.stringify(st))}catch(e){}}
window.addEventListener("pagehide",()=>{if(asCan()){asQuick();clearTimeout(asT);asWrite()}});
async function asSetOn(on,quiet){
  AS.on=on;try{localStorage.setItem("pdfmix_anon",on?"0":"1")}catch(e){}asUi();
  if(on){AS.files=null;asSave();sigPersist();if(!quiet)toast("💾 Il lavoro viene ricordato su questo dispositivo")}
  else{clearTimeout(asT);try{await asWipe()}catch(e){}if(!quiet)toast("🕶 Modalità anonima: niente viene salvato qui, e il lavoro salvato è stato cancellato")}
}
function asUi(){
  const a=$("#anon");a.classList.toggle("on",!AS.on);document.documentElement.classList.toggle("anon-on",!AS.on);a.setAttribute("aria-pressed",String(!AS.on));
  const t=$("#asTag"),oth=AS.on&&AS.other;t.innerHTML=oth?"⚠<span> non salvato</span>":AS.on?"💾<span> salvato qui</span>":"🕶<span> anonima</span>";t.classList.toggle("anon-on",!AS.on);
  t.title=oth?AS_OTHER:AS.on?"Il lavoro è salvato su questo dispositivo per 7 giorni. Tocca per passare alla modalità anonima.":"Modalità anonima: niente viene salvato. Tocca per tornare a ricordare il lavoro.";
  const c=$("#asOn");if(c)c.checked=AS.on;
}
$("#anon").onclick=()=>asSetOn(!AS.on);$("#asTag").onclick=()=>{if(AS.on&&AS.other)toast(AS_OTHER);else asSetOn(!AS.on)};
$("#asOn").onchange=e=>asSetOn(e.target.checked);
/* modalità anonima cambiata in un'altra scheda: vale anche qui */
window.addEventListener("storage",e=>{if(e.key!=="pdfmix_anon")return;const on=e.newValue!=="1";if(on===AS.on)return;AS.on=on;AS.files=null;clearTimeout(asT);asUi();if(on)asSave()});
async function asRestore(st){
  const lost=[],kept=new Set(),used=new Set((st.pages||[]).filter(p=>!p.blank).map(p=>p.src));
  for(let i=0;i<st.nsrc;i++){
    if(!used.has(i)){sources[i]={name:"?",dead:true,buf:new ArrayBuffer(0)};continue}
    let f=null;try{f=await IDB.get("files",i)}catch(e){}
    let r=null;if(f&&f.buf){try{r=await openSource(f.name,f.buf,f.img)}catch(e){r=null}}
    if(!r||r.si!==i){if(r&&r.si!==i)sources.splice(r.si,1);while(sources.length<i)sources.push({name:"?",dead:true});sources[i]={name:(f&&f.name)||st.names[i]||"?",dead:true,buf:new ArrayBuffer(0)};lost.push(sources[i].name);continue}
    kept.add(i);
  }
  const live=si=>sources[si]&&!sources[si].dead;
  pages=(st.pages||[]).filter(p=>p.blank||live(p.src));
  uid=Math.max(st.uid||0,...pages.map(p=>p.id),0);rowDef=st.rowDef||0;sizes=st.sizes||[];hist=[];fut=[];
  if(st.fname)$("#fname").value=st.fname;
  TB=st.TB||[];tbUid=st.tbUid||0;RD.clear();(st.RD||[]).forEach(([k,v])=>{const p=pages.find(p=>p.id===k);RD.set(k,p?v.map(r=>({...r,o:r.o??p.rot})):v)});
  SIG.items=(st.sig||[]).filter(it=>SIG.list.some(s=>s.id===it.sid));
  for(const it of [...TB,...SIG.items])it.o??=(pages.find(p=>p.id===it.pid)||{rot:0}).rot;
  FV.clear();(st.FV||[]).forEach(([k,arr])=>FV.set(k,new Map(arr)));
  Object.assign(FM,st.FM||{});Object.assign(TX,st.TX||{});Object.assign(MD,st.MD||{});CMP.level=st.CMP||"none";
  if(st.WM){const w={...st.WM},img=w.img;delete w.img;Object.assign(WM,w);WM.cv=null;
    if(img){try{const im=new Image();await new Promise((a,b)=>{im.onload=a;im.onerror=b;im.src=img});const c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext("2d").drawImage(im,0,0);WM.cv=c}catch(e){WM.on=false}}
    else if(WM.kind==="image")WM.on=false}
  AS.files=kept;render();
  sources.forEach((S,si)=>{if(S.doc)tqAdd(S.doc,pages.filter(p=>!p.blank&&p.src===si))});
  toast(lost.length?`Ripreso il lavoro. Non recuperati: ${lost.join(", ")}`:`Ripreso il lavoro: ${pages.length} pagine ✦`);
}
/* una sola scheda alla volta salva il lavoro: chi arriva prima tiene il «lucchetto» finché resta aperta
   (l'attesa serve quando si ricarica: la pagina vecchia lo lascia dopo un attimo) */
function asLock(){
  if(!navigator.locks)return Promise.resolve(true);
  return new Promise(ok=>{
    const ac=new AbortController(),t=setTimeout(()=>ac.abort(),1500);
    navigator.locks.request("pdfmix-lavoro",{signal:ac.signal},()=>{clearTimeout(t);ok(true);return new Promise(()=>{})}).catch(e=>ok(!e||e.name!=="AbortError"));
  });
}
/* fine dell'attesa: da qui si può salvare e aggiungere file */
function asRelease(){AS.hold=false;AS.go();asUi();if(pages.length)asSave()}
async function asCheck(){
  let ask=false;
  try{
    if(!await asLock()){AS.other=true;if(AS.on)toast(AS_OTHER);return}
    if(AS.on&&window.indexedDB)ask=await asOffer();
  }catch(e){}
  finally{if(!ask)asRelease()}
}
/* propone di riprendere il lavoro salvato; true se la finestra è aperta e si aspetta la risposta */
async function asOffer(){
  let st=null;try{st=await Promise.race([IDB.get("kv","state"),new Promise((_,ko)=>setTimeout(ko,4000))])}catch(e){return false}
  /* se lo stato rapido (localStorage) è più recente, vale quello; i file restano quelli in IndexedDB */
  try{const q=JSON.parse(localStorage.getItem("pdfmix_state")||"null");if(q&&q.pages&&q.pages.length&&(!st||q.t>st.t)){if(st&&st.WM&&st.WM.img&&q.WM)q.WM.img=st.WM.img;st=q}}catch(e){}
  if(!st||!st.pages||!st.pages.length)return false;
  if(Date.now()-st.t>AS_DAYS*864e5){try{await asWipe()}catch(e){}toast(`Il lavoro salvato più di ${AS_DAYS} giorni fa è stato cancellato`);return false}
  const d=new Date(st.t),files=new Set(st.pages.filter(p=>!p.blank).map(p=>p.src)).size;
  $("#asrmsg").textContent=`Hai un lavoro salvato su questo dispositivo: ${st.pages.length} pagin${st.pages.length===1?"a":"e"} da ${files} file, del ${d.toLocaleDateString("it-IT")} alle ${d.toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"})}.`;
  $("#asr").classList.remove("hide");
  $("#asrYes").onclick=async()=>{$("#asr").classList.add("hide");try{await asRestore(st)}finally{asRelease()}};
  $("#asrNo").onclick=async()=>{$("#asr").classList.add("hide");try{await asWipe()}catch(e){}finally{asRelease()}};
  return true;
}
/* ---- interfaccia: telefono o computer (la scelta la fa js/early.js) ---- */
const isPhone=()=>document.documentElement.classList.contains("ui-phone");
/* sul computer nome del file e «Unisci e scarica» stanno in alto a destra, accanto all'ingranaggio; sul telefono nella barra */
function placeEnd(){const e=$(".endgrp");if(isPhone()){if(e.parentElement.id!=="bar")$("#bar").append(e)}else if(e.parentElement.tagName!=="HEADER")$("header .hbtns").before(e)}
placeEnd();
try{matchMedia("(max-width:700px)").addEventListener("change",()=>{placeEnd();render()})}catch(e){}
/* ---- anteprima: grandezza delle pagine (zoom) e pagina ingrandita ---- */
const PVZ={w:360};try{PVZ.w=+localStorage.getItem("pdfmix_pvz")||360}catch(e){}
const pvW=()=>isPhone()?Math.max(150,(innerWidth-60)/2):PVZ.w;
const pvPx=()=>Math.min(1800,Math.max(pvW(),300)*Math.min(2,devicePixelRatio||1));
function pvZoomApply(){$("#pbody").style.setProperty("--pvw",PVZ.w+"px")}
let pvZT;
$("#pvz").addEventListener("input",e=>{PVZ.w=+e.target.value;pvZoomApply();try{localStorage.setItem("pdfmix_pvz",PVZ.w)}catch(err){}clearTimeout(pvZT);pvZT=setTimeout(()=>{if(PV&&PVZ.w>PV.rw*1.15)pvRender()},350)});
pvZoomApply();
$("#pbody").addEventListener("click",e=>{
  const f=e.target.closest("figure");if(!f||!pvDoc)return;
  if(!f.classList.toggle("big"))return;
  f.scrollIntoView({block:"nearest",behavior:"smooth"});pvNeed.add(f);pvPump();
});
/* ---- menu che salgono dal basso (telefono) o finestre (computer) ---- */
function openSheet(title,items,head){
  $("#shT").textContent=title;$("#shHead").innerHTML=head||"";$("#shHead").style.display=head?"":"none";
  const b=$("#shBody");b.innerHTML="";
  for(const it of items){
    const x=document.createElement("button");x.type="button";if(it.hot)x.className="hot";x.disabled=!!it.off;
    x.innerHTML=`<span class="i">${it.i}</span><span>${esc(it.t)}</span>`;
    x.onclick=()=>{closeSheet();it.go()};b.append(x);
  }
  $("#sheet").classList.remove("hide");
}
function closeSheet(){$("#sheet").classList.add("hide")}
$("#shX").onclick=closeSheet;$("#sheet").addEventListener("click",e=>{if(e.target.id==="sheet")closeSheet()});
/* «Altro»: prende da sola gli strumenti della barra segnati con data-tool, così un pulsante nuovo compare anche qui */
function moreSheet(){
  const items=[...document.querySelectorAll("#bar [data-tool]")].filter(b=>!b.classList.contains("hide")).map(b=>{const t=b.textContent.trim(),sp=t.indexOf(" ");return{i:sp>0?t.slice(0,sp):"•",t:sp>0?t.slice(sp+1):t,go:()=>b.click(),hot:b.id==="clear"}});
  if(!standalone())items.push({i:"📲",t:"Installa come app",go:install});
  items.push({i:"⚙",t:"Impostazioni",go:()=>$("#gear").click()});
  openSheet("Altro",items);
}
function pageSheet(id){
  const i=pages.findIndex(p=>p.id===id),p=pages[i];if(!p)return;
  const t=p.blank?null:TH[p.src+":"+p.n],n=pages.length;
  const head=`${t&&t.img?`<img src="${t.img}" alt="" style="transform:rotate(${p.rot}deg)">`:`<span class="blankth"></span>`}<div><b>Pagina ${i+1} di ${n}</b><br><small>${p.blank?"pagina bianca":esc(sources[p.src].name)+" · p."+p.n}</small></div>`;
  openSheet("Pagina "+(i+1),[
    {i:"↺",t:"Ruota a sinistra",go:()=>act(id,"ccw")},
    {i:"↻",t:"Ruota a destra",go:()=>act(id,"cw")},
    {i:"◀",t:"Sposta prima",off:i===0,go:()=>act(id,"l")},
    {i:"▶",t:"Sposta dopo",off:i===n-1,go:()=>act(id,"r")},
    {i:"⇤",t:"All’inizio",off:i===0,go:()=>guard(`Sposta la pagina ${i+1} all’inizio`,()=>move(i,0))},
    {i:"⇥",t:"In fondo",off:i===n-1,go:()=>guard(`Sposta la pagina ${i+1} in fondo`,()=>move(i,n-1))},
    {i:"⧉",t:"Duplica",go:()=>act(id,"dup")},
    {i:"T",t:"Scrivi sopra",go:()=>openTb(i)},
    {i:"📖",t:"Leggi ad alta voce",off:p.blank,go:()=>PdfReader.open({idx:[i]})},
    {i:"▮",t:"Oscura",off:p.blank,go:()=>{SEL.clear();SEL.add(id);openRd();SEL.clear();selSync()}},
    {i:"🪶",t:p.lite?"Alleggerita: cambia":"Alleggerisci",off:p.blank,go:()=>openLite([id])},
    {i:"⇩",t:"Estrai come PDF",go:()=>guard(`Estrai la pagina ${i+1} in un nuovo PDF`,()=>doMerge({idx:[i]}))},
    {i:"☑",t:"Seleziona",go:()=>{selMode=true;SEL.add(id);selAnchor=id;selSync()}},
    {i:"✕",t:"Elimina",hot:true,go:()=>act(id,"del")},
  ],head);
}
$("#dkSel").onclick=()=>$("#selbtn").click();
$("#dkMore").onclick=moreSheet;
$("#dkMerge").onclick=()=>$("#merge").click();
/* ---- app installabile (PWA) ---- */
const INST={ev:null};
const standalone=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
const isIOS=()=>/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
/* il pulsante in Impostazioni è sempre visibile: installa subito se il browser lo permette, altrimenti spiega come fare */
function instUi(){
  const b=$("#instBtn"),t=$("#instTxt");$("#instRow").classList.remove("hide");
  if(standalone()){b.textContent="✓ Installata";b.disabled=true;t.textContent="Stai già usando PDF·MIX come app.";return}
  b.disabled=false;
  if(!location.protocol.startsWith("http")){b.textContent="Come fare";t.textContent="Si installa dal sito (pdf-mix.pages.dev), non dal file aperto dal disco.";return}
  b.textContent=INST.ev?"Installa":"Come fare";
  t.textContent="PDF·MIX sul telefono o sul computer come un’app: icona sua, finestra sua, funziona anche senza internet.";
}
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();INST.ev=e;instUi()});
window.addEventListener("appinstalled",()=>{INST.ev=null;instUi();toast("📲 PDF·MIX installata ✦")});
function instHelp(){
  const ua=navigator.userAgent,n=()=>{},st=(i,t)=>({i,t,go:n});
  if(!location.protocol.startsWith("http"))return openSheet("Installa come app",[st("1","Apri pdf-mix.pages.dev nel browser"),st("2","Torna qui in ⚙ Impostazioni e premi «Installa»")]);
  if(isIOS())return openSheet("Installa su iPhone o iPad",[st("1","Apri il sito in Safari"),st("⬆","Tocca Condividi in basso"),st("＋","Scegli «Aggiungi alla schermata Home»"),st("✓","Conferma con «Aggiungi»")]);
  if(/Android/i.test(ua))return openSheet("Installa su Android",[st("⋮","Apri il menu del browser (in alto a destra)"),st("📲","Scegli «Installa app» o «Aggiungi a schermata Home»"),st("✓","Conferma")]);
  if(/Firefox/i.test(ua))return openSheet("Installa sul computer",[st("!","Firefox per computer non installa le web app"),st("→","Apri il sito con Chrome o Edge e premi di nuovo «Installa»")]);
  if(/Safari/i.test(ua)&&!/Chrome|Chromium|Edg/i.test(ua))return openSheet("Installa sul Mac",[st("1","In Safari apri il menu File (o Condividi)"),st("2","Scegli «Aggiungi al Dock»")]);
  openSheet("Installa sul computer",[st("⊕","Clicca l’icona di installazione a destra nella barra degli indirizzi"),st("⋮","Oppure menu del browser → «Installa PDF·MIX» (Chrome) o «App → Installa» (Edge)"),st("✓","Conferma")]);
}
async function install(){
  if(INST.ev){const e=INST.ev;INST.ev=null;e.prompt();try{await e.userChoice}catch(err){}instUi();return}
  instHelp();
}
$("#instBtn").onclick=install;
if("serviceWorker" in navigator&&location.protocol.startsWith("http")){addEventListener("load",()=>{navigator.serviceWorker.register("sw.js").catch(()=>{})})}
/* aperta dal sistema con «Apri con PDF·MIX» (app installata sul computer) */
if("launchQueue" in window){try{launchQueue.setConsumer(async p=>{if(!p.files||!p.files.length)return;const fl=[];for(const h of p.files){try{fl.push(await h.getFile())}catch(e){}}if(fl.length)addGuard(fl)})}catch(e){}}
instUi();
/* ---- impostazioni e modalità insicuro ---- */
const S={unsure:false,anim:true,theme:"auto"};
try{Object.assign(S,JSON.parse(localStorage.getItem("pdfmix")||"{}"))}catch(e){}
function saveS(){try{localStorage.setItem("pdfmix",JSON.stringify(S))}catch(e){}}
function applyS(){
  document.body.classList.toggle("noanim",!S.anim);
  const r=document.documentElement;S.theme==="auto"?r.removeAttribute("data-theme"):r.setAttribute("data-theme",S.theme);
  $("#optU").checked=S.unsure;$("#optA").checked=S.anim;$("#gear").classList.toggle("on",S.unsure);
  document.querySelectorAll("#st [data-t]").forEach(x=>x.classList.toggle("on",x.dataset.t===S.theme));
}
let cfFn=null;
function guard(msg,fn){if(!S.unsure)return fn();cfFn=fn;$("#cfmsg").textContent=msg;$("#cf").classList.remove("hide");$("#cfok").focus()}
function closeCf(){$("#cf").classList.add("hide");cfFn=null}
function addGuard(fl){guard(`Aggiungi ${fl.length} ${fl.length===1?"file":"file"}: ${fl.map(f=>f.name).join(", ")}`,()=>addFiles(fl))}
$("#cfok").onclick=()=>{const f=cfFn;closeCf();if(f)f()};
$("#cfno").onclick=closeCf;
$("#cf").onclick=e=>{if(e.target===$("#cf"))closeCf()};
const closeSt=()=>$("#st").classList.add("hide");
/* informativa privacy: dalle impostazioni e dal pannello delle voci */
const closePr=()=>$("#pr").classList.add("hide");
/* Titolare del trattamento: da completare con nome e contatto reali (obbligatori per l'art. 13 GDPR) */
const PRIV={titolare:"Marco Cuzzi",email:"ciuchinos-team@googlegroups.com"};
const privFill=()=>{document.querySelectorAll("[data-priv-tit]").forEach(x=>x.textContent=PRIV.titolare||"[nome del titolare]");document.querySelectorAll("[data-priv-mail]").forEach(x=>{x.textContent="";if(PRIV.email){const a=document.createElement("a");a.href="mailto:"+PRIV.email;a.textContent=PRIV.email;x.append(a)}else x.textContent="e-mail presto disponibile"})};
window.openPrivacy=()=>{privFill();$("#pr").classList.remove("hide");$("#prOk").focus()};
/* avviso privacy: compare alla prima visita e di nuovo quando cambia la versione dell'app o dell'informativa.
   AD OGNI PUBBLICAZIONE SUL SITO PRINCIPALE aggiornare APP_VER (e APP_NEWS);
   quando cambia il testo dell'informativa aggiornare anche PRIV_VER (data mostrata nell'informativa). */
const APP_VER="2026-12-22",APP_NEWS="🪶 Alleggerisci le pagine pesanti, oscuramento e salvataggio più sicuri.";
const PRIV_VER="2026-12-22";
const PBN="pdfmix_notice";
const itDate=d=>{try{return new Date(d+"T12:00:00").toLocaleDateString("it-IT",{day:"numeric",month:"long",year:"numeric"})}catch(e){return d}};
document.querySelectorAll("[data-priv-date]").forEach(x=>x.textContent=itDate(PRIV_VER));
const pbnClose=()=>{$("#pbn").classList.add("hide");try{localStorage.setItem(PBN,APP_VER+"|"+PRIV_VER)}catch(e){}};
{let seen=null;try{seen=localStorage.getItem(PBN)}catch(e){}
  const [sa,sp]=(seen||"").split("|"),h=$("#pbnHead");
  if(!seen){h.textContent=""}
  else if(sp!==PRIV_VER){h.textContent=`🆕 Informativa privacy aggiornata (${itDate(PRIV_VER)}). `}
  else if(sa!==APP_VER){h.textContent=`✨ PDF·MIX è stato aggiornato: ${APP_NEWS} `}
  if(seen!==APP_VER+"|"+PRIV_VER){h.classList.toggle("hide",!h.textContent);$("#pbn").classList.remove("hide")}}
$("#pbnOk").onclick=pbnClose;document.querySelectorAll("[data-open-priv]").forEach(a=>a.onclick=e=>{e.preventDefault();window.openPrivacy()});$("#pbnInfo").onclick=()=>{pbnClose();window.openPrivacy()};
$("#privBtn").onclick=window.openPrivacy;$("#prx").onclick=closePr;$("#prOk").onclick=closePr;$("#pr").onclick=e=>{if(e.target===$("#pr"))closePr()};
$("#gear").onclick=()=>{applyS();syncWm();syncTx();syncIm();syncMd();$("#asOn").checked=AS.on;$("#st").classList.remove("hide")};
$("#stx").onclick=closeSt;
$("#st").onclick=e=>{if(e.target===$("#st"))closeSt()};
$("#optU").onchange=e=>{S.unsure=e.target.checked;saveS();applyS();toast(S.unsure?"Modalità insicuro attiva: chiederò conferma prima di ogni azione":"Modalità insicuro disattivata")};
$("#optA").onchange=e=>{S.anim=e.target.checked;saveS();applyS()};
$("#st").addEventListener("click",e=>{const t=e.target.closest("[data-t]");if(t){S.theme=t.dataset.t;saveS();applyS()}});
window.addEventListener("keydown",e=>{if(e.key!=="Escape")return;const o=id=>!$(id).classList.contains("hide");if(o("#pr"))closePr();else if(o("#lt"))closeLite();else if(o("#pw"))pwDone(null);else if(o("#cf"))closeCf();else if(o("#sheet"))closeSheet();else if(o("#lr"))PdfReader.close();else if(o("#tb"))closeTb();else if(o("#fm"))closeFm();else if(o("#ex"))closeEx();else if(o("#dv"))closeDv();else if(o("#rd"))closeRd();else if(o("#sp"))closeSp();else if(o("#pl"))closePl();else if(o("#st"))closeSt()});
/* la forma dell'ingranaggio è già scritta in index.html, così appare subito */

/* ---- filigrana ---- */
const WM={on:false,kind:"text",text:"BOZZA",style:"sans",color:"#555555",mode:"center",size:70,trans:75,angle:-35,pos:4,scope:"all",range:"",cv:null,fname:""};
const WMD={center:{size:70,trans:75,angle:-35},tile:{size:22,trans:82,angle:-30},spot:{size:22,trans:55,angle:0},full:{size:100,trans:80,angle:0}};
const WMH={center:"Classica: scritta grande in diagonale, ideale per BOZZA, RISERVATO, COPIA.",tile:"Ripetuta: piccola e diffusa su tutto il foglio, difficile da ritagliare. Ideale per nome, data o «uso personale».",spot:"In un punto: discreta, ideale per un logo o una firma in un angolo.",full:"Pagina intera: adatta a carta intestata o immagini di sfondo a tutto foglio."};
const WF={sans:'700 200px "Helvetica Neue",Helvetica,Arial,sans-serif',mono:'700 190px "Space Mono",ui-monospace,monospace',hand:'700 230px "Caveat",cursive'};
let W=null,wmMemo={k:"",s:null},wmT,wmTok=0;
/*WMGEO*/
function wmSet(){
  const t=pages.length,k=WM.scope+"|"+WM.range+"|"+t;if(wmMemo.k===k)return wmMemo.s;
  const st=new Set();
  if(WM.scope==="all"){for(let i=0;i<t;i++)st.add(i)}
  else for(const tok of WM.range.toLowerCase().split(/[\s,;]+/).filter(Boolean)){
    if(tok==="pari"){for(let i=1;i<t;i+=2)st.add(i)}
    else if(tok==="dispari"){for(let i=0;i<t;i+=2)st.add(i)}
    else if(tok==="ultima"){if(t)st.add(t-1)}
    else{const m=tok.match(/^(\d*)-(\d*)$/);
      if(m&&(m[1]||m[2])){const a=m[1]?+m[1]:1,b=m[2]?+m[2]:t;for(let i=Math.max(1,a);i<=Math.min(t,b);i++)st.add(i-1)}
      else if(/^\d+$/.test(tok)&&+tok>=1&&+tok<=t)st.add(+tok-1)}
  }
  wmMemo={k,s:st};return st;
}
const wmHit=i=>WM.on&&wmSet().has(i);
function wmPlace(vw,vh,a){
  const th=WM.angle*Math.PI/180,cs=Math.abs(Math.cos(th)),sn=Math.abs(Math.sin(th)),out=[];
  const bw=w=>w*(cs+sn/a),bh=w=>w*(sn+cs/a);
  if(WM.mode==="full"){const w=Math.min(vw/(cs+sn/a),vh/(sn+cs/a));out.push({cx:vw/2,cy:vh/2,w,h:w/a,ang:WM.angle})}
  else if(WM.mode==="center"){const w=vw*WM.size/100;out.push({cx:vw/2,cy:vh/2,w,h:w/a,ang:WM.angle})}
  else if(WM.mode==="spot"){
    const w=vw*WM.size/100,m=Math.min(vw,vh)*.04,bW=bw(w),bH=bh(w),c=WM.pos%3,r=Math.floor(WM.pos/3);
    out.push({cx:c===0?m+bW/2:c===1?vw/2:vw-m-bW/2,cy:r===0?vh-m-bH/2:r===1?vh/2:m+bH/2,w,h:w/a,ang:WM.angle})}
  else{
    const w=vw*WM.size/100,bW=bw(w),bH=bh(w);let sx=bW*1.3,sy=bH*1.4,nx,ny;
    const cnt=()=>{nx=Math.ceil(vw/sx)+2;ny=Math.ceil(vh/sy)+2;return nx*ny};
    while(cnt()>300){sx*=1.15;sy*=1.15}
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const cx=-sx/2+i*sx+(j%2?sx/2:0),cy=-sy/2+j*sy;
      if(cx+bW/2>0&&cx-bW/2<vw&&cy+bH/2>0&&cy-bH/2<vh)out.push({cx,cy,w,h:w/a,ang:WM.angle})}
  }
  return out;
}
function wmApply(page,pi,R){
  if(!W||!wmHit(pi))return;
  R=((Math.round(R)%360)+360)%360;
  const cb=page.getCropBox(),Wd=cb.width,Hd=cb.height,sw=R%180?Hd:Wd,sh=R%180?Wd:Hd;
  for(const q of wmPlace(sw,sh,W.w/W.h)){
    let cx,cy;
    if(R===0){cx=q.cx;cy=q.cy}else if(R===90){cx=Wd-q.cy;cy=q.cx}else if(R===180){cx=Wd-q.cx;cy=Hd-q.cy}else{cx=q.cy;cy=Hd-q.cx}
    cx+=cb.x;cy+=cb.y;
    const d=q.ang+R,th=d*Math.PI/180;
    page.drawImage(W.img,{x:cx-(q.w/2*Math.cos(th)-q.h/2*Math.sin(th)),y:cy-(q.w/2*Math.sin(th)+q.h/2*Math.cos(th)),width:q.w,height:q.h,rotate:PDFLib.degrees(d),opacity:1-WM.trans/100});
  }
}
/*ENDWMGEO*/
async function wmCanvas(){
  if(WM.kind==="image")return WM.cv;
  const t=WM.text.trim();if(!t)return null;
  const f=WF[WM.style],sz=+f.match(/(\d+)px/)[1];
  try{await document.fonts.load(f.replace(/\d+px/,"100px"),t)}catch(e){}
  const c=document.createElement("canvas"),x=c.getContext("2d");x.font=f;
  const w0=Math.ceil(x.measureText(t).width+sz*.4),h0=Math.ceil(sz*1.4),k=Math.min(1,3600/w0);
  c.width=Math.max(1,Math.round(w0*k));c.height=Math.max(1,Math.round(h0*k));
  x.scale(k,k);x.font=f;x.fillStyle=WM.color;x.textAlign="center";x.textBaseline="middle";x.fillText(t,w0/2,h0/2+sz*.05);
  return c;
}
async function wmPrev(){
  const tok=++wmTok,c=await wmCanvas();if(tok!==wmTok)return;
  const cv=$("#wmprev"),x=cv.getContext("2d"),w0=cv.width,h0=cv.height,k=w0/595;
  x.globalAlpha=1;x.fillStyle="#fff";x.fillRect(0,0,w0,h0);
  x.fillStyle="#d6dae3";for(let y=26,i=0;y<h0-22;y+=11,i++)x.fillRect(16,y,(w0-32)*(.55+.45*((i*7)%5)/5),4);
  if(!c)return;
  x.globalAlpha=1-WM.trans/100;
  for(const q of wmPlace(595,842,c.width/c.height)){x.save();x.translate(q.cx*k,(842-q.cy)*k);x.rotate(-q.ang*Math.PI/180);x.drawImage(c,-q.w*k/2,-q.h*k/2,q.w*k,q.h*k);x.restore()}
  x.globalAlpha=1;
}
function wmDefaults(){const d={...WMD[WM.mode]};if(WM.kind==="image")d.angle=0;else if(WM.mode==="full")d.angle=-35;Object.assign(WM,d)}
function syncWm(full=true){
  $("#wmOn").checked=WM.on;$("#wmset").classList.toggle("hide",!WM.on);
  if(!WM.on)return;
  document.querySelectorAll("#wmset [data-k]").forEach(b=>{const k=b.dataset.k,v=b.dataset.v;b.classList.toggle("on",k==="pos"?+v===WM.pos:WM[k]===v)});
  $("#wmtxt").classList.toggle("hide",WM.kind!=="text");$("#wmimg").classList.toggle("hide",WM.kind!=="image");
  $("#wmpos").classList.toggle("hide",WM.mode!=="spot");$("#wmsizeRow").classList.toggle("hide",WM.mode==="full");
  $("#wmrg").classList.toggle("hide",WM.scope!=="sel");
  $("#wmSizeL").textContent=WM.mode==="tile"?"Dimensione ripetizione":"Dimensione";$("#wmhint").textContent=WMH[WM.mode];
  if(full){$("#wmText").value=WM.text;$("#wmColor").value=WM.color;$("#wmSize").value=WM.size;$("#wmTrans").value=WM.trans;$("#wmAngle").value=WM.angle;$("#wmRange").value=WM.range}
  $("#wmSizeV").textContent=WM.size+"%";$("#wmTransV").textContent=WM.trans+"%";$("#wmAngleV").textContent=WM.angle+"°";
  $("#wmFile").textContent=WM.fname||"nessun file";
  const n=wmSet().size,t=pages.length;
  $("#wmcnt").textContent=t?`Interessa ${n} pagin${n===1?"a":"e"} su ${t}. Le pagine con filigrana hanno il simbolo ◈.`:"Aggiungi dei PDF per vedere quali pagine interessa.";
  wmPrev();
}
$("#wmpos .pg3").innerHTML=[...Array(9)].map((_,i)=>`<button class="chip" data-k="pos" data-v="${i}" aria-label="Posizione ${i+1}">▪</button>`).join("");
$("#wmOn").onchange=e=>{WM.on=e.target.checked;syncWm();render()};
$("#wmset").addEventListener("click",e=>{
  const b=e.target.closest("[data-k]");if(!b)return;
  const k=b.dataset.k,v=b.dataset.v;
  if(k==="pos")WM.pos=+v;else WM[k]=v;
  if(k==="kind"||k==="mode")wmDefaults();
  syncWm();if(k==="scope")render();
});
$("#wmset").addEventListener("input",e=>{
  const t=e.target,id=t.id;
  if(id==="wmText")WM.text=t.value;else if(id==="wmColor")WM.color=t.value;
  else if(id==="wmSize")WM.size=+t.value;else if(id==="wmTrans")WM.trans=+t.value;else if(id==="wmAngle")WM.angle=+t.value;
  else if(id==="wmRange"){WM.range=t.value;clearTimeout(wmT);wmT=setTimeout(render,250)}
  else return;
  syncWm(false);
});
$("#wmPick").onclick=()=>$("#wmFileIn").click();
$("#wmFileIn").onchange=async e=>{
  const f=e.target.files[0];e.target.value="";if(!f)return;
  const u=URL.createObjectURL(f);
  try{
    const im=await new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ko;i.src=u});
    if(!im.naturalWidth||!im.naturalHeight)throw 0;
    const k=Math.min(1,2000/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement("canvas");
    c.width=Math.round(im.naturalWidth*k);c.height=Math.round(im.naturalHeight*k);c.getContext("2d").drawImage(im,0,0,c.width,c.height);
    WM.cv=c;WM.fname=f.name;syncWm();
  }catch(err){toast("Immagine non leggibile")}
  URL.revokeObjectURL(u);
};

/* ---- firme ---- */
const SIG={list:[],items:[],sel:null,cur:0,emb:{}};
const SP={mode:"draw",strokes:[],ink:"#111111",font:"hand",src:null,imgc:null,cur:null};
let plTok=0,plTask=null,plDrag=null;
/*SIGGEO*/
const sigHit=p=>SIG.items.some(i=>i.pid===p.id);
const sigN=()=>SIG.items.filter(i=>pages.some(p=>p.id===i.pid)).length;
function rangeSet(str,t){
  const st=new Set();
  for(const tok of str.toLowerCase().split(/[\s,;]+/).filter(Boolean)){
    if(tok==="tutte"||tok==="tutti"){for(let i=0;i<t;i++)st.add(i)}
    else if(tok==="pari"){for(let i=1;i<t;i+=2)st.add(i)}
    else if(tok==="dispari"){for(let i=0;i<t;i+=2)st.add(i)}
    else if(tok==="ultima"){if(t)st.add(t-1)}
    else{const m=tok.match(/^(\d*)-(\d*)$/);
      if(m&&(m[1]||m[2])){const a=m[1]?+m[1]:1,b=m[2]?+m[2]:t;for(let i=Math.max(1,a);i<=Math.min(t,b);i++)st.add(i-1)}
      else if(/^\d+$/.test(tok)&&+tok>=1&&+tok<=t)st.add(+tok-1)}
  }
  return st;
}
async function sigApply(out,page,p,R){
  const its=SIG.items.filter(i=>i.pid===p.id);if(!its.length)return;
  const cb=page.getCropBox(),Wd=cb.width,Hd=cb.height,R0=R;
  for(const it of its){
    const R=itemRot(R0,it,p),vw=R%180?Hd:Wd,vh=R%180?Wd:Hd;
    const sg=SIG.list.find(s=>s.id===it.sid);if(!sg)continue;
    if(!SIG.emb[sg.id]){const bl=await new Promise(r=>sg.cv.toBlob(r,"image/png"));SIG.emb[sg.id]=await out.embedPng(await bl.arrayBuffer())}
    const w=it.w*vw,h=w/sg.ar,cxv=it.cx*vw,cyv=(1-it.cy)*vh;
    let cx,cy;
    if(R===0){cx=cxv;cy=cyv}else if(R===90){cx=Wd-cyv;cy=cxv}else if(R===180){cx=Wd-cxv;cy=Hd-cyv}else{cx=cyv;cy=Hd-cxv}
    cx+=cb.x;cy+=cb.y;const th=R*Math.PI/180;
    page.drawImage(SIG.emb[sg.id],{x:cx-(w/2*Math.cos(th)-h/2*Math.sin(th)),y:cy-(w/2*Math.sin(th)+h/2*Math.cos(th)),width:w,height:h,rotate:PDFLib.degrees(R)});
  }
}
/*ENDSIGGEO*/
/* in modalità anonima le firme nuove restano solo in memoria; dalle vecchie si può solo togliere */
function sigPersist(){
  if(!AS.on){try{const old=JSON.parse(localStorage.getItem("pdfmix_sigs")||"[]"),k=old.filter(o=>SIG.list.some(s=>s.id===o.id));if(k.length!==old.length)localStorage.setItem("pdfmix_sigs",JSON.stringify(k))}catch(e){}return true}
  try{localStorage.setItem("pdfmix_sigs",JSON.stringify(SIG.list.map(s=>({id:s.id,url:s.url}))));return true}catch(e){toast("⚠ Spazio del browser pieno: le firme restano solo finché non chiudi la pagina. Elimina qualche firma vecchia per salvarle.");return false}}
function sigLoad(){
  let a=[];try{a=JSON.parse(localStorage.getItem("pdfmix_sigs")||"[]")}catch(e){}
  for(const o of a){const im=new Image();im.onload=()=>{const c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext("2d").drawImage(im,0,0);SIG.list.push({id:o.id,cv:c,ar:c.width/c.height,url:o.url});renderSigs()};im.src=o.url}
}
function renderSigs(){
  const h=del=>SIG.list.map(s=>`<span style="position:relative;display:inline-block"><button class="sgt" data-sid="${s.id}" aria-label="Firma"><img src="${s.url}" alt="Firma"></button>${del?`<button class="sgd" data-del="${s.id}" aria-label="Elimina firma">✕</button>`:""}</span>`).join("");
  $("#sigl").innerHTML=SIG.list.length?h(true):"<small style=\"color:var(--soft)\">Nessuna firma salvata.</small>";
  $("#plsig").innerHTML=h(false);
  const n=sigN();$("#sigc").textContent=n?`${n} firm${n===1?"a posizionata":"e posizionate"} sul PDF. Compaiono nel file finale e hanno il simbolo ✍ nella griglia.`:"";
}
/* --- creazione firma --- */
const spc=()=>$("#spad");
function spPt(e){const c=spc(),r=c.getBoundingClientRect();return[(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]}
function spDraw(){
  const c=spc(),x=c.getContext("2d");x.clearRect(0,0,c.width,c.height);
  if(SP.mode==="draw"){
    x.strokeStyle=x.fillStyle=SP.ink;x.lineCap=x.lineJoin="round";
    for(const s of SP.strokes){
      x.lineWidth=s.w;const q=s.pts;
      if(q.length===1){x.beginPath();x.arc(q[0][0],q[0][1],s.w/2,0,7);x.fill();continue}
      x.beginPath();x.moveTo(q[0][0],q[0][1]);
      for(let i=1;i<q.length-1;i++)x.quadraticCurveTo(q[i][0],q[i][1],(q[i][0]+q[i+1][0])/2,(q[i][1]+q[i+1][1])/2);
      x.lineTo(q[q.length-1][0],q[q.length-1][1]);x.stroke();
    }
  }else if(SP.mode==="type"){
    const t=$("#spT").value.trim();if(!t)return;
    const f=SP.font==="hand"?'700 SZpx "Caveat",cursive':'italic 600 SZpx "Segoe Script","Brush Script MT","Snell Roundhand",cursive';
    let sz=260;x.font=f.replace("SZ",sz);const w=x.measureText(t).width;if(w>c.width-80)sz=Math.floor(sz*(c.width-80)/w);
    x.font=f.replace("SZ",sz);x.fillStyle=SP.ink;x.textAlign="center";x.textBaseline="middle";x.fillText(t,c.width/2,c.height/2);
  }else if(SP.imgc){
    const i=SP.imgc,k=Math.min(c.width/i.width,c.height/i.height)*.95;
    x.drawImage(i,(c.width-i.width*k)/2,(c.height-i.height*k)/2,i.width*k,i.height*k);
  }
}
function spProc(){
  if(!SP.src)return;
  const s=SP.src,k=Math.min(1,1600/s.width),w=Math.round(s.width*k),h=Math.round(s.height*k),c=document.createElement("canvas");
  c.width=w;c.height=h;const x=c.getContext("2d");x.drawImage(s,0,0,w,h);
  const d=x.getImageData(0,0,w,h),D=d.data,ink=SP.ink,r=parseInt(ink.slice(1,3),16),g=parseInt(ink.slice(3,5),16),b=parseInt(ink.slice(5,7),16);
  for(let i=0;i<D.length;i+=4){const L=.299*D[i]+.587*D[i+1]+.114*D[i+2],a=L>=225?0:L<=110?1:(225-L)/115;D[i]=r;D[i+1]=g;D[i+2]=b;D[i+3]=Math.round(255*a*D[i+3]/255)}
  x.putImageData(d,0,0);SP.imgc=c;
}
function sigCrop(src){
  const w=src.width,h=src.height,d=src.getContext("2d").getImageData(0,0,w,h).data;let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[(y*w+x)*4+3]>10){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(x1<0)return null;
  const pad=Math.round(Math.max(x1-x0,y1-y0)*.04)+2;x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(w-1,x1+pad);y1=Math.min(h-1,y1+pad);
  const c=document.createElement("canvas");c.width=x1-x0+1;c.height=y1-y0+1;c.getContext("2d").drawImage(src,x0,y0,c.width,c.height,0,0,c.width,c.height);return c;
}
function openSp(){
  Object.assign(SP,{mode:"draw",strokes:[],src:null,imgc:null,cur:null});$("#spT").value="";$("#spFn").textContent="";
  spMode("draw");$("#sp").classList.remove("hide");
}
function closeSp(){$("#sp").classList.add("hide")}
function spMode(m){
  SP.mode=m;
  document.querySelectorAll("#sp [data-m]").forEach(b=>b.classList.toggle("on",b.dataset.m===m));
  $("#sdraw").classList.toggle("hide",m!=="draw");$("#stype").classList.toggle("hide",m!=="type");$("#simg").classList.toggle("hide",m!=="img");
  spc().style.cursor=m==="draw"?"crosshair":"default";
  if(m==="type")document.fonts.load('700 100px "Caveat"').then(spDraw).catch(()=>{});
  spDraw();
}
$("#sp").addEventListener("click",e=>{
  if(e.target===$("#sp"))return closeSp();
  const b=e.target.closest("[data-m],[data-f],[data-i]");if(!b)return;
  if(b.dataset.m)spMode(b.dataset.m);
  else if(b.dataset.f){SP.font=b.dataset.f;document.querySelectorAll("#sp [data-f]").forEach(x=>x.classList.toggle("on",x===b));spDraw()}
  else{SP.ink=b.dataset.i;document.querySelectorAll("#sp [data-i]").forEach(x=>x.classList.toggle("on",x===b));spProc();spDraw()}
});
spc().addEventListener("pointerdown",e=>{if(SP.mode!=="draw")return;e.preventDefault();spc().setPointerCapture(e.pointerId);SP.cur={pts:[spPt(e)],w:+$("#spW").value*1.6};SP.strokes.push(SP.cur);spDraw()});
spc().addEventListener("pointermove",e=>{if(!SP.cur)return;SP.cur.pts.push(spPt(e));spDraw()});
["pointerup","pointercancel"].forEach(t=>spc().addEventListener(t,()=>{SP.cur=null}));
$("#spT").addEventListener("input",spDraw);
$("#spUndo").onclick=()=>{SP.strokes.pop();spDraw()};
$("#spClr").onclick=()=>{SP.strokes=[];spDraw()};
$("#spPick").onclick=()=>$("#spFile").click();
$("#spFile").onchange=e=>{
  const f=e.target.files[0];e.target.value="";if(!f)return;
  const u=URL.createObjectURL(f),im=new Image();
  im.onload=()=>{if(!im.naturalWidth){toast("Immagine non leggibile");return}const c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext("2d").drawImage(im,0,0);SP.src=c;$("#spFn").textContent=f.name;spProc();spDraw();URL.revokeObjectURL(u)};
  im.onerror=()=>{toast("Immagine non leggibile");URL.revokeObjectURL(u)};im.src=u;
};
$("#spx").onclick=closeSp;$("#spNo").onclick=closeSp;
$("#spSave").onclick=()=>{
  const src=SP.mode==="img"?SP.imgc:spc(),c=src&&sigCrop(src);
  if(!c){toast("Prima crea la firma");return}
  SIG.list.push({id:"s"+Date.now().toString(36),cv:c,ar:c.width/c.height,url:c.toDataURL("image/png")});
  const ok=sigPersist();renderSigs();closeSp();if(ok)toast(AS.on?"Firma salvata ✦":"Firma pronta. In modalità anonima non viene salvata: sparisce quando chiudi");
};
$("#sigNew").onclick=openSp;$("#plNew").onclick=openSp;
$("#sigl").addEventListener("click",e=>{
  const d=e.target.closest("[data-del]");if(!d)return;
  guard("Elimina la firma salvata e rimuovila da tutte le pagine dove l’hai posizionata",()=>{
    SIG.list=SIG.list.filter(s=>s.id!==d.dataset.del);SIG.items=SIG.items.filter(i=>i.sid!==d.dataset.del);
    sigPersist();renderSigs();render();
  });
});
/* --- posizionamento su anteprima --- */
function openPl(){
  if(!SIG.list.length){toast("Crea prima una firma");return}
  if(!pages.length){toast("Aggiungi prima un PDF");return}
  const f=pages.findIndex(p=>sigHit(p));SIG.cur=f>=0?f:pages.length-1;SIG.sel=null;
  editStart();$("#pl").classList.remove("hide");plPage();
}
function closePl(){plTok++;editEnd();$("#pl").classList.add("hide");renderSigs();render()}
async function plPage(){
  const tok=++plTok,p=pages[SIG.cur];if(!p)return;
  if(plTask){try{plTask.cancel()}catch(e){}plTask=null}
  $("#plNum").textContent=`Pagina ${SIG.cur+1} di ${pages.length}`;
  const cv=$("#plcv"),dpr=Math.min(2,devicePixelRatio||1),cw=$("#plwrap").clientWidth||360;
  let vw=595,vh=842,pg=null;
  try{
    if(!p.blank&&sources[p.src].doc){pg=await sources[p.src].doc.getPage(p.n);const v=pg.getViewport({scale:1,rotation:(pg.rotate+p.rot)%360});vw=v.width;vh=v.height}
    else if(p.blank){const z=blankSize(pages.indexOf(p));vw=p.rot%180?z[1]:z[0];vh=p.rot%180?z[0]:z[1]}
    else if(p.rot%180){vw=842;vh=595}
  }catch(e){pg=null}
  if(tok!==plTok)return;
  plAR=vh/vw;const sc=cw*dpr/vw;cv.width=Math.round(vw*sc);cv.height=Math.round(vh*sc);
  const x=cv.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,cv.width,cv.height);
  plDraw();
  if(pg){try{plTask=pg.render({canvasContext:x,viewport:pg.getViewport({scale:sc,rotation:(pg.rotate+p.rot)%360})});await plTask.promise}catch(e){}}
}
let plAR=1.41;   /* altezza/larghezza della pagina mostrata */
/* larghezza della firma in % della pagina mostrata: se la pagina è girata di lato, w si riferisce all'altra misura */
const plWidth=(it,q)=>it.w*(q%2?plAR:1)*100+"%";
function plDraw(){
  const ov=$("#plov"),p=pages[SIG.cur];ov.innerHTML="";if(!p)return;
  for(const it of SIG.items.filter(i=>i.pid===p.id)){
    const sg=SIG.list.find(s=>s.id===it.sid);if(!sg)continue;
    const d=document.createElement("div");d.className="sgi"+(SIG.sel===it.id?" sel":"");d.dataset.id=it.id;
    const q=turns(it,p),[x,y]=toView(it.cx,it.cy,q);
    d.style.cssText=`left:${x*100}%;top:${y*100}%;width:${plWidth(it,q)};transform:translate(-50%,-50%) rotate(${q*90}deg)`;
    d.innerHTML=`<img src="${sg.url}" alt="Firma" draggable="false"><button class="sgx" aria-label="Rimuovi">✕</button><span class="sgr"></span>`;
    ov.appendChild(d);
  }
  selSig(SIG.sel&&SIG.items.some(i=>i.id===SIG.sel)?SIG.sel:null);
}
function selSig(id){SIG.sel=id;document.querySelectorAll("#plov .sgi").forEach(x=>x.classList.toggle("sel",x.dataset.id===id));$("#plcopy").classList.toggle("hide",!id)}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
$("#plov").addEventListener("pointerdown",e=>{
  const d=e.target.closest(".sgi");
  if(!d){selSig(null);return}
  if(e.target.closest(".sgx"))return;
  const it=SIG.items.find(i=>i.id===d.dataset.id);if(!it)return;
  selSig(it.id);const r=$("#plov").getBoundingClientRect(),q=turns(it,pages[SIG.cur]),[vx,vy]=toView(it.cx,it.cy,q);
  plDrag={it,d,r,q,vx,vy,rs:!!e.target.closest(".sgr"),ox:(e.clientX-r.left)/r.width-vx,oy:(e.clientY-r.top)/r.height-vy};
  d.setPointerCapture(e.pointerId);e.preventDefault();
});
$("#plov").addEventListener("pointermove",e=>{
  if(!plDrag)return;const{it,d,r,q}=plDrag,x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  if(plDrag.rs){it.w=clamp(2*Math.abs(q%2?y-plDrag.vy:x-plDrag.vx),.06,.95);d.style.width=plWidth(it,q)}
  else{const nx=clamp(x-plDrag.ox,0,1),ny=clamp(y-plDrag.oy,0,1);[it.cx,it.cy]=fromView(nx,ny,q);d.style.left=nx*100+"%";d.style.top=ny*100+"%"}
});
["pointerup","pointercancel"].forEach(t=>$("#plov").addEventListener(t,()=>{plDrag=null}));
$("#plov").addEventListener("click",e=>{
  const b=e.target.closest(".sgx");if(!b)return;
  const id=b.closest(".sgi").dataset.id;
  guard(`Rimuovi la firma dalla pagina ${SIG.cur+1}`,()=>{SIG.items=SIG.items.filter(i=>i.id!==id);SIG.sel=null;plDraw()});
});
$("#plsig").addEventListener("click",e=>{
  const b=e.target.closest("[data-sid]");if(!b)return;const p=pages[SIG.cur];if(!p)return;
  const n=SIG.items.filter(i=>i.pid===p.id).length,id="i"+(++uid);
  SIG.items.push({id,sid:b.dataset.sid,pid:p.id,o:p.rot,cx:clamp(.7-n*.03,.2,.8),cy:clamp(.86-n*.05,.15,.9),w:.3});
  SIG.sel=id;plDraw();
});
$("#plCp").onclick=()=>{
  const it=SIG.items.find(i=>i.id===SIG.sel);if(!it)return;
  const tg=[...rangeSet($("#plRg").value,pages.length)].filter(i=>pages[i]&&pages[i].id!==it.pid);
  if(!tg.length){toast("Scrivi le pagine, per esempio: tutte, 2-4, ultima");return}
  guard(`Copia la firma sulle pagine: ${tg.map(i=>i+1).join(", ")}`,()=>{
    for(const i of tg){const pid=pages[i].id;if(!SIG.items.some(x=>x.pid===pid&&x.sid===it.sid&&Math.abs(x.cx-it.cx)<.02&&Math.abs(x.cy-it.cy)<.02))SIG.items.push({id:"i"+(++uid),sid:it.sid,pid,o:(pages[i].rot-turns(it,pages[SIG.cur])*90+360)%360,cx:it.cx,cy:it.cy,w:it.w})}
    toast(`Firma copiata su ${tg.length} pagin${tg.length===1?"a":"e"}`);
  });
};
$("#plPrev").onclick=()=>{if(SIG.cur>0){SIG.cur--;SIG.sel=null;plPage()}};
$("#plNext").onclick=()=>{if(SIG.cur<pages.length-1){SIG.cur++;SIG.sel=null;plPage()}};
$("#plx").onclick=closePl;
$("#pl").onclick=e=>{if(e.target===$("#pl"))closePl()};
$("#sigPlace").onclick=openPl;
let plRz;window.addEventListener("resize",()=>{if(!$("#pl").classList.contains("hide")){clearTimeout(plRz);plRz=setTimeout(plPage,250)}});
sigLoad();renderSigs();
applyS();
asUi();asCheck();
