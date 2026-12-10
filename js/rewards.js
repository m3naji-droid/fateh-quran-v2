// المكافآت: أوسمة تُفتح بالإنجاز، ومتجر إطارات وألقاب وألوان ورموز وتأثيرات يُشترى بـ«🪙 المكافآت»،
// وزينة الاسم (الإطار واللقب واللون والرمز) تظهر بجانب اسم الطالب في كل مكان.
// المكافآت = نقاط لوحة الشرف (منذ البداية) + مكافآت الأوسمة − ما أنفقه. الشراء لا يُنقص نقاط لوحة الشرف.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = (n) => String(n).replace(/\d/g, (c) => '٠١٢٣٤٥٦٧٨٩'[c]);

/* ---------------- المتجر ---------------- */
// kind: frame إطار | title لقب | color لون الاسم | icon رمز | fx تأثير احتفال | badge وسام (يمنحه المعلم أو يُشترى)
export const KINDS = { frame: '🖼️ إطارات', title: '🏷️ ألقاب', color: '🎨 ألوان الاسم', icon: '✨ رموز', glow: '💡 أنوار', fx: '🎆 تأثيرات الاحتفال', badge: '🏅 أوسمة خاصة' };
export const SLOT = { frame: 'f', title: 't', color: 'c', icon: 'i', fx: 'x', glow: 'g' }; // مكان كل نوع في زينة الاسم
export const CATALOG = [
  { id: 'f-green', kind: 'frame', name: 'إطار زمردي', v: 'green', price: 30 },
  { id: 'f-silver', kind: 'frame', name: 'إطار فضي', v: 'silver', price: 40 },
  { id: 'f-stars', kind: 'frame', name: 'إطار النجوم', v: 'stars', price: 60 },
  { id: 'f-gold', kind: 'frame', name: 'إطار ذهبي', v: 'gold', price: 90 },
  { id: 'f-crown', kind: 'frame', name: 'إطار التاج الملكي', v: 'crown', price: 0, need: 'streak:3', rare: true },
  // الألقاب لا تُشترى: تُنال بالإنجاز (earn) أو يمنحها المعلم
  // لكل لقب ثلاثة مستويات: 🥉 برونزي بالعدد المكتوب، 🥈 فضي بضعفه، 🥇 ذهبي بثلاثة أضعافه
  { id: 't-flag', kind: 'title', name: 'حامل الراية', v: 'حامل الراية', earn: 'days:10' },
  { id: 't-himma', kind: 'title', name: 'صاحب الهمّة', v: 'صاحب الهمّة', earn: 'streak:15' },
  { id: 't-rafiq', kind: 'title', name: 'رفيق القرآن', v: 'رفيق القرآن', earn: 'streak:20' },
  { id: 't-faris', kind: 'title', name: 'فارس التحديات', v: 'فارس التحديات', earn: 'wins:15' },
  { id: 't-star', kind: 'title', name: 'نجم المقرأة', v: 'نجم المقرأة', earn: 'voices:2' },
  { id: 't-mutqin', kind: 'title', name: 'المُتقِن', v: 'المُتقِن', earn: 'perfect:10' },
  { id: 't-fajr', kind: 'title', name: 'فجر الهمّة', v: 'فجر الهمّة', earn: 'fajr:5' },
  { id: 't-night', kind: 'title', name: 'قارئ الليل', v: 'قارئ الليل', earn: 'night:10' },
  { id: 't-back', kind: 'title', name: 'العائد بقوة', v: 'العائد بقوة', earn: 'back:7' },
  { id: 't-amma', kind: 'title', name: 'حافظ جزء عمّ', v: 'حافظ جزء عمّ', earn: 'amma:1' },
  { id: 't-brave', kind: 'title', name: 'المقدام', v: 'المقدام', earn: 'brave:20' },
  { id: 't-champ', kind: 'title', name: 'بطل الأبطال', v: 'بطل الأبطال', earn: 'champ:1' },
  { id: 't-hero2', kind: 'title', name: 'وصيف الأبطال', v: 'وصيف الأبطال', earn: 'hero2:1' },
  { id: 't-hero3', kind: 'title', name: 'ثالث الأبطال', v: 'ثالث الأبطال', earn: 'hero3:1' },
  { id: 't-heroc', kind: 'title', name: 'بطل صفه في الأبطال', v: 'بطل صفه في الأبطال', earn: 'heroc:1' },
  { id: 't-athar', kind: 'title', name: 'صاحب الأثر', v: 'صاحب الأثر', earn: 'top:1' },
  { id: 't-iqra', kind: 'title', name: 'صاعد اقرأ وارتقِ', v: 'صاعد اقرأ وارتقِ', earn: 'iqra:10' },
  { id: 't-fix', kind: 'title', name: 'مُصحِّح أخطائه', v: 'مُصحِّح أخطائه', earn: 'fixed:20' },
  { id: 'c-emerald', kind: 'color', name: 'زمردي', v: '#0f8a5f', price: 15 },
  { id: 'c-ruby', kind: 'color', name: 'ياقوتي', v: '#c0263e', price: 15 },
  { id: 'c-royal', kind: 'color', name: 'أزرق ملكي', v: '#2554c7', price: 15 },
  { id: 'c-violet', kind: 'color', name: 'بنفسجي', v: '#7b3fbf', price: 20 },
  { id: 'c-gold', kind: 'color', name: 'ذهبي', v: '#b8860b', price: 35 },
  { id: 'i-moon', kind: 'icon', name: 'هلال', v: '🌙', price: 10 },
  { id: 'i-star', kind: 'icon', name: 'نجمة', v: '⭐', price: 10 },
  { id: 'i-book', kind: 'icon', name: 'مصحف', v: '📖', price: 10 },
  { id: 'i-gem', kind: 'icon', name: 'جوهرة', v: '💎', price: 25 },
  { id: 'i-lion', kind: 'icon', name: 'أسد', v: '🦁', price: 25 },
  { id: 'i-dove', kind: 'icon', name: 'حمامة', v: '🕊️', price: 20 },
  // 💡 أنوار متحركة على الاسم (نور واحد). كلها مخفية حتى يقرر المعلم: تُباع، أو تُنال بإنجاز، أو يمنحها
  { id: 'g-lantern', kind: 'glow', name: 'فانوس رمضان', v: 'lantern', price: 60, hidden: true },
  { id: 'g-bulbs', kind: 'glow', name: 'أضواء الزينة', v: 'bulbs', price: 50, hidden: true },
  { id: 'g-pulse', kind: 'glow', name: 'نبض ذهبي', v: 'pulse', price: 40, hidden: true },
  { id: 'g-twinkle', kind: 'glow', name: 'نجوم تتلألأ', v: 'twinkle', price: 50, hidden: true },
  { id: 'g-shine', kind: 'glow', name: 'بريق الذهب', v: 'shine', price: 60, hidden: true },
  { id: 'g-star8', kind: 'glow', name: 'زخرفة دوّارة', v: 'star8', price: 50, hidden: true },
  { id: 'g-mihrab', kind: 'glow', name: 'قوس المحراب', v: 'mihrab', price: 70, hidden: true },
  { id: 'g-hang', kind: 'glow', name: 'أهلّة ونجوم معلّقة', v: 'hang', price: 70, hidden: true },
  { id: 'g-neon', kind: 'glow', name: 'حروف من نور', v: 'neon', price: 80, hidden: true },
  { id: 'g-flow', kind: 'glow', name: 'إطار متدفّق', v: 'flow', price: 80, hidden: true },
  { id: 'g-crown', kind: 'glow', name: 'تاج النور', v: 'crown', price: 0, earn: 'top:1', hidden: true, rare: true },
  { id: 'g-halo', kind: 'glow', name: 'هالة البطل', v: 'halo', price: 0, earn: 'goldt:1', hidden: true, rare: true },
  { id: 'g-hcup', kind: 'glow', name: 'تاج بطل الأبطال', v: 'hcup', price: 0, earn: 'champ:1', rare: true },
  { id: 'g-hsil', kind: 'glow', name: 'بريق الوصيف الفضي', v: 'hsil', price: 0, earn: 'hero2:1', rare: true },
  { id: 'g-hbrz', kind: 'glow', name: 'وهج الثالث البرونزي', v: 'hbrz', price: 0, earn: 'hero3:1', rare: true },
  { id: 'x-fire', kind: 'fx', name: 'ألعاب نارية', v: 'fire', price: 40 },
  { id: 'x-stars', kind: 'fx', name: 'مطر النجوم', v: 'stars', price: 40 },
  { id: 'x-moon', kind: 'fx', name: 'أهلّة ذهبية', v: 'moon', price: 50 },
];
/** المتجر الفعلي: القائمة الأساسية مع تعديلات المعلم (السعر، الإخفاء) وما أضافه.
    الألقاب لا تُباع أبداً: لقب بلا شرط إنجاز يمنحه المعلم فقط */
export function shopItems(shop) {
  const mods = shop?.items || {};
  const base = CATALOG.map((x) => ({ ...x, ...(mods[x.id] || {}) }));
  const extra = Object.values(mods).filter((x) => x && x.custom && !CATALOG.some((c) => c.id === x.id));
  return [...base, ...extra].filter((x) => !x.deleted).map((x) => (x.kind === 'title' ? { ...x, price: 0, grantOnly: !x.earn } : x.earn ? { ...x, price: 0, grantOnly: false } : x));
}

/* ---------------- شروط الألقاب ومستوياتها ---------------- */
// ctx: { days, streak, wins, voices, perfect, fajr, night, back, amma:[عدد مرات تسميع كل سورة من جزء عمّ], brave, champ, top, iqra, fixed }
// المستوى k (١ برونزي، ٢ فضي، ٣ ذهبي) يحتاج need(n, k)؛ والأصل n × k
const cnt = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${ar(n)} ${few}` : `${ar(n)} ${many}`);
const times = (n) => cnt(n, 'مرة واحدة', 'مرتين', 'مرات', 'مرة');
export const MEDALS = ['🥉', '🥈', '🥇'];
export const AMMA = 37; // سور جزء عمّ (٧٨–١١٤)
export const EARN = {
  days: { txt: (n) => `يراجع ${cnt(n, 'يوماً', 'يومين', 'أيام', 'يوماً')} (متتالية أو متفرقة)` },
  streak: { txt: (n) => `يراجع ${cnt(n, 'يوماً', 'يومين', 'أيام', 'يوماً')} دون انقطاع` },
  wins: { need: (n, k) => n * k + 1, txt: (n) => `يفوز في التحديات أكثر من ${ar(n - 1)} مرة` },
  voices: { txt: (n) => `يُختار صوته «صوت الأسبوع» ${times(n)}` },
  perfect: { txt: (n) => `يسمّع ${cnt(n, 'تسميعاً', 'تسميعين', 'تسميعات', 'تسميعاً')} بدقة ١٠٠٪` },
  fajr: { txt: (n) => `يسمّع بين الفجر والشروق في ${cnt(n, 'يوم', 'يومين', 'أيام', 'يوماً')}` },
  night: { txt: (n) => `يسمّع بعد صلاة العشاء في ${cnt(n, 'ليلة', 'ليلتين', 'ليالٍ', 'ليلة')}` },
  back: { txt: (n) => `يعود بعد انقطاع أسبوع فأكثر ثم يواظب ${cnt(n, 'يوماً', 'يومين', 'أيام', 'يوماً')} متتالية` },
  amma: { need: (n, k) => k, txt: (k) => `يسمّع سور جزء عمّ كلها بدقة ٨٥٪ فأكثر${k > 1 ? ` (${times(k)})` : ''}`,
    val: (ctx) => (ctx.amma?.length ? Math.min(...ctx.amma) : 0), prog: (ctx, k) => ({ have: (ctx.amma || []).filter((c) => c >= k).length, need: AMMA, unit: 'سورة' }) },
  brave: { txt: (n) => `يقبل ${cnt(n, 'تحدياً', 'تحديين', 'تحديات', 'تحدياً')} ويشارك فيها، فاز أو خسر` },
  champ: { txt: (n) => `يفوز بنهائي مسابقة الأبطال ${times(n)}` },
  hero2: { txt: (n) => `يكون وصيف بطولة الأبطال ${times(n)}` },
  hero3: { txt: (n) => `يحرز المركز الثالث في بطولة الأبطال ${times(n)}` },
  heroc: { txt: (n) => `يكون بطل صفه في بطولة الأبطال ${times(n)}` },
  top: { txt: (n) => `يكون الأول في لوحة الشرف (في صفه أو على المرحلة) ${n === 1 ? 'شهراً' : n === 2 ? 'شهرين' : ar(n) + ' أشهر'}` },
  iqra: { txt: (n) => `يُتقن ${cnt(n, 'درساً', 'درسين', 'دروس', 'درساً')} في «اقرأ وارتقِ»` },
  goldt: { need: (n, k) => n * k, txt: (n) => `ينال ${n === 1 ? 'لقباً ذهبياً 🥇' : cnt(n, 'لقباً ذهبياً', 'لقبين ذهبيين', 'ألقاب ذهبية', 'لقباً ذهبياً') + ' 🥇'}` },
  fixed: { txt: (n) => `يُصلح ${cnt(n, 'خطأً', 'خطأين', 'أخطاء', 'خطأً')} من دفتر الأخطاء (يعيد الموضع صحيحاً)` },
};
/** الإنجازات التي يختار منها المعلم شرط نيل عنصر (مثل الأنوار) */
export const EARN_KEYS = [
  ['days', 'أيام مراجعة (متفرقة)'], ['streak', 'أيام مراجعة متتالية'], ['perfect', 'تسميعات بدقة ١٠٠٪'], ['fajr', 'أيام تسميع وقت الفجر'],
  ['night', 'ليالٍ بعد العشاء'], ['back', 'أيام مواظبة بعد انقطاع'], ['amma', 'ختم جزء عمّ (مرات)'], ['wins', 'فوز في التحديات (أكثر من)'],
  ['brave', 'تحديات شارك فيها'], ['champ', 'بطولة الأبطال (مرات)'], ['hero2', 'وصيف الأبطال (مرات)'], ['hero3', 'ثالث الأبطال (مرات)'], ['heroc', 'بطل صفه في الأبطال (مرات)'], ['top', 'الأول في لوحة الشرف (أشهر)'], ['voices', 'صوت الأسبوع (مرات)'],
  ['iqra', 'دروس «اقرأ وارتقِ»'], ['fixed', 'أخطاء أصلحها'], ['goldt', 'ألقاب ذهبية 🥇'],
];
const parseEarn = (e) => { const [k, n] = String(e || '').split(':'); return EARN[k] ? { k, n: +n || 1, E: EARN[k] } : null; };
const needOf = (e, k) => (e.E.need ? e.E.need(e.n, k) : e.n * k);
const valOf = (e, ctx) => (e.E.val ? e.E.val(ctx) : ctx?.[e.k] || 0);
/** نص شرط المستوى k (١ افتراضاً) */
export const earnText = (it, k = 1) => { const e = parseEarn(it.earn); return e ? e.E.txt(needOf(e, k)) : ''; };
/** أعداد المستويات الثلاثة، مثل «🥉 ١٠ · 🥈 ٢٠ · 🥇 ٣٠» */
export const earnSteps = (it) => { const e = parseEarn(it.earn); return e ? [1, 2, 3].map((k) => `${MEDALS[k - 1]} ${e.k === 'amma' ? '×' + ar(k) : e.k === 'wins' ? '+' + ar(needOf(e, k) - 1) : ar(needOf(e, k))}`).join(' · ') : ''; };
/** المستوى المستحق (٠ لم يُنل، ١ برونزي، ٢ فضي، ٣ ذهبي) */
export function earnLevel(it, ctx) {
  const e = parseEarn(it.earn); if (!e) return 0;
  const v = valOf(e, ctx);
  return [1, 2, 3].filter((k) => v >= needOf(e, k)).length;
}
/** {lvl, next, have, need, unit, txt} تقدّم اللقب نحو مستواه التالي (next=null عند الذهبي) */
export function earnProgress(it, ctx) {
  const e = parseEarn(it.earn); if (!e) return null;
  const lvl = earnLevel(it, ctx), next = lvl < 3 ? lvl + 1 : null;
  if (!next) return { lvl, next, done: true };
  const need = needOf(e, next), p = e.E.prog ? e.E.prog(ctx, next) : { have: valOf(e, ctx), need };
  return { lvl, next, have: Math.min(p.have, p.need), need: p.need, unit: p.unit || '', txt: e.E.txt(need), done: lvl >= 1 };
}
export const itemById = (shop, id) => shopItems(shop).find((x) => x.id === id);

/* ---------------- الأوسمة ---------------- */
// مستويات: برونزي، فضي، ذهبي. coins: مكافأة كل مستوى. المخفية تظهر «؟» حتى تُفتح
export const LEVELS = ['🥉 برونزي', '🥈 فضي', '🥇 ذهبي'];
export const ACH = [
  { id: 'streak', icon: '🔥', name: 'المداوم', desc: (n) => `${ar(n)} أيام متتالية مع القرآن`, at: [7, 30, 100], coins: [10, 25, 60] },
  { id: 'count', icon: '🎙️', name: 'المسمِّع', desc: (n) => `${ar(n)} تسميعاً`, at: [10, 50, 200], coins: [10, 25, 60] },
  { id: 'fajr', icon: '🌅', name: 'فجر الهمّة', desc: () => 'سمّع بين الفجر والشروق', hidden: true, coins: [20] },
  { id: 'back', icon: '🌱', name: 'العائد', desc: () => 'عاد إلى التسميع بعد انقطاع أسبوعين', hidden: true, coins: [15] },
  { id: 'jumuah', icon: '🕌', name: 'سبّاق الجمعة', desc: () => 'سمّع يوم الجمعة قبل الظهر', hidden: true, coins: [15] },
];
/** المستوى المستحق لكل وسام من بيانات الطالب. ctx: {streak, best, count, subs[], days:Set, prayer(dayMs)->times} */
export function achLevels(ctx) {
  const out = {};
  const best = Math.max(ctx.streak || 0, ctx.best || 0);
  const lv = (a, v) => a.at.reduce((n, t, i) => (v >= t ? i + 1 : n), 0);
  out.streak = lv(ACH[0], best);
  out.count = lv(ACH[1], ctx.count || 0);
  const times = (ctx.subs || []).map((x) => Date.parse(x.createdAt)).filter(Boolean);
  if (ctx.prayer) {
    if (times.some((t) => { const p = ctx.prayer(t); return t >= p.fajr && t < p.sunrise; })) out.fajr = 1;
    if (times.some((t) => { const p = ctx.prayer(t); const d = new Date(t + 3 * 3600e3); return d.getUTCDay() === 5 && t < p.dhuhr; })) out.jumuah = 1;
  }
  const days = [...(ctx.days || [])].sort();
  for (let i = 1; i < days.length; i++) if ((Date.parse(days[i]) - Date.parse(days[i - 1])) / 864e5 >= 14) { out.back = 1; break; }
  return out;
}
/** مكافآت الأوسمة المفتوحة */
export const achCoins = (ach) => ACH.reduce((n, a) => n + a.coins.slice(0, ach?.[a.id] || 0).reduce((s, c) => s + c, 0), 0);
/** هل يحقق شرط القطعة النادرة؟ need = 'streak:3' (وسام بمستوى) */
export function meetsNeed(it, ach) {
  if (!it.need) return true;
  const [id, l] = it.need.split(':');
  return (ach?.[id] || 0) >= (+l || 1);
}

/* ---------------- الرصيد ---------------- */
/** الرصيد: نقاط لوحة الشرف كلها + مكافآت الأوسمة والمعلم − المنفَق */
export function balance(points, wallet) {
  return Math.max(0, Math.floor(points || 0) + Math.floor(wallet?.bonus || 0) - Math.floor(wallet?.spent || 0));
}

/* ---------------- زينة الاسم ---------------- */
// مفاتيح المعاينة __pv_<نور>: اسم تجريبي يلبس كل نور (في المتجر وعند المعلم)
const PV = () => Object.fromEntries(Object.keys(GLOW).map((g) => ['__pv_' + g, { g }]));
let LOOKS = {};
/* ألقاب الشهر الماضي: { رقم الطالب: { t: 'قارئ الصف', r: 1, m: 'نوفمبر' } } تظهر تحت اسم الفائز طوال الشهر التالي */
let MT = {};
/** تاج أوائل المرحلة: ذهبي للأول، وفضي للثاني، وبرونزي للثالث */
const CROWN = { 1: ['#fcd34d', '#b45309', 'تاج ذهبي'], 2: ['#e5e7eb', '#6b7280', 'تاج فضي'], 3: ['#e7a76b', '#7c3d12', 'تاج برونزي'] };
export function crown(r) { const [f, s, t] = CROWN[r] || CROWN[3]; return `<svg class="lk-crown c${r}" viewBox="0 0 24 18" role="img" aria-label="${t}"><path d="M2 15.5h20L20.6 5.2l-5.1 4.2L12 1.8 8.5 9.4 3.4 5.2z" fill="${f}" stroke="${s}" stroke-width="1.3" stroke-linejoin="round"/><rect x="2" y="15" width="20" height="2.4" rx="1" fill="${s}"/><circle cx="12" cy="1.9" r="1.5" fill="${f}" stroke="${s}"/><circle cx="3.2" cy="5" r="1.3" fill="${f}" stroke="${s}"/><circle cx="20.8" cy="5" r="1.3" fill="${f}" stroke="${s}"/></svg>`; }
export function setMonthTitles(m) { MT = m || {}; document.querySelectorAll?.('[data-lk]').forEach((el) => delete el.dataset.lkSig); decorateAll(); }
/** ألقاب الشهر (أو الجولة) من نتيجة معلنة: أوائل كل صف حتى الثالث، وأوائل المرحلة الثلاثة يتقدّمون بتيجانهم */
export function monthTitlesFrom(res, monthName) {
  const out = {};
  if (!res) return out;
  const ord = ['', 'الأول', 'الثاني', 'الثالث'];
  Object.values(res.byClass || {}).forEach((L) => (L || []).slice(0, 3).forEach((x, i) => { if (x?.id && x.points > 0) out[x.id] = { t: i === 0 ? 'قارئ الصف' : `${ord[i + 1]} في الصف`, r: i + 1, m: monthName }; }));
  (res.stage || []).slice(0, 3).forEach((x, i) => { if (x?.id && x.points > 0) out[x.id] = { t: i === 0 ? 'شيخ المرحلة' : `${ord[i + 1]} على المرحلة`, r: i + 1, m: monthName, st: 1 }; });
  return out;
}
export const setLooks = (m) => { LOOKS = { ...PV(), ...(m || {}) }; decorateAll(); };
export const lookOf = (pn) => LOOKS[pn] || null;
export function setLook(pn, look) { LOOKS = { ...LOOKS, [pn]: look }; decorateAll(); }

/** يُطبّق الزينة على كل عنصر يحمل data-lk="رقم الطالب" (الاسم يبقى نصاً كما هو) */
function decorate(el) {
  const pn = el.dataset.lk, L = LOOKS[pn] || (pn.startsWith('__pv_') && GLOW[pn.slice(5)] != null ? { g: pn.slice(5) } : undefined);
  const M = el.dataset.lkNoTitle == null ? MT[pn] : null;
  const sig = JSON.stringify([L || {}, M || 0]);
  if (el.dataset.lkSig === sig) return;
  el.dataset.lkSig = sig;
  el.querySelectorAll(':scope > .lk-i, :scope > .lk-t, :scope > .lk-gx, :scope > .lk-m').forEach((x) => x.remove());
  el.classList.remove('lk', 'lk-f-green', 'lk-f-silver', 'lk-f-stars', 'lk-f-gold', 'lk-f-crown', 'lk-g', ...[...el.classList].filter((c) => c.startsWith('lk-g-')));
  el.style.removeProperty('--lkc');
  if (M) { el.classList.add('lk'); el.insertAdjacentHTML('beforeend', `<span class="lk-m r${M.r}${M.st ? ' st' : ''}">${M.st ? crown(M.r) : M.r === 1 ? '🏆' : M.r === 2 ? '🥈' : '🥉'} ${esc(M.t)}، ${esc(M.m)}</span>`); }
  if (!L) return;
  el.classList.add('lk');
  if (L.f) el.classList.add('lk-f-' + L.f);
  if (L.c) el.style.setProperty('--lkc', L.c);
  if (L.i) el.insertAdjacentHTML('afterbegin', `<span class="lk-i" aria-hidden="true">${esc(L.i)}</span>`);
  if (el.dataset.lkNoTitle == null) {
    // اللقب الذي اختاره، وبجانبه عدد بقية ألقابه (يُضغط لعرضها كلها)
    const all = Array.isArray(L.tt) ? L.tt : [], more = all.filter((x) => x[0] !== L.t).length;
    const chip = more ? `<span class="lk-n"${L.t ? ' dir="ltr"' : ''} role="button" tabindex="0" data-lkn="${esc(pn)}" aria-label="${esc(`ألقابه كلها (${all.length})`)}">${L.t ? '+' + ar(more) : `🏷️ ${ar(all.length)} ${all.length === 1 ? 'لقب' : all.length === 2 ? 'لقبان' : all.length <= 10 ? 'ألقاب' : 'لقباً'}`}</span>` : '';
    if (L.t) el.insertAdjacentHTML('beforeend', `<span class="lk-t${L.tl ? ' tl' + L.tl : ''}">${L.tl ? MEDALS[L.tl - 1] + ' ' : ''}${esc(L.t)}${chip ? ' ' + chip : ''}</span>`);
    else if (chip) el.insertAdjacentHTML('beforeend', `<span class="lk-t">${chip}</span>`);
  }
  if (L.g && GLOW[L.g] != null) { el.classList.add('lk-g', 'lk-g-' + L.g); if (GLOW[L.g]) el.insertAdjacentHTML(L.g === 'lantern' || L.g === 'star8' ? 'afterbegin' : 'beforeend', `<span class="lk-gx" aria-hidden="true">${GLOW[L.g]}</span>`); glowIO ? glowIO.observe(el) : el.classList.add('lk-on'); }
}
/* ---------------- الأنوار: عناصر إضافية لكل نور (والحركة في CSS) ---------------- */
const STAR8 = '<svg viewBox="0 0 24 24"><path d="M12 1l2.6 4.7L19.8 4.2 18.3 9.4 23 12l-4.7 2.6 1.5 5.2-5.2-1.5L12 23l-2.6-4.7-5.2 1.5 1.5-5.2L1 12l4.7-2.6L4.2 4.2l5.2 1.5z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>';
const LANTERN = '<svg viewBox="0 0 20 30"><path d="M10 0v3M6 3h8l2 4H4z" stroke="#a87b1d" stroke-width="1.2" fill="#c9971f"/><path d="M4 7h12l-1.5 15h-9z" fill="#3a2a0a" stroke="#c9971f" stroke-width="1.2"/><ellipse class="fl" cx="10" cy="15" rx="3" ry="4.6" fill="#ffd56a"/><path d="M5.5 22h9l-1.5 4h-6z" fill="#c9971f"/><path d="M8 26h4l-2 3z" fill="#a87b1d"/></svg>';
const GLOW = {
  lantern: LANTERN,
  bulbs: '<i></i><i></i><i></i><i></i><i></i><i></i><i></i>',
  pulse: '',
  twinkle: '<i>✦</i><i>✧</i><i>✦</i><i>✧</i>',
  shine: '<i></i>',
  star8: STAR8,
  mihrab: '<i></i>',
  hang: '<i>🌙</i><i>⭐</i>',
  neon: '',
  flow: '<i></i>',
  crown: '<i>👑</i>',
  halo: '<i></i>',
  hcup: '<i>🏆</i>',
  hsil: '<i>🥈</i>',
  hbrz: '<i>🥉</i>',
};
export const GLOWS = Object.keys(GLOW);
// تتحرك الأنوار في الأسماء الظاهرة على الشاشة فقط، حفاظاً على الجوالات الضعيفة
const glowIO = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('lk-on', e.isIntersecting)), { rootMargin: '40px' }) : null;
let dq = 0;
/* نافذة صغيرة بألقاب الطالب كلها مرتبة (الذهبي أولاً) عند الضغط على عدد الألقاب */
function showTitles(chip) {
  document.querySelector('.lk-pop')?.remove();
  const pn = chip.dataset.lkn, L = LOOKS[pn] || {}, all = (L.tt || []).slice().sort((a, b) => (b[1] || 0) - (a[1] || 0));
  if (!all.length) return;
  const pop = document.createElement('div'); pop.className = 'lk-pop'; pop.setAttribute('role', 'dialog');
  pop.innerHTML = `<b>🏷️ ألقابه (${ar(all.length)})</b><ul>${all.map(([t, l]) => `<li class="${t === L.t ? 'on' : ''}${l ? ' tl' + l : ''}">${l ? MEDALS[l - 1] : '🎖️'} ${esc(t)}${t === L.t ? ' <small>(يضعه تحت اسمه)</small>' : ''}</li>`).join('')}</ul>${MT[pn] ? `<p>${MT[pn].r === 1 ? (MT[pn].st ? '👑' : '🏆') : MT[pn].r === 2 ? '🥈' : '🥉'} ${esc(MT[pn].t)} · ${esc(MT[pn].m)}</p>` : ''}`;
  document.body.appendChild(pop);
  const r = chip.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  pop.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
}
if (typeof document !== 'undefined') {
  const hit = (e) => { const c = e.target.closest?.('.lk-n'); if (c) { e.preventDefault(); e.stopPropagation(); showTitles(c); return true; } if (!e.target.closest?.('.lk-pop')) document.querySelector('.lk-pop')?.remove(); return false; };
  document.addEventListener('click', hit, true);
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('lk-n')) hit(e); if (e.key === 'Escape') document.querySelector('.lk-pop')?.remove(); }, true);
  document.addEventListener('scroll', () => document.querySelector('.lk-pop')?.remove(), true);
}
export function decorateAll(root = document) {
  root.querySelectorAll?.('[data-lk]').forEach(decorate);
}
if (typeof document !== 'undefined') {
  new MutationObserver(() => { if (dq) return; dq = requestAnimationFrame(() => { dq = 0; decorateAll(); }); }).observe(document.documentElement, { childList: true, subtree: true });
}
/** عنوان الاسم مع الزينة: <b data-lk> */
export const nameTag = (pn, name, tag = 'b') => `<${tag} data-lk="${esc(pn)}">${esc(name)}</${tag}>`;

/* ---------------- تأثير الاحتفال ---------------- */
export function playFx(kind) {
  if (!kind || typeof document === 'undefined') return;
  const sym = kind === 'stars' ? ['⭐', '✨', '🌟'] : kind === 'moon' ? ['🌙', '✨'] : ['🎆', '🎇', '✨'];
  const box = document.createElement('div'); box.className = 'fx-rain'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: 26 }, (_, i) => `<span style="--x:${Math.random() * 100}%;--d:${(Math.random() * 0.9).toFixed(2)}s;--s:${(0.8 + Math.random() * 0.9).toFixed(2)}">${sym[i % sym.length]}</span>`).join('');
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3200);
}
