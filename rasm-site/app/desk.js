/* Desktop actions reuse the existing viewer and command palette. Content from
   documents stays in memory. Only key bindings and explicitly saved presets persist. */
'use strict';
if (!PHONE) window.RasmDesk = (() => {
  const tr = (en, ar) => LANG === 'ar' ? ar : en;
  const el = (tag, cls, text) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text != null) x.textContent = text;
    return x;
  };
  const error = e => {
    const m = e?.message || String(e);
    if (m !== 'Save cancelled') toast(m, 4600);
  };
  const run = f => { try { return Promise.resolve(f()).catch(error); } catch (e) { error(e); } };
  const button = (key, text, fn, cls) => {
    const b = el('button', cls, text);
    b.type = 'button'; b.dataset.rd = key;
    b.onclick = () => run(fn);
    return b;
  };
  function dialog(id, title, detail) {
    const d = el('dialog', 'rd'), head = el('div', 'rdHead'), body = el('div', 'rdBody');
    const foot = el('div', 'rdFoot'), msg = el('div', 'rdMsg');
    msg.role = 'status'; msg.setAttribute('aria-live','polite');
    d.id = id; d.dataset.keep = ''; d.setAttribute('aria-label', title);
    const close = () => d.close();
    head.append(el('strong', '', title), button('close', '✕', close));
    head.lastChild.setAttribute('aria-label', tr('Close','إغلاق'));
    if (detail) body.append(el('p','rdNote', detail));
    d.append(head,body,msg,foot);
    d.addEventListener('close', () => d.remove(), {once:true});
    d.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(d); d.showModal();
    const action = (k,t,fn,c) => {
      const b = button(k,t,async()=>{
        if (!d.open || b.disabled) return;
        b.disabled = true; msg.textContent = '';
        try { await fn(); } catch(e) {
          if (e.message !== 'Save cancelled') msg.textContent = e.message || String(e);
        } finally { b.disabled = false; }
      }, c);
      return b;
    };
    return {d,body,foot,close,msg,action};
  }
  const valid = () => V.doc && curTab && V.src === curTab.f && !V.saving && !pageBusy;
  function guard() {
    if (!valid()) throw Error(tr('Open a PDF first','افتح ملف PDF أولاً'));
    const doc = V.doc, rev = V.rev, tab = curTab;
    return () => {
      if (doc !== V.doc || rev !== V.rev || tab !== curTab || !TABS.includes(tab)) throw Error(tr('Document changed. Try again.','تغيّر المستند. أعد المحاولة.'));
    };
  }
  function writable() {
    if (licLocked || V.locked || V.sec?.modify===false || V.saving || pageBusy) throw Error(tr('Editing is unavailable for this document.','التعديل غير متاح لهذا المستند.'));
  }
  function canExport() {
    if (licLocked || usesLeft() <= 0) throw Error(tr('Export is unavailable.','التصدير غير متاح.'));
  }
  const blocked = n => V.ann.some(a => a.type === 'redact' && (!n || n === a.p));
  function protect(n) {
    if(V.sec?.copy===false)throw Error(tr('Copying is blocked in this document.','نسخ المحتوى محظور في هذا المستند.'));
    if (blocked(n)) throw Error(tr('Apply or remove pending redactions first.','طبّق التنقيحات المعلّقة أو أزلها أولاً.'));
  }
  const list = [], clips = [], cleanups = new Set(), menus = [], exposed = {};
  let recording = false;
  let keys = {};
  try { keys = JSON.parse(localStorage.getItem('rasm.keys.v1')) || {}; } catch (_) {}
  function add(id,en,ar,fn,needsDoc=true,key='') {
    AR[en]=ar;
    const num = keys[id];
    const shortcut = Number.isInteger(num) && num >= 0 && num <= 9 ? num : key;
    list.push({id,en,ar,fn,needsDoc,shortcut});
  }
  function act(id) {
    const x=list.find(c=>c.id===id);
    if (!x) return;
    if (tJob || V.saving || pageBusy) return toast(tr('Wait for the task to finish.','انتظر انتهاء العملية.'));
    if (x.needsDoc && !valid()) return toast(tr('Open a PDF first','افتح ملف PDF أولاً'));
    hidePageMenu(); hidePop();
    return run(x.fn);
  }
  function commands() {
    return list.map(x=>[x.en,()=>act(x.id), x.shortcut ? 'Ctrl+Alt+'+x.shortcut : '']);
  }
  const home = () => {
    const {body,close} = dialog('rdHome',tr('Quick actions','إجراءات سريعة'),tr('Also available in the Ctrl+K search.','تتوفر هذه الأوامر أيضاً في بحث Ctrl+K.'));
    const grid = el('div','rdGrid'); body.append(grid);
    const order = ['smart','pin','routines','share','all','reader','back','lens','index','units','copyPage','pastePage','replacePage','straight','snippets','clips','versions','session','keys'];
    for (const id of order) {
      const x=list.find(c=>c.id===id);
      if (!x) continue;
      const b=button(x.id,tr(x.en,x.ar),()=>{close();return act(x.id);});
      if (x.shortcut) b.append(el('kbd','', 'Ctrl+Alt+'+x.shortcut));
      b.disabled=x.needsDoc && !valid(); grid.append(b);
    }
  };
  function shortcuts() {
    const {body,foot,close,msg}=dialog('rdKeys',tr('Custom shortcuts','اختصارات مخصصة'),tr('Choose a unique Ctrl+Alt+number for each action. Choose — to disable it.','اختر رقماً مختلفاً مع Ctrl+Alt لكل أمر، أو اختر — لإلغاء الاختصار.'));
    const rows=list.map(x=>{
      const label=el('label','rdRow',tr(x.en,x.ar)),s=el('select');
      for(let i=0;i<=9;i++)s.add(new Option(i?'Ctrl+Alt+'+i:'—',i));
      s.value=x.shortcut||0;label.append(s);body.append(label);return [x,s];
    });
    foot.append(button('save',tr('Save','حفظ'),()=>{
      const vals=rows.map(([,s])=>+s.value).filter(Boolean);
      if(new Set(vals).size!==vals.length){msg.textContent=tr('Duplicate shortcut','الاختصار مستخدم لأكثر من أمر');return;}
      keys=Object.fromEntries(rows.map(([x,s])=>[x.id,+s.value]));
      localStorage.setItem('rasm.keys.v1',JSON.stringify(keys));
      rows.forEach(([x,s])=>x.shortcut=+s.value); close();
    },'pri'));
  }
  function sync() { cleanups.forEach(f=>f(false)); }
  function clear() { clips.length=0;recording=false; cleanups.forEach(f=>f(true)); }
  function rememberClip(type,data) {
    if (!recording || !data || data.length>1800000) return;
    const i=clips.findIndex(x=>x.data===data);
    if (i>=0) clips.splice(i,1);
    clips.unshift({type,data}); clips.splice(10);
  }
  async function copyImage(cv) {
    if(!navigator.clipboard?.write || !window.ClipboardItem) throw Error(tr('Image clipboard unavailable. Save the image instead.','تعذر النسخ. احفظ الصورة على جهازك.'));
    const blob=await new Promise(r=>cv.toBlob(r,'image/png'));
    if(!blob)throw Error(tr('Could not make an image','تعذر إنشاء الصورة'));
    await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
    if(recording && blob.size<1300000)rememberClip('image',cv.toDataURL());
  }
  function history() {
    const {body,foot,close,msg}=dialog('rdClips',tr('Rasm clipboard','حافظة رسم'),tr('Optional. Keep up to ten small items copied in Rasm until the last tab closes. No system clipboard monitoring.','اختياري. يحتفظ بآخر عشرة عناصر صغيرة نسختها داخل رسم حتى إغلاق آخر ملف. لا يراقب حافظة النظام.'));
    const toggle=el('label','rdRow',tr('Keep copied items this session','احتفظ بالمنسوخات لهذه الجلسة')),check=el('input');
    check.type='checkbox';check.checked=recording;toggle.append(check);body.append(toggle);
    const items=el('div','rdList');body.append(items);
    check.onchange=()=>{recording=check.checked;if(!recording){clips.length=0;items.replaceChildren();}};
    clips.slice().forEach(({type,data})=>{
      const row=el('div','rdRow'),pic=type==='image',v=el(pic?'img':'span','rdSample',pic?null:data.slice(0,110));
      if(pic){v.src=data;v.alt=tr('Image','صورة');}
      row.append(v,button('copy',tr('Copy','نسخ'),async()=>{
        if(pic){const im=await loadImg(data),c=el('canvas');c.width=im.width;c.height=im.height;c.getContext('2d').drawImage(im,0,0);await copyImage(c);}
        else if(!await copyText(data))return;
        msg.textContent=tr('Copied','تم النسخ');
      }));
      if(V.doc&&!licLocked&&!V.locked)row.append(button('place',tr('Place','إدراج'),()=>{close();paste(type,data);}));
      items.append(row);
    });
    foot.append(button('clear',tr('Clear history','مسح السجل'),()=>{clips.length=0;items.replaceChildren();}));
  }
  function paste(type,data) {
    guard();writable();
    if(type==='image'){
      const check=guard();
      return run(async()=>{const im=await loadImg(data);check();writable();startPending({src:data,ratio:im.height/im.width,kind:'picture'});});
    }
    const {body,foot,close}=dialog('rdPaste',tr('Paste text','لصق نص'),tr('Edit the text, then click on a page to place it.','عدّل النص ثم انقر في الصفحة لاختيار موضعه.'));
    const edit=el('textarea');edit.value=data;edit.dir='auto';edit.setAttribute('aria-label',tr('Text','النص'));
    const label=el('label','rdRow',tr('Size','الحجم')),size=el('select');
    [10,12,14,18,24,32,48].forEach(i=>size.add(new Option(i+' pt',i)));size.value='14';label.append(size);
    body.append(edit,label); const check=guard();
    foot.append(button('place',tr('Place','إدراج'),()=>{check();writable();if(!edit.value.trim())return;close();
      startPending({kind:'rdText',text:edit.value,points:+size.value});
    },'pri'));
  }
  // Only phrases explicitly added by the user are saved between sessions.
  function snippets() {
    const key='rasm.phrases.v1';
    let entries=[];
    try{entries=JSON.parse(localStorage.getItem(key)||'[]').filter(x=>typeof x==='string'&&x.length<=800).slice(0,60);}catch(_){}
    const {body,close,foot,msg}=dialog('rdSnippets',tr('Saved phrases','نصوصي المحفوظة'),
      tr('Add reusable notes on this device. Select a note to edit its text and size before placing it.','احفظ العبارات المتكررة على هذا الجهاز، ثم اختر العبارة لضبط النص وحجمه قبل إدراجه.'));
    const edit=el('textarea'),list=el('div','rdList');
    edit.maxLength=800;edit.dir='auto';edit.placeholder=tr('A reusable note','اكتب ملاحظة متكررة');
    body.append(edit,list);
    const draw=()=>{
      list.replaceChildren();
      for(const [i,text] of entries.entries()){
        const row=el('div','rdRow');
        row.append(button('choose',text,()=>{if(!V.doc)return copyText(text);writable();close();paste('text',text);},'rdSample'),
          button('remove',tr('Remove','إزالة'),()=>{entries.splice(i,1);localStorage.setItem(key,JSON.stringify(entries));draw();}));
        list.append(row);
      }
    };
    draw();
    if(typeof RL_ON !== 'undefined' && RL_ON)foot.append(button('stamps',tr('Stamp library','مكتبة الأختام'),async()=>{close();await rlLoad();RL.cat='stamps';await rlShow();}));
    foot.append(
      button('save',tr('Save phrase','حفظ العبارة'),()=>{
        const t=edit.value.trim();if(!t)return;
        if(entries.length>=60){msg.textContent=tr('Remove a phrase first','أزل عبارة أولاً');return;}
        entries=[t,...entries.filter(x=>x!==t)];localStorage.setItem(key,JSON.stringify(entries));draw();edit.value='';
      },'pri'));
  }
  function typing(e) {return e.target.closest?.('input,textarea,select,[contenteditable],dialog') || document.querySelector('dialog[open]');}
  document.addEventListener('paste',e=>{
    if(!valid()||typing(e)||V.locked||licLocked||!e.clipboardData||document.body.classList.contains('home'))return;
    const file=[...e.clipboardData.files].find(f=>/^image\/(png|jpeg|webp|bmp)$/i.test(f.type)),s=e.clipboardData.getData('text/plain');
    if(!file&&!s.trim())return;
    e.preventDefault(); const check=guard();
    run(async()=>{
      if(!file)return paste('text',s);
      const bm=await createImageBitmap(file);
      try{
        check(); const k=Math.min(1,3000/Math.max(bm.width,bm.height)),cv=el('canvas');
        cv.width=Math.max(1,Math.round(bm.width*k));cv.height=Math.max(1,Math.round(bm.height*k));
        cv.getContext('2d').drawImage(bm,0,0,cv.width,cv.height);return paste('image',cv.toDataURL());
      }finally{bm.close();}
    });
  });
  window.addEventListener('keydown',e=>{
    if(!e.ctrlKey||!e.altKey||e.shiftKey||e.getModifierState('AltGraph')||typing(e)||e.repeat)return;
    const x=list.find(a=>a.shortcut && e.code==='Digit'+a.shortcut);
    if(x){e.preventDefault();e.stopImmediatePropagation();act(x.id);}
  },true);
  const pop=$('#pop');
  const help=$('#dHelp');
  if(help){
    const quick=button('list','Quick actions',()=>{help.close();act('home');});
    help.append(quick);
  }
  pop.addEventListener('click',e=>{const b=e.target.closest('[data-desk]');if(b)act(b.dataset.desk);});
  add('home','Quick actions','إجراءات سريعة',home,false);
  add('snippets','Saved phrases','نصوصي المحفوظة',snippets);
  add('clips','Rasm clipboard','حافظة رسم',history,false);
  add('keys','Custom shortcuts','اختصارات مخصصة',shortcuts,false);
  if(LANG==='ar')trTree($('#dHelp'));
  return Object.assign(exposed,{tr,el,button,dialog,run,guard,protect,writable,canExport,valid,typing,commands,add,act,menus,
    copied:t=>rememberClip('text',t),copyImage,cleanups,sync,clear,menu:(...args)=>menus.forEach(f=>f(...args))});
})();
