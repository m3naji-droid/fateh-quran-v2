import { toArabicDigits as ar } from './quran.js';

/* 🔒 وضع الاختبارات: تُقفل المقرأة في فترة الاختبارات المدرسية، وتُفتح في أوقات يحددها المعلم.
   ويستطيع الطالب فتحها بنفسه مدة محدودة كل يوم، و«العب وتعلّم» مفتوح بلا حد قبل اختبار التربية الإسلامية. */

export const DUAS = [
  { t: 'رَبِّ اشْرَحْ لِي صَدْرِي، وَيَسِّرْ لِي أَمْرِي، وَاحْلُلْ عُقْدَةً مِّن لِّسَانِي، يَفْقَهُوا قَوْلِي', src: 'سورة طه' },
  { t: 'رَبِّ زِدْنِي عِلْمًا', src: 'سورة طه' },
  { t: 'اللهم لا سهل إلا ما جعلته سهلاً، وأنت تجعل الحزن إذا شئت سهلاً', src: 'رواه ابن حبان' },
  { t: 'اللهم انفعني بما علمتني، وعلّمني ما ينفعني، وزدني علماً', src: 'رواه ابن ماجه' },
  { t: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ', src: 'سورة آل عمران' },
  { t: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ', src: 'سورة البقرة' },
  { t: 'اللهم إني أسألك علماً نافعاً، ورزقاً طيباً، وعملاً متقبلاً', src: 'رواه ابن ماجه' },
  { t: 'يا حيّ يا قيوم، برحمتك أستغيث، أصلح لي شأني كله، ولا تكلني إلى نفسي طرفة عين', src: 'رواه النسائي في الكبرى والحاكم' },
];

export const LOCK_DEFAULT = {
  mode: 'none', pns: [], classes: [], // من يظهر لديه القفل
  from: '', to: '', // الفترة (تاريخان بتوقيت الرياض)
  opens: [{ days: [4, 5], s: '16:00', e: '21:00' }], // فتح أسبوعي: الأيام (٠ الأحد … ٦ السبت) والوقت
  dates: [], // فتح في تاريخ محدد: { d, s, e }
  selfMin: 30, // دقائق يفتحها الطالب بنفسه كل يوم (٠ = لا)
  exams: [], // جدول الاختبارات: { subj, d, t, play }
  duas: [0, 1, 2, 3, 4], custom: [], // الأدعية المختارة، وأدعية المعلم
  msg: '', img: false, preN: 30,
};
export function lockCfg(c) {
  const x = { ...LOCK_DEFAULT, ...(c || {}) };
  ['pns', 'classes', 'opens', 'dates', 'exams', 'duas', 'custom'].forEach((k) => (x[k] = Array.isArray(c?.[k]) ? c[k] : LOCK_DEFAULT[k]));
  return x;
}
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
/** مادة تُراجع بالألعاب (التربية الإسلامية وفروعها) */
export const isRelig = (s) => /إسلام|اسلام|دين|قرآن|قران|توحيد|فقه|حديث|تفسير|تجويد|سيرة/.test(s || '');

const TZ = 'Asia/Riyadh';
export const rDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const at = (d, hm) => new Date(`${d}T${hm || '00:00'}:00+03:00`);
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dowOf = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
export const examAt = (e) => at(e.d, e.t || '08:00');

/** هل القفل يخص هذا الطالب؟ */
export function lockFor(c, pn, classId) {
  if (!c || !c.from || !c.to || c.mode === 'none') return false;
  if (c.mode === 'all') return true;
  if (c.mode === 'classes') return c.classes.includes(classId) || c.pns.includes(pn);
  if (c.mode === 'pns') return c.pns.includes(pn);
  return false;
}
/** أوقات الفتح في يوم معيّن: [[بداية، نهاية]] */
function windowsOn(c, d) {
  const w = [];
  c.opens.forEach((o) => { if ((o.days || []).includes(dowOf(d)) && o.s && o.e) w.push([at(d, o.s), at(d, o.e)]); });
  c.dates.forEach((o) => { if (o.d === d && o.s && o.e) w.push([at(d, o.s), at(d, o.e)]); });
  return w.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
}
/**
 * حال القفل الآن: active في الفترة، open وقت فتح (حتى openEnd)، next موعد الفتح القادم، play نافذة «العب وتعلّم»
 */
export function lockState(c, now = new Date()) {
  const st = { active: false, open: false, openEnd: null, next: null, nextEnd: null, play: null, end: null };
  if (!c?.from || !c?.to) return st;
  const p0 = at(c.from, '00:00'), p1 = at(addD(c.to, 1), '00:00');
  st.end = p1;
  if (now < p0 || now >= p1) return st;
  st.active = true;
  for (let d = rDay(now), k = 0; d <= c.to && k < 60; d = addD(d, 1), k++) {
    for (const [a, b] of windowsOn(c, d)) {
      if (now >= a && now < b && !st.open) { st.open = true; st.openEnd = b; }
      if (a > now && !st.next) { st.next = a; st.nextEnd = b; }
    }
    if (st.next) break;
  }
  // «العب وتعلّم» بلا حد: من نهاية الاختبار السابق (أو بداية القفل) حتى موعد اختبار المادة بالضبط
  const ex = c.exams.filter((e) => e.d).map((e) => ({ ...e, at: examAt(e) })).sort((a, b) => a.at - b.at);
  ex.forEach((e, i) => {
    if (!e.play || st.play) return;
    const from = i ? ex[i - 1].at : p0;
    if (now > from && now <= e.at) st.play = { subj: e.subj, until: e.at };
  });
  return st;
}
/** أيام الفترة (لحماية سلسلة الأيام المتتالية) */
export function lockDays(c) {
  const s = new Set();
  if (!c?.from || !c?.to) return s;
  for (let d = c.from, k = 0; d <= c.to && k < 120; d = addD(d, 1), k++) s.add(d);
  return s;
}
/** الأدعية المعروضة، ودعاء اليوم */
export function duaList(c) {
  const L = (c.duas || []).map((i) => DUAS[i]).filter(Boolean).concat((c.custom || []).filter(Boolean).map((t) => ({ t, src: '' })));
  return L.length ? L : DUAS.slice(0, 3);
}
export function duaOfDay(c, d = rDay()) { const L = duaList(c); const n = Math.floor(Date.parse(d + 'T12:00:00Z') / 864e5); return n % L.length; }

/** نص المدة: ٢ يوم و٤ ساعات */
export function leftTxt(ms) {
  const m = Math.max(0, Math.round(ms / 60e3)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  const u = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${ar(n)} ${few}` : `${ar(n)} ${many}`);
  if (d) return `${u(d, 'يوم', 'يومين', 'أيام', 'يوماً')}${h ? ` و${u(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}` : ''}`;
  if (h) return `${u(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}${mi ? ` و${u(mi, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}` : ''}`;
  return mi ? u(mi, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة') : 'أقل من دقيقة';
}
export const whenTxt = (date) => {
  try {
    const d = rDay(date), t = rDay(), tm = new Intl.DateTimeFormat('ar', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(date);
    const day = d === t ? 'اليوم' : d === addD(t, 1) ? 'غداً' : DAYS[dowOf(d)] + ' ' + ar(+d.slice(8)) + '/' + ar(+d.slice(5, 7));
    return ar(`${day} ${tm}`);
  } catch { return ''; }
};
export const timeTxt = (date) => { try { return ar(new Intl.DateTimeFormat('ar', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(date)); } catch { return ''; } };
export const dayLabel = (d) => { const t = rDay(); return d === t ? 'اليوم' : d === addD(t, 1) ? 'غداً' : `${DAYS[dowOf(d)]} ${ar(+d.slice(8))}/${ar(+d.slice(5, 7))}`; };
