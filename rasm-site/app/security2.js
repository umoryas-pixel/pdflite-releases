/* Redaction and restrictions (brief M-05).
 * - Redaction boxes can look black or white. The look is only the look: Apply always removes the
 *   content under the boxes for good (secure.js redraws those pages as pictures and drops what
 *   is no longer reachable), and asks first in an in-app dialog that says what cannot be undone.
 * - The protection of the open document is read from the engine as soon as it opens and shown
 *   in the header; what it forbids (printing, copying) is enforced by Rasm at once. Password
 *   protection can be written into the open file (Tools > Password > Save into this file); the
 *   file is opened again from disk, so the badge shows what the saved file really carries.
 * Loaded after secure.js and directsave.js.
 */
'use strict';

/* ---------- black or white redaction ---------- */
try { V.redactFill = localStorage.getItem('rasm_redact') === 'w' ? 'w' : 'b'; } catch (_) { V.redactFill = 'b'; }
{
  const _annEl = annEl;
  annEl = function (a, ph) {
    if (a.type !== 'redact' || a.rc !== 'w') return _annEl(a, ph);
    const U = UN(a.p), r = a.r, o = '<rect x="' + f(r[0]) + '" y="' + f(ph - r[3]) + '" width="' + f(r[2] - r[0]) + '" height="' + f(r[3] - r[1]) + '" fill="#fff" fill-opacity=".8" stroke="#dc2626" stroke-width="' + f(1.5 * U) + '" stroke-dasharray="' + f(3 * U) + '" pointer-events="all"/>';
    return a.id > 0 ? '<g data-id="' + a.id + '">' + o + '</g>' : '<g>' + o + '</g>';
  };
  const _add = addAnn;
  addAnn = function (a) { if (a && a.type === 'redact' && !a.rc) a.rc = V.redactFill; return _add.apply(this, arguments); };
}
/* the toast after a box is drawn offers the colour, and Apply */
redactUi = function () {
  const n = V.ann.filter(a => a.type === 'redact').length;
  if (!n) { toast(''); return; }
  toast(n + ' area' + (n > 1 ? 's' : '') + ' marked for redaction', 0, { label: 'Apply redactions', fn: applyRedactions });
  const t = $('#toast'), b = document.createElement('button');
  b.textContent = V.redactFill === 'w' ? 'Boxes: white' : 'Boxes: black'; b.title = 'Colour left where the content is removed';
  b.onclick = () => { V.redactFill = V.redactFill === 'w' ? 'b' : 'w'; try { localStorage.setItem('rasm_redact', V.redactFill); } catch (_) {} V.ann.forEach(a => { if (a.type === 'redact') a.rc = V.redactFill; }); paintAnnAll(); redactUi(); };
  t.append(' ', b);
};
{ const _apply = applyRedactions; applyRedactions = async function () { const n = V.ann.filter(a => a.type === 'redact'); await _apply.apply(this, arguments); if (!V.ann.some(a => a.type === 'redact') && n.length) diag('redact', { n: n.length, white: n.filter(b => b.rc === 'w').length }); }; }

/* ---------- restrictions of the open document ---------- */
V.sec = null;
async function secRead() {
  V.sec = null; secBadge();
  if (!T || !V.native || V.noNative) return;
  const doc = V.doc;
  const permissions = await inv('pdf_security').catch(() => null);
  if (V.doc !== doc) return;
  V.sec = permissions;
  secBadge();
}
function secBadge() {
  let b = $('#secBadge');
  if (!b) { b = document.createElement('span'); b.id = 'secBadge'; b.setAttribute('role', 'status'); $('#title').after(b); }
  const s = V.sec, lim = s ? [!s.print && 'Printing blocked', !s.copy && 'Copying blocked', !s.modify && 'Changes not allowed'].filter(Boolean) : [];
  if (!V.doc || !s || (!s.encrypted && !lim.length)) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = '<svg class="ic" viewBox="0 0 24 24">' + RASM_ICONS.protect + '</svg><span>' + (s.encrypted ? 'Protected' : 'Restricted') + '</span>';
  b.title = (s.encrypted ? 'This PDF is encrypted.' : '') + (lim.length ? ' ' + lim.join(' · ') : ' No limits on printing or copying.');
}
{ const _open = openDoc; openDoc = async function () { const ok = await _open.apply(this, arguments); if (ok) secRead(); return ok; }; }
{ const _cd = closeDoc; closeDoc = function () { _cd.apply(this, arguments); V.sec = null; secBadge(); }; }
/* the owner of the file said no printing / no copying: Rasm keeps to it */
{
  const _ct = copyText;
  copyText = async function (t) { if (V.sec && !V.sec.copy) { toast('The author of this PDF does not allow copying its text.', 3500); return; } return _ct.apply(this, arguments); };
  const _pr = openPrint;
  openPrint = function () { if (V.sec && !V.sec.print) { toast('The author of this PDF does not allow printing it.', 3500); return; } return _pr.apply(this, arguments); };
  $('#bPrint').onclick = () => openPrint();
}
/* Password protection can go into the open file too */
DIRECT_TOOLS.push('protect');
{
  const _ok = directOk;
  directOk = function () { if (tt === 'protect') return !!(T && V.doc && V.src && canSaveInPlace() && (!tfiles.length || (tfiles.length === 1 && tfiles[0].cur)) && pwMode() === 'add'); return _ok(); };
}

(function () {
  const add = {
    'Apply redactions?': 'تطبيق التنقيح؟', 'Apply redactions': 'تطبيق التنقيح', 'Boxes: white': 'المربعات: بيضاء', 'Boxes: black': 'المربعات: سوداء', 'Colour left where the content is removed': 'اللون الذي يبقى مكان المحتوى المحذوف',
    'Protected': 'محمي', 'Restricted': 'مقيّد', 'Printing blocked': 'الطباعة ممنوعة', 'Copying blocked': 'النسخ ممنوع', 'Changes not allowed': 'التعديل غير مسموح',
    'The author of this PDF does not allow copying its text.': 'لا يسمح صاحب هذا الملف بنسخ نصه.', 'The author of this PDF does not allow printing it.': 'لا يسمح صاحب هذا الملف بطباعته.',
    'Another document is open now. Nothing was redacted.': 'مستند آخر مفتوح الآن. لم يُنقَّح شيء.',
    'The redaction areas changed. Nothing was redacted: check them and apply again.': 'تغيّرت مناطق التنقيح. لم يُنقَّح شيء: راجعها ثم طبّق التنقيح مرة أخرى.',
    'Another document was opened. Nothing was printed.': 'فُتح مستند آخر. لم يُطبع شيء.',
    /* passwords (Tools > Password and the engine's messages, crypt.rs) */
    'Enter the password.': 'أدخل كلمة المرور.', 'Enter a password': 'أدخل كلمة مرور', 'The two passwords are not the same.': 'كلمتا المرور غير متطابقتين.',
    'This PDF already has a password. Remove it first.': 'لهذا الملف كلمة مرور بالفعل. أزلها أولًا.',
    'The password is too long: a PDF password can have at most 127 bytes (127 Latin letters or digits, about 63 Arabic letters). Use a shorter one.': 'كلمة المرور طويلة جدًا: لا تتجاوز كلمة مرور PDF ‏127 بايت (127 حرفًا لاتينيًا أو رقمًا، أو نحو 63 حرفًا عربيًا). استخدم كلمة أقصر.',
    'The password has a character that PDF passwords cannot use (a control, private-use or formatting character). Type it again with letters, digits and symbols only.': 'في كلمة المرور حرف لا تقبله كلمات مرور PDF (حرف تحكم أو استخدام خاص أو تنسيق). اكتبها مرة أخرى بالحروف والأرقام والرموز فقط.',
    'This PDF uses an older password method that only accepts Latin letters, digits and common symbols, so a password with other letters (Arabic, for example) cannot match it. Check the password, or ask for a copy protected with AES-256.': 'يستخدم هذا الملف طريقة حماية قديمة لا تقبل إلا الحروف اللاتينية والأرقام والرموز الشائعة، لذلك لا يمكن أن تطابقها كلمة مرور بحروف أخرى (العربية مثلًا). تحقّق من كلمة المرور، أو اطلب نسخة محمية بتشفير AES-256.',
  };
  for (const k in add) if (!(k in AR)) AR[k] = add[k];
  ARP.push([/^Could not finish: ([^]+)$/, (m, x) => 'تعذّر الإكمال: ' + (AR[x] || x)]);
  ARP.push([/^Password (added|removed) · (.+)$/, (m, k, n) => (k === 'added' ? 'أُضيفت كلمة المرور' : 'أُزيلت كلمة المرور') + ' · ' + n]);
  ARP.push([/^The text, pictures and drawings under (\d+) box\(es\) on (\d+) page\(s\) are removed for good\. (.*)$/, (m, a, b) => 'تُحذف نهائيًا النصوص والصور والرسوم الواقعة تحت ' + a + ' مربع/مربعات في ' + b + ' صفحة/صفحات. تتحول تلك الصفحات إلى صور، فلا يمكن تحديد نصها الآخر أو البحث فيه حتى تشغّل «النص من المسح الضوئي». لا يتغير ملفك على القرص إلا عند الحفظ.']);
})();
