// 📝 «اختبرني في المنهج»: اختبار متجدد من ٣٠ درجة في دروس يحددها المعلم.
// الأسئلة من بنك «العب وتعلّم» (g8s1.js) والبنك الموسّع (g8s1x.js)، ولا تتكرر على الطالب حتى يستنفد البنك.
// أقسام الاختبار (على نمط اختبارات المدرسة):
//   ١ اختيار من متعدد (٨) · ٢ صواب وخطأ (٥) · ٣ أكمل الفراغ/صِل (٥) · ٤ علّل/اذكر/وضّح (٦) · ٥ أكمل تلاوة الآيات بالمايك (٦)
import { LESSONS, DOMAINS, TERM } from './play/g8s1.js';
import { XQ } from './play/g8s1x.js';
import { normalize, ayahWords, toArabicDigits as ar } from './quran.js';

export const MAX = 30;
export const PASS = 15, CERT = 27;
export const SECS = [
  { k: 1, t: 'أولاً: اختر الإجابة الصحيحة', types: ['mcq'], marks: 8 },
  { k: 2, t: 'ثانياً: ضع علامة (صح) أو (خطأ)', types: ['tf'], marks: 5 },
  { k: 3, t: 'ثالثاً: أكمل الفراغ، وصِل', types: ['fill', 'mat'], marks: 5 },
  { k: 4, t: 'رابعاً: علّل، اذكر، وضّح', types: ['open'], marks: 6 },
  { k: 5, t: 'خامساً: أكمل تلاوة الآيات الكريمة بصوتك', types: ['rec'], marks: 6 },
];
export const MANHAJ_DEFAULT = { exams: [] };
export const EXAM_NEW = () => ({ id: 'e' + Date.now().toString(36), t: 'اختبار المنهج', lessons: [], classes: [], pns: [], from: '', to: '', tries: 3, min: 40, mode: 'std', on: true, lock: true });

const shuffle = (a, rnd = Math.random) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
export const lessonById = (id) => LESSONS.find((L) => L.id === id);
export const lessonTitle = (id) => lessonById(id)?.t || id;
export { LESSONS, DOMAINS, TERM };

/** الدرجة لكل سؤال */
export const markOf = (q) => (q.t === 'open' ? q.m || 1 : q.t === 'mat' ? 2 : q.t === 'rec' ? q.m || 3 : 1);

/** بنك الأسئلة لدروس معيّنة (مع تعديلات المعلم على أسئلة «العب وتعلّم») */
export function bankOf(lessonIds, over = null) {
  const out = [];
  for (const id of lessonIds) {
    const L = lessonById(id); if (!L) continue;
    const base = Array.isArray(over?.[id]?.qs) ? over[id].qs : L.qs;
    base.forEach((q, i) => { if (q.t === 'ord') return; out.push({ ...q, id: `${id}.b${i}`, L: id, l: q.l || (q.t === 'mcq' ? 2 : 1) }); });
    (XQ[id] || []).forEach((q, i) => out.push({ ...q, id: `${id}.x${i}`, L: id }));
  }
  // أسئلة مشتقة من أسئلة الاختيار التي جذعها عبارة («…:»): صح وخطأ، وأكمل الفراغ — فيكبر البنك ولا تتكرر الأسئلة سريعاً
  for (const q of out.slice()) {
    if (q.t !== 'mcq' || !/[:：]\s*$/.test(q.q || '') || /[«»"]/.test(q.q) || q.q.length > 90) continue;
    const stem = q.q.replace(/[:：]\s*$/, '').trim(), right = String(q.a[0]), wrong = String(q.a[1] || '');
    if (right.length <= 60) out.push({ t: 'tf', id: q.id + '.tT', src: q.id, L: q.L, l: 1, q: `${stem}: ${right}.`, a: true });
    if (wrong && wrong.length <= 60) out.push({ t: 'tf', id: q.id + '.tF', src: q.id, L: q.L, l: 2, q: `${stem}: ${wrong}.`, a: false, fix: `${stem}: ${right}.` });
    if (right.split(' ').length <= 2 && !/\d|[٠-٩]/.test(right) && !/\(|\)/.test(right)) out.push({ t: 'fill', id: q.id + '.fl', src: q.id, L: q.L, l: (q.l || 2), q: `${stem}: ____`, a: [right] });
  }
  return out;
}
export const findQ = (id, over = null) => (id ? bankOf([id.split('.')[0]], over).find((q) => q.id === id) || null : null);

/** دروس فيها آيات للتلاوة */
export const ayatLessons = (ids) => ids.map(lessonById).filter((L) => L?.ayat);

/** سؤال تلاوة: بداية آية من الدرس، ويكمل الطالب حتى نهاية المقطع */
function recItem(L, rnd, used) {
  const { s, from, to } = L.ayat;
  for (let g = 0; g < 30; g++) {
    const a = from + Math.floor(rnd() * (to - from + 1));
    if (used.has(`${s}:${a}`)) continue;
    const w = ayahWords(s, a); if (!w.length) continue;
    let b = a; while (b < to && rangeLen(s, a, b) < 12) b++;
    used.add(`${s}:${a}`);
    return { t: 'rec', id: `${L.id}.r${s}_${a}`, L: L.id, s, from: a, to: b, k: Math.min(3, Math.max(2, Math.floor(w.length / 3))), m: 3, l: 2 };
  }
  return null;
}
const rangeLen = (s, a, b) => { let n = 0; for (let k = a; k <= b; k++) n += ayahWords(s, k).length; return n; };

/**
 * يبني اختباراً: يختار من كل قسم أسئلة لم يرها الطالب (seen) بالتساوي بين الدروس، وبنسب المستويات ٤٠٪/٤٠٪/٢٠٪.
 * الوضع التكيّفي يترك القسم الأول يُبنى أثناء الحل (nextAdaptive).
 */
export function buildExam(ex, { seen = new Set(), over = null, rnd = Math.random, adaptive = false } = {}) {
  const bank = bankOf(ex.lessons, over), used = new Set(), out = [];
  const pickSec = (sec, budget, loose = false) => {
    const free = (q) => !used.has(q.id) && (loose || !used.has(q.src || q.id));
    let pool = bank.filter((q) => sec.types.includes(q.t) && free(q));
    if (!pool.length) return 0;
    const fresh = pool.filter((q) => !seen.has(q.id));
    // الأسئلة التي لم يرها أولاً، ثم الأقدم (القديمة مخلوطة)
    pool = [...shuffle(fresh, rnd), ...shuffle(pool.filter((q) => seen.has(q.id)), rnd)];
    const want = { 1: Math.round(budget * 0.4), 2: Math.round(budget * 0.4) }; want[3] = budget - want[1] - want[2];
    const lessons = shuffle([...new Set(pool.map((q) => q.L))], rnd);
    let got = 0, li = 0, guard = 0;
    const lvTake = { 1: 0, 2: 0, 3: 0 };
    while (got < budget && guard++ < 400) {
      const Lid = lessons[li++ % lessons.length], rest = budget - got;
      const fits = pool.filter((q) => free(q) && q.L === Lid && markOf(q) <= rest);
      if (!fits.length) { if (!pool.some((q) => free(q) && markOf(q) <= rest)) break; continue; }
      const needLv = [1, 2, 3].filter((v) => lvTake[v] < want[v]);
      const fr = fits.filter((x) => !seen.has(x.id)), C = fr.length ? fr : fits;
      const q = C.find((x) => needLv.includes(x.l || 2)) || C[0];
      used.add(q.id); used.add(q.src || q.id); lvTake[q.l || 2] += markOf(q); got += markOf(q);
      out.push({ ...q, sec: sec.k });
    }
    return got;
  };
  let extra = 0;
  for (const sec of SECS) {
    if (sec.k === 1 && adaptive) continue;
    if (sec.k === 5) {
      const AL = ayatLessons(ex.lessons), ua = new Set(); let got = 0, g = 0;
      while (AL.length && got < sec.marks && g++ < 20) { const r = recItem(AL[g % AL.length], rnd, ua); if (r) { out.push({ ...r, sec: 5 }); got += r.m; } }
      if (got < sec.marks) extra += sec.marks - got;
      continue;
    }
    const got = pickSec(sec, sec.marks);
    if (got < sec.marks) extra += sec.marks - got;
  }
  // ما نقص (لا آيات، أو بنك صغير) يُستكمل من الأقسام الأخرى حتى تكتمل ٣٠ درجة
  if (extra > 0) for (const k of [2, 1, 3, 4]) { if (extra <= 0) break; if (k === 1 && adaptive) continue; extra -= pickSec(SECS[k - 1], extra); }
  for (let pass = 0; pass < 3 && sumMarks(out) < MAX; pass++) for (const k of [2, 1, 3]) { const r = MAX - sumMarks(out); if (r <= 0) break; if (k === 1 && adaptive) continue; pickSec(SECS[k - 1], r, pass > 0); }
  const order = (q) => q.sec * 100;
  return out.sort((a, b) => order(a) - order(b)).map(slim);
}
/** ما يُحفظ من السؤال في وثيقة المحاولة (أسئلة التلاوة تحفظ كاملة لأنها مولّدة) */
const slim = (q) => (q.t === 'rec' ? { id: q.id, sec: q.sec, t: 'rec', s: q.s, from: q.from, to: q.to, k: q.k, m: q.m } : { id: q.id, sec: q.sec, t: q.t, m: markOf(q) });

/** الوضع التكيّفي للقسم الأول: إن أصاب صعُب السؤال التالي، وإن أخطأ سهُل */
export function nextAdaptive(ex, taken, lastOk, { seen = new Set(), over = null, rnd = Math.random } = {}) {
  const bank = bankOf(ex.lessons, over).filter((q) => q.t === 'mcq' && !taken.has(q.id));
  const prev = adaptLevel(lastOk);
  const lv = prev.lv;
  const byLv = (v) => bank.filter((q) => (q.l || 2) === v);
  const pick = (L) => { const f = L.filter((q) => !seen.has(q.id)); const P = f.length ? f : L; return P.length ? P[Math.floor(rnd() * P.length)] : null; };
  const q = pick(byLv(lv)) || pick(byLv(2)) || pick(byLv(1)) || pick(byLv(3));
  return q ? { id: q.id, sec: 1, t: 'mcq', m: 1, lv } : null;
}
let ADL = 2;
export function adaptLevel(lastOk) { if (lastOk === true) ADL = Math.min(3, ADL + 1); else if (lastOk === false) ADL = Math.max(1, ADL - 1); else ADL = 2; return { lv: ADL }; }

/* ---------------- التصحيح ---------------- */
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
export const norm = (s) => normalize(String(s || '')).replace(/\s+/g, ' ').trim();
const hasWord = (ans, k) => { const a = ' ' + norm(ans) + ' ', w = norm(k); if (!w) return digits(ans).includes(digits(k)); return a.includes(w) || a.replace(/ ال/g, ' ').includes(w.replace(/^ال/, '')); };

/** يصحح إجابة واحدة: { g: الدرجة، ok: صحيحة كاملة، hit: الكلمات المفتاحية المطابقة } */
export function grade(q, ans) {
  const m = markOf(q);
  if (ans == null || ans === '') return { g: 0, ok: false };
  if (q.t === 'mcq') { const ok = ans === q.a[0]; return { g: ok ? m : 0, ok }; }
  if (q.t === 'tf') { const ok = ans === q.a; return { g: ok ? m : 0, ok }; }
  if (q.t === 'fill') {
    const ok = q.a.some((k) => { const A = norm(ans), K = norm(k); return (K && (A === K || A.includes(K) || (K.length > 3 && K.includes(A) && A.length >= K.length - 1))) || (!K && digits(ans).trim() === digits(k).trim()); });
    return { g: ok ? m : 0, ok };
  }
  if (q.t === 'mat') {
    const pairs = q.a || [], right = pairs.filter(([w, mn]) => ans?.[w] === mn).length;
    const g = Math.round((right / Math.max(1, pairs.length)) * m * 2) / 2;
    return { g, ok: right === pairs.length };
  }
  if (q.t === 'open') {
    const hit = (q.g || []).map((grp) => grp.some((k) => hasWord(ans, k)));
    const n = hit.filter(Boolean).length, G = (q.g || []).length || 1;
    const g = G >= m ? Math.min(m, n) : Math.round((n / G) * m * 2) / 2;
    return { g, ok: g >= m, hit };
  }
  if (q.t === 'rec') { const p = Math.max(0, Math.min(100, +ans || 0)); const g = Math.round((p / 100) * m * 2) / 2; return { g, ok: p >= 90, p }; }
  return { g: 0, ok: false };
}
export const total = (res, qs) => Math.round(qs.reduce((k, q, i) => k + (res?.[i]?.tg ?? res?.[i]?.g ?? 0), 0) * 2) / 2;
export const gradeLabel = (s) => (s >= 27 ? 'ممتاز' : s >= 24 ? 'جيد جداً' : s >= 20 ? 'جيد' : s >= PASS ? 'مقبول' : 'يحتاج مراجعة');

/** الأسئلة التي رآها الطالب (من كل محاولاته) */
export const seenOf = (atts) => new Set(atts.flatMap((a) => (a.qs || []).map((q) => q.id)));

/** 🔁 أسئلة الأخطاء: ما أخطأ فيه آخر مرة ولم يصحّحه، ومرّ عليه يوم على الأقل (تكرار متباعد) */
export function mistakes(atts, now = Date.now()) {
  const last = new Map();
  atts.filter((a) => a.status === 'done').sort((a, b) => (a.doneAt || '').localeCompare(b.doneAt || '')).forEach((a) => (a.qs || []).forEach((q, i) => { if (q.t === 'rec') return; const r = a.res?.[i]; if (r) last.set(q.id, { ok: !!(r.tok ?? r.ok), at: Date.parse(a.doneAt || a.at || 0) }); }));
  return [...last.entries()].filter(([, v]) => !v.ok && now - v.at > 20 * 3600e3).map(([id]) => id);
}

/** 🪙 العملات: حسب أفضل درجة في كل اختبار (يُمنح الفرق فقط إن تحسّنت) */
export const coinsFor = (score) => Math.round((score / MAX) * 150) + (score >= CERT ? 100 : 0);

/** نص السؤال للعرض/الطباعة */
export function qText(q) {
  if (q.t === 'rec') return `أكمل تلاوة قوله تعالى: ﴿${ayahWords(q.s, q.from).slice(0, q.k).join(' ')} …﴾`;
  return q.q || '';
}
/** الإجابة النموذجية نصاً */
export function answerText(q) {
  if (q.t === 'mcq') return q.a[0];
  if (q.t === 'tf') return q.a ? 'صح' : `خطأ${q.fix ? ` — والصواب: ${q.fix}` : ''}`;
  if (q.t === 'fill') return q.a[0];
  if (q.t === 'mat') return (q.a || []).map(([w, m]) => `${w} ← ${m}`).join('، ');
  if (q.t === 'open') return q.ans || '';
  if (q.t === 'rec') { const L = []; for (let a = q.from; a <= q.to; a++) L.push(`${ayahWords(q.s, a).join(' ')} ﴿${ar(a)}﴾`); return L.join(' '); }
  return '';
}
export const secTitle = (k) => SECS.find((s) => s.k === k)?.t || '';
export const sumMarks = (qs) => qs.reduce((k, q) => k + (q.m || markOf(q)), 0);
export { ar };
