/* Record only named PDF transformations, never input events, paths or scripts.
   Recipes operate on copies. Output is one ZIP and is never saved in place. */
'use strict';
if (window.RasmDesk) (D=>{
  const {tr,dialog,button,el}=D, store='rasm.recipes.v1';
  const labels={
    right:['Turn right 90°','تدوير يميناً 90°'],left:['Turn left 90°','تدوير يساراً 90°'],
    a4:['Fit to A4','توحيد المقاس A4'],a3:['Fit to A3','توحيد المقاس A3'],
    numbers:['Page numbers','ترقيم الصفحات'],header:['Header','ترويسة'],footer:['Footer','تذييل'],
    clean:['Remove hidden data','إزالة البيانات المخفية']
  };
  const named=k=>tr(...labels[k]);
  const stored=()=>{
    try{
      const a=JSON.parse(localStorage.getItem(store));
      return a.filter(r=>r&&typeof r.name==='string'&&r.steps.length>0&&r.steps.length<=20&&r.steps.every(s=>s&&Object.hasOwn(labels,s.id)&&typeof s.value==='string'&&s.value.length<=100)).slice(0,24);
    }catch(_){return [];}
  };
  const signed=pdf=>pdf.context.enumerateIndirectObjects().some(([,x])=>x instanceof PDFLib.PDFDict &&
    (x.has(PDFName.of('ByteRange'))||String(x.get(PDFName.of('Type')))==='/Sig'));
  D.signed=signed;
  async function resize(pdf,large) {
    // Changing page geometry would misalign widgets, links, comments or named destinations.
    const name=PDFName.of;
    if(['AcroForm','Outlines','Dests','Names','StructTreeRoot'].some(k=>pdf.catalog.has(name(k)))||
       pdf.getPages().some(p=>p.node.Annots()?.size()||p.node.has(name('UserUnit'))))
      throw Error(tr('Paper size needs a simple PDF without forms, links, bookmarks or annotations.','توحيد المقاس يتطلب ملفاً بسيطاً دون نماذج أو روابط أو إشارات أو تعليقات.'));
    const paper=large?[841.89,1190.55]:[595.28,841.89];
    for (const pg of pdf.getPages()) {
      const g=pageGeom(pg),m=pg.getMediaBox(),c=g.cb;
      if(['x','y','width','height'].some(k=>Math.abs(m[k]-c[k])>.05))throw Error(tr('Cropped page. Size unchanged.','صفحة مقصوصة. لم يُغيّر المقاس.'));
      const [w,h]=g.w>g.h?[...paper].reverse():paper;
      const margin=18, k=Math.min((w-2*margin)/g.w,(h-2*margin)/g.h);
      const dx=(w-g.w*k)/2-c.x*k,dy=(h-g.h*k)/2-c.y*k;
      if(pg.node.Contents()){pg.scaleContent(k,k);pg.translateContent(dx,dy);}
      pg.setMediaBox(0,0,w,h);pg.setCropBox(0,0,w,h);
      for(const a of ['TrimBox','BleedBox','ArtBox'])pg.node.delete(name(a));
    }
  }
  async function transform(bytes,steps,check) {
    let doc=await PDFDocument.load(bytes,{updateMetadata:false});
    if (signed(doc))throw Error(tr('Signed copy skipped','تُرك الملف الموقّع دون تغيير'));
    for(const {id,value} of steps) {
      check();
      if(id==='clean'){
        const clean=await rasmClean(await doc.save(),{meta:true,js:true,att:true,auth:true});
        doc=await PDFDocument.load(clean.out,{updateMetadata:false});
      } else if(id==='a3'||id==='a4')await resize(doc,id==='a3');
      else if(id==='right'||id==='left'){
        for(const p of doc.getPages())p.setRotation(degrees((p.getRotation().angle+(id==='right'?90:270))%360));
      } else if(['numbers','header','footer'].includes(id)){
        const font=await doc.embedFont(StandardFonts.Helvetica),pages=doc.getPages();
        for(const [i,p] of pages.entries()){
          const g=pageGeom(p),text=id==='numbers'?(i+1)+' / '+pages.length:value;
          if(g.dw<64||g.dh<64)throw Error(tr('Page too small','مقاس الصفحة صغير'));
          await rasmWriteLine(doc,p,font,text,10,id==='numbers'?g.dw-22:g.dw/2,id==='header'?g.dh-18:18,id==='numbers'?'r':'c');
        }
      } else throw Error('Unknown action');
    }
    check();return doc.save();
  }
  let busy=false;
  function editor(){
    const {body,action,foot,d,msg}=dialog('rdRoutine',tr('Action recorder','تسجيل العمليات'),
      tr('Choose steps in order. They run on every page of the files you pick. The ZIP holds new copies.','اختر الخطوات بالترتيب لتطبيقها على كل صفحات الملفات التي تحددها. تُحفظ نسخ جديدة في ملف ZIP.'));
    const choices=el('div','rdChoices'),stepsBox=el('div','rdList'),lib=el('div','rdRow'),picker=el('select'),name=el('input'),text=el('input'),filesBox=el('div','rdNote');
    let steps=[],files=[],saved=stored(),active=false,cancel=false;
    name.placeholder=tr('Recipe name','اسم المجموعة');name.maxLength=48;
    text.placeholder=tr('Text for the header or footer','نص الترويسة أو التذييل');text.maxLength=100;text.style.width='100%';
    picker.setAttribute('aria-label',tr('Saved actions','عمليات محفوظة'));
    const rebuild=()=>{picker.replaceChildren(new Option(tr('New recording','تسجيل جديد'),''));saved.forEach((r,i)=>picker.add(new Option(r.name,i)));};
    const draw=()=>{
      stepsBox.replaceChildren();
      if(!steps.length)stepsBox.append(el('p','rdNote',tr('Select the first step below.','اختر أول خطوة من الأزرار أدناه.')));
      steps.forEach(({id,value},i)=>{
        const row=el('div','rdRow');row.append(el('span','rdSample',(i+1)+' · '+named(id)+' '+value));
        const ops=el('div','rdChoices');
        if(i>0)ops.append(button('up',tr('Move up','لأعلى'),()=>{steps.splice(i-1,0,...steps.splice(i,1));draw();}));
        ops.append(button('remove',tr('Remove','حذف'),()=>{steps.splice(i,1);draw();}));row.append(ops);stepsBox.append(row);
      });
    };
    for(const id of Object.keys(labels))choices.append(button(id,named(id),()=>{
      if(steps.length>=20)return;
      const value=['header','footer'].includes(id)?text.value.trim():'';
      if(!value&&['header','footer'].includes(id)){text.focus();msg.textContent=text.placeholder;return;}
      msg.textContent='';steps.push({id,value});draw();
    }));
    picker.onchange=()=>{const s=picker.value===''?null:saved[+picker.value];steps=s?s.steps.slice():[]; name.value=s?.name||'';draw();};
    const savePreset=button('save',tr('Keep on device','حفظ على الجهاز'),()=>{
      const n=name.value.trim();if(!n||!steps.length){msg.textContent=tr('Add steps and enter a name.','أضف خطوات وأدخل اسماً.');return;}
      const old=saved.findIndex(r=>r.name===n);
      if(old>=0 && picker.value!==String(old)){msg.textContent=tr('Name already in use.','الاسم مستخدم.');return;}
      if(old<0 && saved.length>=24){msg.textContent=tr('Remove a saved recipe first.','احذف مجموعة قديمة أولاً.');return;}
      saved=[{name:n,steps:steps.slice()},...saved.filter(s=>s.name!==n)];
      localStorage.setItem(store,JSON.stringify(saved));rebuild();picker.value='0';msg.textContent=tr('Saved locally','حُفظت محلياً');
    });
    lib.append(picker,name,savePreset,button('delete',tr('Forget','إزالة المحفوظ'),()=>{
      if(!picker.value)return;saved.splice(+picker.value,1);localStorage.setItem(store,JSON.stringify(saved));rebuild();picker.onchange();
    }));
    rebuild();draw();
    const file=el('input');file.type='file';file.accept='application/pdf,.pdf';file.multiple=true;file.hidden=true;
    const picked=fs=>{files=fs.filter(x=>isPdf(x.name));filesBox.textContent=files.length+' · '+files.map(x=>x.name).join('، ');};
    file.onchange=()=>picked([...file.files]);
    const choose=button('choose',tr('Pick PDFs','اختيار الملفات'),async()=>{
      if(!T){file.click();return;}
      const paths=await inv('pick_pdfs');if(paths?.length)picked(paths.map(p=>({_path:p,name:base(p)})));
    });
    body.append(lib,stepsBox,text,choices,el('p','rdNote',tr('Presets include entered text. Cleaning removes attachments, scripts, author names and properties. Resizing changes the drawing scale. Check the copies.','تشمل المجموعات المحفوظة النص المُدخل. يزيل التنظيف المرفقات والبرامج وأسماء المؤلفين والخصائص. يغيّر توحيد المقاس مقياس الرسم، فراجع النسخ.')),file,filesBox);
    const stop=button('stop',tr('Stop','إيقاف'),()=>{cancel=true;});stop.hidden=true;
    const start=action('run',tr('Run and save ZIP','تنفيذ وحفظ ZIP'),async()=>{
      D.canExport();
      if(busy||!steps.length||!files.length)throw Error(tr('Select steps and PDF files first.','اختر الخطوات والملفات أولاً.'));
      if(files.length>100)throw Error(tr('Use batches of up to 100 files.','اختر حتى 100 ملف في كل دفعة.'));
      const outputs=[],skipped=[],input=files.slice(),ops=steps.slice();
      const check=()=>{if(cancel||!d.open)throw Error(tr('Stopped','توقّف التنفيذ'));D.canExport();};
      active=busy=true;cancel=false;choose.disabled=true;body.inert=true;stop.hidden=false;let bytes=0;
      try{
        for(const [i,f] of input.entries()){
          check();msg.textContent=(i+1)+' / '+input.length+'  '+f.name;
          try{
            const data=await transform(await srcBytes(f),ops,check);check();
            if(bytes+data.length>180*1024*1024)throw Error(tr('Split into smaller batches','قسّم الملفات إلى دفعات أصغر'));
            const safe=f.name.replace(/[^\p{L}\p{N}. _-]/gu,'_').replace(/\.pdf$/i,'').slice(0,95);
            outputs.push({name:String(i+1).padStart(3,'0')+'-'+safe+'-rasm.pdf',data});bytes+=data.length;
          }catch(e){check();skipped.push(f.name+' — '+(e.message||String(e)).slice(0,145));}
          await new Promise(r=>setTimeout(r,0));
        }
        check();stop.hidden=true;
        if(outputs.length){
          await save(makeZip(outputs),'Rasm-results.zip',{ext:'zip',label:'ZIP',mime:'application/zip'});useOne();
        }
        msg.textContent=tr('Completed ','اكتمل ')+outputs.length+' / '+input.length+(skipped.length?'\n'+skipped.join('\n'):'');
      }finally{active=busy=false;body.inert=false;choose.disabled=false;stop.hidden=true;}
    },'pri');
    d.addEventListener('cancel',e=>{if(active){e.preventDefault();cancel=true;}});
    foot.append(choose,stop,start);
  }
  D.add('routines','Action recorder','تسجيل العمليات',editor,false,3);
})(window.RasmDesk);
