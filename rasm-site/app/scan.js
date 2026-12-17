/* Scan to PDF: take pictures of paper pages with the camera (or pick photos), find the edges of
   the page, straighten it, clean it up like a scanner would, and save all the pages as one PDF.
   Everything runs on this device; nothing is uploaded.

   Flow: camera → (shutter) → page view: the cleaned page, with Crop, Rotate and the look
   (Original, Enhanced, Gray, Black & white) → Keep → back to the camera for the next page.
   "Done" shows all pages (reorder, delete, tap to change one) and saves the PDF.

   The camera is getUserMedia; on Android the app asks for the camera permission the first time
   (scripts/android-setup.mjs declares it). Without a camera, "Photos" still works. */
(()=>{
'use strict';
const SRC_MAX=3000,OUT_MAX=2400,A4=[595.28,841.89];
const LOOKS=[['color','Original'],['enh','Enhanced'],['gray','Gray'],['bw','Black & white']];
/* gen: the scan session (a Discard starts a new one, so work still running for the old one drops
   its result); cam: the camera request (closing or leaving the camera makes a late answer from
   getUserMedia stop its tracks instead of showing them) */
const S={pages:[],stream:null,live:0,edit:null,look:'enh',busy:false,gen:0,cam:0,camWait:-1};
try{const l=localStorage.scan_look;if(LOOKS.some(x=>x[0]===l))S.look=l}catch(e){}

/* ---------- strings in Arabic (the page translates them as they appear) ---------- */
try{const add={'Scan to PDF':'مسح ضوئي إلى PDF','Use the camera to scan paper':'امسح الأوراق بالكاميرا','Scan':'مسح','Photos':'الصور','Done':'تم','Retake':'إعادة','Crop':'قص','Rotate':'تدوير','Keep':'حفظ الصفحة','Original':'الأصلي','Enhanced':'محسّن','Gray':'رمادي','Black & white':'أبيض وأسود','Add pages':'إضافة صفحات','Save PDF':'حفظ PDF','Delete':'حذف','Close':'إغلاق','Cancel':'إلغاء','Flash':'الفلاش','Drag the corners to the edges of the page':'اسحب الزوايا إلى حواف الصفحة','Reset':'إعادة ضبط','Whole picture':'الصورة كاملة','Apply':'تطبيق','No pages yet':'لا توجد صفحات بعد','Take a picture of a page, or pick photos.':'التقط صورة لصفحة، أو اختر صوراً.','Working…':'جارٍ العمل…','Starting the camera…':'جارٍ تشغيل الكاميرا…','Hold the phone over the page. Rasm finds the edges for you.':'وجّه الهاتف نحو الصفحة. يجد رسم الحواف تلقائياً.','Point the camera at the page.':'وجّه الكاميرا نحو الصفحة.','Camera is not available. You can still pick photos of your pages.':'الكاميرا غير متاحة. يمكنك اختيار صور صفحاتك بدلاً منها.','Camera permission was not given. Allow the camera for Rasm in your phone settings, or pick photos.':'لم يُمنح إذن الكاميرا. اسمح لرسم باستخدام الكاميرا من إعدادات الهاتف، أو اختر صوراً.','Discard the scanned pages?':'تجاهل الصفحات الممسوحة؟','Discard':'تجاهل','Keep scanning':'متابعة المسح','Move earlier':'نقل للأمام','Saved':'تم الحفظ'};for(const k in add)if(!(k in AR))AR[k]=add[k];
  ARP.push([/^(\d+) pages?$/,(m,n)=>n==1?'صفحة واحدة':n==2?'صفحتان':n+' صفحات'],[/^Page (\d+) of (\d+)$/,'الصفحة $1 من $2'],[/^Could not read (\d+) photos?\.$/,'تعذّرت قراءة $1 صور.']);
  /* the home screen was translated before these strings were added */
  if(LANG==='ar')trTree(document.body)}catch(e){}

const el=(h)=>{const t=document.createElement('template');t.innerHTML=h.trim();return t.content.firstChild};
const ic=p=>'<svg class="ic" viewBox="0 0 24 24">'+p+'</svg>';
const I={x:'<path d="M6 6l12 12M18 6 6 18"/>',img:'<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="m4 15 4-4 5 5 3-3 4 4"/>',crop:'<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',rot:'<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',ok:'<path d="m5 12 5 5L20 7"/>',back:'<path d="m15 18-6-6 6-6"/>',flash:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',del:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',up:'<path d="M12 19V5M5 12l7-7 7 7"/>',plus:'<path d="M12 5v14M5 12h14"/>'};

let D,$s;
function build(){
  if(D)return;
  D=el(`<dialog id="scan" aria-label="Scan to PDF">
  <section class="sc-cam">
    <div class="sc-vid"><video playsinline muted autoplay></video><svg class="sc-q" preserveAspectRatio="none"><polygon/></svg></div>
    <div class="sc-top"><button class="sc-ib" data-a="close" title="Close" aria-label="Close">${ic(I.x)}</button><b>Scan to PDF</b><button class="sc-ib" data-a="torch" title="Flash" aria-label="Flash" hidden>${ic(I.flash)}</button></div>
    <p class="sc-note"></p>
    <div class="sc-bar"><label class="sc-tb" title="Photos">${ic(I.img)}<span>Photos</span><input type="file" accept="image/*" multiple hidden></label>
      <button class="sc-shut" data-a="shot" title="Scan" aria-label="Scan"><i></i></button>
      <button class="sc-tb sc-done" data-a="list" disabled><span class="sc-th"></span><span class="sc-n">Done</span></button></div>
  </section>
  <section class="sc-edit" hidden>
    <div class="sc-top"><button class="sc-ib" data-a="ecancel" title="Retake" aria-label="Retake">${ic(I.back)}</button><b class="sc-et"></b><span></span></div>
    <div class="sc-stage"><canvas></canvas><div class="sc-crop" hidden><svg><polygon/><g></g></svg></div><div class="sc-wait" hidden>Working…</div></div>
    <p class="sc-hint" hidden>Drag the corners to the edges of the page</p>
    <div class="sc-looks"></div>
    <div class="sc-bar sc-ebar">
      <button class="sc-tb" data-a="retake">${ic(I.x)}<span>Retake</span></button>
      <button class="sc-tb" data-a="crop">${ic(I.crop)}<span>Crop</span></button>
      <button class="sc-tb" data-a="rot">${ic(I.rot)}<span>Rotate</span></button>
      <button class="sc-tb sc-keep" data-a="keep">${ic(I.ok)}<span>Keep</span></button>
    </div>
    <div class="sc-bar sc-cbar" hidden>
      <button class="sc-tb" data-a="cfull">${ic(I.img)}<span>Whole picture</span></button>
      <button class="sc-tb" data-a="cauto">${ic(I.crop)}<span>Reset</span></button>
      <button class="sc-tb sc-keep" data-a="capply">${ic(I.ok)}<span>Apply</span></button>
    </div>
  </section>
  <section class="sc-list" hidden>
    <div class="sc-top"><button class="sc-ib" data-a="more" title="Add pages" aria-label="Add pages">${ic(I.back)}</button><b class="sc-lt"></b><span></span></div>
    <div class="sc-grid"></div>
    <p class="sc-err" role="alert"></p>
    <div class="sc-bar"><button class="sc-tb" data-a="more">${ic(I.plus)}<span>Add pages</span></button><button class="pri sc-save" data-a="save">Save PDF</button></div>
  </section>
</dialog>`);
  document.body.appendChild(D);
  $s=q=>D.querySelector(q);
  $s('.sc-looks').innerHTML=LOOKS.map(([k,n])=>'<button data-look="'+k+'">'+n+'</button>').join('');
  D.addEventListener('click',onClick);
  D.addEventListener('cancel',e=>{e.preventDefault();back()});
  /* the close event comes a moment after close(): by then the scanner may be open again (a quick
     reopen), and its new camera must not be stopped */
  D.addEventListener('close',()=>{if(!D.open)stopCam()});
  $s('.sc-cam input').onchange=e=>{const fl=[...e.target.files];e.target.value='';addPhotos(fl)};
  $s('.sc-grid').onclick=onGrid;
  cropUI();
}

/* ---------- open, close, and the Android back button ---------- */
async function open(){
  if(typeof roBlock==='function'&&roBlock())return;
  build();show('cam');if(!D.open)D.showModal();startCam();updDone()}
function close(force){
  if(!force&&S.pages.length){ask('Discard the scanned pages?','Discard','Keep scanning').then(y=>{if(y){clear();shut()}});return}
  clear();shut()}
/* the camera is released at once, not when the close event arrives */
function shut(){if(D.open)D.close();stopCam()}
function clear(){S.gen++;S.pages.forEach(p=>URL.revokeObjectURL(p.url));S.pages=[];S.edit=null;updDone()}
/* back: crop → page view → camera (or the list it came from) → close */
function back(){
  if(!D||!D.open)return false;
  if(S.saving)return true; /* the PDF is being written: it finishes, then the scanner closes */
  if($s('.sc-ask'))return($s('.sc-ask').remove(),true);
  if(!$s('.sc-edit').hidden){if(!$s('.sc-crop').hidden&&S.edit&&S.edit.warp)cropDone(false);else leaveEdit();return true}
  if(!$s('.sc-list').hidden){show('cam');startCam();return true}
  close();return true}
window.scanOpen=open;window.scanBack=back;
function show(v){for(const k of['cam','edit','list'])$s('.sc-'+k).hidden=k!==v;if(v!=='cam')stopCam()}
function ask(text,yes,no){return new Promise(ok=>{
  const a=el('<div class="sc-ask" role="alertdialog"><div><p></p><div class="sc-ab"><button data-n></button><button class="pri" data-y></button></div></div></div>');
  a.querySelector('p').textContent=text;a.querySelector('[data-y]').textContent=yes;a.querySelector('[data-n]').textContent=no;
  a.onclick=e=>{const y=e.target.closest('[data-y]'),n=e.target.closest('[data-n]');if(y||n||e.target===a){a.remove();ok(!!y)}};D.appendChild(a)})}

function onClick(e){
  const lk=e.target.closest('[data-look]');if(lk){setLook(lk.dataset.look);return}
  const b=e.target.closest('[data-a]');if(!b||b.disabled)return;
  /* X works while photos are being read (as Esc does); everything else waits */
  if(S.busy&&!(b.dataset.a==='close'&&!S.saving))return;
  ({close:()=>close(),torch,shot,list:()=>{show('list');renderList()},
    ecancel:()=>back(),retake:()=>{if(S.edit&&S.edit.idx!=null)delPage(S.edit.idx);else leaveEdit()},crop:cropStart,rot:()=>{if(!S.edit)return;S.edit.rot=(S.edit.rot+1)%4;paintEdit()},keep,
    cfull:()=>{S.edit.q=fullQuad(S.edit.src);cropPaint()},cauto:()=>{S.edit.q=S.edit.auto.map(p=>p.slice());cropPaint()},capply:()=>cropDone(true),
    more:()=>{show('cam');startCam()},save})[b.dataset.a]?.()}

/* ---------- camera ---------- */
const note=t=>{const n=$s('.sc-note');n.textContent=t||'';n.hidden=!t};
async function startCam(){
  /* never asks for the camera once the scanner is closed, and asks once at a time */
  if(!D||!D.open||$s('.sc-cam').hidden||S.stream||S.camWait===S.cam)return;
  const v=$s('video');$s('.sc-shut').disabled=true;if(!S.pages.length)note('Starting the camera…');
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){note('Camera is not available. You can still pick photos of your pages.');$s('.sc-shut').disabled=true;return}
  const gen=S.cam;S.camWait=gen;
  try{
    const st=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:4096},height:{ideal:3072}}});
    if(S.camWait===gen)S.camWait=-1;
    if(gen!==S.cam||!D.open||$s('.sc-cam').hidden||S.stream){st.getTracks().forEach(t=>t.stop());return}
    S.stream=st;v.srcObject=st;try{await v.play()}catch(e){}
    const tr=st.getVideoTracks()[0],cap=tr.getCapabilities?tr.getCapabilities():{};
    if(cap.focusMode&&cap.focusMode.includes('continuous'))tr.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
    $s('[data-a=torch]').hidden=!cap.torch;$s('[data-a=torch]').classList.remove('on');
    $s('.sc-shut').disabled=false;note(S.pages.length?'':'Hold the phone over the page. Rasm finds the edges for you.');
    live();
  }catch(e){
    if(S.camWait===gen)S.camWait=-1;
    if(gen!==S.cam)return;
    const denied=e&&(e.name==='NotAllowedError'||e.name==='SecurityError');
    note(denied?'Camera permission was not given. Allow the camera for Rasm in your phone settings, or pick photos.':'Camera is not available. You can still pick photos of your pages.');
    $s('.sc-shut').disabled=true}}
function stopCam(){S.cam++;S.camWait=-1;clearTimeout(S.live);S.live=0;if(S.stream){S.stream.getTracks().forEach(t=>t.stop());S.stream=null}if(D){const v=$s('video');v.srcObject=null;$s('.sc-q polygon').setAttribute('points','')}}
function torch(){if(!S.stream)return;const tr=S.stream.getVideoTracks()[0],b=$s('[data-a=torch]'),on=!b.classList.contains('on');
  tr.applyConstraints({advanced:[{torch:on}]}).then(()=>b.classList.toggle('on',on)).catch(()=>{})}
/* outline of the page over the camera picture, a few times a second */
const small=document.createElement('canvas');
function live(){
  clearTimeout(S.live);if(!S.stream)return;
  const v=$s('video');
  if(v.videoWidth){
    const q=detect(v,v.videoWidth,v.videoHeight),poly=$s('.sc-q polygon'),svg=$s('.sc-q');
    /* the video is shown with object-fit: contain; map frame pixels to the box */
    const bw=svg.clientWidth,bh=svg.clientHeight,k=Math.min(bw/v.videoWidth,bh/v.videoHeight),ox=(bw-v.videoWidth*k)/2,oy=(bh-v.videoHeight*k)/2;
    svg.setAttribute('viewBox','0 0 '+bw+' '+bh);
    poly.setAttribute('points',q?q.map(p=>(ox+p[0]*k).toFixed(1)+','+(oy+p[1]*k).toFixed(1)).join(' '):'');
  }
  S.live=setTimeout(live,250)}
async function shot(){
  const v=$s('video');if(!S.stream||!v.videoWidth)return;
  const k=Math.min(1,SRC_MAX/Math.max(v.videoWidth,v.videoHeight)),c=document.createElement('canvas');
  c.width=Math.round(v.videoWidth*k);c.height=Math.round(v.videoHeight*k);c.getContext('2d').drawImage(v,0,0,c.width,c.height);
  D.classList.add('flash');setTimeout(()=>D.classList.remove('flash'),180);
  await editNew(c)}

/* ---------- photos from the gallery: added straight away with their edges found ---------- */
async function addPhotos(fl){
  fl=fl.filter(f=>/^image\//.test(f.type)||/\.(jpe?g|png|webp|bmp|gif|heic)$/i.test(f.name));if(!fl.length)return;
  const gen=S.gen,cur=()=>gen===S.gen&&D.open;
  if(fl.length===1){try{const src=await loadImg(fl[0]);if(cur())await editNew(src)}catch(e){if(cur())note('Could not read 1 photo.')}return}
  S.busy=true;let bad=0;
  try{for(let i=0;i<fl.length;i++){if(!cur())return;note('Page '+(i+1)+' of '+fl.length);
    try{const src=await loadImg(fl[i]),q=detect(src,src.width,src.height)||fullQuad(src);if(!cur())return;await addPage({src,q,auto:q,rot:0,look:S.look},null,gen)}catch(e){bad++}}}
  finally{S.busy=false}
  if(!cur())return;
  note(bad?'Could not read '+bad+(bad===1?' photo.':' photos.'):'');
  if(S.pages.length){show('list');renderList()}}
async function loadImg(f){
  let bmp;try{bmp=await createImageBitmap(f,{imageOrientation:'from-image'})}catch(e){bmp=await createImageBitmap(f)}
  const k=Math.min(1,SRC_MAX/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(bmp.width*k));c.height=Math.max(1,Math.round(bmp.height*k));c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);if(bmp.close)bmp.close();return c}

/* ---------- the page view ---------- */
async function editNew(src){
  const q=detect(src,src.width,src.height);
  S.edit={idx:null,src,q:q||fullQuad(src),auto:q||insetQuad(src),rot:0,look:S.look};
  show('edit');await process();}
async function editPage(i){
  const p=S.pages[i];S.busy=true;
  try{const bmp=await createImageBitmap(p.src),c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;c.getContext('2d').drawImage(bmp,0,0);if(bmp.close)bmp.close();
    S.edit={idx:i,src:c,q:p.q.map(x=>x.slice()),auto:p.auto,rot:p.rot,look:p.look}}finally{S.busy=false}
  show('edit');await process()}
function leaveEdit(){const from=S.edit&&S.edit.idx!=null;S.edit=null;if(from){show('list');renderList()}else{show('cam');startCam()}}
const wait=on=>{$s('.sc-wait').hidden=!on;S.busy=on};
const frame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
/* straighten (crop) then apply the look; the straightened picture is kept so a new look is quick */
async function process(){
  const e=S.edit;wait(true);await frame();
  try{e.warp=warp(e.src,e.q,OUT_MAX);e.out=applyLook(e.warp,e.look)}finally{wait(false)}
  $s('.sc-et').textContent=e.idx!=null?'Page '+(e.idx+1)+' of '+S.pages.length:'Page '+(S.pages.length+1)+' of '+(S.pages.length+1);
  $s('[data-a=retake]').innerHTML=ic(e.idx!=null?I.del:I.x)+'<span>'+(e.idx!=null?'Delete':'Retake')+'</span>';
  paintEdit()}
async function setLook(k){
  const e=S.edit;if(!e||S.busy||!e.warp)return;e.look=k;S.look=k;try{localStorage.scan_look=k}catch(x){}
  wait(true);await frame();try{e.out=applyLook(e.warp,k)}finally{wait(false)}paintEdit()}
function paintEdit(){
  const e=S.edit;if(!e||!e.out)return;
  D.querySelectorAll('[data-look]').forEach(b=>b.classList.toggle('on',b.dataset.look===e.look));
  const r=rotated(e.out,e.rot),c=$s('.sc-stage canvas'),st=$s('.sc-stage');
  const k=Math.min(1,(st.clientWidth-24)/r.width,(st.clientHeight-24)/r.height),dpr=devicePixelRatio||1;
  c.width=Math.max(1,Math.round(r.width*k*dpr));c.height=Math.max(1,Math.round(r.height*k*dpr));c.style.width=Math.round(r.width*k)+'px';c.style.height=Math.round(r.height*k)+'px';
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(r,0,0,c.width,c.height)}
async function keep(){
  const e=S.edit;if(!e||!e.out)return;const gen=S.gen;wait(true);await frame();
  try{await addPage(e,e.idx,gen)}finally{wait(false)}
  if(gen!==S.gen||S.edit!==e||!D.open)return;
  const from=e.idx!=null;S.edit=null;
  if(from){show('list');renderList()}else{show('cam');startCam();updDone();note('')}}
async function addPage(e,idx,gen=S.gen){
  const out=e.out||applyLook(warp(e.src,e.q,OUT_MAX),e.look),r=rotated(out,e.rot);
  const blob=await toJpeg(r,e.look==='bw'?.8:.85),src=e.idx!=null&&S.pages[e.idx]?S.pages[e.idx].src:await toJpeg(e.src,.9);
  /* discarded meanwhile: the page belongs to a scan that no longer exists */
  if(gen!==S.gen)return;
  const p={src,q:e.q,auto:e.auto,rot:e.rot,look:e.look,out:blob,url:URL.createObjectURL(blob),w:r.width,h:r.height};
  if(idx!=null&&S.pages[idx]){URL.revokeObjectURL(S.pages[idx].url);S.pages[idx]=p}else S.pages.push(p);updDone()}
function delPage(i){const p=S.pages.splice(i,1)[0];if(p)URL.revokeObjectURL(p.url);S.edit=null;updDone();if(S.pages.length){show('list');renderList()}else{show('cam');startCam()}}
function updDone(){if(!D)return;const n=S.pages.length,b=$s('.sc-done');b.disabled=!n;$s('.sc-n').textContent=n?n+(n===1?' page':' pages'):'Done';
  $s('.sc-th').style.backgroundImage=n?'url("'+S.pages[n-1].url+'")':'';b.classList.toggle('has',!!n)}

/* ---------- crop: drag the four corners ---------- */
function cropStart(){
  const e=S.edit;if(!e)return;
  $s('.sc-crop').hidden=false;$s('.sc-hint').hidden=false;$s('.sc-looks').hidden=true;$s('.sc-ebar').hidden=true;$s('.sc-cbar').hidden=false;
  e.q0=e.q.map(p=>p.slice());
  const c=$s('.sc-stage canvas'),st=$s('.sc-stage'),k=Math.min((st.clientWidth-40)/e.src.width,(st.clientHeight-40)/e.src.height),dpr=devicePixelRatio||1;
  c.width=Math.round(e.src.width*k*dpr);c.height=Math.round(e.src.height*k*dpr);c.style.width=Math.round(e.src.width*k)+'px';c.style.height=Math.round(e.src.height*k)+'px';
  c.getContext('2d').drawImage(e.src,0,0,c.width,c.height);e.ck=k;cropPaint()}
function cropPaint(){
  const e=S.edit,c=$s('.sc-stage canvas'),svg=$s('.sc-crop svg'),st=$s('.sc-stage').getBoundingClientRect(),r=c.getBoundingClientRect();
  svg.setAttribute('viewBox','0 0 '+st.width+' '+st.height);
  const pts=e.q.map(p=>[r.left-st.left+p[0]*e.ck,r.top-st.top+p[1]*e.ck]);
  svg.querySelector('polygon').setAttribute('points',pts.map(p=>p.join(',')).join(' '));
  svg.querySelector('g').innerHTML=pts.map((p,i)=>'<circle data-i="'+i+'" cx="'+p[0]+'" cy="'+p[1]+'" r="14"/>').join('')}
function cropUI(){
  const svg=$s('.sc-crop');let drag=null;
  svg.addEventListener('pointerdown',ev=>{
    const e=S.edit;if(!e)return;const st=$s('.sc-stage').getBoundingClientRect(),r=$s('.sc-stage canvas').getBoundingClientRect();
    const mx=(ev.clientX-r.left)/e.ck,my=(ev.clientY-r.top)/e.ck;
    /* the nearest corner within reach of a finger */
    let best=-1,bd=1e9;e.q.forEach((p,i)=>{const d=Math.hypot(p[0]-mx,p[1]-my)*e.ck;if(d<bd){bd=d;best=i}});
    if(bd>48)return;drag={i:best,dx:e.q[best][0]-mx,dy:e.q[best][1]-my};svg.setPointerCapture(ev.pointerId);ev.preventDefault();void st});
  svg.addEventListener('pointermove',ev=>{if(!drag)return;const e=S.edit,r=$s('.sc-stage canvas').getBoundingClientRect();
    e.q[drag.i]=[Math.max(0,Math.min(e.src.width,(ev.clientX-r.left)/e.ck+drag.dx)),Math.max(0,Math.min(e.src.height,(ev.clientY-r.top)/e.ck+drag.dy))];cropPaint()});
  const up=()=>{drag=null};svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up)}
async function cropDone(apply){
  const e=S.edit;$s('.sc-crop').hidden=true;$s('.sc-hint').hidden=true;$s('.sc-looks').hidden=false;$s('.sc-ebar').hidden=false;$s('.sc-cbar').hidden=true;
  if(!apply){e.q=e.q0;paintEdit();return}
  e.q=order(e.q);await process()}
addEventListener('resize',()=>{if(!D||!D.open||!S.edit)return;if(!$s('.sc-crop').hidden)cropStart();else paintEdit()});

/* ---------- all pages ---------- */
function renderList(){
  const n=S.pages.length;$s('.sc-lt').textContent=n+(n===1?' page':' pages');
  $s('.sc-save').disabled=!n;
  $s('.sc-grid').innerHTML=n?S.pages.map((p,i)=>'<figure data-i="'+i+'"><button class="sc-pg" data-pg="'+i+'"><img alt="" src="'+p.url+'"></button><figcaption><bdi>'+(i+1)+'</bdi>'+
    (i?'<button class="sc-up" data-up="'+i+'" title="Move earlier" aria-label="Move earlier">'+ic(I.back)+'</button>':'')+'<button data-del="'+i+'" title="Delete" aria-label="Delete">'+ic(I.del)+'</button></figcaption></figure>').join('')
    :'<p class="sc-empty"><b>No pages yet</b><br>Take a picture of a page, or pick photos.</p>'}
function onGrid(ev){
  const t=ev.target.closest('[data-pg],[data-up],[data-del]');if(!t||S.busy)return;
  if(t.dataset.pg!=null)editPage(+t.dataset.pg);
  else if(t.dataset.up!=null){const i=+t.dataset.up;[S.pages[i-1],S.pages[i]]=[S.pages[i],S.pages[i-1]];renderList();updDone()}
  else{const p=S.pages.splice(+t.dataset.del,1)[0];URL.revokeObjectURL(p.url);renderList();updDone()}}
async function save(){
  if(!S.pages.length||S.busy)return;
  if(typeof usesLeft==='function'&&usesLeft()<=0)return;
  const b=$s('.sc-save');b.disabled=true;$s('.sc-err').textContent='';b.textContent='Working…';S.busy=true;S.saving=true;
  try{
    const out=await PDFLib.PDFDocument.create();
    for(const p of S.pages){
      const im=await out.embedJpg(new Uint8Array(await p.out.arrayBuffer()));
      const land=p.w>p.h,[PW,PH]=land?[A4[1],A4[0]]:A4,ar=p.h/p.w;
      /* close to A4: an A4 page with the scan fitted in it; otherwise A4 wide, as tall as the scan */
      if(Math.abs(ar/(PH/PW)-1)<.08){const k=Math.min(PW/p.w,PH/p.h),w=p.w*k,h=p.h*k;out.addPage([PW,PH]).drawImage(im,{x:(PW-w)/2,y:(PH-h)/2,width:w,height:h})}
      else{const w=land?A4[1]:A4[0],h=w*ar;out.addPage([w,h]).drawImage(im,{x:0,y:0,width:w,height:h})}}
    const d=new Date(),z=n=>String(n).padStart(2,'0'),name='Scan '+d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+' '+z(d.getHours())+'.'+z(d.getMinutes())+'.pdf';
    const r=await window.save(await out.save({useObjectStreams:true}),name);
    if(typeof useOne==='function')useOne();
    close(true);
    if(typeof openSaved==='function')openSaved(r);
    /* Android: offer to send the new PDF straight to another app */
    if(typeof ANDROID!=='undefined'&&ANDROID&&typeof shareDoc==='function')setTimeout(()=>toast('Saved',12000,{label:'Share',fn:shareDoc}),1500);
  }catch(e){if(!/cancel/i.test(String(e&&e.message||e)))$s('.sc-err').textContent='Could not save: '+(typeof errMsg==='function'?errMsg(e):String(e))}
  finally{S.busy=false;S.saving=false;b.disabled=!S.pages.length;b.textContent='Save PDF'}}

/* ---------- finding the page in a picture ----------
   On a small copy: brightness minus colour (paper is light and plain), smoothed, split in two with
   Otsu's threshold; the biggest light area is the page, and its corners are the points furthest
   towards each corner of the picture. Returns null when nothing page-like is found. */
function detect(img,w0,h0){
  const k=200/Math.max(w0,h0),w=Math.max(8,Math.round(w0*k)),h=Math.max(8,Math.round(h0*k));
  small.width=w;small.height=h;const x=small.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data,N=w*h;let g=new Float32Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){const r=d[j],gg=d[j+1],b=d[j+2],mx=Math.max(r,gg,b),mn=Math.min(r,gg,b);g[i]=.299*r+.587*gg+.114*b-.7*(mx-mn)}
  g=blur(blur(g,w,h),w,h);
  const hist=new Float64Array(256);for(let i=0;i<N;i++)hist[Math.max(0,Math.min(255,g[i]|0))]++;
  let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];let sb=0,wb=0,best=0,t=128;
  for(let i=0;i<256;i++){wb+=hist[i];if(!wb)continue;const wf=N-wb;if(!wf)break;sb+=i*hist[i];const mb=sb/wb,mf=(sum-sb)/wf,v=wb*wf*(mb-mf)*(mb-mf);if(v>best){best=v;t=i}}
  const lab=new Int32Array(N),st=new Int32Array(N);let bestN=0,bestL=0,L=0;
  for(let s=0;s<N;s++){if(lab[s]||g[s]<=t)continue;L++;let n=0,sp=0;st[sp++]=s;lab[s]=L;
    while(sp){const p=st[--sp];n++;const px=p%w;
      if(px>0&&!lab[p-1]&&g[p-1]>t){lab[p-1]=L;st[sp++]=p-1}
      if(px<w-1&&!lab[p+1]&&g[p+1]>t){lab[p+1]=L;st[sp++]=p+1}
      if(p>=w&&!lab[p-w]&&g[p-w]>t){lab[p-w]=L;st[sp++]=p-w}
      if(p<N-w&&!lab[p+w]&&g[p+w]>t){lab[p+w]=L;st[sp++]=p+w}}
    if(n>bestN){bestN=n;bestL=L}}
  if(bestN<N*.12||bestN>N*.97)return null;
  let tl=[0,0,1e9],tr=[0,0,-1e9],br=[0,0,-1e9],bl=[0,0,1e9];
  for(let p=0;p<N;p++){if(lab[p]!==bestL)continue;const px=p%w,py=(p/w)|0,s=px+py,df=px-py;
    if(s<tl[2])tl=[px,py,s];if(s>br[2])br=[px,py,s];if(df>tr[2])tr=[px,py,df];if(df<bl[2])bl=[px,py,df]}
  const q=[tl,tr,br,bl].map(p=>[Math.max(0,Math.min(w0,(p[0]+.5)/k)),Math.max(0,Math.min(h0,(p[1]+.5)/k))]);
  /* a page shape: big enough, and not a sliver */
  if(area(q)<w0*h0*.1)return null;
  return q}
function blur(a,w,h){const o=new Float32Array(a.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0,n=0;for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;s+=a[yy*w+xx];n++}}o[y*w+x]=s/n}return o}
const area=q=>Math.abs(q.reduce((s,p,i)=>{const n=q[(i+1)%4];return s+p[0]*n[1]-n[0]*p[1]},0))/2;
const fullQuad=c=>[[0,0],[c.width,0],[c.width,c.height],[0,c.height]];
const insetQuad=c=>{const m=Math.min(c.width,c.height)*.06;return[[m,m],[c.width-m,m],[c.width-m,c.height-m],[m,c.height-m]]};
/* corners in order top-left, top-right, bottom-right, bottom-left after dragging them about */
function order(q){const cx=q.reduce((s,p)=>s+p[0],0)/4,cy=q.reduce((s,p)=>s+p[1],0)/4;
  const s=q.slice().sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));/* from -π: top-left first */
  let i0=0,m=1e18;s.forEach((p,i)=>{const v=p[0]+p[1];if(v<m){m=v;i0=i}});return[0,1,2,3].map(i=>s[(i0+i)%4])}

/* ---------- straightening: a perspective warp of the corners onto a rectangle ---------- */
function warp(src,q,max){
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  let W=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),H=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const k=Math.min(1,max/Math.max(W,H));W=Math.max(1,Math.round(W*k));H=Math.max(1,Math.round(H*k));
  const sw=src.width,sh=src.height,sd=src.getContext('2d',{willReadFrequently:true}).getImageData(0,0,sw,sh).data;
  const h=homography([[0,0],[W,0],[W,H],[0,H]],q),out=document.createElement('canvas');out.width=W;out.height=H;
  const ox=out.getContext('2d'),id=ox.createImageData(W,H),o=id.data;
  for(let v=0;v<H;v++){const vy=v+.5;let a=h[1]*vy+h[2],b=h[4]*vy+h[5],c=h[7]*vy+1;
    for(let u=0;u<W;u++){const ux=u+.5,den=h[6]*ux+c,x=(h[0]*ux+a)/den-.5,y=(h[3]*ux+b)/den-.5;
      const x0=Math.max(0,Math.min(sw-1,Math.floor(x))),y0=Math.max(0,Math.min(sh-1,Math.floor(y))),x1=Math.min(sw-1,x0+1),y1=Math.min(sh-1,y0+1),fx=Math.max(0,Math.min(1,x-x0)),fy=Math.max(0,Math.min(1,y-y0));
      const i00=(y0*sw+x0)*4,i10=(y0*sw+x1)*4,i01=(y1*sw+x0)*4,i11=(y1*sw+x1)*4,j=(v*W+u)*4;
      for(let ch=0;ch<3;ch++){const t=sd[i00+ch]+(sd[i10+ch]-sd[i00+ch])*fx,bb=sd[i01+ch]+(sd[i11+ch]-sd[i01+ch])*fx;o[j+ch]=t+(bb-t)*fy}
      o[j+3]=255}}
  ox.putImageData(id,0,0);return out}
/* the 3×3 matrix (h[8]=1) taking the points `a` to the points `b` */
function homography(a,b){
  const M=[];for(let i=0;i<4;i++){const[x,y]=a[i],[X,Y]=b[i];M.push([x,y,1,0,0,0,-x*X,-y*X,X]);M.push([0,0,0,x,y,1,-x*Y,-y*Y,Y])}
  for(let c=0;c<8;c++){let p=c;for(let r=c+1;r<8;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;[M[c],M[p]]=[M[p],M[c]];
    const d=M[c][c]||1e-12;for(let r=0;r<8;r++){if(r===c)continue;const f=M[r][c]/d;if(f)for(let k=c;k<9;k++)M[r][k]-=f*M[c][k]}}
  return M.map((r,i)=>r[8]/(r[i]||1e-12))}

/* ---------- the look: shadows and yellow light removed, paper made white ----------
   The paper's brightness is estimated on a coarse grid (a bright percentile of each cell, spread
   and smoothed so text does not count), and every pixel is divided by it. */
function applyLook(src,look){
  const W=src.width,H=src.height,out=document.createElement('canvas');out.width=W;out.height=H;const ox=out.getContext('2d');
  ox.drawImage(src,0,0);if(look==='color')return out;
  const id=ox.getImageData(0,0,W,H),d=id.data;
  const cs=Math.max(8,Math.round(Math.max(W,H)/40)),gw=Math.ceil(W/cs),gh=Math.ceil(H/cs),bg=[new Float32Array(gw*gh),new Float32Array(gw*gh),new Float32Array(gw*gh)];
  const hist=new Uint32Array(3*64);
  for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){hist.fill(0);let n=0;
    const x1=Math.min(W,(gx+1)*cs),y1=Math.min(H,(gy+1)*cs);
    for(let y=gy*cs;y<y1;y+=2)for(let x=gx*cs;x<x1;x+=2){const j=(y*W+x)*4;hist[d[j]>>2]++;hist[64+(d[j+1]>>2)]++;hist[128+(d[j+2]>>2)]++;n++}
    for(let ch=0;ch<3;ch++){let c=0,i=63;const lim=n*.1;while(i>0&&(c+=hist[ch*64+i])<lim)i--;bg[ch][gy*gw+gx]=i*4+2}}
  for(const g of bg){let a=g;for(let pass=0;pass<2;pass++){const m=new Float32Array(a.length);
      for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){let v=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,xx=x+dx;if(yy>=0&&yy<gh&&xx>=0&&xx<gw)v=Math.max(v,a[yy*gw+xx])}m[y*gw+x]=v}a=m}
    const s=gridBlur(gridBlur(a,gw,gh),gw,gh);g.set(s)}
  const lut=new Uint8ClampedArray(256*2);/* levels after flattening: deepen ink, keep paper white */
  for(let i=0;i<512;i++){const v=i/2;lut[i]=v<=40?0:Math.round(255*Math.pow(Math.min(1,(v-40)/(240-40)),1.25))}
  for(let y=0;y<H;y++){const fy=Math.min(gh-1,Math.max(0,(y+.5)/cs-.5)),y0=Math.floor(fy),y1=Math.min(gh-1,y0+1),ty=fy-y0;
    for(let x=0;x<W;x++){const fx=Math.min(gw-1,Math.max(0,(x+.5)/cs-.5)),x0=Math.floor(fx),x1=Math.min(gw-1,x0+1),tx=fx-x0,j=(y*W+x)*4;
      let r=0,gg=0,b=0;
      for(let ch=0;ch<3;ch++){const g=bg[ch],t=g[y0*gw+x0]+(g[y0*gw+x1]-g[y0*gw+x0])*tx,bt=g[y1*gw+x0]+(g[y1*gw+x1]-g[y1*gw+x0])*tx,bv=Math.max(48,t+(bt-t)*ty);
        const v=lut[Math.min(511,Math.round(d[j+ch]*255/bv*2))];if(ch===0)r=v;else if(ch===1)gg=v;else b=v}
      if(look==='enh'){d[j]=r;d[j+1]=gg;d[j+2]=b}
      else{const l=.299*r+.587*gg+.114*b;const v=look==='gray'?l:l<130?0:l>190?255:(l-130)*255/60;d[j]=d[j+1]=d[j+2]=v}}}
  ox.putImageData(id,0,0);return out}
function gridBlur(a,w,h){const o=new Float32Array(a.length);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let s=0,n=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,xx=x+dx;if(yy>=0&&yy<h&&xx>=0&&xx<w){s+=a[yy*w+xx];n++}}o[y*w+x]=s/n}return o}
function rotated(c,r){if(!r)return c;const o=document.createElement('canvas'),sw=r%2;o.width=sw?c.height:c.width;o.height=sw?c.width:c.height;const x=o.getContext('2d');
  x.translate(o.width/2,o.height/2);x.rotate(r*Math.PI/2);x.drawImage(c,-c.width/2,-c.height/2);return o}
const toJpeg=(c,qq)=>new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Could not make the picture')),'image/jpeg',qq));

/* for the tests */
window.__scan={detect,warp,applyLook,homography,order,S,addPhotos:fl=>{build();if(!D.open)D.showModal();show('cam');return addPhotos(fl)}};
})();
