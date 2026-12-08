// ⚔️ مبارزة الدروس الحية في «العب وتعلّم»: يتحدى الطالب زميلاً متصلاً الآن (من أي صف) في درس، ويلعبان معاً في الوقت نفسه.
// ثلاث ألعاب: ⚽ ركلات الترجيح (راكل وحارس يتبادلان)، 🏎️ سباق السيارات، 🪢 شدّ الحبل.
// المتحدي (a) هو الحكَم: يحسم كل جولة ويكتب الحال (st) في duels/{id}، وكل لاعب يكتب حركته فقط (ma/mb).
import { store } from '../store.js';
import { toArabicDigits as ar } from '../quran.js';
import { createStage } from './duel3d.js';

export const DUEL_GAMES = {
  pen: { ic: '⚽', t: 'ركلات الترجيح', d: 'تتبادلان الركل وحراسة المرمى: أجب صحيحاً لتركل بقوة، أو لتقفز لصدّ الكرة' },
  race: { ic: '🏎️', t: 'سباق السيارات', d: 'كل إجابة صحيحة تدفع سيارتك للأمام، وأول من يصل إلى خط النهاية يفوز' },
  rope: { ic: '🪢', t: 'شدّ الحبل', d: 'سؤال للاثنين معاً: أسرع إجابة صحيحة تشدّ الحبل نحو صاحبها' },
};
const RACE_N = 8, ROPE_WIN = 4, ROPE_MAX = 15, PEN_Q = 12, ROPE_Q = 10, RACE_Q = 15, INVITE_S = 45;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const first2 = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).join(' ');
const rday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

/** أسئلة المبارزة: اختيار من متعدد وصواب وخطأ فقط (سريعة وعادلة)، بترتيب خيارات ثابت للاثنين */
export function duelQs(raw) {
  return raw.filter((q) => q.t === 'mcq' || q.t === 'tf').map((q) => {
    if (q.t === 'tf') return { q: q.q, v: q.v || '', o: ['✔ صواب', '✘ خطأ'], k: q.a ? 0 : 1 };
    const o = shuffle(q.a.map((x, i) => ({ x, ok: i === 0 })));
    return { q: q.q, v: q.vh ? q.vh.replace(/<[^>]+>/g, '⬚') : q.v || '', o: o.map((x) => x.x), k: o.findIndex((x) => x.ok), qf: q.qf ? 1 : 0 };
  });
}

/* ================= الحضور ================= */
export function startPresence(me) {
  const beat = () => store.setPlayOn(me.id, { name: me.name, classId: me.classId || '', cls: me.className || '' }).catch(() => {});
  beat(); const t = setInterval(() => { if (!document.hidden) beat(); }, 25000);
  return () => clearInterval(t);
}
export async function onlineNow(me) {
  const since = new Date(Date.now() - 70e3).toISOString();
  return ((await store.listPlayOn(since).catch(() => [])) || []).filter((x) => x.pn !== me.id);
}

/* ================= السؤال ================= */
function ask(box, q, sec, { title = '' } = {}) {
  return new Promise((res) => {
    const t0 = performance.now(); let done = false, raf = 0;
    box.innerHTML = `<div class="dv-q"><div class="pq-time"><i></i></div><div class="dv-qh"><span>${esc(title)}</span><span class="dv-tl"></span></div>
      <p class="dv-qt">${esc(q.q)}</p>${q.v ? `<div class="pq-v quran">${esc(q.v)}</div>` : ''}
      <div class="dv-opts">${q.o.map((x, i) => `<button type="button" class="pq-o${q.qf ? ' quran' : ''}" data-i="${i}">${esc(x)}</button>`).join('')}</div></div>`;
    const bar = box.querySelector('.pq-time i'), tl = box.querySelector('.dv-tl');
    const end = (ok, i) => {
      if (done) return; done = true; cancelAnimationFrame(raf);
      box.querySelectorAll('[data-i]').forEach((b) => { b.disabled = true; if (+b.dataset.i === q.k) b.classList.add('right'); else if (+b.dataset.i === i) b.classList.add('wrong'); });
      res({ ok, t: Math.round(performance.now() - t0) });
    };
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => end(+b.dataset.i === q.k, +b.dataset.i)));
    const tick = () => { const left = Math.max(0, sec - (performance.now() - t0) / 1000); bar.style.width = (left / sec) * 100 + '%'; tl.textContent = ar(Math.ceil(left)) + ' ث'; if (left <= 0) return end(false, -1); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    box._abort = () => { if (!done) { done = true; cancelAnimationFrame(raf); res(null); } };
  });
}
function chooseDir(box, label, sec = 5) {
  return new Promise((res) => {
    let done = false;
    box.innerHTML = `<div class="dv-q"><p class="dv-qt">${esc(label)}</p><div class="dv-dirs"><button type="button" data-d="0">⬅️ يسار</button><button type="button" data-d="1">⬆️ وسط</button><button type="button" data-d="2">➡️ يمين</button></div></div>`;
    const end = (d) => { if (done) return; done = true; res(d); };
    box.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => end(+b.dataset.d)));
    setTimeout(() => end(Math.floor(Math.random() * 3)), sec * 1000);
  });
}

/* ================= دعوة ================= */
/** يرسل الدعوة وينتظر القبول، ثم يبدأ المبارزة. ctx: { me, L, game, qs, opp, sfx, toast, onEnd } */
export async function sendInvite(ctx) {
  const { me, L, game, opp, toast } = ctx;
  const n = +localStorage.getItem('fp_dvN_' + rday()) || 0;
  if (n >= (ctx.max || 10)) { toast(`بلغت حدّ المبارزات اليوم (${ar(ctx.max || 10)}).`); return; }
  const x = { a: { pn: me.id, name: me.name, cls: me.className || '' }, b: { pn: opp.pn, name: opp.name, cls: opp.cls || '' }, ub: opp.uid || '', g: game, lid: L.id, lt: L.t, qs: ctx.qs, status: 'invite', st: { r: 0, sc: { a: 0, b: 0 } } };
  let id;
  try { id = await store.addDuel(x); } catch (e) { toast('تعذّر إرسال الدعوة: ' + (e.code || e.message)); return; }
  try { localStorage.setItem('fp_dvN_' + rday(), String(n + 1)); } catch {}
  const ov = overlay(`<div class="dv-wait"><div class="dv-big">${DUEL_GAMES[game].ic}</div><h2>بانتظار ${esc(first2(opp.name))}…</h2><p class="muted">أُرسلت الدعوة لمبارزة في «${esc(L.t)}»</p><b class="dv-cd" id="dvCd">${ar(INVITE_S)}</b><button type="button" class="btn" id="dvCancel">إلغاء</button></div>`);
  let left = INVITE_S, off = null;
  const stop = (st) => { clearInterval(tm); off?.(); if (st) store.saveDuel(id, { status: st }).catch(() => {}); ov.remove(); };
  const tm = setInterval(() => { left--; const c = ov.querySelector('#dvCd'); if (c) c.textContent = ar(left); if (left <= 0) { stop('cancel'); toast(`لم يردّ ${first2(opp.name)}، جرّب زميلاً آخر.`); } }, 1000);
  ov.querySelector('#dvCancel').onclick = () => stop('cancel');
  off = store.watchDuel(id, (d) => {
    if (!d) return;
    if (d.status === 'decline') { stop(); toast(`🙏 اعتذر ${first2(opp.name)} الآن، جرّب لاحقاً.`); }
    if (d.status === 'live') { clearInterval(tm); off?.(); ov.remove(); runDuel({ ...ctx, id, role: 'a', d }); }
  });
}
/** يراقب الدعوات الواردة ويعرضها */
export function watchInvites(ctx) {
  const seen = new Set();
  return store.watchDuelInvites(ctx.me.id, (L) => {
    L.filter((d) => !seen.has(d.id) && Date.now() - Date.parse(d.at || 0) < (INVITE_S - 3) * 1000).forEach((d) => {
      seen.add(d.id);
      ctx.sfx?.ok?.();
      // شريط صغير أعلى الشاشة لا يقطع ما يفعله الطالب
      const ov = document.createElement('div'); ov.className = 'dv-toast'; ov.setAttribute('role', 'alertdialog');
      ov.innerHTML = `<span class="dv-ti">${DUEL_GAMES[d.g]?.ic || '⚔️'}</span><div class="dv-tt"><b>${esc(first2(d.a.name))} يتحداك!</b><small>${esc(DUEL_GAMES[d.g]?.t || '')} · ${esc(d.lt)}</small><i class="dv-tbar"><em id="dvCd"></em></i></div>
        <button type="button" class="dv-tok" id="dvOk">اقبل</button><button type="button" class="dv-tno" id="dvNo" aria-label="اعتذر">✕</button>`;
      document.body.appendChild(ov);
      try { navigator.vibrate?.([80, 60, 80]); } catch {}
      let left = Math.max(5, Math.round(INVITE_S - (Date.now() - Date.parse(d.at)) / 1000));
      const full = left, bar = () => { const c = ov.querySelector('#dvCd'); if (c) c.style.width = Math.max(0, (left / full) * 100) + '%'; };
      bar();
      const tm = setInterval(() => { left--; bar(); if (left <= 0) { clearInterval(tm); ov.classList.add('out'); setTimeout(() => ov.remove(), 300); } }, 1000);
      ov.querySelector('#dvNo').onclick = () => { clearInterval(tm); ov.remove(); store.saveDuel(d.id, { status: 'decline' }).catch(() => {}); };
      ov.querySelector('#dvOk').onclick = async () => {
        clearInterval(tm);
        try { await store.saveDuel(d.id, { status: 'live', hb: Date.now() }); } catch (e) { ov.remove(); ctx.toast('تعذّر القبول: ' + (e.code || e.message)); return; }
        ov.remove(); runDuel({ ...ctx, id: d.id, role: 'b', d: { ...d, status: 'live' } });
      };
    });
  });
}

function overlay(html) {
  const ov = document.createElement('div'); ov.className = 'dv-ov'; ov.innerHTML = `<div class="dv-in">${html}</div>`;
  document.body.appendChild(ov); return ov;
}

/* ================= المبارزة ================= */
export function runDuel(ctx) {
  const { id, role, sfx = {}, toast, onEnd } = ctx;
  let d = ctx.d, gone = false, off = null;
  const me = role, op = role === 'a' ? 'b' : 'a', host = role === 'a', G = d.g;
  const nm = (k) => first2(d[k].name);
  const ov = overlay(`<div class="dv-game dv-${G}">
    <div class="dv-top"><div class="dv-pl ${me === 'a' ? 'me' : ''}"><b>${esc(nm('a'))}</b><span id="dvSa">٠</span></div><div class="dv-mid"><span>${DUEL_GAMES[G].ic}</span><small id="dvInfo"></small></div><div class="dv-pl ${me === 'b' ? 'me' : ''}"><b>${esc(nm('b'))}</b><span id="dvSb">٠</span></div><button type="button" class="dv-x" id="dvQuit" aria-label="خروج">✕</button></div>
    <div class="dv-stage" id="dvStage"></div><div class="dv-ban" id="dvBan" hidden></div><div class="dv-box" id="dvBox"></div></div>`);
  const $ = (s) => ov.querySelector(s), box = $('#dvBox'), stage = $('#dvStage');
  let S3 = null; // المشهد ثلاثي الأبعاد (وإن تعذّر بقي الرسم المسطح)
  const flash = (t, cls = '') => { const f = document.createElement('div'); f.className = 'dv-flash ' + cls; f.textContent = t; ov.querySelector('.dv-game').appendChild(f); setTimeout(() => f.remove(), 1600); };
  const save = (p) => store.saveDuel(id, p).catch((e) => console.warn('duel save', e));
  const info = (t) => ($('#dvInfo').textContent = t);
  const scores = (a, b) => { $('#dvSa').textContent = ar(a); $('#dvSb').textContent = ar(b); };
  // نبض الاتصال
  let opSig = '', opSeen = Date.now(), judge = 0;
  const hb = setInterval(() => { save({ ['h' + me]: Date.now() }); const lost = Date.now() - opSeen > 25000 && d.status === 'live'; const bn = $('#dvBan'); if (!bn) return; bn.hidden = !lost; if (lost && !bn.dataset.on) { bn.dataset.on = 1; bn.innerHTML = `⚠️ انقطع ${esc(nm(op))}… <button type="button" class="btn sm" id="dvFf">🏆 أعلن فوزي</button>`; bn.querySelector('#dvFf').onclick = () => finish(me, true); } if (!lost) delete bn.dataset.on; }, 4000);
  const quit = () => { gone = true; clearInterval(hb); clearInterval(judge); S3?.dispose(); off?.(); box._abort?.(); ov.remove(); onEnd?.(); };
  $('#dvQuit').onclick = () => { if (d.status === 'done') return quit(); if (!confirm('الخروج يعني خسارة المبارزة. هل تخرج؟')) return; save({ status: 'done', win: op, ff: me, end: new Date().toISOString() }); quit(); };
  async function finish(w, ff = false) { if (d.status === 'done') return; await save({ status: 'done', win: w, ...(ff ? { ff: op } : {}), sc: d.st?.sc || null, end: new Date().toISOString() }); }

  /* -------- الرسم -------- */
  if (G === 'pen') stage.innerHTML = `<svg viewBox="0 0 340 200" class="dv-svg"><rect width="340" height="200" fill="#3f9d55"/><rect y="120" width="340" height="80" fill="#4cae62"/>
    <path d="M70 120 L70 24 L270 24 L270 120" stroke="#fff" stroke-width="5" fill="none"/><g stroke="#fff" stroke-opacity=".3">${[90, 130, 170, 210, 250].map((x) => `<line x1="${x}" y1="24" x2="${x}" y2="120"/>`).join('')}<line x1="70" y1="56" x2="270" y2="56"/><line x1="70" y1="88" x2="270" y2="88"/></g>
    <g id="dvK" class="dv-anim" transform="translate(170 96)"><circle r="9" cy="-26" fill="#c99a6b"/><rect x="-14" y="-16" width="28" height="30" rx="6" fill="#f0b429"/><rect x="-32" y="-14" width="18" height="7" rx="3" fill="#f0b429"/><rect x="14" y="-14" width="18" height="7" rx="3" fill="#f0b429"/></g>
    <g id="dvBall" class="dv-anim" transform="translate(170 172)"><circle r="9" fill="#fff" stroke="#333"/></g><text id="dvMsg" x="170" y="150" text-anchor="middle" font-size="26" font-weight="800" fill="#fff"></text></svg><div class="dv-kicks" id="dvKicks"></div>`;
  if (G === 'race') stage.innerHTML = `<svg viewBox="0 0 340 150" class="dv-svg"><rect width="340" height="150" fill="#5a5a5a"/><rect y="0" width="340" height="12" fill="#4cae62"/><rect y="138" width="340" height="12" fill="#4cae62"/>
    <line x1="0" y1="75" x2="340" y2="75" stroke="#fff" stroke-dasharray="14 10" stroke-width="3"/><rect x="300" y="12" width="12" height="126" fill="url(#dvChk)"/><defs><pattern id="dvChk" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#fff"/><rect x="6" y="6" width="6" height="6" fill="#fff"/><rect x="6" width="6" height="6" fill="#111"/><rect y="6" width="6" height="6" fill="#111"/></pattern></defs>
    ${['a', 'b'].map((k, i) => `<g id="dvCar${k}" class="dv-anim" transform="translate(20 ${i ? 108 : 42})"><rect x="-4" y="-12" width="44" height="24" rx="7" fill="${k === me ? '#e03c3c' : '#3b7dd8'}"/><rect x="14" y="-9" width="14" height="18" rx="3" fill="#bfe0ff"/><circle cx="6" cy="-13" r="4" fill="#111"/><circle cx="30" cy="-13" r="4" fill="#111"/><circle cx="6" cy="13" r="4" fill="#111"/><circle cx="30" cy="13" r="4" fill="#111"/><text x="18" y="${i ? 30 : -18}" text-anchor="middle" font-size="11" fill="#fff">${esc(nm(k))}</text></g>`).join('')}</svg>`;
  if (G === 'rope') stage.innerHTML = `<svg viewBox="0 0 340 150" class="dv-svg"><rect width="340" height="150" fill="#f3e3c3"/><rect y="110" width="340" height="40" fill="#e3c890"/><line x1="170" y1="40" x2="170" y2="140" stroke="#b33" stroke-width="3" stroke-dasharray="6 5"/>
    <line x1="${170 - ROPE_WIN * 30}" y1="100" x2="${170 - ROPE_WIN * 30}" y2="140" stroke="#0f5c46" stroke-width="4"/><line x1="${170 + ROPE_WIN * 30}" y1="100" x2="${170 + ROPE_WIN * 30}" y2="140" stroke="#0f5c46" stroke-width="4"/>
    <g id="dvRope" class="dv-anim"><line x1="40" y1="90" x2="300" y2="90" stroke="#8a5a2b" stroke-width="6"/><rect x="164" y="80" width="12" height="20" fill="#e03c3c"/>
    <g transform="translate(300 90)"><circle cy="-30" r="10" fill="#c99a6b"/><rect x="-10" y="-20" width="20" height="34" rx="5" fill="${me === 'a' ? '#e03c3c' : '#3b7dd8'}"/><text y="-46" text-anchor="middle" font-size="11">${esc(nm('a'))}</text></g>
    <g transform="translate(40 90)"><circle cy="-30" r="10" fill="#a8774c"/><rect x="-10" y="-20" width="20" height="34" rx="5" fill="${me === 'b' ? '#e03c3c' : '#3b7dd8'}"/><text y="-46" text-anchor="middle" font-size="11">${esc(nm('b'))}</text></g></g></svg>`;

  /* -------- العدّ التنازلي ثم البدء -------- */
  let started = false;
  const countdown = () => new Promise((res) => { let n = 3; box.innerHTML = `<div class="dv-cnt">${ar(n)}</div>`; const t = setInterval(() => { n--; if (n <= 0) { clearInterval(t); box.innerHTML = '<div class="dv-cnt">انطلق!</div>'; sfx.ok?.(); setTimeout(res, 500); } else { box.innerHTML = `<div class="dv-cnt">${ar(n)}</div>`; sfx.tap?.(); } }, 800); });

  /* ====== ⚽ ركلات الترجيح ====== */
  let curR = -1, resolving = -1, rT0 = 0;
  const kickerOf = (r) => (r % 2 === 0 ? 'a' : 'b');
  function penEnd(n, sc) {
    const { a: na, b: nb } = n, { a: sa, b: sb } = sc;
    if (na <= 5 && nb <= 5) {
      if (sa > sb + (5 - nb)) return 'a'; if (sb > sa + (5 - na)) return 'b';
      if (na === 5 && nb === 5 && sa !== sb) return sa > sb ? 'a' : 'b';
      return null;
    }
    if (na === nb && sa !== sb) return sa > sb ? 'a' : 'b';
    if (na >= 15 && na === nb) return sa >= sb ? 'a' : 'b';
    return null;
  }
  async function animKick(L) {
    if (S3) { sfx[L.goal ? 'ok' : 'bad']?.(); const msg = L.goal ? 'هدف! ⚽🔥' : L.kok ? 'صدّها الحارس! 🧤' : 'خارج المرمى!'; setTimeout(() => flash(msg, L.goal ? 'g' : 'x'), L.kok ? 1250 : 1350); await S3.kick(L); return; }
    const K = $('#dvK'), B = $('#dvBall'), M = $('#dvMsg'); if (!K) return;
    const X = [110, 170, 230];
    K.setAttribute('transform', `translate(${L.gok ? X[L.gd] : 170} 96)${L.gok && L.gd !== 1 ? ` rotate(${L.gd === 0 ? -40 : 40})` : ''}`);
    B.setAttribute('transform', L.kok ? `translate(${X[L.kd]} ${L.goal ? 50 : 80})` : `translate(${X[L.kd >= 0 ? L.kd : 1] + 70} 4) scale(.6)`);
    sfx[L.goal ? 'ok' : 'bad']?.();
    M.textContent = L.goal ? 'هدف! ⚽' : L.kok ? 'صدّها الحارس! 🧤' : 'خارج المرمى';
    await new Promise((r) => setTimeout(r, 2200));
    K.setAttribute('transform', 'translate(170 96)'); B.setAttribute('transform', 'translate(170 172)'); M.textContent = '';
  }
  function paintKicks(log) { const el = $('#dvKicks'); if (!el) return; el.innerHTML = ['a', 'b'].map((k) => `<div><b>${esc(nm(k))}</b> ${(log || []).filter((x) => x.k === k).map((x) => (x.goal ? '⚽' : '❌')).join(' ')}</div>`).join(''); }
  async function penRound(r) {
    const k = kickerOf(r), mine = k === me;
    S3?.round?.(k);
    info(`الركلة ${ar(Math.floor(r / 2) + 1)} · ${mine ? 'أنت الراكل' : 'أنت الحارس'}`);
    rT0 = Date.now();
    const q = d.qs[r % d.qs.length];
    const a = await ask(box, q, PEN_Q, { title: mine ? '⚽ أجب لتركل' : '🧤 أجب لتقفز وتصدّ' });
    if (!a || gone) return;
    let dir = -1;
    if (a.ok) dir = await chooseDir(box, mine ? 'سدّد! اختر الزاوية' : 'اقفز! اختر الجهة');
    else { sfx.bad?.(); }
    box.innerHTML = `<div class="dv-waitq">${a.ok ? '✓' : '✗'} بانتظار ${esc(nm(op))}…</div>`;
    await save({ ['m' + me]: { r, ok: a.ok, d: dir, t: a.t } });
  }
  async function penResolve(r) {
    if (resolving >= r || d.status !== 'live') return; resolving = r;
    const k = kickerOf(r), g = k === 'a' ? 'b' : 'a';
    const km = d['m' + k]?.r === r ? d['m' + k] : { ok: false, d: -1 }, gm = d['m' + g]?.r === r ? d['m' + g] : { ok: false, d: -1 };
    const goal = !!km.ok && !(gm.ok && gm.d === km.d);
    const sc = { ...(d.st.sc || { a: 0, b: 0 }) }; if (goal) sc[k]++;
    const n = { ...(d.st.n || { a: 0, b: 0 }) }; n[k]++;
    const last = { r, k, goal, kok: !!km.ok, kd: km.d, gok: !!gm.ok, gd: gm.d };
    const log = [...(d.st.log || []), { k, goal }];
    const w = penEnd(n, sc);
    await save({ st: { r: r + 1, sc, n, last, log }, ...(w ? { status: 'done', win: w, sc, end: new Date().toISOString() } : {}) });
  }

  /* ====== 🏎️ السباق ====== */
  let raceP = 0, raceI = 0, raceT0 = 0, racing = false;
  const carTo = (k, p) => { if (S3) return S3.progress(k, p); const c = $('#dvCar' + k); if (c) c.setAttribute('transform', `translate(${20 + (Math.min(p, RACE_N) / RACE_N) * 262} ${k === 'a' ? 42 : 108})`); };
  async function raceLoop() {
    racing = true; raceT0 = performance.now();
    while (!gone && d.status === 'live' && raceP < RACE_N) {
      const q = d.qs[raceI % d.qs.length];
      info(`${ar(raceP)} من ${ar(RACE_N)}`);
      const a = await ask(box, q, RACE_Q, { title: `🏎️ سؤال ${ar(raceI + 1)}` });
      if (!a || gone || d.status !== 'live') return;
      raceI++;
      if (a.ok) { raceP++; sfx.ok?.(); carTo(me, raceP); } else { sfx.bad?.(); S3?.stall?.(me); box.innerHTML = '<div class="dv-waitq">💨 تعطّلت سيارتك ثانيتين…</div>'; await new Promise((r) => setTimeout(r, 2000)); }
      const fin = raceP >= RACE_N ? Math.round(performance.now() - raceT0) : 0;
      await save({ ['m' + me]: { p: raceP, i: raceI, ...(fin ? { fin } : {}) } });
    }
    if (raceP >= RACE_N) box.innerHTML = '<div class="dv-waitq">🏁 وصلت!</div>';
  }
  function raceJudge() {
    if (d.status !== 'live') return;
    const A = d.ma || {}, B = d.mb || {};
    if (A.fin || B.fin) { const w = A.fin && B.fin ? (A.fin <= B.fin ? 'a' : 'b') : A.fin ? 'a' : 'b'; finish(w); }
    else if (raceT0 && performance.now() - raceT0 > 240e3) finish((A.p || 0) >= (B.p || 0) ? 'a' : 'b');
  }

  /* ====== 🪢 شدّ الحبل ====== */
  async function ropeRound(r) {
    info(`الجولة ${ar(r + 1)}`);
    rT0 = Date.now();
    const a = await ask(box, d.qs[r % d.qs.length], ROPE_Q, { title: '🪢 أسرع إجابة صحيحة تشدّ الحبل' });
    if (!a || gone) return;
    (a.ok ? sfx.ok : sfx.bad)?.();
    box.innerHTML = `<div class="dv-waitq">${a.ok ? '✓' : '✗'} بانتظار ${esc(nm(op))}…</div>`;
    await save({ ['m' + me]: { r, ok: a.ok, t: a.ok ? a.t : 99999 } });
  }
  async function ropeResolve(r) {
    if (resolving >= r || d.status !== 'live') return; resolving = r;
    const A = d.ma?.r === r ? d.ma : { ok: false, t: 99999 }, B = d.mb?.r === r ? d.mb : { ok: false, t: 99999 };
    let pull = null; if (A.ok || B.ok) pull = A.ok && (!B.ok || A.t <= B.t) ? 'a' : 'b';
    const pos = (d.st.pos || 0) + (pull === 'a' ? 1 : pull === 'b' ? -1 : 0); // الموجب نحو «a» (يمين الشاشة كترتيب الأسماء)
    const sc = { ...(d.st.sc || { a: 0, b: 0 }) }; if (pull) sc[pull]++;
    const tt = { a: (d.st.tt?.a || 0) + (A.ok ? A.t : 15000), b: (d.st.tt?.b || 0) + (B.ok ? B.t : 15000) };
    let w = Math.abs(pos) >= ROPE_WIN ? (pos > 0 ? 'a' : 'b') : null;
    if (!w && r + 1 >= ROPE_MAX && pos !== 0) w = pos > 0 ? 'a' : 'b';
    if (!w && r + 1 >= ROPE_MAX + 10) w = tt.a <= tt.b ? 'a' : 'b';
    await save({ st: { r: r + 1, pos, sc, tt, last: { r, pull } }, ...(w ? { status: 'done', win: w, sc, end: new Date().toISOString() } : {}) });
  }
  let ropeLast = -1;
  const ropeTo = (pos) => { if (S3) { const L = d.st?.last; const fresh = L && L.r !== ropeLast; if (fresh) ropeLast = L.r; S3.pos(pos, fresh ? L.pull : null); if (fresh && L.pull) flash(L.pull === me ? 'شدّة قوية! 💪' : `شدّ ${nm(L.pull)}!`, L.pull === me ? 'g' : 'x'); return; } const g = $('#dvRope'); if (g) g.setAttribute('transform', `translate(${pos * 30} 0)`); };

  /* -------- النهاية -------- */
  let shown = false;
  function showEnd() {
    if (shown) return; shown = true; box._abort?.(); clearInterval(hb);
    if (S3 && G === 'rope' && d.win) S3.fall(d.win === 'a' ? 'b' : 'a');
    const won = d.win === me, sc = d.sc || d.st?.sc || {};
    if (won) { sfx.win?.(); ctx.confetti?.(); } else sfx.bad?.();
    const line = G === 'race' ? `${esc(nm('a'))}: ${ar(d.ma?.p || 0)} · ${esc(nm('b'))}: ${ar(d.mb?.p || 0)}` : `${esc(nm('a'))} ${ar(sc.a || 0)} - ${ar(sc.b || 0)} ${esc(nm('b'))}`;
    box.innerHTML = `<div class="dv-end ${won ? 'w' : 'l'}"><div class="dv-big">${won ? '🏆' : '🤝'}</div><h2>${won ? 'فزت بالمبارزة!' : `فاز ${esc(nm(d.win))}`}</h2>
      <p>${line}</p>${d.ff ? `<p class="small muted">${d.ff === me ? 'خرجت قبل النهاية' : `انسحب ${esc(nm(d.ff))} أو انقطع`}</p>` : ''}
      <p class="small muted">${won ? 'تُضاف نقاط الفوز إلى لوحة الشرف وقائمة «متحدي المراجعة».' : 'أحسنت المحاولة! ونقاط المشاركة لك أيضاً.'}</p>
      <div class="row" style="gap:8px;justify-content:center">${ctx.rematch ? '<button type="button" class="btn primary" id="dvRe">⚔️ مبارزة أخرى</button>' : ''}<button type="button" class="btn" id="dvBack">رجوع</button></div></div>`;
    box.querySelector('#dvBack').onclick = quit;
    const re = box.querySelector('#dvRe'); if (re) re.onclick = () => { quit(); ctx.rematch(d[op]); };
  }

  /* -------- المزامنة -------- */
  const onDoc = async (nd) => {
    if (!nd || gone) return;
    d = nd;
    const sig = JSON.stringify([d['h' + op], d['m' + op]]); if (sig !== opSig) { opSig = sig; opSeen = Date.now(); }
    scores(d.st?.sc?.a || 0, d.st?.sc?.b || 0);
    if (G === 'race') { carTo('a', d.ma?.p || 0); carTo('b', d.mb?.p || 0); scores(d.ma?.p || 0, d.mb?.p || 0); }
    if (G === 'rope') ropeTo(d.st?.pos || 0);
    if (G === 'pen') paintKicks(d.st?.log);
    if (d.status === 'done') { if (G === 'pen' && d.st?.last && d.st.r !== curR) { curR = d.st.r; await animKick(d.st.last); } return showEnd(); }
    if (d.status !== 'live' || !started) return;
    if (G === 'race') { if (host) raceJudge(); return; }
    // جولات الركلات وشدّ الحبل
    if (d.st.r !== curR) {
      const r = d.st.r; curR = r;
      if (G === 'pen' && d.st.last) await animKick(d.st.last);
      if (G === 'rope' && d.st.last) { const p = d.st.last.pull; $('#dvRope')?.classList.add('pull'); setTimeout(() => $('#dvRope')?.classList.remove('pull'), 500); if (p) (p === me ? sfx.ok : sfx.bad)?.(); }
      if (gone || d.status !== 'live' || curR !== r) return;
      (G === 'pen' ? penRound : ropeRound)(r);
    }
    if (host) {
      const r = d.st.r, both = d.ma?.r === r && d.mb?.r === r;
      if (both) (G === 'pen' ? penResolve : ropeResolve)(r);
    }
  };
  // الحكم ينهي الجولة إذا تأخر أحدهما كثيراً
  judge = setInterval(() => {
    if (gone || !host || d.status !== 'live' || !started) return;
    if (G === 'race') return raceJudge();
    const lim = (G === 'pen' ? PEN_Q + 8 : ROPE_Q + 3) * 1000 + 2500;
    if (rT0 && Date.now() - rT0 > lim && d.st.r === curR) (G === 'pen' ? penResolve : ropeResolve)(curR);
  }, 1000);
  const _quit = quit;
  ov.classList.add('full');
  const ready = createStage(G, stage, { me, names: { a: nm('a'), b: nm('b') } }).then((s) => { if (gone) { s?.dispose(); return; } if (s) { S3 = s; stage.querySelector('.dv-svg')?.remove(); stage.querySelector('.dv-kicks') && ov.querySelector('.dv-top').after(stage.querySelector('.dv-kicks')); } else ov.classList.remove('full'); }).catch(() => ov.classList.remove('full'));
  Promise.all([ready, countdown()]).then(() => {
    if (gone) return; started = true;
    off = store.watchDuel(id, onDoc);
    if (G === 'race') raceLoop();
  });
  return () => { clearInterval(judge); _quit(); };
}

/* ================= النقاط والقائمة ================= */
/** نقاط لوحة الشرف من المبارزات المنتهية: الفائز win، والخاسر lose إلا إن انسحب */
export function duelBonus(list, pts = { win: 3, lose: 1 }) {
  const out = [];
  (list || []).filter((x) => x.status === 'done' && x.win).forEach((x) => {
    const w = x.win, l = w === 'a' ? 'b' : 'a', at = x.end || x.at;
    out.push({ pn: x[w].pn, bonus: pts.win, createdAt: at });
    if (x.ff !== l && pts.lose) out.push({ pn: x[l].pn, bonus: pts.lose, createdAt: at });
  });
  return out;
}
