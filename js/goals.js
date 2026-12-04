// 🎯 الأهداف الشخصية و🤝 رفيق الحفظ: المنطق المشترك بين الطالب والمعلم
import { surahName, ayahCount, toArabicDigits as ar } from './quran.js';

/* ------------------------------------------------ الأجزاء */
// بداية كل جزء [سورة، آية] (المصحف العثماني)
export const JUZ = [[1, 1], [2, 142], [2, 253], [3, 93], [4, 24], [4, 148], [5, 82], [6, 111], [7, 88], [8, 41], [9, 93], [11, 6], [12, 53], [15, 1], [17, 1], [18, 75], [21, 1], [23, 1], [25, 21], [27, 56], [29, 46], [33, 31], [36, 28], [39, 32], [41, 47], [46, 1], [51, 31], [58, 1], [67, 1], [78, 1]];
/** مقاطع الجزء: [{ s, from, to }] */
export function juzSegs(j) {
  const [s0, a0] = JUZ[j - 1], [s1, a1] = JUZ[j] || [115, 1], out = [];
  for (let s = s0; s <= Math.min(s1, 114); s++) {
    const from = s === s0 ? a0 : 1, to = s === s1 ? a1 - 1 : ayahCount(s);
    if (to >= from) out.push({ s, from, to });
  }
  return out;
}
export const isReview = (g) => g.type === 'review';
export const goalSegs = (g) => (g.kind === 'juz' ? juzSegs(g.juz) : [{ s: g.surah, from: 1, to: ayahCount(g.surah) }]);
export const segAyat = (segs) => segs.reduce((n, x) => n + x.to - x.from + 1, 0);
export const goalTitle = (g) => (isReview(g) ? 'مراجعة ' : '') + (g.kind === 'juz' ? `الجزء ${ar(g.juz)}${g.juz === 30 ? ' (جزء عمّ)' : g.juz === 29 ? ' (جزء تبارك)' : ''}` : `سورة ${surahName(g.surah)}`);

/* ------------------------------------------------ المكافآت */
// مكافأة الحفظ: أقل من ٢٠ آية (t1)، ومن ٢٠ إلى ٣٩ (t2)، و٤٠ آية فأكثر بالنسبة والتناسب: لكل ٤٠ آية (per40)، والجزء كذلك بعدد آياته.
// والمراجعة نسبة من مكافأة الحفظ (review)، وتتكرر للسورة نفسها بعد reviewGap يوماً.
export const GOALS_DEFAULT = { mode: 'none', pns: [], classes: [], rw: { t1: { c: 150, p: 5 }, t2: { c: 350, p: 10 }, per40: { c: 450, p: 15 } }, review: 0.5, maxActive: 2, pace: 40, reviewPace: 80, reviewGap: 30, needOk: false };
export const goalsCfg = (c) => { const x = { ...GOALS_DEFAULT, ...(c || {}) }; x.rw = c?.rw?.t1 ? { ...GOALS_DEFAULT.rw, ...c.rw } : { ...GOALS_DEFAULT.rw }; return x; };
export function rewardFor(g, cfg) {
  const C = goalsCfg(cfg), R = C.rw, n = segAyat(goalSegs(g));
  let c, p, tier;
  if (n < 20) ({ c, p } = R.t1), (tier = 't1');
  else if (n < 40) ({ c, p } = R.t2), (tier = 't2');
  else { c = (R.per40.c * n) / 40; p = (R.per40.p * n) / 40; tier = 'per40'; }
  const k = isReview(g) ? C.review : 1;
  return { c: Math.round((c * k) / 5) * 5, p: Math.round(p * k), tier, n };
}
/** أقل عدد أيام مسموح (أسرع وتيرة: ٤٠ آية يومياً للحفظ، و٨٠ للمراجعة) */
export const minDays = (n, cfg, review = false) => { const C = goalsCfg(cfg); return Math.max(1, Math.ceil(n / ((review ? C.reviewPace : C.pace) || 40))); };
export const dayCap = (g) => Math.max(20, 2 * Math.ceil(g.total / Math.max(1, g.days)));

/* ------------------------------------------------ التقدم */
const dayNum = (iso) => Math.floor((Date.parse(iso + 'T00:00:00Z')) / 864e5);
export const todayStr = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
export const addDay = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
/**
 * يحدّث تقدم الهدف من خريطة «مصحفي» (map['s'+سورة] = { g: [آخر يوم إتقان لكل آية] }).
 * تُحتسب الآية إن أُتقنت يوم بدء الهدف أو بعده، وبحدٍّ يومي، فلا يُختصر الهدف بآيات محفوظة سابقاً.
 * يعيد { changed, done } ويعدّل g.got (بتات لكل مقطع) و g.n و g.byDay.
 */
export function goalTick(g, map, day = todayStr()) {
  if (g.status !== 'active') return { changed: false };
  const segs = goalSegs(g), start = dayNum(g.start), got = { ...(g.got || {}) }, by = { ...(g.byDay || {}) }, cap = dayCap(g);
  let changed = false, n = 0;
  segs.forEach((x) => {
    const k = 's' + x.s, len = x.to - x.from + 1, bits = (got[k] || '').padEnd(len, '0').split('');
    const e = map['s' + x.s];
    for (let a = x.from; a <= x.to; a++) {
      const i = a - x.from;
      if (bits[i] === '1') { n++; continue; }
      const gd = e?.g?.[a - 1] || 0;
      if (gd >= start && (by[day] || 0) < cap) { bits[i] = '1'; by[day] = (by[day] || 0) + 1; n++; changed = true; }
    }
    got[k] = bits.join('');
  });
  if (!changed) return { changed: false };
  g.got = got; g.byDay = by; g.n = n;
  const done = n >= g.total;
  if (done) { g.status = 'done'; g.doneAt = new Date().toISOString(); }
  return { changed, done };
}
/** حال الهدف: نسبة، والمتوقَّع حتى اليوم، وفرق الأيام، والأيام الباقية، وورد اليوم */
export function goalState(g, day = todayStr()) {
  const n = g.n || 0, pct = g.total ? n / g.total : 0;
  const el = Math.min(g.days, Math.max(0, dayNum(day) - dayNum(g.start) + 1)), left = Math.max(0, g.days - el + 1);
  const plan = Math.ceil(g.total / g.days), expect = Math.min(g.total, plan * el), diff = Math.round((n - expect) / Math.max(1, plan));
  const need = left ? Math.ceil((g.total - n) / left) : g.total - n;
  // ورد اليوم: أول آيات غير محتسبة بقدر الحاجة اليومية
  let todo = null;
  for (const x of goalSegs(g)) {
    const bits = (g.got?.['s' + x.s] || '');
    for (let a = x.from; a <= x.to; a++) if (bits[a - x.from] !== '1') { todo = { surah: x.s, from: a, to: Math.min(x.to, a + Math.max(3, Math.min(need || plan, 20)) - 1) }; break; }
    if (todo) break;
  }
  const late = dayNum(day) > dayNum(addDay(g.start, g.days - 1));
  return { n, pct, plan, need, left, diff, todo, late, st: g.status === 'done' ? 'done' : late ? 'late' : diff >= 1 ? 'ahead' : diff <= -2 ? 'behind' : 'ok' };
}
/** «يوم واحد»، «يومان»، «٣ أيام»، «١٥ يوماً» */
export const daysTxt = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n <= 10 ? `${ar(n)} أيام` : `${ar(n)} يوماً`);
export const ptsTxt = (n) => (n >= 3 && n <= 10 ? `${ar(n)} نقاط` : `${ar(n)} نقطة`);
export const ST_TXT = { done: ['🏆 بلغته', 'ok'], ahead: ['متقدم 🚀', 'ok'], ok: ['في الموعد', 'ok'], behind: ['متأخر قليلاً', 'warn'], late: ['تجاوز موعده', 'bad'] };

/* ------------------------------------------------ 🤝 رفيق الحفظ */
export const BUDDY_DEFAULT = { mode: 'none', pns: [], classes: [], pair: 'near', sameClass: true, ayat: 80, days: 5, coins: 30 };
export const buddyCfg = (c) => ({ ...BUDDY_DEFAULT, ...(c || {}) });
export const PAIR_MODES = [['near', '⚖️ مستويات متقاربة', 'يتنافسان بعدل (حسب الهمّة والشرف)'], ['mentor', '🧑‍🏫 قوي مع من يحتاج دعماً', 'المعين يأخذ مكافأته ونصف مكافأة رفيقه'], ['random', '🎲 عشوائي', 'يتعارف الطلاب ويتغير الرفيق'], ['manual', '✋ يدوي', 'تختار أنت الثنائيات']];
export const BUDDY_MSGS = { cheer: '👏 ما شاء الله عليك!', nudge: '🔔 لا تنسَ وِردك اليوم 😊', go: '💪 هيا نكمل الهدف!', thx: '🤍 جزاك الله خيراً', top: '🔥 قاربنا على الهدف!' };
/** مفتاح الأسبوع: تاريخ الأحد (بتوقيت الرياض) */
export const weekKey = (fromIso) => new Date(Date.parse(fromIso) + 3 * 3600e3).toISOString().slice(0, 10);
export const weekDays = (wk) => Array.from({ length: 7 }, (_, i) => addDay(wk, i));
/**
 * ثنائيات الأسبوع. students: [{ id, classId, score }] (المؤهلون فقط). prev: ثنائيات الأسبوع الماضي لتجنّب تكرارها.
 * العدد الفردي: يصير آخر ثنائي ثلاثياً.
 */
export function makePairs(students, cfg, prev = []) {
  const C = buddyCfg(cfg), groups = {};
  students.forEach((s) => { const k = C.sameClass ? s.classId || '-' : 'all'; (groups[k] = groups[k] || []).push(s); });
  const was = new Set(prev.flatMap((p) => p.flatMap((a) => p.filter((b) => b !== a).map((b) => a + '|' + b))));
  const out = [];
  Object.values(groups).forEach((L) => {
    if (L.length < 2) return;
    let A = [...L];
    if (C.pair === 'random') A = A.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    else A.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    const P = [];
    if (C.pair === 'mentor') { while (A.length >= 2) P.push([A.shift().id, A.pop().id]); }
    else {
      while (A.length >= 2) {
        const a = A.shift(); let j = 0;
        // نتجنب رفيق الأسبوع الماضي إن وُجد بديل قريب
        if (was.has(a.id + '|' + A[0].id) && A.length > 1) j = 1;
        P.push([a.id, A.splice(j, 1)[0].id]);
      }
    }
    if (A.length) { if (P.length) P[P.length - 1].push(A[0].id); }
    out.push(...P);
  });
  return out;
}
/** نتيجة ثنائي: progs = { pn: { ayat, days: [] } } */
export function pairResult(pair, progs, cfg) {
  const C = buddyCfg(cfg);
  const ayat = pair.reduce((n, pn) => n + (progs[pn]?.ayat || 0), 0);
  const target = Math.round(C.ayat * (pair.length / 2));
  const daysOk = pair.every((pn) => (progs[pn]?.days || []).length >= C.days);
  return { ayat, target, pct: target ? ayat / target : 0, daysOk, ok: ayat >= target && daysOk };
}
