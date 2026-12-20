// 🧪 النسخة التجريبية (?demo): بيانات وهمية في جهاز الزائر فقط، ولا اتصال بقاعدة بيانات المقرأة الحقيقية.
// يستطيع المعلم الزائر أن يجرّب كل شيء كمعلم وكطالب، ولا يصل شيء مما يفعله إلى أحد.
import { loadQuran, ayahWords } from './quran.js';

const NAMES = ['يوسف أحمد', 'علي حسن', 'محمد خالد', 'عمر سعيد', 'عبدالله فهد', 'حمد ناصر', 'سلمان جاسم', 'إبراهيم يوسف', 'خليفة راشد', 'أحمد عيسى', 'فيصل مبارك', 'زياد عادل'];
const iso = (d) => new Date(Date.now() + d * 864e5).toISOString();
const set = (k, v) => localStorage.setItem('fp_' + k, JSON.stringify(v));
const get = (k) => { try { return JSON.parse(localStorage.getItem('fp_' + k)); } catch { return null; } };

export async function seedDemo() {
  banner();
  if (get('demoSeeded')) return;
  await loadQuran().catch(() => {});
  set('classes', [{ id: 'c1', name: 'الثاني الإعدادي ١' }, { id: 'c2', name: 'الثاني الإعدادي ٢' }]);
  const roster = {};
  NAMES.forEach((n, i) => (roster[String(7001 + i)] = { name: n, classId: i < 7 ? 'c1' : 'c2' }));
  set('roster', roster);
  const tasks = [
    { id: 'dt1', title: 'حفظ سورة النبأ (١–١٦)', surah: 78, from: 1, to: 16, mode: 'hifz', classId: 'all', classIds: [], studentIds: [], startAt: iso(-6), endAt: iso(3), due: iso(3).slice(0, 10), createdAt: iso(-6) },
    { id: 'dt2', title: 'تلاوة سورة الملك (١–١٤)', surah: 67, from: 1, to: 14, mode: 'recite', classId: 'all', classIds: [], studentIds: [], startAt: iso(-3), endAt: iso(5), due: iso(5).slice(0, 10), createdAt: iso(-3) },
    { id: 'dt3', title: 'حفظ سورة عبس (١–٢٣)', surah: 80, from: 1, to: 23, mode: 'hifz', classId: 'c1', classIds: [], studentIds: [], startAt: iso(-1), endAt: iso(7), due: iso(7).slice(0, 10), createdAt: iso(-1) },
  ];
  set('tasks', tasks);
  // تسليمات وهمية بدرجات مختلفة (الكلمات الخطأ موزعة على المقطع)
  const subs = [], P = [[96, 88, 100, 74, 91, 83, 67, 95, 79], [100, 92, 85, 97, 71, 89], [93, 81, 98]];
  tasks.forEach((t, ti) => P[ti].forEach((p, k) => {
    const pn = String(7001 + ((k * 3 + ti) % NAMES.length)), w = [];
    for (let a = t.from; a <= t.to; a++) ayahWords(t.surah, a).forEach((x) => w.push({ a, x }));
    const n = w.length || 50, bad = Math.round(((100 - p) / 100) * n), st = Array.from({ length: n }, (_, i) => (bad && i % Math.max(1, Math.floor(n / bad)) === 3 && i / Math.max(1, Math.floor(n / bad)) < bad ? 'w' : 'c')).join('');
    const mistakes = [...st].map((c, i) => (c === 'w' ? { i, a: w[i]?.a || t.from, w: w[i]?.x || '', st: 'w', h: '' } : null)).filter(Boolean);
    subs.push({ id: `ds${ti}_${k}`, pn, taskId: t.id, taskTitle: t.title, studentName: NAMES[+pn - 7001], classId: roster[pn].classId, className: roster[pn].classId === 'c1' ? 'الثاني الإعدادي ١' : 'الثاني الإعدادي ٢',
      surah: t.surah, from: t.from, to: t.to, mode: t.mode, auto: true, percent: p, wpm: 60 + k * 4, duration: 90 + k * 10, statuses: st, mistakes, counts: { correct: n - mistakes.length, wrong: mistakes.length, missing: 0 }, hints: 0, teacher: k % 3 === 0 ? { grade: p >= 90 ? 'ممتاز' : 'جيد جداً', note: 'أحسنت، بارك الله فيك' } : null, createdAt: iso(-(5 - ti) + k * 0.1), hasAudio: false });
  }));
  set('subs', subs);
  set('playCfg', { mode: 'all', on: Object.fromEntries(['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'L08', 'L09', 'L10', 'L11', 'L12'].map((k) => [k, true])), duel: true });
  set('manhajCfg', { exams: [{ id: 'de1', t: 'اختبار الوحدة الأولى', lessons: ['L03', 'L09', 'L10', 'L12', 'L13'], classes: [], pns: [], from: '', to: '', tries: 0, min: 40, mode: 'std', on: true }] });
  // كل الميزات مفعّلة لكل الطلاب حتى يرى الزائر المحتوى كاملاً
  set('qasrCfg', { vis: 'all', pns: [] });
  set('carCfg', { mode: 'all', pns: [], classes: [] });
  set('mihrabCfg', { mode: 'all', pns: [], classes: [] });
  set('examCfg', { mode: 'all', pns: [], classes: [] });
  set('iqraCfg', { pns: Object.keys(roster) });
  set('tname', 'معلم تجريبي');
  if (!get('session')) set('session', { role: 'teacher', name: 'معلم تجريبي' });
  set('capChecked', new Date().toISOString().slice(0, 10));
  set('demoSeeded', 1);
}

function banner() {
  const put = () => {
    if (document.getElementById('demoBar')) return;
    const b = document.createElement('div');
    b.id = 'demoBar';
    b.innerHTML = `<b>🧪 نسخة تجريبية للاطلاع</b><span>البيانات وهمية، وكل ما تفعله يبقى في جهازك فقط ولا يصل إلى أحد.</span>
      <div><button type="button" data-dm="t">👨‍🏫 ادخل كمعلم</button><button type="button" data-dm="s">🧑‍🎓 ادخل كطالب</button><button type="button" data-dm="r">↺ ابدأ من جديد</button></div>`;
    document.body.prepend(b);
    b.querySelectorAll('[data-dm]').forEach((x) => (x.onclick = () => {
      const k = x.dataset.dm;
      if (k === 'r') { Object.keys(localStorage).forEach((key) => { if (key.startsWith('demo:')) localStorage.removeItem(key.slice(5)); }); location.hash = '#/teacher'; location.reload(); return; }
      set('session', k === 't' ? { role: 'teacher', name: 'معلم تجريبي' } : { role: 'student', student: { id: '7001', name: NAMES[0], classId: 'c1' } });
      location.hash = k === 't' ? '#/teacher' : '#/student'; location.reload();
    }));
  };
  if (document.body) put(); else addEventListener('DOMContentLoaded', put);
}
