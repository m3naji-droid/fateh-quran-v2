// 🪙 مكافآت دوري الأبطال: عملات للمشاركة والفوز والمراكز، وتوقّعات الجمهور، وخصم المتجر للمشاركين.
// يحسبها جهاز المعلم من المباريات، ويمنح كل مكافأة مرة واحدة فقط (سجلّ «paid» في وثيقة البطولة).
import { TIE_GAP } from './heroes.js';

export const HRW_DEF = { on: true, reg: 100, play: 75, win: 125, perfect: 150, tajweed: 150, fighter: 250, semi: 500, cc: 750, third: 1000, ru: 1500, champ: 2500, pick: 50, disc: 20, discDays: 7 };
export const HRW_LABELS = [
  ['reg', 'المشاركة في البطولة'], ['play', 'خوض كل مباراة'], ['win', 'الفوز بمباراة (× رقم الدور)'], ['perfect', 'قراءة بدقة ١٠٠٪'],
  ['tajweed', 'تجويد بلا ملاحظات (المباشرة)'], ['fighter', 'المكافح: خسارة بفارق أقل من ٣٪'], ['semi', 'بلوغ نصف النهائي'], ['cc', 'بطل الصف'],
  ['third', '🥉 المركز الثالث'], ['ru', '🥈 الوصيف'], ['champ', '🏆 بطل الأبطال'], ['pick', 'توقّع صحيح من الجمهور'],
];

/** المكافآت المستحقة: [{ k: مفتاح فريد, pn, n: عملات, why }] (ومنها خصم المتجر: { k, pn, disc }) */
export function heroGrants(x, ms, picks = {}) {
  const R = { ...HRW_DEF, ...(x.rw || {}) }, out = [], add = (k, pn, n, why) => { if (pn && n > 0) out.push({ k, pn, n: Math.round(n), why }); };
  const real = ms.filter((m) => !m.bye && m.b);
  const players = new Map(); real.forEach((m) => [m.a, m.b].forEach((p) => p?.pn && players.set(p.pn, p)));
  players.forEach((p, pn) => add('reg_' + pn, pn, R.reg, 'المشاركة في البطولة'));
  for (const m of real) {
    for (const [side, P] of [['a', m.a], ['b', m.b]]) {
      const rs = [m['r' + side], ...(m.hist || []).map((h) => h['r' + side])].filter(Boolean);
      if (!rs.length) continue;
      add(`play_${m.id}_${P.pn}`, P.pn, R.play, 'خوض مباراة');
      if (rs.some((r) => (r.p ?? 0) >= 100)) add(`pf_${m.id}_${P.pn}`, P.pn, R.perfect, 'قراءة بدقة ١٠٠٪');
      if (m.live && rs.some((r) => r.ai === 0)) add(`tj_${m.id}_${P.pn}`, P.pn, R.tajweed, 'تجويد بلا ملاحظات');
    }
    if (m.kind === 'semi') [m.a, m.b].forEach((p) => add('sf_' + p.pn, p.pn, R.semi, 'بلوغ نصف النهائي'));
    if (m.done && m.winner && !(m.draw && !m.ra && !m.rb)) {
      add(`win_${m.id}_${m.winner}`, m.winner, R.win * Math.max(1, m.round || 1), `الفوز في ${m.kind === 'final' ? 'النهائي' : m.kind === 'semi' ? 'نصف النهائي' : m.third ? 'مباراة المركز الثالث' : 'الدور ' + (m.round || 1)}`);
      const lose = m.winner === m.a.pn ? m.b : m.a, ra = m.ra, rb = m.rb;
      if (ra && rb && ra.s != null && rb.s != null) { const d = Math.abs(ra.s - rb.s); if (d >= TIE_GAP && d < 3) add(`fg_${m.id}`, lose.pn, R.fighter, 'المكافح: خسارة بفارق ضئيل'); }
      // 🔮 توقّعات الجمهور
      (picks[m.id] || []).forEach((p) => { const w = m.winner === m.a.pn ? 'a' : 'b'; if (p.side === w && p.pn !== m.a.pn && p.pn !== m.b.pn) add(`pk_${m.id}_${p.pn}`, p.pn, R.pick, 'توقّع صحيح للفائز'); });
    }
  }
  Object.values(x.classChamps || {}).forEach((c) => add('cc_' + c.pn, c.pn, R.cc, 'بطل الصف'));
  if (x.status === 'done') {
    if (x.champion) add('ch_' + x.champion.pn, x.champion.pn, R.champ, '🏆 بطل الأبطال');
    if (x.runnerUp) add('ru_' + x.runnerUp.pn, x.runnerUp.pn, R.ru, '🥈 الوصيف');
    if (x.third) add('th_' + x.third.pn, x.third.pn, R.third, '🥉 المركز الثالث');
    if (R.disc > 0) { const until = new Date(new Date(x.doneAt || Date.now()).getTime() + (R.discDays || 7) * 864e5).toISOString(); players.forEach((p, pn) => out.push({ k: 'dc_' + pn, pn, disc: { pct: R.disc, until, t: x.name || 'الأبطال' } })); }
  }
  return out;
}
/** كؤوس أرض المقرأة: { رقم الطالب: 'g' | 's' | 'b' | 'f' } أعلى ما ناله في كل البطولات */
export function heroCups(tours) {
  const rank = { g: 4, s: 3, b: 2, f: 1 }, out = {}, set = (pn, t) => { if (pn && (!out[pn] || rank[t] > rank[out[pn]])) out[pn] = t; };
  (tours || []).forEach((x) => { if (x.status === 'done') { set(x.champion?.pn, 'g'); set(x.runnerUp?.pn, 's'); set(x.third?.pn, 'b'); } Object.values(x.classChamps || {}).forEach((c) => set(c.pn, 'f')); });
  return out;
}
