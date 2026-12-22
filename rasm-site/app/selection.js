/* Rectangular selection uses displayed page coordinates. Images are rendered
   from the requested tile only, never from a screen or the whole desktop. */
'use strict';
if (window.RasmDesk) (D => {
  const {el,tr,button,guard,protect,dialog,canExport}=D;
  let area=null;
  const pins=new Map();
  const clip=(v,a,b)=>Math.min(Math.max(v,a),b);
  // The web fallback may have rendered a landscape sheet in a portrait document.
  const size=(n,axis)=>{
    const canvas=!V.native && pages()[n-1]?._c;
    if(canvas && canvas._scale>0)return parseFloat(canvas.style[axis])/canvas._scale;
    return axis==='width'?pageW(n):pageH(n);
  };
  const width=n=>size(n,'width'), height=n=>size(n,'height');
  const png=c=>new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('PNG')),'image/png'));
  async function render(n,r,check,marks=true) {
    const W=width(n),[x,y,w,h]=r;
    if(![x,y,w,h,W].every(Number.isFinite)||w<=0||h<=0)throw Error(tr('Select a visible area','حدّد مساحة ظاهرة من الصفحة'));
    const sc=Math.min(5,Math.max(2.5,1450/Math.max(w,h)),4400/Math.max(w,h),Math.sqrt(6000000/(w*h)));
    const c=el('canvas'); c.width=Math.max(1,Math.round(sc*w));c.height=Math.max(1,Math.round(sc*h));
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    if(V.native){
      const bm=await rawBitmap(await inv('pdf_tile',{page:n-1,scale:sc,x:Math.floor(x*sc),y:Math.floor(y*sc),w:c.width,h:c.height}));
      try{check();ctx.drawImage(bm,0,0);}finally{bm.close();}
    } else {
      const pg=await V.doc.getPage(n);check();
      const scale=sc*W/pg.getViewport({scale:1}).width;
      const viewport=pg.getViewport({scale,offsetX:-x*sc,offsetY:-y*sc});
      await pg.render({canvasContext:ctx,viewport}).promise;check();
    }
    if(marks && V.ann.some(a=>a.p===n)){
      const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[x,y,w,h].join(' ')+'" width="'+c.width+'" height="'+c.height+'">'+annInner(n,true)+'</svg>';
      const im=await loadImg('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg));check();ctx.drawImage(im,0,0);
    }
    return c;
  }
  D.render=render;D.sheetSize=n=>[width(n),height(n)];
  // Native and OCR coordinates originate at the lower left. In the web viewer
  // use PDF.js's text transform and page rotation instead of assuming A4.
  async function glyphs(n,check) {
    if (V.native || ocrPage(n)) {const out=await pageText(n);check();return out;}
    const pg=await V.doc.getPage(n);check();
    const v=pg.getViewport({scale:width(n)/pg.getViewport({scale:1}).width});
    const {items}=await pg.getTextContent();check();
    const out=[],H=height(n);
    for(const item of items) {
      if(!item.str || !item.width)continue;
      const [a,b,c,d,x,y]=item.transform,sz=Math.hypot(a,b)||1,ht=Math.hypot(c,d)||sz,chars=[...item.str];
      const pt=(u,f)=>v.convertToViewportPoint(x+a/sz*u+c/ht*f,y+b/sz*u+d/ht*f);
      chars.forEach((t,i)=>{
        const j=item.dir==='rtl'?chars.length-1-i:i,dx=item.width/chars.length;
        const [l,z]=pt(j*dx,-ht*.15),[r,q]=pt((j+1)*dx,ht*.82);
        out.push([t,Math.min(l,r),H-Math.max(z,q),Math.max(l,r),H-Math.min(z,q)]);
      });
    }
    return out;
  }
  function grid(chars) {
    // Use box edges for gaps and line centres for rows. Preserve empty
    // intermediate columns when a row is missing a value.
    const lines=[],mid=c=>(c[2]+c[4])/2;
    for (const c of chars.filter(c=>c[3]>c[1]&&c[4]>c[2]&&c[0].trim()).sort((a,b)=>mid(b)-mid(a))) {
      const l=lines.at(-1),h=c[4]-c[2];
      if(!l || Math.abs(mid(c)-l.y)>.5*Math.min(h,l.h))lines.push({y:mid(c),h,chars:[c]});
      else l.chars.push(c);
    }
    const anchors=[];
    const rows=lines.map(l=>{
      const cells=[];
      for(const c of l.chars.sort((a,b)=>a[1]-b[1])) {
        let cell=cells.at(-1),gap=c[1]-(cell?.r||0);
        if(!cell||gap>l.h*1.22){cell={x:c[1],r:c[3],chars:[],h:l.h};cells.push(cell);}
        else if(gap>l.h*.18)cell.chars.push([' ',cell.r,c[2],c[1],c[4]]);
        cell.r=Math.max(c[3],cell.r);cell.chars.push(c);
      }
      for(const cell of cells) {
        cell.s=cleanText(fixRtl(cell.chars).map(c=>c[0]).join('')).trim();
        if(!anchors.some(x=>Math.abs(x-cell.x)<l.h*1.25)) anchors.push(cell.x);
      }
      return cells;
    });
    anchors.sort((a,b)=>a-b);
    const table=anchors.length<=64&&rows.some(r=>r.length>=2);
    return rows.map(row=>{
      if(!table)return row.map(c=>c.s).join('\t');
      const cols=[];
      for(const c of row){
        const i=anchors.findIndex(x=>Math.abs(x-c.x)<1.25*c.h);
        cols[Math.max(cols.length,i)]=c.s;
      }
      return cols.join('\t');
    }).join('\n');
  }
  function stats(text) {
    const nums=text.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/٫/g,'.').replace(/٬/g,',').replace(/−/g,'-')
      .split(/\s+/).filter(s=>/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s)).map(s=>+s.replace(/,/g,'')).filter(Number.isFinite);
    if(!nums.length)return '';
    const sum=nums.reduce((a,b)=>a+b,0),fmt=x=>x.toLocaleString('en-US',{maximumFractionDigits:6});
    return tr('Numbers','الأعداد')+'  '+nums.length+'   ·   '+tr('Sum','المجموع')+'  '+fmt(sum)+'   ·   '+tr('Average','المتوسط')+'  '+fmt(sum/nums.length);
  }
  function units(initial=1) {
    const {body,msg}=dialog('rdUnits',tr('Convert units','تحويل الوحدات'));
    const val=el('input');val.type='number';val.value=initial;val.step='any';val.setAttribute('aria-label',tr('Value','القيمة'));
    const groups=[{mm:.001,cm:.01,m:1,km:1000,ft:.3048,in:.0254},{'m²':1,'ft²':.09290304,'ha':10000},{'m³':1,L:.001,'ft³':.028316846592},{g:.001,kg:1,t:1000,lb:.45359237},{Pa:1,kPa:1000,MPa:1e6,bar:1e5,psi:6894.757293}];
    const a=el('select'),b=el('select');a.setAttribute('aria-label',tr('From','من'));b.setAttribute('aria-label',tr('To','إلى'));
    for(const g of groups)for(const k in g)a.add(new Option(k,k));
    const reset=()=>{b.replaceChildren();for(const k in groups.find(x=>a.value in x))b.add(new Option(k,k));b.selectedIndex=1;};
    const update=()=>{const g=groups.find(x=>a.value in x);msg.textContent=val.value?Number((val.value*g[a.value]/g[b.value]).toPrecision(10))+' '+b.value:'';};
    const row=el('div','rdChoices');row.append(val,a,el('span','',tr('to','إلى')),b);body.append(row);
    a.onchange=()=>{reset();update();};b.onchange=val.oninput=update;reset();update();
  }
  function stop() {
    if(area){area.controller.abort();area.box?.remove();area=null;viewer.classList.remove('rdPicking');toast('');}
  }
  D.stopArea=stop;
  D.cleanups.add(all=>{
    if(area&&(all||area.doc!==V.doc||area.tab!==curTab))stop();
    for (const [p,t] of pins)if(all||!TABS.includes(t)){p.remove();pins.delete(p);}
  });
  function start(pinOnly=false) {
    const check=guard();stop();if(typeof extractStop==='function')extractStop();setTool('select');
    const state=area={doc:V.doc,tab:curTab,controller:new AbortController()};
    const on=(s,fn)=>window.addEventListener(s,fn,{capture:true,signal:state.controller.signal});
    const cancel=e=>{if(!e||e.key==='Escape'){e?.preventDefault();e?.stopImmediatePropagation();stop();}};
    viewer.classList.add('rdPicking');
    toast(tr('Drag a box on a page. Esc cancels.','اسحب مستطيلاً على الصفحة. اضغط Esc للإلغاء.'),0,{label:tr('Cancel','إلغاء'),fn:stop});
    on('blur',e=>{if(e.target===window)stop();});on('pointercancel',()=>stop());on('keydown',cancel);
    on('pointerdown',e=>{
      const pg=e.target.closest('#viewer .pg');
      if(!pg||e.button!==0){stop();return;}
      e.preventDefault();e.stopImmediatePropagation();
      if(state.box){stop();return;}
      const box=state.box=el('div','extBox'),n=+pg.dataset.n,r=pg.getBoundingClientRect();
      pg.append(box);
      const dx=e=>clip(e.clientX-r.left,0,r.width),dy=e=>clip(e.clientY-r.top,0,r.height);
      const x=dx(e),y=dy(e),sx=width(n)/r.width,sy=height(n)/r.height;
      const move=ev=>{
        const left=Math.min(x,dx(ev)),top=Math.min(y,dy(ev)),w=Math.abs(dx(ev)-x),h=Math.abs(dy(ev)-y);
        Object.assign(box.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
        return [left*sx,top*sy,w*sx,h*sy];
      };
      on('pointermove',move);
      on('pointerup',ev=>{
        const rect=move(ev),r2=pg.getBoundingClientRect();stop();
        if(!pg.isConnected||Math.abs(r.top-r2.top)+Math.abs(r.left-r2.left)+Math.abs(r.width-r2.width)>2)return;
        if(rect[2]/sx<5 || rect[3]/sy<5)return toast(tr('Select a larger area','حدّد مساحة أكبر'));
        D.run(()=>{check();return capture(n,rect,pinOnly);});
      });
    });
  }
  function pin(cv,n) {
    const tab=curTab;
    if(pins.size>=4)throw Error(tr('Close a pinned area first.','أغلق إحدى اللقطات المثبتة أولاً.'));
    const p=el('section','rdPin'),bar=el('div','rdPinBar'),title=tab.name+' · '+n,wrap=el('div','rdPic');
    p.dataset.keep='';p.setAttribute('aria-label',tr('Snapshot of ','لقطة من ')+title);
    const remove=()=>{pins.delete(p);p.remove();};
    const src=button('source',title,async()=>{
      if(!TABS.includes(tab))return remove();
      if(tab!==curTab)await openTab(tab.f);
      if(curTab===tab && V.doc && n<=V.doc.numPages)goTo(n);
    });
    src.title=tr('Return to source page','عودة إلى صفحة المصدر');
    let z=1;const zoom=f=>{z=clip(z*f,.5,6);cv.style.width=z*100+'%';};
    bar.append(el('span','','⠿'),src,button('smaller','−',()=>zoom(1/1.3)),button('larger','+',()=>zoom(1.3)),button('close','✕',remove));
    [tr('Zoom out','تصغير'),tr('Zoom in','تكبير'),tr('Close','إغلاق')].forEach((v,i)=>bar.children[i+2].setAttribute('aria-label',v));
    wrap.append(cv);p.append(bar,wrap);document.body.append(p);
    const pos=(x,y)=>{p.style.left=clip(x,0,Math.max(0,innerWidth-p.offsetWidth))+'px';p.style.top=clip(y,0,Math.max(0,innerHeight-p.offsetHeight))+'px';};
    const i=pins.size;pos(innerWidth-p.offsetWidth-22-i*25,105+34*i);pins.set(p,tab);
    bar.onpointerdown=e=>{
      if(e.target.closest('button'))return;
      const x=e.clientX-p.offsetLeft,y=e.clientY-p.offsetTop;bar.setPointerCapture(e.pointerId);
      bar.onpointermove=ev=>pos(ev.clientX-x,ev.clientY-y);
      bar.onlostpointercapture=()=>{bar.onpointermove=null;};
    };
    p.onpointerdown=()=>{for(const a of pins.keys())a.style.zIndex=a===p?25:24;};
    p.reposition=()=>pos(p.offsetLeft,p.offsetTop);
  }
  window.addEventListener('resize',()=>pins.forEach((_,p)=>p.reposition()));
  async function capture(n,r,pinOnly,selected) {
    const check=guard();protect(n);
    const cv=await render(n,r,check);check();protect(n);
    if(pinOnly)return pin(cv,n);
    let text=selected;
    if(text==null){
      const [x,y,w,h]=r,H=height(n);
      const chars=await glyphs(n,check).catch(()=>[]);check();
      text=grid(chars.filter(c=>c[1]>=x-.3&&c[3]<=x+w+.3&&H-c[4]>=y-.3&&H-c[2]<=y+h+.3));
    }
    inspect(n,r,cv,text,check);
  }
  function inspect(n,r,c,text,check) {
    const {body,foot,action,close,d,msg}=dialog('rdInspect',tr('Smart selection','تحديد ذكي'),V.src.name+'  ·  '+tr('Page ','صفحة ')+n);
    const edit=el('textarea'),info=el('div','rdStats'),panel=el('div','rdChoices'),pic=el('div','rdPreview');
    edit.value=text;edit.dir='auto';edit.placeholder=tr('No text detected. Try OCR.','لم يُكتشف نص. جرّب استخراج النص من الصورة.');edit.setAttribute('aria-label',tr('Review text','مراجعة النص'));
    const live=()=>{check();protect(n);if(!d.open)throw Error('Closed');};
    function update(){
      info.textContent=stats(edit.value);
      info.hidden=!info.textContent||(/\p{L}/u.test(edit.value)&&!edit.value.includes('\t'));
    }
    update();edit.oninput=update;
    const original=el('canvas');original.width=c.width;original.height=c.height;original.getContext('2d').drawImage(c,0,0);
    const toggle=el('label','rdRow',tr('Make white transparent','اجعل الأبيض شفافاً')),white=el('input');
    white.type='checkbox';toggle.append(white);white.onchange=()=>{c.getContext('2d').drawImage(original,0,0);if(white.checked)rmWhite(c);};
    pic.append(c);body.append(pic,toggle,edit,info,el('p','rdNote',tr('Check the columns and figures. Tabs separate cells. Totals include every standalone number.','راجع الأعمدة والأرقام. تفصل علامة الجدولة بين الخلايا. يشمل المجموع كل رقم مستقل.')),panel);
    const stem=V.src.name.replace(/\.pdf$/i,'')+'-p'+n;
    const copied=async t=>{live();msg.textContent=await copyText(t)?tr('Copied','تم النسخ'):tr('Select the text and use Ctrl+C','حدّد النص واضغط Ctrl+C');};
    function rows() {
      const data=edit.value.trimEnd().replace(/\r/g,'').split('\n').map(line=>line.split(/\t| {3,}/));
      if(!edit.value.trim())throw Error(edit.placeholder);
      if(data.length>50000 || data.some(row=>row.length>1024||row.some(v=>v.length>32767)))throw Error(tr('Use a smaller selection.','حدّد جزءاً أصغر.'));
      return data;
    }
    panel.append(action('excel',tr('Save Excel','حفظ Excel'),async()=>{
      live();canExport();
      await save(reviewWorkbook(rows()),stem+'.xlsx',{ext:'xlsx',label:'Excel',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    }),action('table',tr('Copy table','نسخ الجدول'),()=>{
      const safe=v=>/^[\s\u200e\u200f]*[=+@\-\uFF1D\uFF0B\uFF0D\uFF20]/.test(v)&&!/^[-+]?\d+(\.\d+)?$/.test(v.trim())?"'"+v:v;
      return copied(rows().map(row=>row.map(safe).join('\t')).join('\n'));
    }),action('ref',tr('Copy PDF reference','نسخ مرجع PDF'),()=>copied(encodeURIComponent(V.src.name)+'#page='+n+'&zoom=150,'+Math.round(r[0])+','+Math.round(r[1]))),
    action('pdf',tr('Area to PDF','المنطقة إلى PDF'),async()=>{
      live();canExport();const pdf=await PDFDocument.create(),p=pdf.addPage(r.slice(2));
      const im=await pdf.embedPng(await (await png(c)).arrayBuffer());p.drawImage(im,{x:0,y:0,width:r[2],height:r[3]});
      const bytes=await pdf.save();live();await save(bytes,stem+'-area.pdf');
    }),action('png',T?tr('PNG in ZIP','صورة PNG مضغوطة'):tr('Save PNG','حفظ PNG'),async()=>{
      live();canExport();const data=new Uint8Array(await (await png(c)).arrayBuffer());live();
      return T?save(makeZip([{name:'selection.png',data}]),stem+'.zip',{ext:'zip',label:'ZIP',mime:'application/zip'}):save(data,stem+'.png',{ext:'png',label:'PNG',mime:'image/png'});
    }));
    if(!licLocked)panel.prepend(action('ocr',tr('Read area (OCR)','استخراج النص OCR'),async()=>{
      live();canExport();if(tJob)throw Error(tr('Busy','جارٍ تنفيذ مهمة'));
      const rev=edit.value;msg.textContent=tr('Reading the image…','جارٍ قراءة الصورة…');
      const w=await ocrWorker('ara+eng');
      try{
        live();const {data}=await w.recognize(original,{},{blocks:true,text:true});live();
        const t=grid(ocrWords(data).map(o=>[o.t,o.b[0],-o.b[3],o.b[2],-o.b[1]]))||data.text.trim();
        if(edit.value!==rev || !t)throw Error(tr('No change. Check the image or your edits.','لم يتغيّر النص. راجع الصورة أو تعديلاتك.'));
        edit.value=t;update();useOne();msg.textContent=tr('Check the result before copying.','راجع النتيجة قبل النسخ.');
      }finally{await w.terminate();}
    }));
    if(window.Translator?.availability)panel.append(action('translate',tr('Translate locally','ترجمة محلية'),async()=>{
      live();const s=edit.value,opts=ocrArabic(s)?{sourceLanguage:'ar',targetLanguage:'en'}:{sourceLanguage:'en',targetLanguage:'ar'};
      if(await Translator.availability(opts)!=='available')throw Error(tr('No local model available','نموذج الترجمة المحلية غير متوفر'));
      const model=await Translator.create(opts);
      try{const t=await model.translate(s);live();if(edit.value===s){edit.value=t;update();}}finally{model.destroy();}
    }));
    foot.append(action('image',tr('Copy image','نسخ الصورة'),async()=>{live();await D.copyImage(c);msg.textContent=tr('Copied','تم النسخ');}),
      action('text',tr('Copy text','نسخ النص'),()=>copied(edit.value)),
      action('pin',tr('Pin snapshot','تثبيت اللقطة'),()=>{live();pin(c,n);close();},'pri'));
  }
  D.menus.push((item,n,a)=>{
    if(a && annText(a))item('pin-note','Pin note','تثبيت الملاحظة',()=>{
      const box=bboxOf(a),W=width(n),H=height(n);
      const x=Math.max(0,box[0]-4),y=Math.max(0,H-box[3]-4);
      return D.run(()=>capture(n,[x,y,Math.min(W,box[2]+4)-x,Math.min(H,H-box[1]+4)-y],true));
    });
    if(a)return;
    const lines=selLines(n);
    if(lines.length){
      const W=width(n),H=height(n);
      const l=Math.max(0,Math.min(...lines.map(v=>v.l))-2),y=Math.max(0,H-Math.max(...lines.map(v=>v.t))-2);
      const r=[l,y,Math.min(W,Math.max(...lines.map(v=>v.r))+2)-l,Math.min(H,H-Math.min(...lines.map(v=>v.b))+2)-y];
      const value=selText().trim();
      item('inspect','Copy as…','نسخ كـ…',()=>D.run(()=>capture(n,r,false,selText())));
      if(value && value.length<180 && !value.includes('\n')){
        item('lookup','Find selection','بحث عن التحديد',()=>{showFind();$('#q').value=value;find(value);});
        if(/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value))item('convert','Convert units','تحويل الوحدات',()=>units(+value));
      }
      if(value && !V.locked && !licLocked && V.sec?.modify!==false){
        item('highlight','Highlight selection','تظليل التحديد',()=>D.run(()=>{
          D.writable();
          addAnn(hlNew({type:'hl',p:n,rects:lines.map(g=>[g.l,g.b,g.r,g.t]),c:'#ffd85e'}));clearSel();
        }));
        for(const [k,type,en,ar] of [['underline','ul','Underline selection','تسطير التحديد'],['strike','st','Strike through selection','شطب التحديد']])
          item(k,en,ar,()=>D.run(()=>{
            D.writable();
            addAnn({type,p:n,rects:lines.map(g=>[g.l,g.b,g.r,g.t]),c:V.color});clearSel();
          }));
      }
      if(/^https:\/\/[^\s]+$/i.test(value)){
        item('url','Copy link','نسخ الرابط',()=>copyText(value));
        if(POL.network)item('openlink','Open link…','فتح الرابط…',()=>D.run(async()=>{
          const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return;
          if(await askChoice(tr('Open link in a browser?','فتح الرابط في المتصفح؟'),u.href,[{label:tr('Cancel','إلغاء'),v:'no'},{label:tr('Open','فتح'),v:'yes',pri:true}])!=='yes')return;
          if(!T)window.open(u.href,'_blank','noopener,noreferrer');
          else try{await T.opener.openUrl(u.href);}catch(_){toast(tr('This link cannot be opened here. Use Copy link.','تعذر فتح الرابط هنا. استخدم نسخ الرابط.'));}
        }));
      }
    }
    item('smart','Smart selection','تحديد ذكي',()=>D.act('smart'));
    item('pin','Pin an area','تثبيت جزء من الصفحة',()=>D.act('pin'));
    item('actions','Quick actions','إجراءات سريعة',()=>D.act('home'));
  });
  D.add('smart','Smart selection','تحديد ذكي',()=>start(),true,1);
  D.add('pin','Pin an area','تثبيت جزء من الصفحة',()=>start(true),true,2);
  D.add('units','Convert units','تحويل الوحدات',units,false);
})(window.RasmDesk);
