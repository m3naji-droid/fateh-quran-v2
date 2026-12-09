import { surahName, ayahCount, ayahWords, rangeWords, getSurahs, toArabicDigits as ar } from './quran.js';
import { store } from './store.js';
import { ayahAudioUrl } from './speech.js';
import { analyze as aiAnalyze, aiEnabled, warm } from './tajweed-ai.js';
import { ruleName } from './learn.js';
import { aiErrors } from './grading.js';
import { b64ToBlob } from './images.js';
import * as EX from './exams.js';

/* 🎓 واجهة «اختبرني»: الطالب يطلب ويختبر ويرى نتيجته، والمعلم يقبل ويراجع ويعتمد */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const q4 = (v) => ar(String(Math.round(v * 100) / 100).replace('.', '٫'));
const fmtD = (iso) => { try { return ar(new Date(iso).toLocaleString('ar', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })); } catch { return ''; } };
const dayD = (iso) => { try { return ar(new Date(iso).toLocaleDateString('ar', { day: 'numeric', month: 'long', year: 'numeric' })); } catch { return ''; } };
const expired = (x) => x.status === 'ok' && x.until && Date.now() > Date.parse(x.until);
const nextQ = (x) => { const R = x.res || []; for (let i = 0; i < (x.qs || []).length; i++) if (!R[i] || R[i].st === 'go') return i; return -1; };
const key = (x) => x.kind + x.n;

/** حال الاختبار بكلمات قصيرة */
export function stTxt(x, cfg) {
  if (x.status === 'req') return ['⏳ بانتظار موافقة المعلم', 'wait'];
  if (x.status === 'no') return [`✗ اعتذر المعلم${x.reason ? `: ${x.reason}` : ''}`, 'bad'];
  if (expired(x)) return ['⌛ انتهت مهلة الاختبار', 'bad'];
  if (x.status === 'ok') return [`✅ قُبل طلبك، اختبر قبل ${fmtD(x.until)}`, 'ok'];
  if (x.status === 'run') return ['▶ بدأت الاختبار ولم تكمله', 'ok'];
  if (x.status === 'done') return [`📝 درجتك المبدئية ${x.auto != null ? `${ar(x.auto)} من ١٠٠` : '(بانتظار المعلم)'}${tjPending(x) ? '، ويُحلَّل تجويدك' : ''}، بانتظار اعتماد المعلم`, 'wait'];
  if (x.status === 'graded') return [`${x.total >= cfg.pass ? '🏅' : '📘'} ${ar(x.total)} من ١٠٠، ${EX.gradeLabel(x.total, cfg)}`, x.total >= cfg.pass ? 'ok' : 'bad'];
  return ['', ''];
}

/* ====================== الطالب ====================== */

/** نافذة «اختبرني»: اختباراتي، وطلب اختبار جديد */
export async function openExams(ctx) {
  const { me, cfg, openModal, closeModal, toast, confirmBox } = ctx;
  let L = [];
  try { L = (await store.listMyExams(me.id)) || []; } catch (e) { toast('تعذّر التحميل: ' + (e.code || e.message)); }
  L = L.filter((x) => x.status !== 'cancel').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  ctx.onList?.(L);
  // يُكمل تحليل تجويد اختبار انتهى قبل أن يكتمل تحليله (أُغلقت الصفحة مثلاً)
  L.filter((x) => x.status === 'done' && tjPending(x)).forEach((x) => tjResume(x, { cfg, by: 's' })?.then(() => { if (!tjPending(x)) { toast(`🎵 اكتمل تحليل تجويد اختبار ${EX.examTitle(x)}`); ctx.onChange?.(); } }));
  const open = L.find((x) => ['req', 'run'].includes(x.status) || (x.status === 'ok' && !expired(x)));
  const busy = (k) => {
    const last = L.filter((x) => key(x) === k && ['done', 'graded'].includes(x.status)).map((x) => x.doneAt || x.at || '').sort().pop();
    const left = last ? Math.ceil(cfg.gapDays - (Date.now() - Date.parse(last)) / 864e5) : 0;
    return left > 0 ? `اختبرتها، بعد ${ar(left)} ${left === 1 ? 'يوم' : left === 2 ? 'يومين' : left <= 10 ? 'أيام' : 'يوماً'}` : '';
  };
  const item = (x) => {
    const [t, c] = stTxt(x, cfg);
    const btn = x.status === 'req' ? `<button class="btn sm ghost" type="button" data-xc="${x.id}">إلغاء الطلب</button>`
      : (x.status === 'ok' && !expired(x)) || x.status === 'run' ? `<button class="btn sm primary" type="button" data-xg="${x.id}">${x.status === 'run' ? '▶ أكمل' : '🎓 ابدأ الاختبار'}</button>`
        : ['done', 'graded'].includes(x.status) ? `<button class="btn sm" type="button" data-xr="${x.id}">النتيجة</button>` : '';
    return `<li class="ex-li ${c}"><div><b>${esc(EX.examTitle(x))}</b><span class="small">${esc(t)}</span></div>${btn}</li>`;
  };
  openModal(`<div class="stack ex-modal"><h2 style="margin:0">🎓 اختبرني</h2>
    <p class="small muted" style="margin:0">اطلب من معلمك اختبار جزء أو سورة حفظتها. يُعطيك الموقع بداية الآية، فتكمل من حفظك حتى يتوقف وحده، ثم تأتيك درجتك وتحليل تجويدك.</p>
    ${L.length ? `<ul class="ex-list">${L.slice(0, 8).map(item).join('')}</ul>` : ''}
    ${open ? '<p class="small muted" style="margin:0">لك طلب مفتوح الآن، فأكمله أو انتظر رد معلمك قبل طلب آخر.</p>' : `<div class="card stack ex-new" style="gap:10px">
      <b>طلب اختبار جديد</b>
      <div class="seg gl-seg"><button type="button" data-ek="juz" class="on">جزء كامل</button><button type="button" data-ek="surah">سورة</button></div>
      <label class="field"><span>ماذا تريد أن تُختبر فيه؟</span><select id="exIt"></select></label>
      <div class="small ex-plan" id="exPlan"></div>
      <label class="field">ملاحظة لمعلمك (اختياري)<input id="exNote" maxlength="120" placeholder="مثلاً: أتممت حفظه هذا الأسبوع"></label>
      <button class="btn primary" type="button" id="exSend">📨 أرسل الطلب لمعلمك</button></div>`}</div>`, (m) => {
    let kind = 'juz';
    const sel = m.querySelector('#exIt');
    const fill = () => {
      if (!sel) return;
      const opt = (k, v, t) => { const b = busy(k); return `<option value="${v}" ${b ? 'disabled' : ''}>${t}${b ? ` (${b})` : ''}</option>`; };
      sel.innerHTML = kind === 'juz' ? Array.from({ length: 30 }, (_, i) => opt('juz' + (i + 1), i + 1, `الجزء ${ar(i + 1)}${i === 29 ? ' (عمّ)' : i === 28 ? ' (تبارك)' : ''}`)).reverse().join('')
        : getSurahs().map((s, i) => opt('surah' + (i + 1), i + 1, `${ar(i + 1)}. ${esc(s.name)}`)).join('');
      const f = ctx.pick && ctx.pick.kind === kind ? [...sel.options].find((o) => +o.value === ctx.pick.n && !o.disabled) : null;
      const first = f || [...sel.options].find((o) => !o.disabled); if (first) sel.value = first.value;
      plan();
    };
    const plan = () => {
      const n = +sel.value, P = EX.plan(kind, n), r = EX.rewardFor({ kind, n }, 90, { ...cfg, exBonus: 0 });
      m.querySelector('#exPlan').innerHTML = `📋 ${P.whole ? 'سؤال واحد: السورة كاملة' : `${P.q === 2 ? 'سؤالان' : `${ar(P.q)} أسئلة`}، كل سؤال ${kind === 'juz' ? 'من صفحة إلى صفحة وربع' : P.q === 2 ? 'نحو نصف صفحة' : 'نحو صفحة'}`}. النجاح من ${ar(cfg.pass)}، ومكافأة الناجح 🪙 ${ar(r.c)} و⭐ ${ar(r.p)} (وتزيد ${ar(Math.round(cfg.exBonus * 100))}٪ لمن نال ٩٠ فأكثر).`;
    };
    m.querySelectorAll('[data-ek]').forEach((b) => (b.onclick = () => { kind = b.dataset.ek; m.querySelectorAll('[data-ek]').forEach((x) => x.classList.toggle('on', x === b)); fill(); }));
    if (sel) { sel.onchange = plan; if (ctx.pick) { kind = ctx.pick.kind; m.querySelectorAll('[data-ek]').forEach((x) => x.classList.toggle('on', x.dataset.ek === kind)); } fill(); }
    const send = m.querySelector('#exSend');
    if (send) send.onclick = async () => {
      const n = +sel.value; if (!n) return;
      send.disabled = true;
      try {
        await store.addExam({ pn: me.id, name: me.name, classId: me.classId, kind, n, status: 'req', reqAt: new Date().toISOString(), note: m.querySelector('#exNote').value.trim().slice(0, 120), goal: ctx.pick?.goal || '' });
        toast('📨 أُرسل طلبك لمعلمك، وسيصلك إشعار عند موافقته.'); closeModal(); ctx.onChange?.();
      } catch (e) { send.disabled = false; toast('تعذّر الإرسال: ' + (e.code || e.message)); }
    };
    m.querySelectorAll('[data-xc]').forEach((b) => (b.onclick = async () => { if (!(await confirmBox('إلغاء طلب الاختبار؟', 'ألغِ'))) return; try { await store.saveExam(b.dataset.xc, { status: 'cancel' }); toast('أُلغي.'); ctx.onChange?.(); openExams(ctx); } catch (e) { toast('تعذّر: ' + (e.code || e.message)); } }));
    m.querySelectorAll('[data-xg]').forEach((b) => (b.onclick = () => { closeModal(); runExam(ctx, L.find((x) => x.id === b.dataset.xg)); }));
    m.querySelectorAll('[data-xr]').forEach((b) => (b.onclick = () => { closeModal(); showResultPage(ctx, L.find((x) => x.id === b.dataset.xr)); }));
  });
}

const BLOBS = {}; // تسجيلات هذه الجلسة: exId -> [blob]

/* ===== طابور تحليل التجويد: سؤال بعد سؤال (الخادم يحلّل تسجيلاً واحداً في كل مرة، فالإرسال معاً يضيع الوقت في «مشغول») ===== */
const TJ = {}; // exId -> { chain, n, subs }
const WQ = {}; // كتابات كل اختبار بالترتيب حتى لا تكتب نسخة قديمة فوق أحدث
const LOCK_MS = 10 * 60e3;
const needTj = (r) => !!(r && !r.cut && r.statuses && !r.ai && !r.aiFail);
/** أسئلة تنتظر تحليل التجويد */
export const tjLeft = (x) => (aiEnabled() ? (x.res || []).map((r, i) => (needTj(r) && (r.parts || BLOBS[x.id]?.[i]) ? i : -1)).filter((i) => i >= 0) : []);
export const tjPending = (x) => tjLeft(x).length > 0;
export const tjBusy = (x) => (TJ[x.id]?.n || 0) > 0;
/** أحد آخر يحلّل الآن (جهاز الطالب أو المعلم) */
const tjLocked = (x) => (x.res || []).some((r) => r?.tjAt && Date.now() - Date.parse(r.tjAt) < LOCK_MS);
export const tjOn = (x, f) => { const T = (TJ[x.id] = TJ[x.id] || { chain: Promise.resolve(), n: 0, subs: new Set() }); T.subs.add(f); return () => T.subs.delete(f); };
function saveX(ex, patch) {
  Object.assign(ex, patch);
  const p = (WQ[ex.id] || Promise.resolve()).then(() => store.saveExam(ex.id, patch));
  WQ[ex.id] = p.catch(() => {});
  return p;
}
/** يضع سؤالاً في الطابور. by: 's' جهاز الطالب، 't' جهاز المعلم */
function tjEnqueue(ex, i, { cfg, by = 's', blob = null } = {}) {
  if (!aiEnabled()) return Promise.resolve();
  const T = (TJ[ex.id] = TJ[ex.id] || { chain: Promise.resolve(), n: 0, subs: new Set() });
  const tq = Date.now(); T.n++;
  T.chain = T.chain.then(async () => {
    const r = ex.res?.[i];
    if (!needTj(r)) return;
    const t0 = Date.now(), stat = {};
    r.tjAt = new Date().toISOString(); saveX(ex, { res: ex.res }).catch(() => {});
    let ai = null, err = '', kb = 0;
    try {
      let b = blob || BLOBS[ex.id]?.[i];
      if (!b && r.parts) { const a = await store.getExamAudio(ex.id, i, r.parts, r.mime); if (a) b = b64ToBlob(a.b64, a.mime || r.mime || 'audio/webm'); }
      if (!b) throw new Error('لا تسجيل');
      kb = Math.round(b.size / 1024);
      ai = EX.slimAi(await aiAnalyze(b, { surah: r.surah, from: r.from, to: r.to }, () => {}, undefined, stat));
    } catch (e) { err = String(e?.message || e).slice(0, 90); }
    const cur = ex.res[i];
    delete cur.tjAt;
    cur.tm = { q: Math.round((t0 - tq) / 1000), req: Math.round((stat.req || 0) / 1000), busy: Math.round((stat.busy || 0) / 1000), tries: stat.tries || 0, kb, sec: cur.dur || 0, by };
    if (ai) { cur.ai = ai; delete cur.aiFail; delete cur.aiErr; } else { cur.aiFail = 1; cur.aiErr = err; }
    const patch = { res: ex.res };
    if (ex.status === 'done') patch.auto = EX.examTotal(ex, cfg);
    try { await saveX(ex, patch); } catch (e) { console.warn('exam tj save', e); }
    T.subs.forEach((f) => { try { f(ex, i); } catch {} });
  }).finally(() => { T.n--; if (!T.n) T.subs.forEach((f) => { try { f(ex, -1); } catch {} }); });
  return T.chain;
}
/** يُكمل ما بقي من تحليل اختبار (بعد إغلاق الصفحة مثلاً). يعيد وعداً يكتمل عند الانتهاء، أو null إن لم يكن شيء */
export function tjResume(ex, { cfg, by = 's', force = false } = {}) {
  const left = tjLeft(ex);
  if (!left.length || tjBusy(ex) || (!force && tjLocked(ex))) return null;
  left.forEach((i) => tjEnqueue(ex, i, { cfg, by }));
  return TJ[ex.id].chain;
}

/** صفحة الاختبار */
export function runExam(ctx, ex) {
  const { app, cfg, toast, confirmBox } = ctx;
  ctx.enter?.();
  let comp = null, gone = false;
  app.innerHTML = `<div class="page-head"><div><button class="btn sm ghost" id="exBack" type="button">→ رجوع</button><h1 style="margin:6px 0 0">🎓 اختبار ${esc(EX.examTitle(ex))}</h1><p class="muted" id="exSub" style="margin:4px 0 0"></p></div></div><div id="exBody"></div>`;
  const body = app.querySelector('#exBody'), sub = app.querySelector('#exSub');
  const back = () => { gone = true; comp?.destroy(); comp = null; ctx.onBack(); };
  app.querySelector('#exBack').onclick = async () => { if (comp && !(await confirmBox('الخروج الآن؟ إن كنت تسجّل فلن يُحسب هذا السؤال، ويُرسل للمعلم ليقرر.', 'اخرج'))) return; back(); };
  const n = ex.qs.length;
  const save = (patch) => saveX(ex, patch);

  warm(); // يوقظ خادم التحليل من الآن حتى يكون جاهزاً عند انتهاء السؤال الأول
  if (ex.status === 'ok') {
    body.innerHTML = `<div class="card stack ex-intro" style="gap:12px">
      <div class="ex-big">🎓</div>
      <h2 style="margin:0;text-align:center">${esc(EX.examTitle(ex))}</h2>
      <ul class="ex-rules">
        <li>📋 ${n === 1 ? 'سؤال واحد' : n === 2 ? 'سؤالان' : `${ar(n)} أسئلة`}${ex.kind === 'juz' ? '، كل سؤال من صفحة إلى صفحة وربع تقريباً' : ''}.</li>
        <li>📖 يظهر لك أول الآية (وتسمعه إن شئت)، فاضغط الميكروفون وأكمل من حفظك.</li>
        <li>⏹️ يتوقف التسجيل وحده عند نهاية المقطع، أو أوقفه أنت إذا انتهيت.</li>
        <li>💡 تستطيع طلب تلميح بالكلمة التالية، ويُخصم ${q4(cfg.hintPen)} من درجة السؤال لكل تلميح.</li>
        <li>☝️ محاولة واحدة لكل سؤال، ولا تخرج من الصفحة أثناء التسجيل.</li>
        <li>🤖 يُحلَّل تجويد كل سؤال وأنت تجيب ما بعده، وتأتيك درجتك من ١٠٠ فور انتهائك، ويعتمدها معلمك.</li>
      </ul>
      <button class="btn primary" type="button" id="exGo">بسم الله، ابدأ</button></div>`;
    body.querySelector('#exGo').onclick = async () => {
      try { await save({ status: 'run', startAt: new Date().toISOString(), res: ex.res || [] }); } catch (e) { toast('تعذّر البدء: ' + (e.code || e.message)); return; }
      step();
    };
    return;
  }
  step();

  async function step() {
    if (gone) return;
    const i = nextQ(ex);
    if (i < 0) return finish();
    // سؤال بدأ ولم يُكمل (خرج أو انقطع): يُرسل للمعلم ليقرر، وينتقل للتالي
    if (ex.res?.[i]?.st === 'go') {
      const res = [...(ex.res || [])]; res[i] = { cut: 1, at: new Date().toISOString() };
      try { await save({ res }); } catch {}
      toast(`انقطع السؤال ${ar(i + 1)}، وسيقرر معلمك فيه.`);
      return step();
    }
    warm();
    const q = ex.qs[i], w = ayahWords(q.surah, q.from), give = w.slice(0, q.k).join(' ');
    sub.textContent = `السؤال ${ar(i + 1)} من ${ar(n)}`;
    body.innerHTML = `<div class="ex-steps">${ex.qs.map((_, j) => `<i class="${j < i ? 'd' : j === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="card stack ex-q" style="gap:8px">
        <span class="small muted">السؤال ${ar(i + 1)} من ${ar(n)}، من سورة ${esc(surahName(q.surah))}</span>
        <div class="ex-give">﴿ ${esc(give)} … ﴾</div>
        <span class="small muted">أكمل من قوله تعالى هذا${q.pg ? `، نحو ${q.pg >= 0.9 ? (q.pg >= 1.15 ? 'صفحة وربع' : 'صفحة') : q.pg >= 0.4 ? 'نصف صفحة' : 'بضعة أسطر'}` : ''}، حتى يتوقف التسجيل وحده.</span>
        <button class="btn sm" type="button" id="exHear">🔊 اسمع البداية</button>
      </div><div id="exRc"></div>`;
    let au = null;
    body.querySelector('#exHear').onclick = () => {
      try { au?.pause(); au = new Audio(ayahAudioUrl(ctx.reciter, q.surah, q.from)); au.play().catch(() => toast('تعذّر التشغيل')); const t = 1500 + q.k * 1100; setTimeout(() => au?.pause(), t); } catch {}
    };
    comp = ctx.mountRecite(body.querySelector('#exRc'), {
      surah: q.surah, from: q.from, to: q.to, mode: 'hifz', lockMode: true, noAi: true, noListen: true, capCheck: true,
      reveal: q.k, autoEnd: true, maxSeconds: cfg.qMin * 60,
      confirmStart: `السؤال ${ar(i + 1)}: محاولة واحدة تُحتسب عند التوقف. هل أنت مستعد؟`,
      onStart: () => { au?.pause(); const res = [...(ex.res || [])]; res[i] = { st: 'go', at: new Date().toISOString() }; save({ res }).catch(() => {}); },
      onActivity: (sec) => ctx.logAct?.('practice', sec),
      onFinal: (s, blob, dur) => setTimeout(() => answered(i, q, s, blob, dur), 0),
    });
  }

  async function answered(i, q, s, blob, dur) {
    comp?.destroy(); comp = null;
    body.innerHTML = '<div class="loading">جارٍ حفظ إجابتك…</div>';
    const r = { surah: q.surah, from: q.from, to: q.to, statuses: s.statuses || '', hints: s.hints || 0, dur: Math.round(dur || 0), p: s.percent ?? null, at: new Date().toISOString(), ...(s.why ? { why: s.why } : {}) };
    if (blob && dur >= 3) {
      (BLOBS[ex.id] = BLOBS[ex.id] || [])[i] = blob;
      try { Object.assign(r, await store.saveExamAudio(ex.id, i, blob)); } catch (e) { console.warn('exam audio', e); r.noAudio = 1; }
    }
    const res = [...(ex.res || [])]; res[i] = r;
    try { await save({ res }); if (blob && dur >= 3) tjEnqueue(ex, i, { cfg, by: 's', blob }); } catch (e) { body.innerHTML = `<div class="notice">تعذّر حفظ إجابتك: ${esc(e.code || e.message)}. تأكد من الاتصال ثم اضغط «أعد».</div><button class="btn" id="exRe" type="button">أعد</button>`; body.querySelector('#exRe').onclick = () => answered(i, q, s, blob, dur); return; }
    if (s.statuses) ctx.recordProgress?.({ ...s, surah: q.surah, from: q.from, to: q.to });
    if (i + 1 < n) toast(`✓ حُفظ السؤال ${ar(i + 1)}، والتالي…`);
    step();
  }

  async function finish() {
    // لا ينتظر الطالب تحليل التجويد: تظهر درجته الآن، ويُكمل التحليل في الخلفية فتتحدّث وحدها
    const auto = EX.examTotal(ex, cfg);
    body.innerHTML = '<div class="loading">جارٍ حفظ نتيجتك…</div>';
    try { await save({ res: ex.res, status: 'done', doneAt: new Date().toISOString(), auto }); } catch (e) { body.innerHTML = `<div class="notice">تعذّر حفظ النتيجة: ${esc(e.code || e.message)}</div><button class="btn" id="exRe" type="button">أعد</button>`; body.querySelector('#exRe').onclick = finish; return; }
    tjResume(ex, { cfg, by: 's', force: true });
    ctx.onChange?.();
    if (auto != null && auto >= 90 && !tjPending(ex)) ctx.confetti?.();
    showResultPage(ctx, ex);
  }
}

/** صفحة النتيجة للطالب */
export function showResultPage(ctx, ex) {
  const { app } = ctx;
  ctx.enter?.();
  app.innerHTML = `<div class="page-head"><div><button class="btn sm ghost" id="exBack" type="button">→ رجوع</button><h1 style="margin:6px 0 0">🎓 نتيجة اختبار ${esc(EX.examTitle(ex))}</h1></div></div><div id="exBody"></div>`;
  let off = null;
  app.querySelector('#exBack').onclick = () => { off?.(); ctx.onBack(); };
  const paint = () => renderResult(app.querySelector('#exBody'), ex, { cfg: ctx.cfg, toast: ctx.toast, me: ctx.me, signer: ctx.signer });
  paint();
  if (ex.status === 'done') {
    if (!tjBusy(ex)) tjResume(ex, { cfg: ctx.cfg, by: 's' });
    off = tjOn(ex, (_, i) => {
      if (!app.querySelector('.ex-res')) return off?.();
      paint();
      if (i < 0 && !tjPending(ex)) { ctx.toast?.(`🎵 اكتمل تحليل تجويدك: درجتك ${ex.auto != null ? ar(ex.auto) + ' من ١٠٠' : ''}`); ctx.onChange?.(); off?.(); }
    });
  }
}

/** تشغيل تسجيل سؤال */
async function playQ(ex, i, btn, toast) {
  if (btn._au) { btn._au.pause(); btn._au = null; btn.textContent = '▶ اسمع'; return; }
  btn.disabled = true;
  try {
    let b = BLOBS[ex.id]?.[i];
    const r = ex.res[i];
    if (!b) { const a = await store.getExamAudio(ex.id, i, r.parts || 1, r.mime); if (a) b = b64ToBlob(a.b64, a.mime || r.mime || 'audio/webm'); }
    if (!b) { toast('لا يوجد تسجيل لهذا السؤال.'); return; }
    const u = URL.createObjectURL(b), au = new Audio(u); btn._au = au;
    au.onended = () => { btn._au = null; btn.textContent = '▶ اسمع'; URL.revokeObjectURL(u); };
    await au.play(); btn.textContent = '⏸ أوقف';
  } catch (e) { toast('تعذّر التشغيل: ' + e.message); } finally { btn.disabled = false; }
}

/** نص المقطع ملوّناً بالأخطاء، وتحت كلمات ملاحظات التجويد خط */
function markedText(r, q) {
  const words = rangeWords(q.surah, q.from, q.to), st = r.statuses || '';
  const tj = {}; aiErrors(r.ai).forEach((e) => (tj[e.i] = tj[e.i] || ruleName(e.r)));
  let html = '', lastA = 0;
  words.forEach((w, i) => {
    if (lastA && w.ayah !== lastA) html += `<span class="ex-ae">﴿${ar(lastA)}﴾</span> `;
    lastA = w.ayah;
    const c = i < q.k ? 'given' : st[i] === 'c' ? 'c' : st[i] === 'w' ? 'w' : st[i] === 'm' ? 'm' : '';
    html += `<span class="ex-w ${c}${tj[i] ? ' tj' : ''}"${tj[i] ? ` title="${esc(tj[i])}"` : ''}>${esc(w.text)}</span> `;
  });
  return html + `<span class="ex-ae">﴿${ar(lastA)}﴾</span>`;
}

/** النتيجة: الدرجة الكلية، والأسئلة، وتحليل التجويد. teacher: تعديل درجة كل سؤال */
export function renderResult(host, ex, { cfg, toast, teacher = false, onEdit = null, signer = '' }) {
  const fin = ex.status === 'graded', total = fin ? ex.total : ex.auto ?? EX.examTotal(ex, cfg);
  const lab = EX.gradeLabel(total, cfg), pass = total != null && total >= cfg.pass;
  const tj = EX.tajSummary(ex).slice(0, 5), left = tjLeft(ex), pend = left.length > 0;
  const tmTxt = (t) => (t ? `⏱ انتظر دوره ${ar(t.q)} ث، الرفع والتحليل ${ar(t.req)} ث${t.busy ? `، ازدحام ${ar(t.busy)} ث` : ''}${t.tries > 1 ? `، ${ar(t.tries)} محاولات` : ''}، التسجيل ${ar(t.sec)} ث (${ar(t.kb)} ك.ب)${t.by === 't' ? '، على جهازك' : ''}` : '');
  const rows = ex.qs.map((q, i) => {
    const r = ex.res?.[i] || {}, g = EX.qGrade({ ...q, ...r }, cfg), d = EX.qDetail({ ...q, ...r }, cfg);
    const chips = r.cut ? '<span class="pill bad">انقطع قبل الإكمال</span>'
      : !r.statuses ? `<span class="pill warn">${r.parts ? 'لم يتعرّف الجهاز على الكلام، يقيّمه المعلم' : 'لا إجابة'}</span>`
        : `<span class="pill">📖 أخطاء الحفظ ${ar(d?.v || 0)}</span><span class="pill">🔤 الحركات والحروف ${ar(d?.l || 0)}</span>${r.ai ? `<span class="pill">🎵 التجويد ${ar(d?.t || 0)}</span>` : left.includes(i) ? '<span class="pill warn ex-pend">🎵 التجويد قيد التحليل…</span>' : r.aiFail ? '<span class="pill">🎵 لم يُحلَّل التجويد</span>' : ''}${r.hints ? `<span class="pill">💡 تلميح ${ar(r.hints)}</span>` : ''}${d && d.cov < 0.9 ? `<span class="pill warn">أكمل ${ar(Math.round(d.cov * 100))}٪</span>` : ''}`;
    return `<div class="ex-row">
      <div class="ex-rh"><b>س${ar(i + 1)}: ${esc(EX.qTitle(q))}</b>${teacher ? `<label class="ex-tg">الدرجة <input type="number" min="0" max="10" step="0.25" data-tg="${i}" value="${g ?? ''}" placeholder="؟"> /١٠</label>` : `<span class="ex-g">${g == null ? '—' : q4(g)}<small>/١٠</small></span>`}</div>
      <div class="ex-chips">${chips}${r.tg != null && !teacher ? '<span class="pill">✍️ درجة المعلم</span>' : ''}</div>
      <div class="row" style="gap:6px">${r.parts || BLOBS[ex.id]?.[i] ? `<button class="btn sm" type="button" data-ep="${i}">▶ اسمع</button>` : ''}${r.statuses ? `<button class="btn sm ghost" type="button" data-em="${i}">الأخطاء على المصحف</button>` : ''}</div>
      ${teacher && (r.tm || r.aiErr) ? `<small class="muted ex-tm">${esc(tmTxt(r.tm))}${r.aiErr ? ` ⚠️ ${esc(r.aiErr)}` : ''}</small>` : ''}
      <div class="quran ex-txt" data-et="${i}" hidden></div></div>`;
  }).join('');
  const rw = fin && ex.paidC != null ? `<p class="ex-rw">🎁 مكافأتك: 🪙 ${ar(ex.paidC)} عملة و⭐ ${ar(ex.paidP || 0)} نقطة شرف</p>` : '';
  host.innerHTML = `<div class="card stack ex-res" style="gap:12px">
    <div class="ex-score ${total == null ? '' : pass ? 'ok' : 'bad'}"><b>${total == null ? '…' : ar(total)}</b><span>من ١٠٠</span><em>${esc(total == null ? 'بانتظار المعلم' : lab)}</em></div>
    ${pend ? `<div class="notice ex-pendn">🎵 ${tjBusy(ex) ? `يُحلَّل تجويد ${left.length === 1 ? 'سؤال واحد' : left.length === 2 ? 'سؤالين' : `${ar(left.length)} أسئلة`} الآن، وتتحدّث الدرجة وحدها عند انتهائه.` : `بقي تحليل تجويد ${left.length === 1 ? 'سؤال' : `${ar(left.length)} أسئلة`}، ويُكمل ${teacher ? 'عند الضغط على «حلّل الآن»' : 'تلقائياً'}.`} والدرجة الآن من صحة الحفظ فقط.</div>` : ''}
    <p class="small muted" style="margin:0;text-align:center">${fin ? `اعتمدها معلمك ${ex.gradedAt ? dayD(ex.gradedAt) : ''}` : teacher ? 'درجة آلية مبدئية: عدّل درجة أي سؤال ثم اعتمد.' : 'درجة مبدئية آلية، ويعتمدها معلمك بعد مراجعته.'}</p>
    ${rw}${ex.tnote ? `<div class="notice">💬 معلمك: ${esc(ex.tnote)}</div>` : ''}
    ${tj.length ? `<div class="ex-tj"><b>🎵 أكثر ملاحظات التجويد</b><div>${tj.map((x) => `<span class="pill">${esc(ruleName(x.r))} ×${ar(x.n)}</span>`).join('')}</div></div>` : ex.res?.some((r) => r?.ai) ? '<div class="ex-tj"><b>🎵 لا ملاحظات تجويد، ما شاء الله!</b></div>' : ex.res?.some((r) => r?.aiFail) ? '<p class="small muted" style="margin:0">لم يكتمل تحليل التجويد، فالدرجة من صحة الحفظ فقط.</p>' : ''}
    <div class="ex-rows">${rows}</div>
    <p class="small muted" style="margin:0">ألوان المصحف: <span class="ex-w c">صحيحة</span> <span class="ex-w w">خطأ</span> <span class="ex-w m">متروكة</span> <span class="ex-w tj">ملاحظة تجويد</span> <span class="ex-w given">بداية السؤال</span></p>
    ${fin && pass && !teacher ? '<button class="btn primary" type="button" id="exCert">🏅 حمّل شهادة الاجتياز</button>' : ''}</div>`;
  host.querySelectorAll('[data-ep]').forEach((b) => (b.onclick = () => playQ(ex, +b.dataset.ep, b, toast)));
  host.querySelectorAll('[data-em]').forEach((b) => (b.onclick = () => { const i = +b.dataset.em, t = host.querySelector(`[data-et="${i}"]`); if (!t.innerHTML) t.innerHTML = markedText(ex.res[i], ex.qs[i]); t.hidden = !t.hidden; }));
  if (teacher) host.querySelectorAll('[data-tg]').forEach((inp) => (inp.onchange = () => onEdit?.(+inp.dataset.tg, inp.value === '' ? null : Math.max(0, Math.min(10, Math.round(+inp.value * 4) / 4)))));
  const cb = host.querySelector('#exCert');
  if (cb) cb.onclick = async () => {
    cb.disabled = true;
    try {
      const blob = await EX.examCertPNG({ name: ex.name, title: EX.examTitle(ex), total, label: lab, date: dayD(ex.gradedAt || ex.doneAt), signer });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `شهادة ${EX.examTitle(ex)} - ${ex.name}.png`; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { toast('تعذّر: ' + e.message); } finally { cb.disabled = false; }
  };
}

/* ====================== المعلم ====================== */

/**
 * قسم «اختبرني» عند المعلم. T = { D, cfg, toast, confirmBox, openModal, closeModal, visChips, wireVis, saveCfg, notify, grant, badge, publish, redraw, mapOf }
 */
export function drawExamsT(host, T) {
  const { D, cfg: c, toast, confirmBox, openModal, closeModal } = T;
  const L = (D.exams || []).filter((x) => x.status !== 'cancel');
  const req = L.filter((x) => x.status === 'req').sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  const wait = L.filter((x) => x.status === 'done');
  const act = L.filter((x) => x.status === 'run' || (x.status === 'ok' && !expired(x)));
  const hist = L.filter((x) => x.status === 'graded' || x.status === 'no' || expired(x)).sort((a, b) => (b.gradedAt || b.at || '').localeCompare(a.gradedAt || a.at || ''));
  const nm = (x) => `<b>${esc(x.name || x.pn)}</b>`;
  const numIn = (id, v, min, max, step = 1) => `<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step}" inputmode="decimal">`;
  host.innerHTML = `<div class="card stack car-adm" style="gap:10px;margin-bottom:16px">
      <h2 style="margin:0">🎓 اختبرني</h2>
      <p class="small muted" style="margin:0">يطلب الطالب اختبار جزء أو سورة، فتقبل فتُختار الأسئلة آلياً من أرباع مختلفة: الجزء ٤ أسئلة كل منها صفحة إلى صفحة وربع، والسورة حسب طولها (سؤال للقصيرة جداً، وسؤالان لما دون الصفحتين، و٤ لما فوقهما). يُعطى بداية الآية ويكمل، ثم يُحلل تجويده وتأتي الدرجة من ١٠٠.</p>
      ${T.visChips(c, 'exv')}
      <details class="ex-set"><summary>⚙️ إعدادات الاختبار والمكافآت</summary><div class="ex-grid">
        <label>درجة النجاح (من ١٠٠)${numIn('exPass', c.pass, 40, 100)}</label>
        <label>صلاحية الاختبار بعد القبول (ساعة)${numIn('exValid', c.validH, 1, 336)}</label>
        <label>إعادة الاختبار نفسه بعد (يوم)${numIn('exGap', c.gapDays, 0, 90)}</label>
        <label>خصم التلميح الواحد (من ١٠)${numIn('exHp', c.hintPen, 0, 2, 0.125)}</label>
        <label>أقصى مدة للسؤال (دقيقة)${numIn('exQm', c.qMin, 3, 15)}</label>
        <label>مكافأة الجزء 🪙${numIn('exJc', c.rw.juz.c, 0, 5000)}</label>
        <label>مكافأة الجزء ⭐${numIn('exJp', c.rw.juz.p, 0, 500)}</label>
        <label>السورة: أساس 🪙${numIn('exSc', c.rw.sBase.c, 0, 2000)}</label>
        <label>السورة: أساس ⭐${numIn('exSp', c.rw.sBase.p, 0, 200)}</label>
        <label>السورة: لكل صفحة 🪙${numIn('exPc', c.rw.sPage.c, 0, 500)}</label>
        <label>السورة: لكل صفحة ⭐${numIn('exPp', c.rw.sPage.p, 0, 50)}</label>
        <label>زيادة الممتاز ٩٠+ (٪)${numIn('exBon', Math.round(c.exBonus * 100), 0, 200)}</label>
      </div>
      <label class="row small" style="gap:6px"><input type="checkbox" id="exAuto" ${c.autoOk ? 'checked' : ''}> اعتماد النتيجة آلياً بلا مراجعتي (تُصرف المكافأة فور انتهاء الطالب)</label>
      <button class="btn sm primary" type="button" id="exSave">💾 احفظ الإعدادات</button></details>
    </div>
    <div class="card stack" style="gap:10px;margin-bottom:16px"><h3 style="margin:0">📨 طلبات تنتظرك ${req.length ? `<b class="tab-n">${ar(req.length)}</b>` : ''}</h3>
      ${req.length ? `<ul class="ex-list">${req.map((x) => { const mp = T.mapOf ? EX.masteryPct(T.mapOf(x.pn), x.kind, x.n) : null; return `<li class="ex-li"><div>${nm(x)} <span>${esc(EX.examTitle(x))}</span><span class="small muted">${fmtD(x.reqAt || x.at)}${mp != null ? `، إتقانه في خريطة المصحف ${ar(mp)}٪` : ''}${(D.exams || []).some((y) => y.pn === x.pn && key(y) === key(x) && y.status === 'graded') ? '، سبق أن اختُبر فيه' : ''}</span>${x.note ? `<span class="small">💬 ${esc(x.note)}</span>` : ''}</div><div class="row" style="gap:6px"><button class="btn sm primary" type="button" data-xa="${x.id}">✓ قبول</button><button class="btn sm ghost" type="button" data-xn="${x.id}">اعتذار</button></div></li>`; }).join('')}</ul>` : '<p class="small muted" style="margin:0">لا طلبات الآن.</p>'}
    </div>
    <div class="card stack" style="gap:10px;margin-bottom:16px"><h3 style="margin:0">📝 نتائج تنتظر اعتمادك ${wait.length ? `<b class="tab-n">${ar(wait.length)}</b>` : ''}</h3>
      ${wait.length ? `<ul class="ex-list">${wait.map((x) => `<li class="ex-li"><div>${nm(x)} <span>${esc(EX.examTitle(x))}</span><span class="small muted">${fmtD(x.doneAt)}، الدرجة الآلية ${x.auto != null ? `${ar(x.auto)} من ١٠٠` : 'ناقصة (فيها سؤال يحتاج تقييمك)'}${tjPending(x) ? (tjBusy(x) ? '، 🎵 يُحلَّل تجويده على جهازك الآن' : '، 🎵 تحليل التجويد لم يكتمل') : ''}</span></div><button class="btn sm primary" type="button" data-xv="${x.id}">راجع واعتمد</button></li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">لا شيء.</p>'}
    </div>
    ${act.length ? `<div class="card stack" style="gap:10px;margin-bottom:16px"><h3 style="margin:0">⏳ مقبولة ولم تنتهِ</h3><ul class="ex-list">${act.map((x) => `<li class="ex-li"><div>${nm(x)} <span>${esc(EX.examTitle(x))}</span><span class="small muted">${x.status === 'run' ? `بدأ، أجاب ${ar((x.res || []).filter((r) => r && r.st !== 'go').length)} من ${ar(x.qs.length)}` : `حتى ${fmtD(x.until)}`}</span></div><button class="btn sm ghost" type="button" data-xd="${x.id}">🗑</button></li>`).join('')}</ul></div>` : ''}
    <div class="card stack" style="gap:10px"><h3 style="margin:0">📚 السجل</h3>
      ${hist.length ? `<ul class="ex-list">${hist.slice(0, 40).map((x) => `<li class="ex-li"><div>${nm(x)} <span>${esc(EX.examTitle(x))}</span><span class="small muted">${x.status === 'graded' ? `${ar(x.total)} من ١٠٠، ${EX.gradeLabel(x.total, c)}${x.paidC ? `، 🪙 ${ar(x.paidC)} ⭐ ${ar(x.paidP || 0)}` : ''}` : x.status === 'no' ? `اعتذرت${x.reason ? `: ${esc(x.reason)}` : ''}` : 'انتهت المهلة قبل أن يختبر'}</span></div><div class="row" style="gap:6px">${x.status === 'graded' ? `<button class="btn sm" type="button" data-xv="${x.id}">عرض</button>` : expired(x) ? `<button class="btn sm" type="button" data-xx="${x.id}">مدّد ٢٤ ساعة</button>` : ''}<button class="btn sm ghost" type="button" data-xd="${x.id}">🗑</button></div></li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">لا اختبارات بعد.</p>'}
    </div>`;
  const X = (id) => L.find((x) => x.id === id);
  T.wireVis(host, c, 'exv', () => T.saveCfg(c), 'من يرى «اختبرني»؟');
  host.querySelector('#exSave').onclick = () => {
    const v = (id) => +host.querySelector('#' + id).value;
    Object.assign(c, { pass: v('exPass'), validH: v('exValid'), gapDays: v('exGap'), hintPen: v('exHp'), qMin: v('exQm'), exBonus: v('exBon') / 100, autoOk: host.querySelector('#exAuto').checked,
      rw: { juz: { c: v('exJc'), p: v('exJp') }, sBase: { c: v('exSc'), p: v('exSp') }, sPage: { c: v('exPc'), p: v('exPp') } } });
    T.saveCfg(c);
  };
  host.querySelectorAll('[data-xa]').forEach((b) => (b.onclick = async () => {
    const x = X(b.dataset.xa); b.disabled = true;
    try {
      const qs = EX.buildExam(x.kind, x.n), until = new Date(Date.now() + c.validH * 3600e3).toISOString();
      await store.saveExam(x.id, { status: 'ok', qs, okAt: new Date().toISOString(), until, res: [] });
      Object.assign(x, { status: 'ok', qs, until, res: [] });
      T.notify(x.pn, `🎓 وافق معلمك على اختبارك في ${EX.examTitle(x)}`, `اختبر قبل ${fmtD(until)}. ادخل «اختبرني» واضغط «ابدأ الاختبار». بالتوفيق!`, 'exam-' + x.id);
      toast('قُبل ✓، وأُشعر الطالب'); T.redraw();
    } catch (e) { b.disabled = false; toast('تعذّر: ' + (e.code || e.message)); }
  }));
  host.querySelectorAll('[data-xn]').forEach((b) => (b.onclick = () => {
    const x = X(b.dataset.xn);
    openModal(`<div class="stack"><h3 style="margin:0">اعتذار عن اختبار ${esc(x.name)} في ${esc(EX.examTitle(x))}</h3>
      <div class="chips">${['راجع حفظك أكثر ثم اطلب', 'أكمل حفظ الجزء أولاً', 'نختبرك في الحلقة مباشرة'].map((t) => `<button type="button" data-rs="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <label class="field">السبب (يراه الطالب)<input id="exWhy" maxlength="120"></label><button class="btn primary" type="button" id="exNo">أرسل</button></div>`, (m) => {
      m.querySelectorAll('[data-rs]').forEach((k) => (k.onclick = () => (m.querySelector('#exWhy').value = k.dataset.rs)));
      m.querySelector('#exNo').onclick = async () => {
        const reason = m.querySelector('#exWhy').value.trim();
        try { await store.saveExam(x.id, { status: 'no', reason, noAt: new Date().toISOString() }); Object.assign(x, { status: 'no', reason }); T.notify(x.pn, `🎓 اعتذر معلمك عن اختبار ${EX.examTitle(x)} الآن`, reason || 'تستطيع أن تطلب لاحقاً.', 'exam-' + x.id); closeModal(); T.redraw(); } catch (e) { toast('تعذّر: ' + (e.code || e.message)); }
      };
    });
  }));
  host.querySelectorAll('[data-xd]').forEach((b) => (b.onclick = async () => {
    const x = X(b.dataset.xd);
    if (!(await confirmBox(`حذف اختبار ${x.name} (${EX.examTitle(x)}) وتسجيلاته؟${x.paidC ? ` تُسترد مكافأته (🪙 ${ar(x.paidC)} و⭐ ${ar(x.paidP || 0)}).` : ''}`, 'احذف'))) return;
    try { if (x.paidC) await T.grant(x.pn, -x.paidC); await store.delExam(x.id); D.exams = D.exams.filter((y) => y.id !== x.id); T.publish(); T.redraw(); toast('حُذف.'); } catch (e) { toast('تعذّر: ' + (e.code || e.message)); }
  }));
  host.querySelectorAll('[data-xx]').forEach((b) => (b.onclick = async () => {
    const x = X(b.dataset.xx), until = new Date(Date.now() + 24 * 3600e3).toISOString();
    try { await store.saveExam(x.id, { until }); x.until = until; T.notify(x.pn, `🎓 مُدّدت مهلة اختبار ${EX.examTitle(x)}`, `اختبر قبل ${fmtD(until)}.`, 'exam-' + x.id); T.redraw(); } catch (e) { toast('تعذّر: ' + (e.code || e.message)); }
  }));
  host.querySelectorAll('[data-xv]').forEach((b) => (b.onclick = () => reviewExam(X(b.dataset.xv), T)));
}

/** مراجعة المعلم: تعديل الدرجات، وإعادة سؤال منقطع، والاعتماد */
function reviewExam(x, T) {
  const { cfg: c, toast, openModal, closeModal, confirmBox } = T;
  const ex = JSON.parse(JSON.stringify(x));
  openModal(`<div class="stack"><h2 style="margin:0">🎓 ${esc(ex.name)}: ${esc(EX.examTitle(ex))}</h2><div id="exRv"></div>
    ${ex.status !== 'graded' ? `<label class="field">كلمة لطالبك (اختياري)<input id="exTn" maxlength="160" value="${esc(ex.tnote || '')}"></label>
    <div class="ex-fin" id="exFin"></div>
    <div class="row" style="gap:8px;flex-wrap:wrap" id="exTjRow"></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" type="button" id="exOk">✓ اعتمد النتيجة</button>${ex.res?.some((r) => r?.cut || (r && !r.statuses)) ? '<button class="btn" type="button" id="exRe">↺ اسمح بإعادة المنقطع</button>' : ''}</div>` : ''}</div>`, (m) => {
    const fin = () => { const t = EX.examTotal(ex, c), el = m.querySelector('#exFin'); if (!el) return; const r = EX.rewardFor(ex, t, c); el.innerHTML = t == null ? '⚠️ ضع درجة لكل سؤال أولاً.' : `الدرجة النهائية <b>${ar(t)}</b> من ١٠٠ (${EX.gradeLabel(t, c)})${r.c || r.p ? `، والمكافأة 🪙 ${ar(r.c)} و⭐ ${ar(r.p)}` : ''}`; };
    const paint = () => renderResult(m.querySelector('#exRv'), ex, { cfg: c, toast, teacher: ex.status !== 'graded', onEdit: (i, v) => { ex.res[i] = { ...(ex.res[i] || {}), tg: v }; if (v == null) delete ex.res[i].tg; fin(); } });
    // تحليل التجويد الناقص: يُحلَّل على جهاز المعلم، والمراجعة تتحدّث وحدها
    const live = x; // الطابور يكتب في كائن الاختبار الأصلي
    const sync = () => { ex.res = ex.res.map((r, i) => (r && live.res?.[i] ? { ...live.res[i], ...(r.tg != null ? { tg: r.tg } : {}) } : r)); paint(); fin(); tjRow(); };
    const tjRow = () => {
      const el = m.querySelector('#exTjRow'); if (!el) return;
      const left = tjLeft(live);
      const failed = (live.res || []).map((r, i) => (r?.aiFail && r.statuses && r.parts ? i : -1)).filter((i) => i >= 0);
      if (!left.length && failed.length && !tjBusy(live)) {
        el.innerHTML = `<button class="btn" type="button" id="exTjRe">↺ أعد تحليل التجويد (${ar(failed.length)})</button>`;
        el.querySelector('#exTjRe').onclick = () => { failed.forEach((i) => { delete live.res[i].aiFail; delete live.res[i].aiErr; }); tjResume(live, { cfg: c, by: 't', force: true }); sync(); };
        return;
      }
      el.innerHTML = !left.length ? '' : tjBusy(live) ? '<span class="small">🎵 يُحلَّل التجويد الآن… ابقَ في الصفحة.</span>' : '<button class="btn" type="button" id="exTjGo">🤖 حلّل التجويد الآن</button><button class="btn ghost" type="button" id="exTjNo">تجاوز التحليل</button>';
      const g = el.querySelector('#exTjGo'); if (g) g.onclick = () => { tjResume(live, { cfg: c, by: 't', force: true }); tjRow(); };
      const no = el.querySelector('#exTjNo'); if (no) no.onclick = () => { tjLeft(live).forEach((i) => { live.res[i].aiFail = 1; live.res[i].aiErr = 'تجاوزه المعلم'; }); sync(); };
    };
    const off = tjOn(live, () => { if (!m.isConnected) return off(); sync(); });
    paint(); fin(); tjRow();
    const ok = m.querySelector('#exOk');
    if (ok) ok.onclick = async () => {
      const t = EX.examTotal(ex, c); if (t == null) return toast('ضع درجة لكل سؤال أولاً.');
      if (tjPending(live) && !(await confirmBox('لم يكتمل تحليل التجويد لبعض الأسئلة، فدرجتها من صحة الحفظ فقط. أتعتمد الآن؟', 'اعتمد'))) return;
      ok.disabled = true;
      try { await approve(x, { res: ex.res, tnote: m.querySelector('#exTn').value.trim() }, T); closeModal(); T.redraw(); } catch (e) { ok.disabled = false; toast('تعذّر: ' + (e.code || e.message)); }
    };
    const re = m.querySelector('#exRe');
    if (re) re.onclick = async () => {
      if (!(await confirmBox('يُفتح للطالب السؤال المنقطع (أو الذي لم يُتعرّف فيه على كلامه) ليجيبه من جديد خلال ٢٤ ساعة.', 'افتح'))) return;
      const res = ex.res.map((r) => (r?.cut || (r && !r.statuses) ? null : r)), until = new Date(Date.now() + 24 * 3600e3).toISOString();
      try { await store.saveExam(x.id, { res, status: 'ok', until }); Object.assign(x, { res, status: 'ok', until }); T.notify(x.pn, `🎓 أعاد لك معلمك سؤالاً في اختبار ${EX.examTitle(x)}`, `ادخل «اختبرني» وأكمل قبل ${fmtD(until)}.`, 'exam-' + x.id); closeModal(); T.redraw(); } catch (e) { toast('تعذّر: ' + (e.code || e.message)); }
    };
  });
}

/** اعتماد النتيجة وصرف المكافأة (يُستعمل أيضاً للاعتماد الآلي) */
export async function approve(x, patch, T) {
  const c = T.cfg, ex = { ...x, ...patch }, total = EX.examTotal(ex, c);
  if (total == null) throw new Error('نتيجة ناقصة');
  const rw = EX.rewardFor(ex, total, c), at = new Date().toISOString();
  const p = { ...patch, status: 'graded', total, gradedAt: at, paidC: rw.c, paidP: rw.p };
  await store.saveExam(x.id, p);
  Object.assign(x, p);
  if (rw.c) await T.grant(x.pn, rw.c).catch(() => {});
  if (total >= c.pass) await T.badge(x.pn, { id: 'exam-' + key(x), icon: '🎓', color: '#8a5a07', label: 'اجتاز الاختبار', title: `${EX.examTitle(x)}: ${total} من ١٠٠`, at }).catch(() => {});
  T.notify(x.pn, total >= c.pass ? `🏅 مبارك! اجتزت اختبار ${EX.examTitle(x)} بدرجة ${ar(total)} من ١٠٠` : `📘 نتيجة اختبار ${EX.examTitle(x)}: ${ar(total)} من ١٠٠`,
    total >= c.pass ? `تقديرك «${EX.gradeLabel(total, c)}»، ومكافأتك 🪙 ${ar(rw.c)} عملة و⭐ ${ar(rw.p)} نقطة شرف. حمّل شهادتك من «اختبرني».` : `راجع المواضع التي أخطأت فيها، وتستطيع أن تطلب الاختبار مرة أخرى بعد ${ar(c.gapDays)} أيام. أنت قادر بإذن الله!`, 'exam-' + x.id);
  T.publish();
}

/** جهاز المعلم يُكمل تحليل ما لم يكتمل (أغلق الطالب الصفحة)، ثم يُشعر الطالب ويعتمد آلياً إن اختير ذلك */
export function tjSweep(T) {
  (T.D.exams || []).filter((x) => x.status === 'done' && tjPending(x)).forEach((x) => {
    tjResume(x, { cfg: T.cfg, by: 't' })?.then(async () => {
      if (tjPending(x)) return;
      if (T.cfg.autoOk) await approve(x, {}, T).catch((e) => console.warn('exam auto', e));
      else T.notify(x.pn, `🎵 اكتمل تحليل تجويد اختبارك في ${EX.examTitle(x)}`, `درجتك المبدئية ${x.auto != null ? `${ar(x.auto)} من ١٠٠` : ''}، وينتظر اعتماد معلمك.`, 'exam-' + x.id);
      T.redraw();
    });
  });
}

/** نقاط الشرف من الاختبارات المعتمدة */
export const examBonus = (L) => (L || []).filter((x) => x.status === 'graded' && x.paidP).map((x) => ({ pn: x.pn, bonus: x.paidP, createdAt: x.gradedAt }));
