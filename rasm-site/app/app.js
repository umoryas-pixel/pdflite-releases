const {PDFDocument,PDFName,PDFNumber,PDFRawStream,degrees,StandardFonts,rgb}=PDFLib;
const T=window.__TAURI__,$=s=>document.querySelector(s);
/* Phones and tablets (the Android app and the web app on a phone): no mouse, no keyboard
   shortcuts, no drag and drop. The same UI adapts through the .touch class (app.css). */
const TOUCH=matchMedia('(pointer:coarse)').matches&&!matchMedia('(pointer:fine)').matches;
/* Bytes sent to the app with a command. On Android Tauri cannot read request bodies, so bytes
   travel inside a message: as base64 text (src-tauri body_bytes decodes it). Elsewhere as they are. */
const ANDROID=/Android/i.test(navigator.userAgent);
/* Heavier review tools (drawing comparison, Excel export) are kept to the Windows app */
const WINDOWS=(!!T&&!ANDROID)||window.__RASM_WINDOWS__===true;
async function rawBody(b){if(!ANDROID||b==null||typeof b==='string')return b;
  const u=b instanceof Uint8Array?b:new Uint8Array(b.buffer||b,b.byteOffset||0,b.byteLength);
  const url=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error||Error('Could not read the file data'));r.readAsDataURL(new Blob([u]))});
  return url.slice(url.indexOf(',')+1)}
if(TOUCH){document.documentElement.classList.add('touch');const d=document.querySelector('#eOpen b');if(d)d.textContent='Tap to open a PDF'}
/* options carry headers (file key, password) for commands that take bytes */
const inv=async(c,a,o)=>T.core.invoke(c,ANDROID&&(a instanceof Uint8Array||a instanceof ArrayBuffer)?await rawBody(a):a,o);
const base=p=>p.split(/[\\/]/).pop();
const isPdf=n=>/\.pdf$/i.test(n);
const kb=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB';
let toastT;function toast(m,ms,act){const t=$('#toast');clearTimeout(toastT);if(!m){t.hidden=true;return}t.textContent=m;if(act){const b=document.createElement('button');b.textContent=act.label;b.onclick=()=>{t.hidden=true;act.fn()};t.append(' ',b)}t.hidden=false;if(ms!==0)toastT=setTimeout(()=>t.hidden=true,ms||2500)}

/* ---------- viewer ---------- */
const V={ann:[],undo:[],nid:1,tool:'select',color:'#e11d48',sz:1,lw:2,mw:1.6,op:null,draft:null,pending:null,selId:null,cal:{def:null,pages:{}},src:null,calDraft:null,dirty:false,doc:null,native:false,sizes:null,base:null,scale:1,fit:true,io:null,tio:null,tasks:new Map(),cache:new Map(),sel:null,hits:[],hi:-1,cur:1,raf:0};
/* IA-01: every change bumps a revision, so a save knows whether it covers what is on screen */
{let d=false;V.rev=0;Object.defineProperty(V,'dirty',{get(){return d},set(x){if(x)V.rev++;d=!!x},enumerable:true})}
let pjReady=false;
/* Every pdf.js document is opened through pj().getDocument so these safety options always apply:
   no eval/new Function for fonts (CVE-2024-4367 class of bugs), no XFA forms, no PDF scripting. */
const PJ_SAFE={isEvalSupported:false,enableXfa:false,enableScripting:false,wasmUrl:new URL('pdfjs/',location.href).href};
/* pdf.js (about 1.9 MB with its worker) is only loaded the first time something needs it:
   the native PDFium engine draws pages in the desktop app, so most sessions never load it. */
function pjLoad(){if(!pjReady)pjReady=import('./pdfjs/pdf.min.mjs').then(()=>{pdfjsLib.GlobalWorkerOptions.workerSrc=new URL('pdfjs/pdf.worker.min.mjs',location.href).href;return pdfjsLib});return pjReady}
function pj(){return {getDocument:src=>({promise:pjLoad().then(async L=>{
  const task=L.getDocument(Object.assign({},src,PJ_SAFE));
  try{return await task.promise}catch(e){try{await task.destroy()}catch(_){}throw e}
})})}}
// PDF.js accepts an explicitly owned worker. Only viewer documents share it; their
// loading tasks and render jobs remain separate. Other tools keep their own lifetimes.
let viewerWorker=null;
async function prepareViewerWorker(){
  if(T||viewerWorker&&!viewerWorker.destroyed)return;
  const L=await pjLoad();
  if(L.PDFWorker&&(!viewerWorker||viewerWorker.destroyed))viewerWorker=new L.PDFWorker();
}
async function loadViewerPdf(data,pwd){
  await prepareViewerWorker();
  return pj().getDocument({data,password:pwd||undefined,worker:viewerWorker||undefined}).promise;
}
function retireViewerWorker(pending){
  const w=viewerWorker;viewerWorker=null;
  if(w)Promise.allSettled(pending).then(()=>w.destroy()).catch(()=>{});
}
const pages=()=>$('#viewer').children;const c0=v=>v.children.length;
/* raw page pixels from the engine: width, height (u32 LE), then RGBA */
function rawBitmap(buf){const dv=new DataView(buf),w=dv.getUint32(0,true),h=dv.getUint32(4,true);return createImageBitmap(new ImageData(new Uint8ClampedArray(buf,8,w*h*4),w,h))}
const pageH=n=>V.sizes?V.sizes[n-1][1]:V.base.height;

function askPwd(){
  return new Promise(res=>{
    const d=$('#dPwd'),inp=$('#pIn');inp.value='';
    const fin=v=>{d.close();res(v)};
    $('#pOk').onclick=()=>fin(inp.value);
    $('#pCancel').onclick=$('#pX').onclick=()=>fin(null);
    inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();fin(inp.value)}else if(e.key==='Escape'){e.preventDefault();fin(null)}};
    d.showModal();inp.focus();
  });
}
/* ---------- trial + license ----------
   No price lives in the app: the Buy button opens BUY_URL, so you can change price, plan or payment provider
   on that page without shipping a new build. Keys are signed offline with license-tool.mjs. */
/* Managed policy from the IT department (registry or %ProgramData%\\Rasm\\policy.json), set by
   the desktop app before this page runs. Updates and network are also enforced in Rust; here
   it hides what the policy turns off. See docs/enterprise. */
const STORE_BUILD=!!(T&&window.__RASM_STORE__===true);
const POL=Object.assign({managed:false,updates:true,network:true,hidePurchase:false,licenseKey:null},window.RASM_POLICY||{});
const FIRST_RUN=!localStorage.pl_t;
const LIC={
  TRIAL_DAYS:60,
  BUY_URL:'https://rasm.omarlabs.net/',
  /* payment server: gives the app its license after payment. Empty while payments are off (audit
     F-01/F-04/F-11): no network call is made, Buy is hidden and the trial ends in read-only mode.
     To turn payments on, set it to the validated https server AND add that host to connect-src in
     index.html and tauri.conf.json. */
  API:'',
  EXT_PUB:'zbk/4Vpvc1QVnW+aBZMZ4N6T7SfdEpIpuUvIR0uWzm4=',                  // trial extension codes (scripts/trial-code.mjs)
  PUB:'FLUiLSkTNXzlFIy8tOumI0faqtHZ+DJXFTK2d0ot8Ms=',                           // licence signing key (Dec 12 2026); private half is the worker's LICENSE_SECRET_KEY
  PUB_PREV:'2AHNoHrv57BP0gmUIzMfIvb1oUnv+ZY21l3Ydb8Rtr0='                        // earlier key (Nov 2026): keys it signed keep working
};
const DAY=864e5,fnv=x=>{let h=2166136261;for(let i=0;i<x.length;i++){h^=x.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(36)};
const b64b=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-x.length%4)%4)),c=>c.charCodeAt(0));
function licNow(){ // effective time never goes backwards, so turning the clock back does not extend the trial
  const n=Date.now();let t0=0,seen=0;
  try{const raw=localStorage.pl_t;if(raw){const[a,b,c]=atob(raw).split('.');if(fnv(a+'.'+b+'|pdfl')!==c)return{now:n,t0:n-(LIC.TRIAL_DAYS+1)*DAY};t0=+a;seen=+b}}catch(e){return{now:n,t0:n-(LIC.TRIAL_DAYS+1)*DAY}}
  if(!t0){t0=n;seen=n}
  const now=Math.max(n,seen);try{localStorage.pl_t=btoa(t0+'.'+now+'.'+fnv(t0+'.'+now+'|pdfl'))}catch(e){}
  return{now,t0}}
function licParse(key){
  try{
    if(!LIC.PUB||!window.nacl)return{err:'Licensing is not configured in this build.'};
    const k=String(key||'').replace(/\s+/g,''),v2=/^RASM2-/.test(k);if(!v2&&!/^PDFL-/.test(k))return{err:'That does not look like a Rasm license key.'};
    const[a,b]=k.slice(v2?6:5).split('.');if(!a||!b)return{err:'That key is incomplete. Copy the whole key.'};
    const m=b64b(a),sg=b64b(b);if(![LIC.PUB,LIC.PUB_PREV].some(pk=>pk&&nacl.sign.detached.verify(m,sg,Uint8Array.from(atob(pk),c=>c.charCodeAt(0)))))return{err:'This license key is not valid.'};
    const o=JSON.parse(new TextDecoder().decode(m));
    /* v2 entitlement (brief B-01): signed by the payment server for one device; plan, kind
       (subscription / perpetual), last usable day x (0 = no end), included updates until u */
    if(v2){if(o.v!==2||!o.i)return{err:'This license key is not valid.'};if(o.d&&o.d!==devId())return{err:'This license belongs to another computer. Use "Sign in with email" to move it here.'};
      return{email:o.e,exp:+o.x||0,v:2,plan:o.p,kind:o.k,status:o.st,seats:o.s,org:o.o||'',upd:+o.u||0,ent:o.i,cancel:!!o.c,iat:+o.iat||0}}
    return{email:o.e,exp:+o.x||0,v:1,kind:'perpetual'}
  }catch(e){return{err:'This license key is not valid.'}}}
const dayStr=d=>new Date(d*DAY).toISOString().slice(0,10);
/* 1.0.6: trial extension codes, RASMX-<payload>.<signature>, made by the owner with
   scripts/trial-code.mjs. Each adds n days from the day it is entered (or from the end of the
   trial, if later), works once on a computer, and only until its last day b (and on device d if set). */
function extGet(){try{const r=localStorage.pl_x;if(!r)return{ids:[],until:0};const[a,c]=r.split('~');if(fnv(a+'|plx')!==c)return{ids:[],until:0};const o=JSON.parse(atob(a));return{ids:o.ids||[],until:+o.until||0}}catch(e){return{ids:[],until:0}}}
function extSet(o){const a=btoa(JSON.stringify(o));localStorage.pl_x=a+'~'+fnv(a+'|plx')}
function extParse(key){
  try{const k=String(key||'').replace(/\s+/g,'');if(!/^RASMX-/.test(k)||!window.nacl||!LIC.EXT_PUB)return{err:'This extension code is not valid.'};
    const[a,b]=k.slice(6).split('.');if(!a||!b)return{err:'That code is incomplete. Copy the whole code.'};
    const m=b64b(a);if(!nacl.sign.detached.verify(m,b64b(b),Uint8Array.from(atob(LIC.EXT_PUB),c=>c.charCodeAt(0))))return{err:'This extension code is not valid.'};
    const o=JSON.parse(new TextDecoder().decode(m));if(o.v!==1||!(o.n>=1)||!o.i)return{err:'This extension code is not valid.'};
    return{days:o.n|0,id:String(o.i),by:+o.b||0,dev:o.d||''}}catch(e){return{err:'This extension code is not valid.'}}}
function extApply(key){
  const p=extParse(key);if(p.err)return p;const x=extGet(),t=licNow(),today=Math.floor(t.now/DAY);
  if(x.ids.includes(p.id))return{err:'This code was already used on this computer.'};
  if(p.by&&today>p.by)return{err:'This code can no longer be used.'};
  if(p.dev&&p.dev!==devId())return{err:'This code is for another computer.'};
  const from=Math.max(t.now,x.until,t.t0+LIC.TRIAL_DAYS*DAY);x.until=from+p.days*DAY;x.ids.push(p.id);extSet(x);licUI();return{days:p.days}}
function licStatus(){
  const t=licNow(),days=Math.max(0,Math.ceil(LIC.TRIAL_DAYS-(t.now-t.t0)/DAY)),key=localStorage.pl_k,p=key?licParse(key):null;
  if(p&&!p.err){if(!p.exp||Math.floor(t.now/DAY)<=p.exp)return{state:'licensed',email:p.email,exp:p.exp};return{state:'expired',lapsed:true,exp:p.exp,days}}
  const xd=Math.max(0,Math.ceil((extGet().until-t.now)/DAY)),dd=Math.max(days,xd);
  return{state:dd>0?'trial':'expired',days:dd}}
/* licLocked = the trial (or a licence) has ended: Rasm stays a full PDF reader (open, read,
   navigate, search, copy text, print, compare) and only changes to documents are refused, each
   with one clear message (roBlock). Work is never lost: recovery drafts are still offered and
   unsaved changes can still be saved from the licence window ("Save my work first"). */
let licLocked=false,licShown=false;
/* payments are on only with a real https payment server and buy page (no placeholders) */
const payOn=()=>!!(POL.network&&!POL.hidePurchase&&/^https:\/\/[^/]/.test(LIC.API)&&!/YOUR-|example\./i.test(LIC.API)&&/^https:\/\/[^/]/.test(LIC.BUY_URL)&&!/YOUR-/i.test(LIC.BUY_URL));
const RO_MSG='Your trial has ended. You can still open, read and print PDFs.';
let roT=0;
function roBlock(){if(!licLocked)return false;const n=Date.now();if(n-roT>1500){roT=n;toast(RO_MSG,5000)}return true}
/* saving is a change too; unsaved changes made before the end are kept through "Save my work first" */
function roSave(){if(!roBlock())return false;if(V.doc&&V.dirty){licUI();const d=$('#dLic');if(!d.open)d.showModal()}return true}
/* The trial start is also kept by the desktop app in two small files outside the WebView's
   storage, so clearing browsing data or reinstalling does not start a new trial. */
async function trialSync(){if(!T)return;try{
  const raw=localStorage.pl_t;let t0=0,seen=0;if(raw){const[a,b]=atob(raw).split('.');t0=+a;seen=+b}
  const start=await inv('trial_start',{seen:t0||null});
  if(start&&(!t0||start<t0)){const now=Math.max(Date.now(),seen||0);localStorage.pl_t=btoa(start+'.'+now+'.'+fnv(start+'.'+now+'|pdfl'));licUI()}
}catch(e){}}
setTimeout(trialSync,0);
function licUI(){
  const s=licStatus(),dlg=$('#dLic'),chip=$('#bLic'),was=licLocked,pay=payOn();licLocked=s.state==='expired';
  document.body.classList.toggle('lic-ro',licLocked);
  chip.hidden=false;chip.classList.toggle('warn',licLocked||(s.state==='trial'&&s.days<=7));
  chip.textContent=s.state==='licensed'?'Pro':licLocked?(s.lapsed?'License expired':'Trial ended'):'Trial · '+s.days+(s.days===1?' day':' days')+' left';
  $('#lTitle').textContent=s.state==='licensed'?'License':s.state==='trial'?'Free trial':s.lapsed?'License expired':'Trial ended';
  $('#lMsg').textContent=s.state==='licensed'?'Licensed to '+s.email+' · '+(s.exp?'valid until '+dayStr(s.exp):'lifetime license')+'.'
    :s.state==='trial'?s.days+(s.days===1?' day':' days')+(pay?' left in your free trial. Pay once and Rasm activates itself. No key to type.':' left in your free trial.')
    :s.lapsed?'Your license expired on '+dayStr(s.exp)+'. You can still open, read and print PDFs. Renew it, then paste the new key below.'
    :RO_MSG+(pay?' Buy a license to edit again: Rasm activates itself after payment.':' If you have a license key, paste it below.');
  if(STORE_BUILD)$('#lBuy').textContent=document.documentElement.lang==='ar'?'شراء ترخيص عبر Paddle':'Buy a license via Paddle';
  const lic=s.state==='licensed';$('#lForm').hidden=lic;$('#lAct').hidden=lic;$('#lBuy').hidden=lic||!pay;$('#lOff').hidden=!lic||!!POL.licenseKey;$('#lX').hidden=false;
  /* shown once when the trial ends (at start or while working), never forced: it always closes */
  if(licLocked&&!was&&!licShown&&!dlg.open){licShown=true;dlg.showModal()}}
function devId(){let d=localStorage.pl_dev;if(!/^[a-z2-7]{20,}$/.test(d||'')){const a=crypto.getRandomValues(new Uint8Array(16)),A='abcdefghijklmnopqrstuvwxyz234567';d='';for(const x of a)d+=A[x&31]+A[(x>>3)&31];localStorage.pl_dev=d=d.slice(0,26)}return d}
/* Pay -> the app activates itself: it asks the payment server whether this installation has paid */
let actTimer=0,actTries=0,activationPending=false;
function licAccept(key){const p=licParse(key);if(p.err||(p.exp&&Math.floor(licNow().now/DAY)>p.exp))return false;localStorage.pl_k=key.replace(/\s+/g,'');localStorage.removeItem('pl_wait');stopWait();licUI();$('#dLic').open&&$('#dLic').close();toast('License activated. Thank you!',5000);return true}
async function licCheck(){
  if(!payOn()||licStatus().state==='licensed')return false;
  if(activationPending)return false;
  activationPending=true;
  try{
    /* v2 first (signed entitlement for this device), then the v1 key service */
    try{const r=await fetch(LIC.API+'/api/v2/entitlement?device='+devId()+(localStorage.pl_ck?'&checkout='+encodeURIComponent(localStorage.pl_ck):''),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(r.ok){const j=await r.json();if(j&&j.token&&licAccept(j.token))return true}}catch(e){}
    const r=await fetch(LIC.API+'/api/activate?device='+devId(),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)return false;const j=await r.json();return !!(j&&j.key&&licAccept(j.key))}catch(e){return false}finally{activationPending=false}}
function stopWait(){clearInterval(actTimer);actTimer=0;const w=$('#lWait');if(w)w.hidden=true}
function startWait(){localStorage.pl_wait=Date.now();actTries=0;clearInterval(actTimer);const w=$('#lWait');if(w)w.hidden=false;
  actTimer=setInterval(async()=>{if(++actTries>450||await licCheck())stopWait()},4000)}
async function licBuy(){
  const base=LIC.BUY_URL,e=$('#lErr');if(!payOn()&&!POL.hidePurchase&&POL.network){e.textContent='The buy link is not set up yet.';return}
  if(POL.hidePurchase||!POL.network){e.textContent=LANG==='ar'?'تتولى جهة عملك تراخيص هذا الحاسوب.':'Licenses for this computer are managed by your organization.';return}
  if(!/^https:\/\//.test(base)||/YOUR-SITE/.test(base)){e.textContent='The buy link is not set up yet.';return}
  if(STORE_BUILD){
    const ar=LANG==='ar';
    const action=await askChoice(ar?'الدفع عبر Paddle':'Payment provider: Paddle',
      ar?'سيُفتح المتصفح لاختيار الخطة ومراجعة السعر وتأكيد الشراء عبر Paddle. لن تُخصم أي مبالغ الآن.':'Choose a plan, review the price and confirm your purchase with Paddle in your browser. Continuing here does not charge you.',
      [{label:ar?'إلغاء':'Cancel',v:'cancel'},{label:ar?'متابعة إلى Paddle':'Continue to Paddle',v:'go',pri:true}]);
    if(action!=='go')return;
  }
  const u=base+'?d='+devId()+(STORE_BUILD?'&channel=store':'')+'#buy';e.textContent='';startWait();
  if(!T){const link=document.createElement('a');link.href=u;link.target='_blank';link.rel='noopener noreferrer';link.textContent=LANG==='ar'?'فتح صفحة الدفع':'Open checkout';e.replaceChildren(link);link.click();return}
  try{if(T.opener&&T.opener.openUrl){await T.opener.openUrl(u);return}}catch(x){}
  try{await navigator.clipboard.writeText(u);e.style.color='';e.textContent='Link copied. Paste it into your browser to buy: '+u}catch(x){e.textContent='Open this link to buy: '+u}}
$('#bLic').onclick=()=>{licUI();if(!$('#dLic').open)$('#dLic').showModal()};
$('#lX').onclick=()=>$('#dLic').close();
/* the licence window always closes (Escape, ✕): an ended trial leaves Rasm a reader, not locked */
$('#lBuy').onclick=licBuy;
$('#lAct').onclick=()=>{const e=$('#lErr');e.style.color='#dc2626';const k=$('#lKey').value;
  if(/^\s*RASM(-[A-Za-z0-9]{5}){4}\s*$/i.test(k)){orgRedeem(k.trim().toUpperCase(),true);return}
  if(/^\s*RASMX-/.test(k)){const r=extApply(k);if(r.err){e.textContent=r.err;return}e.style.color='';e.textContent=LANG==='ar'?'مُدّدت التجربة '+r.days+' يومًا.':'Trial extended by '+r.days+' days.';$('#lKey').value='';return}
  const p=licParse(k);
  if(p.err){e.textContent=p.err;return}
  if(p.exp&&Math.floor(licNow().now/DAY)>p.exp){e.textContent='This license key has expired.';return}
  e.textContent='';$('#lKey').value='';licAccept(k)};
$('#lOff').onclick=()=>{localStorage.removeItem('pl_k');licUI()};
/* Rasm Business: one company code (RASM-XXXXX-XXXXX-XXXXX-XXXXX) for every seat. Pasted by an
   employee, or set by IT in the LicenseKey policy: the payment server gives this computer a seat
   and a signed licence for it (RASM2-), checked offline from then on. */
async function orgRedeem(code,ui){
  const e=$('#lErr'),api=POL.network&&/^https:\/\/[^/]/.test(LIC.API)?LIC.API:'',bad=m=>{if(ui){e.style.color='#dc2626';e.textContent=m}return false};
  if(!api)return bad('Company codes need the internet. Ask your IT department for an offline key.');
  if(ui){e.style.color='';e.textContent='Activating…'}
  try{const r=await fetch(api+'/api/v2/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,device:devId()}),cache:'no-store',signal:AbortSignal.timeout(15000)});
    const j=await r.json().catch(()=>({}));
    if(r.ok&&j.token&&licAccept(j.token)){if(ui){$('#lKey').value='';e.textContent=''}return true}
    return bad(r.status===409?'All seats of your company license are in use. Ask your administrator to free one.':r.status===404?'This company code is not valid.':r.status===410?'Your company license is not active. Ask your administrator.':'Could not activate. Check the internet and try again.');
  }catch(x){return bad('Could not activate. Check the internet and try again.')}}
/* a license key installed by the IT department for every user of the machine */
if(POL.licenseKey&&/^\s*RASM(-[A-Za-z0-9]{5}){4}\s*$/i.test(POL.licenseKey)&&licStatus().state!=='licensed')setTimeout(()=>orgRedeem(POL.licenseKey.trim().toUpperCase(),false),1500);
else if(POL.licenseKey&&licStatus().state!=='licensed'){const p=licParse(POL.licenseKey);if(!p.err&&!(p.exp&&Math.floor(licNow().now/DAY)>p.exp))try{localStorage.pl_k=POL.licenseKey}catch(e){}}
licUI();setInterval(licUI,6e5);addEventListener('focus',licUI);
setTimeout(()=>{if(licStatus().state!=='licensed'){if(localStorage.pl_dev)licCheck();if(+localStorage.pl_wait>Date.now()-864e5&&!actTimer)startWait()}},4000);
addEventListener('focus',()=>{if(+localStorage.pl_wait>Date.now()-864e5&&licStatus().state!=='licensed')licCheck()});
const NEWS={
  '1.0.23':['Selected text and search matches stay visible after zooming, resizing the window or changing the view.','Arabic text is copied with its letters in the right order in more files.','Selecting, copying, highlighting and finding text now land exactly on the words of turned and cropped pages, such as drawing sheets.','Dragging over a page that has no text says so and offers to read it (OCR).'],
  '1.0.22':['Safer saving: if the open file is replaced on disk, your marks and page changes always go with the version you see.','Menus fit small windows, and ready-made stamps print in the language shown in the menu.'],
  '1.0.21':['Going back to an open file works even if the file was deleted meanwhile, such as an e-mail attachment.','With many files open, the tab on screen and the buttons beside the tabs stay in view.'],
  '1.0.20':['Each open file can have its own window again: press the button beside the tabs, right-click a tab, or drag the tab out.'],
  '1.0.19':['Compare: drawings are sharp at every zoom. Each sheet is drawn for the pixels of your screen, so thin lines and small text no longer fade or vanish, also in Overlay and Difference.','Difference now also finds changes in light grey lines, and a large drawing appears while it is being drawn.'],
  '1.0.18':['Compare: turning the Guide button off now takes the guide off the drawings. Turned on again, it is where you left it.'],
  '1.0.17':['Shapes: choose the line thickness from samples in the strip or with a right click on the shape; − and + make it thinner or thicker.','A shape just drawn can be resized at once from the squares and circles around it, also in the comparison. Pens and polygons can be resized too.','Undo and Redo are always in view at the top, beside Save.'],
  '1.0.16':['Compare: comments can be drawn on the Original as well as the Revised. Each goes to its own file, and Undo works across both.'],
  '1.0.15':['Comment while comparing: a cloud, text, a comment with an arrow or a highlight, drawn on the Revised. It is added to that file in its tab, with Undo, and saved only when you save.','Compare shows the comments of both files, also those not saved yet, with a button to hide them.','Rulers around the page, if you want them: the ruler button at the bottom turns them on, in mm, cm, inches, points or the scale of the drawing.'],
  '1.0.14':['Smoother to use: zoom with the buttons or Ctrl and the wheel glides instead of jumping, also in very long files, and the middle of the view or the spot under the pointer stays in place.','Next page, Page Down and the arrow keys glide; a far page still shows at once. In single page view one scroll turns one page.','Menus, windows and the side panel appear softly, and buttons answer the press.'],
  '1.0.13':['Compare starts from the files open in Rasm: two open files are compared at once, and each drawing is chosen from a list of the open files.'],
  '1.0.12':['Compare: choose either drawing from the files already open in Rasm.','Compare: full screen, one drawing shown alone and larger, zoom levels, page buttons, and double click to zoom in at a point.',
    'Cloud shape for revisions, and any shape can be turned into another: rectangle, cloud, circle, polygon; line and arrow.','Right-click offers what fits the place: turn into, colour, fill, duplicate, copy and paste marks, front and back, text actions.','A floating toolbar no longer slips under the strip that names the tool.'],
  '1.0.11':['Turning pages is smoother: the page you stop on is drawn first, pages you flipped past are no longer drawn, a page you come back to shows at once, and a page can no longer stay white.'],
  '1.0.10':['The approved Rasm icon (the blue PDF document) is back on Windows: title bar, taskbar, Start menu, desktop shortcut and installer.'],
  '1.0.9':[
    'Files open with fewer repeated reads. Thumbnails load when you show them.',
    'Switching tabs restores your page, zoom and edits in one layout pass.',
    'The Rasm R logo now appears in the title bar, taskbar, Start menu, desktop shortcut and installer.',
    'Quick actions: press Ctrl+K or right-click a page for smart selection, pinned snips, page actions, search, reading and sharing.',
    'Read text from images and scanned PDFs, then copy it or save it as TXT. Visual and certificate signatures are now separate, with signature details.',
    'Save writes back to the same file after reopening a marked-up PDF or restoring a draft.',
    'Familiar PDF shortcuts: Ctrl+Shift+Plus or Minus turns the page, Ctrl+1 actual size, Ctrl+2 fit page, arrow keys change page, Ctrl+L full screen.'
  ],
  '1.0.8':[
    'Set a new drawing scale without losing the custom scales of other pages.',
    'Markup numbers stay with the markup when filtering. Excel and CSV include numeric length, area, perimeter and count columns.',
    'Text edits show only the revised wording in the markup list, clipboard and exports. The original is still in the PDF. Use Redact to remove sensitive text.',
    'The web app prepares the viewer and its tools together for offline use.'
  ],
  '1.0.7':['Edit lines of text on Windows, including Arabic. The original text remains in the PDF. Use Redact to remove sensitive text.'],
  '1.0.1':['Safer saving: Save, Save as, tools that write the open file and signing each work on the document they were started on, and never mark newer changes as saved.','Nothing is passed off as safe: a project library or recovery copy that could not be written stops closing and updating, with Retry.','Large CAD drawings open faster, and touchpad pinch zooms around the pointer.','Updates install over the previous version, with a short notice once instead of a long list.','A clearer workspace: tools grouped by name, one-click Polyline, Polygon and Pan, and a strip that says how to use the tool you picked. Your own toolbar layout is kept.'],'1.0.0':['Safer files: a file that cannot be opened or saved is reported plainly with Locate and Retry, never a false Saved, and closing asks Save, Don\'t save or Cancel.','Compare drawings: zoom, pan, sync, two-point alignment, a difference view, and the axis guide inside the comparison.','Drawing tools: polyline and polygon with fill and hatch, editable measurement points, black or white redaction.','Page views (single, continuous, two pages), an axis guide, direct save for tools, and a toolbar you can dock on any edge.','Project library for codes, specifications, contracts and drawings, kept per project, with your stamps.'],'0.11.0':['Lock after signing: your signature and markup become part of the page, and the document is sealed with a digital signature so nobody can change it unnoticed.','Signed PDFs open locked, showing who signed and whether the file is still exactly as signed.'],'0.10.0':['Merge: see every page, choose which pages of each file to use and where they go, then drag, turn or leave out pages.','Split, Rotate, Delete and more: click the pages you want instead of typing numbers.','New tools: Header and footer with Bates numbers (Arabic text too), and Remove hidden data before you share a PDF.','Compress, Watermark, Header and footer and Remove hidden data now take many files at once and save one ZIP.','Ctrl+K finds any tool. Tools remember your last options.','Copying text and text from scans now keep the right order.','For companies: settings IT can enforce, and a per-machine installer.'],'0.9.0':['My Library: your PDFs as books with covers, the page you stopped on, and which ones you have finished.','Compare two drawings to see what changed, measure perimeters, and export your markups and measurements to Excel.','Very large PDFs open faster: zoom, search, page edits and saving markup are done by the engine without loading the whole file.','A new update window shows the progress of the download and opens by itself when a newer version is out.','Safety fixes: saves that really save, Recent files survive splits, and markup can be recovered after a crash.'],'0.7.5':['Zoom now stays on the spot under your pointer instead of sliding away toward the edge of the page.'],'0.7.4':['Zooming with Ctrl+scroll no longer flashes or blanks the drawing: the old picture stays on screen until the sharp one is ready.'],'0.7.3':['Text selection and highlighting now follow the rows of tables and spreadsheets, and the selection stays aligned while you zoom.'],'0.7.2':['The new Rasm icon now shows everywhere: the app, the installer, the website and your phone home screen.'],'0.7.1':['Sizes are now numbers, and you can change the size of a mark after drawing it: select it, then set the number. Colour works the same way.'],'0.7.0':['PDF Lite is now Rasm: new name, new icon, clearer text, and a worldwide card checkout. Pay and the app activates itself.'],'0.6.1':['No more license keys to type: after you pay, Rasm activates itself within seconds.'],'0.6.0':['Buy online: the Buy button now opens the Rasm website, where you pay with mada, Apple Pay or card and get your license key instantly.'],'0.5.3':['A small, quiet notice tells you when a new version is available. It appears at most once a day, never over your work, and you can choose Later or Skip this version.'],'0.5.2':['Text selection and highlights now follow the text lines neatly, with no stray wide bands on documents with unusual fonts.'],'0.5.1':['The Tools window now shows its tabs in a neat grid instead of a scrolling row.'],'0.5.0':['Arabic interface: switch between English and العربية from the page-size menu (the Fit button). It opens in Arabic automatically on Arabic computers.'],'0.4.0':['Tabs: open several PDFs in one window and switch between them. Ctrl+Tab changes tab, Ctrl+W closes one.','OCR: read text from scanned pages (English and Arabic) so you can search and copy it. Tools, then OCR.'],'0.3.0':['Save (Ctrl+S) writes your markup and changes into the PDF. Save as (Ctrl+Shift+S) makes a copy.','Night mode for pages and Full screen, both in the Fit menu. F11 toggles full screen.','Move around a page by holding Space and dragging, or with the middle mouse button. Home and End jump to the first and last page.','New tools: save PDF pages as pictures (ZIP), and add page numbers and a watermark.'],'0.2.5':['Opening another PDF now opens it in its own window, so you can keep several open side by side.','Zooming in keeps text and lines sharp at any zoom level.'],'0.2.4':['Merge now repairs PDFs with an unusual structure instead of failing.'],'0.2.3':['Rasm now also runs on phones and tablets (Android and iPhone) as an installable web app.','Draw and mark up with your finger on touchscreens.'],'0.2.2':['Smoother pinch and trackpad zoom: the page follows your fingers, then sharpens.','Rotate left and Rotate right buttons in the header turn the page you are on straight away. Your markup turns with it.','Fixed: exporting the markup list to a spreadsheet now saves correctly.'],'0.2.1':['Smoother pinch and trackpad zoom: the page follows your fingers, then sharpens.','Rotate left and Rotate right buttons in the header turn the page you are on straight away. Your markup turns with it.','Fixed: exporting the markup list to a spreadsheet now saves correctly.'],'0.2.0':['Print your PDFs, with or without your markup (Print button or Ctrl+P).','Markups panel in the sidebar: every highlight, note, shape, measurement and stamp in one list, with filters.','Export the markup list to a spreadsheet that opens in Excel.','New Count tool for counting items on drawings (Measure, then Count, or press N).','Turn photos into a PDF in Tools, then Images. Phone photos come out the right way up.'],'0.1.1':['Underline and strikethrough tools. Click Highlight again to switch (keys H, U, S).','Rotate and Delete pages added to Tools.','PDFs reopen on the page and zoom where you left off.','Keyboard shortcuts for every tool. Press ? to see them.','Safer zooming on very large pages.']};
/* RC2-08: an upgrade that really happened says so once, briefly ("Rasm has been updated",
   the version, one Continue button); a first installation, a reinstall of the same version
   and a missing or damaged record say nothing. The record (rasm_ack) is its own, apart from the
   trial; the full notes are under Settings, Release notes. */
const NEWS_AR={
  '1.0.23':['يبقى لون التحديد ونتائج البحث ظاهرًا بعد التكبير والتصغير وتغيير حجم النافذة أو طريقة العرض.','يُنسخ النص العربي بترتيب حروفه الصحيح في ملفات أكثر.','صار تحديد النص ونسخه وتظليله والبحث فيه يقع على الكلمات تمامًا في الصفحات المُدارة والمقصوصة، كلوحات المخططات.','إذا سحبت على صفحة لا نص فيها نبّهك رسم إلى ذلك وعرض استخراج النص (OCR).'],
  '1.0.22':['حفظ أكثر أمانًا: إذا استُبدل الملف المفتوح على القرص، تبقى تعليقاتك وتغييرات الصفحات مع النسخة التي تراها.','لا تخرج القوائم عن النوافذ الصغيرة، وتُطبع الأختام الجاهزة باللغة الظاهرة في القائمة.'],
  '1.0.21':['تعود إلى أي ملف مفتوح حتى إن حُذف من مكانه في هذه الأثناء، كمرفقات البريد.','يبقى تبويب الملف المعروض وزرّا الإضافة والنافذة المستقلة ظاهرة مهما كثرت الملفات.'],
  '1.0.20':['عاد بإمكانك فتح كل ملف في نافذة مستقلة: اضغط الزر المجاور للتبويبات، أو انقر التبويب بالزر الأيمن، أو اسحبه إلى الخارج.'],
  '1.0.19':['المقارنة: صارت المخططات واضحة عند كل درجة تكبير، إذ يُرسم كل مخطط بدقة شاشتك، فلا تبهت الخطوط الرفيعة والنصوص الصغيرة ولا تختفي، وكذلك في التراكب والفرق.','صار وضع الفرق يكشف التغييرات في الخطوط الرمادية الفاتحة أيضًا، ويظهر المخطط الكبير أثناء رسمه.'],
  '1.0.18':['المقارنة: صار إلغاء زر «المحور» يزيل المحور من المخططين، ويعود إلى موضعه نفسه عند تشغيله من جديد.'],
  '1.0.17':['الأشكال: اختر سماكة الخط من عينات في الشريط أو بالنقر على الشكل بالزر الأيمن، وزرّا − و+ يرققانه أو يزيدانه سماكة.','يمكن تغيير حجم الشكل فور رسمه من المقابض حوله، وكذلك داخل المقارنة، وصار ذلك ممكنًا لخط القلم والمضلعات أيضًا.','زرّا التراجع والإعادة ظاهران دائمًا في الأعلى بجوار «حفظ».'],
  '1.0.16':['المقارنة: صار التعليق ممكنًا على الملف الأصلي كما هو على المعدَّل، ويُضاف كل تعليق إلى ملفه، ويعمل التراجع في الاثنين.'],
  '1.0.15':['التعليق أثناء المقارنة: سحابة أو نص أو تعليق بسهم أو تظليل ترسمه على المعدَّل، فيُضاف إلى الملف في تبويبه مع إمكان التراجع، ولا يُحفظ إلا حين تحفظ.','المقارنة تعرض تعليقات الملفين، حتى التي لم تُحفظ بعد، مع زر لإخفائها.','مسطرتان حول الصفحة لمن أرادهما: يشغّلهما زر المسطرة في الأسفل، بالملّيمتر أو السنتيمتر أو البوصة أو النقطة أو بمقياس الرسم.'],
  '1.0.14':['استخدام أسلس: التكبير بالأزرار أو بـ Ctrl والعجلة يتدرّج بنعومة بدل القفز، حتى في الملفات الطويلة جدًا، ويبقى وسط الشاشة أو موضع المؤشر ثابتًا.','الصفحة التالية وPage Down والأسهم تنزلق بنعومة، والصفحة البعيدة تظهر فورًا كما كانت. وفي عرض الصفحة الواحدة تقلب التمريرة الواحدة صفحة واحدة.','القوائم والنوافذ واللوحة الجانبية تظهر بنعومة، والأزرار تستجيب للضغط.'],
  '1.0.13':['تبدأ المقارنة من الملفات المفتوحة في رسم: إن كان المفتوح ملفين قورنا فورًا، ويُختار كل مخطط من قائمة الملفات المفتوحة.'],
  '1.0.12':['المقارنة: اختر أيًّا من المخططين من الملفات المفتوحة في رسم.','المقارنة: ملء الشاشة، وعرض مخطط واحد مكبَّرًا، ونسب للتكبير، وأزرار للتنقل بين الصفحات، ونقر مزدوج للتكبير عند موضع بعينه.',
    'شكل السحابة لتعليم المراجعات، ويمكن تحويل أي شكل إلى آخر: مستطيل أو سحابة أو دائرة أو مضلع، والخط إلى سهم.','نقرة اليمين تعرض ما يناسب الموضع: التحويل إلى شكل آخر، واللون، والتعبئة، والتكرار، ونسخ العلامات ولصقها، والتقديم والتأخير، وإجراءات النص.','لم يعد شريط الأدوات العائم ينزلق تحت الشريط الذي يشرح الأداة.'],
  '1.0.11':['تقليب الصفحات أسلس: تُرسم الصفحة التي تقف عندها أولًا، ولا تُرسم الصفحات التي تجاوزتها، وتظهر الصفحة التي تعود إليها فورًا، ولن تبقى صفحة بيضاء بعد اليوم.'],
  '1.0.10':['عادت أيقونة رسم المعتمدة (مستند PDF الأزرق) إلى ويندوز: في شريط العنوان وشريط المهام وقائمة ابدأ واختصار سطح المكتب وبرنامج التثبيت.'],
  '1.0.9':[
    'قلّلنا تكرار قراءة الملف عند فتحه. تظهر الصور المصغّرة عند فتح لوحتها.',
    'عند تبديل التبويبات يستعيد رسم موضعك والتكبير والتعديلات بخطوة واحدة.',
    'يظهر شعار رسم (R) الآن في شريط العنوان وشريط المهام وقائمة ابدأ واختصار سطح المكتب وبرنامج التثبيت.',
    'إجراءات سريعة: اضغط Ctrl+K أو انقر باليمين داخل الصفحة للتحديد الذكي وتثبيت اللقطات وإجراءات الصفحات والبحث والقراءة والمشاركة.',
    'استخرج النص من الصور وملفات PDF الممسوحة، ثم انسخه أو احفظه TXT. فُصل التوقيع المرئي عن التوقيع بشهادة مع عرض تفاصيل التوقيع.',
    'يحفظ رسم على الملف نفسه بعد إعادة فتح ملف عليه تعليقات أو استعادة مسودة.',
    'اختصارات PDF المعتادة: Ctrl+Shift مع زائد أو ناقص لتدوير الصفحة، وCtrl+1 للحجم الفعلي، وCtrl+2 لملاءمة الصفحة، والأسهم للتنقل بين الصفحات، وCtrl+L لملء الشاشة.'
  ],
  '1.0.8':[
    'يمكنك ضبط مقياس الرسم مع الاحتفاظ بالمعايرات الخاصة بالصفحات الأخرى.',
    'تبقى أرقام الملاحظات ثابتة عند التصفية. أضفنا أعمدة رقمية للطول والمساحة والمحيط والعدد في Excel وCSV.',
    'يظهر النص المعدّل فقط في قائمة الملاحظات وعند نسخها وتصديرها. يبقى الأصل داخل ملف PDF. استخدم التنقيح لإزالة البيانات الحساسة.',
    'يجهّز إصدار الويب العارض وأدواته معًا للعمل دون اتصال.'
  ],
  '1.0.7':['يمكنك تعديل أسطر النص على ويندوز، بما فيها العربية. يبقى النص الأصلي داخل ملف PDF. استخدم التنقيح لإزالة البيانات الحساسة.']
};
function notesFor(v){
  const ver=String(v).split('-')[0];
  return (LANG==='ar' && NEWS_AR[ver]) || NEWS[v] || NEWS[ver] ||
    [LANG==='ar'?'لا تتوفر تفاصيل لهذا الإصدار.':'No details are available for this version.'];
}
function showNotes(v,brief){
  const ar=LANG==='ar';
  if(brief){$('#nTitle').textContent=ar?'تم تحديث رسم':'Rasm has been updated';$('#nShort').hidden=false;
    $('#nShort').textContent=(ar?'الإصدار ':'Version ')+v+' · '+(ar?'تحسينات في الأداء والاستقرار':'Performance and stability improvements');$('#nList').innerHTML='';$('#nOk').textContent=ar?'متابعة':'Continue'}
  else{$('#nTitle').innerHTML=(ar?'الجديد في ':'What\'s new in ')+'<span id="nVer">'+esc(v)+'</span>';$('#nShort').hidden=true;
    const nv=notesFor(v)||[];$('#nList').innerHTML=nv.map(x=>'<li>'+esc(x)+'</li>').join('');$('#nOk').textContent=ar?'حسنًا':'Got it'}
  $('#dNew').showModal()}
function upgradeNotice(v,st){
  /* st: {last, ack, prior}. Returns 'notice' only for a confirmed upgrade not yet acknowledged */
  if(st.ack===v)return 'none';
  if(!st.last)return st.prior?'none':'first';
  if(st.last===v)return 'none';
  return /^\d+\.\d+\.\d+/.test(st.last)?'notice':'none'}
(async()=>{try{const v=await T.app.getVersion();
  let st;try{st={last:localStorage.lastver||'',ack:localStorage.rasm_ack||'',prior:!FIRST_RUN}}catch(e){return}
  const k=upgradeNotice(v,st);
  try{localStorage.lastver=v;localStorage.rasm_ack=v}catch(e){}
  if(k==='notice'&&!licLocked)showNotes(v,true)}catch(e){}})();
if($('#lNotes'))$('#lNotes').onclick=async e=>{e.preventDefault();let v='';try{v=await T.app.getVersion()}catch(_){v=Object.keys(NEWS)[0]}showNotes(v,false)};
$('#nOk').onclick=()=>$('#dNew').close();

/* ---------- auto update (checks the public releases page, installs signed updates) ---------- */
let updBusy=false;
/* Android test builds: the same flow, with the newest android-test build on the releases page.
   Android's installer asks the user to confirm and checks the signature. */
const phoneUpd=!STORE_BUILD&&POL.updates&&T&&!T.updater&&TOUCH?{check:async()=>{const r=await inv('phone_update_check');if(!r||!r.url)return null;
  return{version:'build '+r.build,size:r.size||0,cancel:()=>inv('phone_update_cancel'),async downloadAndInstall(cb){
    cb({event:'Started',data:{contentLength:r.size||0}});let last=0,run=true;
    /* the download runs in Android code; its progress is read a few times a second */
    (async()=>{while(run){await new Promise(z=>setTimeout(z,250));if(!run)break;
      try{const p=await inv('phone_update_progress');if(run&&p&&p.got>last){cb({event:'Progress',data:{chunkLength:p.got-last,contentLength:p.total||0}});last=p.got}}catch(e){}}})();
    try{await inv('phone_update_install',{url:r.url})}finally{run=false}
    cb({event:'Finished'})}}}}:null;
/* The update window: what is new, then a progress bar while it downloads, then what to do next. */
const MB=b=>(b/1048576).toFixed(b<10485760?1:0);
function updUi(st,o={}){const d=$('#dUpd');d.dataset.st=st;
  const T_={offer:'Update available',down:'Downloading update…',ready:'Ready to install',install:'Installing update…',err:'The update did not finish'};
  $('#upT').textContent=T_[st];
  if(o.ver!=null)$('#upV').textContent='Version '+o.ver;
  const msg={offer:'It takes a minute and keeps your settings, books and markup.',down:'You can keep reading while it downloads.',ready:'Tap Install on the screen Android shows. Rasm opens again with the new version.',install:'Rasm will restart by itself.'}[st];
  $('#upMsg').textContent=st==='err'?(o.err||'Something went wrong. Please try again.'):msg;
  $('#upBar').hidden=!(st==='down'||st==='ready'||st==='install');
  $('#upGo').hidden=!(st==='offer'||st==='err');$('#upGo').textContent=st==='err'?'Try again':'Update now';
  $('#upLater').hidden=!(st==='offer'||st==='err');$('#upLater').textContent=st==='err'?'Close':'Later';
  $('#upSkip').hidden=st!=='offer'||!o.skip;
  $('#upCancel').hidden=!(st==='down'&&o.cancel);
  $('#upOk').hidden=st!=='ready';
  if(st==='ready'){$('#upFill').style.width='100%';$('#upPct').textContent='100%'}}
function updProg(got,tot){const f=$('#upFill'),p=$('#upPct'),z=$('#upSz');
  if(tot>0){const r=Math.min(1,got/tot);f.style.width=(r*100).toFixed(1)+'%';f.classList.remove('ind');p.textContent=Math.round(r*100)+'%';z.textContent=MB(got)+' / '+MB(tot)+' MB'}
  else{f.classList.add('ind');f.style.width='';p.textContent='';z.textContent=got?MB(got)+' MB':''}}
let updCur=null;
function openUpd(u,opts={}){updCur=u;const d=$('#dUpd');
  if(!updBusy){updUi('offer',{ver:u.version,skip:opts.skip});if(u.size)$('#upV').textContent='Version '+u.version+' · '+MB(u.size)+' MB'}
  if(!d.open)d.showModal();
  $('#upGo').onclick=()=>startUpd(u);
  $('#upLater').onclick=()=>{d.close();if(opts.later)opts.later()};
  $('#upSkip').onclick=()=>{d.close();if(opts.skip)opts.skip()};
  $('#upOk').onclick=()=>d.close();
  $('#upCancel').onclick=async()=>{$('#upCancel').disabled=true;try{await u.cancel()}catch(e){}}}
$('#dUpd').addEventListener('cancel',e=>{if(updBusy)e.preventDefault()});
async function startUpd(u){
  if(updBusy)return;
  /* IA-03: every open document, not only the one on screen, is saved or deliberately left
     unsaved first, and its recovery draft is on disk; Cancel keeps the user in the workspace */
  if(T.updater&&!(await unsavedGate()))return;
  updBusy=true;let tot=u.size||0,got=0;
  $('#upCancel').disabled=false;updUi('down',{cancel:!!u.cancel});updProg(0,tot);
  const onEv=ev=>{
      if(ev.event==='Started'){tot=ev.data.contentLength||tot;updProg(got,tot)}
      else if(ev.event==='Progress'){got+=ev.data.chunkLength;if(ev.data.contentLength)tot=ev.data.contentLength;updProg(got,tot)}
      else if(ev.event==='Finished'){updProg(tot||got,tot||got);updUi(phoneUpd?'ready':'install')}};
  try{
    if(T.updater&&u.download&&u.install){
      /* download first; anything changed meanwhile is asked about again before Rasm restarts */
      await u.download(onEv);
      if(!(await unsavedGate())){updBusy=false;$('#dUpd').close();toast('The update is downloaded. It installs when you choose Update again.',6000);return}
      updLock(true);updUi('install');await u.install()}
    else{
      /* RC2-03: a single download-and-install step: nothing can be edited or opened between the
         gate above and the installer taking over */
      if(T.updater)updLock(true);
      await u.downloadAndInstall(onEv)}
    updBusy=false}
  catch(e){updBusy=false;updLock(false);const s=errMsg(e);
    if(/cancelled/i.test(s)){$('#dUpd').close();toast('Update cancelled',2500);return}
    updUi('err',{err:phoneUpd?s:'The update could not be installed. Try again later.'})}}
/* while an update installs: no edits (the save veil) and no files opened */
function updLock(on){V.updLock=!!on;V.saving=!!on||txDepth>0;document.body.classList.toggle('saving',V.saving)}
async function storeUpdate(manual,say){
  if(updBusy||!POL.network)return;
  const ar=LANG==='ar';
  updBusy=true;
  let locked=false;
  try{
    // Store offers omit publication dates. Do not initiate an out-of-term install.
    if(typeof updAllowed==='function'&&!updAllowed({date:new Date().toISOString()})){
      say(ar?'انتهت مدة التحديثات المشمولة بالترخيص.':'Your included update period has ended.');return;
    }
    say(ar?'جارٍ البحث…':'Checking Microsoft Store…');
    const state=await inv('store_update',{install:false});
    if(state==='current'){say(ar?'لا يوجد تحديث متاح.':'No Store update available.');return}
    if(state!=='available')throw Error('Store unavailable');
    const title=ar?'يتوفر تحديث':'Update available';
    say(title);
    if(!manual&&document.querySelector('dialog[open]')){toast(title+' · Microsoft Store');return}
    const choice=await askChoice(title,
      ar?'احفظ عملك وأغلق نوافذ رسم الأخرى. قد يغلق Microsoft Store التطبيق لتثبيت التحديث.':'Save your work and close other Rasm windows. Microsoft Store may close this app to install the update.',
      [{label:ar?'لاحقًا':'Later',v:'later'},{label:ar?'تحديث الآن':'Update now',v:'go',pri:true}]);
    if(choice!=='go')return;
    if(V.saving||!(await unsavedGate())||V.saving||V.dirty||TABS.some(tabDirty)||mkFail.size){
      toast(ar?'احفظ تغييراتك ثم حاول مرة أخرى.':'Save your changes and try again.');return;
    }
    updLock(true);locked=true;
    say(ar?'جارٍ التحديث…':'Updating through Microsoft Store…');
    const result=await inv('store_update',{install:true});
    const msg=result==='completed'?(ar?'اكتمل التحديث. أعد فتح رسم.':'Update complete. Reopen Rasm.') :
      (ar?'أُلغي التحديث.':'Update canceled.');
    say(msg);toast(msg);
  }catch(_){
    const msg=ar?'تعذر التحديث. حاول من مكتبة Microsoft Store.':'Update unavailable. Try the Microsoft Store Library.';
    say(msg);if(locked)toast(msg);
  }finally{if(locked)updLock(false);updBusy=false}
}
async function checkUpdate(manual){
  const um=$('#uMsg'),say=t=>{if(manual&&um)um.textContent=t},UP=T&&(T.updater||phoneUpd);
  if(!POL.updates){say(LANG==='ar'?'تتولى جهة عملك تحديث هذا البرنامج.':'Updates are managed by your organization.');return}
  if(STORE_BUILD)return storeUpdate(manual,say);
  if(!UP){say('(available in the installed app)');return}
  if(updBusy){if(updCur)openUpd(updCur);return true}
  say('Checking…');
  try{
    const u=await UP.check();
    if(!u){say('You have the latest version.');return true}
    if(typeof updAllowed==='function'&&!updAllowed(u)){say(LANG==='ar'?'الإصدار '+u.version+' صدر بعد انتهاء مدة التحديثات المشمولة بترخيصك. إصدارك الحالي يبقى صالحًا.':'Version '+u.version+' was released after your included updates ended. The version you have keeps working.');return true}
    say('Version '+u.version+' is available.');
    if(manual){if($('#dLic').open)$('#dLic').close();openUpd(u)}
    else showUpdCard(u);
    return true
  }catch(e){say('Could not check for updates.');return false}}
$('#lUpd').onclick=e=>{e.preventDefault();checkUpdate(true)};
/* the version, and on Android the test build number, which changes with every build */
(async()=>{try{const v=await T.app.getVersion();let b=0;if(phoneUpd)try{b=await inv('phone_build')}catch(e){}
  $('#vNum').textContent='Version '+v+(b?' · build '+b:'')+(POL.managed?(LANG==='ar'?' · تديره جهة عملك':' · managed by your organization'):'')}catch(e){$('#vNum').textContent=''}})();
/* The update window opens by itself whenever a newer version is found: once per version while
   Rasm runs, never over another dialog or mid-drawing (it waits for that to end).
   Closed or "Later" -> again after an hour. "Skip this version" -> not again for that version. */
const updShown=new Map();
function showUpdCard(u){
  const KEY='pl_upd',get=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){return{}}},set=o=>{try{localStorage.setItem(KEY,JSON.stringify(Object.assign(get(),o)))}catch(e){}};
  const st=get();if(Date.now()-(updShown.get(u.version)||0)<3600e3||st.skip===u.version||(st.later===u.version&&Date.now()<(st.until||0)))return;
  const busy=()=>document.querySelector('dialog[open]')||V.op||V.draft||(document.activeElement&&/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName));
  const tryShow=()=>{
    if(Date.now()-(updShown.get(u.version)||0)<3600e3||updBusy||$('#dUpd').open)return;if(busy()){setTimeout(tryShow,15e3);return}
    updShown.set(u.version,Date.now());
    openUpd(u,{later:()=>set({later:u.version,until:Date.now()+3600e3}),skip:()=>set({skip:u.version})})};
  tryShow()}
window.showUpdCard=showUpdCard;
/* Checks by itself: right after start, every hour on a phone (12 on Windows), and on a phone each
   time Rasm comes back to the front or the phone gets online again (Android keeps apps running,
   so a real start is rare). A check that fails (no internet yet) is tried again a minute later. */
let updLast=0,updFails=0;
async function autoUpd(){if(updBusy||Date.now()-updLast<2*60e3)return;updLast=Date.now();
  const ok=await checkUpdate(false);
  if(ok===false){updLast=0;if(++updFails<=10)setTimeout(autoUpd,60e3)}else updFails=0}
if(STORE_BUILD){if(POL.updates&&POL.network)setTimeout(()=>checkUpdate(false),1500)}
else if(T&&(T.updater||phoneUpd)){setTimeout(autoUpd,phoneUpd?2000:1500);setInterval(autoUpd,(phoneUpd?1:12)*3600e3);
  if(phoneUpd){document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(autoUpd,1000)});
    addEventListener('focus',()=>setTimeout(autoUpd,1000));addEventListener('online',()=>setTimeout(autoUpd,3000))}}

/* ---------- phone / tablet: install as an app + draw with a finger ---------- */
if(!T&&/^https?:$/.test(location.protocol)){
  const h=document.head,l=(r,hr)=>{const e=document.createElement('link');e.rel=r;e.href=hr;h.appendChild(e)},m=(n,c)=>{const e=document.createElement('meta');e.name=n;e.content=c;h.appendChild(e)};
  l('icon','icons/icon-192.png');l('manifest','manifest.webmanifest');l('apple-touch-icon','icons/apple-touch-icon.png');m('theme-color','#ffffff');m('apple-mobile-web-app-capable','yes');m('mobile-web-app-capable','yes');m('apple-mobile-web-app-title','Rasm');
  if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
(function(){const v=$('#viewer');let on=false,tg=null;
  const ev=(t,type)=>new MouseEvent(type,{bubbles:true,cancelable:true,clientX:t.clientX,clientY:t.clientY,screenX:t.screenX,screenY:t.screenY,button:0,buttons:type==='mouseup'?0:1,view:window});
  v.addEventListener('touchstart',e=>{if(e.touches.length!==1||!V.doc||V.tool==='select'||licLocked){if(on&&e.touches.length>1){on=false;dropDrag();window.dispatchEvent(ev(e.touches[0],'mouseup'))}return}
    on=true;tg=e.target;e.preventDefault();tg.dispatchEvent(ev(e.touches[0],'mousedown'))},{passive:false});
  v.addEventListener('touchmove',e=>{if(!on)return;if(e.touches.length!==1)return;e.preventDefault();window.dispatchEvent(ev(e.touches[0],'mousemove'))},{passive:false});
  const end=e=>{if(!on)return;on=false;e.preventDefault();const t=e.changedTouches[0];(document.contains(tg)?tg:window).dispatchEvent(ev(t,'mouseup'))};
  v.addEventListener('touchend',end,{passive:false});v.addEventListener('touchcancel',end,{passive:false});
})();
/* Keep at most one additional PDF.js document, only for a small, unmodified browser File.
   No path-based hits, password reuse, or extra copies of page edits. */
let standbyPdf=null;
function disposePdf(doc){
  // In recent PDF.js versions destroy() lives on the loading task.
  if(!doc||doc.native)return;
  try{const result=typeof doc.destroy==='function'?doc.destroy():doc.loadingTask?.destroy?.();return result?.catch?.(()=>{})}catch(_){}
}
function disposeStandby(){
  if(standbyPdf){const doc=standbyPdf.doc;standbyPdf=null;return disposePdf(doc)}
}
function leaveWebDoc(){
  if(!V.doc||V.doc.native)return;
  if(!T&&V.src instanceof File&&V.src.size<=16*1048576&&V.doc.numPages<=500&&
     !V.pwd&&!V.rotBytes&&!V.workPath&&TABS.some(t=>t.f===V.src&&t.snap)){
    disposeStandby();standbyPdf={f:V.src,doc:V.doc,base:V.base};
  }else disposePdf(V.doc);
}
async function openDoc(f,pwd,opts){
  toast('Opening…',0);
  try{
    let sizes=null,doc,b,rb=null,wp=null,tw=null,imp=null,stored=undefined,pops=[];const rm=rotMap(f),key=tkey(f);
    const snap=opts&&opts.snapshot,read=opts&&opts.read;
    let input=read&&read.file===f?read.bytes:null;
    if(read)read.bytes=null;
    /* switching back to a tab: the engine usually still has the document open */
    if(opts&&opts.reuse&&T&&!V.noNative){try{sizes=await inv('pdf_activate',{key})}catch(e){sizes=null}if(sizes){rb=opts.rb||null;wp=opts.wp||null;if(opts.tk)tw=wp}}
    const activated=!!sizes;
    const cached=!T&&snap&&!snap.rb&&!snap.wp&&!pwd&&standbyPdf&&standbyPdf.f===f;
    if(!activated&&!cached){
      if(opts&&opts.rb)rb=opts.rb;
      else if(opts&&opts.wp){wp=opts.wp;if(opts.tk)tw=wp}
      else{
        // Native preparation returns the full digest, markup flag and draft in one pass.
        // Older bridges fall back to the individual commands.
        const expected=snap&&!snap.rp&&f._id||null;
        const prep=T&&f._path&&!V.noNative?await inv('mk_prepare',{path:f._path,expected}).catch(e=>{
          if(String(e).includes('CHANGED_OUTSIDE'))throw e;
          return null;
        }):null;
        const valid=Array.isArray(prep)&&prep.length===3&&/^[a-f0-9]{64}$/.test(prep[0])&&
          typeof prep[1]==='boolean'&&(prep[2]===null||typeof prep[2]==='string');
        if(valid&&expected&&prep[0]!==expected)throw Error('CHANGED_OUTSIDE');
        if(valid)f._id=prep[0];
        stored=await mkRead(f,valid?prep:null);
        if(!f._path&&!input)input=await srcBytes(f,true);
        /* markup saved by Rasm comes back as editable marks, and leaves what the engine draws */
        try{imp=await importMarks(f,input,valid?prep[1]:undefined)}catch(e){if(String(e).includes('CHANGED_OUTSIDE'))throw e;imp=null}
        /* (the app takes them out with the engine, into a copy of the file the page never reads) */
        if(imp){if(imp.bytes)rb=imp.bytes;else tw=wp=imp.path}
        const cur=async()=>rb||input||(wp?new Uint8Array(await inv('read_file',{path:wp})):await srcBytes(f,true));
        if(Object.keys(rm).length){try{rb=await applyRot(await cur(),rm)}catch(e){}}
        /* page moves, deletions and insertions not saved yet; big files: the engine builds them
           again from the file on disk */
        const ops=stored&&stored.pages&&stored.pages.length?stored.pages:null;let redone=false;
        if(ops&&!rb&&T&&!V.noNative&&f._path&&!pwd){try{const w=await pageOpsEngine(f,ops,wp||f._path);if(w){wp=w;pops=ops;redone=true}}catch(e){}}
        if(ops&&!redone){try{rb=await pageOpsReplay(await cur(),ops)||rb;pops=ops}catch(e){toast('Could not restore your page changes: '+e.message,4000);stored=null}}
        if(rb&&tw){inv('drop_made',{path:tw}).catch(()=>{});tw=wp=null}
      }
    }
    if(T&&!V.noNative){
      const kh=encodeURIComponent(key);
      if(sizes){}
      else if(rb){sizes=await inv('pdf_open_bytes',rb,{headers:{key:kh}})}
      else if(wp){try{sizes=await inv('pdf_open_path',pwd?{path:wp,password:pwd,key}:{path:wp,key})}catch(e){
        /* R-02: the engine's working copy (page edits) is gone, e.g. cleaned away or evicted with
           its folder. Build the document again from the original file plus the recovery draft
           (page operations and markup are kept there) instead of failing. */
        if(opts&&!opts.rebuilt&&f._path&&errKind(e)==='missing'){diag('open.rebuild',{why:'work copy missing',k:errKind(e)});return openDoc(f,pwd,{fromTab:opts.fromTab,rebuilt:1,snapshot:snap})}
        throw e}}
      else if(f._path){sizes=await inv('pdf_open_path',{path:f._path,password:pwd||null,key})}
      else{const bytes=input||new Uint8Array(await f.arrayBuffer()),headers=pwd?{password:encodeURIComponent(pwd),key:kh}:{key:kh};sizes=await inv('pdf_open_bytes',bytes,{headers})}
      doc={numPages:sizes.length,native:true};b={width:sizes[0][0],height:sizes[0][1]};
    }else if(cached){
      doc=standbyPdf.doc;b=standbyPdf.base;standbyPdf=null;
    }else{
      // PDF.js transfers this buffer to its worker. Keep working copies and drafts independent.
      const data=rb?rb.slice():input||await srcBytes(f,true);
      doc=await loadViewerPdf(data,pwd);
      try{const vp=(await doc.getPage(1)).getViewport({scale:1});b={width:vp.width,height:vp.height}}
      catch(e){disposePdf(doc);throw e}
    }
    leaveWebDoc();
    zoomDrop();
    const warm=snap&&(activated||cached)&&snap.count===doc.numPages;
    // An immutable browser File can be read again after engine eviction. Never assume
    // the same about a disk path: the user may have replaced the PDF at that path.
    const sameFile=snap&&snap.file===f&&f instanceof File&&!f._path&&!wp&&!snap.wp&&
      rb===snap.rb&&snap.count===doc.numPages&&snap.native===!!sizes;
    if((warm||sameFile)&&snap.picture)pictureKeys.set(doc,snap.picture);
    Object.assign(V,{ocr:null,reloadPending:null,pwd:pwd||null,rotBytes:rb,workPath:wp,taken:!!tw&&wp===tw&&!rb,doc,native:!!sizes,sizes,base:b,fit:true,fitMode:'w',sel:null,hits:[],hi:-1,cur:1});V.cache.clear();pendingText.clear();
    $('#title').textContent=f.name;document.title=f.name+' - Rasm';$('#pn').textContent=doc.numPages;
    $('#fc').textContent='';$('#q').value='';
    V.pageOps=pops;document.body.classList.add('has');document.body.classList.remove('home');$('#bLib').classList.remove('on');
    if(!warm){
      await loadMarks(f,imp,stored);
      if(!snap)await formInit(f,rb);
    }
    // Restore state before the only layout, never from a delayed callback on a different tab.
    const rp=snap?null:getRp(f);
    if(snap)restoreSnap(f,snap);else restoreRp(rp);
    fitScale();build();
    if(snap&&snap.view===V.view&&snap.scale===V.scale){
      viewer.scrollLeft=snap.sl;viewer.scrollTop=snap.st;
    }else{
      viewer.scrollLeft=0;viewer.scrollTop=0;
      const target=snap?snap.cur:rp&&rp.p;
      if(target>1)goTo(target);
    }
    upd();buildSide();remember(f);setTool('select');
    /* R-03: unsaved changes found from an earlier session (Rasm closed without saving, a crash,
       a power cut) are unsaved: say so, and let the user drop them */
    const fresh=!(opts&&(opts.reuse||opts.rebuilt||opts.reload));
    if(fresh&&draftHasChanges(stored)){V.dirty=true;setTimeout(()=>{if(V.src===f)toast('Unsaved changes from your last session were restored.',9000,{label:'Discard them',fn:()=>discardRecovered(f)})},400)}
    if(T&&f._path&&!f._id)inv('pdf_identity',{path:f._path}).then(id=>{f._id=id}).catch(()=>{});
    if(sizes&&!activated&&!rb&&!wp)keepSpare(f);
    V.lastOpenErr=null;diag('open.ok',{pages:doc.numPages,via:sizes?(rb?'bytes':wp?'work':'file'):'pdfjs',reuse:!!(opts&&opts.reuse),rebuilt:!!(opts&&opts.rebuilt)});
    updateSave();updateHistoryUi();if(!(opts&&opts.reload))toast('');if(!V.ocr)ocrLoad(f);return true;
  }catch(e){
    const s=String(e&&e.message||e);
    if(T&&!V.noNative&&s.includes('pdfium not found')){V.noNative=true;return openDoc(f,pwd,opts)}
    if(/assword/i.test(s)){
      toast('');if(pwd)toast('Incorrect password',2500);
      const next=await askPwd();if(next!=null)return openDoc(f,next,opts);return false;
    }
    /* the file behind an open tab was deleted or moved (an e-mail attachment, a file opened from a
       ZIP) or replaced by another version: the tab goes on from the copy kept when it was opened */
    if(opts&&!opts.spared&&opts.snapshot&&!opts.snapshot.wp&&!opts.rb&&/^(missing|changed)$/.test(errKind(e))&&await spareOf(f)){
      diag('open.spare',{k:errKind(e)});if(errKind(e)==='changed')setTimeout(()=>{if(V.src===f)toast('This file was changed outside Rasm. This tab still shows the version you opened.',9000)},400);
      return openDoc(f,pwd,Object.assign({},opts,{spared:1,wp:f._spare,tk:false}))}
    V.lastOpenErr=e;diag('open.fail',{k:errKind(e),os:osCode(s),role:opts&&opts.wp?'work':f._path?'original':'memory'});
    /* tabs show a dialog with Locate / Retry; other callers get the plain message */
    if(opts&&opts.fromTab)toast('');else toast('Could not open this PDF: '+friendlyErr(e),6000);return false;
  }
}
/* A copy of the open file, for when the file itself disappears while its tab is open. */
function keepSpare(f){
  if(!T||PHONE||!f._path)return;dropSpare(f);const my=f._spareN;
  f._spareP=inv('file_spare',{path:f._path}).then(p=>{if(!p)return;if(f._spareN===my&&TABS.some(t=>t.f===f))f._spare=p;else inv('drop_made',{path:p}).catch(()=>{})}).catch(e=>diag('spare.fail',{k:errKind(e)}))}
function dropSpare(f){f._spareN=(f._spareN||0)+1;const p=f._spare;f._spare=null;if(p&&p!==V.workPath)inv('drop_made',{path:p}).catch(()=>{})}
const fileGone=async f=>!!(T&&f&&f._path)&&(await inv('file_there',{path:f._path}).catch(()=>true))===false;
const fileMoved=async f=>(await fileGone(f))||!!(T&&f&&f._path)&&(await inv('file_changed',{path:f._path}).catch(()=>null))===true;
/* the copy, once it is certain that it is the version that was opened */
async function spareOf(f){await f._spareP;const p=f._spare;return p&&(!f._id||(await inv('pdf_identity',{path:p}).catch(()=>null))===f._id)?p:null}
/* a file on disk that holds exactly the version a tab opened */
async function exactPath(f){if(PHONE||!(await fileMoved(f)))return f._path;const p=await spareOf(f);if(p)return p;throw Error('CHANGED_OUTSIDE')}
/* saving, page changes and the tools read the open file again. When it is gone or was replaced on
   disk, the copy stands in for it; without one, the engine writes out the document it holds */
async function useSpare(){
  const f=V.src,free=()=>V.src===f&&!V.workPath&&!V.rotBytes;
  if(!T||PHONE||!f||!f._path||!V.native||!free()||!(await fileMoved(f)))return;
  const p=await spareOf(f)||await inv('doc_copy',{key:tkey(f)}).catch(()=>null);
  if(typeof p==='string'&&p&&free()){V.workPath=p;diag('work.spare',{own:p===f._spare})}}
let rpT;
function getRp(f){try{return f&&f._path?JSON.parse(localStorage.getItem('rp:'+f._path)||'null'):null}catch(e){return null}}
function saveRp(){clearTimeout(rpT);if(!V.doc||!V.src||!V.src._path)return;const f=V.src;rpT=setTimeout(()=>{if(f!==V.src)return;try{const v=JSON.stringify({p:V.cur,m:V.fit?V.fitMode:(V.fitMode||'c'),s:V.scale}),b=LIB&&libOf(V.src._path);
  localStorage.setItem('rp:'+V.src._path,v);if(b&&b.p!==V.src._path)localStorage.setItem('rp:'+b.p,v)}catch(e){}libSeen()},700)}
function restoreRp(r){
  if(!r)return;
  if(r.m==='p')V.fitMode='p';
  else if(r.m==='a4'||r.m==='1'){V.fit=false;V.fitMode=r.m;V.scale=r.m==='a4'?793.7/V.base.width:1}
  else if(r.m==='c'&&r.s>=.2&&r.s<=6){V.fit=false;V.fitMode=null;V.scale=Number(r.s)}
  if(r.p>1)V.cur=Math.min(V.doc.numPages,Math.max(1,r.p|0))
}
function fitScale(){if(V.fit){const vw=$('#viewer'),cols=viewCols(),cw=(vw.clientWidth-32-(cols-1)*16)/(V.base.width*cols);V.scale=Math.max(.2,V.fitMode==='p'?Math.min(cw,(vw.clientHeight-32)/V.base.height):cw)}$('#zv').textContent=Math.round(V.scale*100)+'%';saveRp();$('#bFit').textContent=(V.fit?(V.fitMode==='p'?'Fit page':'Fit width'):V.fitMode==='a4'?'A4 size':V.fitMode==='1'?'Actual size':'Custom')+' ▾'}
// A canvas belongs to a particular opened document, never just a path and page count.
const TABPIC=new Map(),pictureKeys=new WeakMap();
function viewKey(){
  if(!V.doc)return null;
  if(!pictureKeys.has(V.doc))pictureKeys.set(V.doc,{});
  return pictureKeys.get(V.doc);
}
function releasePictures(k){
  const m=TABPIC.get(k);if(m){m.forEach(c=>{c.width=c.height=0});TABPIC.delete(k)}
}
/* Quick pictures: a small copy of every page drawn lately (per document, the last PV_MAX), so a page
   scrolled back to shows at once, slightly soft, while its sharp picture is drawn; and, when the
   engine is slow on this document, a small picture drawn first for a page never seen, so flipping
   pages never shows a white page while the sharp one is on its way. */
const PV=new WeakMap(),PV_MAX=60,PV_W=480,PERF=new WeakMap();
function pvGet(doc,n){const m=PV.get(doc),c=m&&m.get(n);if(!c||!c.width)return null;m.delete(n);m.set(n,c);return c}
function pvPut(doc,n,src){
  if(!doc||!src||!src.width||!src.height)return;let m=PV.get(doc);if(!m)PV.set(doc,m=new Map());
  const old=m.get(n);if(old&&old.width>=Math.min(PV_W,src.width))return;
  const k=Math.min(1,PV_W/src.width),c=old||document.createElement('canvas');m.delete(n);
  c.width=Math.max(1,Math.round(src.width*k));c.height=Math.max(1,Math.round(src.height*k));
  const x=c.getContext('2d',{alpha:false});x.imageSmoothingQuality='medium';x.drawImage(src,0,0,c.width,c.height);m.set(n,c);
  while(m.size>PV_MAX){const[k0,c0]=m.entries().next().value;c0.width=c0.height=0;m.delete(k0)}}
/* puts the quick picture of page d (a copy: the one kept stays kept) where the sharp one will go */
function pvShow(d,src){if(!src)return false;const c=document.createElement('canvas');c.width=src.width;c.height=src.height;c.getContext('2d',{alpha:false}).drawImage(src,0,0);
  c._pv=1;c.style.width='100%';c.style.height='100%';d.insertBefore(c,d.firstChild);d._stale=c;return true}
/* how long the engine takes on this document (ms, moving average) for sharp and for quick pictures */
function perfOf(doc){let p=PERF.get(doc);if(!p)PERF.set(doc,p={sharp:0,quick:0});return p}
function perfNote(doc,k,ms){const p=perfOf(doc);p[k]=p[k]?p[k]*.7+ms*.3:ms}
/* a quick picture first only pays when the sharp one is slow and the quick one is much faster (a CAD sheet costs the same at any size) */
function wantQuick(doc,pixels){const p=perfOf(doc);if(p.quick&&p.sharp&&p.quick>p.sharp*.55)return false;return p.sharp?p.sharp>180:pixels>3.5e6}
/* tells the engine which pages are on screen (drawn first) and which are kept around them (anything else queued is dropped) */
let viewSent='',viewRaf=0;
function schedView(){if(!V.native||viewRaf)return;viewRaf=requestAnimationFrame(sendView)}
function sendView(){viewRaf=0;if(!V.native||!V.doc||!T)return;const v=$('#viewer'),R=v.getBoundingClientRect(),show=[],keep=[];
  for(const d of pages()){if(!d._vis)continue;const n=+d.dataset.n-1;keep.push(n);const r=d.getBoundingClientRect();if(r.bottom>R.top&&r.top<R.bottom&&r.right>R.left&&r.left<R.right&&r.height)show.push(n)}
  const k=show.join()+'|'+keep.join();if(k===viewSent)return;viewSent=k;inv('pdf_view',{show,keep}).catch(()=>{})}
const pageShell=document.createElement('div');
pageShell.className='pg';pageShell.innerHTML='<div class="ov"></div><svg class="an" preserveAspectRatio="none"></svg>';
function build(){
  zoomDrop();const v=$('#viewer');V.tasks.forEach(t=>t.cancel&&t.cancel());V.tasks.clear();if(V.io)V.io.disconnect();
  /* keep the old picture of each page on screen (stretched) until its sharp redraw is ready, so zooming never flashes white */
  /* the picture to keep is the sharp one if it is drawn, else the one still standing in for it: a second zoom step before the redraw ends must not leave the page blank */
  const pics=()=>{const m=new Map();[...v.children].forEach(d=>{const o=d._c&&d._c.isConnected?d._c:d._stale&&d._stale.isConnected?d._stale:null;if(o)m.set(+d.dataset.n,o)});return m};
  let keep=new Map();const vkey=viewKey();
  if(V.doc&&v._doc===V.doc)keep=pics();
  else{
    /* switching tabs: the pictures of the tab left are kept (last 3 tabs), and a tab coming back shows its own at once, with no redraw at the same zoom */
    if(v._key){const m=pics();if(m.size){TABPIC.delete(v._key);TABPIC.set(v._key,m);while(TABPIC.size>3){releasePictures(TABPIC.keys().next().value)}}}
    if(vkey&&TABPIC.has(vkey)){keep=TABPIC.get(vkey);TABPIC.delete(vkey)}
  }
  v._doc=V.doc;v._key=vkey;v.innerHTML='';
  const fr=document.createDocumentFragment();
  for(let i=1;i<=V.doc.numPages;i++){
    const d=pageShell.cloneNode(true);d.dataset.n=i;
    const w=V.sizes?V.sizes[i-1][0]:V.base.width,h=V.sizes?V.sizes[i-1][1]:V.base.height;
    d.lastElementChild.setAttribute('viewBox','0 0 '+w+' '+h);
    const sz=[w*V.scale,h*V.scale];
    d.style.width=sz[0]+'px';d.style.height=sz[1]+'px';fr.appendChild(d);
    const o=keep.get(i);if(o){o.style.width='100%';o.style.height='100%';d.insertBefore(o,d.firstChild);d._stale=o}
  }
  v.appendChild(fr);
  v.classList.toggle('vm-single',V.view==='single');v.classList.toggle('vm-two',viewCols()===2);v.classList.toggle('vm-cover',V.view==='cover');
  if(V.view==='single'){const c=v.children[Math.min(V.cur,c0(v))-1];if(c)c.classList.add('cur')}
  viewSent='';
  const io=V.io=new IntersectionObserver(es=>{es.forEach(e=>{if(io!==V.io||!e.target.isConnected)return;e.target._vis=e.isIntersecting;e.isIntersecting?draw(e.target):undraw(e.target)});schedView()},{root:v,rootMargin:'1200px 0px'});
  [...v.children].forEach(c=>V.io.observe(c));
  paintAll();paintAnnAll();if(typeof formPaintAll==='function')formPaintAll();upd();schedHi();
}
async function draw(d){
  if(d._c||d._r)return;d._r=1;const n=+d.dataset.n,doc=V.doc,sc=V.scale;
  try{
    if(doc.native){
      const w=V.sizes[n-1][0]*sc,h=V.sizes[n-1][1]*sc,dpr=Math.min(window.devicePixelRatio||1,2);
      const px=Math.min(Math.round(w*dpr),4096,Math.round(Math.sqrt(16e6*w/h)));
      /* a page seen lately shows its quick picture at once, until the sharp one is ready */
      if(!d._stale)pvShow(d,pvGet(doc,n));
      /* zooming out (or a small step): the picture already on screen has enough pixels, so it stays and nothing is redrawn */
      if(d._stale&&d._stale.width>=px*0.97){const c=d._stale;d._stale=null;c.style.width=w+'px';c.style.height=h+'px';d._c=c;d._r=0;return}
      /* a big drawing takes the engine a while: wait until the zoom settles, so steps passed over are never drawn */
      if(d._stale&&!d._stale._pv){await new Promise(r=>setTimeout(r,120));if(doc!==V.doc||sc!==V.scale||!d.isConnected||!d._vis){d._r=0;return}}
      /* the pages on screen come first: the engine takes the newest request of the highest priority, so pages just off screen asked after them must not go ahead */
      const vr=$('#viewer').getBoundingClientRect(),dr=d.getBoundingClientRect(),onScreen=dr.bottom>vr.top&&dr.top<vr.bottom&&dr.right>vr.left&&dr.left<vr.right;
      if(onScreen&&!d._stale&&wantQuick(doc,px*px*h/w))quick(d,doc,n,Math.min(px,PV_W));
      const t0=performance.now(),buf=await inv('pdf_render',{page:n-1,width:px,prio:onScreen?2:1,raw:true,view:true});
      perfNote(doc,'sharp',performance.now()-t0);
      if(doc!==V.doc||sc!==V.scale||!d.isConnected||!d._vis){d._r=0;return}
      const bmp=await rawBitmap(buf);
      if(doc!==V.doc||sc!==V.scale||!d.isConnected||!d._vis){bmp.close();d._r=0;return}
      const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.style.width=w+'px';c.style.height=h+'px';
      c.getContext('2d',{alpha:false}).drawImage(bmp,0,0);bmp.close();
      d.appendChild(c);d._c=c;d._r=0;d._try=0;dropStale(d);return;
    }
    const pg=await doc.getPage(n);if(doc!==V.doc||sc!==V.scale||!d.isConnected){d._r=0;return}
    const vp=pg.getViewport({scale:sc}),dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(16e6/(vp.width*vp.height))),c=document.createElement('canvas');
    if(!GZ){d.style.width=vp.width+'px';d.style.height=vp.height+'px'} /* a zoom in progress has the page at its own size */
    if(d._stale&&d._stale._scale===sc&&d._stale._dpr===dpr){
      d._c=d._stale;d._stale=null;d._r=0;return;
    }
    c._scale=sc;c._dpr=dpr;
    c.width=Math.floor(vp.width*dpr);c.height=Math.floor(vp.height*dpr);c.style.width=vp.width+'px';c.style.height=vp.height+'px';
    const t=pg.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,transform:dpr!==1?[dpr,0,0,dpr,0,0]:null});
    V.tasks.set(d,t);await t.promise;V.tasks.delete(d);d.appendChild(c);d._c=c;dropStale(d);
  }catch(e){
    /* a picture that failed or was dropped while the page is still wanted is asked for again: a page must never stay white */
    if(doc===V.doc&&d.isConnected&&d._vis&&!d._c&&(d._try=(d._try||0)+1)<=5){d._r=0;setTimeout(()=>{if(doc===V.doc&&d.isConnected&&d._vis&&!d._c)draw(d)},80*d._try);return}
  }
  d._r=0;
}
/* the small picture asked for ahead of the sharp one (the engine draws it first) */
async function quick(d,doc,n,width){
  try{const t0=performance.now(),buf=await inv('pdf_render',{page:n-1,width,prio:3,raw:true,view:true});perfNote(doc,'quick',performance.now()-t0);
    if(doc!==V.doc||!d.isConnected||d._c||d._stale)return;
    const bmp=await rawBitmap(buf);if(doc!==V.doc||!d.isConnected||d._c||d._stale){bmp.close();return}
    const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.getContext('2d',{alpha:false}).drawImage(bmp,0,0);bmp.close();
    pvPut(doc,n,c);c._pv=1;c.style.width='100%';c.style.height='100%';d.insertBefore(c,d.firstChild);d._stale=c;
  }catch(e){}
}
/* sharp zoom: when a page needs more pixels than one canvas can hold, redraw only the part you are looking at at full detail */
let hiT=0,hiTok=0,pjDoc=null,pjFor=null;
const clearHi=d=>d.querySelectorAll('.hr').forEach(x=>{x.width=x.height=0;x.remove()});
function lowRes(r,dpr){return (V.native&&r.width*dpr>4000)||r.width*r.height*dpr*dpr>16e6}
function schedHi(){clearTimeout(hiT);hiT=setTimeout(hiRender,140)}
async function hiDoc(){
  if(!V.native)return V.doc;if(pjDoc&&pjFor===V.doc)return pjDoc;
  disposePdf(pjDoc);pjDoc=null;
  const bytes=await workBytes();pjDoc=await pj().getDocument({data:bytes.slice(),password:V.pwd||undefined}).promise;pjFor=V.doc;return pjDoc}
async function hiRender(){
  if(!V.doc||GZ)return;const v=$('#viewer'),R=v.getBoundingClientRect(),dpr=window.devicePixelRatio||1,sc=V.scale,tok=++hiTok,need=[];
  for(const d of pages()){const r=d.getBoundingClientRect();
    if(r.bottom<R.top||r.top>R.bottom||r.right<R.left||r.left>R.right||!lowRes(r,dpr)){if(r.bottom<R.top-2000||r.top>R.bottom+2000||!lowRes(r,dpr))clearHi(d);continue}
    const m=120,x=Math.max(0,R.left-r.left-m),y=Math.max(0,R.top-r.top-m),x1=Math.min(r.width,R.right-r.left+m),y1=Math.min(r.height,R.bottom-r.top+m);
    if(x1>x&&y1>y)need.push([d,x,y,x1-x,y1-y])}
  if(!need.length)return;
  try{
    /* the engine draws just the part in view, from the file (no copy of the document in the page) */
    if(V.native){
      for(const[d,x,y,w,h]of need){
        let k=dpr;if(w*h*k*k>16e6)k=Math.sqrt(16e6/(w*h));
        const buf=await inv('pdf_tile',{page:+d.dataset.n-1,scale:sc*k,x:Math.floor(x*k),y:Math.floor(y*k),w:Math.ceil(w*k),h:Math.ceil(h*k)});
        if(tok!==hiTok||sc!==V.scale||!d.isConnected)return;
        const bmp=await rawBitmap(buf),c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.className='hr';
        c.style.cssText='position:absolute;left:'+(Math.floor(x*k)/k)+'px;top:'+(Math.floor(y*k)/k)+'px;width:'+(bmp.width/k)+'px;height:'+(bmp.height/k)+'px;z-index:1;pointer-events:none';
        c.getContext('2d',{alpha:false}).drawImage(bmp,0,0);bmp.close();clearHi(d);d.appendChild(c);
      }
      return;
    }
    const doc=await hiDoc();if(!doc||tok!==hiTok)return;
    for(const[d,x,y,w,h]of need){
      let k=dpr;if(w*h*k*k>16e6)k=Math.sqrt(16e6/(w*h));
      const pg=await doc.getPage(+d.dataset.n);if(tok!==hiTok||sc!==V.scale||!d.isConnected)return;
      const vp=pg.getViewport({scale:sc}),c=document.createElement('canvas');c.width=Math.ceil(w*k);c.height=Math.ceil(h*k);c.className='hr';
      c.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px;z-index:1;pointer-events:none';
      await pg.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,transform:[k,0,0,k,-x*k,-y*k]}).promise;
      if(tok!==hiTok||sc!==V.scale||!d.isConnected)return;clearHi(d);d.appendChild(c);
    }
  }catch(e){}
}
function dropStale(d){if(d._stale){d._stale.width=d._stale.height=0;d._stale.remove();d._stale=null}}
function undraw(d){if(d._c&&V.native&&V.doc)pvPut(V.doc,+d.dataset.n,d._c);dropStale(d);clearHi(d);const t=V.tasks.get(d);if(t){t.cancel();V.tasks.delete(d)}if(d._c){d._c.width=d._c.height=0;d._c.remove();d._c=null}}
/* V-01 page display: 'cont' (continuous, default), 'single' (one page at a time), 'two' (two
   pages side by side) and 'cover' (two pages, the first on its own like a book cover) */
const viewCols=()=>V.view==='two'||V.view==='cover'?2:1;
function showSingle(n){const c=pages();if(!c.length)return;n=Math.min(c.length,Math.max(1,n|0));
  for(const d of c)d.classList.toggle('cur',+d.dataset.n===n);
  $('#viewer').scrollTop=0;if(n!==V.cur){V.cur=n;mark();saveRp();if(!calmMotion())c[n-1].animate([{opacity:.35},{opacity:1}],{duration:140,easing:'ease-out'})}if(document.activeElement!==$('#pg'))$('#pg').value=n}
/* before scrolling to a spot on page n (search hits, markup list): in single-page view it must be the page shown */
function ensurePage(n){if(V.view==='single'&&V.cur!==n)showSingle(n)}
function upd(){
  const v=$('#viewer'),c=v.children;if(!c.length)return;
  if(V.view==='single'){if(!v.querySelector('.pg.cur'))showSingle(V.cur);if(document.activeElement!==$('#pg'))$('#pg').value=V.cur;return}
  let lo=GZ?GZ.a:0,hi=(GZ?GZ.b:c.length)-1;const y=v.scrollTop+v.clientHeight/3;
  while(lo<hi){const m=(lo+hi+1)>>1;if(c[m].offsetTop<=y)lo=m;else hi=m-1}
  /* A spread has two pages with the same offsetTop. Keep the selected
     member of the pair, and choose the first when entering a new row. */
  if(viewCols()===2&&c[lo]){
    if(c[V.cur-1]?.offsetTop===c[lo].offsetTop)lo=V.cur-1;
    else if(lo>0&&c[lo-1].offsetTop===c[lo].offsetTop)lo--;
  }
  const n=lo+1;if(n!==V.cur){V.cur=n;mark();saveRp()}
  if(document.activeElement!==$('#pg'))$('#pg').value=n;
}
function mark(){const o=document.querySelector('.th.on');if(o)o.classList.remove('on');const t=document.querySelector('.th[data-n="'+V.cur+'"]');if(t){t.classList.add('on');if(!$('#side').hidden&&!$('#thumbs').hidden){const r=t.getBoundingClientRect(),p=$('#thumbs').getBoundingClientRect();if(r.top<p.top||r.bottom>p.bottom)t.scrollIntoView({block:'center'})}}}
function goTo(n){if(!V.doc)return;if(GZ)zoomCommit();glideStop();window.RasmDesk?.remember?.(n);n=Math.min(V.doc.numPages,Math.max(1,n|0));if(V.view==='single'){showSingle(n);return}$('#viewer').scrollTop=pages()[n-1].offsetTop-8;
  /* Explicit navigation can switch within one row without a scroll event. */
  if(viewCols()===2&&V.cur!==n){V.cur=n;mark();saveRp();if(document.activeElement!==$('#pg'))$('#pg').value=n}
}
function zoom(f){if(!V.doc)return;if(GZ)zoomCommit();const v=$('#viewer'),r=v.scrollTop/v.scrollHeight;if(f)V.fit=false,V.fitMode=null,V.scale=Math.min(6,Math.max(.2,V.scale*f));else V.fit=true,V.fitMode='w';fitScale();build();v.scrollTop=r*v.scrollHeight}
function setFit(m){if(!V.doc)return;if(GZ)zoomCommit();const v=$('#viewer'),r=v.scrollTop/v.scrollHeight;V.fitMode=m;
  if(m==='w'||m==='p')V.fit=true;else{V.fit=false;V.scale=m==='a4'?793.7/V.base.width:1}
  fitScale();build();const d=pages()[V.cur-1];if(m==='p'&&d)v.scrollTop=d.offsetTop-12;else v.scrollTop=r*v.scrollHeight}
/* keep the spot under the pointer fixed while the pages change size (pages are centred and have gaps, so plain scroll maths drifts) */
function anchorAt(cx,cy){const v=$('#viewer');let best=null,bd=1e9;
  const all=v.children,to=GZ?GZ.b:all.length;for(let i=GZ?GZ.a:0;i<to;i++){const d=all[i],r=d.getBoundingClientRect(),dy=cy<r.top?r.top-cy:cy>r.bottom?cy-r.bottom:0;if(dy<bd){bd=dy;best=d;if(!dy)break}}
  if(!best)return()=>{};const r=best.getBoundingClientRect(),fx=(cx-r.left)/(r.width||1),fy=(cy-r.top)/(r.height||1);
  return()=>{const q=best.getBoundingClientRect();v.scrollLeft+=q.left+fx*q.width-cx;v.scrollTop+=q.top+fy*q.height-cy}}
function zoomAt(f,cx,cy){if(!V.doc)return;const v=$('#viewer'),old=V.scale,ns=Math.min(6,Math.max(.2,old*f));if(ns===old)return;
  const fix=anchorAt(cx,cy);V.fit=false;V.fitMode=null;V.scale=ns;fitScale();build();fix()}
// A resize during form loading belongs to the upcoming first layout.
function relayout(){if(GZ)zoomCommit();if(V.doc&&V.fit&&$('#viewer')._doc===V.doc){const old=V.scale;fitScale();if(old!==V.scale)build()}}
/* ---------- smooth zoom and page moves ----------
   While a zoom runs the pages are only stretched; they are laid out and drawn sharply once, when it
   ends. A pinch follows the fingers (zoomLive); a wheel notch or a zoom button sets a size to reach
   and the pages glide to it (zoomGlide), further notches moving the goal. In a long document only the
   pages around the view take part: the others are set aside and a margin of the same height stands in
   for them, so a step costs the same with 10 pages or 1000. */
const calmMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const GZ_NEAR=40;
let GZ=null;
function zoomStart(){
  const v=$('#viewer'),c=[...v.children],n=c.length,g=GZ={s0:V.scale,f:1,t:0,raf:0,to:0,a:0,b:n,up:0,down:0};
  glideStop();
  for(const d of c){clearHi(d);d._w0=parseFloat(d.style.width);d._h0=parseFloat(d.style.height)}
  if(V.view!=='cont'||n<=GZ_NEAR*2+20)return;
  g.gap=parseFloat(getComputedStyle(c[0]).marginBottom)||0;
  g.a=Math.max(0,V.cur-1-GZ_NEAR);g.b=Math.min(n,V.cur+GZ_NEAR);
  const st=v.scrollTop;
  c.forEach((d,i)=>{if(i<g.a)g.up+=d._h0;else if(i>=g.b)g.down+=d._h0;else return;d.style.display='none'});
  zoomPad(1);v.scrollTop=st;
}
function zoomPad(f){const g=GZ,c=$('#viewer').children;if(!g.up&&!g.down)return;
  c[g.a].style.marginTop=g.up*f+g.a*g.gap+'px';c[g.b-1].style.marginBottom=g.down*f+(c.length-g.b+1)*g.gap+'px'}
/* forget the zoom in progress and put the pages set aside back */
function zoomDrop(){if(!GZ)return;const g=GZ,v=$('#viewer');GZ=null;clearTimeout(g.t);cancelAnimationFrame(g.raf);
  if(g.up||g.down){for(const d of v.children){d.style.marginTop=d.style.marginBottom='';if(d.style.display==='none')d.style.display=''}}}
function zoomStep(ns,cx,cy){
  const v=$('#viewer'),g=GZ,nf=ns/g.s0;if(nf===g.f)return;
  const fix=anchorAt(cx,cy);
  for(let i=g.a;i<g.b;i++){const d=v.children[i];d.style.width=d._w0*nf+'px';d.style.height=d._h0*nf+'px';const c=d._c;if(c){c.style.width='100%';c.style.height='100%'}}
  zoomPad(nf);g.f=nf;fix();$('#zv').textContent=Math.round(ns*100)+'%';
}
const zoomClamp=s=>Math.min(6,Math.max(.2,s));
function zoomLive(f,cx,cy){
  if(!V.doc)return;if(!GZ)zoomStart();
  cancelAnimationFrame(GZ.raf);GZ.raf=0;GZ.to=0;
  zoomStep(zoomClamp(GZ.s0*GZ.f*f),cx,cy);
  clearTimeout(GZ.t);GZ.t=setTimeout(zoomCommit,180);
}
/* wait: how long after reaching the size the sharp redraw waits for another step (ms) */
function zoomGlide(f,cx,cy,wait=0){
  if(!V.doc)return;
  if(calmMotion()){zoomLive(f,cx,cy);return}
  if(!GZ)zoomStart();const g=GZ;clearTimeout(g.t);
  g.to=zoomClamp((g.to||g.s0*g.f)*f);g.cx=cx;g.cy=cy;g.wait=wait;
  if(g.raf)return;let last=performance.now();
  const step=()=>{if(GZ!==g)return;const now=performance.now(),dt=Math.min(64,Math.max(1,now-last));last=now;
    const cur=g.s0*g.f,left=Math.log(g.to/cur);
    if(Math.abs(left)>.004){zoomStep(cur*Math.exp(left*(1-Math.exp(-dt/45))),g.cx,g.cy);g.raf=requestAnimationFrame(step);return}
    zoomStep(g.to,g.cx,g.cy);g.raf=0;g.t=setTimeout(zoomCommit,g.wait)};
  g.raf=requestAnimationFrame(step);
}
/* the zoom buttons and Ctrl+Plus / Minus: the middle of the view stays where it is */
function zoomButton(f){const R=$('#viewer').getBoundingClientRect();zoomGlide(f,R.left+R.width/2,R.top+R.height/2,120)}
function zoomCommit(){
  if(!GZ)return;const v=$('#viewer'),g=GZ;if(g.to)zoomStep(g.to,g.cx,g.cy);
  const sl=v.scrollLeft,st=v.scrollTop,s=g.to||g.s0*g.f;zoomDrop();V.fit=false;V.fitMode=null;V.scale=s;fitScale();build();v.scrollLeft=sl;v.scrollTop=st;
}
/* Short moves (next page, a screen down) glide; a far page is shown at once, so nobody waits for a
   ride through the document. The glide gives way as soon as anything else scrolls the view. */
let SG=null;
function glideStop(){if(SG){cancelAnimationFrame(SG.raf);SG=null}}
function glideTo(top,page=0,far=2.5){
  const v=$('#viewer');top=Math.max(0,Math.min(top,v.scrollHeight-v.clientHeight));
  if(calmMotion()||Math.abs(top-v.scrollTop)>v.clientHeight*far){glideStop();v.scrollTop=top;upd();return}
  if(SG){SG.to=top;SG.page=page;return}
  const g=SG={to:top,page,at:v.scrollTop,seen:v.scrollTop,doc:V.doc,raf:0};let last=performance.now();
  const step=()=>{if(SG!==g)return;
    if(g.doc!==V.doc||GZ||Math.abs(v.scrollTop-g.seen)>2){SG=null;return}
    const now=performance.now(),dt=Math.min(64,Math.max(1,now-last));last=now;
    g.at+=(g.to-g.at)*(1-Math.exp(-dt/50));if(Math.abs(g.to-g.at)<.8)g.at=g.to;
    v.scrollTop=g.at;g.seen=v.scrollTop;if(g.at===g.to){SG=null;return}
    g.raf=requestAnimationFrame(step)};
  g.raf=requestAnimationFrame(step);
}
function glideBy(dy){const v=$('#viewer');if(GZ)zoomCommit();glideTo((SG?SG.to:v.scrollTop)+dy)}
/* goTo for a person's own move: arrows, a page number, a thumbnail, a bookmark */
function goSmooth(n){
  if(!V.doc)return;if(GZ)zoomCommit();
  if(V.view==='single'){goTo(n);return}
  n=Math.min(V.doc.numPages,Math.max(1,n|0));window.RasmDesk?.remember?.(n);
  /* the page next door glides even when it is much taller than the window (fit width on a wide screen) */
  glideTo(pages()[n-1].offsetTop-8,n,Math.abs(n-V.cur)<=1?6:2.5)}
/* the page a further "next page" counts from: the one being glided to, not the one passing by */
const pageNow=()=>SG&&SG.page||V.cur;
['wheel','touchstart','mousedown'].forEach(k=>$('#viewer').addEventListener(k,glideStop,{passive:true,capture:true}));

/* ---------- sidebar ---------- */
function clearSide(){
  if(V.tio)V.tio.disconnect();V.tio=null;
  const th=$('#thumbs');for(const d of th.children)unthumb(d);
  th.replaceChildren();$('#outline').replaceChildren();sideRequest=null;
}
let sideRequest=null;
function buildSide(){clearSide();ensureSide();hlSoon()}
function ensureSide(){
  if(!V.doc||$('#side').hidden)return;
  const th=$('#thumbs'),ol=$('#outline');
  if(!V.native){if(!th.firstChild)th.innerHTML='<p class="note">Thumbnails and bookmarks are available in the Windows app.</p>';return}
  if(!ol.hidden&&!ol.firstChild&&!sideRequest){
    const doc=V.doc,token=sideRequest={};
    inv('pdf_outline').then(r=>{
      if(doc!==V.doc||token!==sideRequest)return;
      ol.innerHTML=r.length?r.map(x=>'<div class="ol" data-p="'+x[2]+'" style="padding-left:'+(6+x[1]*14)+'px">'+esc(x[0]||'(untitled)')+'</div>').join(''):'<p class="note">This document has no bookmarks.</p>';
    }).catch(()=>{}).finally(()=>{if(sideRequest===token)sideRequest=null});
  }
  if(th.hidden||th.firstChild)return;
  const fr=document.createDocumentFragment(),tw=150;
  for(let i=1;i<=V.doc.numPages;i++){const[w,h]=V.sizes[i-1],d=document.createElement('div');d.className='th';d.dataset.n=i;d.tabIndex=0;d.setAttribute('role','listitem');d.setAttribute('aria-label','Page '+i);d.innerHTML='<div class="im" style="width:'+tw+'px;height:'+Math.round(h/w*tw)+'px"></div><span>'+i+'</span><button class="thm" title="Page options: rotate, move, insert, delete" aria-label="Page '+i+' options">⋯</button>';fr.appendChild(d)}
  th.appendChild(fr);
  const io=V.tio=new IntersectionObserver(es=>es.forEach(e=>{if(io!==V.tio||!e.target.isConnected)return;e.target._vis=e.isIntersecting;e.isIntersecting?thumb(e.target):unthumb(e.target)}),{root:th,rootMargin:'300px 0px'});
  [...th.children].forEach(c=>V.tio.observe(c));mark();

}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* the picture of page d in the viewer once it is drawn, or null when it is not on its way */
async function viewerCanvas(d,doc){const t0=Date.now();
  while(doc===V.doc&&d.isConnected&&Date.now()-t0<15000){
    if(d._c&&d._c.width)return d._c;
    /* (a page just laid out again, after a zoom or the side panel opening, is drawn again a moment later) */
    if(!d._r&&!d._vis&&Date.now()-t0>400)return null;await new Promise(r=>setTimeout(r,60))}
  return null}
function nearView(d){const v=$('#viewer').getBoundingClientRect(),r=d.getBoundingClientRect();return r.bottom>v.top-900&&r.top<v.bottom+900}
async function thumb(d){
  if(d._u||d._r)return;d._r=1;const doc=V.doc,n=+d.dataset.n;
  try{
    /* a page the viewer is drawing anyway: shrink its picture rather than have the engine draw
       the page a second time (a CAD sheet with millions of lines takes most of a second to draw,
       and the thumbnail waited behind the page, doubling the time a drawing took to open) */
    let blob=null;const pv=pages()[n-1];
    if(pv&&(pv._c||pv._r||pv._vis||nearView(pv))){const c=await viewerCanvas(pv,doc);
      if(c){const k=Math.min(1,300/c.width),t=document.createElement('canvas');t.width=Math.max(1,Math.round(c.width*k));t.height=Math.max(1,Math.round(c.height*k));
        const x=t.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(c,0,0,t.width,t.height);blob=await new Promise(r=>t.toBlob(r,'image/png'))}}
    if(!blob&&doc===V.doc&&d.isConnected&&d._vis)blob=new Blob([await inv('pdf_render',{page:n-1,width:300,prio:0})],{type:'image/png'});
    if(doc!==V.doc||!d._vis||!d.isConnected||!blob){d._r=0;return}
    d._u=URL.createObjectURL(blob);const im=document.createElement('img');im.src=d._u;d.firstChild.appendChild(im);
  }catch(e){}
  d._r=0;
}
function unthumb(d){if(d._u){URL.revokeObjectURL(d._u);d._u=null;d.firstChild.innerHTML=''}}
$('#thumbs').onclick=e=>{const t=e.target.closest('.th');if(t)goSmooth(+t.dataset.n)};
$('#outline').onclick=e=>{const t=e.target.closest('.ol');if(t&&+t.dataset.p>=0)goSmooth(+t.dataset.p+1)};
document.querySelectorAll('#side .tabs button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('#side .tabs button').forEach(x=>x.classList.toggle('on',x===b));
  $('#thumbs').hidden=b.dataset.s!=='thumbs';$('#outline').hidden=b.dataset.s!=='outline';$('#hls').hidden=b.dataset.s!=='hls';ensureSide();if(b.dataset.s==='hls')hlBuild()});
function toggleSide(){if(!V.doc)return;$('#side').hidden=!$('#side').hidden;relayout();ensureSide();hlSoon()}
/* ---------- markups list: every markup in one place, filter, jump, copy, export ---------- */
var hlSort='page',hlF='all',hlT=0;
const hlOn=()=>!$('#side').hidden&&!$('#hls').hidden;
function hlSoon(){if(!hlOn())return;clearTimeout(hlT);hlT=setTimeout(hlBuild,200)}
const MKT={tedit:'Text edit',hl:'Highlight',ul:'Underline',st:'Strikethrough',text:'Text note',callout:'Callout',pen:'Pen',line:'Line',arrow:'Arrow',rect:'Rectangle',ellipse:'Ellipse',count:'Count'};
const MKG={all:'All markup',hl:'Highlights',note:'Notes and callouts',shape:'Shapes and pen',meas:'Measure and count',stamp:'Stamps and signatures'};
const mkGroup=a=>({tedit:'note',hl:'hl',ul:'hl',st:'hl',text:'note',callout:'note',meas:'meas',count:'meas',img:'stamp'})[a.type]||'shape';
const mkKind=a=>a.type==='img'?(a.kind==='sig'?'Signature':'Stamp'):a.type==='meas'?(a.kind==='area'?'Area':'Length'):a.cloud?'Cloud':MKT[a.type]||a.type;
const hlTop=a=>bboxOf(a)[3],hlLeft=a=>bboxOf(a)[0],hlCmp=(x,y)=>x.a.p-y.a.p||hlTop(y.a)-hlTop(x.a)||hlLeft(x.a)-hlLeft(y.a)||x.a.id-y.a.id;
async function hlText(a){
  if(!V.native||!a.rects)return'';const ch=await pageText(a.p);if(!ch||!ch.length)return'';
  let s='',prev=-2;
  for(let i=0;i<ch.length;i++){const c=ch[i];if(c[3]-c[1]<=0)continue;const cx=(c[1]+c[3])/2,cy=(c[2]+c[4])/2;
    if(a.rects.some(r=>cx>=r[0]&&cx<=r[2]&&cy>=r[1]&&cy<=r[3])){if(prev>=0&&i-prev>1)s+=' ';s+=c[0];prev=i}}
  return s.replace(/\s+/g,' ').trim()}
function measLabel(a){const k=calFor(a.p),pts=a.pts||[];if(!k)return'Scale not set';
  if(a.kind==='area')return pts.length>2?areaDimensions(pts,k):'';
  return pts.length>1?fmtNum(dist(pts[0],pts[1])*k.k)+' '+k.unit:''}
async function mkContent(a){
  switch(a.type){
    case'hl':case'ul':case'st':return await hlText(a);
    case'text':case'callout':return String(a.text||'').replace(/\s+/g,' ').trim();
    case'tedit':return String(a.text||''); // Never copy the prior wording into a review register.
    case'meas':return measLabel(a);
    case'count':return'No. '+cntNo(a);
    case'img':return a.label||'';
  }return''}
async function mkRows(){const doc=V.doc,rows=await Promise.all(V.ann.map(async a=>({a,k:mkKind(a),g:mkGroup(a),t:await mkContent(a)})));return doc===V.doc?rows.sort(hlCmp):null}
async function hlBuild(){
  const box=$('#hls'),doc=V.doc;if(!doc)return;
  const all=await mkRows();if(!all||doc!==V.doc)return;
  const rows=hlF==='all'?all:all.filter(r=>r.g===hlF),keep=box.scrollTop;box._rows=rows;box._doc=doc;
  const item=r=>'<div class="hi" data-id="'+esc(r.a.id)+'"><i style="background:'+esc(r.a.c||'#888')+'"></i><div class="tx"><b class="k"><bdi data-keep>#'+esc(r.a.id)+'</bdi> '+esc(r.k)+'</b>'+esc(r.t)+'</div><span class="pn">p. '+esc(r.a.p)+'</span><button class="x" title="Delete">✕</button></div>';
  const has=g=>all.some(r=>r.g===g);
  let h='<div class="hh"><select id="hF" title="Show">'+Object.keys(MKG).filter(k=>k==='all'||k===hlF||has(k)).map(k=>'<option value="'+k+'"'+(k===hlF?' selected':'')+'>'+MKG[k]+'</option>').join('')+'</select>'
    +'<button id="hSort" title="Change order">'+{page:'By page',type:'By type',color:'By colour'}[hlSort]+'</button></div>'
    +'<div class="hh"><span>'+rows.length+(rows.length===1?' item':' items')+'</span><button id="hCopy" title="Copy the text of these items">Copy</button>'+(WINDOWS?'<button id="hCsv" title="Save this list as a spreadsheet (opens in Excel)">CSV</button><button id="hExcel" title="Save this list as an Excel workbook">Excel</button>':'<button id="hCsv" title="Save this list as a spreadsheet (opens in Excel)">Export</button>')+'</div>';
  const cnt=all.filter(r=>r.a.type==='count');
  if(cnt.length&&(hlF==='all'||hlF==='meas')){const m=new Map();cnt.forEach(r=>m.set(r.a.c,(m.get(r.a.c)||0)+1));
    h+='<div class="cs">Count totals:'+[...m].map(([c,n])=>'<span><i style="background:'+esc(c)+'"></i>'+n+'</span>').join('')+'</div>'}
  if(!all.length)h+='<p class="note">No markup yet. Highlights, notes, shapes, measurements and stamps you add are listed here.</p>';
  else if(!rows.length)h+='<p class="note">Nothing of this kind yet.</p>';
  else if(hlSort==='page')h+=rows.map(item).join('');
  else{const key=hlSort==='type'?r=>r.k:r=>r.a.c,g=new Map();rows.forEach(r=>{const k=key(r);if(!g.has(k))g.set(k,[]);g.get(k).push(r)});
    g.forEach((v,k)=>{h+='<div class="gh">'+(hlSort==='color'?'<i style="background:'+esc(k)+'"></i>':'<b>'+esc(k)+'</b>')+' '+v.length+'</div>'+v.map(item).join('')})}
  box.innerHTML=h;box.scrollTop=keep}
const csvCell=v=>{v=String(v==null?'':v);if(/^\s*[=+@-]|^[\t\r\n]/.test(v))v="'"+v;return/[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
/* LIFE-01: one export at a time (a double click never asks twice where to save), and the list is
   always the one of the document on screen */
let exporting=false;
async function exportMarkups(rows,excel=false){
  if(exporting)return;
  if(!rows.length){toast('Nothing to export',2000);return}
  exporting=true;try{await exportMarkups1(rows,excel)}finally{exporting=false}}
async function exportMarkups1(rows,excel){
  // The mark's PDF/draft ID survives filtering, reordering, saving and re-opening.
  // Keep the six original columns in place. Units are separate from numeric cells.
  const L=[['No.','Page','Type','Content','Colour','Created','Length','Area','Perimeter','Count','Length unit','Area unit']];
  for(const {a,k,t} of rows){
    const content=a.type==='tedit'?String(a.text||''):t;
    L.push([a.id,a.p,k,content,a.c||'',a.ts?new Date(a.ts).toLocaleString('en-GB'):'',...markupQuantities(a)]);
  }
  const bytes=excel?reviewWorkbook(L):new TextEncoder().encode('\ufeff'+L.map(x=>x.map(csvCell).join(',')).join('\r\n')+'\r\n');
  const nm=((V.src&&V.src.name)||'document').replace(/\.pdf$/i,'')+'-markups.'+(excel?'xlsx':'csv');
  try{await save(bytes,nm,excel?{ext:'xlsx',label:'Excel',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}:{ext:'csv',label:'CSV spreadsheet',mime:'text/csv'});toast('Exported '+rows.length+(rows.length===1?' item':' items'),3000)}
  catch(e){if(!/cancel/i.test(e.message||''))toast('Could not save the file',3000)}}
$('#hls').addEventListener('change',e=>{if(e.target.id==='hF'){hlF=e.target.value;hlBuild()}});
$('#hls').onclick=e=>{
  const box=$('#hls'),rows=box._doc===V.doc&&box._rows||[];
  if(e.target.id==='hSort'){hlSort={page:'type',type:'color',color:'page'}[hlSort];hlBuild();return}
  if(['hCsv','hExcel'].includes(e.target.id)){const xl=WINDOWS&&e.target.id==='hExcel';
    if(box._doc!==V.doc){const doc=V.doc;mkRows().then(all=>{if(all&&doc===V.doc)exportMarkups(hlF==='all'?all:all.filter(r=>r.g===hlF),xl)});return}
    exportMarkups(rows,xl);return}
  if(e.target.id==='hCopy'){const t=rows.filter(r=>r.t).map(r=>'[p. '+r.a.p+'] '+r.k+': '+r.t).join('\n');
    if(!t){toast('No text to copy',2000);return}navigator.clipboard.writeText(t).then(()=>toast('Copied '+t.split('\n').length+' items',2000)).catch(()=>{});return}
  const it=e.target.closest('.hi');if(!it)return;const a=V.ann.find(x=>x.id===+it.dataset.id);if(!a)return;
  if(e.target.closest('.x')){selectAnn(a.id);delSel();return}
  if(V.tool!=='select')setTool('select');
  selectAnn(a.id);ensurePage(a.p);$('#viewer').scrollTop=Math.max(0,pages()[a.p-1].offsetTop+(pageH(a.p)-hlTop(a))*V.scale-90)};

/* ---------- print (renders each page as an image so prints match the screen) ---------- */
/* LIFE-01: each run has a generation number. Cancel (or closing the dialog any way) ends the run
   at once: its pages are dropped when they come back, it never prints and never touches the
   dialog again, so Print can be opened and run again straight away. */
let printing=false,printGen=0,printFinal=0;
function openPrint(){if(!V.doc||$('#dPrint').open)return;
  if(printing){printGen++;printing=false}
  $('#prN').textContent=pages().length;$('#prMkRow').hidden=!V.ann.length;$('#prMsg').textContent='';$('#prGo').disabled=false;$('#dPrint').showModal()}
async function printCanvas(n,withMarks){
  const w=pageW(n),h=pageH(n),s=Math.min(200/72,3400/Math.max(w,h)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
  const x=c.getContext('2d',{alpha:false});x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  if(V.doc.native){const buf=await inv('pdf_render',{page:n-1,width:Math.min(c.width,4096),prio:1,raw:true});
    const bmp=await rawBitmap(buf);x.drawImage(bmp,0,0,c.width,c.height);bmp.close()}
  else{const pg=await V.doc.getPage(n),vp=pg.getViewport({scale:c.width/pg.getViewport({scale:1}).width});await pg.render({canvasContext:x,viewport:vp}).promise}
  /* text edits are part of the page, so they print with or without markup */
  if(withMarks?V.ann.some(a=>a.p===n):V.ann.some(a=>a.p===n&&a.type==='tedit')){
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="'+c.width+'" height="'+c.height+'">'+(withMarks?annInner(n,true):V.ann.filter(a=>a.p===n&&a.type==='tedit').map(a=>annEl(a,h)).join(''))+'</svg>';
    x.drawImage(await loadImg('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)),0,0,c.width,c.height)}
  return c}
$('#bPrint').onclick=openPrint;
/* Android: send the open PDF to another app (WhatsApp, Gmail…) with the system share sheet */
async function shareDoc(){
  if(!T||!V.doc||!V.src)return;
  if(V.dirty){toast('Save first so the shared copy has your changes',7000,{label:'Save',fn:saveInPlace});return}
  const name=V.src.name||'document.pdf',e=encodeURIComponent;
  try{
    if(V.workPath||V.src._path)await T.core.invoke('phone_share',{},{headers:{path:e(V.workPath||V.src._path),name:e(name)}});
    else await T.core.invoke('phone_share',await rawBody(new Uint8Array(await V.src.arrayBuffer())),{headers:{name:e(name)}});
  }catch(err){toast('Could not share: '+errMsg(err),6000)}}
if(ANDROID&&T){$('#bShare').hidden=false;$('#bShare').onclick=shareDoc}
$('#prX').onclick=$('#prCancel').onclick=()=>$('#dPrint').close();
$('#dPrint').addEventListener('close',()=>{if(printing&&printFinal!==printGen){printGen++;printing=false;$('#prGo').disabled=false;$('#prMsg').textContent=''}});
$('#prRange').addEventListener('focus',()=>{document.querySelector('input[name=prR][value=rng]').checked=true});
$('#prGo').onclick=async()=>{
  if(printing||!V.doc)return;const N=pages().length,m=document.querySelector('input[name=prR]:checked').value,msg=$('#prMsg');let idx;
  try{idx=m==='all'?[...Array(N).keys()]:m==='cur'?[V.cur-1]:parseRanges($('#prRange').value,N)}catch(e){msg.textContent=e.message;return}
  const old=$('#printArea');if(old)old.remove();
  const gen=++printGen,doc=V.doc,live=()=>gen===printGen&&V.doc===doc&&$('#dPrint').open;
  printing=true;$('#prGo').disabled=true;const area=document.createElement('div'),urls=[],marks=$('#prMk').checked&&!$('#prMkRow').hidden;area.id='printArea';
  const cleanup=()=>{area.remove();urls.forEach(u=>URL.revokeObjectURL(u))};
  try{
    for(let i=0;i<idx.length;i++){
      if(!live())throw Error('cancel');
      msg.textContent='Preparing page '+(i+1)+' of '+idx.length+'…';
      const c=await printCanvas(idx[i]+1,marks);if(!live()){c.width=c.height=0;throw Error('cancel')}
      const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.92));c.width=c.height=0;if(!b)throw Error('no image');if(!live())throw Error('cancel');
      const u=URL.createObjectURL(b);urls.push(u);
      const pp=document.createElement('div'),im=new Image();pp.className='pp';im.src=u;pp.append(im);area.append(pp)}
    document.body.append(area);
    await Promise.all([...area.querySelectorAll('img')].map(im=>im.decode().catch(()=>{})));
    if(!live())throw Error('cancel');
    printFinal=gen;$('#dPrint').close();await new Promise(r=>setTimeout(r,60));
    if(gen!==printGen||V.doc!==doc)throw Error('cancel');
    window.addEventListener('afterprint',cleanup,{once:true});
    window.print();
  }catch(e){cleanup();if(gen===printGen){if(V.doc!==doc){msg.textContent='Another document was opened. Nothing was printed.';$('#prN').textContent=pages().length;$('#prMkRow').hidden=!V.ann.length}else if(e.message!=='cancel')msg.textContent='Could not prepare the pages for printing.'}}
  finally{if(gen===printGen){printing=false;$('#prGo').disabled=false}}};

/* ---------- overlays: search hits + text selection ---------- */
function paintPage(n){
  const d=pages()[n-1];if(!d)return;const s=V.scale,H=pageH(n);let h='';
  const W=pageW(n),pc=v=>(+v.toFixed(4))+'%',box=(l,b,r,t,c)=>'<i class="'+c+'" style="left:'+pc(l/W*100)+';top:'+pc((H-t)/H*100)+';width:'+pc((r-l)/W*100)+';height:'+pc((t-b)/H*100)+'"></i>';
  V.hits.forEach((x,i)=>{if(x[0]===n-1)h+=box(x[1],x[2],x[3],x[4],i===V.hi?'hit cur':'hit')});
  selLines(n).forEach(g=>h+=box(g.l,g.b,g.r,g.t,'sel'));
  /* not d.firstChild: a page drawn again (zoom, window size, search bar, another tab) keeps its old
     picture in front of the overlay, and what was painted "into" the picture never showed */
  d.querySelector('.ov').innerHTML=h;
}
function paintAll(){const set=new Set(V.hits.map(x=>x[0]+1));if(V.sel)set.add(V.sel.n);set.forEach(paintPage)}
function selLines(n){
  if(!V.sel||V.sel.n!==n)return[];
  const ch=V.cache.get(n)||[],lo=Math.min(V.sel.a,V.sel.b),hi=Math.max(V.sel.a,V.sel.b);
  const ws=c=>/^\s*$/.test(c[0]);const med=a=>{a=a.slice().sort((x,y)=>x-y);return a[a.length>>1]};
  const lines=[];
  for(let i=lo;i<=hi;i++){const c=ch[i];if(!c||c[3]-c[1]<=0||c[4]-c[2]<=0)continue;
    if(ws(c))continue;
    const mid=(c[2]+c[4])/2;
    /* join ANY existing line whose band holds this character (text order may jump between cells) */
    let g=null;for(const L of lines){const m=(L.ref[0]+L.ref[1])/2;if(mid>L.ref[0]&&mid<L.ref[1]||m>c[2]&&m<c[4]){g=L;break}}
    if(g)g.cs.push(c);else lines.push({ref:[c[2],c[4]],cs:[c]})}
  const out=[];
  for(const L of lines){
    const cs=L.cs.slice().sort((x,y)=>x[1]-y[1]);
    const b=med(cs.map(c=>c[2])),t=med(cs.map(c=>c[4])),gap=Math.max(4*(t-b),1);
    let seg=null;
    const flush=()=>{if(seg)out.push({l:seg.l,r:seg.r,b,t});seg=null};
    for(const c of cs){if(seg&&c[1]-seg.r>gap)flush();if(!seg)seg={l:c[1],r:c[3]};else{seg.l=Math.min(seg.l,c[1]);seg.r=Math.max(seg.r,c[3])}}
    flush()}
  return out;
}
/* tables exported column by column come out of PDFium in a jumbled order: put them in reading order */
function readingOrder(ch){
  const ok=ch.filter(c=>c[3]-c[1]>0&&c[4]-c[2]>0);if(ok.length<40)return ch;
  const mid=c=>(c[2]+c[4])/2,h=c=>c[4]-c[2];
  let sw=0,a=null;for(const b of ok){if(a&&Math.abs(mid(a)-mid(b))>.6*Math.max(h(a),h(b)))sw++;a=b}
  const rows=[];[...ok].sort((a,b)=>mid(b)-mid(a)).forEach(c=>{const r=rows.length?rows[rows.length-1]:null;
    if(r&&Math.abs(mid(c)-r.m)<.5*Math.min(h(c),r.h)){r.cs.push(c)}else rows.push({m:mid(c),h:h(c),cs:[c]})});
  if(sw<3*rows.length)return ch;
  const out=[];rows.forEach(r=>{r.cs.sort((a,b)=>a[1]-b[1]);r.cs.forEach((c,i)=>{if(i&&c[1]-r.cs[i-1][3]>1.5*h(c))out.push(['\t',0,0,0,0]);out.push(c)});out.push(['\n',0,0,0,0])});
  return out;
}
/* Arabic stored in visual order (left to right on the page, common in PDFs made without a
   Unicode map) comes out of PDFium backwards: turn each such run round so it reads right */
function fixRtl(ch){
  const ar=c=>c[3]>c[1]&&isAr(c[0]),gl=c=>c[0]===' '||/^[\u064B-\u065F\u0670]$/.test(c[0]);
  let out=null;
  for(let i=0;i<ch.length;){
    if(!ar(ch[i])){i++;continue}
    let j=i+1,last=i,H=ch[i][4]-ch[i][2];
    /* the same line: by the tallest letter so far, as some fonts give each letter a box of its own
       height (a low ر beside a tall ط) */
    while(j<ch.length&&(ar(ch[j])||gl(ch[j]))&&Math.abs((ch[j][2]+ch[j][4])-(ch[last][2]+ch[last][4]))<Math.max(H,ch[j][4]-ch[j][2])*1.5){if(ar(ch[j])){last=j;H=Math.max(H,ch[j][4]-ch[j][2])}j++}
    /* each word by itself: PDFs made by browsers and Office keep some words of a line backwards
       and the next ones not. Then the words, when they too run left to right. */
    const words=[],seg=ch.slice(i,last+1),mid=w=>{const a=w.c.filter(ar);return a.reduce((t,c)=>t+c[1]+c[3],0)/a.length};let was=false;
    for(const c of seg){const sp=c[0]===' ';if(!words.length||sp!==words[words.length-1].sp)words.push({sp,c:[]});words[words.length-1].c.push(c)}
    const dir=x=>{let inc=0,dec=0;for(let k=1;k<x.length;k++){if(x[k]>x[k-1]+.01)inc++;else if(x[k]<x[k-1]-.01)dec++}return inc>dec};
    for(const w of words)if(!w.sp&&dir(w.c.filter(ar).map(c=>c[1]))){w.c.reverse();was=true}
    const real=words.filter(w=>!w.sp&&w.c.some(ar));
    if(real.length>1&&dir(real.map(mid))){words.reverse();was=true}
    if(was){out=out||ch.slice();const o=words.flatMap(w=>w.c);out.splice(i,o.length,...o)}
    i=last+1}
  return out||ch}
const pendingText=new Map();
/* BUG-03: a read on its way belongs to the document it was asked for: another document's page n
   never gets it (it would answer "no text") */
async function pageText(n){
  if(V.cache.has(n))return V.cache.get(n);
  const doc=V.doc,p=pendingText.get(n);
  if(p&&p.doc===doc)return p.task;
  const task=readPageText(n,doc),e={doc,task};pendingText.set(n,e);
  try{return await task}finally{if(pendingText.get(n)===e)pendingText.delete(n)}
}
async function readPageText(n,doc){if(V.cache.has(n))return V.cache.get(n);
  let r=[],bad=false;
  /* a read that failed is not "a page without text": it is tried once more, and never remembered,
     or nothing on this page could be selected until the file is opened again */
  if(V.native)for(let k=0;k<2;k++){try{r=await inv('pdf_text',{page:n-1})||[];bad=false;break}catch(e){r=[];bad=true;if(doc!==V.doc)return []}}
  if(doc!==V.doc)return [];
  if(bad&&!ocrPage(n)){r._err=1;return r}
  /* text read by OCR replaces the page's own text: the user asked for it, and a scan's hidden
     text layer is often wrong (a scanner's poor OCR, fonts without a Unicode map) */
  const o=ocrPage(n);r=o?ocrChars(o):fixRtl(readingOrder(r));V.cache.set(n,r);return r}
const ptOf=(e,d,n)=>{const r=d.getBoundingClientRect();return[(e.clientX-r.left)/V.scale,pageH(n)-(e.clientY-r.top)/V.scale]};
function nearest(ch,p){let bi=0,bd=1e18;for(let i=0;i<ch.length;i++){const c=ch[i];if(c[3]-c[1]<=0)continue;
  const dx=p[0]<c[1]?c[1]-p[0]:p[0]>c[3]?p[0]-c[3]:0,dy=p[1]<c[2]?c[2]-p[1]:p[1]>c[4]?p[1]-c[4]:0,dd=dx*dx+dy*dy*4;
  if(dd<bd){bd=dd;bi=i;if(dd===0)break}}return bi}
function clearSel(){if(V.sel){const n=V.sel.n;V.sel=null;paintPage(n)}}

function selText(){const s=V.sel;if(!s)return'';const ch=V.cache.get(s.n)||[];return cleanText(ch.slice(Math.min(s.a,s.b),Math.max(s.a,s.b)+1).map(c=>c[0]).join(''))}
/* copied text: plain Arabic letters instead of the joined shapes some PDFs keep (ﻣﺮﺣﺒﺎ → مرحبا),
   no control characters */
const cleanText=t=>t.replace(/\r\n?/g,'\n').replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]+/g,x=>x.normalize('NFKC')).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uFEFF]/g,'').replace(/[ \t]+\n/g,'\n');
async function copyText(t){
  if(!t||!t.trim()){toast('No text to copy',2000);return false}
  try{await navigator.clipboard.writeText(t);window.RasmDesk?.copied(t);toast('Copied',1200);return true}catch(e){}
  const a=document.activeElement,ta=document.createElement('textarea');ta.value=t;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;left:-9999px;top:0;opacity:0';
  (document.querySelector('dialog.rd[open]')||($('#tools').open?$('#tools'):document.body)).appendChild(ta);ta.select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}ta.remove();if(a&&a.focus)try{a.focus()}catch(e){}
  if(ok)window.RasmDesk?.copied(t);
  toast(ok?'Copied':'Could not copy the text',ok?1200:3000);return ok}
const copySel=()=>copyText(selText());
/* every word on a page, as if dragged from the first to the last */
async function selectPage(n){if(!V.doc||!n)return false;
  const doc=V.doc,gen=TXG.gen,ch=await pageText(n);
  if(doc!==V.doc||gen!==TXG.gen)return false;
  if(V.selId!=null)selectAnn(null);
  if(!ch.length){toast('This page has no text. Use Tools, Text from scan, to read it.',4000);return false}
  const old=V.sel&&V.sel.n;V.sel={n,a:0,b:ch.length-1,drag:false};if(old&&old!==n)paintPage(old);paintPage(n);return true}

/* ---------- find ---------- */
function showFind(){if(!V.doc)return;$('#findbar').hidden=false;$('#q').focus();$('#q').select();relayout()}
function hideFind(){findTok++;$('#findbar').hidden=true;const old=new Set(V.hits.map(x=>x[0]+1));V.hits=[];V.hi=-1;old.forEach(paintPage);relayout()}
let ft;$('#q').oninput=()=>{clearTimeout(ft);ft=setTimeout(()=>find($('#q').value),250)};
async function find(q){
  const old=new Set(V.hits.map(x=>x[0]+1));V.hits=[];V.hi=-1;old.forEach(paintPage);
  if(!q){findTok++;$('#fc').textContent='';return}
  if(!V.native&&!ocrPageCount()){$('#fc').innerHTML='Search needs <a id="fOcr">OCR</a> on this device';wireOcrLink();return}
  $('#fc').textContent='Searching…';const doc=V.doc,tok=++findTok;
  let hs=[];
  if(V.native){
    /* a slice of pages at a time: pages keep drawing in between, a new query stops this one,
       and the first matches show while the rest of a long document is still being searched */
    const N=doc.numPages,STEP=40;let shown=false;
    for(let a=0;a<N&&hs.length<3000;a+=STEP){
      let r=[];try{r=await inv('pdf_search',{query:q,from:a,count:STEP})}catch(e){r=[]}
      if(tok!==findTok||doc!==V.doc)return;
      if(r.length){hs=hs.concat(r);V.hits=hs;paintAll();if(!shown){shown=true;hit(0)}}
      if(a+STEP<N)$('#fc').textContent=(shown?(V.hi+1)+' / '+hs.length+'+ · ':'')+'Searching… '+Math.round((a+STEP)/N*100)+'%'}
  }
  if(V.ocr)hs=hs.concat(ocrHits(q)).sort((a,b)=>a[0]-b[0]||b[2]-a[2]||a[1]-b[1]);
  if(typeof teFind==='function')hs=teFind(q,hs);
  if(tok!==findTok||q!==$('#q').value)return;
  const keep=V.hi>=0&&V.hits[V.hi];V.hits=hs;
  paintAll();
  if(V.hits.length){const i=keep?Math.max(0,hs.indexOf(keep)):0;V.hi=-1;$('#fc').textContent='';hit(i)}
  else{$('#fc').innerHTML=V.ocr?'No results':'No results · scanned? <a id="fOcr">Run OCR</a>';wireOcrLink()}
}
let findTok=0;
const ocrPageCount=()=>Object.keys(V.ocr&&V.ocr.pages||{}).length;
function wireOcrLink(){const a=$('#fOcr');if(a)a.onclick=()=>showTools('ocr')}
function hit(i){
  const n=V.hits.length;if(!n)return;const prev=V.hi;V.hi=(i+n)%n;const h=V.hits[V.hi];
  if(prev>=0&&V.hits[prev])paintPage(V.hits[prev][0]+1);paintPage(h[0]+1);
  $('#fc').textContent=(V.hi+1)+' / '+n+(n>=3000?'+':'');
  ensurePage(h[0]+1);const d=pages()[h[0]];$('#viewer').scrollTop=d.offsetTop+(pageH(h[0]+1)-h[4])*V.scale-$('#viewer').clientHeight/3;
}
$('#q').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();hit(V.hi+(e.shiftKey?-1:1))}else if(e.key==='Escape')hideFind()};
$('#fNext').onclick=()=>hit(V.hi+1);$('#fPrev').onclick=()=>hit(V.hi-1);$('#fX').onclick=hideFind;


/* ---------- open / recent / drop ---------- */
const recents=()=>{try{return JSON.parse(localStorage.recent||'[]')}catch(e){return[]}};
function remember(f){if(!f._path)return;const r=recents().filter(x=>x.path!==f._path);r.unshift({name:f.name,path:f._path});try{localStorage.recent=JSON.stringify(r.slice(0,6))}catch(e){}}
function showRecent(){const r=recents();$('#rec').innerHTML=r.length?'<div class="rh"><h2>Recent</h2><a href="#" data-clear="1">Clear list</a></div><div class="rl">'+r.map((x,i)=>'<button data-i="'+i+'" title="'+esc(x.path)+'"><span class="rd"><i></i><i></i><i></i></span><span class="rt"><b>'+esc(x.name)+'</b><small data-keep>'+esc(String(x.path).replace(/[\\/][^\\/]*$/,''))+'</small></span></button>').join('')+'</div>':'';showLib()}
$('#rec').onclick=e=>{if(e.target.closest('[data-clear]')){e.preventDefault();try{localStorage.recent='[]'}catch(_){}showRecent();return}const b=e.target.closest('button[data-i]');if(b){const x=recents()[+b.dataset.i];if(x)openNew({name:x.name,_path:x.path})}};
/* ---------- My Library: the user's books, with their cover, the page they stopped on, and
   finished or not. In the app only (it needs the files on disk). The list is kept in browser
   storage; the engine keeps the books readable for good and draws each cover once. ---------- */
const LIB=!!T;
const libGet=()=>{try{const l=JSON.parse(localStorage.lib||'[]');return Array.isArray(l)?l:[]}catch(e){return[]}};
const libPut=l=>{try{localStorage.lib=JSON.stringify(l)}catch(e){}};
/* a book by its path, or by the path it was opened from before it was added (Android keeps its own copy) */
const libOf=(p,l=libGet())=>p?l.find(b=>b.p===p||(b.al||[]).includes(p))||null:null;
const bookTitle=n=>String(n||'').replace(/\.pdf$/i,'')||'Untitled';
let libF='all';try{libF=localStorage.libF||'all'}catch(e){}
const covers=new Map();let covQ=Promise.resolve();
function libState(b){const r=getRp({_path:b.p}),p=Math.max(1,r&&r.p||1),n=b.n||0;
  if(b.done)return{pct:100,txt:'Done reading'};
  if(!b.r)return{pct:0,txt:n?'Not started · '+n+' pages':'Not started'};
  return{pct:n?Math.max(1,Math.min(99,Math.round(p/n*100))):0,txt:n?'Page '+p+' of '+n:'Page '+p}}
function showLib(){const s=$('#lib');if(!s)return;s.hidden=!LIB;if(!LIB)return;
  const all=libGet();$('#empty').classList.toggle('haslib',all.length>0);
  const cnt={all:all.length,reading:all.filter(b=>!b.done).length,done:all.filter(b=>b.done).length};
  if(!cnt.all)libF='all';
  const l=all.filter(b=>libF==='all'||(libF==='done')===!!b.done).sort((a,b)=>(b.o||b.a||0)-(a.o||a.a||0));
  const hue=t=>{let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))%360;return h};
  s.innerHTML='<div class="lh"><h2>My Library</h2><button id="libAdd" class="lbadd">+ Add books</button></div>'+
    (all.length?'<div class="lf" role="tablist">'+[['all','All'],['reading','Reading'],['done','Finished']].map(([k,t])=>'<button role="tab" data-f="'+k+'" aria-selected="'+(k===libF)+'"'+(k===libF?' class="on"':'')+'><span>'+t+'</span><small data-keep>'+cnt[k]+'</small></button>').join('')+'</div>':'')+
    (l.length?'<div class="lg">'+l.map(b=>{const st=libState(b);
      return '<div class="bk'+(b.done?' done':'')+'" data-p="'+esc(b.p)+'"><button class="cv" data-open title="'+esc(b.t)+'" style="--h:'+hue(b.t)+'"><span class="ph" data-keep>'+esc(b.t)+'</span>'+(b.done?'<span class="fin" aria-hidden="true">✓</span>':'')+'</button>'+
        '<div class="bi"><b data-keep title="'+esc(b.t)+'">'+esc(b.t)+'</b><small>'+st.txt+'</small>'+(b.done||!b.r?'':'<span class="bar"><i style="width:'+st.pct+'%"></i></span>')+'</div>'+
        '<button class="bm" data-menu title="Book options" aria-label="Book options">⋯</button></div>'}).join('')+'</div>'
    :'<p class="lempty">'+(all.length?(libF==='done'?'No finished books yet.':'Every book here is finished.'):'Add your books to see their covers here and keep track of where you stopped in each.')+'</p>');
  s.querySelectorAll('.bk').forEach(libCover)}
async function libCover(el){const p=el.dataset.p;let u=covers.get(p);
  if(u===undefined){u=libCoverLoad(p);covers.set(p,u)}
  u=await u;if(!el.isConnected)return;
  if(u==='x'){el.classList.add('miss');const sm=el.querySelector('.bi small');if(sm)sm.textContent='File not found';return}
  if(u){const cv=el.querySelector('.cv'),im=new Image();im.alt='';im.decoding='async';im.onload=()=>cv.classList.add('img');im.src=u;cv.prepend(im)}
  const b=libOf(p);if(b){const sm=el.querySelector('.bi small');if(sm)sm.textContent=libState(b).txt}}
/* one cover at a time: the engine also draws the open document */
function libCoverLoad(p){const r=covQ.then(async()=>{
  try{const buf=await inv('library_cover',{path:p}),u8=buf instanceof ArrayBuffer?new Uint8Array(buf):Uint8Array.from(buf),n=(u8[0]|u8[1]<<8|u8[2]<<16|u8[3]<<24)>>>0;
    const l=libGet(),b=libOf(p,l);if(b&&n&&b.n!==n){b.n=n;libPut(l)}
    return URL.createObjectURL(new Blob([u8.subarray(4)],{type:'image/jpeg'}))}
  catch(e){return /missing|not opened/i.test(String(e&&e.message||e))?'x':null}});
  covQ=r.catch(()=>{});return r}
/* adds a file the user opened; `drop`: its phone cache copy was made only for this */
async function libAdd(p,name,drop){if(!LIB||!p||libOf(p))return false;
  let keep;try{keep=await inv('library_add',{path:p,drop:!!drop})}catch(e){toast(errMsg(e),4000);return false}
  const l=libGet();if(libOf(keep,l))return false;
  const b={p:keep,t:bookTitle(name),a:Date.now()};if(keep!==p)b.al=[p];
  const r=getRp({_path:p});if(r){if(keep!==p)try{localStorage.setItem('rp:'+keep,JSON.stringify(r))}catch(_){}if(r.p>1){b.r=1;b.lp=r.p}}
  if(V.doc&&V.src&&V.src._path===p){b.n=V.doc.numPages;b.r=1;b.o=Date.now();b.lp=V.cur}
  l.unshift(b);libPut(l);return true}
async function libPick(){let ps;try{ps=await inv('pick_pdfs')}catch(e){toast(errMsg(e),4000);return}
  if(!ps||!ps.length)return;let n=0;
  for(const p of ps){if(ps.length>1)toast('Adding '+base(p)+'…',0);if(await libAdd(p,base(p),!(V.src&&V.src._path===p)))n++}
  toast('');if(libF==='done')libF='all';showLib();
  if(n)toast(n===1?'Added to My Library':n+' books added to My Library',2500);else if(ps.length)toast('Already in My Library',2500)}
function libMenu(btn,b){showPop(btn,(b.done?'<button data-lb="undone"><b>Mark as not finished</b><small>Back to Reading</small></button>':'<button data-lb="done"><b>Mark as finished</b><small>Moves it to Finished</small></button>')+
  (b.r?'<button data-lb="restart"><b>Start over</b><small>Next time it opens on page 1</small></button>':'')+
  '<div class="sep"></div><button data-lb="rm"><b>Remove from library</b><small>The original file stays where it is</small></button>');$('#pop')._book=b.p}
async function libAct(a,p){const l=libGet(),b=libOf(p,l);if(!b)return;
  if(a==='done'){b.done=1;b.r=1}
  else if(a==='undone'){b.done=0;const r=getRp({_path:b.p});b.lp=r&&r.p||1}
  else if(a==='restart'){b.done=0;b.r=0;b.lp=0;[b.p,...(b.al||[])].forEach(k=>{try{localStorage.removeItem('rp:'+k)}catch(_){}})}
  else if(a==='rm'){l.splice(l.indexOf(b),1);libPut(l);const u=covers.get(b.p);covers.delete(b.p);Promise.resolve(u).then(x=>{if(x&&x!=='x')URL.revokeObjectURL(x)});
    await inv('library_remove',{path:b.p}).catch(()=>{});showLib();toast('Removed from My Library',2000);return}
  libPut(l);showLib()}
/* called as the reader moves (after the page and zoom are kept): progress, and finished when the
   last page is reached (only on the way there, so "Mark as not finished" sticks) */
function libSeen(){if(!LIB||!V.doc||!V.src||!V.src._path)return;const l=libGet(),b=libOf(V.src._path,l);if(!b)return;
  const n=V.doc.numPages;b.n=n;b.r=1;b.o=Date.now();let fin=false;
  if(!b.done&&n>1&&V.cur>=n&&(b.lp||0)<n){b.done=1;fin=true}
  b.lp=V.cur;libPut(l);if(fin)toast('Finished! Marked as finished in My Library',3500)}
function setHome(on){on=!!on&&!!V.doc;document.body.classList.toggle('home',on);$('#bLib').classList.toggle('on',on);if(on){hidePop();showRecent();$('#empty').scrollTop=0}}
$('#bLib').hidden=!LIB;
$('#bLib').onclick=()=>{if(V.doc)setHome(!document.body.classList.contains('home'));else{showLib();$('#empty').scrollTop=0}};
$('#lib').onclick=e=>{const t=e.target;
  const f=t.closest('[data-f]');if(f){libF=f.dataset.f;try{localStorage.libF=libF}catch(_){}showLib();return}
  if(t.closest('#libAdd')){libPick();return}
  const bk=t.closest('.bk');if(!bk)return;const b=libOf(bk.dataset.p);if(!b)return;
  const m=t.closest('[data-menu]');if(m){if(!$('#pop').hidden&&$('#pop')._book===b.p){hidePop();return}libMenu(m,b);return}
  if(t.closest('[data-open]')){
    if(bk.classList.contains('miss')){toast('This book\'s file was moved or deleted. Remove it, then add it again from its new place.',5000);return}
    setHome(false);if(V.src&&V.src._path===b.p&&V.doc)return;openNew({name:b.t+'.pdf',_path:b.p})}};
const openNew=f=>openTab(f);
async function pick(){
  if(T){const p=await inv('pick_pdf');if(p)openNew({name:base(p),_path:p})}
  else{
    // Begin loading PDF.js while the browser shows the picker. Do not await here:
    // opening the picker needs the original user gesture.
    prepareViewerWorker().catch(()=>{});
    $('#file').click();
  }
}
$('#file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f&&isPdf(f.name))openTab(f)};
async function dropPaths(paths){
  if($('#tools').open&&tt==='images'){const fl=[];for(const p of paths.filter(isImg))fl.push(new File([await inv('read_file',{path:p})],base(p)));addTools(fl);return}
  const pdfs=paths.filter(isPdf);if(!pdfs.length)return;
  if($('#tools').open){addTools(pdfs.map(p=>({name:base(p),_path:p})));return}else for(const q of pdfs)await openNew({name:base(q),_path:q});
}
const ldFile=async p=>new File([await inv('read_file',{path:p})],base(p),{type:'application/pdf'});
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{e.preventDefault();if($('#tools').open&&tt==='images'){addTools([...e.dataTransfer.files]);return}const fs=[...e.dataTransfer.files].filter(f=>isPdf(f.name));if(!fs.length)return;$('#tools').open?addTools(fs):openTab(fs[0])});

/* ---------- toolbar + keys ---------- */
$('#bOpen').onclick=pick;$('#eOpen').onclick=pick;$('#bSide').onclick=toggleSide;$('#bFind').onclick=showFind;
$('#bZm').onclick=()=>zoomButton(1/1.2);$('#bZp').onclick=()=>zoomButton(1.2);$('#bFit').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}if(!V.doc)return;
  const cur=V.fit?(V.fitMode==='p'?'p':'w'):V.fitMode||'',it=(k,t,h)=>'<button data-fit="'+k+'"><b>'+(cur===k?'✓ ':'')+t+'</b><small>'+h+'</small></button>';
  showPop(b,it('w','Fit width','Page fills the window width')+it('p','Fit page','Whole page visible at once')+(TOUCH?'':it('a4','A4 size','21 cm wide, like printed paper')+it('1','Actual size','100% · original PDF size'))+'<div class="sep"></div><button data-act="dark"><b>'+(document.body.classList.contains('dark')?'✓ ':'')+'Night mode</b><small>Dark pages for easier reading</small></button>'+(TOUCH&&!PHONE?'':'<button data-act="full"><b>'+(FS?'✓ ':'')+'Full screen</b><small>'+(PHONE?'Hide the bars · Back to leave':'F11 · Esc to leave')+'</small></button>')+'<button data-act="lang"><b>'+(LANG==='ar'?'English':'العربية')+'</b><small>Language · اللغة</small></button>'+
    (LIB&&V.src&&V.src._path?'<div class="sep"></div>'+(libOf(V.src._path)?'<button data-act="libin"><b>✓ In My Library</b><small>Open My Library</small></button>':'<button data-act="libadd"><b>Add to My Library</b><small>Keep track of where you stop</small></button>'):''))};
$('#pg').onkeydown=e=>{if(e.key==='Enter'){goSmooth(+e.target.value);e.target.blur()}};
$('#viewer').onscroll=()=>{cancelAnimationFrame(V.raf);V.raf=requestAnimationFrame(upd);schedHi();schedView()};
window.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();if(!V.doc||document.querySelector('dialog[open]'))return;
  const dy=e.deltaMode===1?e.deltaY*33:e.deltaY;
  /* a wheel notch glides; a touchpad pinch comes in small steps and is followed as it is */
  if(Math.abs(dy)>=50)zoomGlide(dy<0?1.1:1/1.1,e.clientX,e.clientY,180);else zoomLive(Math.min(1.4,Math.max(1/1.4,Math.exp(-dy*.02))),e.clientX,e.clientY)},{passive:false,capture:true});
(function(){const v=$('#viewer');let pz=null,lx=0,ly=0;const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY),mid=t=>[(t[0].clientX+t[1].clientX)/2,(t[0].clientY+t[1].clientY)/2];
  v.addEventListener('touchstart',e=>{if(e.touches.length===2){dropDrag();pz=dist(e.touches);[lx,ly]=mid(e.touches)}},{passive:true});
  v.addEventListener('touchmove',e=>{if(pz&&e.touches.length===2){e.preventDefault();const d=dist(e.touches),[cx,cy]=mid(e.touches);
    if(pz>10)zoomLive(d/pz,cx,cy);pz=d;v.scrollLeft-=cx-lx;v.scrollTop-=cy-ly;lx=cx;ly=cy}},{passive:false});
  v.addEventListener('touchend',e=>{if(e.touches.length<2){pz=null;if(GZ){clearTimeout(GZ.t);zoomCommit()}}},{passive:true});
})();
document.addEventListener('keydown',e=>{
  const inInput=/INPUT|SELECT|TEXTAREA/.test((document.activeElement||{}).tagName||'');
  if(e.ctrlKey){
    const k=/^Key[A-Z]$/.test(e.code||'')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
    const inSel=inInput&&(()=>{const x=document.activeElement;try{return x.selectionStart!==x.selectionEnd}catch(_){return false}})();
    const free=!inInput&&!e.altKey&&!document.querySelector('dialog[open]');
    /* the usual PDF-reader keys: Ctrl+Shift+Plus / Minus turn the current page right / left,
       Ctrl+1 actual size, Ctrl+2 fit page, Ctrl+Shift+N go to page, Ctrl+L full screen,
       Ctrl+Home / End first / last page, Ctrl+Shift+F search all open documents */
    const plus=e.code==='Equal'||e.code==='NumpadAdd'||e.key==='+',minus=e.code==='Minus'||e.code==='NumpadSubtract'||e.key==='_';
    if(e.shiftKey&&(plus||minus)&&!inInput&&!e.altKey){e.preventDefault();if(V.doc&&!document.querySelector('dialog[open]'))rotatePage(plus?90:-90);return}
    if(free&&!e.shiftKey&&(e.code==='Digit1'||e.code==='Numpad1')){e.preventDefault();setFit('1');return}
    if(free&&!e.shiftKey&&(e.code==='Digit2'||e.code==='Numpad2')){e.preventDefault();setFit('p');return}
    if(free&&e.shiftKey&&k==='n'&&V.doc){e.preventDefault();$('#pg').focus();$('#pg').select();return}
    if(free&&e.shiftKey&&k==='f'&&window.RasmDesk&&TABS.length){e.preventDefault();window.RasmDesk.act('all');return}
    if(free&&!e.shiftKey&&k==='l'){e.preventDefault();setFull(!FS);return}
    if(free&&V.doc&&(e.key==='Home'||e.key==='End')){e.preventDefault();goTo(e.key==='Home'?1:V.doc.numPages);return}
    if(k==='o'){e.preventDefault();pick()}
    else if(k==='f'){e.preventDefault();showFind()}
    else if(k==='b'){e.preventDefault();toggleSide()}
    else if(k==='g'&&V.doc){e.preventDefault();$('#pg').focus();$('#pg').select()}
    else if(k==='p'){e.preventDefault();openPrint()}
    else if(k==='c'&&!inSel&&!document.querySelector('dialog[open]')&&(!inInput||document.activeElement===$('#q'))){
      const mark=V.selId!=null&&V.ann.find(a=>a.id===V.selId);
      if(mark&&annText(mark)){e.preventDefault();copyText(annText(mark))}
      else if(V.sel){e.preventDefault();copySel()}
    }
    else if(k==='a'&&!inInput&&V.doc&&!document.querySelector('dialog[open]')){e.preventDefault();selectPage(V.cur)}
    else if(!inInput&&(k==='+'||k==='=')){e.preventDefault();zoomButton(1.2)}
    else if(!inInput&&k==='-'){e.preventDefault();zoomButton(1/1.2)}
    else if(!inInput&&k==='0'){e.preventDefault();zoom(0)}
  }else if(e.key==='Escape'){if(!$('#findbar').hidden)hideFind();else clearSel()}
  else if(e.key==='F3'){e.preventDefault();hit(V.hi+(e.shiftKey?-1:1))}
  else if(!inInput&&!e.altKey&&!document.querySelector('dialog[open]')){
    if(e.key==='?'||e.key==='F1'){e.preventDefault();$('#dHelp').showModal();return}
    const map={v:'select',h:'hl',u:'ul',s:'st',p:'pen',t:'text',c:'callout',l:'line',a:'arrow',r:'rect',o:'ellipse',n:'count'},t=map[e.key.toLowerCase()];
    if(t&&V.doc&&!e.shiftKey){e.preventDefault();setTool(t)}}
});
$('#hX').onclick=()=>$('#dHelp').close();$('#eKeys').onclick=e=>{e.preventDefault();$('#dHelp').showModal()};$('#lKeys').onclick=e=>{e.preventDefault();$('#dLic').close();$('#dHelp').showModal()};
let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(relayout,150)});

/* ---------- markup: highlight, pen, text, callout, measure, stamps, signatures ---------- */
const COLORS=['#e11d48','#2563eb','#16a34a','#f59e0b','#111111'];
const IC={select:'<path d="M5 3l14 7-6 2-2 6z"/>',hl:'<path class="f" d="M14.5 4.5l5 5-8 8-5-5z"/><path d="M14.5 4.5l5 5-8 8-5-5z"/><path d="M6.5 12.5L4 18l1.5 1.5L11 17"/><path class="cl" d="M12 21h9"/>',pen:'<path class="f" d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M4 20l1-4L16 5l3 3L8 19z"/><path class="cl" d="M4.4 20.4l2.6-.7"/>',text:'<path class="cl" d="M4 21h16"/><path d="M5 6V3.5h14V6M12 3.5v14M9 17.5h6"/>',callout:'<path class="f" d="M4 4h16v11h-9l-4 4v-4H4z"/><path d="M4 4h16v11h-9l-4 4v-4H4z"/><path d="M8 8.5h8M8 11.5h5"/>',shape:'<rect class="f" x="3" y="11" width="10" height="10" rx="1.5"/><rect x="3" y="11" width="10" height="10" rx="1.5"/><circle class="f" cx="16" cy="8" r="5"/><circle cx="16" cy="8" r="5"/>',meas:'<path d="M3 15L15 3l6 6L9 21z"/><path d="M8 10l2 2M11 7l2 2M5 13l2 2"/>',stamp:'<rect class="f" x="4" y="14" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M9 14V9a3 3 0 1 1 6 0v5"/>',sign:'<path d="M3 16c3-8 5-10 6-6s2 4 4-1 3-2 4 2"/><path d="M3 21h18"/>'};
const SH={line:['Line','<path d="M5 19L19 5"/>'],arrow:['Arrow','<path d="M5 19L19 5M10 5h9v9"/>'],rect:['Rectangle','<rect x="4" y="6" width="16" height="12" rx="1"/>'],ellipse:['Ellipse','<ellipse cx="12" cy="12" rx="9" ry="6"/>']};
const icon=p=>'<svg class="ic" viewBox="0 0 24 24">'+p+'</svg>';
const TM={hl:['Highlight',IC.hl],ul:['Underline','<path d="M7 4v7a5 5 0 0 0 10 0V4"/><path class="cl" d="M5 21h14"/>'],st:['Strikethrough','<path d="M16.5 7C15.8 5.2 14 4.5 12 4.5c-2.6 0-4.2 1.3-4.2 3 0 1.4 1.2 2.2 4.2 2.8"/><path d="M12 12.5c2.9.6 4.2 1.5 4.2 3.2 0 1.8-1.8 3.3-4.4 3.3-2.1 0-3.9-.8-4.6-2.6"/><path class="cl" d="M4 12h16"/>']};
let lastTM='hl';
/* opacity of a highlight (0.1..1); older marks have none and keep the usual 38% */
const hlOp=a=>a&&a.o>0?Math.max(.1,Math.min(1,+a.o)):.38;
const hlNew=a=>(a.type==='hl'&&V.hlo&&Math.abs(V.hlo-.38)>.001&&(a.o=V.hlo),a);
const mkType=()=>V.tool==='ul'?'ul':V.tool==='st'?'st':'hl';
const FONT='"Segoe UI",Tahoma,Arial,sans-serif';
const pageW=n=>V.sizes?V.sizes[n-1][0]:V.base.width;
const UN=n=>Math.max(pageW(n),pageH(n))/850;
let mctx=null;try{mctx=document.createElement('canvas').getContext('2d')}catch(e){}
const mw=(s,sz)=>{try{mctx.font=sz+'px '+FONT;return mctx.measureText(s).width}catch(e){return s.length*sz*.55}};
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const rtl=s=>/[\u0590-\u08FF]/.test(s);
const f=v=>Math.round(v*100)/100;
/* text size of a text note or callout. A callout's box can be made bigger or narrower (bw, bh, page
   units): words then wrap onto more lines (a word longer than the box is broken), and the box is
   never smaller than its text, so nothing is ever cut off. */
function wrapLine(s,max,sz){if(mw(s,sz)<=max)return[s];const out=[];let cur='';
  for(const w of s.split(/(\s+)/)){if(!w)continue;const t=cur+w;if(mw(t,sz)<=max||!cur.trim()&&!/\S/.test(w)){cur=t;continue}
    if(cur.trim())out.push(cur.replace(/\s+$/,''));cur=/\S/.test(w)?w:'';
    while(mw(cur,sz)>max){const ch=Array.from(cur);let k=1;while(k<ch.length&&mw(ch.slice(0,k+1).join(''),sz)<=max)k++;out.push(ch.slice(0,k).join(''));cur=ch.slice(k).join('')}}
  if(cur.trim()||!out.length)out.push(cur.replace(/\s+$/,''));return out}
function tm(a){const co=a.type==='callout',pad=co?a.size*.8:0,raw=String(a.text||'').split('\n'),bw=co&&a.bw>0?a.bw:0,bh=co&&a.bh>0?a.bh:0;
  const L=bw?[].concat(...raw.map(s=>wrapLine(s,Math.max(a.size,bw-pad),a.size))):raw;
  const w=Math.max(...L.map(s=>mw(s,a.size)))+pad,h=L.length*a.size*1.25+(co?a.size*.6:0);
  return{L,w:Math.max(w,bw),h:Math.max(h,bh)}}
const calFor=n=>V.cal.pages[n]||V.cal.def;
const fmtNum=v=>v>=100?v.toFixed(1):v>=10?v.toFixed(2):v.toFixed(3);
function closedPerimeter(points){return points.reduce((sum,p,i)=>sum+dist(p,points[(i+1)%points.length]),0)}
function markupQuantities(a){
  const none=['','','','','',''];
  if(a.type==='count')return ['','','',1,'',''];
  if(a.type!=='meas')return none;
  const s=calFor(a.p),p=a.pts||[];
  if(!s||!Number.isFinite(s.k)||s.k<=0||!s.unit)return none;
  const numeric=x=>Number.isFinite(x)?Number(x.toPrecision(12)):'';
  if(a.kind==='area')return p.length<3?none:['',numeric(polyArea(p)*s.k**2),numeric(closedPerimeter(p)*s.k),'',s.unit,s.unit+'²'];
  return p.length<2?none:[numeric(dist(p[0],p[1])*s.k),'','','',s.unit,''];
}
function areaDimensions(points,scale){
  const perimeter=closedPerimeter(points);
  return fmtNum(polyArea(points)*scale.k**2)+' '+scale.unit+'² · '+(LANG==='ar'?'المحيط':'Perimeter')+' '+fmtNum(perimeter*scale.k)+' '+scale.unit;
}
const polyArea=pts=>Math.abs(pts.reduce((s,p,i)=>{const q=pts[(i+1)%pts.length];return s+p[0]*q[1]-q[0]*p[1]},0))/2;
const centroid=pts=>[pts.reduce((s,p)=>s+p[0],0)/pts.length,pts.reduce((s,p)=>s+p[1],0)/pts.length];

function bboxOf(a){
  const U=UN(a.p),ext=(ps,pad)=>{const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);return[Math.min(...xs)-pad,Math.min(...ys)-pad,Math.max(...xs)+pad,Math.max(...ys)+pad]};
  switch(a.type){
    case'hl':case'ul':case'st':{const r=a.rects;return[Math.min(...r.map(x=>x[0])),Math.min(...r.map(x=>x[1])),Math.max(...r.map(x=>x[2])),Math.max(...r.map(x=>x[3]))]}
    case'pen':return ext(a.pts,a.w);
    case'line':case'arrow':return ext([[a.fx,a.fy],[a.tx,a.ty]],4*U);
    case'rect':case'ellipse':case'redact':case'cropbox':return[a.r[0],a.r[1],a.r[2],a.r[3]];
    case'meas':return ext(a.pts,6*U);
    case'img':return[a.x,a.y,a.x+a.w,a.y+a.h];
    case'count':return[a.x-a.r,a.y-a.r,a.x+a.r,a.y+a.r];
    case'text':{const m=tm(a);return[a.x,a.y-m.h,a.x+m.w,a.y]}
    case'callout':{const m=tm(a);return[Math.min(a.x,a.tx),Math.min(a.y-m.h,a.ty),Math.max(a.x+m.w,a.tx),Math.max(a.y,a.ty)]}
    case'tedit':return teBox(a);
  }
  return[0,0,0,0];
}
function arrowSvg(fx,fy,tx,ty,c,U,ph,w){
  const ang=Math.atan2(ty-fy,tx-fx),s=Math.max(9*U,(w||0)*4.5),b=[tx-Math.cos(ang)*s,ty-Math.sin(ang)*s],px=-Math.sin(ang)*s*.4,py=Math.cos(ang)*s*.4;
  const P=(x,y)=>f(x)+','+f(ph-y);
  return '<line x1="'+f(fx)+'" y1="'+f(ph-fy)+'" x2="'+f(b[0])+'" y2="'+f(ph-b[1])+'" stroke="'+c+'" stroke-width="'+f(w||1.5*U)+'" stroke-linecap="round"/><polygon points="'+P(tx,ty)+' '+P(b[0]+px,b[1]+py)+' '+P(b[0]-px,b[1]-py)+'" fill="'+c+'"/>';
}
function textSvg(a,ph){
  const m=tm(a),co=a.type==='callout',pad=co?a.size*.4:0,top=ph-a.y;let o='';
  m.L.forEach((s,i)=>{const r=rtl(s),x=r?a.x+m.w-pad:a.x+pad;
    o+='<text x="'+f(x)+'" y="'+f(top+(co?a.size*.3:0)+a.size*(1.05+1.25*i))+'" font-size="'+f(a.size)+'" fill="'+esc(a.c)+'" font-family=\''+FONT+'\' '+(r?'direction="rtl" ':'')+'xml:space="preserve">'+(esc(s)||' ')+'</text>'});
  return o;
}
const cntNo=a=>V.ann.filter(x=>x.type==='count'&&x.p===a.p&&x.c===a.c&&x.id<=a.id).length;
function annEl(a,ph){
  const U=UN(a.p),c=/^#[0-9a-f]{3,8}$/i.test(a.c)?a.c:'#222',Y=y=>f(ph-y);let o='';
  switch(a.type){
    case'ul':case'st':o=a.rects.map(r=>{const h=r[3]-r[1],y=a.type==='ul'?r[1]+h*.14:(r[1]+r[3])/2,w=Math.max(1.3*U,h*.075);
      return'<rect x="'+f(r[0])+'" y="'+Y(r[3])+'" width="'+f(r[2]-r[0])+'" height="'+f(h)+'" fill="rgba(0,0,0,0)"/><line x1="'+f(r[0])+'" y1="'+Y(y)+'" x2="'+f(r[2])+'" y2="'+Y(y)+'" stroke="'+c+'" stroke-width="'+f(w)+'" stroke-linecap="round"/>'}).join('');break;
    case'hl':o=a.rects.map(r=>'<rect x="'+f(r[0])+'" y="'+Y(r[3])+'" width="'+f(r[2]-r[0])+'" height="'+f(r[3]-r[1])+'" fill="'+c+'" fill-opacity="'+hlOp(a)+'"/>').join('');break;
    case'pen':{const pts=a.pts.map(p=>f(p[0])+','+Y(p[1])).join(' ');
      o='<polyline points="'+pts+'" fill="none" stroke="rgba(0,0,0,0)" stroke-width="'+f(Math.max(a.w,10*U))+'" stroke-linecap="round" stroke-linejoin="round"/><polyline points="'+pts+'" fill="none" stroke="'+c+'" stroke-width="'+f(a.w)+'" stroke-linecap="round" stroke-linejoin="round"/>';break}
    case'text':{const m=tm(a);o='<rect x="'+f(a.x)+'" y="'+Y(a.y)+'" width="'+f(m.w)+'" height="'+f(m.h)+'" fill="rgba(0,0,0,0)"/>'+textSvg(a,ph);break}
    case'callout':{
      const m=tm(a),cx=a.x+m.w/2,cy=a.y-m.h/2,cands=[[a.x,cy],[a.x+m.w,cy],[cx,a.y],[cx,a.y-m.h]];let best=cands[0];
      cands.forEach(p=>{if(dist(p,[a.tx,a.ty])<dist(best,[a.tx,a.ty]))best=p});
      o='<line x1="'+f(best[0])+'" y1="'+Y(best[1])+'" x2="'+f(a.tx)+'" y2="'+Y(a.ty)+'" stroke="rgba(0,0,0,0)" stroke-width="'+f(10*U)+'"/><rect x="'+f(a.x)+'" y="'+Y(a.y)+'" width="'+f(m.w)+'" height="'+f(m.h)+'" fill="#fff" fill-opacity=".93" stroke="'+c+'" stroke-width="'+f(U)+'" rx="'+f(2*U)+'"/>'+arrowSvg(best[0],best[1],a.tx,a.ty,c,U,ph)+textSvg(a,ph);break}
    case'line':case'arrow':{const hit=a.id>0?'<line x1="'+f(a.fx)+'" y1="'+Y(a.fy)+'" x2="'+f(a.tx)+'" y2="'+Y(a.ty)+'" stroke="rgba(0,0,0,0)" stroke-width="'+f(Math.max(10*U,a.w||0))+'" pointer-events="stroke"/>':'';
      o=hit+(a.type==='arrow'?arrowSvg(a.fx,a.fy,a.tx,a.ty,c,U,ph,a.w):'<line x1="'+f(a.fx)+'" y1="'+Y(a.fy)+'" x2="'+f(a.tx)+'" y2="'+Y(a.ty)+'" stroke="'+c+'" stroke-width="'+f(a.w)+'" stroke-linecap="round"/>');break}
    case'rect':case'ellipse':{const r=a.r,sh=x=>a.type==='rect'?'<rect x="'+f(r[0])+'" y="'+Y(r[3])+'" width="'+f(r[2]-r[0])+'" height="'+f(r[3]-r[1])+'" '+x+'/>':'<ellipse cx="'+f((r[0]+r[2])/2)+'" cy="'+Y((r[1]+r[3])/2)+'" rx="'+f((r[2]-r[0])/2)+'" ry="'+f((r[3]-r[1])/2)+'" '+x+'/>';
      o=sh('fill="none" stroke="rgba(0,0,0,0)" stroke-width="'+f(Math.max(10*U,a.w))+'" pointer-events="stroke"')+sh('fill="none" stroke="'+c+'" stroke-width="'+f(a.w)+'" stroke-linejoin="round" pointer-events="stroke"');break}
    case'count':{const r=a.r,k=cntNo(a),fs=r*(k>99?.8:k>9?1:1.2);
      o='<circle cx="'+f(a.x)+'" cy="'+Y(a.y)+'" r="'+f(r)+'" fill="'+c+'" stroke="#fff" stroke-width="'+f(r*.16)+'"/><text x="'+f(a.x)+'" y="'+Y(a.y)+'" dy=".36em" font-size="'+f(fs)+'" text-anchor="middle" font-weight="700" fill="#fff" font-family=\''+FONT+'\'>'+k+'</text>';break}
    case'redact':case'cropbox':{const r=a.r,rd=a.type==='redact';
      o='<rect x="'+f(r[0])+'" y="'+Y(r[3])+'" width="'+f(r[2]-r[0])+'" height="'+f(r[3]-r[1])+'" fill="'+(rd?'#000':'none')+'" fill-opacity="'+(rd?'.55':'0')+'" stroke="'+(rd?'#dc2626':'#2563eb')+'" stroke-width="'+f(1.5*U)+'"'+(rd?'':' stroke-dasharray="'+f(5*U)+'"')+' pointer-events="all"/>';break}
    case'tedit':o=teSvg(a,ph);break;
    case'img':if(!/^data:image\/(?:png|jpeg|webp);base64,/i.test(a.src))break;o='<image href="'+esc(a.src)+'" x="'+f(a.x)+'" y="'+Y(a.y+a.h)+'" width="'+f(a.w)+'" height="'+f(a.h)+'" preserveAspectRatio="none"/>';break;
    case'meas':{
      const pts=a.pts,k=calFor(a.p),sw=f(a.w);let lab='',pos=null;
      if(a.kind==='area'&&pts.length>2){o='<polygon points="'+pts.map(p=>f(p[0])+','+Y(p[1])).join(' ')+'" fill="'+c+'" fill-opacity=".14" stroke="'+c+'" stroke-width="'+sw+'" stroke-linejoin="round"/>';
        if(k){lab=areaDimensions(pts,k);pos=centroid(pts)}}
      else{o='<polyline points="'+pts.map(p=>f(p[0])+','+Y(p[1])).join(' ')+'" fill="none" stroke="'+c+'" stroke-width="'+sw+'" stroke-linejoin="round"/>';
        if(k&&a.kind==='len'&&pts.length>1){lab=fmtNum(dist(pts[0],pts[1])*k.k)+' '+k.unit;pos=[(pts[0][0]+pts[1][0])/2,(pts[0][1]+pts[1][1])/2]}}
      pts.forEach(p=>o+='<circle cx="'+f(p[0])+'" cy="'+Y(p[1])+'" r="'+f(a.w*1.2)+'" fill="'+c+'"/>');
      if(lab)o+='<text x="'+f(pos[0])+'" y="'+Y(pos[1]+4*U)+'" font-size="'+f(12*U)+'" text-anchor="middle" font-weight="600" fill="'+c+'" stroke="#fff" stroke-width="'+f(3*U)+'" paint-order="stroke" font-family=\''+FONT+'\'>'+esc(lab)+'</text>';
      break}
  }
  return a.id>0?'<g data-id="'+a.id+'"'+(a.type==='text'||a.type==='callout'?' data-note=""':'')+'>'+o+'</g>':'<g>'+o+'</g>';
}
function shapeAnn(o,U){const w=U*V.lw,b={id:-1,p:o.n,c:V.color,w};
  if(o.kind==='line'||o.kind==='arrow')return{...b,type:o.kind,fx:o.p0[0],fy:o.p0[1],tx:o.cur[0],ty:o.cur[1]};
  if(o.kind==='cloud'){b.cloud=true}
  return{...b,type:o.kind==='cloud'?'rect':o.kind,r:[Math.min(o.p0[0],o.cur[0]),Math.min(o.p0[1],o.cur[1]),Math.max(o.p0[0],o.cur[0]),Math.max(o.p0[1],o.cur[1])]}}
function shAdj(kind,p0,p,sh){if(!sh)return p;const dx=p[0]-p0[0],dy=p[1]-p0[1];
  if(kind==='rect'||kind==='ellipse'||kind==='cloud'){const m=Math.max(Math.abs(dx),Math.abs(dy));return[p0[0]+(dx<0?-m:m),p0[1]+(dy<0?-m:m)]}
  const a=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4,L=Math.hypot(dx,dy);return[p0[0]+Math.cos(a)*L,p0[1]+Math.sin(a)*L]}
const boxR=o=>[Math.min(o.p0[0],o.cur[0]),Math.min(o.p0[1],o.cur[1]),Math.max(o.p0[0],o.cur[0]),Math.max(o.p0[1],o.cur[1])];
function draftAnn(n){
  const o=V.op,D=V.draft,U=UN(n);
  if(o&&o.n===n){
    if(o.k==='shape')return shapeAnn(o,U);
    if(o.k==='pen')return{id:-1,type:'pen',p:n,pts:o.pts,c:V.color,w:U*V.lw};
    if(o.k==='hlrect'){const r=[Math.min(o.p0[0],o.cur[0]),Math.min(o.p0[1],o.cur[1]),Math.max(o.p0[0],o.cur[0]),Math.max(o.p0[1],o.cur[1])];return{id:-1,type:mkType(),p:n,rects:[r],c:V.color}}
    if(o.k==='callout')return{id:-1,type:'arrow',p:n,fx:o.cur[0],fy:o.cur[1],tx:o.tip[0],ty:o.tip[1],c:V.color};
    if(o.k==='crop'||o.k==='redact')return{id:-1,type:o.k==='redact'?'redact':'cropbox',p:n,r:boxR(o)};
  }
  if(D&&D.n===n)return{id:-1,type:'meas',kind:D.kind==='area'?'area':'len',p:n,pts:D.pts.concat([D.cur]),c:D.kind==='cal'?'#7c3aed':V.color,w:U*V.mw};
  return null;
}
/* the size of handles in page units: never under 7 pixels on screen, so a large sheet shown small
   can still be handled. `scale`: pixels per point, given by the comparison, which has its own view */
const HK={scale:0};
const handU=U=>Math.max(U,7/6/(HK.scale||V.scale||1));
/* the frame and handles of the selected mark */
function selEl(sel,ph){
    const b=bboxOf(sel),U=UN(sel.p),pd=3*U,H=handU(U);let o='';
    o+='<rect x="'+f(b[0]-pd)+'" y="'+f(ph-b[3]-pd)+'" width="'+f(b[2]-b[0]+2*pd)+'" height="'+f(b[3]-b[1]+2*pd)+'" fill="none" stroke="#2563eb" stroke-width="'+f(1.2*U)+'" stroke-dasharray="'+f(4*U)+'" style="pointer-events:none"/>';
    if(sel.type==='img')o+='<circle data-h="1" cx="'+f(b[2]+pd)+'" cy="'+f(ph-b[1]+pd)+'" r="'+f(5*H)+'" fill="#2563eb" style="pointer-events:all;cursor:nwse-resize"/>';
    if(sel.type==='callout'){const m=tm(sel);o+='<circle data-h="tip" cx="'+f(sel.tx)+'" cy="'+f(ph-sel.ty)+'" r="'+f(6*H)+'" fill="#fff" fill-opacity=".9" stroke="#2563eb" stroke-width="'+f(1.6*U)+'" style="pointer-events:all;cursor:move"/>'+
      '<rect data-h="cres" x="'+f(sel.x+m.w-4*U)+'" y="'+f(ph-sel.y+m.h-4*U)+'" width="'+f(8*U)+'" height="'+f(8*U)+'" fill="#2563eb" stroke="#fff" stroke-width="'+f(U)+'" style="pointer-events:all;cursor:nwse-resize"><title>'+esc(LANG==='ar'?'تغيير حجم مربع النص':'Resize the text box')+'</title></rect>'}
    const hnd=(k,x,y,cur)=>{o+='<circle data-h="'+k+'" cx="'+f(x)+'" cy="'+f(ph-y)+'" r="'+f(6*H)+'" fill="#fff" fill-opacity=".9" stroke="#2563eb" stroke-width="'+f(1.6*U)+'" style="pointer-events:all;cursor:'+(cur||'move')+'"/>'};
    if(sel.type==='line'||sel.type==='arrow'){hnd('tip',sel.tx,sel.ty);hnd('from',sel.fx,sel.fy)}
    if(sel.type==='rect'||sel.type==='ellipse'){const r=sel.r;[[r[0],r[1]],[r[2],r[1]],[r[2],r[3]],[r[0],r[3]]].forEach((q,i)=>hnd('c'+i,q[0],q[1],i%2?'nwse-resize':'nesw-resize'));
      /* the middle of a side, when there is room between the corners */
      const cx=(r[0]+r[2])/2,cy=(r[1]+r[3])/2;if(r[2]-r[0]>40*H){hnd('e0',cx,r[1],'ns-resize');hnd('e2',cx,r[3],'ns-resize')}if(r[3]-r[1]>40*H){hnd('e1',r[2],cy,'ew-resize');hnd('e3',r[0],cy,'ew-resize')}}
    /* a pen stroke, polyline or polygon is made bigger or smaller as a whole from squares around it */
    if(sel.type==='pen'||sel.type==='poly'){const g=8*H;[[b[0]-g,b[1]-g],[b[2]+g,b[1]-g],[b[2]+g,b[3]+g],[b[0]-g,b[3]+g]].forEach((q,i)=>{o+='<rect data-h="q'+i+'" x="'+f(q[0]-5*H)+'" y="'+f(ph-q[1]-5*H)+'" width="'+f(10*H)+'" height="'+f(10*H)+'" fill="#2563eb" stroke="#fff" stroke-width="'+f(H)+'" style="pointer-events:all;cursor:'+(i%2?'nwse-resize':'nesw-resize')+'"/>'})}
    /* a highlight, underline or strikethrough is made bigger or smaller from its corners */
    if(sel.rects&&sel.rects.length){[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]].forEach((q,i)=>hnd('q'+i,q[0]+(i===0||i===3?-pd:pd),q[1]+(i<2?-pd:pd)))}
  return o;
}
function annInner(n,exp){
  const ph=pageH(n);let o='';
  V.ann.forEach(a=>{if(a.p===n)o+=annEl(a,ph)});
  if(exp)return o;
  const dr=draftAnn(n);if(dr)o+=annEl(dr,ph);
  const sel=V.selId!=null?V.ann.find(a=>a.id===V.selId&&a.p===n):null;
  if(sel)o+=selEl(sel,ph);
  return o;
}
function paintAnn(n){hlSoon();const d=pages()[n-1];if(!d)return;const s=d.querySelector('.an');if(s)s.innerHTML=annInner(n,false)}
function paintAnnAll(){const set=new Set(V.ann.map(a=>a.p));if(V.draft)set.add(V.draft.n);set.forEach(paintAnn)}

/* model operations */
function updateHistoryUi(){$('#bUndo').disabled=!(V.undo&&V.undo.length);$('#bRedo').disabled=!(V.redo&&V.redo.length);$('#bDel').hidden=V.selId==null;if(V.doc)syncSz()}
/* BUG-05: one history entry per change. A drag (moving or reshaping a mark) is a transaction: it
   changes only the mark while it runs; when it ends, one entry is added if the mark really changed
   (histCommit), and nothing at all otherwise. Cancelling it (Esc, a lost window or pointer, another
   tool or document, Undo / Redo during the drag) puts the mark back and leaves both stacks as they
   were, so nothing to redo is lost and the oldest entry is never trimmed away. */
const HIST_MAX=60;
function histCommit(before){V.undo.push(before);if(V.undo.length>HIST_MAX)V.undo.shift();V.redo=[];updateHistoryUi()}
/* a history step is the markup as JSON; a step that changed the scale also keeps the scale
   ({ann, cal}), so Undo and Redo put both back (BUG-04) */
const histSnap=cal=>JSON.stringify(cal?{ann:V.ann,cal:V.cal}:V.ann);
function histPut(s){const o=JSON.parse(s);if(Array.isArray(o)){V.ann=o;return false}V.ann=o.ann;V.cal=o.cal;return true}
function pushUndo(cal){histCommit(histSnap(cal===true))}
/* the edit ops of the Select tool; their kinds are never used for creating marks or for crop */
const EDIT_KINDS=/^(move|cbox|cres|resize|tip|from|[ceq][0-3])$/;
function editBegin(k,n,p0,a){return{k:'edit',e:k,n,p0,orig:a,before:JSON.stringify(V.ann),moved:false,doc:V.doc}}
/* puts a mark being dragged back as it was; the history stacks were never touched */
function editRestore(o){if(!o||o.k!=='edit'||o.doc!==V.doc)return;const i=V.ann.findIndex(a=>a.id===o.orig.id);if(i>=0&&V.ann[i]!==o.orig){V.ann[i]=o.orig;paintAnn(o.n)}}
function editCommit(o){const i=V.ann.findIndex(a=>a.id===o.orig.id);if(i<0)return;
  if(!o.moved||JSON.stringify(V.ann[i])===JSON.stringify(o.orig)){if(o.moved){V.ann[i]=o.orig;paintAnn(o.n)}return}
  histCommit(o.before);changed(o.n)}
/* drops the drag in progress (not a measurement being clicked out point by point) */
function dropDrag(){const o=V.op;V.op=null;if(!o)return;if(o.k==='edit')editRestore(o);else if(V.doc&&o.n)paintAnn(o.n)}
function changed(n){V.dirty=true;paintAnn(n);persist();updateSave();updateHistoryUi()}
function addAnn(a){a.id=V.nid++;if(!a.ts)a.ts=Date.now();pushUndo();V.ann.push(a);changed(a.p);return a}
function undo(){
  dropDrag();if(!V.undo.length)return;const pg=new Set(V.ann.map(a=>a.p)),s=V.undo.pop(),cal=s[0]==='{';
  V.redo.push(histSnap(cal));if(histPut(s))paintAnnAll();V.ann.forEach(a=>pg.add(a.p));
  if(!V.ann.find(a=>a.id===V.selId))V.selId=null;
  pg.forEach(paintAnn);V.dirty=true;persist();updateSave();updateHistoryUi();
}
function redo(){
  dropDrag();if(!V.redo.length)return;const pg=new Set(V.ann.map(a=>a.p)),s=V.redo.pop(),cal=s[0]==='{';
  V.undo.push(histSnap(cal));if(histPut(s))paintAnnAll();V.ann.forEach(a=>pg.add(a.p));
  if(!V.ann.find(a=>a.id===V.selId))V.selId=null;
  pg.forEach(paintAnn);V.dirty=true;persist();updateSave();updateHistoryUi();
}
function selectAnn(id){if(id!=null)clearSel();const old=V.ann.find(a=>a.id===V.selId);V.selId=id;if(old)paintAnn(old.p);const n=V.ann.find(a=>a.id===id);if(n)paintAnn(n.p);updateHistoryUi();if(typeof syncSz==='function')syncSz()}
function delSel(){const a=V.ann.find(x=>x.id===V.selId);if(!a)return;pushUndo();V.ann=V.ann.filter(x=>x!==a);V.selId=null;changed(a.p)}
/* a box after its corner (0 bottom-left, 1 bottom-right, 2 top-right, 3 top-left) is dragged by
   dx, dy: the opposite corner stays, and it never turns inside out or gets thinner than m */
function boxDrag(b,i,dx,dy,m){const n=b.slice();
  if(i===0||i===3)n[0]=Math.min(b[0]+dx,b[2]-m);else n[2]=Math.max(b[2]+dx,b[0]+m);
  if(i<2)n[1]=Math.min(b[1]+dy,b[3]-m);else n[3]=Math.max(b[3]+dy,b[1]+m);return n}
/* a highlight over several lines, a pen stroke or a polygon grows or shrinks as one: every part
   keeps its place inside the whole box */
function partsResize(a,i,dx,dy,U){
  const ps=a.pts||a.rects.flatMap(r=>[[r[0],r[1]],[r[2],r[3]]]),xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]),b=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],n=boxDrag(b,i,dx,dy,2*U);
  const sx=(n[2]-n[0])/Math.max(1e-6,b[2]-b[0]),sy=(n[3]-n[1])/Math.max(1e-6,b[3]-b[1]),X=x=>n[0]+(x-b[0])*sx,Y=y=>n[1]+(y-b[1])*sy;
  return a.pts?{...a,pts:a.pts.map(p=>[X(p[0]),Y(p[1])])}:{...a,rects:a.rects.map(q=>[X(q[0]),Y(q[1]),X(q[2]),Y(q[3])])}}
/* a mark after its handle k was dragged from p0 to p (the whole mark with "move" and "all") */
function editMark(a,k,p0,p,U){
  const dx=p[0]-p0[0],dy=p[1]-p0[1];
  if(k==='move'||k==='all')return moveAnn(a,dx,dy);
  if(k==='cbox')return{...a,x:a.x+dx,y:a.y+dy};
  if(k==='cres'){const m=tm(a);return{...a,bw:Math.max(a.size*2.5,m.w+dx),bh:Math.max(a.size*1.85,m.h-dy)}}
  if(k==='tip')return{...a,tx:a.tx+dx,ty:a.ty+dy};
  if(k==='from')return{...a,fx:a.fx+dx,fy:a.fy+dy};
  if(k==='resize'){const w=Math.max(8*U,a.w+dx),h=w*a.h/a.w;return{...a,w,h,y:a.y+a.h-h}}
  const i=+k.slice(1);
  if(k[0]==='v'){const pts=a.pts.map(q=>q.slice());pts[i]=p;return{...a,pts}}
  if(k[0]==='q')return partsResize(a,i,dx,dy,U);
  /* a corner or the middle of a side of a rectangle, cloud or ellipse */
  const r=a.r.slice(),c=k[0]==='c';
  if(c?i===0||i===3:i===3)r[0]+=dx;else if(c||i===1)r[2]+=dx;
  if(c?i<2:i===0)r[1]+=dy;else if(c||i===2)r[3]+=dy;
  return{...a,r:[Math.min(r[0],r[2]),Math.min(r[1],r[3]),Math.max(r[0],r[2]),Math.max(r[1],r[3])]}}
function moveAnn(a,dx,dy){if(a.type==='tedit')return a;/* a text edit stays on its line */const b={...a};
  if(a.rects)b.rects=a.rects.map(r=>[r[0]+dx,r[1]+dy,r[2]+dx,r[3]+dy]);
  if(a.pts)b.pts=a.pts.map(p=>[p[0]+dx,p[1]+dy]);
  if('x' in a){b.x=a.x+dx;b.y=a.y+dy}
  if('tx' in a){b.tx=a.tx+dx;b.ty=a.ty+dy}
  if('fx' in a){b.fx=a.fx+dx;b.fy=a.fy+dy}
  if(Array.isArray(a.r))b.r=[a.r[0]+dx,a.r[1]+dy,a.r[2]+dx,a.r[3]+dy];
  return b}
/* the unsaved mark (•) on the tab and window title, and telling Rust whether closing must ask */
function updateSave(){if(V.src){const d=V.dirty?'• ':'';document.title=d+V.src.name+' - Rasm';$('#title').textContent=d+V.src.name}if(typeof renderTabs==='function'&&TABS.length>=2)renderTabs();syncUnsaved()}
/* Unsaved markup is kept between sessions. In the desktop app it goes to a file in the app's
   data folder, named by a fingerprint of the PDF's content (so it follows the file when it is
   moved or renamed, and has no 5 MB cap). The web app keeps using browser storage by path. */
const draftKeys=new WeakMap();
const mkKey=(file=V.src)=>file&&(file._path?'mk:'+file._path:draftKeys.get(file));
async function identifyDraft(file,read){
  if(file._path||draftKeys.has(file))return;
  /* Big files are not read whole just to name their draft (phones run out of memory): name and size */
  if(!crypto.subtle||!(file.size<=48*1048576)){draftKeys.set(file,'mk:f:'+file.name+':'+(file.size||0));return}
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(read){read.file=file;read.bytes=bytes}
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const hex=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  draftKeys.set(file,'mk:sha256:'+hex);
}
const mkEmpty=()=>!(V.pageOps&&V.pageOps.length)&&!V.ann.length&&!V.cal.def&&!Object.keys(V.cal.pages||{}).length&&!(V.form&&Object.keys(V.form.values).length);
let pst,mkBase='';
/* IA-02: draft writes for one document run one after another, in the order the changes were
   made, and are tracked while they are on their way, so a late write never replaces a newer
   draft nor brings back one that was discarded or saved. */
/* RC2-03: a draft write that failed is remembered (mkFail) until a later write or delete of
   that draft succeeds, so a flush or the close gate never takes an old failure for success. */
const mkQ=new Map(),mkFail=new Set();
function mkEnq(k,fn){const p=(mkQ.get(k)||Promise.resolve()).then(fn,fn);mkQ.set(k,p);mkSync();p.then(()=>{if(mkQ.get(k)===p)mkQ.delete(k);mkSync()});return p}
function mkDone(k,ok){if(ok)mkFail.delete(k);else mkFail.add(k);return ok}
function mkSync(){if(typeof syncUnsaved==='function')syncUnsaved()}
const mkIdle=async k=>{if(!k)return true;const p=mkQ.get(k);if(p)await p;return !mkFail.has(k)};
function persist(){const k=mkKey();if(!k)return;clearTimeout(pst);const src=V.src;pst=setTimeout(()=>{pst=0;mkWrite(src,k)},400)}
/* write pending markup now and wait until every write for this document is on disk
   (switching tabs, closing, saving, updating, or the app going to the background).
   Resolves true when the draft is kept, false when keeping it failed. */
function flushDraft(){const k=mkKey();if(pst){clearTimeout(pst);pst=0;if(k)mkWrite(V.src,k)}return mkIdle(k)}
const flushMarks=flushDraft;
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraft()});addEventListener('pagehide',flushDraft);
function mkWrite(src,k){
  if(src!==V.src)return mkIdle(k);
  /* pages inserted from a file picked in the browser cannot be kept: nothing is kept until saved */
  if((V.pageOps||[]).some(o=>o.bytes)){if(!V._warnedOps){V._warnedOps=1;toast('Save to keep these page changes',3500)}return mkIdle(k)}
  /* the state is taken now, when the change is made; the write itself waits its turn */
  const json=mkEmpty()&&!mkBase?'':JSON.stringify({ann:V.ann,cal:V.cal,form:V.form&&Object.keys(V.form.values).length?V.form.values:undefined,pages:V.pageOps&&V.pageOps.length?V.pageOps:undefined});
  const base_=mkBase;
  if(T&&src._path){
    /* nothing changed since the file was opened: no need for a copy beside it */
    return mkEnq(k,()=>inv('mk_save',{path:src._path,json:json===base_?'':json}).then(()=>mkDone(k,true),e=>{toast('Could not keep markup between sessions: '+friendlyErr(e),4000);diag('draft.fail',{k:errKind(e)});return mkDone(k,false)}))}
  return mkEnq(k,()=>{try{if(json&&json!==base_)localStorage.setItem(k,json);else localStorage.removeItem(k);return mkDone(k,true)}catch(e){toast('Could not keep markup between sessions (storage full)',4000);return mkDone(k,false)}})}
/* The kept markup for a file: {ann, cal, form, pages} or null. */
async function mkRead(f,prep){await identifyDraft(f);const k=mkKey(f);if(!k)return null;
  try{
    if(T&&f._path){const t=prep?prep[2]:await inv('mk_load',{path:f._path});if(t)return JSON.parse(t);
      /* markup kept by older versions in browser storage moves to the app data folder */
      const old=localStorage.getItem(k);if(old){await inv('mk_save',{path:f._path,json:old});localStorage.removeItem(k);return JSON.parse(old)}
      /* 1.0.4: drafts an older Rasm kept by size, start and end (not by exact identity) are never
         offered or applied: they could belong to another revision, and asking every time is noise */
      return null}
    return JSON.parse(localStorage.getItem(k)||'null');
  }catch(e){return null}}
async function loadMarks(f,imp,stored){V._mkForm=null;V.ann=[];V.undo=[];V.redo=[];V.selId=null;V.cal={def:null,pages:{}};V.src=f;V.dirty=false;V.nid=1;mkBase='';
  if(imp){V.ann=imp.anns;if(imp.cal)V.cal=imp.cal;mkBase=JSON.stringify({ann:V.ann,cal:V.cal})}
  const m=stored===undefined?await mkRead(f):stored;
  if(m){V.ann=m.ann||[];V.cal=m.cal||V.cal;V._mkForm=m.form||null}
  // Imported IDs are document data. Reassign invalid or duplicate IDs before use.
  const usedIds=new Set();
  let nextId=1;
  for(const mark of V.ann){
    if(!Number.isSafeInteger(mark.id)||mark.id<1||mark.id>=Number.MAX_SAFE_INTEGER-1||usedIds.has(mark.id)){
      while(usedIds.has(nextId))nextId++;
      mark.id=nextId++;
    }
    usedIds.add(mark.id);
  }
  V.nid=1;
  while(usedIds.has(V.nid))V.nid++;
  for(const id of usedIds)if(id>=V.nid&&id<Number.MAX_SAFE_INTEGER)V.nid=id+1;
}
/* Form fields: found by the engine (or pdf.js on the web), then read with pdf-lib (forms.js). */
async function formInit(f,rb){
  V.form=null;
  try{
    let has=false;
    if(V.native)has=!!(await inv('pdf_metadata')).Form;
    else has=!!(V.doc.getFieldObjects&&await V.doc.getFieldObjects());
    if(has)await formLoad(rb||await srcBytes(f));
    if(V.form&&V._mkForm)Object.assign(V.form.values,V._mkForm);
  }catch(e){V.form=null}
  V._mkForm=null}
/* Reads Rasm's own annotations back out of a PDF. Returns the PDF without them (what the
   engine should draw) and the marks, or null when the file has none. */
async function importMarks(f,input,marked){
  let bytes=null,has;
  if(T&&f._path)has=marked===undefined?await inv('pdf_has_rasm',{path:f._path}):marked;
  else{bytes=input||await srcBytes(f,true);has=RasmAnnots.hasMarker(bytes)||RasmAnnots.hasMarker(bytes,'/RasmCal')}
  if(!has)return null;
  if(T&&f._path&&!V.noNative){
    let r;try{r=await inv('marks_take',{path:f._path})}catch(e){if(String(e).includes('CHANGED_OUTSIDE'))throw e;r=undefined}
    if(r===null)return null;if(r)return{path:r.path,anns:r.anns,cal:r.cal}}
  const pdf=await PDFDocument.load(bytes||await srcBytes(f,true),{ignoreEncryption:true,updateMetadata:false});
  if(pdf.isEncrypted)return null;
  /* BUG-04: a file saved with only a scale gives the scale back; like the marks it is taken out
     of the working copy (saving writes the scale the document has then) */
  const r=RasmAnnots.strip(pdf);if(!r.removed&&!r.cal)return null;if(r.cal)pdf.catalog.delete(PDFName.of('RasmCal'));
  return{bytes:new Uint8Array(await pdf.save({useObjectStreams:false})),anns:r.anns,cal:r.cal}}

/* tools */
/* LIFE-01: a point capture or drag in progress (measure / scale points, a shape, pen, callout or
   box being dragged, a mark being moved) is dropped as a whole: nothing half-drawn is added, a
   mark being moved goes back where it was, and the preview is wiped from the page it was on.
   Called on Esc, on a tool change, before another document is shown and on a page change. */
function cancelCapture(){
  const pg=new Set(),o=V.op,D=V.draft;
  if(o&&o.n)pg.add(o.n);
  dropDrag();
  if(D)pg.add(D.n);
  V.draft=null;
  if(V.doc)pg.forEach(paintAnn)}
function setTool(t){window.RasmDesk?.stopArea?.();V.tool=t;cancelCapture();V.pending=null;{const vw=$('#viewer'),keep=[...vw.classList].filter(c=>/^vm-|^extracting$/.test(c));vw.className='t-'+t;keep.forEach(c=>vw.classList.add(c))} /* the page display mode (single, two pages) stays */
  document.querySelectorAll('#mk [data-tool]').forEach(b=>b.classList.toggle('on',b.dataset.tool===t||(b.dataset.tool==='hl'&&(t==='ul'||t==='st'))));
  if(TM[t]){lastTM=t;const bh=document.querySelector('#mk [data-tool="hl"]'),ic=bh&&bh.querySelector('.ic'),lb=bh&&bh.querySelector('.lb');if(ic)ic.innerHTML=TM[t][1];if(lb)lb.textContent=TM[t][0]}
  if(SH[t]){const ic=$('#bShape .ic');if(ic)ic.innerHTML=SH[t][1]}
 
  $('#bMeas').classList.toggle('on',['len','area','cal','count'].includes(t));$('#bShape').classList.toggle('on',!!SH[t]);hidePop();if(V.doc){paintAnnAll();syncSz()}}
/* a signature or stamp waiting to be placed belongs to the document it was chosen for: it is never
   placed on another one (tab switch, document closed meanwhile) */
function startPending(o){if(!V.doc)return;setTool('select');V.pending=Object.assign({},o,{doc:V.src});$('#viewer').classList.add('pend');toast('Click on the page to place it',3500)}
function placePending(n,p){const o=V.pending;V.pending=null;$('#viewer').classList.remove('pend');if(!o||o.doc!==V.src)return;
  if(o.kind==='rdText'){if(V.locked||licLocked)return;
    const a=addAnn({type:'text',p:n,x:p[0],y:p[1],size:o.points,text:o.text,c:V.color});selectAnn(a.id);return}
  const U=UN(n),w=(o.kind==='sig'?150:170)*U*V.sz,h=w*o.ratio;
  const a=addAnn({type:'img',p:n,x:p[0]-w/2,y:p[1]-h/2,w,h,src:o.src,kind:o.kind||'',label:o.label||''});selectAnn(a.id)}
document.querySelectorAll('#mk [data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
if(TOUCH){const _st=setTool;setTool=function(t){_st(t);const b=document.querySelector('#mk button.on');if(b&&document.body.classList.contains('mkon'))b.scrollIntoView({block:'nearest',inline:'nearest'})}}
/* tools whose shape stays selected when drawn: what is chosen next is for it and for the ones after it */
const SHAPE_TOOLS=/^(line|arrow|rect|ellipse|cloud)$/;
const styled=()=>V.ann.find(x=>x.id===V.selId);
function setColor(c){V.color=c;document.documentElement.style.setProperty('--cc',c);
  const a=styled();if(a&&a.type!=='img'){pushUndo();V.ann[V.ann.indexOf(a)]={...a,c};changed(a.p)}}
$('#mk .swg').innerHTML='<button id="bCol" title="Colour"><i></i></button>';setColor(V.color);
const PAL=['#e11d48','#f97316','#f59e0b','#16a34a','#2563eb','#7c3aed','#111111','#6b7280'];
$('#bCol').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  showPop(b,'<div class="crow">'+PAL.map(c=>'<button class="csw'+(c===V.color?' on':'')+'" data-c="'+c+'" style="background:'+c+'" title="'+c+'"></button>').join('')+'</div><label class="cust">Custom <input type="color" value="'+(/^#[0-9a-f]{6}$/i.test(V.color)?V.color:'#e11d48')+'"></label>')};
$('#pop').addEventListener('change',e=>{if(e.target.type==='color')setColor(e.target.value);else if(e.target.id==='szIn')setSz(e.target.value);else if(e.target.id==='lwIn')setLw(e.target.value)});
$('#bShape').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  showPop(b,Object.keys(SH).map(k=>'<button data-sh="'+k+'">'+icon(SH[k][1])+SH[k][0]+'</button>').join(''))};
[['#mk [data-tool="select"]','select'],['#mk [data-tool="hl"]','hl'],['#mk [data-tool="pen"]','pen'],['#mk [data-tool="text"]','text'],['#mk [data-tool="callout"]','callout'],['#bShape','shape'],['#bMeas','meas'],['#bStamp','stamp'],['#bSign','sign']]
  .forEach(([q,k])=>{const b=$(q);if(b)b.innerHTML=icon(IC[k])+'<span class="lb">'+b.textContent.trim()+'</span>'});
{const bh=document.querySelector('#mk [data-tool="hl"]');bh.title='Highlight text or an area. Click again to switch to underline or strikethrough (keys H, U, S)';
  bh.onclick=()=>{if(!$('#pop').hidden){hidePop();return}
    if(TM[V.tool])showPop(bh,Object.keys(TM).map(k=>'<button data-tm="'+k+'">'+icon(TM[k][1])+TM[k][0]+'</button>').join(''));
    else setTool(lastTM)}}
const SZ0=14,szMin=4,szMax=120;
function annSizeNum(a){const U=UN(a.p);if(a.type==='text'||a.type==='callout')return Math.round(a.size/U);if(a.type==='count')return Math.round(a.r/(7*U)*SZ0);return null}
function curSzNum(){const a=styled();const n=a?annSizeNum(a):null;return n!=null?n:Math.round(V.sz*SZ0)}
function setSz(n){n=Math.max(szMin,Math.min(szMax,Math.round(+n)||SZ0));const a=styled();
  if(a&&annSizeNum(a)!=null){const U=UN(a.p),k=n/SZ0;let u;
    if(a.type==='text'||a.type==='callout')u={size:n*U};else u={r:7*U*k};
    pushUndo();V.ann[V.ann.indexOf(a)]={...a,...u};changed(a.p)}
  else V.sz=n/SZ0;
  $('#bSz').textContent=n;const i=$('#szIn');if(i)i.value=n}
/* the thickness of lines, in points on a page of ordinary size (as every mark, it grows with a large
   sheet). It is kept apart from the size of text: a thin line must not make the next note small */
const LINED=/^(pen|line|arrow|rect|ellipse|cloud|poly|polyline|polygon|meas|len|area)$/,lwMin=.25,lwMax=24;
const LWS=[.5,1,1.5,2,3,4,6,8,12],LW_STEPS=[.25,.5,.75,1,1.5,2,2.5,3,4,5,6,8,10,12,16,20,24];
const lineMode=()=>{const a=styled();return LINED.test(a?a.type:V.tool)};
const lwKey=k=>/^(meas|len|area)$/.test(k)?'mw':'lw';
function curLw(){const a=styled();return Math.round((a?(a.w||0)/UN(a.p):V[lwKey(V.tool)])*100)/100}
function setLw(v){v=Math.max(lwMin,Math.min(lwMax,+v||curLw()));const a=styled();
  if(!a||SHAPE_TOOLS.test(V.tool))V[lwKey(V.tool)]=v;
  if(a&&LINED.test(a.type)&&curLw()!==v){pushUndo();V.ann[V.ann.indexOf(a)]={...a,w:v*UN(a.p)};changed(a.p)}
  syncSz();const i=$('#lwIn');if(i)i.value=v}
/* one step thicker or thinner: the size of text and counts goes by its own steps */
function stepSz(d){
  if(lineMode()){const v=curLw(),l=LW_STEPS.filter(x=>d>0?x>v+.01:x<v-.01);if(l.length)setLw(d>0?l[0]:l[l.length-1]);return}
  const n=curSzNum();setSz(n+d*(n>=36?4:n>=14?2:1))}
const lwSample=v=>'<i class="lws" style="height:'+Math.max(1,Math.min(12,v))+'px"></i>';
function syncSz(){const b=$('#bSz');if(lineMode()){const v=curLw();b.innerHTML=lwSample(v)+'<span>'+v+'</span>'}else b.textContent=curSzNum()}
$('#bSz').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  if(lineMode()){const v=curLw();showPop(b,'<div class="szp"><button data-sz="-1" aria-label="Thinner line">\u2212</button><input id="lwIn" type="number" min="'+lwMin+'" max="'+lwMax+'" step="0.25" value="'+v+'" aria-label="Line thickness"><button data-sz="1" aria-label="Thicker line">+</button></div><div class="lwp">'+LWS.map(w=>'<button data-lw="'+w+'"'+(w===v?' class="on"':'')+'>'+lwSample(w)+'<span>'+w+'</span></button>').join('')+'</div>');return}
  const n=curSzNum();showPop(b,'<div class="szp"><button data-sz="-1">\u2212</button><input id="szIn" type="number" min="'+szMin+'" max="'+szMax+'" value="'+n+'"><button data-sz="1">+</button></div><div class="szp">'+[8,10,12,14,18,24,36].map(v=>'<button data-sz="='+v+'">'+v+'</button>').join('')+'</div><div class="note">'+(styled()?'Changes the selected mark':'Size of new marks')+'</div>')};

/* popups */
/* A menu may grow after opening (translation, saved stamps, Settings).
   Prefer a clear side of the anchor. Keep the whole scroll area reachable. */
let popAnchor=null;
function placePop(){
  const p=$('#pop'),btn=popAnchor;
  if(p.hidden||!btn)return;
  if(!btn.isConnected)return hidePop();
  const r=btn.getBoundingClientRect(),w=p.offsetWidth,h=p.offsetHeight,edge=6,gap=8;
  const clamp=(x,n)=>Math.max(edge,Math.min(x,n-edge));
  let x=btn.id==='bSet'?r.right-w:r.left,y;
  if(btn.closest('#mk.v')){
    x=r.left>innerWidth/2?r.left-w-gap:r.right+gap;y=r.top;
  }else{
    const above=r.top-gap-edge,below=innerHeight-r.bottom-gap-edge;
    y=above>=h||(below<h&&above>below)?r.top-gap-h:r.bottom+gap;
  }
  p.style.left=clamp(x,innerWidth-w)+'px';p.style.top=clamp(y,innerHeight-h)+'px';
}
function showPop(btn,html){
  const p=$('#pop');popAnchor=btn;
  p.innerHTML=html;p.hidden=false;p.scrollTop=p.scrollLeft=0;
  placePop();
}
function hidePop(){$('#pop').hidden=true;popAnchor=null}
addEventListener('resize',placePop);
if(window.ResizeObserver)new ResizeObserver(placePop).observe($('#pop'));
(function(){const mk=$('#mk'),gr=$('#mkGrip'),main=$('#main');let d=null;
  /* the strip that names the tool in use lies along the top of the page area: a floating toolbar
     never goes under it (it could not be seen or dragged back) */
  const top0=()=>{const c=$('#ctx');return c&&!c.hidden&&main.dataset.dock==='float'?c.offsetHeight:0};
  const clamp=(l,t)=>{const R=main.getBoundingClientRect();return[Math.max(0,Math.min(l,R.width-mk.offsetWidth)),Math.max(top0(),Math.min(t,R.height-mk.offsetHeight))]};
  const place=(l,t)=>{[l,t]=clamp(l,t);mk.style.transform='none';mk.style.bottom='auto';mk.style.left=l+'px';mk.style.top=t+'px'};
  const moved=()=>!!mk.style.top;
  gr.onpointerdown=e=>{const r=mk.getBoundingClientRect();d={dx:e.clientX-r.left,dy:e.clientY-r.top};gr.setPointerCapture(e.pointerId);e.preventDefault()};
  gr.onpointermove=e=>{if(!d)return;const R=main.getBoundingClientRect();place(e.clientX-R.left-d.dx,e.clientY-R.top-d.dy)};
  gr.onpointerup=gr.onpointercancel=()=>{if(!d)return;d=null;try{localStorage.setItem('mkpos',JSON.stringify([parseFloat(mk.style.left),parseFloat(mk.style.top)]))}catch(_){}};
  const reset=()=>{mk.style.transform=mk.style.bottom=mk.style.left=mk.style.top='';try{localStorage.removeItem('mkpos')}catch(_){}};
  window.mkKeep=()=>{if(moved()&&main.dataset.dock==='float')place(parseFloat(mk.style.left),parseFloat(mk.style.top))};
  gr.ondblclick=reset;
  const sv=(k,v)=>{try{v?localStorage.setItem(k,v):localStorage.removeItem(k)}catch(_){}};
  const sync=()=>{const vv=mk.classList.contains('v'),m=mk.classList.contains('min');$('#mkRot').textContent=vv?'↔':'↕';$('#mkHide').textContent=m?'✎':'–';$('#mkHide').title=m?'Show markup tools':'Hide toolbar'};
  try{if(localStorage.mkv)mk.classList.add('v');if(localStorage.mkmin)mk.classList.add('min')}catch(_){}
  $('#mkRot').onclick=()=>{mk.classList.toggle('v');sv('mkv',mk.classList.contains('v')?'1':'');reset();sync();hidePop()};
  $('#mkHide').onclick=()=>{mk.classList.toggle('min');sv('mkmin',mk.classList.contains('min')?'1':'');sync();hidePop()};
  sync();
  addEventListener('resize',()=>{if(moved())place(parseFloat(mk.style.left),parseFloat(mk.style.top))});
  if(window.ResizeObserver)new ResizeObserver(()=>{if(moved())place(parseFloat(mk.style.left),parseFloat(mk.style.top))}).observe(mk);
  try{const q=JSON.parse(localStorage.getItem('mkpos')||'null');if(q)place(q[0],q[1])}catch(_){}
})();
document.addEventListener('mousedown',e=>{if(!$('#pop').hidden&&!e.target.closest('#pop')&&!e.target.closest('#mk'))hidePop()});
/* Phones: reading first. The markup bar opens from the pen button in the status bar and docks
   above it; crop joins the markup tools so the status bar fits a 360 px screen in both languages. */
(function(){const mk=$('#mk'),bm=$('#bMk');
  const on=v=>{document.body.classList.toggle('mkon',v);bm.classList.toggle('on',v);bm.setAttribute('aria-pressed',v?'true':'false');if(!v){hidePop();if(V.tool!=='select')setTool('select')}try{localStorage.mkon=v?'1':''}catch(_){}setTimeout(relayout,0)};
  bm.onclick=()=>on(!document.body.classList.contains('mkon'));
  if(!TOUCH)return;
  mk.classList.remove('min','v');
  const crop=$('#bCrop');if(crop){const s=$('#bSign');s.after(crop);crop.classList.remove('ib')}
  let saved=false;try{saved=!!localStorage.mkon}catch(_){}
  document.body.classList.toggle('mkon',saved);bm.classList.toggle('on',saved);bm.setAttribute('aria-pressed',saved?'true':'false');
})();
$('#bMeas').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  showPop(b,'<button data-m="len">Length</button><button data-m="area">Area</button><button data-m="count">Count <small>numbered markers · a new colour starts a new group</small></button><button data-m="cal">Set scale</button><div class="note">'+(V.doc&&calFor(V.cur)?'Scale is set for this page.':'Scale not set yet. Use "Set scale" first.')+'</div>')};
$('#bStamp').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  showPop(b,stampHtml())};
$('#pop').onclick=e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.lb){hidePop();libAct(b.dataset.lb,$('#pop')._book);return}
  if(b.dataset.act==='libadd'){hidePop();const f=V.src;if(f&&f._path)libAdd(f._path,f.name).then(ok=>{if(ok){toast('Added to My Library',2500);showLib()}});return}
  if(b.dataset.act==='libin'){hidePop();setHome(true);return}
  if(b.dataset.fit){hidePop();setFit(b.dataset.fit==='1'?'1':b.dataset.fit)}
  else if(b.dataset.act){hidePop();b.dataset.act==='dark'?toggleDark():b.dataset.act==='lang'?applyLang(LANG==='ar'?'en':'ar'):setFull(!FS)}
  else if(b.dataset.sz){const d=b.dataset.sz;if(d[0]==='=')setSz(+d.slice(1));else stepSz(+d)}
  else if(b.dataset.lw){setLw(b.dataset.lw);hidePop()}
  else if(b.dataset.c){setColor(b.dataset.c);hidePop()}
  else if(b.dataset.tm){setTool(b.dataset.tm)}
  else if(b.dataset.sh){setTool(b.dataset.sh);$('#bShape .ic').innerHTML=SH[b.dataset.sh][1]}
  else if(b.dataset.m)setTool(b.dataset.m);
  else if(b.dataset.si!=null){const u=stampImgs()[+b.dataset.si];if(u)useStampImg(u)}
  else if(b.dataset.sd!=null){const a=stampImgs();a.splice(+b.dataset.sd,1);try{localStorage.stampimgs=JSON.stringify(a)}catch(x){}$('#pop').innerHTML=stampHtml()}
  else if(b.dataset.up!=null){hidePop();$('#stFile').click()}
  else if(b.dataset.s){let t,c;if(b.dataset.s==='c'){t=($('#stxt').value||'').trim();c=V.color;if(!t)return}else{
    [t,c]=STAMPS[+b.dataset.s];
    /* Use the same wording on the canvas and the selected built-in stamp.
       Custom text and previously placed images are left as entered. */
    if(LANG==='ar')t=trStr(t)||t;
  }{const sw=$('#swho');if(sw)try{localStorage.who=sw.value.trim()}catch(x){}}hidePop();startPending(mkStamp(t,c))}};
const STAMPS=[['APPROVED','#16a34a'],['APPROVED AS NOTED','#16a34a'],['REVISE & RESUBMIT','#d97706'],['REJECTED','#dc2626'],['FOR INFORMATION','#2563eb'],['REVIEWED','#16a34a'],['FOR CONSTRUCTION','#16a34a']];
function mkStamp(text,color){
  const who=(lsWho()).trim(),date=new Date().toLocaleDateString('en-GB')+(who?' · '+who:''),fs=48,c=document.createElement('canvas'),x=c.getContext('2d');
  x.font='bold '+fs+'px '+FONT;const w=Math.ceil(Math.max(x.measureText(text).width,x.measureText(date).width*.7))+70,h=Math.ceil(fs*2.3)+20;
  c.width=w;c.height=h;x.font='bold '+fs+'px '+FONT;x.textAlign='center';x.textBaseline='middle';x.strokeStyle=color;x.fillStyle=color;
  x.lineWidth=7;x.beginPath();x.roundRect?x.roundRect(8,8,w-16,h-16,16):x.rect(8,8,w-16,h-16);x.stroke();
  x.fillText(text,w/2,h*.38);x.font='600 '+Math.round(fs*.62)+'px '+FONT;x.fillText(date,w/2,h*.74);
  return{src:c.toDataURL('image/png'),ratio:h/w,kind:'stamp',label:text};
}

/* text editor (text + callout) */
function openEditor(n,pos,ann,extra){
  if(V.locked||licLocked)return;
  clearSel();
  const doc=V.doc;
  const d=pages()[n-1],U=UN(n),sz=ann?ann.size:14*U*V.sz,sc=V.scale,x=ann?ann.x:pos[0],y=ann?ann.y:pos[1],col=ann?ann.c:V.color;
  const ta=document.createElement('textarea');ta.className='ed';ta.value=ann?ann.text:'';ta.rows=ann?ann.text.split('\n').length:1;
  Object.assign(ta.style,{left:x*sc+'px',top:(pageH(n)-y)*sc+'px',fontSize:sz*sc+'px',color:col,minWidth:Math.max(120,sz*sc*8)+'px'});
  d.appendChild(ta);ta.focus();let done=false;
  const fin=ok=>{if(done)return;done=true;const t=ta.value.trim();ta.remove();
    if(doc!==V.doc||V.locked||licLocked||(ann&&!V.ann.includes(ann)))return;
    if(ok&&t){
      if(ann){pushUndo();V.ann[V.ann.indexOf(ann)]={...ann,text:t};changed(n)}
      else{const a={type:extra&&extra.tip?'callout':'text',p:n,x,y,text:t,size:sz,c:col};if(extra&&extra.tip){a.tx=extra.tip[0];a.ty=extra.tip[1]}addAnn(a);ann=a}
      selectAnn(ann.id)
    }else paintAnn(n)};
  ta.onblur=()=>fin(true);
  ta.onkeydown=ev=>{ev.stopPropagation();if(ev.key==='Escape')fin(false);else if(ev.key==='Enter'&&ev.ctrlKey)fin(true)};
  ta.oninput=()=>{ta.rows=ta.value.split('\n').length};
}

/* selection helpers shared with highlight */
function commitHlText(){
  const n=V.sel.n,g=selLines(n),U=UN(n);V.sel=null;paintPage(n);
  if(g.length)addAnn(hlNew({type:mkType(),p:n,rects:g.map(r=>[r.l,r.b-.5*U,r.r,r.t+.5*U]),c:V.color}));
}
/* BUG-03: reading a page's text can take a while. The press that asked for it may meanwhile be
   released, or replaced by another press, a tool change or another document. Every press gets a
   number; after the text arrives the gesture goes on only if it is still the latest press, on the
   same document with the same tool. Released already: it is finished from where it was let go
   (a highlight like a quick drag gives); anything else drops it, so it never comes back armed. */
const TXG={gen:0,down:false,x:0,y:0,ux:0,uy:0};
addEventListener('mousedown',e=>{if(e.button===0){TXG.gen++;TXG.down=true;TXG.waitingPage=0;TXG.released=null}TXG.x=e.clientX;TXG.y=e.clientY},true);
addEventListener('mousemove',e=>{TXG.x=e.clientX;TXG.y=e.clientY},true);
addEventListener('mouseup',e=>{if(e.button===0){TXG.down=false;TXG.ux=e.clientX;TXG.uy=e.clientY;
  // A delayed text read can outlive a layout change. Store PDF coordinates at release.
  const n=TXG.waitingPage,d=n&&V.doc&&pages()[n-1];
  if(d)TXG.released=ptOf(e,d,n);
}},true);
addEventListener('blur',()=>{TXG.gen++});
{const _st=setTool;setTool=function(){TXG.gen++;return _st.apply(this,arguments)}}
const txtTok=n=>{TXG.waitingPage=n||0;return {gen:TXG.gen,doc:V.doc,src:V.src,tool:V.tool}};
const txtLive=t=>!!V.doc&&t.gen===TXG.gen&&t.doc===V.doc&&t.src===V.src&&t.tool===V.tool;
/* where the pointer is now (pressed) or was let go (released), in page n's units */
const txtPt=(n,p)=>{if(!TXG.down&&n===TXG.waitingPage&&TXG.released)return TXG.released;const d=pages()[n-1];if(!d)return p;return ptOf(TXG.down?{clientX:TXG.x,clientY:TXG.y}:{clientX:TXG.ux,clientY:TXG.uy},d,n)};
/* dragging over a page whose words are only a picture (a scan, a drawing with letters made of lines)
   selected nothing and said nothing: say why once for each document, with the tool that reads it */
const NOTEXT={ask:null,said:new WeakSet()};
function noTextHint(x,y){const a=NOTEXT.ask;NOTEXT.ask=null;
  if(!a||a.doc!==V.doc||V.tool!=='select'||Math.hypot(x-a.x,y-a.y)<25||NOTEXT.said.has(V.doc))return;
  NOTEXT.said.add(V.doc);const ar=LANG==='ar';
  toast(ar?'لا نص في هذه الصفحة لتحديده، فهي صورة أو رسم.':'This page has no text to select: it is a picture or a drawing.',7000,licLocked?undefined:{label:ar?'استخراج النص (OCR)':'Read text (OCR)',fn:()=>showTools('ocr')})}
async function hlDown(n,p){
  if(V.native){const t=txtTok(n),ch=await pageText(n);
    if(!txtLive(t))return;
    const q=txtPt(n,p),live=TXG.down;
    if(ch.length){const i=nearest(ch,p),c=ch[i],pad=4*UN(n);
      if(p[0]>=c[1]-pad&&p[0]<=c[3]+pad&&p[1]>=c[2]-pad&&p[1]<=c[4]+pad){const old=V.sel&&V.sel.n;V.sel={n,a:i,b:nearest(ch,q),drag:live,hl:true};if(old&&old!==n)paintPage(old);paintPage(n);if(!live)commitHlText();return}}
    if(!live){const U=UN(n),r=[Math.min(p[0],q[0]),Math.min(p[1],q[1]),Math.max(p[0],q[0]),Math.max(p[1],q[1])];
      if(r[2]-r[0]>2*U&&r[3]-r[1]>2*U)addAnn(hlNew({type:mkType(),p:n,rects:[r],c:V.color}));return}
    V.op={k:'hlrect',n,p0:p,cur:q,doc:V.doc};return}
  V.op={k:'hlrect',n,p0:p,cur:p};
}

/* measuring */
function measDown(n,p,e){
  const k=V.tool;
  if(k!=='cal'&&!calFor(n)){toast('Set the scale first: draw along a known length',3500);setTool('cal');return}
  if(!V.draft||V.draft.n!==n||V.draft.doc!==V.doc){const old=V.draft;V.draft={n,kind:k,pts:[p],cur:p,sx:e.clientX,sy:e.clientY,doc:V.doc};if(old&&old.n!==n)paintAnn(old.n);paintAnn(n);return}
  const D=V.draft;
  if(k==='area'){const first=D.pts[0];if(D.pts.length>=3&&dist(p,first)<10/V.scale){finishMeas();return}D.pts.push(p);paintAnn(n)}
  else{D.pts.push(p);finishMeas()}
}
function finishMeas(){
  const D=V.draft;if(!D)return;V.draft=null;
  /* a draft started on another document is never finished on this one */
  if(D.doc!==V.doc){if(V.doc)paintAnn(D.n);return}
  const U=UN(D.n);
  if(D.kind==='cal'){if(D.pts.length<2||dist(D.pts[0],D.pts[1])<1){paintAnn(D.n);return}
    V.calDraft={n:D.n,len:dist(D.pts[0],D.pts[1]),doc:V.doc};
    // When pages have different scales, start with this page only.
    $('#sall').checked=!Object.keys(V.cal.pages||{}).length;$('#sv').value='';$('#dScale').showModal();$('#sv').focus();paintAnn(D.n);return}
  if(D.kind==='area'&&D.pts.length<3){paintAnn(D.n);return}
  addAnn({type:'meas',kind:D.kind,p:D.n,pts:D.pts,c:V.color,w:U*V.mw});
}
$('#sOk').onclick=async()=>{const v=Number($('#sv').value),C=V.calDraft;
  /* LIFE-01: the scale is only ever set for the document (and line) it was drawn on */
  if(!C||C.doc!==V.doc||!$('#dScale').open){$('#dScale').close();return}
  if(C.confirming)return;
  if(!Number.isFinite(v)||!(v>0)){toast('Enter the real length as a number');return}
  const cal={k:v/C.len,unit:$('#su').value},prev=V.cal||{def:null,pages:{}};
  /* BUG-04: a scale set is a change to the document: it is unsaved until saved, and Undo puts the
     previous scale (for this page or for all pages) back. The same scale again changes nothing. */
  if(!Number.isFinite(cal.k)||cal.k<=0){toast(LANG==='ar'?'ارسم خطًا ذا طول معلوم من جديد.':'Draw a known length again.',3500);return}
  const all=$('#sall').checked, pages={...(prev.pages||{})};
  if(all){
    // The page being calibrated always receives the new scale.
    delete pages[C.n];
    const count=Object.keys(pages).length;
    if(count){
      const ar=LANG==='ar';
      C.confirming=true;
      let action;
      try{
        action=await askChoice(ar?'معايرات خاصة بصفحات أخرى':'Other pages have custom scales',
          ar?'عدد الصفحات الأخرى ذات المقياس الخاص '+count+'. هل تريد الاحتفاظ بمقاييسها عند تغيير المقياس العام؟':
            count+' other page(s) have a custom scale. Keep their scales when changing the default?',
          [{label:ar?'إلغاء':'Cancel',v:'cancel'},{label:ar?'استبدال الكل':'Replace all',v:'replace'},
           {label:ar?'الاحتفاظ بمعايراتها':'Keep custom scales',v:'keep',pri:true}]);
      }finally{C.confirming=false}
      if(!['replace','keep'].includes(action)||C!==V.calDraft||C.doc!==V.doc||V.cal!==prev||!$('#dScale').open)return;
      if(action==='replace')for(const p of Object.keys(pages))delete pages[p];
    }
  }else pages[C.n]=cal;
  const next={def:all?cal:prev.def||null,pages};
  V.calDraft=null;$('#dScale').close();
  if(JSON.stringify(next)!==JSON.stringify(prev)){pushUndo(true);V.cal=next;V.dirty=true;persist();updateSave();updateHistoryUi();if($('#hls')._doc===V.doc)hlBuild()}
  paintAnnAll();setTool('len');toast('Scale set. Click two points to measure a length.',3500)};
$('#sCancel').onclick=()=>$('#dScale').close();
/* closed any way (Cancel, Esc, another document): no scale and no line are left behind */
$('#dScale').addEventListener('close',()=>{/* the close event comes a moment later: if the dialog is already open again for a new line, it is not for this one */if($('#dScale').open)return;const C=V.calDraft;V.calDraft=null;$('#sv').value='';if(C&&C.doc===V.doc&&V.doc)paintAnn(C.n)});

/* signatures */
const sc=$('#sc'),sx=sc.getContext('2d');let sMode='draw',sDown=false,sInk='#111111';
const sp=e=>{const r=sc.getBoundingClientRect();return[(e.clientX-r.left)*sc.width/(r.width||1),(e.clientY-r.top)*sc.height/(r.height||1)]};
sc.onpointerdown=e=>{if(sMode!=='draw')return;sDown=true;try{sc.setPointerCapture(e.pointerId)}catch(x){}const p=sp(e);sx.strokeStyle=sInk;sx.lineWidth=3.2;sx.lineCap='round';sx.lineJoin='round';sx.beginPath();sx.moveTo(p[0],p[1]);sx.lineTo(p[0]+.1,p[1]);sx.stroke()};
sc.onpointermove=e=>{if(!sDown)return;const p=sp(e);sx.lineTo(p[0],p[1]);sx.stroke();sx.beginPath();sx.moveTo(p[0],p[1])};
sc.onpointerup=()=>{sDown=false};
function sType(){sx.clearRect(0,0,sc.width,sc.height);const t=$('#stx').value;if(!t)return;sx.fillStyle=sInk;sx.textBaseline='middle';sx.font='64px '+$('#sfont').value;sx.fillText(t,20,sc.height/2)}
$('#stx').oninput=sType;$('#sfont').onchange=sType;
document.querySelectorAll('#dSign [data-m]').forEach(b=>b.onclick=()=>{sMode=b.dataset.m;document.querySelectorAll('#dSign [data-m]').forEach(x=>x.classList.toggle('on',x===b));$('#stx').hidden=$('#sfont').hidden=sMode!=='type';sx.clearRect(0,0,sc.width,sc.height);if(sMode==='type')sType()});
document.querySelectorAll('#dSign [data-ink]').forEach(b=>b.onclick=()=>{sInk=b.dataset.ink;if(sMode==='type')sType()});
$('#sClear').onclick=()=>{sx.clearRect(0,0,sc.width,sc.height);$('#stx').value=''};
function trimCanvas(c){const x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data;let l=c.width,t=c.height,r=-1,b=-1;
  for(let y=0;y<c.height;y++)for(let i=0;i<c.width;i++)if(d[(y*c.width+i)*4+3]>10){if(i<l)l=i;if(i>r)r=i;if(y<t)t=y;if(y>b)b=y}
  if(r<l)return null;const pad=6,w=r-l+1+pad*2,h=b-t+1+pad*2,o=document.createElement('canvas');o.width=w;o.height=h;o.getContext('2d').drawImage(c,l-pad,t-pad,w,h,0,0,w,h);return o}
const sigs=()=>{try{return JSON.parse(localStorage.sigs||'[]')}catch(e){return[]}};
function showSigs(){const s=sigs();$('#saved').innerHTML=s.length?'<div class="note">Saved signatures</div>'+s.map((u,i)=>'<span class="sg"><button data-u="'+i+'"><img src="'+u+'"></button><button data-d="'+i+'" title="Remove">✕</button></span>').join(''):''}
/* the picture loads asynchronously: it is placed only on the document that was showing when it was chosen */
function useSig(src){const doc=V.src,im=new Image();im.onload=()=>{$('#dSign').close();if(V.doc&&V.src===doc)startPending({src,ratio:im.height/im.width,kind:'sig'})};im.onerror=()=>toast('Could not read that image');im.src=src}
$('#sUse').onclick=()=>{const t=trimCanvas(sc);if(!t){toast('Draw or type your signature first');return}const u=t.toDataURL('image/png');
  try{localStorage.sigs=JSON.stringify([u].concat(sigs()).slice(0,6))}catch(e){toast('Storage is full — remove a saved signature',4000)}
  /* used: the drawing is done with (closing the dialog without using it keeps it for next time) */
  sx.clearRect(0,0,sc.width,sc.height);$('#stx').value='';useSig(u)};
$('#saved').onclick=e=>{const b=e.target.closest('button');if(!b)return;const s=sigs();
  if(b.dataset.u!=null)useSig(s[+b.dataset.u]);else if(b.dataset.d!=null){s.splice(+b.dataset.d,1);try{localStorage.sigs=JSON.stringify(s)}catch(x){}showSigs()}};
/* an unfinished drawing is kept on purpose when the dialog is closed (X or Esc); Clear or Use ends it */
$('#bSign').onclick=()=>{if(!V.doc||$('#dSign').open)return;sDown=false;showSigs();$('#dSign').showModal()};
$('#sX').onclick=()=>$('#dSign').close();


const lsWho=()=>{try{return localStorage.who||''}catch(e){return''}};
const stampImgs=()=>{try{return JSON.parse(localStorage.stampimgs||'[]')}catch(e){return[]}};
function stampHtml(){const im=stampImgs();
  return STAMPS.map((s,i)=>'<button class="stamp" data-s="'+i+'" style="color:'+s[1]+';border-color:'+s[1]+'">'+s[0]+'</button>').join('')
  +'<input type="text" id="swho" placeholder="Name or company on stamps" value="'+esc(lsWho())+'">'
  +'<input type="text" id="stxt" placeholder="Custom stamp text"><button data-s="c">Place custom stamp</button>'
  +(im.length?'<div class="note">My stamps</div>'+im.map((u,i)=>'<span class="sg"><button data-si="'+i+'"><img src="'+u+'"></button><button data-sd="'+i+'" title="Remove">✕</button></span>').join(''):'')
  +'<button data-up>+ Upload stamp image…</button>'}
function useStampImg(u){const doc=V.src,im=new Image();im.onload=()=>{if(V.doc&&V.src===doc)startPending({src:u,ratio:im.height/im.width,kind:'stamp'})};im.onerror=()=>toast('Could not read that image');im.src=u}
const loadImg=src=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=src});
function rmWhite(c){const x=c.getContext('2d'),im=x.getImageData(0,0,c.width,c.height),d=im.data;
  for(let i=0;i<d.length;i+=4){const l=.299*d[i]+.587*d[i+1]+.114*d[i+2],a=l>=235?0:l<=150?255:255*(235-l)/85;d[i+3]=Math.min(d[i+3],a)}x.putImageData(im,0,0)}
$('#sImg').onclick=()=>$('#sFile').click();
$('#sFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const im=await loadImg(URL.createObjectURL(f)),s=Math.min(sc.width/im.width,sc.height/im.height),w=im.width*s,h=im.height*s;
    sx.clearRect(0,0,sc.width,sc.height);sx.drawImage(im,(sc.width-w)/2,(sc.height-h)/2,w,h);rmWhite(sc)}catch(err){toast('Could not read that image')}};
$('#stFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const im=await loadImg(URL.createObjectURL(f)),k=Math.min(1,500/Math.max(im.width,im.height)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(im.width*k));c.height=Math.max(1,Math.round(im.height*k));c.getContext('2d').drawImage(im,0,0,c.width,c.height);rmWhite(c);
    const t=trimCanvas(c);if(!t){toast('That image looks empty');return}const u=t.toDataURL('image/png');
    try{localStorage.stampimgs=JSON.stringify([u].concat(stampImgs()).slice(0,6))}catch(x){toast('Storage is full — remove a saved stamp',4000)}useStampImg(u)}catch(err){toast('Could not read that image')}};

/* Markup is written as real PDF annotations (see annots.js): other apps can show, move and
   delete it, and Rasm turns it back into editable markup when the file is opened again. */
async function rasterAnn(a,vb){
  const ph=pageH(a.p),w=vb[2]-vb[0],h=vb[3]-vb[1],s=Math.max(1,Math.min(4,4000/Math.max(w,h,1)));
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+f(vb[0])+' '+f(ph-vb[3])+' '+f(w)+' '+f(h)+'" width="'+Math.ceil(w*s)+'" height="'+Math.ceil(h*s)+'">'+annEl(a,ph)+'</svg>';
  const img=new Image();await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Could not draw markup'));img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
  const c=document.createElement('canvas');c.width=Math.ceil(w*s);c.height=Math.ceil(h*s);const cx=c.getContext('2d');
  /* a text edit is opaque to its edge (page colour), so no reader draws a faint outline round it */
  if(a.type==='tedit'){cx.fillStyle=/^#[0-9a-f]{6}$/i.test(a.bg||'')?a.bg:'#ffffff';cx.fillRect(0,0,c.width,c.height)}
  cx.drawImage(img,0,0,c.width,c.height);
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));return new Uint8Array(await blob.arrayBuffer())}
const annText=a=>a.type==='text'||a.type==='callout'||a.type==='tedit'?String(a.text||''):a.type==='count'?String(cntNo(a)):'';
/* The file as it should be saved: page edits applied, markup and form entries written in. */
const annOpt=()=>({size:n=>[pageW(n),pageH(n)],bbox:bboxOf,unit:UN,raster:rasterAnn,text:annText,cal:V.cal});
/* The app: markup is added by the engine at the end of a copy of the file, so a big PDF never
   passes through the page. Not for form entries, redaction or a file opened from bytes. */
const marksNative=()=>!!(T&&V.native&&!V.noNative&&!V.rotBytes&&!V.pwd&&(V.workPath||V.src&&V.src._path)&&!(typeof formDirty==='function'&&formDirty())&&!V.ann.some(a=>a.type==='redact'));
/* A small PDF with the same pages (boxes and turns from the engine) holding only the markup. */
async function marksStub(){
  const want=[...new Set(V.ann.map(a=>a.p))].filter(n=>n>=1&&n<=V.doc.numPages).sort((a,b)=>a-b);
  const bx=want.length?await inv('pdf_boxes',{pages:want.map(n=>n-1)}):[],at=new Map(want.map((n,i)=>[n,bx[i]]));
  const pdf=await PDFDocument.create();
  for(let n=1;n<=V.doc.numPages;n++){const b=at.get(n);if(!b){pdf.addPage([10,10]);continue}
    const w=b[3]-b[1],h=b[4]-b[2],pg=pdf.addPage([w,h]);pg.setMediaBox(b[1],b[2],w,h);if(b[0])pg.setRotation(degrees(b[0]))}
  await RasmAnnots.write(pdf,V.ann,annOpt());
  return new Uint8Array(await pdf.save({useObjectStreams:false}))}
/* Conflict copies must use the revision behind the open tab.
   null means independent working bytes/path, false means stop without writing.
   html-only / older bridges may not expose an identity on ordinary exports. */
async function revisionBase(src,conflict){
  if(V.rotBytes||V.workPath||!T||!src._path||V.noNative)return null;
  const id=src._id;
  if(!id&&!conflict||PHONE)return null;
  if(!conflict&&(await inv('file_changed',{path:src._path}).catch(()=>null))===false)return null; /* no need to read it whole */
  if(id)for(const path of [src._spare,src._path]){
    if(path&&await inv('pdf_identity',{path}).catch(()=>null)===id)return path;
  }
  toast(LANG==='ar'?'تغيّر الملف أو تعذّر التحقق من النسخة المفتوحة. لم يُحفظ شيء. أبقِ التبويب مفتوحًا واستعد النسخة الأصلية ثم أعد المحاولة.':'The open version could not be verified. Nothing was saved. Keep this tab open, restore the original version and try again.',0);
  return false;
}
async function marksSave(to,inplace,force,source){
  const enc=encodeURIComponent;
  await T.core.invoke('marks_save',await rawBody(await marksStub()),{headers:{base:enc(source||V.workPath||V.src._path),to:enc(to),inplace:inplace?'1':'0',clean:V.taken?'1':'0',force:force?'1':'0'}})}
async function bakedBytes(source){
  if(V.ann.some(a=>a.type==='redact'))throw Error('apply or remove the redaction boxes first (Redact tool)');
  const src=V.src,bytes=source?new Uint8Array(await inv('read_file',{path:source,cur:true})):await workBytes();
  const forms=typeof formDirty==='function'&&formDirty();
  if(!V.ann.length&&mkEmpty()&&!forms)return bytes;
  const pdf=await PDFDocument.load(bytes,{ignoreEncryption:true});
  if(pdf.isEncrypted)throw Error('this PDF is password-protected, so markup cannot be added to it');
  if(V.ann.length||!mkEmpty())await RasmAnnots.write(pdf,V.ann.filter(a=>a.type!=='redact'),annOpt());
  let so={};if(forms)so=await formApply(pdf)||{};
  return new Uint8Array(await pdf.save({useObjectStreams:false,...so}))}
/* Save as. RC2-01: it runs as a document transaction (docTx), so it is bound to the document
   and revision it was asked for. A copy leaves the open file as it is: when that file can be
   saved where it is, its changes stay unsaved there (nothing is silently thrown away); only a
   document that cannot be saved in place (no file on disk, a read-only share) counts as saved. */
function saveMarked(){return docTx(()=>saveMarked1())}
async function saveMarked1(o){
  if(!V.doc||roSave())return false;
  if(o?.conflict)await useSpare();
  const src=V.src,rev0=V.rev,wp0=V.workPath,sole=!!(o&&o.sole)||!canSaveInPlace();
  const marked=!!(V.ann.length||V.rotBytes||V.workPath),nm=src.name.replace(/\.pdf$/i,'');
  const same=()=>{if(V.src!==src||V.workPath!==wp0)throw Error('The document changed while saving.')};
  toast('Saving…',0);
  try{
    const name=nm+(marked?'-markup':'-copy')+'.pdf';
    if(T&&pagesOnly()){ /* the engine's copy as it is, without passing through the page */
      const p=await inv('pick_save',{name,label:'PDF',ext:'pdf'});if(!p)throw Error('Save cancelled');same();
      await inv('copy_out',{from:wp0,to:p});lastSaved={path:p,name:base(p),bytes:null};
    }else if(marksNative()){
      const p=await inv('pick_save',{name,label:'PDF',ext:'pdf'});if(!p)throw Error('Save cancelled');same();
      const from=await revisionBase(src,!!o?.conflict);same();if(from===false)return false;
      try{await marksSave(p,false,false,from)}catch(e){same();await T.core.invoke('write_file',await rawBody(await bakedBytes(from)),{headers:{path:encodeURIComponent(p)}})}
      lastSaved={path:p,name:base(p),bytes:null};
    }else{
      const from=await revisionBase(src,!!o?.conflict);same();if(from===false)return false;
      await save(await bakedBytes(from),name);
    }
    const clean=sole&&V.src===src&&V.rev===rev0;if(clean)V.dirty=false;
    updateSave();diag('saveas.ok',{sole});
    toast(sole?(marked?'Saved with your markup':'Saved'):'Saved a copy. '+src.name+' still has its unsaved changes.',9000,{label:'Open copy',fn:()=>openSaved(lastSaved)});return true;
  }catch(e){if(e.message!=='Save cancelled')diag('saveas.fail',{k:errKind(e),os:osCode(String(e&&e.message||e))});toast(e.message==='Save cancelled'?'':'Could not save: '+friendlyErr(e),6000);return false}
}
/* Ctrl+S: write the changes into the file that is open. Falls back to Save as in the web app
   or for a PDF that did not come from a file on disk. */
const canSaveInPlace=()=>!!(T&&V.src&&V.src._path&&!V.noNative);
/* IA-01: a save is a transaction bound to one document. It waits its turn with tab switches
   and other saves (the same queue as openTab), nothing can be edited while it runs, and its
   end only touches the document and tab it started with. */
function saveInPlace(force){return docTx(()=>saveTx1(force===true))}
/* RC2-01: the one transaction for everything that writes the open document to disk: Save,
   Save as, direct tools, save before close or update, signed copies. The document is the one
   on screen when it was asked for; it waits its turn with tab switches and other saves; if
   another document is on screen by then, nothing is written; nothing can be edited while it
   runs; and only the revision it wrote is ever marked saved (each step checks V.rev). A call
   made from inside a running transaction runs straight away (never queued behind itself). */
let txDepth=0;
function docTx(run){
  if(txDepth)return run(V.src);
  const src=V.src,p=tabQ.then(async()=>{
    if(!V.doc||V.src!==src){if(src)toast('Another document was opened before this one could be saved. Nothing was saved.',6000);diag('save.moved',{});return false}
    txDepth++;V.saving=true;document.body.classList.add('saving');
    try{await useSpare();return await run(src)}finally{txDepth--;V.saving=false;document.body.classList.remove('saving')}});
  tabQ=p.catch(()=>false);return p}
document.addEventListener('keydown',e=>{if(V.saving&&!(e.target&&e.target.closest&&e.target.closest('dialog'))){e.preventDefault();e.stopImmediatePropagation()}},true);
async function saveTx1(force){
  if(!V.doc||roSave())return false;
  if(!canSaveInPlace())return saveMarked1({sole:true});
  if(force)await useSpare();
  const src=V.src,path=src._path,tab=curTab,rev0=V.rev;
  /* the last save reached the disk but the file could not be shown again: show it first, so the
     markup now inside the file is never added a second time */
  if(V.reloadPending===src){if(!(await reloadSaved(src)))return false;if(!V.dirty){toast('Saved',2500);return true}}
  /* Android: a file another app shared without write access (or whose access lapsed) can only be
     saved as a new file; saving "in place" would only change Rasm's hidden copy */
  if(!(await inv('can_save_in_place',{path}).catch(()=>true))){toast('This file can\'t be changed where it came from. Choose where to save it.',4000);return saveMarked1({sole:true})}
  toast('Saving…',0);
  const wp=V.workPath;
  /* R-03 step 1: write to disk. Rust writes a unique temporary file beside the original, checks
     it is a whole PDF, and only then moves it over the original; on failure the original, the
     unsaved changes and the recovery draft stay exactly as they were. */
  try{
    const only=pagesOnly(),nat=!only&&marksNative();
    const from=force?await revisionBase(src,true):null;if(from===false)return false;
    const out=only||nat?null:await bakedBytes(from),inPlace=async b=>T.core.invoke('save_in_place',await rawBody(b),{headers:{path:encodeURIComponent(path),force:force?'1':'0'}});
    /* the draft for the old content must be on disk (or gone) before the file changes, so a
       late draft write can never bring the saved changes back as "unsaved" (IA-02) */
    clearTimeout(pst);pst=0;await mkIdle(mkKey(src));
    if(only)await inv('save_file_in_place',{from:wp,path,force:!!force});
    else if(nat){try{await marksSave(path,true,force,from)}catch(e){if(/CHANGED_OUTSIDE|another program|read-only|denied/i.test(String(e&&e.message||e)))throw e;await inPlace(await bakedBytes(from))}}
    else await inPlace(out);
  }catch(e){
    persist(); /* the draft keeps the changes */
    if(errKind(e)==='changed'){toast('');const a=await askChanged(src.name);if(a==='overwrite')return saveTx1(true);if(a==='saveas')return saveMarked1({conflict:true});return false}
    diag('save.fail',{k:errKind(e),os:osCode(String(e&&e.message||e))});
    toast('Could not save: '+friendlyErr(e)+' Your file was not changed.',0,{label:'Save as…',fn:saveMarked});return false}
  /* step 2: the file on disk now holds everything. Show it again from disk; a failure here is
     reported as exactly that, never as a failed save, and never hidden. */
  setRotMap(src,{});
  diag('save.ok',{via:wp?'work':'file'});
  if(V.src!==src||curTab!==tab){
    /* never expected (the queue and the veil prevent it): the document on screen is not the one
       saved, so nothing of it is touched; the saved tab is shown again from disk next time */
    const t=TABS.find(x=>x.f===src);if(t&&t.snap){if(t.snap.rev===rev0)t.snap.dirty=false;t.snap.wp=null}
    diag('save.other',{});toast('Saved',2500);return true}
  if(V.rev===rev0)V.dirty=false;
  if(curTab)curTab.snap=null;
  const ok=await reloadSaved(src,wp);
  if(ok)toast('Saved',2500);
  return true;
}
/* Shows a just-saved file again from disk. The old working copy is only dropped once the saved
   file is on screen. */
async function reloadSaved(src,wp){
  await inv('pdf_forget',{key:tkey(src)}).catch(()=>{});
  const sl=viewer.scrollLeft,st=viewer.scrollTop;
  const ok=await openDoc(src,undefined,{reload:1});
  if(!ok){V.reloadPending=src;V.dirty=false;updateSave();diag('save.reload-fail',{k:errKind(V.lastOpenErr)});
    toast('Saved to disk, but Rasm could not show the saved file again: '+friendlyErr(V.lastOpenErr),0,{label:'Retry',fn:()=>reloadSaved(src,wp).then(o=>{if(o)toast('Saved',2500)})});return false}
  V.reloadPending=null;viewer.scrollLeft=sl;viewer.scrollTop=st;
  if(wp&&wp!==V.workPath)inv('drop_made',{path:wp}).catch(()=>{});
  return true}
$('#bSave').onclick=saveInPlace;if($('#bSaveAs'))$('#bSaveAs').onclick=saveMarked;$('#bUndo').onclick=undo;$('#bRedo').onclick=redo;$('#bDel').onclick=delSel;

/* mouse + keyboard */
const viewer=$('#viewer');
viewer.addEventListener('mousedown',async e=>{
  if(e.button!==0||!V.doc||e.target.tagName==='TEXTAREA')return;
  const d=e.target.closest('.pg'),n=d?+d.dataset.n:0;
  if(V.pending){if(d){e.preventDefault();placePending(n,ptOf(e,d,n))}return}
  if(V.tool==='select'||(V.tool==='text'&&e.target.closest('.an [data-note]'))){
    const hd=e.target.closest('[data-h]'),g=e.target.closest('[data-id]');
    if(d&&(hd||g)){const id=hd?V.selId:+g.dataset.id,a=V.ann.find(x=>x.id===id);
      if(a){
        /* the second press of a double-click on a text note or callout edits its text in place
           (the dblclick event may never arrive: the mark is redrawn between the two presses) */
        if(!hd&&e.detail>=2&&a.type==='tedit'){e.preventDefault();dropDrag();teEdit(a);return}
        if(!hd&&e.detail>=2&&(a.type==='text'||a.type==='callout')){e.preventDefault();dropDrag();if(!d.querySelector('textarea.ed'))openEditor(a.p,null,a);return}
        selectAnn(id);
        /* BUG-01: dragging a callout's text box moves only the box (the tip stays put, the leader
           line follows); Shift+drag or the move-all handle moves the whole callout */
        let k=hd?(hd.dataset.h==='1'?'resize':hd.dataset.h):(a.type==='callout'&&!e.shiftKey?'cbox':'move');
        if(!EDIT_KINDS.test(k)||(k==='cbox'||k==='cres')&&a.type!=='callout'){e.preventDefault();return}
        V.op=editBegin(k,n,ptOf(e,d,n),a);e.preventDefault();return}}
    if(V.selId!=null)selectAnn(null);
    {const ae=document.activeElement;if(ae&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName))ae.blur()}
    if(!V.native&&!(d&&ocrPage(n)))return;
    if(!d){clearSel();return}
    /* the press point is taken now, in page units: the page can move while its text is read */
    const p0=ptOf(e,d,n),tk=txtTok(n),ch=await pageText(n);if(!txtLive(tk))return;if(!ch.length){clearSel();NOTEXT.ask=ch._err?null:{n,doc:V.doc,x:e.clientX,y:e.clientY};if(!TXG.down)noTextHint(TXG.ux,TXG.uy);return}
    const i=nearest(ch,p0),old=V.sel&&V.sel.n;V.sel={n,a:i,b:nearest(ch,txtPt(n,p0)),drag:TXG.down};
    if(old&&old!==n)paintPage(old);paintPage(n);e.preventDefault();return;
  }
  if(!d)return;e.preventDefault();const p=ptOf(e,d,n);
  /* the shape just drawn keeps its handles while its tool is still in hand: they resize it, and a
     press anywhere else starts the next shape */
  if(SHAPE_TOOLS.test(V.tool)&&V.selId!=null){
    const hd=e.target.closest('.an [data-h]'),a=hd&&V.ann.find(x=>x.id===V.selId);
    if(a&&EDIT_KINDS.test(hd.dataset.h)){V.op=editBegin(hd.dataset.h,n,p,a);return}
    selectAnn(null)}
  switch(V.tool){
    case'pen':V.op={k:'pen',n,pts:[p]};break;
    case'hl':case'ul':case'st':await hlDown(n,p);break;
    case'text':openEditor(n,p,null);break;
    case'edtext':await teDown(n,p);break;
    case'callout':V.op={k:'callout',n,tip:p,cur:p};break;
    case'line':case'arrow':case'rect':case'ellipse':case'cloud':V.op={k:'shape',kind:V.tool,n,p0:p,cur:p};break;
    case'len':case'area':case'cal':measDown(n,p,e);break;
    case'count':addAnn({type:'count',p:n,x:p[0],y:p[1],c:V.color,r:7*UN(n)*V.sz});break;
    /* crop and redaction rectangles: their own ops, only ever started by their own tool */
    case'redact':V.op={k:'redact',n,p0:p,cur:p};break;
    case'crop':V.op={k:'crop',n,p0:p,cur:p};break;
  }
  if(V.op&&!V.op.doc)V.op.doc=V.doc;
});
/* Keep the menu tied to the clicked page/mark, even when a different page has a selection. */
function hidePageMenu(){const m=$('#cmenu');if(m){m.hidden=true;m.onclick=null}}
viewer.addEventListener('contextmenu',e=>{
  const d=e.target.closest('.pg');
  if(!d||!V.doc||e.target.closest('textarea,input,select,[contenteditable]'))return;
  e.preventDefault();
  const n=+d.dataset.n,doc=V.doc,pos=ptOf(e,d,n),g=e.target.closest('.an [data-id]');
  const id=g?+g.dataset.id:e.target.closest('.an [data-h]')?V.selId:markAround(n,pos);
  const a=id==null?null:V.ann.find(x=>x.id===id&&x.p===n);
  const writable=()=>!licLocked&&!V.locked;
  const actions=new Map();
  let m=$('#cmenu');
  if(!m){
    m=document.createElement('div');m.id='cmenu';m.setAttribute('role','menu');document.body.appendChild(m);
    m.addEventListener('mousedown',ev=>ev.stopPropagation());
    m.addEventListener('keydown',ev=>{
      const items=[...m.querySelectorAll('button')],i=items.indexOf(document.activeElement);
      if(ev.key==='Escape'||ev.key==='Tab'){ev.stopPropagation();hidePageMenu();return}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(ev.key))return;
      ev.preventDefault();ev.stopPropagation();
      items[ev.key==='Home'?0:ev.key==='End'?items.length-1:(i+(ev.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
    });
  }
  m.replaceChildren();
  const item=(key,en,ar,fn)=>{
    const b=document.createElement('button');b.type='button';b.dataset.a=key;
    b.setAttribute('role','menuitem');b.setAttribute('data-keep','');
    b.textContent=LANG==='ar'?ar:en;m.appendChild(b);actions.set(key,fn);return b;
  };
  /* a row of small buttons (shapes, colours): the same menu items, side by side */
  const row=(key,en,ar,list)=>{
    const r=document.createElement('div');r.className='cmRow';r.dataset.a=key;r.setAttribute('role','group');
    const h=document.createElement('span');h.textContent=LANG==='ar'?ar:en;r.setAttribute('aria-label',h.textContent);r.appendChild(h);
    for(const x of list){const b=item(key+':'+x.k,x.en,x.ar,x.fn);b.title=b.textContent;b.setAttribute('aria-label',b.textContent);b.textContent='';
      if(x.icon)b.innerHTML=icon(x.icon);else if(x.html){b.className='lw';b.innerHTML=x.html}else{b.className='sw';b.style.background=x.k}
      if(x.on){b.classList.add('on');b.setAttribute('aria-current','true')}r.appendChild(b)}
    m.appendChild(r);
  };
  const draft=drawMenu(item);
  if(!draft&&a){
    if(writable())selectAnn(a.id);
    if(annText(a))item('copy','Copy text','نسخ النص',()=>copyText(annText(a)));
    if(writable()){
      if(['text','callout','tedit'].includes(a.type))item('edit','Edit text','تعديل النص',()=>{
        if(writable()){if(a.type==='tedit')teEdit(a);else openEditor(n,null,a)}
      });
      markMenu(item,row,n,a,()=>writable()&&V.selId===id);
      item('delete','Delete mark','حذف التعليق',()=>{if(writable()&&V.selId===id)delSel()});
    }
  }
  if(!draft&&(!a||!actions.size)){
    if(writable())pageMarkMenu(item,n,pos);
    if(V.sel&&V.sel.n===n)item('copy','Copy selection','نسخ التحديد',copySel);
    if(V.native||ocrPage(n)){
      item('sel','Select all text on this page','تحديد نص الصفحة',()=>selectPage(n));
      item('all','Copy all text on this page','نسخ نص الصفحة بالكامل',async()=>{if(await selectPage(n))copySel()});
    }
    if(writable())item('new','Add text here','إضافة نص هنا',()=>{if(writable()){setTool('select');openEditor(n,pos,null)}});
    item('find','Find in document','بحث في المستند',showFind);
    if(!licLocked)item('ocr','Text from scan (OCR)','استخراج النص (OCR)',()=>{if(!licLocked)showTools('ocr')});
  }
  if(!draft)window.RasmDesk?.menu(item,n,a);
  menuGroups(m);
  m.onclick=ev=>{
    const b=ev.target.closest('button');if(!b)return;
    hidePageMenu();
    if(V.doc===doc&&d.isConnected&&(!a||V.ann.includes(a)))actions.get(b.dataset.a)();
  };
  m.style.left=m.style.top='4px';m.hidden=false;
  m.style.left=Math.max(4,Math.min(e.clientX,innerWidth-m.offsetWidth-4))+'px';
  m.style.top=Math.max(4,Math.min(e.clientY,innerHeight-m.offsetHeight-4))+'px';
  m.querySelector('button').focus({preventScroll:true});
});
for(const event of ['mousedown','blur','resize'])window.addEventListener(event,hidePageMenu);
viewer.addEventListener('scroll',hidePageMenu,{passive:true});
viewer.addEventListener('dblclick',e=>{
  const g=e.target.closest('[data-id]'),a=g&&V.ann.find(x=>x.id===+g.dataset.id);
  if(V.tool==='select'&&a&&a.type==='tedit'){if(!pages()[a.p-1]||!pages()[a.p-1].querySelector('input.ted'))teEdit(a);return}
  if(V.tool==='select'&&a&&(a.type==='text'||a.type==='callout')){if(!pages()[a.p-1]||!pages()[a.p-1].querySelector('textarea.ed'))openEditor(a.p,null,a);return}
  const D=V.draft;if(D&&D.kind==='area'){if(D.pts.length>1&&dist(D.pts[D.pts.length-1],D.pts[D.pts.length-2])<2/V.scale)D.pts.pop();finishMeas()}
});
window.addEventListener('mousemove',e=>{
  const s=V.sel;
  if(s&&s.drag){const d=pages()[s.n-1],ch=V.cache.get(s.n);if(d&&ch){const i=nearest(ch,ptOf(e,d,s.n));if(i!==s.b){s.b=i;paintPage(s.n)}}}
  let o=V.op;
  if(o&&o.doc!==V.doc){V.op=o=null}
  if(o){const d=pages()[o.n-1];if(d){const p=ptOf(e,d,o.n),U=UN(o.n);
    if(o.k==='pen'){const l=o.pts[o.pts.length-1];if(dist(p,l)>.6*U){o.pts.push(p);paintAnn(o.n)}}
    else if(o.k==='hlrect'||o.k==='callout'||o.k==='crop'||o.k==='redact'){o.cur=p;paintAnn(o.n)}
    else if(o.k==='shape'){o.cur=shAdj(o.kind,o.p0,p,e.shiftKey);paintAnn(o.n)}
    else if(o.k==='edit'){
      /* the mark changes, the history does not until the drag ends (BUG-05) */
      const idx=V.ann.findIndex(a=>a.id===o.orig.id);
      if(idx<0){V.op=null;return}
      o.moved=true;V.ann[idx]=editMark(o.orig,o.e,o.p0,p,U);
      paintAnn(o.n)}}}
  if(V.draft&&V.draft.doc!==V.doc)V.draft=null;
  if(V.draft){const d=pages()[V.draft.n-1];if(d){V.draft.cur=ptOf(e,d,V.draft.n);paintAnn(V.draft.n)}}
});
window.addEventListener('mouseup',e=>{
  if(V.sel){const h=V.sel.hl;V.sel.drag=false;if(h)commitHlText()}
  if(NOTEXT.ask&&e.button===0)noTextHint(e.clientX,e.clientY);
  const D=V.draft;
  if(D&&D.kind!=='area'&&D.pts.length===1&&Math.hypot(e.clientX-D.sx,e.clientY-D.sy)>8){D.pts.push(D.cur);finishMeas()}
  const o=V.op;if(!o)return;V.op=null;
  /* LIFE-01: a drag started on another document never ends on this one */
  if(o.doc!==V.doc)return;
  const U=UN(o.n);
  if(o.k==='pen'){if(o.pts.length>1)addAnn({type:'pen',p:o.n,pts:o.pts,c:V.color,w:U*V.lw});else paintAnn(o.n)}
  else if(o.k==='hlrect'){const r=[Math.min(o.p0[0],o.cur[0]),Math.min(o.p0[1],o.cur[1]),Math.max(o.p0[0],o.cur[0]),Math.max(o.p0[1],o.cur[1])];
    if(r[2]-r[0]>2*U&&r[3]-r[1]>2*U)addAnn(hlNew({type:mkType(),p:o.n,rects:[r],c:V.color}));else paintAnn(o.n)}
  else if(o.k==='shape'){if(dist(o.p0,o.cur)>4*U)selectAnn(addAnn(shapeAnn(o,U)).id);else paintAnn(o.n)}
  /* a crop is only ever asked for by the Crop tool, on its own document, for a real rectangle;
     no other op (and no unknown one) ever ends in a crop */
  else if(o.k==='crop'||o.k==='redact'){const r=boxR(o);paintAnn(o.n);const ok=r.every(Number.isFinite)&&r[2]-r[0]>3*U&&r[3]-r[1]>3*U&&o.n>=1&&o.n<=V.doc.numPages;
    if(ok&&o.k==='redact'&&V.tool==='redact'){addAnn({type:'redact',p:o.n,r});redactUi()}
    else if(ok&&o.k==='crop'&&V.tool==='crop')cropAsk(o.n,r)}
  else if(o.k==='callout'){const far=dist(o.tip,o.cur)>14*U,pos=far?o.cur:[o.tip[0]+40*U,o.tip[1]+30*U];openEditor(o.n,pos,null,{tip:o.tip})}
  else if(o.k==='edit')editCommit(o)
});
/* BUG-05: a drag whose end will never be seen (the window lost focus, the pointer was taken away)
   puts the mark back instead of leaving it half moved */
window.addEventListener('blur',()=>dropDrag());
window.addEventListener('pointercancel',()=>{if(V.op&&V.op.k==='edit'||typeof M2!=='undefined'&&M2.op)dropDrag()});
document.addEventListener('keydown',e=>{
  if(/INPUT|SELECT|TEXTAREA/.test((document.activeElement||{}).tagName||''))return;
  const kk=/^Key[A-Z]$/.test(e.code||'')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
  if(e.ctrlKey&&kk==='z'){e.preventDefault();e.shiftKey?redo():undo()}
  else if(e.ctrlKey&&kk==='y'){e.preventDefault();redo()}
  else if(e.ctrlKey&&kk==='s'){e.preventDefault();e.shiftKey?saveMarked():saveInPlace()}
  else if((e.key==='Delete'||e.key==='Backspace')&&V.selId!=null){e.preventDefault();delSel()}
  else if(e.key==='Escape'){cancelCapture();V.pending=null;viewer.classList.remove('pend');if(V.tool!=='select')setTool('select');else selectAnn(null);if(V.doc)paintAnnAll()}
  else if(e.key==='Enter'&&V.draft&&V.draft.kind==='area')finishMeas();
});

/* ---------- tabs: several PDFs in one window ---------- */
const TABS=[];let curTab=null;
const tkey=f=>f._path||draftKeys.get(f)||('f:'+f.name+':'+(f.size||0));
function snapTab(t){if(!t||!V.doc)return;t.snap={file:t.f,sec:V.sec,native:V.native,base:mkBase,picture:viewKey(),count:V.doc.numPages,view:V.view,rev:V.rev,pageOps:V.pageOps,form:V.form,ann:V.ann,undo:V.undo,redo:V.redo,cal:V.cal,nid:V.nid,rb:V.rotBytes,wp:V.workPath,tk:V.taken,ocr:V.ocr,pwd:V.pwd,fit:V.fit,fitMode:V.fitMode,scale:V.scale,sl:viewer.scrollLeft,st:viewer.scrollTop,cur:V.cur,dirty:V.dirty,rp:V.reloadPending}}
function restoreSnap(f,n){
  mkBase=n.base||'';
  Object.assign(V,{src:f,selId:null,_mkForm:null,ann:n.ann,undo:n.undo,redo:n.redo,cal:n.cal,nid:n.nid,
    form:n.form||null,pageOps:n.pageOps||[],dirty:!!n.dirty,reloadPending:n.rp||null,ocr:n.ocr||null,
    fit:n.fit,fitMode:n.fitMode,scale:n.scale,cur:Math.min(V.doc.numPages,Math.max(1,n.cur||1))});
}
const WIN_IC='<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';
const tabDirty=t=>t===curTab?!!V.dirty:!!(t.snap&&t.snap.dirty);
/* Re-evaluate when header space changes, without overriding manual scrolling. */
function showActiveTab(){
  const el=$('#dtabs');if(el.hidden)return;
  const on=el.querySelector('.dt.on');
    if(on){const r=el.getBoundingClientRect(),b=on.getBoundingClientRect(),rtl=getComputedStyle(el).direction==='rtl',pad=[...el.querySelectorAll('.plus')].reduce((n,x)=>n+x.offsetWidth,4);
      const lo=r.left+(rtl?pad:0),hi=r.right-(rtl?0:pad);if(b.left<lo)el.scrollLeft-=lo-b.left;else if(b.right>hi)el.scrollLeft+=b.right-hi}
}
if(window.ResizeObserver)new ResizeObserver(showActiveTab).observe($('#dtabs'));
else addEventListener('resize',showActiveTab);
function renderTabs(){
  window.RasmDesk?.sync();
  const el=$('#dtabs'),show=TABS.length>=2,changed=el.hidden===show;el.hidden=!show;
  const html=TABS.map((t,i)=>'<div class="dt'+(t===curTab?' on':'')+'" data-i="'+i+'" title="'+esc(t.f._path||t.name)+'"><span>'+(tabDirty(t)?'• ':'')+esc(t.name)+'</span><button data-x="'+i+'" title="Close (Ctrl+W)">✕</button></div>').join('')+'<button class="plus" id="dtNew" title="Open another PDF (Ctrl+O)">+</button>'+(canSplit()?'<button class="plus" id="dtWin" title="Move this file to its own window (or drag its tab out)" aria-label="Move this file to its own window">'+icon(WIN_IC)+'</button>':'');
  if(el._tabs!==html){el.innerHTML=html;el._tabs=html}
  /* with many files the row is wider than its place: the tab on screen is brought into view */
  if(show&&(el._cur!==curTab||changed)){el._cur=curTab;showActiveTab()}
  // Opening a new document already reads the new dimensions in fitScale().
  if(changed&&curTab&&V.src===curTab.f)relayout();
}
/* R-02: every way of opening (picker, Recent, library, Explorer, drag and drop, results of the
   Tools, tab switches) comes through here, one at a time, so two opens never interleave. */
let tabQ=Promise.resolve();
function openTab(f,pwd){const p=tabQ.then(()=>openTab1(f,pwd)).catch(e=>{diag('tab.error',{e:String(e&&e.message||e).slice(0,120)});return false});tabQ=p;return p}
/* After a failed open the engine and the page must show the same document again. */
async function backTo(prev){
  if(!prev||!TABS.includes(prev)){if(!V.doc){curTab=null;closeDoc()}else curTab=TABS.find(x=>V.src&&x.k===tkey(V.src))||null;return}
  curTab=prev;
  if(V.doc&&V.src&&tkey(V.src)===prev.k){if(T&&!V.noNative){const s=await inv('pdf_activate',{key:prev.k}).catch(()=>null);if(s)return}}
  /* the engine let it go meanwhile: open it again with everything the tab holds */
  const ok=await openDoc(prev.f,prev.snap&&prev.snap.pwd||undefined,Object.assign({fromTab:1},prev.snap?{rb:prev.snap.rb,wp:prev.snap.wp,tk:prev.snap.tk,reuse:true,snapshot:prev.snap}:{}));
  if(!ok){curTab=null;if(!V.doc)closeDoc()}}
async function openTab1(f,pwd){
  if(V.updLock){toast('Rasm is installing an update. Open the file again once it restarts.',6000);return false}
  if(!T)prepareViewerWorker().catch(()=>{});
  const read={};await identifyDraft(f,read);
  const k=tkey(f);let t=TABS.find(x=>x.k===k);
  if(t&&t===curTab&&V.doc)return true;
  if(GZ)zoomCommit();
  const prev=curTab;if((await flushDraft())===false&&V.dirty&&V.src)toast('The recovery copy of '+V.src.name+' could not be written. Its changes are kept while Rasm is open: save them.',8000);snapTab(prev);
  const isNew=!t;if(isNew){t={k,f,name:f.name};TABS.push(t)}
  curTab=t;renderTabs();
  const ok=await openDoc(t.f,pwd||(t.snap&&t.snap.pwd)||undefined,Object.assign({fromTab:1,read},t.snap?{rb:t.snap.rb,wp:t.snap.wp,tk:t.snap.tk,reuse:true,snapshot:t.snap}:{}));
  if(ok){renderTabs();return true}
  /* failed: no tab is left behind for a file that never opened (a tab that was already open
     keeps its unsaved changes), and the document that was showing comes back as it was */
  const err=V.lastOpenErr;
  if(isNew)TABS.splice(TABS.indexOf(t),1);
  await backTo(prev===t?null:prev);renderTabs();
  if(!err)return false; /* password dialog cancelled */
  const act=await openFailed(t.f,err,{kept:!isNew});
  if(act==='retry')return openTab1(t.f,pwd);
  if(act==='forget'){forgetRecent(t.f._path);return false}
  if(act&&act.path){
    const nf={name:base(act.path),_path:act.path};
    /* the same revision (same content identity): it takes the markup and changes of the tab */
    if(!isNew&&TABS.includes(t)){
      const same=t.f._id&&await inv('pdf_identity',{path:act.path}).then(id=>id===t.f._id).catch(()=>false);
      if(same){forgetRecent(t.f._path);nf._id=t.f._id;t.f=nf;t.k=tkey(nf);t.name=nf.name;if(t.snap){t.snap.wp=null}return openTab1(nf)}
      toast('That file is a different version, so it opens in its own tab. The markup stays with the missing file.',7000)}
    else forgetRecent(t.f._path);
    return openTab1(nf)}
  return false}
function closeDoc(){
  window.RasmDesk?.clear();
  clearTimeout(rpT);clearSide();
  zoomDrop();
  Array.from(pages()).forEach(undraw);if(V.io)V.io.disconnect();V.io=null;
  for(const k of TABPIC.keys())releasePictures(k);
  viewer._doc=viewer._key=null;
  retireViewerWorker([disposeStandby(),disposePdf(V.doc)]);
  Object.assign(V,{pageOps:[],form:null,doc:null,src:null,ann:[],undo:[],redo:[],cal:{def:null,pages:{}},selId:null,sel:null,hits:[],hi:-1,cur:1,native:false,sizes:null,rotBytes:null,workPath:null,taken:false,ocr:null,dirty:false,reloadPending:null});
  V.cache.clear();pendingText.clear();$('#viewer').innerHTML='';document.body.classList.remove('has','home');$('#bLib').classList.remove('on');$('#title').textContent='Rasm';document.title='Rasm';$('#fc').textContent='';$('#findbar').hidden=true;showRecent();syncUnsaved()}
/* R-03: closing a tab with unsaved changes asks Save / Don't save / Cancel.
   Cancel keeps everything; a failed save keeps the tab open; Don't save drops the recovery draft,
   so changes the user threw away never come back. */
async function closeTab(t,o){
  if(TABS.indexOf(t)<0)return true;
  let discard=!!(o&&o.discard);
  if(!discard&&tabDirty(t)){
    const a=o&&o.answer||await askUnsaved([t.name]);
    if(a==='cancel')return false;
    if(a==='save'){if(t!==curTab){await openTab(t.f);if(curTab!==t)return false}if(!(await saveInPlace()))return false}
    if(a==='discard')discard=true}
  if(discard&&!(await discardDraft(t)))return false; /* RC2-03: the tab stays open with its changes */
  const i=TABS.indexOf(t);if(i<0)return true;
  if(standbyPdf&&standbyPdf.f===t.f)disposeStandby();
  if(t===curTab)viewer._key=null;else if(t.snap)releasePictures(t.snap.picture);
  if(T)inv('pdf_forget',{key:t.k}).catch(()=>{});
  dropSpare(t.f);if(T&&t.f._path)inv('file_closed',{path:t.f._path}).catch(()=>{});
  /* the engine's working copy after page edits (unsaved edits are kept in the markup store) */
  const wp=t===curTab?V.workPath:t.snap&&t.snap.wp;
  if(t===curTab){if(!discard)await flushDraft();TABS.splice(i,1);const nx=TABS[i]||TABS[i-1];curTab=null;if(T&&wp)inv('drop_made',{path:wp}).catch(()=>{});if(nx)await openTab(nx.f);else{closeDoc();renderTabs()}}
  else{TABS.splice(i,1);if(T&&wp)inv('drop_made',{path:wp}).catch(()=>{});renderTabs()}
  syncUnsaved();return true}
/* a file leaves the tabs for a window of its own, beside this one. That window is another running
   Rasm, so unsaved changes are asked about first, exactly as when the tab is closed */
const canSplit=()=>!!T&&!PHONE&&!TOUCH;
async function tabToWindow(t){
  if(!canSplit()||!t||TABS.indexOf(t)<0||TABS.length<2)return false;
  if(V.updLock){toast('Rasm is installing an update. Open the file again once it restarts.',6000);return false}
  let discard=false;
  if(tabDirty(t)){
    const a=await askUnsaved([t.name]);if(a==='cancel'||TABS.indexOf(t)<0)return false;
    if(a==='save'){if(t!==curTab){await openTab(t.f);if(curTab!==t)return false}if(!(await saveInPlace()))return false}
    else discard=true}
  const f=t.f,path=f._path;
  if(!path||(await fileGone(f))){toast('Save this file on the computer first. Then it can have its own window.',6000);return false}
  if(!(await closeTab(t,discard?{discard:true}:undefined)))return false;
  try{await inv('new_window',{path});return true}
  catch(e){diag('window.fail',{k:errKind(e)});await openTab(f);toast('The new window could not be opened: '+friendlyErr(e),6000);return false}}
/* dragging a tab out of the row does the same. The row sits at the top of the window, so "out" is
   well below it, or outside the window */
{let d=null,skip=false;const row=$('#dtabs'),out=e=>{const r=row.getBoundingClientRect();return e.clientY>r.bottom+60||e.clientY<-20||e.clientX<-20||e.clientX>innerWidth+20};
  const end=()=>{if(!d)return;d.el.classList.remove('out');d.tip?.remove();d=null};
  row.addEventListener('pointerdown',e=>{skip=false;const el=e.button===0&&canSplit()&&!e.target.closest('[data-x]')&&e.target.closest('.dt');if(el&&TABS.length>1)d={t:TABS[+el.dataset.i],el,id:e.pointerId,x:e.clientX,y:e.clientY,on:false}});
  addEventListener('pointermove',e=>{if(!d||e.pointerId!==d.id)return;
    if(!d.on){if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<8)return;d.on=true;try{row.setPointerCapture(d.id)}catch(_){}
      d.tip=document.createElement('div');d.tip.id='dtDrag';document.body.appendChild(d.tip)}
    const o=out(e);d.el.classList.toggle('out',o);d.tip.textContent=d.t.name+(o?' · '+(LANG==='ar'?'أفلته لفتحه في نافذة مستقلة':'release to open in its own window'):'');d.tip.classList.toggle('go',o);
    d.tip.style.left=Math.max(6,Math.min(e.clientX+12,innerWidth-d.tip.offsetWidth-6))+'px';d.tip.style.top=Math.max(6,Math.min(e.clientY+14,innerHeight-40))+'px'});
  addEventListener('pointerup',e=>{if(!d||e.pointerId!==d.id)return;const t=d.t,go=d.on&&out(e);skip=d.on;end();if(go)tabToWindow(t)});
  addEventListener('pointercancel',end);addEventListener('blur',end);
  addEventListener('keydown',e=>{if(e.key==='Escape'&&d){skip=true;end();e.preventDefault();e.stopPropagation()}},true);
  row.addEventListener('click',e=>{if(skip){skip=false;e.stopImmediatePropagation()}},true)}
$('#dtabs').addEventListener('wheel',e=>{const el=e.currentTarget;if(el.scrollWidth<=el.clientWidth||!e.deltaY||e.ctrlKey)return;e.preventDefault();el.scrollLeft+=e.deltaY*(getComputedStyle(el).direction==='rtl'?-1:1)},{passive:false});
$('#dtabs').addEventListener('contextmenu',e=>{const el=e.target.closest('.dt');if(!el)return;e.preventDefault();const t=TABS[+el.dataset.i];
  showPop(el,'<div role="menu">'+(canSplit()&&TABS.length>1?'<button data-tab="win" role="menuitem">'+icon(WIN_IC)+'Move to its own window</button>':'')+'<button data-tab="close" role="menuitem">Close</button></div>');$('#pop')._tab=t});
document.addEventListener('click',e=>{const b=e.target.closest('#pop [data-tab]');if(!b)return;e.stopImmediatePropagation();const t=$('#pop')._tab;hidePop();if(b.dataset.tab==='win')tabToWindow(t);else closeTab(t)},true);
$('#dtabs').addEventListener('click',e=>{
  if(e.target.id==='dtNew'){pick();return}
  if(e.target.closest('#dtWin')){tabToWindow(curTab);return}
  const x=e.target.closest('[data-x]');if(x){e.stopPropagation();closeTab(TABS[+x.dataset.x]);return}
  const d=e.target.closest('.dt');if(d)openTab(TABS[+d.dataset.i].f)});
$('#dtabs').addEventListener('auxclick',e=>{if(e.button===1){const d=e.target.closest('.dt');if(d){e.preventDefault();closeTab(TABS[+d.dataset.i])}}});
document.addEventListener('keydown',e=>{
  if(!e.ctrlKey||e.altKey||!TABS.length)return;
  const k=e.key,inI=/INPUT|SELECT|TEXTAREA/.test((document.activeElement||{}).tagName||'');
  if((k.toLowerCase()==='w'||k==='F4')&&!e.shiftKey&&!document.querySelector('dialog[open]')){e.preventDefault();if(curTab)closeTab(curTab)}
  else if((k==='Tab'||k==='PageDown'||k==='PageUp')&&TABS.length>1&&!inI&&!document.querySelector('dialog[open]')){/* never behind an open dialog: its work belongs to this document */e.preventDefault();const back=k==='PageUp'||(k==='Tab'&&e.shiftKey),i=TABS.indexOf(curTab);openTab(TABS[(i+(back?-1:1)+TABS.length)%TABS.length].f)}
});

/* ---------- OCR: read text from scanned pages (runs on this computer, offline) ---------- */
const isAr=s=>/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);
const okey=f=>f&&(f._path||('f:'+f.name+':'+(f.size||0)));
const idb=()=>new Promise((res,rej)=>{try{const r=indexedDB.open('pdflite',1);r.onupgradeneeded=()=>r.result.createObjectStore('ocr');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}});
async function ocrSave(){try{if(!V.ocr||!V.src)return;const db=await idb();db.transaction('ocr','readwrite').objectStore('ocr').put(JSON.parse(JSON.stringify(V.ocr)),okey(V.src))}catch(e){}}
async function ocrLoad(f){try{const db=await idb(),v=await new Promise(res=>{const q=db.transaction('ocr').objectStore('ocr').get(okey(f));q.onsuccess=()=>res(q.result);q.onerror=()=>res(null)});
  if(v&&V.src===f&&V.doc&&v.n===V.doc.numPages&&!V.ocr){V.ocr=v;V.cache.clear();pendingText.clear();paintAll()}}catch(e){}}
function ocrPage(n){const o=V.ocr&&V.ocr.pages&&V.ocr.pages[n];return o&&!o.skip&&o.words&&o.words.length?o:null}
// Arabic-Indic numerals, like Latin numerals, run left to right.
const ocrArabic=t=>/[\u0620-\u063f\u0641-\u064a\u066e-\u06d3\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/.test(t);
function ocrChars(o){
  const lines=new Map();for(const w of o.words){if(!lines.has(w.l))lines.set(w.l,[]);lines.get(w.l).push(w)}
  const out=[];
  for(const ws of lines.values()){
    const na=ws.filter(w=>ocrArabic(w.t)).length,rtl=na>0&&na>=ws.filter(w=>/[A-Za-z]/.test(w.t)).length;ws.sort((a,b)=>rtl?b.b[0]-a.b[0]:a.b[0]-b.b[0]);
    let ord=ws;
    if(rtl){ord=[];let run=[];const fl=()=>{ord.push(...run.reverse());run=[]};for(const w of ws){if(ocrArabic(w.t)){fl();ord.push(w)}else run.push(w)}fl()}
    const num=t=>/^[\d٠-٩۰-۹.,:\/\-]+$/.test(t);
    ord.forEach((w,wi)=>{
      const ch=[...w.t],cw=(w.b[2]-w.b[0])/ch.length,ar=ocrArabic(w.t);
      ch.forEach((c,i)=>{const x0=ar?w.b[2]-(i+1)*cw:w.b[0]+i*cw;out.push([c,x0,w.b[1],x0+cw,w.b[3]])});
      const nx=ord[wi+1];if(!nx)return;
      const[L,R]=w.b[0]<=nx.b[0]?[w,nx]:[nx,w],gap=R.b[0]-L.b[2],h=Math.max(w.b[3]-w.b[1],1);
      /* a long number read in pieces (12345 → 1 2 345) is put back together */
      if(num(w.t)&&num(nx.t)&&gap<.35*h)return;
      out.push([' ',Math.min(L.b[2],R.b[0]),w.b[1],Math.max(L.b[2],R.b[0]),w.b[3]]);
    });
    const l=ord[ord.length-1];out.push(['\n',l.b[2],l.b[1],l.b[2],l.b[3]]);
  }
  return out}
const nrm=s=>s.toLowerCase().replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15))
  .replace(/[\u0640\u064b-\u065f\u0670\u200e\u200f]/g,'').replace(/[‐‑–]/g,'-');
function ocrHits(q){
  const out=[],nq=nrm(q);if(!nq)return out;
  for(const n of Object.keys(V.ocr&&V.ocr.pages||{})){
    const o=ocrPage(+n);if(!o)continue;
    // Keep an offset map because removing vowels changes the string length.
    const glyphs=[];let txt='';
    for(const c of ocrChars(o)){
      const part=nrm(c[0]);txt+=part;
      for(let i=0;i<part.length;i++)glyphs.push(c);
    }
    let i=txt.indexOf(nq);
    while(i>=0&&out.length<3000){
      const seg=glyphs.slice(i,i+nq.length).filter(c=>c[3]>c[1]);
      if(seg.length)out.push([+n-1,Math.min(...seg.map(c=>c[1])),Math.min(...seg.map(c=>c[2])),Math.max(...seg.map(c=>c[3])),Math.max(...seg.map(c=>c[4]))]);
      i=txt.indexOf(nq,i+nq.length)
    }
    if(out.length>=3000)break;
  }
  return out}
function rotOcr(n,dir,w,h){const o=V.ocr&&V.ocr.pages&&V.ocr.pages[n];if(!o)return;
  const P=dir>0?(x,y)=>[y,w-x]:(x,y)=>[h-y,x];
  o.words.forEach(k=>{const a=P(k.b[0],k.b[1]),b=P(k.b[2],k.b[3]);k.b=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]});V.cache.delete(n);ocrSave()}
function loadScript(src){return new Promise((res,rej)=>{const e=document.createElement('script');e.src=src;e.onload=res;e.onerror=()=>rej(Error('The OCR files are missing from this build'));document.head.appendChild(e)})}
// Images are separate OCR inputs. Never attach their words to an open PDF.
let ocrImage=null;
function clearOcrOutput(){
  $('#ocrResult').hidden=true;$('#ocrText').value='';$('#ocrText').removeAttribute('data-name');
}
function showOcrOutput(got,name){
  const text=Object.values(got).map(page=>ocrChars(page).map(c=>c[0]).join('').trim()).filter(Boolean).join('\n\n');
  if(!text)return;
  const el=$('#ocrText');el.value=text;el.dataset.name=name.replace(/\.[^.]+$/,'')+'-OCR.txt';
  $('#ocrResult').hidden=false;
  $('#tOptions').scrollTop=0;
}
function setOcrImage(file){
  if(tJob)return;
  ocrImage=file;clearOcrOutput();$('#tmsg').textContent='';renderTools();$('#tOptions').scrollTop=0;
}
$('#ocrPick').onclick=()=>{if(!tJob)$('#ocrFile').click()};
$('#ocrFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)setOcrImage(file)};
$('#ocrClear').onclick=()=>setOcrImage(null);
$('#ocrCopy').onclick=async()=>{
  const el=$('#ocrText');
  if(!await copyText(el.value)){el.focus();el.select()}
};
$('#ocrSaveText').onclick=async()=>{
  const el=$('#ocrText');
  try{await save(new TextEncoder().encode('\uFEFF'+el.value),el.dataset.name,{ext:'txt',label:'Text',mime:'text/plain;charset=utf-8'})}
  catch(e){if(errMsg(e)!=='Save cancelled')toast(errMsg(e),4000)}
};
function ocrInputs(){
  const single=!!ocrImage;
  $('#ocrClear').hidden=!single;
  $('#ocrName').textContent=single?ocrImage.name:'';
  $('#trange').hidden=single||!V.doc;
  $('#tocrPdf').closest('label').hidden=single||!V.doc;
  if(single||!V.doc)$('#tocrInfo').textContent=single?
    (LANG==='ar'?'ستُقرأ الصورة على جهازك دون رفعها.':'This image will be read on your device.'):
    (LANG==='ar'?'اختر صورة، أو افتح ملف PDF ممسوحاً ضوئياً.':'Choose an image or open a scanned PDF.');
  $('#tgo').disabled=(!V.doc&&!single)||!!tJob;
  for(const id of ['ocrPick','ocrClear','tlang','tocrPdf'])$('#'+id).disabled=!!tJob;
}
function ocrScale(w,h,desired){
  return Math.min(desired,4096/Math.max(w,h),Math.sqrt(11000000/(w*h)));
}
async function drawOcrImage(c,file){
  const bmp=await createImageBitmap(file);
  try{
    const scale=ocrScale(bmp.width,bmp.height,Math.max(1,Math.min(3,2200/Math.max(bmp.width,bmp.height))));
    c.width=Math.max(1,Math.round(bmp.width*scale));c.height=Math.max(1,Math.round(bmp.height*scale));
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
    x.imageSmoothingQuality='high';x.drawImage(bmp,0,0,c.width,c.height);
  }finally{bmp.close()}
}
// Only verify suspicious codes or implausibly wide numbers. English OCR on a
// small crop avoids running a second full-page model on every bilingual page.
function suspectCode(w){
  const width=w.b[2]-w.b[0],height=w.b[3]-w.b[1];
  return (/^\d+$/.test(w.t)&&height>0&&width>1.26*height*w.t.length)||
    (isAr(w.t)&&/\d/.test(w.t)&&/[-/]/.test(w.t));
}
async function verifyCodes(canvas,words,getWorker,gone){
  const targets=words.filter(suspectCode).slice(0,32);
  if(!targets.length||gone())return;
  const w=await getWorker(),cut=document.createElement('canvas');
  try{
    for(const item of targets){
      if(gone())return;
      const [x,y,x2,y2]=item.b,width=x2-x,height=y2-y;
      if(width<=0||height<=0)continue;
      cut.width=width+32;cut.height=height+32;
      const ctx=cut.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,cut.width,cut.height);
      ctx.drawImage(canvas,x,y,width,height,16,16,width,height);
      const {data}=await w.recognize(cut);
      const candidate=data.text.trim(),digits=item.t.replace(/\D/g,'');
      if(data.confidence<80||!Number.isFinite(data.confidence))continue;
      if(/^\d+$/.test(item.t)?(/^\d+$/.test(candidate)&&candidate.length>digits.length&&candidate.endsWith(digits)):
        (/^[A-Za-z0-9]+[-/][A-Za-z0-9]+$/.test(candidate)&&/[A-Za-z]/.test(candidate)&&candidate.replace(/\D/g,'')===digits)){
        item.t=candidate;item.c=Math.round(data.confidence)
      }
    }
  }finally{cut.width=cut.height=0}
}
async function ocrWorker(lang){
  if(!window.Tesseract)await loadScript('ocr/tesseract.min.js');
  return Tesseract.createWorker(lang,1,{workerPath:'ocr/worker.min.js',corePath:'ocr',langPath:'ocr',workerBlobURL:false,logger:()=>{}})}
function ocrWords(d){
  const out=[];let li=0;
  const take=(w,l)=>{const t=String(w.text||'').replace(/[\u200e\u200f\u202a-\u202e]/g,'').trim();if(!t||/^[|_\u2014\-]+$/.test(t)||w.confidence<35||!w.bbox)return;out.push({t,c:Math.round(w.confidence),b:[w.bbox.x0,w.bbox.y0,w.bbox.x1,w.bbox.y1],l})};
  if(d.blocks)for(const b of d.blocks)for(const p of b.paragraphs||[])for(const l of p.lines||[]){li++;for(const w of l.words||[])take(w,li)}
  else for(const w of d.words||[])take(w,Math.round(((w.bbox.y0+w.bbox.y1)/2)/20));
  return out}
/* job: the Tools run this belongs to (tJob). The run stops, and nothing it read is returned,
   as soon as the job is stopped (Tools closed) or another document is on screen (tab switch,
   reload): pageW/pageH and the engine's pages always belong to the document showing now. */
async function ocrRun(pages,lang,note,job,image=null){
  job=job||{src:V.src,doc:V.doc,stop:false};const gone=()=>tStale(job);
  /* the engine draws the pages in the app; pdf.js (a copy of the whole file in the page) only on the web */
  const nat=V.native,doc=nat||image?null:await hiDoc(),res={};if(gone())return res;
  note(LANG==='ar'?'جارٍ تجهيز محرك القراءة…':'Preparing OCR…');
  const w=await ocrWorker(lang);
  let verifier=null,verify=lang==='ara+eng';
  const getVerifier=async()=>{
    if(!verifier){verifier=await ocrWorker('eng');await verifier.setParameters({tessedit_pageseg_mode:'7'})}
    return verifier
  };
  try{
    for(let k=0;k<pages.length;k++){
      if(gone())break;const n=pages[k];note('Reading page '+(k+1)+' of '+pages.length+'…');
      const c=document.createElement('canvas');
      try{
        if(image){await drawOcrImage(c,image);if(gone())break}
        else if(nat){const W=pageW(n),H=pageH(n),sc=ocrScale(W,H,3);
          const bmp=await rawBitmap(await inv('pdf_render',{page:n-1,width:Math.max(1,Math.floor(W*sc)),prio:2,raw:true}));
          if(gone()){bmp.close();break}
          c.width=bmp.width;c.height=bmp.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0);bmp.close()}
        else{
          const pg=await doc.getPage(n),v1=pg.getViewport({scale:1});const sc=ocrScale(v1.width,v1.height,3);
          const vp=pg.getViewport({scale:sc});c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
          const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:x,viewport:vp}).promise;if(gone())break}
        const r=await w.recognize(c,{},{blocks:true,text:true});if(gone())break;
        const words=ocrWords(r.data);
        if(verify)try{await verifyCodes(c,words,getVerifier,gone)}catch(_){verify=false}
        if(gone())break;
        const H=image?c.height:pageH(n),kx=image?1:pageW(n)/c.width,ky=H/c.height;
        res[n]={words:words.map(q=>({t:q.t,c:q.c,l:q.l,b:[q.b[0]*kx,H-q.b[3]*ky,q.b[2]*kx,H-q.b[1]*ky]}))}
      }finally{c.width=c.height=0}}
  }finally{try{await w.terminate()}catch(e){}if(verifier)try{await verifier.terminate()}catch(e){}}
  return gone()?{}:res}

/* ---------- view: night mode, full screen, hand-drag, page keys ---------- */
let FS=false;
function toggleDark(on){const d=on===undefined?!document.body.classList.contains('dark'):on;document.body.classList.toggle('dark',d);try{localStorage.pl_dark=d?'1':''}catch(e){}}
try{if(localStorage.pl_dark)toggleDark(true)}catch(e){}
/* The phone app: full screen hides Android's status and navigation bars and Rasm's own bars;
   the ✕ in the corner or the back button brings them back. */
const PHONE=!!(!STORE_BUILD&&T&&TOUCH&&!T.updater);
async function setFull(on){
  if(PHONE){await inv('phone_immersive',{on}).catch(()=>{});FS=on;document.body.classList.toggle('fs',on);setTimeout(relayout,250);return}
  try{if(T&&T.window&&T.window.getCurrentWindow)await T.window.getCurrentWindow().setFullscreen(on);else if(on)await document.documentElement.requestFullscreen();else if(document.fullscreenElement)await document.exitFullscreen()}
  catch(e){try{if(on)await document.documentElement.requestFullscreen()}catch(_){return}}
  FS=on;document.body.classList.toggle('fs',on);document.body.classList.remove('hdr');setTimeout(relayout,200)}
if(PHONE){const x=document.createElement('button');x.id='fsX';x.title='Leave full screen';x.setAttribute('aria-label','Leave full screen');x.textContent='✕';x.onclick=()=>setFull(false);document.body.appendChild(x)}
document.addEventListener('fullscreenchange',()=>{if(!T){FS=!!document.fullscreenElement;document.body.classList.toggle('fs',FS);setTimeout(relayout,200)}});
document.addEventListener('mousemove',e=>{if(FS)document.body.classList.toggle('hdr',e.clientY<10||!!e.target.closest('header'))});
(function(){let space=false,pan=null;const v=$('#viewer'),B=document.body;
  const typing=()=>/INPUT|SELECT|TEXTAREA/.test((document.activeElement||{}).tagName||'')||document.querySelector('dialog[open]');
  document.addEventListener('keydown',e=>{
    if(e.code==='Space'&&V.doc&&!typing()){e.preventDefault();if(!space){space=true;B.classList.add('pan')}return}
    if(typing())return;
    if(e.key==='F11'){e.preventDefault();setFull(!FS)}
    else if(e.key==='Escape'&&FS)setFull(false);
    else if(!V.doc||e.ctrlKey||e.altKey)return;
    else if(e.key==='Home'){e.preventDefault();goTo(1)}
    else if(e.key==='End'){e.preventDefault();goTo(V.doc.numPages)}
    else if(e.key==='PageDown'){e.preventDefault();if(V.view==='single'&&v.scrollTop+v.clientHeight>=v.scrollHeight-2)goTo(V.cur+1);else glideBy(v.clientHeight*.9)}
    else if(e.key==='PageUp'){e.preventDefault();if(V.view==='single'&&v.scrollTop<=1&&V.cur>1){goTo(V.cur-1);v.scrollTop=v.scrollHeight}else glideBy(-v.clientHeight*.9)}
    else if(e.key==='ArrowDown'&&V.selId==null){e.preventDefault();glideBy(80)}
    else if(e.key==='ArrowUp'&&V.selId==null){e.preventDefault();glideBy(-80)}
    else if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&V.selId==null&&!e.shiftKey&&v.scrollWidth<=v.clientWidth+2){e.preventDefault();goSmooth(Math.min(V.doc.numPages,Math.max(1,pageNow()+(e.key==='ArrowRight'?1:-1))))}
  });
  document.addEventListener('keyup',e=>{if(e.code==='Space'){space=false;B.classList.remove('pan')}});
  window.addEventListener('blur',()=>{space=false;B.classList.remove('pan')});
  v.addEventListener('mousedown',e=>{if(!V.doc)return;if(e.button===1||(e.button===0&&space)){e.preventDefault();e.stopImmediatePropagation();pan={x:e.clientX,y:e.clientY,l:v.scrollLeft,t:v.scrollTop};B.classList.add('panning')}},true);
  window.addEventListener('mousemove',e=>{if(pan){v.scrollLeft=pan.l-(e.clientX-pan.x);v.scrollTop=pan.t-(e.clientY-pan.y)}});
  window.addEventListener('mouseup',()=>{if(pan){pan=null;B.classList.remove('panning')}});
})();

/* ---------- tools: compress / merge / split ---------- */
let tt='compress',tfiles=[];
const LIMIT=1e9;
function usesLeft(){try{const d=new Date().toDateString(),s=JSON.parse(localStorage.u||'{}');return s.d===d?LIMIT-s.n:LIMIT}catch(e){return LIMIT}}
function useOne(){try{const d=new Date().toDateString(),s=JSON.parse(localStorage.u||'{}');localStorage.u=JSON.stringify({d,n:(s.d===d?s.n:0)+1})}catch(e){}}
async function imgToJpeg(f){
  let bmp;try{bmp=await createImageBitmap(f,{imageOrientation:'from-image'})}catch(e){bmp=await createImageBitmap(f)}
  const k=Math.min(1,3000/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*k));c.height=Math.max(1,Math.round(bmp.height*k));
  try{const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height)}finally{if(bmp.close)bmp.close()}
  try{const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.88));return{bytes:new Uint8Array(await b.arrayBuffer()),w:c.width,h:c.height}}finally{c.width=c.height=0}}
/* LIFE-01: one Tools run at a time. tJob is the run in progress: its tool, the document on screen
   when it started (src and doc: a tab switch or a reload gives others) and a stop flag (Tools
   closed during Text from scan). While it runs the list, the tool tabs and the button wait. */
let tJob=null,tJobN=0;
const DOC_CHANGED='The open document changed while the tool was running, so nothing was made from it. Run the tool again.';
const tStale=j=>!!j&&(!!j.stop||j.src!==V.src||j.doc!==V.doc);
/* before reading the open document for a run: it must still be the one the run started on */
function tCheck(){const j=tJob;if(j&&(j.src!==V.src||j.doc!==V.doc))throw Error(DOC_CHANGED)}
function tJobStart(){tJob={id:++tJobN,tt,src:V.src,doc:V.doc,stop:false};tBusyUi();if(tt==='ocr')ocrInputs();return tJob}
function tJobEnd(j){if(!j||tJob!==j)return;tJob=null;renderTools();$('#tools').dispatchEvent(new Event('tjobend'))}
function tBusyUi(){const b=!!tJob;$('#tools').classList.toggle('busy',b);$('#tools').setAttribute('aria-busy',b?'true':'false');
  document.querySelectorAll('#tools .tt [data-t]').forEach(x=>{if(x.dataset.t!=='scan')x.disabled=b});
  $('#tlist').querySelectorAll('button').forEach(x=>x.disabled=b);$('#tdrop').setAttribute('aria-disabled',b?'true':'false');if(b)$('#tgo').disabled=true}
const tWait=()=>{if(!tJob)return false;toast('Wait until the current task finishes.',2500);return true};
/* reopening Tools resumes the files chosen for it; the "open document" entry follows the document
   that is open now (or goes if none is). Choosing a tool (setTab) starts afresh. */
function tResume(){
  if(tJob)return;
  if(!tfiles.length){tfiles=docEntry();return}
  const i=tfiles.findIndex(f=>f.cur);if(i<0)return;
  const d=docEntry()[0];
  if(!d)tfiles.splice(i,1);
  else if(tfiles[i]._src!==V.src)tfiles[i]=d;
  else{tfiles[i].name=d.name;tfiles[i].size=d.size}}
function showTools(t){if(t&&!tJob)setTab(t);else tResume();renderTools();if(!$('#tools').open)$('#tools').showModal();
  const current=$('#tools .tt .on');if(current)current.scrollIntoView({block:'nearest',inline:'nearest'})}
/* Tools work on the PDF that is open unless you pick another one (Merge adds files after it). */
const ONEFILE=['compress','split','rotate','delete','toimg','mark'];
function docEntry(){return V.doc&&V.src&&(ONEFILE.includes(tt)||tt==='merge')?[{name:V.src.name,size:V.src.size,cur:true,_src:V.src}]:[]}
const errMsg=e=>{const s=e&&typeof e==='object'&&'message' in e?e.message:e;return s==null||s===''?'Something went wrong. Please try again.':String(s)};
/* bytes of a file in the Tools list (the open document as it is now, a picked path, or a web File) */
const tbytes=async f=>{if(f.cur){tCheck();return await workBytes()}return await srcBytes(f)};
/* PDFium does Split, Merge, Rotate and Delete straight from the files (fast, any size) */
const tnative=()=>T&&!V.noNative&&tfiles.length&&tfiles.every(f=>f.cur?V.native:!!f._path);
const tpiece=f=>f.cur?{}:{path:f._path};
const tpages=()=>tfiles[0]&&tfiles[0].cur&&V.doc?V.doc.numPages:0;
function rangeLabel(g){return g.length===1?String(g[0]+1):g[g.length-1]-g[0]===g.length-1?(g[0]+1)+'-'+(g[g.length-1]+1):g.length+''}
/* page groups (0-based) for each split option */
function splitGroups(n){
  const m=$('#tsplit').value,N=parseInt($('#tsn').value,10),R=(a,b)=>{const r=[];for(let i=a;i<b;i++)r.push(i);return r},by=k=>{const g=[];for(let i=0;i<n;i+=k)g.push(R(i,Math.min(n,i+k)));return g};
  if(m==='range')return[parseRanges($('#trange').value,n)];
  if(m==='odd')return[R(0,n).filter(i=>i%2===0)];
  if(m==='even'){if(n<2)throw Error('This document has only one page');return[R(0,n).filter(i=>i%2===1)]}
  if(m==='each')return by(1);
  if((m==='every'||m==='parts')&&!(N>=1))throw Error('Enter a number');
  if(m==='every')return by(N);
  const k=Math.min(n,m==='half'?2:m==='parts'?N:+m),base=Math.floor(n/k),extra=n%k,out=[];let a=0;
  for(let i=0;i<k;i++){const len=base+(i<extra?1:0);out.push(R(a,a+len));a+=len}return out}
function splitInfo(){
  const box=$('#tsplitInfo'),n=tpages(),m=$('#tsplit').value;$('#trange').hidden=tt!=='split'||m!=='range';
  $('#tsn').hidden=!(m==='every'||m==='parts');$('#tsn').placeholder=m==='every'?'Pages in each file':'Number of files';
  if(!n){box.textContent='';return}
  try{const g=splitGroups(n);if(m==='range'&&!$('#trange').value.trim())box.textContent=n+' pages in this document';else if(g.length===1)box.textContent=g[0].length+' of '+n+' pages → 1 file';
    else box.innerHTML='<span>'+n+' pages → '+g.length+' files:</span> <bdi dir="ltr">'+g.slice(0,4).map(rangeLabel).join(', ')+(g.length>4?', …':'')+'</bdi>'}
  catch(e){box.textContent=m==='range'?n+' pages in this document':''}}
$('#tsplit').onchange=()=>{if($('#tsplit').value==='parts'||$('#tsplit').value==='every'){$('#tsn').value='';setTimeout(()=>$('#tsn').focus(),0)}splitInfo()};
$('#tsn').oninput=splitInfo;$('#trange').addEventListener('input',()=>{if(tt==='split')splitInfo()});
function setTab(t){if(tJob)return;$('#tOptions').scrollTop=0;clearOcrOutput();ocrImage=null;tt=t;tfiles=docEntry();document.querySelectorAll('#tools .tt button').forEach(b=>b.classList.toggle('on',b.dataset.t===t));$('#tmsg').textContent='';renderTools()}
function renderTools(){
  if(TD[tt]){$('#tHead').textContent=TD[tt][0];$('#tDesc').textContent=TD[tt][1]}
  $('#tlist').innerHTML=tfiles.map((f,i)=>'<li'+(f.cur?' class="cur"':'')+'><span>'+esc(f.name)+'</span><small>'+(f.cur?'<span>Open document</span>'+(V.doc?' · <bdi>'+V.doc.numPages+'</bdi> <span>'+(V.doc.numPages===1?'page':'pages')+'</span>':''):f.size?kb(f.size):'')+'</small>'+(tt==='merge'||tt==='images'?'<button data-u="'+i+'">↑</button>':'')+'<button data-x="'+i+'">✕</button></li>').join('');
  $('#trange').hidden=!['split','rotate','delete','toimg','mark','ocr'].includes(tt);$('#tsplitBox').hidden=tt!=='split';$('#tocrBox').hidden=tt!=='ocr';$('#tdrop').hidden=tt==='ocr';$('#tlist').hidden=tt==='ocr';$('#tlvl').hidden=tt!=='compress';$('#tfmt').hidden=tt!=='toimg';$('#tmkbox').hidden=tt!=='mark';$('#timg').hidden=tt!=='images';$('#tfile').accept=tt==='images'?'.jpg,.jpeg,.png,.webp,.bmp,.gif,image/*':'.pdf,application/pdf';$('#tdrop').textContent=tt==='images'?'Drop photos or images here (JPG, PNG) or click to choose':tt==='merge'?(tfiles.length?'Add more PDF files':'Choose PDF files to join'):tfiles.some(f=>f.cur)?'Use a different PDF':TOUCH?'Tap to choose a PDF':'Drop PDF files here or click to choose';$('#tang').hidden=tt!=='rotate';
  $('#trange').placeholder={split:'Pages to extract, e.g. 1-3, 5, 8-10',rotate:'Pages to rotate (empty = all pages), e.g. 1-3, 5',delete:'Pages to delete, e.g. 2, 4-6',toimg:'Pages to save (empty = all pages), e.g. 1-3, 5',mark:'Pages to mark (empty = all pages), e.g. 1-3, 5',ocr:'Pages to read (empty = every page without text), e.g. 1-3, 5'}[tt]||'';
  $('#tocrInfo').textContent=V.doc?'Reads the scanned pages of "'+V.src.name+'" so you can search them (Ctrl+F) and copy text. It runs on your computer; nothing is uploaded.':'Open a PDF first, then come back here.';
  $('#tgo').textContent={compress:'Compress',merge:'Merge',split:'Extract pages',rotate:'Rotate pages',delete:'Delete pages',images:'Create PDF',toimg:'Save as pictures (ZIP)',mark:'Add to PDF',ocr:'Read text (OCR)'}[tt];$('#tgo').disabled=tt==='ocr'?!V.doc:!tfiles.length;
  $('#tdrop').classList.toggle('slim',tfiles.some(f=>f.cur));
  if(tt==='split')splitInfo();
  if(tt==='ocr')ocrInputs();
  tBusyUi();
}
const isImg=n=>/\.(jpe?g|png|webp|bmp|gif)$/i.test(n);
function addTools(fl){if(tWait())return;const n=[...fl].filter(f=>tt==='images'?isImg(f.name):isPdf(f.name));tfiles=tt==='merge'||tt==='images'?tfiles.concat(n):n.slice(0,1);renderTools();$('#tmsg').textContent=''}
/* In the app the file dialogs hand over paths (no copy of a 50 MB file inside the page). A file
   picked for a one-file tool opens as the current document, so the page count and options apply. */
async function pickForTools(){
  if(tWait())return;
  if(!T||tt==='images'){$('#tfile').click();return}
  try{
    const ps=tt==='merge'?await inv('pick_pdfs'):[await inv('pick_pdf')].filter(Boolean);if(!ps.length)return;
    if(tJob)return;
    if(ONEFILE.includes(tt)){await openNew({name:base(ps[0]),_path:ps[0]});tfiles=docEntry();renderTools();$('#tmsg').textContent='';return}
    addTools(ps.map(p=>({name:base(p),_path:p})));
  }catch(e){$('#tmsg').textContent='Error: '+errMsg(e)}}
$('#bTools').onclick=()=>showTools();
/* tools: icons in the side list, a title and a line of help for each */
const TI={scan:'<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>',compress:'<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',merge:'<path d="M12 3 3 8l9 5 9-5z"/><path d="m3 13 9 5 9-5"/>',split:'<path d="M6 3v18M18 3v18M10 12h4M12 10l2 2-2 2"/>',rotate:'<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',delete:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',images:'<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="m4 15 4-4 5 5 3-3 4 4"/>',toimg:'<path d="M7 3h7l4 4v14H7z"/><path d="m10 14 2 2 3-4"/>',mark:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',ocr:'<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 12h8"/>'};
const TD={compress:['Compress PDF','Make a PDF smaller so it is easier to email or upload.'],merge:['Merge PDFs','Add files in the order you want them joined. Use ↑ to move a file up.'],split:['Split PDF','Save some pages as a new PDF.'],rotate:['Rotate pages','Turn pages that are sideways or upside down.'],delete:['Delete pages','Save a copy without the pages you choose.'],images:['Images to PDF','Turn photos and scans into one PDF.'],toimg:['PDF to images','Save pages as JPG or PNG pictures in a ZIP file.'],mark:['Watermark','Add page numbers and a watermark to every page.'],ocr:['Text from scan','Read the text in scanned pages so you can search and copy it.']};
document.querySelectorAll('#tools .tt button').forEach(b=>{if(TI[b.dataset.t])b.innerHTML=icon(TI[b.dataset.t])+'<span>'+b.textContent.trim()+'</span>'});
$('#qtools').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;if(b.dataset.t==='scan'){window.scanOpen&&scanOpen();return}showTools(b.dataset.t)};
/* settings menu: language, license, shortcuts */
$('#bSet').onclick=e=>{const b=e.currentTarget;if(!$('#pop').hidden){hidePop();return}
  showPop(b,'<button data-act="lang"><b>'+(LANG==='ar'?'English':'العربية')+'</b><small>Language · اللغة</small></button><button data-set="lic"><b>License and updates</b><small>Trial, license key, version</small></button>'+(TOUCH?'':'<button data-set="keys"><b>Keyboard shortcuts</b><small>Press ? any time</small></button>')+'');
};
$('#pop').addEventListener('click',e=>{const b=e.target.closest('[data-set]');if(!b)return;hidePop();if(b.dataset.set==='lic'){licUI();$('#dLic').showModal()}else $('#dHelp').showModal()});
/* closing Tools stops a Text from scan run (that run only); other runs finish and show their result */
$('#tools').addEventListener('close',()=>{if(tJob&&tJob.tt==='ocr')tJob.stop=true;clearOcrOutput();ocrImage=null});
const srcBytes=async(f,open)=>f._path?new Uint8Array(await inv('read_file',open?{path:f._path,open:true}:{path:f._path})):new Uint8Array(await f.arrayBuffer());
/* The working copy on screen: changed bytes (pdf-lib edits), the copy the engine made after page
   edits, or the file itself. */
/* the open document's bytes: always the version on screen, never what replaced it on disk */
const workBytes=async()=>{await useSpare();
  if(V.rotBytes)return V.rotBytes;
  if(V.workPath)return new Uint8Array(await inv('read_file',{path:V.workPath}));
  return V.src._path?new Uint8Array(await inv('read_file',{path:V.src._path,cur:true})):srcBytes(V.src)};
/* Only page edits made by the engine and nothing else: its copy is saved as it is. (Not a copy
   that markup was taken out of: that markup would still be in its bytes.) */
const pagesOnly=()=>!!V.workPath&&!V.taken&&!V.ann.length&&!V.cal.def&&!Object.keys(V.cal.pages||{}).length&&!(typeof formDirty==='function'&&formDirty());
const rotationKey=file=>file&&(file._path||draftKeys.get(file));
const rotMap=file=>{try{return JSON.parse(localStorage.getItem('rt:'+rotationKey(file))||'{}')}catch(e){return{}}};
function setRotMap(file,map){const key=rotationKey(file);if(!key)return;
  try{if(Object.keys(map).length)localStorage.setItem('rt:'+key,JSON.stringify(map));else localStorage.removeItem('rt:'+key)}catch(e){}}
async function applyRot(bytes,map){const pdf=await PDFDocument.load(bytes,{ignoreEncryption:true});if(pdf.isEncrypted)throw Error('encrypted');
  for(const n of Object.keys(map)){const pg=pdf.getPages()[n-1];if(pg)pg.setRotation(degrees((((pg.getRotation().angle+map[n])%360)+360)%360))}
  return new Uint8Array(await pdf.save({useObjectStreams:true}))}
function rotAnns(n,dir,w,h){
  const P=dir>0?(x,y)=>[y,w-x]:(x,y)=>[h-y,x],M=p=>P(p[0],p[1]);
  const box=(a,bw,bh,top)=>{const cx=a.x+bw/2,cy=top?a.y-bh/2:a.y+bh/2,c=P(cx,cy);a.x=c[0]-bw/2;a.y=top?c[1]+bh/2:c[1]-bh/2};
  V.ann.filter(a=>a.p===n).forEach(a=>{
    switch(a.type){
      case'hl':case'ul':case'st':a.rects=a.rects.map(r=>{const p=M([r[0],r[1]]),q=M([r[2],r[3]]);return[Math.min(p[0],q[0]),Math.min(p[1],q[1]),Math.max(p[0],q[0]),Math.max(p[1],q[1])]});break;
      case'pen':case'meas':case'poly':a.pts=a.pts.map(M);break;
      case'line':case'arrow':{const f1=P(a.fx,a.fy),t1=P(a.tx,a.ty);a.fx=f1[0];a.fy=f1[1];a.tx=t1[0];a.ty=t1[1];break}
      case'rect':case'ellipse':case'redact':{const p=M([a.r[0],a.r[1]]),q=M([a.r[2],a.r[3]]);a.r=[Math.min(p[0],q[0]),Math.min(p[1],q[1]),Math.max(p[0],q[0]),Math.max(p[1],q[1])];break}
      case'count':{const c=P(a.x,a.y);a.x=c[0];a.y=c[1];break}
      case'img':box(a,a.w,a.h,false);break;
      case'text':{const m=tm(a);box(a,m.w,m.h,true);break}
      case'callout':{const m=tm(a),t=P(a.tx,a.ty);box(a,m.w,m.h,true);a.tx=t[0];a.ty=t[1];break}
    }});
}
async function rotatePage(dir){
  if(!V.doc||!V.src||roBlock())return;const n=V.cur;
  /* the app: a page edit like the others (done by the engine for big files) */
  if(V.native||(V.pageOps&&V.pageOps.length))return pageEdit({k:'rot',n,deg:dir},'Page '+n+' rotated');
  try{
    const base=await workBytes(),pdf=await PDFDocument.load(base,{ignoreEncryption:true});
    if(pdf.isEncrypted){toast('Password-protected PDFs cannot be rotated here',3500);return}
    const pg=pdf.getPages()[n-1];pg.setRotation(degrees((((pg.getRotation().angle+dir)%360)+360)%360));
    const out=new Uint8Array(await pdf.save({useObjectStreams:true})),w=pageW(n),h=pageH(n);
    let sizes=null,doc,b;
    if(V.native){sizes=await inv('pdf_open_bytes',out,{headers:{}});doc={numPages:sizes.length,native:true};b={width:sizes[0][0],height:sizes[0][1]}}
    else{doc=await pj().getDocument({data:out.slice()}).promise;const vp=(await doc.getPage(1)).getViewport({scale:1});b={width:vp.width,height:vp.height}}
    rotAnns(n,dir,w,h);rotOcr(n,dir,w,h);V.undo=[];V.redo=[];V.selId=null;
    const rm=rotMap(V.src);rm[n]=(((rm[n]||0)+dir)%360+360)%360;if(!rm[n])delete rm[n];setRotMap(V.src,rm);
    disposePdf(V.doc);
    Object.assign(V,{doc,sizes,base:b,rotBytes:out,sel:null,hits:[],hi:-1});V.cache.clear();pendingText.clear();
    fitScale();build();goTo(n);buildSide();V.dirty=true;persist();updateSave();updateHistoryUi();
    toast('Page '+n+' rotated · Save copy to keep it in a PDF',3500);
  }catch(e){toast('Could not rotate: '+(e.message||e),4000)}
}
$('#bRotL').onclick=()=>rotatePage(-90);$('#bRotR').onclick=()=>rotatePage(90);$('#tX').onclick=()=>$('#tools').close();
document.querySelector('#tools .tt').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;if(b.dataset.t!=='scan'&&tWait())return;if(b.dataset.t==='scan'){$('#tools').close();window.scanOpen&&scanOpen();return}setTab(b.dataset.t)};
$('#tdrop').onclick=pickForTools;
$('#tfile').onchange=e=>{addTools(e.target.files);e.target.value=''};
$('#tlist').onclick=e=>{if(tJob)return;const x=e.target.dataset.x,u=e.target.dataset.u;if(x!=null)tfiles.splice(+x,1);if(u!=null&&+u>0)[tfiles[u-1],tfiles[u]]=[tfiles[u],tfiles[u-1]];renderTools()};

async function recompress(d,q,maxDim){
  let n=0;const N=s=>PDFName.of(s);
  for(const [ref,obj] of d.context.enumerateIndirectObjects()){
    if(!(obj instanceof PDFRawStream))continue;
    const dc=obj.dict;
    if(dc.get(N('Subtype'))!==N('Image')||dc.get(N('Filter'))!==N('DCTDecode'))continue;
    const cs=dc.get(N('ColorSpace'));
    if((cs!==N('DeviceRGB')&&cs!==N('DeviceGray'))||dc.get(N('Decode'))||dc.get(N('ImageMask')))continue;
    try{
      const w=dc.get(N('Width')).asNumber(),h=dc.get(N('Height')).asNumber();
      const bmp=await createImageBitmap(new Blob([obj.contents],{type:'image/jpeg'}));
      const s=Math.min(1,maxDim/Math.max(w,h)),nw=Math.max(1,Math.round(w*s)),nh=Math.max(1,Math.round(h*s));
      const c=document.createElement('canvas');c.width=nw;c.height=nh;
      const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,nw,nh);x.drawImage(bmp,0,0,nw,nh);
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
      const nb=new Uint8Array(await blob.arrayBuffer());
      if(nb.length<obj.contents.length*0.9){
        dc.set(N('Width'),PDFNumber.of(nw));dc.set(N('Height'),PDFNumber.of(nh));
        dc.set(N('ColorSpace'),N('DeviceRGB'));dc.set(N('BitsPerComponent'),PDFNumber.of(8));
        dc.set(N('Length'),PDFNumber.of(nb.length));
        d.context.assign(ref,PDFRawStream.of(dc,nb));n++;
      }
    }catch(e){}
  }
  return n;
}
function pageGeom(pg){const cb=pg.getCropBox?pg.getCropBox():pg.getMediaBox(),r=((pg.getRotation().angle%360)+360)%360,sw=r%180===0;return{cb,r,w:cb.width,h:cb.height,dw:sw?cb.width:cb.height,dh:sw?cb.height:cb.width}}
function putText(pg,font,text,size,ax,ay,theta,align,color,opacity){
  const g=pageGeom(pg),a=theta*Math.PI/180,tw=font.widthOfTextAtSize(text,size),off=align==='c'?tw/2:align==='r'?tw:0;
  const sx=ax-off*Math.cos(a)+size*.33*Math.sin(a),sy=ay-off*Math.sin(a)-size*.33*Math.cos(a);
  let X,Y;if(g.r===0){X=sx;Y=sy}else if(g.r===90){X=g.w-sy;Y=sx}else if(g.r===180){X=g.w-sx;Y=g.h-sy}else{X=sy;Y=g.h-sx}
  pg.drawText(text,{x:g.cb.x+X,y:g.cb.y+Y,size,font,color,opacity,rotate:degrees(theta+g.r)})}
const crcT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=u=>{let c=~0;for(let i=0;i<u.length;i++)c=crcT[(c^u[i])&255]^(c>>>8);return(~c)>>>0};
function makeZip(files){
  const enc=new TextEncoder(),parts=[],cd=[],dt=new Date(),tm_=(dt.getHours()<<11)|(dt.getMinutes()<<5)|(dt.getSeconds()>>1),dd=((dt.getFullYear()-1980)<<9)|((dt.getMonth()+1)<<5)|dt.getDate();let off=0;
  for(const f of files){
    const nm=enc.encode(f.name),crc=crc32(f.data),sz=f.data.length,h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(10,tm_,true);h.setUint16(12,dd,true);h.setUint32(14,crc,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);
    parts.push(new Uint8Array(h.buffer),nm,f.data);
    const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(12,tm_,true);c.setUint16(14,dd,true);c.setUint32(16,crc,true);c.setUint32(20,sz,true);c.setUint32(24,sz,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);
    cd.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+sz;
  }
  const cdLen=cd.reduce((n,a)=>n+a.length,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cdLen,true);e.setUint32(16,off,true);
  const all=[...parts,...cd,new Uint8Array(e.buffer)],out=new Uint8Array(all.reduce((n,a)=>n+a.length,0));let o=0;for(const a of all){out.set(a,o);o+=a.length}return out}
function parseRanges(s,max){const out=[];for(const p of s.split(',')){const m=p.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)throw Error('Invalid range: '+p);let a=+m[1],b=+(m[2]||m[1]);if(a<1||b>max||a>b)throw Error('Out of range: '+p+' (document has '+max+' pages)');for(let i=a;i<=b;i++)out.push(i-1)}if(!out.length)throw Error('Enter page numbers');return out}
let lastSaved=null;
/* several files from one tool run (split into parts): open or save each, or all in one ZIP */
let tparts=[];
function showParts(msg,head,parts){tparts=parts;
  msg.innerHTML=head+'<ul class="parts">'+parts.map((p,i)=>'<li><span>'+esc(p.name)+'</span><small><bdi>'+p.n+'</bdi> <span>'+(p.n===1?'page':'pages')+'</span></small>'+(p.path?'<button data-po="'+i+'">Open</button>':'')+'<button data-ps="'+i+'">Save</button></li>').join('')+'</ul><button id="tZip" class="pri">Save all in one ZIP</button>'}
$('#tmsg').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
  try{
    if(b.dataset.po!=null){const p=tparts[+b.dataset.po];$('#tools').close();openTab({name:p.name,_path:p.path});return}
    if(b.dataset.ps!=null){const p=tparts[+b.dataset.ps];
      if(p.path){const to=await inv('pick_save',{name:p.name,label:'PDF',ext:'pdf'});if(!to)return;await inv('copy_out',{from:p.path,to})}
      else await save(p.bytes,p.name);
      b.textContent='Saved ✓';return}
    if(b.id==='tZip'){b.disabled=true;b.textContent='Working…';const bn=(tparts[0].base||'parts');
      /* in the app the engine writes the ZIP straight from the part files, never through the page */
      if(T&&tparts.every(p=>p.path)){const to=await inv('pick_save',{name:bn+'-split.zip',label:'ZIP archive',ext:'zip'});if(!to)throw Error('Save cancelled');
        await inv('zip_files',{files:tparts.map(p=>[p.path,p.name]),to});b.textContent='Saved ✓';return}
      const files=[];
      for(const p of tparts)files.push({name:p.name,data:p.path?new Uint8Array(await inv('read_file',{path:p.path})):p.bytes});
      await save(makeZip(files),bn+'-split.zip',{ext:'zip',label:'ZIP archive',mime:'application/zip'});b.textContent='Saved ✓'}
  }catch(err){const s=errMsg(err);if(s!=='Save cancelled')toast('Error: '+s,5000);if(b.id==='tZip'){b.disabled=false;b.textContent='Save all in one ZIP'}}});
/* one PDF made by the engine: ask where first, then write it there */
async function nativeOne(job){const to=await inv('pick_save',{name:job.name,label:'PDF',ext:'pdf'});if(!to)throw Error('Save cancelled');
  if(job.pieces&&job.pieces.some(p=>!p.path))tCheck();/* a piece without a path is the open document */
  const r=await inv('pdf_make',{jobs:[Object.assign({},job,{out:to})]});lastSaved={path:r[0][0],name:base(r[0][0]),bytes:null};return r[0][1]}
function openSaved(s){if(s)openTab(s.path?{name:s.name,_path:s.path}:new File([s.bytes],s.name,{type:'application/pdf'}))}
async function save(bytes,name,ft){ft=ft||{ext:'pdf',label:'PDF',mime:'application/pdf'};const pdf=ft.ext==='pdf';
  if(T){const p=await inv('pick_save',{name,label:ft.label,ext:ft.ext});if(!p)throw Error('Save cancelled');await T.core.invoke('write_file',await rawBody(new Uint8Array(bytes)),{headers:{path:encodeURIComponent(p)}});const r={path:p,name:base(p),bytes:null};if(pdf)lastSaved=r;return r}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:ft.mime}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000);const r={path:null,name,bytes:new Uint8Array(bytes)};if(pdf)lastSaved=r;return r}
$('#tgo').onclick=async()=>{
  if(roBlock())return;
  const msg=$('#tmsg');
  const doneMsg=h=>{msg.innerHTML=h;if(lastSaved){msg.insertAdjacentHTML('beforeend','<div style="margin-top:10px"><button id="tOpen" class="pri">Open file</button></div>');$('#tOpen').onclick=()=>{$('#tools').close();openSaved(lastSaved)}}};
  if(usesLeft()<=0){msg.innerHTML='<b>Daily free limit reached.</b> Unlock unlimited use to continue.';return}
  $('#tgo').disabled=true;msg.textContent='Working…';lastSaved=null;
  try{
    if(tt==='merge'){
      if(tfiles.length<2)throw Error('Add at least 2 files');
      const out=await PDFDocument.create();
      const rebuilt=[];
      if(tnative()){const n=await nativeOne({name:'merged.pdf',pieces:tfiles.map(tpiece)});doneMsg('<b>Done.</b> '+tfiles.length+' files merged.');useOne();return}
      for(const f of tfiles){
        const buf=await tbytes(f);
        try{const d=await PDFDocument.load(buf,{ignoreEncryption:true,throwOnInvalidObject:false});(await out.copyPages(d,d.getPageIndices())).forEach(p=>out.addPage(p))}
        catch(e1){
          /* odd PDF structure: rebuild this file page by page from its picture so the merge still works */
          msg.textContent='Working… repairing '+f.name;
          const doc=await pj().getDocument({data:buf.slice(0)}).promise;
          for(let i=1;i<=doc.numPages;i++){
            const pg=await doc.getPage(i),v1=pg.getViewport({scale:1}),sc=Math.min(2.2,4000/Math.max(v1.width,v1.height)),vp=pg.getViewport({scale:sc}),c=document.createElement('canvas');
            c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
            await pg.render({canvasContext:x,viewport:vp}).promise;
            const jb=await new Promise(r=>c.toBlob(r,'image/jpeg',.88)),img=await out.embedJpg(new Uint8Array(await jb.arrayBuffer())),page=out.addPage([v1.width,v1.height]);
            page.drawImage(img,{x:0,y:0,width:v1.width,height:v1.height});c.width=c.height=0;
          }
          disposePdf(doc);rebuilt.push(f.name);
        }
      }
      await save(await out.save({useObjectStreams:true}),'merged.pdf');
      doneMsg('<b>Done.</b> '+tfiles.length+' files merged.'+(rebuilt.length?'<br><small>'+rebuilt.map(esc).join(', ')+' had an unusual structure, so '+(rebuilt.length>1?'those pages were':'its pages were')+' rebuilt as images (text in them is no longer selectable).</small>':''));
    }else if(tt==='images'){
      const out=await PDFDocument.create(),fit=$('#timg').value==='a4';
      for(let i=0;i<tfiles.length;i++){msg.textContent='Adding image '+(i+1)+' of '+tfiles.length+'…';
        let j;try{j=await imgToJpeg(tfiles[i])}catch(e){throw Error('Could not read '+tfiles[i].name)}
        const im=await out.embedJpg(j.bytes);
        if(fit){const land=j.w>j.h,PW=land?841.89:595.28,PH=land?595.28:841.89,mg=28,k=Math.min((PW-2*mg)/j.w,(PH-2*mg)/j.h),dw=j.w*k,dh=j.h*k;
          out.addPage([PW,PH]).drawImage(im,{x:(PW-dw)/2,y:(PH-dh)/2,width:dw,height:dh})}
        else{const k=72/150;out.addPage([j.w*k,j.h*k]).drawImage(im,{x:0,y:0,width:j.w*k,height:j.h*k})}}
      const nm=tfiles.length===1?tfiles[0].name.replace(/\.[^.]+$/,'')+'.pdf':'images.pdf';
      await save(await out.save({useObjectStreams:true}),nm);doneMsg('<b>Done.</b> '+tfiles.length+(tfiles.length===1?' image':' images')+' turned into a PDF.');
    }else if(tt==='split'){
      const f=tfiles[0],bn=f.name.replace(/\.pdf$/i,''),nm=g=>bn+'-'+(g.length===1?'p'+(g[0]+1):g[g.length-1]-g[0]===g.length-1?'p'+(g[0]+1)+'-'+(g[g.length-1]+1):'part')+'.pdf';
      if(tnative()){
        const groups=splitGroups(tpages());
        if(groups.length===1){const n=await nativeOne({name:groups[0].length===tpages()?bn+'-copy.pdf':nm(groups[0]),pieces:[{pages:groups[0]}]});doneMsg('<b>Done.</b> '+n+' pages extracted.')}
        else{const parts=[];
          for(let i=0;i<groups.length;i+=200){msg.textContent='Working… file '+(i+1)+' of '+groups.length;
            tCheck();const r=await inv('pdf_make',{jobs:groups.slice(i,i+200).map(g=>({name:nm(g),pieces:[{pages:g}]}))});r.forEach(([p,n])=>parts.push({path:p,name:base(p),n,base:bn}))}
          showParts(msg,'<p><b>Done.</b> '+parts.length+' files made.</p>',parts)}
      }else{
        const d=await PDFDocument.load(await tbytes(f),{ignoreEncryption:true}),groups=splitGroups(d.getPageCount()),parts=[];
        for(let i=0;i<groups.length;i++){if(groups.length>1)msg.textContent='Working… file '+(i+1)+' of '+groups.length;
          const out=await PDFDocument.create();(await out.copyPages(d,groups[i])).forEach(p=>out.addPage(p));parts.push({bytes:await out.save({useObjectStreams:true}),name:nm(groups[i]),n:groups[i].length,base:bn})}
        if(parts.length===1){await save(parts[0].bytes,parts[0].name);doneMsg('<b>Done.</b> '+parts[0].n+' pages extracted.')}
        else showParts(msg,'<p><b>Done.</b> '+parts.length+' files made.</p>',parts)}
    }else if(tt==='rotate'){
      const f=tfiles[0];
      if(tnative()){const n=tpages(),idx=$('#trange').value.trim()?parseRanges($('#trange').value,n):[...Array(n).keys()];
        await nativeOne({name:f.name.replace(/\.pdf$/i,'')+'-rotated.pdf',pieces:[{}],turn:+$('#tang').value,turnPages:idx});doneMsg('<b>Done.</b> '+idx.length+(idx.length===1?' page':' pages')+' rotated.');useOne();return}
      const d=await PDFDocument.load(await tbytes(f),{ignoreEncryption:true});
      const idx=$('#trange').value.trim()?parseRanges($('#trange').value,d.getPageCount()):d.getPageIndices(),ang=+$('#tang').value;
      idx.forEach(i=>{const pg=d.getPage(i);pg.setRotation(degrees(((pg.getRotation().angle+ang)%360+360)%360))});
      await save(await d.save({useObjectStreams:true}),f.name.replace(/\.pdf$/i,'')+'-rotated.pdf');doneMsg('<b>Done.</b> '+idx.length+(idx.length===1?' page':' pages')+' rotated.');
    }else if(tt==='ocr'){
      clearOcrOutput();
      const empty=LANG==='ar'?'لم يُكتشف نص واضح. جرّب تحديد اللغة أو استخدم صورة أوضح.':'No readable text found. Try a specific language or a clearer image.';
      if(ocrImage){
        const image=ocrImage,job=tJob||{src:V.src,doc:V.doc,stop:false};
        const got=await ocrRun([1],$('#tlang').value,t=>{if(!tStale(job))msg.textContent=t},job,image);
        if(job.stop){msg.textContent='Stopped.';return}
        if(tStale(job))throw Error(DOC_CHANGED);
        if(!got[1].words.length){msg.textContent=empty;return}
        showOcrOutput(got,image.name);msg.textContent=LANG==='ar'?'تمت قراءة الصورة.':'Image processed.';useOne();return
      }
      if(!V.doc)throw Error('Open a PDF first');
      const job=tJob||{src:V.src,doc:V.doc,stop:false},total=V.doc.numPages,lang=$('#tlang').value;let list,skipped=0;
      if($('#trange').value.trim())list=parseRanges($('#trange').value,total).map(i=>i+1);
      else{list=[];for(let n=1;n<=total&&!tStale(job);n++){let has=false;if(V.native){try{has=(await inv('pdf_text',{page:n-1})).length>=20}catch(e){}}if(has)skipped++;else list.push(n)}}
      /* every page has text already, but the user asked: that text is usually wrong, so read them all */
      if(!list.length){list=[];for(let n=1;n<=total;n++)list.push(n);skipped=0}
      const got=await ocrRun(list,lang,t=>{if(!tStale(job))msg.textContent=t},job);
      if(job.stop){msg.textContent='Stopped.';return}
      if(tStale(job))throw Error(DOC_CHANGED);
      V.ocr=V.ocr||{n:total,pages:{}};V.ocr.n=total;let words=0;
      for(const n of Object.keys(got)){if(!got[n].words.length)continue;V.ocr.pages[n]=got[n];words+=got[n].words.length;V.cache.delete(+n)}
      if(!words){msg.textContent=empty;return}
      showOcrOutput(got,V.src.name);
      ocrSave();paintAll();
      let extra='';
      if($('#tocrPdf').checked){
        msg.textContent='Building the searchable PDF…';
        if(tStale(job))throw Error(DOC_CHANGED);
        const bytes=await workBytes(),d=await PDFDocument.load(bytes,{ignoreEncryption:true}),font=await d.embedFont(StandardFonts.Helvetica);let used=0;
        for(const n of Object.keys(got)){const pg=d.getPage(n-1);
          for(const w of got[n].words){
            let ok=true;try{font.widthOfTextAtSize(w.t,10)}catch(e){ok=false}if(!ok)continue;
            const bw=w.b[2]-w.b[0],bh=w.b[3]-w.b[1],wf=font.widthOfTextAtSize(w.t,1),sz=Math.max(bh*.5,Math.min(bh*1.5,bw/wf));
            putText(pg,font,w.t,sz,w.b[0],w.b[1]+bh*.2,0,'l',rgb(0,0,0),0);used++}}
        await save(await d.save({useObjectStreams:true}),V.src.name.replace(/\.pdf$/i,'')+'-ocr.pdf');
        extra='<br><small>The copy has '+used+' searchable words (English letters and numbers).</small>'}
      doneMsg('<b>Done.</b> Read '+Object.keys(got).length+(Object.keys(got).length===1?' page':' pages')+', '+words+' words found.'+(skipped?' '+skipped+' pages already had text.':'')+'<br><small>Press Ctrl+F to search, or select text with the mouse.</small>'+extra);
    }else if(tt==='toimg'){
      const f=tfiles[0],bn=f.name.replace(/\.pdf$/i,''),eng=f.cur&&V.native&&T,doc=eng?V.doc:await pj().getDocument({data:await tbytes(f)}).promise;
      const idx=$('#trange').value.trim()?parseRanges($('#trange').value,doc.numPages):[...Array(doc.numPages).keys()],fm=$('#tfmt').value,dpi=fm==='h'?220:150,png=fm==='p',files=[];
      if(eng){/* the engine draws each page and writes it into the ZIP: nothing piles up in the page */
        const to=await inv('pick_save',{name:bn+'-images.zip',label:'ZIP archive',ext:'zip'});if(!to)throw Error('Save cancelled');tCheck();
        const n=await inv('pages_zip',{pages:idx.map(i=>[i,Math.min(4096,Math.round(V.sizes[i][0]*dpi/72))]),png,base:bn,to});
        doneMsg('<b>Done.</b> '+n+(n===1?' picture':' pictures')+' saved in a ZIP file.');useOne();return}
      for(let k=0;k<idx.length;k++){
        msg.textContent='Working… page '+(k+1)+' of '+idx.length;
        if(eng){/* the engine draws the page; no second copy of the document in the page */
          const w=Math.min(4096,Math.round(V.sizes[idx[k]][0]*dpi/72)),buf=await inv('pdf_render',{page:idx[k],width:w,prio:2});let data=new Uint8Array(buf);
          if(!png){const bmp=await createImageBitmap(new Blob([data],{type:'image/png'})),c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0);bmp.close();data=new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg',.9))).arrayBuffer());c.width=c.height=0}
          files.push({name:bn+'-'+String(idx[k]+1).padStart(3,'0')+(png?'.png':'.jpg'),data});continue}
        const pg=await doc.getPage(idx[k]+1),v1=pg.getViewport({scale:1});let sc=dpi/72;const mx=Math.max(v1.width,v1.height)*sc;if(mx>6000)sc*=6000/mx;
        const vp=pg.getViewport({scale:sc}),c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
        const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:x,viewport:vp}).promise;
        const bl=await new Promise(r=>c.toBlob(r,png?'image/png':'image/jpeg',.9));
        files.push({name:bn+'-'+String(idx[k]+1).padStart(3,'0')+(png?'.png':'.jpg'),data:new Uint8Array(await bl.arrayBuffer())});c.width=c.height=0;
      }
      if(!eng)disposePdf(doc);
      await save(makeZip(files),bn+'-images.zip',{ext:'zip',label:'ZIP archive',mime:'application/zip'});doneMsg('<b>Done.</b> '+files.length+(files.length===1?' picture':' pictures')+' saved in a ZIP file.');
    }else if(tt==='mark'){
      const f=tfiles[0],d=await PDFDocument.load(await tbytes(f),{ignoreEncryption:true}),num=$('#mkNum').checked,wm=$('#mkWm').value.trim();
      if(!num&&!wm)throw Error('Tick page numbers, type a watermark, or both');
      const idx=$('#trange').value.trim()?parseRanges($('#trange').value,d.getPageCount()):d.getPageIndices(),font=await d.embedFont(StandardFonts.Helvetica),bold=await d.embedFont(StandardFonts.HelveticaBold),total=d.getPageCount();
      if(wm){try{bold.widthOfTextAtSize(wm,10)}catch(e){throw Error('The watermark can only use English letters, numbers and common symbols')}}
      for(const i of idx){
        const pg=d.getPage(i),g=pageGeom(pg);
        if(wm){const th=Math.atan2(g.dh,g.dw)*180/Math.PI,diag=Math.hypot(g.dw,g.dh),w1=bold.widthOfTextAtSize(wm,1),sz=Math.max(14,Math.min(.62*diag/w1,Math.min(g.dw,g.dh)*.3)),red=$('#mkSty').value==='r';
          putText(pg,bold,wm,sz,g.dw/2,g.dh/2,th,'c',red?rgb(.85,.1,.1):rgb(.55,.55,.55),.25)}
        if(num){const fm=$('#mkFmt').value,t=fm==='of'?(i+1)+' / '+total:fm==='pg'?'Page '+(i+1)+' of '+total:String(i+1),pos=$('#mkPos').value,m=34;
          const P={bc:[g.dw/2,22,'c'],br:[g.dw-m,22,'r'],bl:[m,22,'l'],tr:[g.dw-m,g.dh-30,'r']}[pos];putText(pg,font,t,10,P[0],P[1],0,P[2],rgb(.2,.2,.2),1)}
      }
      await save(await d.save({useObjectStreams:true}),f.name.replace(/\.pdf$/i,'')+'-marked.pdf');doneMsg('<b>Done.</b> '+idx.length+(idx.length===1?' page':' pages')+' updated.');
    }else if(tt==='delete'){
      const f=tfiles[0];
      if(tnative()){const n=tpages(),del=new Set(parseRanges($('#trange').value,n));if(del.size>=n)throw Error('You cannot delete every page');
        await nativeOne({name:f.name.replace(/\.pdf$/i,'')+'-edited.pdf',pieces:[{pages:[...Array(n).keys()].filter(i=>!del.has(i))}]});doneMsg('<b>Done.</b> '+del.size+(del.size===1?' page':' pages')+' deleted.');useOne();return}
      const d=await PDFDocument.load(await tbytes(f),{ignoreEncryption:true});
      const idx=[...new Set(parseRanges($('#trange').value,d.getPageCount()))].sort((a,b)=>b-a);
      if(idx.length>=d.getPageCount())throw Error('You cannot delete every page');
      idx.forEach(i=>d.removePage(i));dropUnreachable(d);/* otherwise the deleted pages stay hidden in the file */
      await save(await d.save({useObjectStreams:true}),f.name.replace(/\.pdf$/i,'')+'-edited.pdf');doneMsg('<b>Done.</b> '+idx.length+(idx.length===1?' page':' pages')+' deleted.');
    }else{
      const f=tfiles[0],src=await tbytes(f),fsz=src.length,d=await PDFDocument.load(src,{ignoreEncryption:true,updateMetadata:false});
      const L=$('#tlvl').value==='s'?[0.5,1400]:[0.7,2000];const ni=await recompress(d,L[0],L[1]);
      d.setTitle('');d.setAuthor('');d.setSubject('');d.setKeywords([]);d.setProducer('');d.setCreator('');
      const b=await d.save({useObjectStreams:true});
      if(b.length>=fsz){msg.innerHTML='<b>Already optimized</b> — no JPEG images to shrink in this file.'}
      else{await save(b,f.name.replace(/\.pdf$/i,'')+'-small.pdf');doneMsg('<b>Done.</b> '+kb(fsz)+' → '+kb(b.length)+' (saved '+Math.round(100-b.length/fsz*100)+'%, '+ni+' images optimized)')}
    }
    useOne();
  }catch(e){const s=errMsg(e);msg.textContent=s==='Save cancelled'?'':'Error: '+s}
  /* the run's owner (the Tools button, extras.js) ends the job and draws the button again */
  if(!tJob)renderTools();
};

/* ---------- desktop integration ---------- */
if(!T)document.body.classList.remove('boot');
if(T){
  /* Explorer starts one process per selected file ("Merge with Rasm" on 5 files = 5 starts);
     each one's files arrive here in turn. One at a time, and later ones join the Merge list
     that is already open instead of starting it again. Files go by path, so the engine reads
     them (no copy of a big file inside the page). */
  let pulling=Promise.resolve();
  function pull(){pulling=pulling.then(pullOnce).catch(e=>toast('Could not open the file: '+errMsg(e),6000));return pulling}
  const booted=()=>document.body.classList.remove('boot');setTimeout(booted,4000);
  async function pullOnce(){
    let items=[];try{items=await inv('take_files')}catch(e){booted();throw e}if(!items.length){booted();return}
    const m=[],o=[];items.forEach(s=>(s[0]==='m'?m:o).push(s.slice(2)));
    if(m.length){const t=$('#tools'),fl=m.map(p=>({name:base(p),_path:p}));
      if(t.open&&tt==='merge')addTools(fl.filter(f=>!tfiles.some(g=>g._path===f._path)));
      else if(tJob){/* a Tools task is running: keep its list; these files wait for the user */toast('Wait until the current task finishes, then choose Merge again.',5000)}
      else{setTab('merge');tfiles=[];addTools(fl);if(!t.open)t.showModal()}}
    else if(o.length){try{for(const p of o)await openNew({name:base(p),_path:p})}finally{booted()}}
    booted();
  }
  /* the first files (Rasm started by "Merge with Rasm" or a double-click) wait until every
     script has loaded, so Merge opens with its page grid from the start */
  T.event.listen('files-ready',pull);if(document.readyState==='complete')pull();else window.addEventListener('load',()=>pull(),{once:true});
  /* Android: files other apps open with Rasm ("Open with", "Share") arrive through the inbox;
     big ones take a moment to copy, so keep looking while a copy runs */
  let inT=0,inSeen=0;
  async function inbox(){clearTimeout(inT);let r;try{r=await inv('phone_inbox')}catch(e){return}
    if(r.busy.length){toast('Getting '+r.busy[0]+'…',0);inSeen=1;inT=setTimeout(inbox,400)}else if(inSeen&&!r.files.length){inSeen=0;toast('')}
    r.errors.forEach(e=>toast('Could not open the file: '+e,6000));
    for(const p of r.files){inSeen=0;try{$('#tools').open&&$('#tools').close()}catch(e){}await openNew({name:base(p),_path:p})}}
  if(TOUCH){inbox();document.addEventListener('visibilitychange',()=>{if(!document.hidden)inbox()});window.addEventListener('focus',inbox)}
  /* Android back button: close what is on top (a dialog, a menu, the markup bar, find, the
     sidebar) before leaving; leaving keeps Rasm running in the background like other apps */
  if(TOUCH&&T.app&&T.app.onBackButtonPress)T.app.onBackButtonPress(()=>{
    const dl=[...document.querySelectorAll('dialog[open]')].pop();
    if(dl&&dl.id==='scan'&&window.scanBack){scanBack();return}
    if(dl){if(!(dl.id==='dUpd'&&updBusy)){dl.close();return}}
    else if(!$('#pop').hidden){hidePop();return}
    else if(FS){setFull(false);return}
    else if(document.body.classList.contains('home')&&V.doc){setHome(false);return}
    else if(document.querySelector('textarea.ed')){document.activeElement&&document.activeElement.blur();return}
    else if(V.pending||V.draft||V.op){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return}
    else if(document.body.classList.contains('mkon')){$('#bMk').click();return}
    else if(!$('#findbar').hidden){hideFind();return}
    else if(V.doc&&!$('#side').hidden){toggleSide();return}
    flushMarks();inv('phone_to_back').catch(()=>{})}).catch(()=>{});
  T.event.listen('zip-progress',e=>{const[a,n]=e.payload||[];if(n>1)toast(a<n?'Working… file '+a+' of '+n:'',0)});
  T.event.listen('phone-copy',e=>toast('Getting '+(e.payload||'the file')+'…',0));
  T.event.listen('tauri://drag-drop',e=>dropPaths((e.payload&&e.payload.paths)||[]));
}
showRecent();renderTools();

/* ---------- language: English / العربية ---------- */
const AR={
// tools on the open document, split options, phone
'This file can\'t be changed where it came from. Choose where to save it.':'لا يمكن تعديل هذا الملف في مكانه الأصلي. اختر مكان حفظه.',
'Tap Install to finish the update.':'اضغط «تثبيت» لإكمال التحديث.','Allow Rasm to install updates on the screen that opened, then tap Update now again.':'اسمح لـ Rasm بتثبيت التحديثات في الشاشة التي فُتحت، ثم اضغط «تحديث الآن» مرة أخرى.','Open document':'المستند المفتوح','page':'صفحة','pages':'صفحات','Use a different PDF':'استخدم ملف PDF آخر','Tap to choose a PDF':'اضغط لاختيار ملف PDF','Add more PDF files':'إضافة ملفات PDF أخرى','Choose PDF files to join':'اختر ملفات PDF لدمجها',
'Pages I choose':'صفحات أختارها','In half (2 files)':'نصفين (ملفان)','In thirds (3 files)':'ثلاثة أجزاء (3 ملفات)','In quarters (4 files)':'أربعة أرباع (4 ملفات)','Into equal parts…':'أجزاء متساوية…','Every few pages…':'كل عدد من الصفحات…','Every page on its own':'كل صفحة في ملف','Odd pages':'الصفحات الفردية','Even pages':'الصفحات الزوجية','How to split':'طريقة التقسيم',
'Pages in each file':'عدد الصفحات في كل ملف','Number of files':'عدد الملفات','Enter a number':'أدخل رقماً','This document has only one page':'هذا المستند فيه صفحة واحدة فقط',
'Save all in one ZIP':'حفظ الكل في ملف ZIP واحد','Saved ✓':'تم الحفظ ✓','Something went wrong. Please try again.':'حدث خطأ. حاول مرة أخرى.','Markup':'التعليقات','Markup tools':'أدوات التعليق','Done':'تم','More':'المزيد',
'Compare drawings':'مقارنة المخططات','Original PDF':'الملف الأصلي','Revised PDF':'الملف المعدّل','Side by side':'جنباً إلى جنب','Overlay':'تراكب','Opacity':'الشفافية','Choose two PDF files':'اختر ملفي PDF','Original page':'صفحة الملف الأصلي','Revised page':'صفحة الملف المعدّل','Comparison mode':'عرض المقارنة',
// redesign (home, tools, settings)
'Open a PDF to get started':'افتح ملف PDF للبدء','View, mark up, sign and fix PDFs. Everything stays on this device.':'اعرض ملفات PDF وعلّق عليها ووقّعها وأصلحها. كل شيء يبقى على هذا الجهاز.','Drop a PDF here':'أفلت ملف PDF هنا','Tap to open a PDF':'اضغط لفتح ملف PDF','or':'أو','Choose a file':'اختر ملفاً','Ctrl+O':'Ctrl+O','Keyboard shortcuts':'اختصارات لوحة المفاتيح','Quick tools':'أدوات سريعة','Recent':'الأخيرة','Clear list':'مسح القائمة',
'My Library':'مكتبتي','+ Add books':'+ إضافة كتب','All':'الكل','Reading':'قيد القراءة','Finished':'المنتهية','Done reading':'انتهيت منه','Not started':'لم تبدأ بعد','File not found':'الملف غير موجود','Book options':'خيارات الكتاب',
'Mark as finished':'تعليمه كمنتهٍ','Moves it to Finished':'ينقله إلى المنتهية','Mark as not finished':'إلغاء علامة الانتهاء','Back to Reading':'يعود إلى قيد القراءة','Start over':'البدء من جديد','Next time it opens on page 1':'يفتح من الصفحة 1 في المرة القادمة',
'Remove from library':'إزالة من المكتبة','The original file stays where it is':'يبقى الملف الأصلي في مكانه','Removed from My Library':'تمت الإزالة من مكتبتي','Added to My Library':'تمت الإضافة إلى مكتبتي','Already in My Library':'موجود في مكتبتي من قبل',
'Finished! Marked as finished in My Library':'أحسنت! انتهيت من الكتاب وتم تعليمه كمنتهٍ في مكتبتي','Add to My Library':'إضافة إلى مكتبتي','Keep track of where you stop':'تابع أين توقفت','In My Library':'في مكتبتي','Open My Library':'افتح مكتبتي',
'Every book here is finished.':'كل الكتب هنا منتهية.','No finished books yet.':'لا توجد كتب منتهية بعد.','Add your books to see their covers here and keep track of where you stopped in each.':'أضف كتبك لترى أغلفتها هنا وتتابع أين توقفت في كل منها.',
'This book\'s file was moved or deleted. Remove it, then add it again from its new place.':'نُقل ملف هذا الكتاب أو حُذف. أزله من المكتبة ثم أضفه مرة أخرى من مكانه الجديد.',
'Make a PDF smaller':'تصغير حجم ملف PDF','Join several PDFs':'دمج عدة ملفات PDF','Pull out pages':'استخراج صفحات','Images to PDF':'صور إلى PDF','Photos and scans':'صور ومستندات ممسوحة','PDF to images':'PDF إلى صور','Save pages as JPG or PNG':'حفظ الصفحات بصيغة JPG أو PNG','Page numbers and stamps':'أرقام الصفحات والعلامات','Text from scan':'نص من مسح ضوئي','OCR, English and Arabic':'تعرّف على النص، عربي وإنجليزي','Rotate pages':'تدوير الصفحات','Turn pages the right way':'اضبط اتجاه الصفحات','Delete pages':'حذف الصفحات',
'Compress PDF':'ضغط PDF','Merge PDFs':'دمج ملفات PDF','Split PDF':'تقسيم PDF','Make a PDF smaller so it is easier to email or upload.':'صغّر حجم ملف PDF ليسهل إرساله أو رفعه.','Add files in the order you want them joined. Use ↑ to move a file up.':'أضف الملفات بالترتيب الذي تريد دمجها به. استخدم ↑ لتحريك ملف للأعلى.','Save some pages as a new PDF.':'احفظ بعض الصفحات في ملف PDF جديد.','Turn pages that are sideways or upside down.':'دوّر الصفحات المائلة أو المقلوبة.','Save a copy without the pages you choose.':'احفظ نسخة بدون الصفحات التي تختارها.','Turn photos and scans into one PDF.':'حوّل الصور والمستندات الممسوحة إلى ملف PDF واحد.','Save pages as JPG or PNG pictures in a ZIP file.':'احفظ الصفحات كصور JPG أو PNG في ملف ZIP.','Add page numbers and a watermark to every page.':'أضف أرقام الصفحات وعلامة مائية إلى كل صفحة.','Read the text in scanned pages so you can search and copy it.':'اقرأ النص في الصفحات الممسوحة لتتمكن من البحث فيه ونسخه.',
'Settings':'الإعدادات','License and updates':'الترخيص والتحديثات','Trial, license key, version':'التجربة ومفتاح الترخيص والإصدار','Press ? any time':'اضغط ? في أي وقت','Compress, merge, split and more':'ضغط ودمج وتقسيم والمزيد','Zoom out':'تصغير','Zoom in':'تكبير','Undo':'تراجع','Redo':'إعادة','Close':'إغلاق',
// header, menus
'Open':'فتح','Tools':'الأدوات','Print':'طباعة','Share':'مشاركة','Save first so the shared copy has your changes':'احفظ أولاً حتى تحتوي النسخة المشاركة على تعديلاتك','This file cannot be shared. Save it first.':'لا يمكن مشاركة هذا الملف. احفظه أولاً.','Find':'بحث','Save as':'حفظ باسم','Save':'حفظ','Save your markup and changes into this PDF (Ctrl+S)':'احفظ علاماتك وتغييراتك في هذا الملف (Ctrl+S)','Save as… a new PDF file (Ctrl+Shift+S)':'حفظ باسم… ملف PDF جديد (Ctrl+Shift+S)','Redact':'تنقيح','Redact: draw boxes over text or pictures to remove for good, then Apply':'تنقيح: ارسم مربعات فوق النص أو الصور لإزالتها نهائياً، ثم اضغط تطبيق','Apply redactions':'تطبيق التنقيح','Crop: drag a box around the part of the page to keep':'قص: اسحب مربعاً حول الجزء الذي تريد إبقاءه من الصفحة','Crop pages':'قص الصفحات','Add or remove a password':'إضافة كلمة مرور أو إزالتها','Add a password':'إضافة كلمة مرور','Remove the password':'إزالة كلمة المرور','Also block printing and copying text':'منع الطباعة ونسخ النص أيضاً','New password':'كلمة مرور جديدة','Current password':'كلمة المرور الحالية','Type it again':'اكتبها مرة أخرى','Add password':'إضافة كلمة المرور','Remove password':'إزالة كلمة المرور','Rotate left':'تدوير لليسار','Rotate right':'تدوير لليمين','Move up':'نقل لأعلى','Move down':'نقل لأسفل','Insert blank page after':'إدراج صفحة فارغة بعدها','Insert pages from a PDF after…':'إدراج صفحات من ملف PDF بعدها…','Delete page':'حذف الصفحة','Page options: rotate, move, insert, delete':'خيارات الصفحة: تدوير، نقل، إدراج، حذف','Passwords are available in the Windows app.':'كلمات المرور متاحة في تطبيق ويندوز.','Save to keep these page changes':'احفظ الملف للاحتفاظ بتغييرات الصفحات','Drag a box around the part of the page to keep':'اسحب مربعاً حول الجزء الذي تريد إبقاءه من الصفحة','Redacting…':'جارٍ التنقيح…','Redacted · Save to keep it':'تم التنقيح · احفظ الملف للاحتفاظ به','Markup tools':'أدوات التعليق','Save as…':'حفظ باسم…','Sidebar':'اللوحة الجانبية','Pages':'الصفحات','Bookmarks':'الإشارات المرجعية','Markups':'التعليقات والعلامات','Shortcuts':'الاختصارات',
'Fit width':'ملاءمة العرض','Fit page':'ملاءمة الصفحة','A4 size':'حجم A4','Actual size':'الحجم الفعلي','Custom':'مخصص','Fit width ▾':'ملاءمة العرض ▾','Fit page ▾':'ملاءمة الصفحة ▾','A4 size ▾':'حجم A4 ▾','Actual size ▾':'الحجم الفعلي ▾','Custom ▾':'مخصص ▾',
'Page fills the window width':'تملأ الصفحة عرض النافذة','Whole page visible at once':'تظهر الصفحة كاملة','21 cm wide, like printed paper':'بعرض 21 سم مثل الورق المطبوع','100% · original PDF size':'100% · الحجم الأصلي للملف',
'Night mode':'الوضع الليلي','Dark pages for easier reading':'صفحات داكنة لقراءة أريح','Full screen':'ملء الشاشة','Hide the bars · Back to leave':'إخفاء الأشرطة · زر الرجوع للخروج','Leave full screen':'الخروج من ملء الشاشة','F11 · Esc to leave':'F11 · اضغط Esc للخروج',
'Language · اللغة':'Language · اللغة',
'Trial':'تجربة','Pro':'احترافي','Free trial':'تجربة مجانية','Trial ended':'انتهت التجربة','License expired':'انتهى الترخيص','License':'الترخيص',
'A fast, simple PDF viewer with merge, split and compress.':'عارض PDF سريع وبسيط مع الدمج والتقسيم والضغط.','Open a PDF':'فتح ملف PDF','or drop a file anywhere ·':'أو اسحب ملفاً وأفلته في أي مكان ·','keyboard shortcuts':'اختصارات لوحة المفاتيح','Recent':'الأخيرة',
// toolbar
'Select':'تحديد','Highlight':'تظليل','Pen':'قلم','Text':'نص','Callout':'تعليق','Shapes':'أشكال','Measure':'قياس','Stamp':'ختم','Sign':'توقيع','Underline':'تسطير','Strikethrough':'شطب','Line':'خط','Arrow':'سهم','Rectangle':'مستطيل','Ellipse':'قطع ناقص','Count':'عدّ','Hand':'يد','Text note':'ملاحظة نصية',
'Length':'الطول','Area':'المساحة','Set scale':'ضبط المقياس','Straight lines, squares':'خطوط مستقيمة ومربعات','Black ink':'حبر أسود','Blue ink':'حبر أزرق','Brush':'فرشاة','Delete selected':'حذف المحدد','Delete':'حذف',
'Hide toolbar':'إخفاء الأدوات','Show markup tools':'إظهار أدوات التعليق','Drag to move the toolbar (double-click to reset)':'اسحب لتحريك الشريط (انقر مرتين للإعادة)','Switch between horizontal and vertical':'التبديل بين الأفقي والعمودي',
'Highlight text or an area':'تظليل نص أو منطقة','Highlight text or an area. Click again to switch to underline or strikethrough (keys H, U, S)':'تظليل نص أو منطقة. انقر مرة أخرى للتبديل إلى التسطير أو الشطب (المفاتيح H و U و S)','Freehand pen':'قلم حر','Select, move, copy text':'تحديد ونقل ونسخ النص',
'Comment box with arrow: click the target, drag to the box. Select it later to drag the arrow tip or the box; double-click to edit the text':'مربع تعليق بسهم: انقر على الهدف ثم اسحب إلى المربع. حدّده لاحقاً لتحريك السهم أو المربع، وانقر مرتين لتعديل النص','Shapes: line, arrow, rectangle, ellipse':'أشكال: خط، سهم، مستطيل، قطع ناقص','Measure length and area':'قياس الطول والمساحة','Size of new marks: S, M, L':'حجم العلامات الجديدة: S و M و L',
'Delete selected mark (Del)':'حذف العلامة المحددة (Del)','Undo (Ctrl+Z)':'تراجع (Ctrl+Z)','Redo (Ctrl+Y)':'إعادة (Ctrl+Y)','Stamps':'الأختام','Signature':'التوقيع','Text note':'ملاحظة نصية',
// header tooltips
'Open (Ctrl+O)':'فتح (Ctrl+O)','Print (Ctrl+P)':'طباعة (Ctrl+P)','Find (Ctrl+F)':'بحث (Ctrl+F)','Find in document':'بحث في المستند','Zoom in':'تكبير','Zoom out':'تصغير','Compress, merge, split':'ضغط ودمج وتقسيم','Trial / license':'التجربة / الترخيص','Pages, bookmarks and markups (Ctrl+B)':'الصفحات والإشارات والتعليقات (Ctrl+B)',
'Page size: fit width, fit page, A4, actual size (Ctrl+0 = fit width)':'حجم الصفحة: ملاءمة العرض أو الصفحة أو A4 أو الحجم الفعلي (Ctrl+0 = ملاءمة العرض)','Rotate this page left':'تدوير هذه الصفحة لليسار','Rotate this page right':'تدوير هذه الصفحة لليمين','Save as… a new PDF file, with your markup included (Ctrl+S)':'حفظ باسم… ملف PDF جديد مع تعليقاتك (Ctrl+S)','Next search match':'نتيجة البحث التالية','Change order':'تغيير الترتيب',
// tools dialog
'Compress':'ضغط','Merge':'دمج','Split':'تقسيم','Rotate':'تدوير','Delete pages':'حذف الصفحات','Images':'صور','To images':'إلى صور','Watermark':'علامة مائية','OCR':'OCR',
'Drop PDF files here or click to choose':'أفلت ملفات PDF هنا أو انقر للاختيار','Drop photos or images here (JPG, PNG) or click to choose':'أفلت الصور هنا (JPG, PNG) أو انقر للاختيار','Balanced (good quality, smaller)':'متوازن (جودة جيدة وحجم أصغر)','Strong (smallest size)':'قوي (أصغر حجم)',
'All pages (':'كل الصفحات (','Current page':'الصفحة الحالية','Include my markup':'تضمين تعليقاتي','Page size = image size':'حجم الصفحة = حجم الصورة','A4 pages (fit and centre)':'صفحات A4 (ملاءمة وتوسيط)',
'Compress, merge, split':'ضغط ودمج وتقسيم','Turn photos and images into a PDF':'تحويل الصور إلى ملف PDF','Save PDF pages as JPG or PNG pictures (ZIP)':'حفظ صفحات PDF كصور JPG أو PNG (ملف ZIP)','Add page numbers and a watermark':'إضافة أرقام الصفحات وعلامة مائية','Read text in scanned pages so you can search and copy it':'قراءة النص في الصفحات الممسوحة ضوئياً للبحث فيه ونسخه',
'JPG · standard (150 dpi)':'JPG · عادي (150 نقطة/بوصة)','JPG · high quality (220 dpi)':'JPG · جودة عالية (220 نقطة/بوصة)','PNG · lossless (150 dpi)':'PNG · بدون فقد (150 نقطة/بوصة)',
'Page numbers':'أرقام الصفحات','Bottom centre':'أسفل الوسط','Bottom right':'أسفل اليمين','Bottom left':'أسفل اليسار','Top right':'أعلى اليمين','Page 1 of 10':'صفحة 1 من 10','Watermark: light grey':'العلامة: رمادي فاتح','Watermark: red':'العلامة: أحمر','Watermark text (optional), e.g. DRAFT':'نص العلامة المائية (اختياري)، مثل DRAFT',
'English + Arabic (recommended)':'إنجليزي + عربي (موصى به)','Arabic + English (recommended)':'عربي + إنجليزي (موصى به)','Select all text on this page':'تحديد كل نص هذه الصفحة','Copy all text on this page':'نسخ كل نص هذه الصفحة','Could not copy the text':'تعذّر نسخ النص','This page has no text. Use Tools, Text from scan, to read it.':'لا نص في هذه الصفحة. استخدم «الأدوات» ثم «نص من مسح ضوئي» لقراءته.','English only':'الإنجليزية فقط','Arabic only':'العربية فقط','Also save a searchable PDF copy':'احفظ أيضاً نسخة PDF قابلة للبحث','English letters and numbers only. Arabic stays searchable inside Rasm.':'الحروف الإنجليزية والأرقام فقط. يبقى النص العربي قابلاً للبحث داخل Rasm.',
'Choose image':'اختيار صورة','Remove image':'إزالة الصورة','Copy text result':'نسخ النص','Save TXT':'حفظ TXT','Recognized text':'النص المستخرج',
'Read text (OCR)':'قراءة النص (OCR)','Add to PDF':'إضافة إلى الملف','Save as pictures (ZIP)':'حفظ كصور (ZIP)','Create PDF':'إنشاء PDF','Delete pages':'حذف الصفحات','Extract pages':'استخراج الصفحات','Rotate pages':'تدوير الصفحات',
'Pages to delete, e.g. 2, 4-6':'الصفحات المراد حذفها، مثل 2, 4-6','Pages to extract, e.g. 1-3, 5, 8-10':'الصفحات المراد استخراجها، مثل 1-3, 5, 8-10','Pages to mark (empty = all pages), e.g. 1-3, 5':'الصفحات المراد وسمها (فارغ = كل الصفحات)، مثل 1-3, 5','Pages to read (empty = every page without text), e.g. 1-3, 5':'الصفحات المراد قراءتها (فارغ = كل صفحة بلا نص)، مثل 1-3, 5','Pages to rotate (empty = all pages), e.g. 1-3, 5':'الصفحات المراد تدويرها (فارغ = الكل)، مثل 1-3, 5','Pages to save (empty = all pages), e.g. 1-3, 5':'الصفحات المراد حفظها (فارغ = الكل)، مثل 1-3, 5',
'Rotate left 90°':'تدوير 90° لليسار','Rotate right 90°':'تدوير 90° لليمين','Rotate 180°':'تدوير 180°',
'Open a PDF first':'افتح ملف PDF أولاً','Open a PDF first, then come back here.':'افتح ملف PDF أولاً ثم عُد إلى هنا.','Working…':'جارٍ العمل…','Done.':'تم.','Open file':'فتح الملف','Cancel':'إلغاء','Got it':'حسناً','Clear':'مسح','Activate':'تفعيل','Unlock':'فتح القفل','Upload image':'رفع صورة','Use signature':'استخدام التوقيع','Draw':'رسم','Type':'كتابة','Script':'خط يدوي',
'Add at least 2 files':'أضف ملفين على الأقل','Enter page numbers':'أدخل أرقام الصفحات','You cannot delete every page':'لا يمكن حذف كل الصفحات','Building the searchable PDF…':'جارٍ إنشاء ملف PDF قابل للبحث…','Tick page numbers, type a watermark, or both':'فعّل أرقام الصفحات أو اكتب علامة مائية أو كليهما','The watermark can only use English letters, numbers and common symbols':'العلامة المائية تدعم الأحرف الإنجليزية والأرقام والرموز الشائعة فقط','Password-protected PDFs cannot be rotated here':'لا يمكن تدوير ملفات PDF المحمية بكلمة مرور هنا','The OCR files are missing from this build':'ملفات التعرف على النص (OCR) غير موجودة في هذا الإصدار','Stopped.':'تم الإيقاف.',
// dialogs
'Keyboard shortcuts':'اختصارات لوحة المفاتيح','This list':'هذه القائمة','Zoom in / out':'تكبير / تصغير','Undo / redo':'تراجع / إعادة','Move the page':'تحريك الصفحة','Go to page':'الانتقال إلى صفحة','First / last page':'الصفحة الأولى / الأخيرة','Page up / down':'الصفحة السابقة / التالية','Next tab':'التبويب التالي','Close tab':'إغلاق التبويب','Rotate page right / left':'تدوير الصفحة يمينًا / يسارًا','Actual size / fit page':'الحجم الفعلي / ملاءمة الصفحة','Previous / next page':'الصفحة السابقة / التالية','Search all open documents':'البحث في جميع المستندات المفتوحة','Space':'مسافة','+drag':'+سحب','Home':'Home','End':'End',
'Password required':'كلمة المرور مطلوبة','This PDF is encrypted. Enter the password to open it.':'هذا الملف مشفّر. أدخل كلمة المرور لفتحه.','Password':'كلمة المرور','Incorrect password':'كلمة المرور غير صحيحة',
'Signature':'التوقيع','Type your name':'اكتب اسمك','Draw or type your signature first':'ارسم توقيعك أو اكتبه أولاً','Saved signatures':'التواقيع المحفوظة','My stamps':'أختامي','Name or company on stamps':'الاسم أو الشركة على الأختام',
'Enter the real length of the line you just drew (a dimension you know on the drawing).':'أدخل الطول الحقيقي للخط الذي رسمته للتو (بُعد معروف في المخطط).','Use this scale for all pages':'استخدام هذا المقياس لكل الصفحات','Set the scale first: draw along a known length':'اضبط المقياس أولاً: ارسم خطاً على طول معروف','Scale not set':'لم يُضبط المقياس','Scale not set yet. Use "Set scale" first.':'لم يُضبط المقياس بعد. استخدم «ضبط المقياس» أولاً.','Scale set. Click two points to measure a length.':'تم ضبط المقياس. انقر نقطتين لقياس طول.','Enter the real length as a number':'أدخل الطول الحقيقي كرقم','Scale is set for this page.':'تم ضبط المقياس لهذه الصفحة.','Count totals:':'إجمالي العدّ:','cm':'سم','mm':'مم','in':'بوصة','ft':'قدم',
'Buy a license':'شراء ترخيص','Company codes need the internet. Ask your IT department for an offline key.':'رموز الشركات تحتاج إلى الإنترنت. اطلب من قسم تقنية المعلومات مفتاحًا يعمل دون اتصال.','Activating…':'جارٍ التفعيل…','All seats of your company license are in use. Ask your administrator to free one.':'كل مقاعد ترخيص شركتك مستخدمة. اطلب من المسؤول تحرير مقعد.','This company code is not valid.':'رمز الشركة هذا غير صالح.','Your company license is not active. Ask your administrator.':'ترخيص شركتك غير نشط. راجع المسؤول.','Could not activate. Check the internet and try again.':'تعذّر التفعيل. تحقق من الإنترنت وحاول مجددًا.','Already have a key or a company code? Paste it here':'لديك مفتاح أو رمز شركة؟ الصقه هنا','Remove license':'إزالة الترخيص','Check for updates':'التحقق من التحديثات','Paste your license key (PDFL-…)':'ألصق مفتاح الترخيص (PDFL-…)','License activated. Thank you!':'تم تفعيل الترخيص. شكراً لك!','This license key is not valid.':'مفتاح الترخيص هذا غير صالح.','This license key has expired.':'انتهت صلاحية مفتاح الترخيص هذا.','Licensing is not configured in this build.':'الترخيص غير مُعدّ في هذا الإصدار.',
'Update now':'حدّث الآن','Update available':'يوجد تحديث جديد','Ready to install':'جاهز للتثبيت','Installing update…':'جارٍ تثبيت التحديث…','The update did not finish':'لم يكتمل التحديث','Try again':'حاول مرة أخرى','Close':'إغلاق','Cancel':'إلغاء','Update cancelled':'تم إلغاء التحديث',
'It takes a minute and keeps your settings, books and markup.':'يستغرق دقيقة ويحافظ على إعداداتك وكتبك وتعليقاتك.','You can keep reading while it downloads.':'يمكنك متابعة القراءة أثناء التنزيل.','Tap Install on the screen Android shows. Rasm opens again with the new version.':'اضغط «تثبيت» في الشاشة التي يعرضها أندرويد، وسيفتح Rasm من جديد بالإصدار الجديد.','Rasm will restart by itself.':'سيُعاد تشغيل Rasm تلقائياً.','OK':'حسناً','Downloading update…':'جارٍ تنزيل التحديث…','Installing. Rasm will restart.':'جارٍ التثبيت. سيُعاد تشغيل Rasm.','The update could not be installed. Try again later.':'تعذّر تثبيت التحديث. حاول لاحقاً.','You have the latest version.':'لديك أحدث إصدار.','Could not check for updates.':'تعذّر التحقق من التحديثات.','You have unsaved markup. Install the update anyway? Rasm will close.':'لديك تعليقات غير محفوظة. هل تريد تثبيت التحديث؟ سيُغلق Rasm.',
'What\'s new in':'الجديد في',
// toasts and messages
'Opening…':'جارٍ الفتح…','Saving…':'جارٍ الحفظ…','Saved':'تم الحفظ','Saved with your markup':'تم الحفظ مع تعليقاتك','Open copy':'فتح النسخة','Save cancelled':'أُلغي الحفظ','Could not save the file':'تعذّر حفظ الملف','Copied':'تم النسخ','No text to copy':'لا يوجد نص للنسخ','Nothing to export':'لا يوجد ما يمكن تصديره','Click on the page to place it':'انقر على الصفحة لوضعه','That image looks empty':'تبدو هذه الصورة فارغة','Could not read that image':'تعذّر قراءة هذه الصورة','Could not draw markup':'تعذّر رسم التعليق','Could not keep markup between sessions (storage full)':'تعذّر حفظ التعليقات بين الجلسات (التخزين ممتلئ)','Storage is full — remove a saved stamp':'التخزين ممتلئ — احذف ختماً محفوظاً','Could not prepare the pages for printing.':'تعذّر تجهيز الصفحات للطباعة.','Export the markup list to a spreadsheet that opens in Excel.':'تصدير قائمة التعليقات إلى جدول بيانات يُفتح في Excel.','CSV spreadsheet':'جدول CSV','ZIP archive':'أرشيف ZIP',
'Copy':'نسخ','Export':'تصدير','All markup':'كل التعليقات','Notes and callouts':'الملاحظات والتعليقات','Shapes and pen':'الأشكال والقلم','Stamps and signatures':'الأختام والتواقيع','Measure and count':'القياس والعدّ','Notes':'الملاحظات','Sort':'ترتيب','Filter':'تصفية',
'REVIEWED':'تمت المراجعة','REVISE & RESUBMIT':'يُعدّل ويُعاد تقديمه',
'Custom stamp text':'نص الختم المخصص','Place custom stamp':'إدراج الختم المخصص','+ Upload stamp image…':'+ رفع صورة ختم…',
'APPROVED AS NOTED':'معتمد مع الملاحظات','APPROVED':'معتمد','REJECTED':'مرفوض','FOR CONSTRUCTION':'للتنفيذ','FOR INFORMATION':'للعلم','DRAFT':'مسودة','VOID':'ملغى','REVISE':'يُعدَّل',
'Scale not set yet':'لم يُضبط المقياس بعد','Move this file to its own window (or drag its tab out)':'نقل هذا الملف إلى نافذة مستقلة (أو اسحب تبويبه إلى الخارج)','Move this file to its own window':'نقل هذا الملف إلى نافذة مستقلة','This file was changed outside Rasm. This tab still shows the version you opened.':'تغيّر هذا الملف خارج رسم. ما زال هذا التبويب يعرض النسخة التي فتحتها.','Move to its own window':'نقل إلى نافذة مستقلة','Save this file on the computer first. Then it can have its own window.':'احفظ هذا الملف على الحاسوب أولًا، ثم يمكن فتحه في نافذة مستقلة.','Colour':'اللون','Changes the selected mark':'يغيّر العلامة المحددة','Size of new marks':'حجم العلامات الجديدة','Size (number) of new marks, or of the selected mark':'الحجم (رقم) للعلامات الجديدة أو للعلامة المحددة','Waiting for your payment… Rasm activates itself when it arrives.':'بانتظار الدفع… سيفعّل Rasm نفسه تلقائياً عند وصوله.','Already have a key? Paste it here (PDFL-…)':'لديك مفتاح؟ الصقه هنا (PDFL-…)','It takes a few seconds and keeps your settings.':'يستغرق ثوانٍ قليلة ولا يؤثر على إعداداتك.','Later':'لاحقاً','Skip this version':'تخطّي هذا الإصدار','Close':'إغلاق','Close (Ctrl+W)':'إغلاق (Ctrl+W)','Open another PDF (Ctrl+O)':'فتح ملف PDF آخر (Ctrl+O)','Open another PDF':'فتح ملف PDF آخر'
};
const ARP=[
 [/^(\d+) pages in this document$/,'$1 صفحة في هذا المستند'],
 [/^(\d+) of (\d+) pages → 1 file$/,'$1 من $2 صفحة ← ملف واحد'],
 [/^(\d+) pages → (\d+) files:$/,'$1 صفحة ← $2 ملفات:'],
 [/^(\d+) files made\.$/,'تم إنشاء $1 ملفات.'],
 [/^Working… file (\d+) of (\d+)$/,'جارٍ العمل… الملف $1 من $2'],
 [/^Getting (.+)…$/,'جارٍ جلب $1…'],
 [/^(?:(\d+) \/ (\d+)\+ · )?Searching… (\d+)%$/,(m,a,b,c)=>(a?a+' / '+b+'+ · ':'')+'جارٍ البحث… '+c+'%'],
 [/^Version build (\d+) is available$/,'الإصدار التجريبي $1 متاح'],
 [/^Version build (\d+)( · .+ MB)?$/,'الإصدار التجريبي $1$2'],
 [/^Version (\d[\d.]*)( · .+ MB)?$/,'الإصدار $1$2'],
 [/^Version ([\d.]+) · build (\d+)$/,'الإصدار $1 · النسخة $2'],
 [/^The update could not be downloaded: (.+)$/,'تعذّر تنزيل التحديث: $1'],
 [/^Could not open the file: (.+)$/,'تعذّر فتح الملف: $1'],
 [/^Error: (.+)$/,(m,a)=>'خطأ: '+(trStr(a)||a)],
 [/^Out of range: (.+) \(document has (\d+) pages\)$/,'خارج النطاق: $1 (المستند فيه $2 صفحة)'],
 [/^Invalid range: (.+)$/,'نطاق غير صالح: $1'],
 [/^✓ (.+)$/,(m,a)=>'✓ '+(trStr(a)||a)],
 [/^Page (\d+) of (\d+)$/,'صفحة $1 من $2'],
 [/^Page (\d+) rotated · Save copy to keep it in a PDF$/,'تم تدوير الصفحة $1 · استخدم «حفظ باسم» لحفظه في ملف PDF'],
 [/^Back to page (\d+)$/,'العودة إلى الصفحة $1'],
 [/^Not started · (\d+) pages$/,'لم تبدأ بعد · $1 صفحة'],
 [/^Page (\d+)$/,'صفحة $1'],
 [/^(\d+) books added to My Library$/,'تمت إضافة $1 كتب إلى مكتبتي'],
 [/^Adding (.+)…$/,'جارٍ إضافة $1…'],
 [/^Reading page (\d+) of (\d+)…$/,'قراءة الصفحة $1 من $2…'],
 [/^Preparing page (\d+) of (\d+)…$/,'تجهيز الصفحة $1 من $2…'],
 [/^Adding image (\d+) of (\d+)…$/,'إضافة الصورة $1 من $2…'],
 [/^Working… page (\d+) of (\d+)$/,'جارٍ العمل… الصفحة $1 من $2'],
 [/^Working… repairing (.+)$/,'جارٍ العمل… إصلاح $1'],
 [/^(\d+) files merged\.$/,'تم دمج $1 ملفات.'],
 [/^(\d+) pages extracted\.$/,'تم استخراج $1 صفحات.'],
 [/^(\d+) images? turned into a PDF\.$/,'تم تحويل $1 صور إلى ملف PDF.'],
 [/^(\d+) pictures? saved in a ZIP file\.$/,'تم حفظ $1 صور في ملف ZIP.'],
 [/^(\d+) pages? updated\.$/,'تم تحديث $1 صفحات.'],
 [/^(\d+) pages? rotated\.$/,'تم تدوير $1 صفحات.'],
 [/^(\d+) pages? deleted\.$/,'تم حذف $1 صفحات.'],
 [/^Read (\d+) pages?, (\d+) words found\.$/,'تمت قراءة $1 صفحات، وعُثر على $2 كلمة.'],
 [/^(\d+) pages already had text\.$/,'$1 صفحات تحتوي نصاً أصلاً.'],
 [/^Press Ctrl\+F to search, or select text with the mouse\.$/,'اضغط Ctrl+F للبحث أو حدّد النص بالفأرة.'],
 [/^The copy has (\d+) searchable words \(English letters and numbers\)\.$/,'تحتوي النسخة على $1 كلمة قابلة للبحث (أحرف إنجليزية وأرقام).'],
 [/^(.+) had an unusual structure, so (its pages were|those pages were) rebuilt as images \(text in them is no longer selectable\)\.$/,'$1 ذو بنية غير معتادة، لذا أُعيد بناء صفحاته كصور (لم يعد النص فيها قابلاً للتحديد).'],
 [/^Nothing to read\. Every page already has searchable text\.$/,'لا شيء للقراءة. كل الصفحات تحتوي نصاً قابلاً للبحث.'],
 [/^Reads the scanned pages of "(.+)" so you can search them \(Ctrl\+F\) and copy text\. It runs on your computer; nothing is uploaded\.$/,'يقرأ الصفحات الممسوحة ضوئياً في «$1» لتبحث فيها (Ctrl+F) وتنسخ النص. يعمل على جهازك ولا يُرفع أي شيء.'],
 [/^Invalid range: (.+)$/,'نطاق غير صالح: $1'],
 [/^Out of range: (.+)$/,'خارج النطاق: $1'],
 [/^Could not open this PDF: (.+)$/,'تعذّر فتح ملف PDF هذا: $1'],
 [/^Could not read (.+)$/,'تعذّرت قراءة $1'],
 [/^Could not rotate: (.+)$/,'تعذّر التدوير: $1'],
 [/^Could not save: (.+)$/,'تعذّر الحفظ: $1'],
 [/^Could not share: (.+)$/,'تعذّرت المشاركة: $1'],
 [/^Exported (\d+) items?$/,'تم تصدير $1 عناصر'],
 [/^Copied (\d+) items$/,'تم نسخ $1 عناصر'],
 [/^Version ([\d.]+) is available\.?$/,'الإصدار $1 متاح'],
 [/^Version ([\d.]+)$/,'الإصدار $1'],
 [/^Trial · (\d+) days? left$/,(m,d)=>'تجربة · متبقٍ '+d+(d==1?' يوم':' أيام')],
 [/^(\d+) days? left in your free trial\. Pay once and Rasm activates itself\. No key to type\.$/,'متبقٍ $1 أيام في تجربتك المجانية. ادفع مرة واحدة ويفعّل Rasm نفسه تلقائياً دون إدخال مفتاح.'],
 [/^Your (\d+)-day free trial has ended\. Buy a license: Rasm activates itself after payment\.$/,'انتهت تجربتك المجانية ($1 يوماً). اشترِ ترخيصاً وسيفعّل Rasm نفسه بعد الدفع.'],
 [/^Licensed to (.+) · (valid until .+|lifetime license)\.$/,(m,e,v)=>'مرخّص لـ '+e+' · '+(/^valid until/.test(v)?'صالح حتى'+v.slice(11):'ترخيص دائم')+'.'],
 [/^Your license expired on (.+)\. Renew it, then paste the new key below\.$/,'انتهى ترخيصك في $1. جدّده ثم ألصق المفتاح الجديد أدناه.'],
 [/^(.+) · Save to keep it in the PDF( \(without its bookmarks\))?$/,(_,a,b)=>{const L={'Page moved':'تم نقل الصفحة','Blank page added':'تمت إضافة صفحة فارغة','Pages inserted':'تم إدراج الصفحات','Pages cropped':'تم قص الصفحات'};let m;const t=L[a]||((m=a.match(/^Page (\d+) (rotated|deleted|cropped)$/))?({rotated:'تم تدوير الصفحة ',deleted:'تم حذف الصفحة ',cropped:'تم قص الصفحة '})[m[2]]+m[1]:a);return t+' · احفظ الملف للاحتفاظ بالتغيير'+(b?' (بدون الإشارات المرجعية)':'')}],
 [/^p\. (\d+)$/,'ص $1'],
 [/^(\d+) \/ (\d+)$/,'$1 / $2'],
 [/^(\d+) markups?$/,'$1 تعليقات'],
];
let LANG='en';const trMap=new Map(),trEl=new Set();let trObs=null;
function trStr(str){const t=String(str).trim();if(!t)return null;let r=AR[t];
  if(r==null){for(const[re,fn]of ARP){const m=t.match(re);if(m){r=typeof fn==='function'?fn(...m):t.replace(re,fn);break}}}
  return r==null?null:String(str).replace(t,()=>r)}
const trSkip=n=>{const e=n.nodeType===3?n.parentElement:n;return!e||!!e.closest('#viewer,script,style,textarea,.tx,[data-keep]')};
function trText(n){if(LANG!=='ar'||trSkip(n))return;const o=trMap.get(n);if(o&&n.data===o.ar)return;const r=trStr(n.data);if(r!=null&&r!==n.data){trMap.set(n,{en:n.data,ar:r});n.data=r}}
function trAttrs(e){if(LANG!=='ar'||e.nodeType!==1||trSkip(e))return;for(const a of['title','placeholder','aria-label']){const v=e.getAttribute&&e.getAttribute(a);if(!v)continue;const o=e.__en&&e.__en[a];if(o&&v===o.ar)continue;const r=trStr(v);if(r!=null&&r!==v){(e.__en=e.__en||{})[a]={en:v,ar:r};e.setAttribute(a,r);trEl.add(e)}}}
function trTree(root){if(LANG!=='ar')return;if(root.nodeType===3){trText(root);return}if(root.nodeType!==1||trSkip(root))return;trAttrs(root);
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);let n;while(n=w.nextNode()){if(n.nodeType===3)trText(n);else if(n.nodeType===1){if(n.id==='viewer'){w.nextSibling();continue}trAttrs(n)}}}
function applyLang(l){
  LANG=l==='ar'?'ar':'en';try{localStorage.pl_lang=LANG}catch(e){}
  document.documentElement.lang=LANG;document.documentElement.dir=LANG==='ar'?'rtl':'ltr';
  if(LANG==='ar'){trTree(document.body);if(!trObs){trObs=new MutationObserver(ms=>{for(const m of ms){if(m.type==='childList')m.addedNodes.forEach(trTree);else if(m.type==='characterData')trText(m.target);else if(m.type==='attributes')trAttrs(m.target)}});trObs.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['title','placeholder']})}}
  else{if(trObs){trObs.disconnect();trObs=null}trMap.forEach((o,n)=>{if(n.isConnected&&n.data===o.ar)n.data=o.en});trMap.clear();trEl.forEach(e=>{for(const a in e.__en||{})if(e.getAttribute(a)===e.__en[a].ar)e.setAttribute(a,e.__en[a].en);e.__en=null});trEl.clear()}
  setTimeout(()=>{try{relayout();showActiveTab()}catch(e){}},50)}
try{applyLang(localStorage.pl_lang||((navigator.language||'').toLowerCase().startsWith('ar')?'ar':'en'))}catch(e){}

