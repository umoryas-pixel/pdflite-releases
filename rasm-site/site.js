(function(){
const P=window.PL||{},$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const T={en:{
 nav_features:'Features',nav_pricing:'Pricing',nav_faq:'FAQ',nav_dl:'Download',
 h1:'Rasm: PDF markup and measure.',lead:'The PDF app that opens instantly. Mark up, measure, sign. A fast, minimal PDF app for Windows with everything site teams need: markup, measuring, stamps, signatures, merge, split, compress and OCR. Your files never leave your computer.',
 cta_dl:'Download for Windows',cta_buy:'Buy a license',cta_price:'See pricing',sar:'SAR',p_soon:'Online purchase coming soon',p_soon_note:'Online purchase opens soon. To buy now, message us on WhatsApp.',wa_msg:'Hi, I would like to buy Rasm',hero_note:'60-day free trial · no account · no card needed',
 f_h:'Everything you need, nothing you don\'t',f_s:'Built for people who review drawings and documents all day.',
 f1t:'Instant and light',f1p:'Opens big drawings in a blink and stays smooth while zooming, even on older PCs.',
 f2t:'Markup that sticks',f2p:'Highlight, pen, text, callouts with arrows, shapes. Save a new PDF with your markup included.',
 f3t:'Measure and count',f3p:'Set the scale once, then measure lengths and areas, or count items directly on the drawing.',
 f4t:'Stamps and signatures',f4p:'Approved, Rejected, For Construction and your own stamps. Draw, type or upload your signature.',
 f5t:'PDF tools',f5p:'Merge, split, extract, rotate, compress, turn images into PDF, PDF into pictures, page numbers and watermarks.',
 f6t:'OCR in English and Arabic',f6p:'Read scanned pages so you can search and copy their text. It runs on your PC.',
 f7t:'Tabs',f7p:'Keep several PDFs open in one window and switch between them with Ctrl+Tab.',
 f8t:'Arabic and English',f8p:'A full Arabic interface with right-to-left layout. Switch any time.',
 f9t:'Private by design',f9p:'Everything is processed on your computer. Nothing is uploaded.',
 h_s:'Get started in a minute',h1t:'Download and install',h1p:'Run the installer. Windows 10 and 11.',h2t:'Try it free for 60 days',h2p:'Every feature is unlocked during the trial.',h3t:'Buy a license when ready',h3p:'Buy a license when you are ready, then activate it from inside Rasm.',
 p_h:'Simple pricing',p_s:'60-day free trial, no card needed. 14-day refund.',p_per:'one-time',p_year:'per year',p_user:'per user, per year',pl_a:'Annual',pl_a1:'2 devices',pl_a2:'All updates while subscribed',pl_p:'Lifetime',pl_p_tag:'Pay once',pl_p1:'One year of updates included; keeps working forever',pl_b:'Business',pl_b1:'One code activates every employee; IT can deploy it by policy',th_team:'Payment received. We emailed your company activation code. Your team page shows the code, the seats in use, and lets you free a seat:',th_team_btn:'Open your team page',pl_u:'Have a lifetime license? Renew a year of updates for 69 SAR ($18.40).',pl_u_btn:'Renew updates',m_org:'Company name',m_seats:'Users:',m_upd:'Enter the email of your lifetime license.',e_upd:'No lifetime license was found for this email.',e_seats:'Choose between 1 and 500 users.',th_v2:'Payment received. Rasm activates itself within a few seconds if you bought from inside the app. On any other computer: open Rasm, click the Trial badge, then "Sign in with email" with the email you used. We sent you the same steps by email.',th_upd:'Payment received. Your lifetime license now includes one more year of updates. Rasm picks it up by itself.',th_rev:'We received your payment and are checking it. You will get an email shortly.',
 pl_f:'Founders',pl_f_tag:'First 100 buyers only',pl_f1:'Same as Standard, at the launch price',pl_s:'Standard',pl_s_tag:'Most popular',pl_s1:'2 devices',pl_t:'Team',pl_t1:'5 licenses for your office or site team',
 p1:'Every feature, no limits',p2:'All 0.x and 1.x updates',p4:'Instant activation after payment',p_btn:'Buy now',p_note:'Pay securely by card, Apple Pay, Google Pay or PayPal. You are charged in US dollars; any VAT or sales tax where you live is shown at checkout.',p_wa:'In Saudi Arabia? Pay by mada, STC Pay or bank transfer on WhatsApp',
 q_h:'Questions',
 q1:'What happens after the 60-day trial?',a1:'You can keep opening your files, but markup and tools lock until you add a license key.',
 q2:'How do I activate Rasm?',a2:'A purchase from the app activates it automatically. On another device, click the Trial badge and sign in with the purchase email. For Business, use the code from your team administrator.',
 q3:'Is my data safe?',a3:'Your PDFs stay on your computer. We only keep the email you give us to deliver the license.',
 q4:'Does it work on phones and tablets?',a4:'Yes, there is a browser version you can add to your home screen.',
 q5:'Can I get a refund?',a5:'Yes, within 14 days of payment if it does not work for you. See the refund policy.',
 m_h:'Buy Rasm',m_p:'Enter your email. You will use it to activate Rasm on your computers.',m_email:'Your email',m_go:'Continue to payment',m_cancel:'Cancel',
 e_mail:'Please enter a valid email address.',e_srv:'The payment service is not available right now. Please try again or contact us on WhatsApp.',e_wait:'Please wait…',
 f_terms:'Terms',f_priv:'Privacy',f_ref:'Refunds',f_help:'Support on WhatsApp',f_app:'Use in browser',
 th_h:'Thank you!',th_wait:'Confirming your payment…',th_ok:'Payment received. Here is your license key:',th_copy:'Copy key',th_copied:'Copied',
 th_how:'How to activate',th_1:'Open Rasm.',th_2:'Click the "Trial" label at the top (or Tools → License).',th_3:'Paste the key and press Activate.',
 th_mail:'We also sent the key to your email. Keep it somewhere safe.',th_auto:'Rasm will activate itself within a few seconds. You can close this page. The key below is only a backup.',th_bad:'We could not confirm this payment yet. If you paid, wait a minute and refresh, or message us on WhatsApp with your email.',th_none:'No payment found. Go back to the website to buy a license.',th_home:'Back to the website',pay_h:'Secure checkout',pay_wait:'Opening the secure payment window…',pay_again:'Open the payment window',pay_closed:'The payment window was closed. Nothing was charged unless you finished paying.',pay_bad:'This payment link is not valid any more. Go back to the website and press Buy again.',pay_badges:'Paddle is the reseller of record: it handles the payment, the receipt and any VAT.'
},ar:{
 nav_features:'المميزات',nav_pricing:'الأسعار',nav_faq:'الأسئلة',nav_dl:'تنزيل',
 h1:'رسم: تعليق وقياس على ملفات PDF.',lead:'رسم: تطبيق PDF سريع للتعليق والقياس والتوقيع. برنامج PDF سريع وبسيط لنظام ويندوز، فيه كل ما يحتاجه فريق الموقع: تعليقات وقياس وأختام وتواقيع ودمج وتقسيم وضغط وتعرّف على النصوص. ملفاتك لا تغادر جهازك.',
 cta_dl:'تنزيل لويندوز',cta_buy:'شراء ترخيص',cta_price:'اطّلع على الأسعار',sar:'ريالاً',p_soon:'الشراء الإلكتروني قريباً',p_soon_note:'يُفتح الشراء الإلكتروني قريباً. وللشراء الآن راسلنا على واتساب.',wa_msg:'السلام عليكم، أرغب في شراء ترخيص Rasm',hero_note:'تجربة مجانية 60 يوماً · بدون حساب · بدون بطاقة',
 f_h:'كل ما تحتاجه دون زيادة',f_s:'مصمم لمن يراجع المخططات والمستندات طوال اليوم.',
 f1t:'سريع وخفيف',f1p:'يفتح المخططات الكبيرة في لحظة ويبقى سلساً عند التكبير حتى على الأجهزة القديمة.',
 f2t:'تعليقات تبقى',f2p:'تظليل وقلم ونص وتعليقات بأسهم وأشكال. احفظ ملف PDF جديداً يتضمن تعليقاتك.',
 f3t:'قياس وعدّ',f3p:'اضبط المقياس مرة واحدة ثم قِس الأطوال والمساحات أو عدّ العناصر على المخطط مباشرة.',
 f4t:'أختام وتواقيع',f4p:'معتمد، مرفوض، للتنفيذ وأختامك الخاصة. ارسم توقيعك أو اكتبه أو ارفعه كصورة.',
 f5t:'أدوات PDF',f5p:'دمج وتقسيم واستخراج وتدوير وضغط، وتحويل الصور إلى PDF والعكس، وأرقام الصفحات والعلامات المائية.',
 f6t:'التعرف على النص عربي وإنجليزي',f6p:'اقرأ الصفحات الممسوحة ضوئياً لتبحث فيها وتنسخ نصها. يعمل على جهازك.',
 f7t:'تبويبات',f7p:'افتح عدة ملفات PDF في نافذة واحدة وتنقّل بينها بـ Ctrl+Tab.',
 f8t:'عربي وإنجليزي',f8p:'واجهة عربية كاملة بتخطيط من اليمين لليسار. بدّل متى شئت.',
 f9t:'خصوصية كاملة',f9p:'كل المعالجة على جهازك ولا يُرفع أي شيء.',
 h_s:'ابدأ خلال دقيقة',h1t:'نزّل وثبّت',h1p:'شغّل المثبّت. يعمل على ويندوز 10 و11.',h2t:'جرّبه مجاناً 60 يوماً',h2p:'كل المميزات مفتوحة خلال التجربة.',h3t:'اشترِ الترخيص عندما تكون جاهزاً',h3p:'اشترِ الترخيص متى شئت، ثم فعّله من داخل البرنامج.',
 p_h:'أسعار واضحة',p_s:'تجربة مجانية 60 يوماً بلا بطاقة. استرجاع خلال 14 يوماً.',p_per:'دفعة واحدة',p_year:'في السنة',p_user:'لكل مستخدم في السنة',pl_a:'سنوي',pl_a1:'جهازان',pl_a2:'كل التحديثات طوال الاشتراك',pl_p:'دائم',pl_p_tag:'ادفع مرة واحدة',pl_p1:'سنة تحديثات مشمولة، ويبقى يعمل للأبد',pl_b:'الشركات',pl_b1:'رمز واحد يفعّل كل الموظفين، ويمكن لتقنية المعلومات نشره بالسياسة',th_team:'تم استلام الدفع، وأرسلنا رمز تفعيل شركتك إلى بريدك. وفي صفحة فريقك تجد الرمز والمقاعد المستخدمة وتحرير أي مقعد:',th_team_btn:'افتح صفحة فريقك',pl_u:'لديك ترخيص دائم؟ جدّد سنة تحديثات بـ 69 ريالاً (18.40 دولاراً).',pl_u_btn:'تجديد التحديثات',m_org:'اسم الشركة',m_seats:'عدد المستخدمين:',m_upd:'أدخل بريد ترخيصك الدائم.',e_upd:'لم نجد ترخيصاً دائماً بهذا البريد.',e_seats:'اختر من 1 إلى 500 مستخدم.',th_v2:'تم استلام الدفع. إن اشتريت من داخل Rasm فسيتفعّل بنفسه خلال ثوانٍ. وعلى أي حاسوب آخر: افتح Rasm، وانقر شارة «تجربة»، ثم «تسجيل الدخول بالبريد» بالبريد الذي استخدمته. أرسلنا إليك الخطوات نفسها بالبريد.',th_upd:'تم استلام الدفع. أصبح ترخيصك الدائم يشمل سنة تحديثات إضافية، وسيلتقطها Rasm بنفسه.',th_rev:'استلمنا دفعتك ونراجعها الآن، وسيصلك بريد قريباً.',
 pl_f:'المؤسسون',pl_f_tag:'لأول 100 مشترٍ فقط',pl_f1:'مثل القياسية بسعر الإطلاق',pl_s:'القياسية',pl_s_tag:'الأكثر طلباً',pl_s1:'جهازان',pl_t:'الفريق',pl_t1:'5 تراخيص لمكتبك أو فريق الموقع',
 p1:'كل المميزات بلا حدود',p2:'كل تحديثات 0.x و1.x',p4:'تفعيل فوري بعد الدفع',p_btn:'اشترِ الآن',p_note:'ادفع بأمان بالبطاقة أو Apple Pay أو Google Pay أو PayPal. يُحتسب المبلغ بالدولار الأمريكي، وتظهر أي ضريبة قيمة مضافة في بلدك عند الدفع.',p_wa:'في السعودية؟ ادفع بمدى أو STC Pay أو التحويل البنكي عبر واتساب',
 q_h:'الأسئلة الشائعة',
 q1:'ماذا يحدث بعد انتهاء التجربة؟',a1:'تستطيع فتح ملفاتك، لكن التعليقات والأدوات تُقفل حتى تضيف مفتاح الترخيص.',
 q2:'كيف أفعّل الترخيص؟',a2:'إذا اشتريت من داخل رسم يتفعّل تلقائيًا. على جهاز آخر انقر شارة التجربة وسجّل الدخول ببريد الشراء. للشركات استخدم رمز التفعيل الذي يقدمه مسؤول الفريق.',
 q3:'هل بياناتي آمنة؟',a3:'ملفات PDF تبقى على جهازك. نحتفظ فقط بالبريد الذي تعطينا إياه لإرسال الترخيص.',
 q4:'هل يعمل على الجوال والتابلت؟',a4:'نعم، توجد نسخة للمتصفح يمكن إضافتها إلى الشاشة الرئيسية.',
 q5:'هل يمكنني استرجاع المبلغ؟',a5:'نعم، خلال 14 يوماً من الدفع إن لم يناسبك. راجع سياسة الاسترجاع.',
 m_h:'شراء Rasm',m_p:'أدخل بريدك الإلكتروني، وبه تفعّل Rasm على أجهزتك.',m_email:'بريدك الإلكتروني',m_go:'المتابعة إلى الدفع',m_cancel:'إلغاء',
 e_mail:'يرجى إدخال بريد إلكتروني صحيح.',e_srv:'خدمة الدفع غير متاحة الآن. حاول مرة أخرى أو راسلنا على واتساب.',e_wait:'يرجى الانتظار…',
 f_terms:'الشروط',f_priv:'الخصوصية',f_ref:'الاسترجاع',f_help:'الدعم عبر واتساب',f_app:'استخدمه من المتصفح',
 th_h:'شكراً لك!',th_wait:'جارٍ تأكيد الدفع…',th_ok:'تم استلام الدفع. هذا هو مفتاح الترخيص:',th_copy:'نسخ المفتاح',th_copied:'تم النسخ',
 th_how:'طريقة التفعيل',th_1:'افتح Rasm.',th_2:'انقر على كلمة «تجربة» في الأعلى (أو الأدوات ← الترخيص).',th_3:'الصق المفتاح واضغط «تفعيل».',
 th_mail:'أرسلنا المفتاح أيضاً إلى بريدك. احتفظ به في مكان آمن.',th_auto:'سيفعّل Rasm نفسه خلال ثوانٍ. يمكنك إغلاق هذه الصفحة. المفتاح أدناه للاحتياط فقط.',th_bad:'لم نتمكن من تأكيد الدفع بعد. إذا دفعت فانتظر دقيقة وحدّث الصفحة، أو راسلنا على واتساب مع بريدك.',th_none:'لا توجد عملية دفع. ارجع إلى الموقع لشراء ترخيص.',th_home:'العودة إلى الموقع',pay_h:'دفع آمن',pay_wait:'جارٍ فتح نافذة الدفع الآمن…',pay_again:'فتح نافذة الدفع',pay_closed:'أُغلقت نافذة الدفع. لن يُخصم شيء ما لم تُكمل الدفع.',pay_bad:'رابط الدفع هذا لم يعد صالحاً. ارجع إلى الموقع واضغط «شراء» من جديد.',pay_badges:'Paddle هي البائع المعتمد: تتولى الدفع والإيصال وأي ضريبة.'
}};
try{const dv=new URLSearchParams(location.search).get('d');if(/^[a-z2-7]{20,40}$/.test(dv||''))localStorage.setItem('pl_dev',dv)}catch(e){}
let L='en';try{L=localStorage.plsite||((navigator.language||'').toLowerCase().startsWith('ar')?'ar':'en')}catch(e){}
function setLang(l){L=l;try{localStorage.plsite=l}catch(e){}
 document.documentElement.lang=l;document.documentElement.dir=l==='ar'?'rtl':'ltr';
 $$('[data-t]').forEach(e=>{const v=T[l][e.dataset.t];if(v!=null)e.textContent=v});
 $$('[data-p]').forEach(e=>{const v=T[l][e.dataset.p];if(v!=null)e.placeholder=v});
 $$('.lang').forEach(b=>b.textContent=l==='ar'?'English':'العربية');
 $$('img[data-shot]').forEach(i=>i.src='img/app-'+l+'.png');
 $$('[data-wa-buy]').forEach(a=>a.href='https://wa.me/'+P.WHATSAPP+'?text='+encodeURIComponent(T[l].wa_msg));
 /* legal page: the Arabic headings carry ar- ids, so #terms, #privacy and #refund also work in Arabic */
 $$('.amt').forEach(e=>e.dir=l==='ar'?'rtl':'ltr');
 if($('#buyDlg')?.open)orderSummary();
 legalJump();
 }
function legalJump(){const hs=location.hash.slice(1);if(/^(terms|privacy|refund|contact)$/.test(hs)){const t=document.getElementById(L==='ar'?'ar-'+hs:hs);if(t)setTimeout(()=>t.scrollIntoView(),0)}}
addEventListener('hashchange',legalJump);
window.plT=k=>T[L][k];window.plLang=()=>L;window.plSetLang=setLang;
$$('.lang').forEach(b=>b.onclick=()=>setLang(L==='ar'?'en':'ar'));
$$('[data-dl]').forEach(a=>a.href=P.DOWNLOAD);$$('[data-app]').forEach(a=>a.href=P.APP);
$$('[data-wa]').forEach(a=>a.href='https://wa.me/'+P.WHATSAPP);
/* Founders plan only while places are left */
if(P.API&&P.PROVIDER!=='paddle')fetch(P.API+'/api/plans').then(r=>r.json()).then(j=>{const f=$('#plan-founders');if(f&&j&&j.founders&&j.founders.available)f.hidden=false}).catch(()=>{});
/* checkout */
/* F-04: no payment server configured, no online checkout: the Buy buttons go, WhatsApp stays */
if(!P.API){
 $$('[data-buy]').forEach(b=>{
  if(!b.dataset.buy){b.removeAttribute('data-buy');b.href='#pricing';b.dataset.t='cta_price';return}            // hero: Buy a license -> See pricing
  if(b.classList.contains('btn')){const s=document.createElement('div');s.className='soon';s.dataset.t='p_soon';b.replaceWith(s);return}
  b.hidden=true});                                                                 // Renew updates link
 $$('.pay').forEach(e=>e.hidden=true);
 $$('.note[data-t="p_note"]').forEach(e=>e.dataset.t='p_soon_note');
}
const storeBuyer=new URLSearchParams(location.search).get('channel')==='store';
const dlg=P.API?$('#buyDlg'):null;
let PLAN='';
// A generic #buy link never implies an order or a default plan.
const paddlePlans=['annual','perpetual','business','updates'];
function choosePlan(){
 const section=$('#pricing');
 if(!section)return;
 section.scrollIntoView({block:'start'});section.focus({preventScroll:true});
}
function orderSummary(){
 const out=$('#bSummary');if(!out||!PLAN)return;
 const tr=T[L];
 if(PLAN==='updates'){out.textContent=tr.pl_u;return}
 const button=$('[data-buy="'+PLAN+'"]'),card=button&&button.closest('.price');
 if(!card){out.textContent='';return}
 const price=card.querySelector('.amt'),period=price&&price.nextElementSibling;
 const name=card.querySelector('[data-t^="pl_"]');
 const label=PLAN==='perpetual'?tr.pl_p:name&&name.textContent;
 const parts=[label,price&&price.textContent.trim(),period&&period.textContent.trim()];
 if(PLAN==='business')parts.push(tr.m_seats+' '+$('#bSeats').value);
 out.textContent=parts.filter(Boolean).join(' · ');
}
const seatField=$('#bSeats');if(seatField)seatField.oninput=orderSummary;
if(dlg)dlg.addEventListener('close',()=>{PLAN='';});
$$('[data-buy]').forEach(b=>b.onclick=e=>{
 e.preventDefault();
 const plan=b.dataset.buy;
 if(!dlg||!plan||(P.PROVIDER==='paddle'&&!paddlePlans.includes(plan))){choosePlan();return}
 PLAN=plan;$('#bErr').textContent='';
 const o=$('#bOrgRow');if(o)o.hidden=PLAN!=='business';
 const mp=dlg.querySelector('[data-t="m_p"]');if(mp)mp.textContent=T[L][PLAN==='updates'?'m_upd':'m_p'];
 if(storeBuyer)$('#bGo').textContent=L==='ar'?'مراجعة الشراء عبر Paddle':'Review purchase with Paddle';
 orderSummary();dlg.showModal();$('#bEmail').focus();
});
if(location.hash==='#buy')requestAnimationFrame(choosePlan);
addEventListener('hashchange',()=>{if(location.hash==='#buy')choosePlan()});
const go=P.API?$('#bGo'):null;
if(go)go.onclick=async()=>{
 if(!dlg||!dlg.open||!PLAN||go.disabled||(P.PROVIDER==='paddle'&&!paddlePlans.includes(PLAN)))return;
 const em=$('#bEmail').value.trim().toLowerCase(),err=$('#bErr');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)||em.length>120){err.textContent=T[L].e_mail;return}
 err.textContent=T[L].e_wait;go.disabled=true;
 try{
  const dev=(()=>{try{return localStorage.getItem('pl_dev')||''}catch(e){return''}})(),v2=P.PROVIDER==='paddle',seats=Number((seatField||{}).value||0);
  if(v2&&PLAN==='business'&&!(Number.isInteger(seats)&&seats>=1&&seats<=500)){err.textContent=T[L].e_seats;go.disabled=false;return}
  if(storeBuyer){
   if(!v2){err.textContent=L==='ar'?'الدفع عبر Paddle غير متاح.':'Paddle checkout unavailable.';go.disabled=false;return}
   orderSummary();
   const msg=L==='ar'?'تأكيد الشراء عبر Paddle؟ راجع المبلغ النهائي وشروط التجديد قبل الدفع في صفحة Paddle.':'Confirm purchase via Paddle? Review the final total and any renewal terms on Paddle before paying.';
   if(!window.confirm($('#bSummary').textContent+'\n\n'+msg)){err.textContent='';go.disabled=false;return}
  }
  const r=await fetch(P.API+(v2?'/api/v2/checkout':'/api/checkout'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(v2?{email:em,lang:L,plan:PLAN,device:dev,org:PLAN==='business'?(($('#bOrg')||{}).value||'').trim():undefined,seats:PLAN==='business'?seats:undefined}:{email:em,lang:L,plan:PLAN,device:dev})});
  const j=await r.json();if(r.status===400&&j&&/one-time/.test(j.error||'')){err.textContent=T[L].e_upd;go.disabled=false;return}
  if(!r.ok||!j.url||!j.id)throw 0;
  try{localStorage.setItem('pl_order',JSON.stringify({id:j.id,t:Date.now(),v:v2?2:1,plan:PLAN}))}catch(e){}
  location.href=j.url;
 }catch(e){err.textContent=T[L].e_srv;go.disabled=false}};
/* Paddle: cards, Apple Pay, Google Pay, PayPal (no mada), and the seller's legal name in the Terms */
if(P.API&&P.PROVIDER==='paddle')$$('.pay').forEach(e=>{e.innerHTML='<b>Visa</b><b>Mastercard</b><b>Apple Pay</b><b>Google Pay</b><b>PayPal</b>';const n=document.createElement('small');n.style.cssText='display:block;text-align:center;color:var(--mut)';n.dataset.t='pay_badges';e.after(n)});
$$('[data-seller]').forEach(e=>{if(P.SELLER)e.textContent=P.SELLER});
$$('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
setLang(L);
})();
