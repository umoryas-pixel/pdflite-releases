/* Entitlement in the app (brief B-01). Loaded after app.js.
 *
 * - One check for features: entitled(). (The core checks in app.js still read licLocked, which
 *   licUI sets from the same licStatus(); new code uses entitled().)
 * - v2 entitlements (RASM2- tokens from the payment server, see worker/src/v2.js) are verified
 *   offline with the public key the app already carries, like v1 keys; v1 keys keep working.
 *   A subscription token is refreshed quietly while the app is online; offline it keeps working
 *   until its last usable day (period end + grace), so PDF work never needs the internet.
 * - An expired licence or a payment problem never takes work away: while there are unsaved
 *   changes the licence window offers "Save my work first", and recovery drafts stay as they are.
 * - Sign in with email (magic link) moves a licence to this computer without typing a key.
 */
'use strict';
function entitled(feature) { const s = licStatus(); return s.state === 'licensed' || s.state === 'trial'; }
const ENT_API = () => (POL.network && /^https:\/\//.test(LIC.API) && !/YOUR-NAME/.test(LIC.API)) ? LIC.API : null;

/* IA-10: a v2 token the payment server explicitly ended (refund, revocation, seat moved to
   another computer) stops counting as a licence here too, like an expired one: opening new
   work stops, but saving the work already open stays possible ("Save my work first"), and
   recovery drafts are untouched. Only a clear answer from the server ends it; being offline or
   a server error never does. v1 keys are never touched by this. */
{
  const base = licStatus;
  licStatus = function () {
    const s = base(), k = localStorage.pl_k;
    if (s.state === 'licensed' && k && /^RASM2-/.test(k) && localStorage.pl_revoked === k) return { state: 'expired', lapsed: true, revoked: true, exp: s.exp, days: 0 };
    return s;
  };
}
/* quiet refresh of a v2 token: subscriptions often, one-time licences once a week */
async function entRefresh(force) {
  const api = ENT_API(), k = localStorage.pl_k; if (!api || !k || !/^RASM2-/.test(k)) return;
  const p = licParse(k); if (p.err) return;
  const today = Math.floor(Date.now() / DAY), last = +localStorage.pl_entchk || 0;
  if (!force) {
    if (p.kind === 'subscription' && today - (p.iat || 0) < 3 && p.exp - today > 20 && today - last < 3) return;
    if (p.kind !== 'subscription' && today - last < 7) return;
  }
  try {
    const r = await fetch(api + '/api/v2/entitlement?device=' + devId(), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    localStorage.pl_entchk = String(today);
    if (r.ok) { const q = j && j.token && licParse(j.token); if (q && !q.err) { localStorage.pl_k = j.token; delete localStorage.pl_revoked; licUI(); } }
    else if (r.status === 410 || (r.status === 404 && j && j.error === 'none')) { diag('ent-ended', { st: r.status }); localStorage.pl_revoked = k; licUI(); }
  } catch (_) { /* offline or no answer: nothing changes */ }
}
/* IA-10: one-time licences: an update released after the included-updates date is not
   installed (the version in use keeps working for good) */
function updAllowed(u) {
  const k = localStorage.pl_k, p = k && /^RASM2-/.test(k) ? licParse(k) : null;
  if (!p || p.err || p.kind !== 'perpetual' || !p.upd) return true;
  const d = Date.parse(u && u.date || '');
  return !(d > 0) || Math.floor(d / DAY) <= p.upd;
}
/* IA-10: deactivation is confirmed by the server; until then it is retried */
async function deactRetry() {
  const api = ENT_API(); let l = []; try { l = JSON.parse(localStorage.pl_deact || '[]'); } catch (_) {}
  if (!api || !l.length) return;
  const left = [];
  for (const t of l) { try { const r = await fetch(api + '/api/v2/deactivate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: t }), signal: AbortSignal.timeout(15000) }); if (!r.ok && r.status !== 400) left.push(t); } catch (_) { left.push(t); } }
  if (left.length) localStorage.pl_deact = JSON.stringify(left); else delete localStorage.pl_deact;
}
setTimeout(deactRetry, 12000); addEventListener('online', () => deactRetry());
setTimeout(() => entRefresh(false), 8000);
addEventListener('online', () => entRefresh(false));

/* licence window: plan details, Save my work first, Sign in with email, deactivate frees the seat */
(function () {
  const dlg = $('#dLic'); if (!dlg) return;
  const extra = document.createElement('div'); extra.id = 'lEnt'; extra.style.cssText = 'font-size:13px;margin:0 0 8px';
  $('#lErr').before(extra);
  const old = licUI;
  licUI = function () { old(); extras(); };
  /* app.js also calls the original licUI from a timer and on focus: refresh when the window opens */
  new MutationObserver(() => { if (dlg.open) extras(); }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
  addEventListener('focus', () => setTimeout(extras, 0));
  function extras() {
    const s = licStatus(), k = localStorage.pl_k, p = k ? licParse(k) : null;
    let h = '';
    if (s.state === 'licensed' && p && p.v === 2) {
      h += '<div class="note">' + esc(LANG === 'ar' ? 'الخطة' : 'Plan') + ': <b data-keep>' + esc(p.plan || '') + '</b>' + (p.org ? ' · <span data-keep>' + esc(p.org) + '</span>' : '') +
        (p.kind === 'subscription' ? ' · ' + (p.cancel ? (LANG === 'ar' ? 'لن يتجدد، ينتهي في ' : 'ends on ') : (LANG === 'ar' ? 'يتجدد قبل ' : 'renews before ')) + dayStr(p.exp) : '') +
        (p.kind === 'perpetual' && p.upd ? ' · ' + (LANG === 'ar' ? 'التحديثات مشمولة حتى ' : 'updates included until ') + dayStr(p.upd) : '') + '</div>';
    }
    if (licLocked && V.doc && V.dirty) h += '<button id="lSaveWork" class="pri" style="margin:6px 0">' + (LANG === 'ar' ? 'احفظ عملي أولًا' : 'Save my work first') + '</button><div class="note">' + (LANG === 'ar' ? 'لا يضيع شيء من عملك بانتهاء الترخيص.' : 'Your work is never lost when a licence ends.') + '</div>';
    if (s.state !== 'licensed' && ENT_API()) h += '<details style="margin-top:6px"><summary>' + (LANG === 'ar' ? 'اشتريت من قبل؟ سجّل الدخول بالبريد' : 'Bought before? Sign in with email') + '</summary><div class="row" style="margin-top:6px"><input type="email" id="lMail" placeholder="' + (LANG === 'ar' ? 'بريدك الإلكتروني' : 'Your email') + '" style="margin:0"><button id="lMailGo">' + (LANG === 'ar' ? 'أرسل الرابط' : 'Send link') + '</button></div></details>';
    if (extra._h !== h) { extra.innerHTML = h; extra._h = h; }
  }
  dlg.addEventListener('click', async e => {
    if (e.target.id === 'lSaveWork') {
      /* the one thing allowed after expiry: keep the changes already made */
      const was = licLocked; licLocked = false;
      try { await (canSaveInPlace() ? saveInPlace() : saveMarked()); } finally { licLocked = was; licUI(); }
    } else if (e.target.id === 'lMailGo') {
      const m = $('#lMail').value.trim(), api = ENT_API(); if (!m || !api) return;
      try { await fetch(api + '/api/v2/recover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: m, device: devId() }), signal: AbortSignal.timeout(15000) }); } catch (_) {}
      $('#lErr').style.color = ''; $('#lErr').textContent = LANG === 'ar' ? 'إن كان لهذا البريد ترخيص فستصلك رسالة فيها رابط. افتحه على هذا الحاسوب.' : 'If this email has a licence, a sign-in link is on its way. Open it on this computer.';
      startWait();
    }
  });
  /* removing a v2 licence here also frees its seat on the server */
  const off = $('#lOff');
  off.addEventListener('click', () => {
    const k = localStorage.pl_k;
    if (k && /^RASM2-/.test(k)) { let l = []; try { l = JSON.parse(localStorage.pl_deact || '[]'); } catch (_) {} if (!l.includes(k)) l.push(k); localStorage.pl_deact = JSON.stringify(l); deactRetry(); }
  }, true);
  licUI();
})();
