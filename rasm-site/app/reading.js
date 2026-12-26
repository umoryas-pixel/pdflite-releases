/* Reading tools use independent PDF.js documents for other tabs. Never change
   the active PDFium slot during indexing. Drop ephemeral data on tab close. */
'use strict';
if (window.RasmDesk) (D=>{
  const {tr,el,button,dialog,guard,protect}=D;
  const saved=new Map(),trail=[];
  let sheet=null,back=false,lens=null,second=null;
  const confirm=(title,msg,yes)=>askChoice(title,msg,[{label:tr('Cancel','إلغاء'),v:'cancel'},{label:yes,v:'yes',pri:true}]);
  function sync(all) {
    const stale=t=>all||!TABS.includes(t);
    if(sheet&&stale(sheet.source))sheet=null;
    for(const t of saved.keys())if(stale(t))saved.delete(t);
    for(let i=trail.length-1;i>=0;i--)if(stale(trail[i].tab))trail.splice(i,1);
    if(lens&&(all||lens.tab!==curTab))stopLens();
    if(second&&stale(second.tab))second.removePanel();
  }
  D.cleanups.add(sync);
  D.remember=n=>{
    if(!curTab||back||V.cur===n||V.saving||pageBusy||!V.doc||viewer._doc!==V.doc)return;
    const last=trail.at(-1);
    if(last?.tab===curTab&&last.n===V.cur)return;
    trail.push({tab:curTab,n:V.cur,x:viewer.scrollLeft,y:viewer.scrollTop,scale:V.scale});
    if(trail.length>50)trail.shift();
  };
  async function jump(tab,n) {
    if(!TABS.includes(tab))return false;
    if(tab!==curTab)await openTab(tab.f);
    if(tab!==curTab||!V.doc||n>V.doc.numPages)return false;
    goTo(n);return true;
  }
  async function previous(){
    const p=trail.pop();if(!p)return toast(tr('No previous location','لا يوجد موضع سابق'));
    back=true;
    try{if(await jump(p.tab,p.n)&&p.scale===V.scale){viewer.scrollLeft=p.x;viewer.scrollTop=p.y;}}
    finally{back=false;}
  }
  function stopLens(){
    if(!lens)return;lens.abort.abort();lens.cv.remove();lens=null;toast('');
  }
  function magnify(){
    if(lens)return stopLens();
    protect();
    const cv=el('canvas','rdLens'),abort=new AbortController();
    lens={cv,tab:curTab,abort};cv.hidden=true;document.body.append(cv);cv.width=440;cv.height=280;
    const move=e=>{
      const pg=e.target.closest?.('#viewer .pg'),c=pg?._c;
      if(!c || V.sec?.copy===false || V.ann.some(a=>a.type==='redact'&&a.p===+pg.dataset.n)){cv.hidden=true;return;}
      const r=c.getBoundingClientRect(),mx=c.width/r.width,my=c.height/r.height,x=cv.getContext('2d');
      x.fillStyle='#fff';x.fillRect(0,0,440,280);
      x.drawImage(c,(e.clientX-r.x-55)*mx,(e.clientY-r.y-35)*my,110*mx,70*my,0,0,440,280);
      cv.style.left=Math.min(innerWidth-228,Math.max(0,e.clientX-110))+'px';
      cv.style.top=(e.clientY>174?e.clientY-160:e.clientY+18)+'px';cv.hidden=false;
    };
    window.addEventListener('pointermove',move,{signal:abort.signal});
    window.addEventListener('keydown',e=>{if(e.key==='Escape'){stopLens();e.stopImmediatePropagation();}},{capture:true,signal:abort.signal});
    window.addEventListener('blur',stopLens,{signal:abort.signal});
    toast(tr('Magnifier · Esc to exit','العدسة · اضغط Esc للإغلاق'),3000);
  }
  const norm=t=>String(t).normalize('NFKC').toLowerCase().replace(/[\u064B-\u065Fـ]/g,'').replace(/[أإآ]/g,'ا').replace(/\s+/g,' ').trim();
  async function readTabs(index){
    const {d,body,foot,action,msg,close}=dialog('rdFind',index?tr('Page index','فهرس الصفحات'):tr('Search all open documents','البحث في جميع المستندات المفتوحة'),
      tr('Uses selectable text, Rasm OCR and notes. Protected files and pages with pending redactions are skipped.','يستخدم نص الملف ونتائج OCR والتعليقات. تُستثنى الملفات المحمية والصفحات ذات التنقيح المعلّق.'));
    const input=el('input'),rows=el('div','rdList');
    input.type='search';input.placeholder=tr('Search text','نص البحث');input.style.width='100%';input.hidden=index;
    body.append(input,rows);let job=0;
    const scan=async()=>{
      const q=norm(input.value);
      if(!index&&!q){input.focus();return;}
      const ticket=++job,live=()=>d.open&&ticket===job;
      rows.replaceChildren();let count=0,skipped=0;
      const tabs=index?[curTab]:TABS.slice();
      for(const tab of tabs){
        if(!live() || count>=500)break;
        const a=tab===curTab,meta=a?V:tab.snap;
        if(!meta||meta.pwd||meta.sec?.copy===false||meta.sec?.encrypted){skipped++;continue;}
        let doc;
        try{
          const data=a?await workBytes():meta.rb||await srcBytes(meta.wp?{_path:meta.wp}:tab.f._path?{_path:await exactPath(tab.f)}:tab.f);
          if(!live())return;
          doc=await pj().getDocument({data:data.slice()}).promise;
          for(let n=1;n<=doc.numPages&&count<500;n++){
            if(!live())return;
            if(n===1||!(n%8))msg.textContent=tab.name+' · '+n+' / '+doc.numPages;
            const marks=(meta.ann||[]).filter(m=>m.p===n);
            if(marks.some(m=>m.type==='redact')){skipped++;continue;}
            const o=meta.ocr?.pages?.[n],page=await doc.getPage(n);
            const items=o?.words?.length?o.words.map(w=>({str:w.t})).slice(0,30000):(await page.getTextContent()).items.filter(x=>x.str?.trim());
            const text=norm([...items.map(x=>x.str),...marks.filter(m=>m.type!=='count').map(annText)].join(' '));
            const i=text.indexOf(q);if(!index && i<0)continue;
            const title=index?(items.slice(0,18).sort((a,b)=>(b.height||0)-(a.height||0))[0]?.str||tr('Page','صفحة')).slice(0,115):text.slice(Math.max(0,i-36),i+q.length+54);
            rows.append(button('match',(index?'':tab.name+'   ·   ')+n+'   '+title,()=>{close();return jump(tab,n);}));
            count++;if(n%16===0)await new Promise(r=>setTimeout(r,0));
          }
        }catch(_){skipped++;}finally{if(doc)await doc.destroy().catch(()=>{});}
      }
      if(live())msg.textContent=tr('Results ','النتائج ')+count+(count===500?' +':'')+'   ·   '+tr('Skipped ','تجاوز ')+skipped;
    };
    if(index)return scan();
    const find=action('find',tr('Search','بحث'),scan,'pri');foot.append(find);input.focus();
    input.onkeydown=e=>{if(e.key==='Enter')find.click();};
  }
  // A second, independent reading pane. Its view is a snapshot of the source
  // tab including Rasm marks at the time the user opens it.
  async function reader() {
    if(second)second.removePanel();
    const check=guard();protect();
    const tab=curTab,bytes=await flatBytes();check();
    const pdf=await pj().getDocument({data:bytes.slice()}).promise;
    try{check();}catch(e){await pdf.destroy();throw e;}
    const p=second=el('section','rdSecond'),bar=el('div','rdChoices'),port=el('div','rdPort'),title=el('div','rdNote',tab.name+' · '+tr('Reading copy','نسخة قراءة'));
    const num=el('input'),sync=el('input'),label=el('label','rdChoices',tr('Sync','مزامنة'));
    p.dataset.keep='';p.tab=tab;let n=V.cur,ticket=0,z=1,timer;
    num.type='number';num.min=1;num.max=pdf.numPages;num.setAttribute('aria-label',tr('Page','الصفحة'));sync.type='checkbox';label.append(sync);
    const draw=async m=>{
      n=Math.max(1,Math.min(pdf.numPages,m|0));num.value=n;
      const id=++ticket,pg=await pdf.getPage(n);if(p!==second||ticket!==id)return;
      const base=pg.getViewport({scale:1}),s=Math.min(3200/Math.max(base.width,base.height),Math.max(200,port.clientWidth-16)*z*1.6/base.width);
      const v=pg.getViewport({scale:s}),c=el('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);c.style.width=z*100+'%';
      await pg.render({canvasContext:c.getContext('2d'),viewport:v}).promise;
      if(p===second&&ticket===id){port.replaceChildren(c);port.scrollTop=0;if(sync.checked)follow();}
    };
    const show=m=>D.run(()=>draw(m));
    function follow(){
      if(!sync.checked||!V.doc||p!==second)return;
      const target=Math.min(V.cur,pdf.numPages);
      clearTimeout(timer);
      if(n!==target){timer=setTimeout(()=>{if(sync.checked)show(target);},90);return;}
      const main=pages()[V.cur-1];if(!main)return;
      const y=viewer.getBoundingClientRect().top-main.getBoundingClientRect().top;
      port.scrollTop=Math.max(0,y/Math.max(1,main.clientHeight))*port.scrollHeight;
    }
    p.removePanel=()=>{clearTimeout(timer);second=null;ticket++;viewer.removeEventListener('scroll',follow);p.remove();pdf.destroy().catch(()=>{});};
    const change=m=>{sync.checked=false;show(m);};
    bar.append(button('prev','−1',()=>change(n-1)),num,button('next','+1',()=>change(n+1)),
      button('smaller','−',()=>{z=Math.max(.5,z/1.25);show(n);}),button('larger','+',()=>{z=Math.min(5,z*1.25);show(n);}),label,button('close','✕',p.removePanel));
    bar.lastChild.setAttribute('aria-label',tr('Close','إغلاق'));
    num.onchange=()=>change(+num.value);sync.onchange=follow;
    title.onpointerdown=e=>{
      const x=e.clientX-p.offsetLeft,y=e.clientY-p.offsetTop;
      title.setPointerCapture(e.pointerId);
      title.onpointermove=ev=>{
        p.style.inset='auto';
        p.style.left=Math.max(0,Math.min(innerWidth-p.offsetWidth,ev.clientX-x))+'px';
        p.style.top=Math.max(0,Math.min(innerHeight-p.offsetHeight,ev.clientY-y))+'px';
      };
      title.onlostpointercapture=()=>title.onpointermove=null;
    };
    p.append(title,bar,port);document.body.append(p);viewer.addEventListener('scroll',follow,{passive:true});show(n);
  }
  function versions(){
    const tab=curTab,check=guard();
    const {body,foot,action,msg}=dialog('rdVersions',tr('Document snapshots','نسخ المستند السابقة'),
      tr('Keep up to three PDF snapshots in memory while this tab stays open. Recover by saving a separate copy.','احتفظ بثلاث لقطات PDF في الذاكرة حتى إغلاق التبويب. استعد أي لقطة بحفظ نسخة منفصلة.'));
    const list=el('div','rdList');body.append(list);
    const history=saved.get(tab)||[];saved.set(tab,history);
    const refresh=()=>{
      list.replaceChildren();
      for(const entry of history)list.append(action('recover',entry.when+' · '+kb(entry.bytes.length)+' · '+tr('Save a copy','حفظ نسخة'),async()=>{
        check();protect();D.canExport();await save(entry.bytes,tab.name.replace(/\.pdf$/i,'')+'-snapshot.pdf');
      }));
    };
    refresh();
    foot.append(button('clear',tr('Clear','مسح'),()=>{history.length=0;refresh();}),action('capture',tr('Keep snapshot','الاحتفاظ بنسخة'),async()=>{
      check();protect();D.canExport();
      if(V.locked||V.sig||V.pwd)throw Error(tr('Protected document','مستند محمي'));
      const bytes=await bakedBytes();check();
      if(D.signed(await PDFDocument.load(bytes,{updateMetadata:false})))throw Error(tr('Signed document','مستند موقّع'));
      check();
      if(bytes.length>32*1024*1024)throw Error(tr('Too large for a session snapshot','أكبر من حد اللقطات المؤقتة'));
      history.unshift({when:new Date().toLocaleTimeString(),bytes:bytes.slice()});history.splice(3);refresh();msg.textContent=tr('Snapshot kept','حُفظت اللقطة');
    },'pri'));
  }
  function workspace(){
    const key='rasm.savedSession.v1';
    const {body,foot,action,close,msg}=dialog('rdRestore',tr('Restore workspace','استعادة جلسة العمل'),
      tr('Save local paths and page numbers on this device. Changes and passwords are not included.','يحفظ مسارات الملفات وأرقام الصفحات على هذا الجهاز فقط. احفظ تعديلاتك على حدة. لا تُحفظ كلمات المرور.'));
    const rows=el('div','rdList');body.append(rows);
    let paths=[];
    function redraw(){
      rows.replaceChildren();
      try{paths=JSON.parse(localStorage.getItem(key)||'[]').filter(x=>typeof x.path==='string'&&isPdf(x.path)&&x.page>0).slice(0,40);}catch(_){paths=[];}
      for(const v of paths)rows.append(el('div','rdRow',base(v.path)+'  ·  '+v.page));
    }
    redraw();
    foot.append(button('forget',tr('Forget','مسح'),()=>{localStorage.removeItem(key);redraw();}),
      action('session',tr('Remember tabs','حفظ الجلسة'),async()=>{
        const set=TABS.filter(t=>t.f._path).map(t=>({path:t.f._path,page:t===curTab?V.cur:t.snap?.cur||1,active:t===curTab}));
        if(!set.length||set.length>40)throw Error(tr('Select 1–40 local PDFs.','اختر من ملف إلى 40 ملفاً محلياً.'));
        localStorage.setItem(key,JSON.stringify(set));redraw();msg.textContent=tr('Session saved','حُفظت الجلسة');
      }),action('restore',tr('Restore tabs','استعادة التبويبات'),async()=>{
        if(!paths.length)return;close();
        const set=paths.slice().sort((a,b)=>Number(a.active)-Number(b.active));
        for(const x of set){
          const ok=await openTab({name:base(x.path),_path:x.path});
          if(ok&&curTab?.f._path===x.path){goTo(x.page);await new Promise(r=>requestAnimationFrame(()=>{upd();r();}));}
        }
      },'pri'));
  }
  async function copyPage(n) {
    const check=guard();protect();D.canExport();
    if (V.pwd||V.locked||V.sig)throw Error(tr('Protected document','مستند محمي'));
    const tab=curTab;sheet=null;
    const pdf=await PDFDocument.load(await flatBytes());check();
    if(D.signed(pdf))throw Error(tr('Signed document','مستند موقّع'));
    const pg=pdf.getPage(n-1);
    if(pg.node.Annots()?.size())throw Error(tr('Page contains interactive objects. Use an area snapshot.','تحتوي الصفحة على عناصر تفاعلية. استخدم لقطة للمنطقة.'));
    const single=await PDFDocument.create();
    single.addPage((await single.copyPages(pdf,[n-1]))[0]);dropUnreachable(single);
    const bytes=await single.save();check();
    sheet={bytes,source:tab,n};toast(tr('Page copied in Rasm','نُسخت الصفحة داخل رسم'),1800);return sheet;
  }
  async function insert(n,replace,copy=sheet) {
    const check=guard();D.writable();D.canExport();protect();
    if(V.pwd||V.sig)throw Error(tr('Protected document','مستند محمي'));
    if(!copy||!TABS.includes(copy.source))throw Error(tr('Copy a page first','انسخ صفحة أولاً'));
    const title=replace?tr('Replace this page?','استبدال الصفحة؟'):tr('Paste this page?','لصق الصفحة؟');
    const desc=copy.source.name+' · '+copy.n+' → '+curTab.name+' · '+n+'\n'+
      (replace?tr('Keep Rasm marks. Recheck alignment and scale. ','تُحفظ تعليقات رسم. تحقق من المحاذاة والمقياس. '):tr('Insert after the selected page. ','تُدرج بعد الصفحة المحددة. '))+
      tr('Copied marks become fixed. Save to keep this page change.','تصبح التعليقات المنسوخة ثابتة. احفظ الملف للاحتفاظ بتعديل الصفحات.');
    if(await confirm(title,desc,tr('Continue','متابعة'))!=='yes')return;
    check();D.writable();
    return docTx(async()=>{
      check();
      if(licLocked||V.locked||pageBusy)return;
      const op=replace?{k:'replace',n,bytes:copy.bytes}:{k:'ins',after:n,bytes:copy.bytes};
      await pageEdit(op,replace?tr('Page replaced','استُبدلت الصفحة'):tr('Page inserted','أُدرجت الصفحة'));
    });
  }
  D.pageMenu=()=>licLocked||V.sec?.copy===false?'':'<button data-po="rd-copy">Copy page</button>'+
    (sheet&& !V.locked?'<button data-po="rd-paste">Paste page after</button><button data-po="rd-replace">Replace with copied page</button>':'');
  Object.assign(AR,{'Copy page':'نسخ الصفحة','Paste page after':'لصق الصفحة بعدها','Replace with copied page':'استبدال بالصفحة المنسوخة'});
  D.pageAction=(action,n)=>D.run(()=>action==='copy'?copyPage(n):insert(n,action==='replace'));
  D.transfer=(n,target)=>D.run(async()=>{
    const s=await copyPage(n);
    if(!TABS.includes(target)||!await openTab(target.f)||curTab!==target)return;
    return insert(V.cur,false,s);
  });
  window.addEventListener('keydown',e=>{
    const t=e.target.closest?.('#thumbs .th');
    if(!t||D.typing(e)||!e.ctrlKey||e.altKey||e.shiftKey||!['KeyC','KeyV'].includes(e.code))return;
    e.stopImmediatePropagation();e.preventDefault();D.pageAction(e.code==='KeyC'?'copy':'paste',+t.dataset.n);
  },true);
  D.add('back','Previous location','العودة للموضع السابق',previous,true,4);
  D.add('lens','Magnifier','عدسة مكبرة',magnify,true,5);
  D.add('reader','Second reading pane','عرض ثانٍ للقراءة',reader);
  D.add('all','Search all open documents','البحث في جميع المستندات المفتوحة',()=>readTabs(false),true,6);
  D.add('index','Page index','فهرس الصفحات',()=>readTabs(true));
  D.add('copyPage','Copy page','نسخ الصفحة',()=>copyPage(V.cur));
  D.add('pastePage','Paste page after','لصق الصفحة بعدها',()=>insert(V.cur,false));
  D.add('replacePage','Replace with copied page','استبدال بالصفحة المنسوخة',()=>insert(V.cur,true));
  D.add('versions','Document snapshots','نسخ المستند السابقة',versions);
  if(T)D.add('session','Restore workspace','استعادة جلسة العمل',workspace,false);
})(window.RasmDesk);
