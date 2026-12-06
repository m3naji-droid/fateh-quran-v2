import { getSurahs, ayahCount, ayahWords, surahName, toArabicDigits as ar } from './quran.js';
import { JUZ } from './goals.js';
import { autoGrade, aiErrors } from './grading.js';

/* 🎓 «اختبرني»: يطلب الطالب اختبار جزء أو سورة، ويقبل المعلم، فتُعطى بداية الآية ويُكمل الطالب المقطع */

/** بداية كل صفحة في مصحف المدينة برقم الآية في المصحف كله (١ = الفاتحة ١)، والأخير بعد نهاية المصحف */
const PS = [0,1,8,13,24,32,37,45,56,65,69,77,84,91,96,101,109,113,120,127,134,142,149,153,161,171,177,184,189,194,198,204,210,218,223,227,232,238,241,245,253,256,260,264,267,272,277,282,289,290,294,303,309,316,323,331,339,346,355,364,371,377,385,394,402,409,415,426,434,442,447,451,459,467,474,480,488,494,500,505,508,513,517,520,527,531,538,545,553,559,568,573,580,585,588,595,599,607,615,621,628,634,641,648,656,664,669,672,675,679,683,687,693,701,706,711,715,720,727,734,740,746,752,759,765,773,778,783,790,798,808,817,825,834,842,849,858,863,871,880,884,891,900,908,914,921,927,932,936,941,947,955,966,977,985,992,998,1006,1012,1022,1028,1036,1042,1050,1059,1075,1085,1092,1098,1104,1110,1114,1118,1125,1133,1142,1150,1161,1169,1177,1186,1194,1201,1206,1213,1222,1230,1236,1242,1249,1256,1262,1267,1272,1276,1283,1290,1297,1304,1308,1315,1322,1329,1335,1342,1347,1353,1358,1365,1371,1379,1385,1390,1398,1407,1418,1426,1435,1443,1453,1462,1471,1479,1486,1493,1502,1511,1519,1527,1536,1545,1555,1562,1571,1582,1591,1601,1611,1619,1627,1634,1640,1649,1660,1666,1675,1683,1692,1700,1708,1713,1721,1726,1736,1742,1750,1756,1761,1769,1775,1784,1793,1803,1818,1834,1854,1873,1893,1908,1916,1928,1936,1944,1956,1966,1974,1981,1989,1995,2004,2012,2020,2030,2037,2047,2057,2068,2079,2088,2096,2105,2116,2126,2134,2145,2156,2161,2168,2175,2186,2194,2202,2215,2224,2238,2251,2262,2276,2289,2302,2315,2327,2346,2361,2386,2400,2413,2425,2436,2447,2462,2474,2484,2494,2508,2519,2528,2541,2556,2565,2574,2585,2596,2601,2611,2619,2626,2634,2642,2651,2660,2668,2674,2691,2701,2716,2733,2748,2763,2778,2792,2802,2812,2819,2823,2828,2835,2845,2850,2853,2858,2867,2876,2888,2899,2911,2923,2933,2952,2972,2993,3016,3044,3069,3092,3116,3139,3160,3173,3182,3195,3204,3215,3223,3236,3248,3258,3266,3274,3281,3288,3296,3303,3312,3323,3330,3337,3347,3355,3364,3371,3379,3386,3393,3404,3415,3425,3434,3442,3451,3460,3470,3481,3489,3498,3504,3515,3524,3534,3540,3549,3556,3564,3569,3577,3584,3588,3596,3607,3614,3621,3629,3638,3646,3655,3664,3672,3679,3691,3699,3705,3718,3733,3746,3760,3776,3789,3813,3840,3865,3891,3915,3942,3971,3987,3997,4013,4032,4054,4064,4069,4080,4090,4099,4106,4115,4126,4133,4141,4150,4159,4167,4174,4183,4192,4200,4211,4219,4230,4239,4248,4257,4265,4273,4283,4288,4295,4304,4317,4324,4336,4348,4359,4373,4386,4399,4415,4433,4454,4474,4487,4496,4506,4516,4525,4531,4539,4546,4557,4565,4575,4584,4593,4599,4607,4612,4617,4624,4631,4646,4666,4682,4706,4727,4750,4767,4785,4811,4829,4853,4874,4896,4918,4942,4969,4996,5030,5056,5079,5087,5094,5100,5105,5111,5116,5126,5130,5136,5143,5151,5156,5162,5169,5178,5186,5193,5200,5209,5218,5223,5230,5237,5242,5254,5268,5287,5314,5332,5358,5386,5415,5430,5448,5461,5476,5495,5513,5543,5571,5597,5617,5642,5673,5703,5728,5759,5801,5830,5855,5883,5910,5932,5964,5994,6017,6044,6073,6099,6126,6138,6156,6177,6194,6208,6222,6237];

export const EXAM_DEFAULT = {
  mode: 'none', pns: [], classes: [],
  pass: 70, // درجة النجاح من ١٠٠
  validH: 48, // مدة صلاحية الاختبار بعد قبول المعلم
  gapDays: 7, // لا يُعاد اختبار الجزء أو السورة نفسها قبل هذه المدة
  hintPen: 0.25, hintMax: 2, // خصم كل تلميح من درجة السؤال (من ١٠)، وأقصى خصم التلميحات
  autoOk: false, // اعتماد النتيجة آلياً بلا مراجعة المعلم
  rw: { juz: { c: 400, p: 20 }, sBase: { c: 80, p: 4 }, sPage: { c: 30, p: 1 } },
  exBonus: 0.5, // زيادة لمن نال ٩٠ فأكثر
  qMin: 8, // أقصى مدة للسؤال الواحد بالدقائق
};
export function examCfg(c) {
  const x = { ...EXAM_DEFAULT, ...(c || {}) };
  x.rw = { juz: { ...EXAM_DEFAULT.rw.juz, ...(c?.rw?.juz || {}) }, sBase: { ...EXAM_DEFAULT.rw.sBase, ...(c?.rw?.sBase || {}) }, sPage: { ...EXAM_DEFAULT.rw.sPage, ...(c?.rw?.sPage || {}) } };
  x.pns = c?.pns || []; x.classes = c?.classes || [];
  return x;
}

let CUM = null;
function cum() { if (CUM) return CUM; const S = getSurahs(); if (!S.length) return [0]; CUM = [0]; S.forEach((s, i) => CUM.push(CUM[i] + s.ayahs)); return CUM; }
export const gid = (s, a) => cum()[s - 1] + a;
export function fromGid(g) { const C = cum(); let s = 1; while (s < 114 && C[s] < g) s++; return [s, g - C[s - 1]]; }
export function pageOf(s, a) { const g = gid(s, a); let lo = 1, hi = 604; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (PS[m] <= g) lo = m; else hi = m - 1; } return lo; }
const wc = (s, a) => ayahWords(s, a).length;
const PW = {};
/** عدد كلمات الصفحة (بالآيات التي تبدأ فيها) */
function pageWords(p) {
  if (PW[p]) return PW[p];
  let n = 0; for (let g = PS[p]; g < PS[p + 1]; g++) { const [s, a] = fromGid(g); n += wc(s, a); }
  return (PW[p] = Math.max(40, n));
}
/** طول المقطع بالصفحات تقريباً */
export function segPages(s, from, to) { let p = 0; for (let a = from; a <= to; a++) p += wc(s, a) / pageWords(pageOf(s, a)); return p; }

export const examTitle = (x) => (x.kind === 'juz' ? `الجزء ${ar(x.n)}${x.n === 30 ? ' (عمّ)' : x.n === 29 ? ' (تبارك)' : ''}` : `سورة ${surahName(x.n)}`);
export const qTitle = (q) => `${surahName(q.surah)}: ${ar(q.from)}${q.to !== q.from ? `–${ar(q.to)}` : ''}`;

/** حدود الجزء أو السورة بأرقام المصحف [أول، بعد الأخير) */
export function spanOf(kind, n) {
  const C = cum();
  if (kind === 'juz') { const [s0, a0] = JUZ[n - 1], nx = JUZ[n]; return [gid(s0, a0), nx ? gid(nx[0], nx[1]) : C[114] + 1]; }
  return [gid(n, 1), gid(n, ayahCount(n)) + 1];
}
/** خطة الأسئلة: الجزء ٤ أسئلة من صفحة إلى صفحة وربع. السورة حسب طولها */
export function plan(kind, n) {
  if (kind === 'juz') return { q: 4, lo: 1, hi: 1.25 };
  const pg = segPages(n, 1, ayahCount(n));
  if (pg <= 0.6) return { q: 1, whole: true, pg };
  if (pg < 2) return { q: 2, lo: Math.min(0.5, pg / 2.6), hi: Math.min(0.6, pg / 2.3), pg };
  return { q: 4, lo: Math.min(1, pg / 4.8), hi: Math.min(1.1, pg / 4.4), pg };
}
/** عدد كلمات البداية التي تُعطى للطالب */
const giveK = (s, a) => { const n = wc(s, a); return n <= 3 ? 1 : n <= 6 ? 2 : 3; };

/** يختار مواضع الأسئلة: كل سؤال من جزء مختلف من النطاق، بلا تداخل، ويتجنب أوائل السور الطويلة (أسهل) */
export function buildExam(kind, n, rnd = Math.random) {
  const P = plan(kind, n);
  if (P.whole) { const c = ayahCount(n); return [{ surah: n, from: 1, to: c, k: giveK(n, 1), pg: Math.round(P.pg * 100) / 100 }]; }
  const [g0, g1] = spanOf(kind, n), L = g1 - g0, out = [];
  let floor = g0;
  for (let q = 0; q < P.q; q++) {
    let z0 = Math.max(floor, g0 + Math.floor((L * q) / P.q)), z1 = g0 + Math.floor((L * (q + 1)) / P.q);
    if (z1 <= z0) z1 = Math.min(g1, z0 + 1);
    const target = P.lo + (P.hi - P.lo) * rnd();
    let best = null;
    for (let t = 0; t < 40; t++) {
      const g = z0 + Math.floor(rnd() * Math.max(1, z1 - z0));
      const [s, a] = fromGid(g), c = ayahCount(s);
      if (a === 1 && c > 30 && t < 30) continue;
      let b = a, pg = 0;
      while (b <= c && gid(s, b) < g1 && pg < target) { pg += wc(s, b) / pageWords(pageOf(s, b)); b++; }
      const seg = { surah: s, from: a, to: b - 1, pg };
      if (!best || Math.abs(pg - target) < Math.abs(best.pg - target)) best = seg;
      if (pg >= target * 0.85 && pg <= target * 1.2) break;
    }
    if (!best) { const [s, a] = fromGid(z0); best = { surah: s, from: a, to: a, pg: 0 }; }
    floor = gid(best.surah, best.to) + 1;
    out.push({ surah: best.surah, from: best.from, to: best.to, k: giveK(best.surah, best.from), pg: Math.round(best.pg * 100) / 100 });
  }
  return out;
}

/** درجة السؤال من ١٠: التصحيح الآلي وتحليل التجويد، ناقص التلميحات */
export function qGrade(r, cfg = EXAM_DEFAULT) {
  if (!r) return null;
  if (r.tg != null) return r.tg; // درجة المعلم
  if (!r.statuses) return null;
  const g = autoGrade({ statuses: r.statuses, ai: r.ai || null, aiFail: !r.ai, duration: r.dur, surah: r.surah, from: r.from, to: r.to });
  if (!g) return null;
  const pen = Math.min(cfg.hintMax, (r.hints || 0) * cfg.hintPen);
  return Math.max(0, Math.round((g.total - pen) * 4) / 4);
}
export function qDetail(r, cfg = EXAM_DEFAULT) {
  if (!r?.statuses) return null;
  const g = autoGrade({ statuses: r.statuses, ai: r.ai || null, aiFail: !r.ai, duration: r.dur, surah: r.surah, from: r.from, to: r.to });
  return g ? { v: g.v, l: g.l, t: g.t, cov: g.cov, pen: Math.min(cfg.hintMax, (r.hints || 0) * cfg.hintPen) } : null;
}
/** الدرجة الكلية من ١٠٠، أو null إن بقي سؤال بلا درجة */
export function examTotal(x, cfg = EXAM_DEFAULT) {
  const qs = x.qs || [], R = x.res || [];
  if (!qs.length || R.length < qs.length) return null;
  let sum = 0;
  for (let i = 0; i < qs.length; i++) { const g = qGrade({ ...qs[i], ...R[i] }, cfg); if (g == null) return null; sum += g; }
  return Math.round((sum / qs.length) * 10);
}
export const gradeLabel = (t, cfg = EXAM_DEFAULT) => (t == null ? '' : t >= 90 ? 'ممتاز' : t >= 80 ? 'جيد جداً' : t >= cfg.pass ? 'جيد' : 'لم يجتز بعد');
export function rewardFor(x, total, cfg = EXAM_DEFAULT) {
  if (total == null || total < cfg.pass) return { c: 0, p: 0 };
  const R = cfg.rw;
  let c, p;
  if (x.kind === 'juz') { c = R.juz.c; p = R.juz.p; }
  else { const pg = segPages(x.n, 1, ayahCount(x.n)); c = Math.min(R.juz.c, Math.round(R.sBase.c + pg * R.sPage.c)); p = Math.min(R.juz.p, Math.round(R.sBase.p + pg * R.sPage.p)); }
  if (total >= 90) { c = Math.round(c * (1 + cfg.exBonus)); p = Math.round(p * (1 + cfg.exBonus)); }
  return { c, p };
}
/** أكثر ملاحظات التجويد تكراراً في الاختبار */
export function tajSummary(x) {
  const m = {};
  (x.res || []).forEach((r) => aiErrors(r?.ai).forEach((e) => (m[e.r] = (m[e.r] || 0) + 1)));
  return Object.entries(m).map(([r, n]) => ({ r, n })).sort((a, b) => b.n - a.n);
}
/** يختصر نتيجة تحليل التجويد قبل الحفظ */
export const slimAi = (ai) => (ai ? { errors: (ai.errors || []).slice(0, 80).map((e) => ({ i: e.i, r: e.r, ...(e.gl != null ? { gl: e.gl } : {}), ...(e.w ? { w: String(e.w).slice(0, 30) } : {}) })), skipped: (ai.skipped || []).slice(0, 40) } : null);

/** نسبة ما أتقنه الطالب من النطاق في خريطة المصحف */
export function masteryPct(map, kind, n) {
  const [g0, g1] = spanOf(kind, n); let ok = 0;
  for (let g = g0; g < g1; g++) { const [s, a] = fromGid(g); if (map['s' + s]?.g?.[a - 1]) ok++; }
  return g1 > g0 ? Math.round((ok / (g1 - g0)) * 100) : 0;
}

/** 🏅 شهادة اجتياز بسيطة (صورة PNG) */
export async function examCertPNG({ name, title, total, label, date, signer }) {
  const W = 1600, H = 1130, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts?.ready; } catch {}
  g.fillStyle = '#fffaf0'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#b8860b'; g.lineWidth = 14; g.strokeRect(40, 40, W - 80, H - 80);
  g.strokeStyle = '#0d5c46'; g.lineWidth = 4; g.strokeRect(70, 70, W - 140, H - 140);
  g.direction = 'rtl'; g.textAlign = 'center'; g.fillStyle = '#0d5c46';
  const F = (sz, w = 700) => `${w} ${sz}px "Amiri", "Noto Naskh Arabic", "Tajawal", serif`;
  g.font = F(46); g.fillText('بسم الله الرحمن الرحيم', W / 2, 170);
  g.font = F(96); g.fillStyle = '#8a5a07'; g.fillText('شهادة اجتياز', W / 2, 310);
  g.fillStyle = '#222'; g.font = F(44, 400); g.fillText('تشهد المقرأة بأن الطالب', W / 2, 420);
  g.font = F(80); g.fillStyle = '#0d5c46'; g.fillText(name, W / 2, 530);
  g.fillStyle = '#222'; g.font = F(44, 400); g.fillText('اجتاز اختبار الحفظ في', W / 2, 630);
  g.font = F(70); g.fillStyle = '#8a5a07'; g.fillText(title, W / 2, 730);
  g.font = F(48); g.fillStyle = '#0d5c46'; g.fillText(`بدرجة ${ar(total)} من ١٠٠، بتقدير «${label}»`, W / 2, 830);
  g.font = F(34, 400); g.fillStyle = '#555'; g.fillText(date, W / 2, 900);
  if (signer) { g.font = F(34); g.fillStyle = '#222'; g.fillText(signer, W / 2, 1010); }
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
