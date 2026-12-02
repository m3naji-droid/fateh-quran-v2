// 🚗 وضع السيارة: مراجعة صوتية بلا نظر للشاشة (للراكب).
// القارئ يتلو، والميكروفون مطفأ أثناء تلاوته، ثم يُفتح للطالب ليكمل. الحكم متسامح (٧٠٪)،
// وعند الخطأ يُسمَع الصحيح ثم فرصة ثانية. تُحتسب كل آية متقنة همّةً كالتدريب الحر.
// الطرق: أكمل الآية، ما بعدها؟، بالتناوب، استماع (بلا نقاط).
// يظهر لمن يختارهم المعلم من leaderboard/carCfg: { mode: 'all'|'pns'|'classes'|'none', pns, classes, reciter }
import { rangeWords, surahName, ayahCount, getSurahs, toArabicDigits as ar } from './quran.js';
import { RecitationSession, hasRecognition, RECITERS, ayahAudioUrl, openMic } from './speech.js';
import { align, score } from './align.js';
import { ClipPlayer, clipFor } from './talqeen.js';

export const CAR_MODES = [
  ['complete', 'أكمل الآية', 'يقرأ القارئ بداية الآية، وتكملها أنت'],
  ['next', 'ما بعدها؟', 'يقرأ القارئ آية، وتقرأ أنت التي بعدها'],
  ['alt', 'بالتناوب', 'آية من القارئ وآية منك'],
  ['listen', 'استماع', 'استماع فقط، بلا ميكروفون ولا نقاط'],
  ['read', 'قراءة متصلة', 'تقرأ متصلاً الآيات التي تحددها، وعند الخطأ تسمع «أعِد» فتعيد (مرتين)، ثم يقرأ القارئ الموضع فتعيده وتكمل'],
];
export const CAR_DEFAULT = { mode: 'none', pns: [], classes: [], reciter: '' };
export function carVisible(c, pn, classId) {
  const m = c?.mode || 'none';
  return m === 'all' || (m === 'pns' && (c.pns || []).includes(pn)) || (m === 'classes' && (c.classes || []).includes(classId));
}

const PASS = 70;
const DURS = [5, 10, 20];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const words = (s, a) => rangeWords(s, a, a);
/** عدد كلمات بداية الآية التي يتلوها القارئ في «أكمل الآية» */
const promptLen = (n) => (n <= 3 ? 1 : n <= 6 ? 2 : Math.min(4, Math.ceil(n * 0.3)));
const mmss = (sec) => `${ar(Math.floor(sec / 60))}:${ar(String(Math.floor(sec % 60)).padStart(2, '0'))}`;
const PK = 'fp_pref_car';
const loadPref = () => { try { return JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch { return {}; } };
const savePref = (p) => { try { localStorage.setItem(PK, JSON.stringify(p)); } catch {} };

/**
 * خطوات الجلسة: { s, a, kind }
 * complete: بداية الآية من القارئ ثم يكملها الطالب. next: القارئ يتلو الآية السابقة ثم الطالب يقرأ الآية.
 * turn: دور الطالب بلا تلقين (بعد آية القارئ في التناوب). play: آية القارئ في التناوب. listen: استماع فقط.
 */
export function buildSteps({ src, mode, smart = [], surah = 1, from = 1, to = 0 }) {
  if (mode === 'read') { const n = ayahCount(surah), f = Math.min(n, Math.max(1, from)); return n ? [{ s: surah, a: f, to: Math.min(n, Math.max(f, to || f)), kind: 'read' }] : []; }
  let seq = [];
  const amma = () => { const st = 78 + Math.floor(Math.random() * 37), out = []; for (let i = 0; i < 37; i++) { const s = 78 + ((st - 78 + i) % 37); for (let a = 1; a <= ayahCount(s); a++) out.push({ s, a }); } return out; };
  if (src === 'smart' || src === 'list') seq = smart.filter((x) => x && x.s && x.a && x.a <= ayahCount(x.s));
  else if (src === 'amma') seq = amma();
  else for (let a = Math.max(1, from); a <= ayahCount(surah); a++) seq.push({ s: surah, a });
  if (!seq.length) return [];
  if (mode === 'listen') return seq.map((x) => ({ ...x, kind: 'listen' }));
  if (mode === 'alt') {
    if (src === 'smart' || src === 'list') return seq.flatMap((x) => (x.a > 1 ? [{ s: x.s, a: x.a - 1, kind: 'play' }, { ...x, kind: 'turn' }] : [{ ...x, kind: 'complete' }]));
    // آيات السورة الفردية للقارئ والزوجية للطالب، وتبدأ كل سورة بالقارئ
    const st = seq[0].a % 2 === 0 ? 1 : 0; // إن بدأ من آية زوجية فالقارئ يبدأ بها
    return seq.map((x) => ({ ...x, kind: (x.a + st) % 2 === 1 ? 'play' : 'turn' }));
  }
  // «أكمل» و«ما بعدها»: من سورة مختارة بالترتيب في «أكمل»، وعشوائية فيما سواها
  const L = src === 'amma' || (src === 'surah' && mode === 'next') ? shuffle(seq) : seq;
  if (mode === 'complete') return L.map((x) => { const n = words(x.s, x.a).length; return n > 1 ? { ...x, kind: 'complete' } : x.a > 1 ? { ...x, kind: 'next' } : null; }).filter(Boolean);
  return L.map((x) => (x.a > 1 ? { ...x, kind: 'next' } : words(x.s, x.a).length > 1 ? { ...x, kind: 'complete' } : null)).filter(Boolean);
}

/**
 * ctx: { reciter, smart(): [{s,a}], onAyah(sub), onMiss({s,a,w}), onHit({s,a}), onEnd({sec, ok}), himma(): رقم الهمة الآن، lastRange }
 * يعيد { destroy }
 */
export function mountCar(ctx) {
  const ov = document.createElement('div');
  ov.className = 'car-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-label', 'وضع السيارة');
  document.body.appendChild(ov);
  document.documentElement.classList.add('car-on');
  const P = { src: 'smart', mode: 'complete', dur: 10, surah: ctx.lastRange?.surah || 67, from: 1, to: 0, reciter: ctx.reciter || RECITERS[0].id, ...loadPref() };
  const fixTo = () => { const n = ayahCount(P.surah); P.from = Math.min(n, Math.max(1, +P.from || 1)); if (!(+P.to >= P.from) || +P.to > n) P.to = Math.min(n, P.from + 9); };
  fixTo();
  try { speechSynthesis?.getVoices(); } catch {} // تُحمَّل الأصوات مبكراً لصوت «أعِد»
  if (!RECITERS.some((r) => r.id === P.reciter)) P.reciter = RECITERS[0].id;
  if (!hasRecognition) P.mode = 'listen';
  const player = new ClipPlayer();
  let tok = 0, dead = false, sess = null, cutListen = null, ac = null, stream = null, lock = null, paused = false, resume = null, ending = false;
  let R = null, gen = 0; // حالة الجلسة الجارية، ورقم الجلسة (لكيلا تستمر حلقة جلسة سابقة)

  /* ---------- أدوات الصوت ---------- */
  function tone(kind) {
    try {
      if (!ac) return;
      const seq = kind === 'ok' ? [[660, 0, 0.12], [880, 0.13, 0.18]] : kind === 'bad' ? [[330, 0, 0.18], [247, 0.2, 0.25]] : [[587, 0, 0.09]];
      seq.forEach(([f, t, d]) => {
        const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + t;
        o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + d + 0.02);
      });
    } catch {}
  }
  const playAyah = (s, a) => player.play(ayahAudioUrl(P.reciter, s, a), 0, null, 1);
  async function playPart(s, a, W, k, ws = 0) {
    try {
      const c = await clipFor(s, a, W, ws, k, P.reciter);
      let start = c.start, end = c.end;
      if (c.frac) {
        await new Promise((res) => { player.a.src = c.url; player.a.onloadedmetadata = res; setTimeout(res, 6000); });
        const d = player.a.duration || 0; start = d ? Math.max(0, d * c.frac[0] - 0.15) : 0; end = d ? d * c.frac[1] + 0.35 : 2.5;
      }
      return player.play(c.url, start, end, 1);
    } catch { return false; }
  }
  /** صوت «أعِد» بصوت الجهاز العربي، وإلا فنغمة خطأ */
  function sayAgain() {
    return new Promise((res) => {
      const done = () => { clearTimeout(t); res(); };
      const t = setTimeout(res, 2500);
      try {
        const ss = window.speechSynthesis, v = ss?.getVoices().find((x) => /^ar/i.test(x.lang));
        if (!ss || !v) { tone('bad'); setTimeout(done, 600); return; }
        const u = new SpeechSynthesisUtterance('أَعِدْ'); u.lang = v.lang; u.voice = v; u.rate = 0.9;
        u.onend = u.onerror = () => setTimeout(done, 150);
        ss.cancel(); ss.speak(u);
      } catch { tone('bad'); setTimeout(done, 600); }
    });
  }
  async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }
  const onVis = () => { if (document.visibilityState === 'visible' && R) wake(); }; // يُفقد قفل الشاشة عند الخروج من الصفحة
  document.addEventListener('visibilitychange', onVis);

  /* ---------- الإعداد ---------- */
  function setup() {
    R = null;
    const smartN = (ctx.smart?.() || []).length, RD = P.mode === 'read';
    fixTo();
    const S = getSurahs();
    const opt = (k, ic, t, sub) => `<button type="button" class="car-opt${P.src === k ? ' on' : ''}" data-src="${k}"><span class="i">${ic}</span><span><b>${t}</b><small>${sub}</small></span></button>`;
    ov.innerHTML = `<div class="car-setup">
      <div class="car-hd"><h2>🚗 وضع السيارة</h2><button type="button" class="car-x" id="carX" aria-label="إغلاق">✕</button></div>
      <p class="car-note">مراجعة بالصوت: القارئ يتلو وأنت تكمل، والتصحيح فوري بنغمة. تُحتسب الآيات المتقنة همّةً كالتدريب الحر.</p>
      ${RD ? '<b class="car-lb">الآيات</b>' : `${opt('smart', '🧠', 'مراجعة ذكية', smartN ? `${ar(smartN)} آية من دفتر أخطائك وآخر ما قرأت` : 'آخر ما قرأت')}
      ${opt('amma', '📗', 'جزء عمّ', 'من النبأ إلى الناس')}
      ${opt('surah', '📌', 'سورة أختارها', `${esc(surahName(P.surah))}، من الآية ${ar(P.from)}`)}`}
      <div class="car-sp" id="carSp" ${P.src === 'surah' || RD ? '' : 'hidden'}><select id="carSu" aria-label="السورة">${S.map((x, i) => `<option value="${i + 1}" ${i + 1 === +P.surah ? 'selected' : ''}>${ar(i + 1)}. ${esc(x.name)}</option>`).join('')}</select>
        <label>من الآية <input type="number" id="carFr" min="1" max="${ayahCount(P.surah)}" value="${P.from}" inputmode="numeric"></label>${RD ? `<label>إلى <input type="number" id="carTo" min="1" max="${ayahCount(P.surah)}" value="${P.to}" inputmode="numeric"></label>` : ''}</div>
      <b class="car-lb">طريقة المراجعة</b>
      <div class="car-seg" id="carMd">${CAR_MODES.map(([k, t]) => `<button type="button" data-md="${k}" class="${P.mode === k ? 'on' : ''}" ${!hasRecognition && k !== 'listen' ? 'disabled' : ''}>${t}</button>`).join('')}</div>
      <p class="car-desc" id="carMdD">${CAR_MODES.find((m) => m[0] === P.mode)[2]}</p>
      ${RD ? '' : `<b class="car-lb">المدة</b>
      <div class="car-seg" id="carDu">${DURS.map((d) => `<button type="button" data-du="${d}" class="${+P.dur === d ? 'on' : ''}">${ar(d)} ${d === 5 || d === 10 ? 'دقائق' : 'دقيقة'}</button>`).join('')}</div>`}
      <label class="car-lb car-rc">القارئ <select id="carRc">${RECITERS.map((r) => `<option value="${r.id}" ${r.id === P.reciter ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <button type="button" class="car-go" id="carGo">▶ ابدأ</button>
      ${hasRecognition ? '' : '<div class="car-warn">متصفحك لا يدعم التعرّف على الكلام، فالمتاح هنا «استماع» فقط. جرّب كروم أو سفاري الحديث للمراجعة بصوتك.</div>'}
      <div class="car-warn">🚗 هذا الوضع للراكب فقط، لا للسائق. تبقى الشاشة مضاءة، وكل شيء بالصوت.</div></div>`;
    const $ = (q) => ov.querySelector(q);
    $('#carX').onclick = destroy;
    ov.querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => { P.src = b.dataset.src; savePref(P); setup(); }));
    ov.querySelectorAll('[data-md]').forEach((b) => (b.onclick = () => { const was = P.mode === 'read'; P.mode = b.dataset.md; savePref(P); if (was !== (P.mode === 'read')) return setup(); ov.querySelectorAll('[data-md]').forEach((x) => x.classList.toggle('on', x === b)); $('#carMdD').textContent = CAR_MODES.find((m) => m[0] === P.mode)[2]; }));
    ov.querySelectorAll('[data-du]').forEach((b) => (b.onclick = () => { P.dur = +b.dataset.du; savePref(P); ov.querySelectorAll('[data-du]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#carRc').onchange = (e) => { P.reciter = e.target.value; savePref(P); };
    const su = $('#carSu'), fr = $('#carFr'), tt = $('#carTo');
    const lbl = () => { const e = ov.querySelector('[data-src="surah"] small'); if (e) e.textContent = `${surahName(P.surah)}، من الآية ${ar(P.from)}`; };
    su.onchange = () => { P.surah = +su.value; P.from = 1; P.to = 0; fixTo(); fr.value = 1; fr.max = ayahCount(P.surah); if (tt) { tt.value = P.to; tt.max = ayahCount(P.surah); } savePref(P); lbl(); };
    fr.onchange = () => { P.from = Math.round(+fr.value || 1); fixTo(); fr.value = P.from; if (tt) tt.value = P.to; savePref(P); lbl(); };
    if (tt) tt.onchange = () => { P.to = Math.min(ayahCount(P.surah), Math.max(P.from, Math.round(+tt.value || P.from))); tt.value = P.to; savePref(P); };
    $('#carGo').onclick = () => start(P.src === 'smart' && !RD ? (ctx.smart?.() || []) : [], RD ? 'surah' : P.src);
  }

  /* ---------- الجلسة ---------- */
  async function start(smart, src = P.src) {
    if (!hasRecognition) P.mode = 'listen';
    if (src === 'smart' && !smart.length && ctx.lastRange) { for (let a = ctx.lastRange.from; a <= ctx.lastRange.to; a++) smart.push({ s: ctx.lastRange.surah, a }); }
    const steps = buildSteps({ src, mode: P.mode, smart, surah: P.surah, from: P.from, to: P.to });
    if (!steps.length) { ov.querySelector('#carGo').textContent = 'لا توجد آيات للمراجعة بعد، اختر «جزء عمّ» أو سورة'; return; }
    try { const AC = window.AudioContext || window.webkitAudioContext; ac = ac || new AC(); if (ac.state === 'suspended') await ac.resume(); } catch {}
    if (P.mode !== 'listen' && !stream) {
      try { stream = await openMic(); }
      catch (e) { ov.querySelector('#carGo').textContent = '🎙️ ' + e.message; return; }
    }
    wake();
    R = { steps, i: 0, t0: Date.now(), dur: P.mode === 'read' ? 3600 : P.dur * 60, errs: 0, ok: 0, tried: 0, first: 0, miss: [], h0: ctx.himma?.() ?? null, played: 0, pausedMs: 0 };
    ov.innerHTML = `<div class="car-run">
      <div class="car-top"><span id="cSu"></span><span id="cCt"></span></div><div class="car-prog"><i id="cPr"></i></div>
      <div class="car-st" id="cSt"></div>
      <div class="car-ay quran" id="cAy"></div>
      <div class="car-orb" id="cOrb"><i id="cOi">🔊</i></div>
      <div class="car-wave" id="cWv">${'<i></i>'.repeat(9)}</div>
      <div class="car-lbl" id="cLb"></div><div class="car-fb" id="cFb"></div>
      <div class="car-btns"><button type="button" class="car-b" id="cPa">⏸ إيقاف مؤقت</button><button type="button" class="car-b end" id="cEn">⏹ إنهاء</button></div></div>`;
    ov.querySelector('#cPa').onclick = togglePause;
    ov.querySelector('#cEn').onclick = () => finish();
    const clock = setInterval(() => { if (!R || dead) return clearInterval(clock); paintTime(); }, 1000);
    loop(++gen);
  }
  const elapsed = () => (R ? (Date.now() - R.t0 - R.pausedMs - (paused ? Date.now() - paused : 0)) / 1000 : 0);
  function paintTime() {
    const e = elapsed(), left = Math.max(0, R.dur - e);
    const ct = ov.querySelector('#cCt'), pr = ov.querySelector('#cPr');
    if (R.rd) { if (ct) ct.textContent = `✓ ${ar(R.rd.done.size)} / ${ar(R.rd.nA)}، ⏱ ${mmss(e)}`; if (pr) pr.style.width = Math.round((R.rd.okN() / R.rd.W.length) * 100) + '%'; return; }
    if (ct) ct.textContent = `${P.mode === 'listen' ? `🎧 ${ar(R.played)}` : `✓ ${ar(R.ok)}`}، ⏱ ${mmss(left)}`;
    if (pr) pr.style.width = Math.min(100, (e / R.dur) * 100) + '%';
  }
  function togglePause() {
    const b = ov.querySelector('#cPa');
    if (!paused) {
      paused = Date.now(); tok++; player.stop(); try { sess?.cancel(); } catch {} sess = null; cutListen?.(); cutListen = null;
      b.textContent = '▶ متابعة'; setPhase('pause', '⏸', 'متوقف مؤقتاً'); ov.querySelector('#cSt').textContent = '';
    } else {
      R.pausedMs += Date.now() - paused; paused = false; b.textContent = '⏸ إيقاف مؤقت'; resume?.(); resume = null;
    }
  }
  async function loop(g) {
    while (R && !dead && !ending && g === gen) {
      if (paused) { await new Promise((r) => (resume = r)); continue; }
      if (R.i >= R.steps.length || elapsed() >= R.dur) break;
      const r = await doStep(R.steps[R.i], tok);
      if (r === 'cut') continue; // أُوقف مؤقتاً: تُعاد الخطوة نفسها
      R.i++;
    }
    if (R && !dead && !ending && g === gen) finish();
  }
  function setPhase(cls, ic, lbl) {
    const o = ov.querySelector('#cOrb'); if (!o) return;
    o.className = 'car-orb ' + cls; ov.querySelector('#cOi').textContent = ic; ov.querySelector('#cLb').textContent = lbl;
    ov.querySelector('#cWv').classList.toggle('on', cls === 'mic');
  }
  /** نص الآية: البداية المتلوّة ذهبية، وما لم يُقرأ نقاط، وما قرأه صحيحاً يظهر */
  function paintAyah(W, { k = 0, shown = null, all = false, bad = null } = {}) {
    const el = ov.querySelector('#cAy'); if (!el) return;
    el.innerHTML = W.map((w, j) => (j < k ? `<span class="q">${esc(w.text)}</span>`
      : all || shown?.[j - k] ? `<span class="${bad?.[j - k] ? 'bad' : 'w'}">${esc(w.text)}</span>` : '<span class="dot">•</span>')).join(' ');
  }
  async function doStep(st, my) {
    const cut = () => my !== tok || dead || ending;
    const W = words(st.s, st.a);
    ov.querySelector('#cSu').textContent = `سورة ${surahName(st.s)}، آية ${ar(st.a)}`;
    ov.querySelector('#cFb').textContent = '';
    paintTime();
    if (st.kind === 'read') return readStep(st, my);
    if (st.kind === 'listen' || st.kind === 'play') {
      ov.querySelector('#cSt').textContent = st.kind === 'play' ? '🔊 القارئ يقرأ، ثم دورك بالآية التالية' : '🎧 استمع';
      paintAyah(W, { all: true }); setPhase('spk', '🔊', 'القارئ يتلو');
      await playAyah(st.s, st.a); if (cut()) return 'cut';
      if (st.kind === 'listen') R.played++;
      await sleep(st.kind === 'listen' ? 700 : 250);
      return cut() ? 'cut' : 'done';
    }
    let k = 0;
    if (st.kind === 'complete') {
      k = promptLen(W.length);
      ov.querySelector('#cSt').textContent = '🔊 استمع لبداية الآية…';
      paintAyah(W, { k }); setPhase('spk', '🔊', 'القارئ يقرأ بداية الآية');
      await playPart(st.s, st.a, W, k);
    } else if (st.kind === 'next') {
      ov.querySelector('#cSu').textContent = `سورة ${surahName(st.s)}، آية ${ar(st.a - 1)}`;
      ov.querySelector('#cSt').textContent = '🔊 استمع… ثم اقرأ الآية التي بعدها';
      paintAyah(words(st.s, st.a - 1), { all: true }); setPhase('spk', '🔊', 'القارئ يتلو');
      await playAyah(st.s, st.a - 1);
      ov.querySelector('#cSu').textContent = `سورة ${surahName(st.s)}، آية ${ar(st.a)}`;
    }
    if (cut()) return 'cut';
    const target = W.slice(k);
    for (let attempt = 1; attempt <= 2; attempt++) {
      ov.querySelector('#cSt').textContent = attempt === 1 ? (st.kind === 'complete' ? '🎙️ أكمل الآية' : st.kind === 'next' ? '🎙️ ما الآية التي بعدها؟' : '🎙️ دورك') : '🎙️ أعدها الآن';
      paintAyah(W, { k, shown: [] }); setPhase('mic', '🎙️', 'أسمعك…');
      tone('go'); await sleep(250);
      if (cut()) return 'cut';
      const r = await hear(target, W, k, my);
      if (cut()) return 'cut';
      if (r.err) { ov.querySelector('#cFb').textContent = r.err; await sleep(2500); return 'done'; }
      if (attempt === 1) R.tried++;
      if (r.percent >= PASS) {
        R.ok++; if (attempt === 1) R.first++;
        tone('ok'); paintAyah(W, { k, all: true }); setPhase('ok', '✓', `أحسنت ${ar(r.percent)}٪`);
        ctx.onAyah?.({ surah: st.s, from: st.a, to: st.a, percent: r.percent, statuses: '', duration: r.dur || 0 });
        ctx.onHit?.({ s: st.s, a: st.a });
        paintTime(); await sleep(800);
        return 'done';
      }
      tone('bad');
      paintAyah(W, { k, all: true, bad: r.bad });
      ov.querySelector('#cFb').textContent = !r.heard ? 'لم أسمعك جيداً.' : r.w ? `الصحيح: «${r.w}»` : '';
      if (attempt === 1) {
        setPhase('no', '↺', 'استمع للصحيح ثم أعدها');
        ov.querySelector('#cSt').textContent = '🔁 استمع للصحيح';
        await sleep(600); if (cut()) return 'cut';
        await playAyah(st.s, st.a); if (cut()) return 'cut';
        await sleep(300);
      } else {
        setPhase('no', '📌', 'أُضيفت لدفترك للمراجعة');
        const m = { s: st.s, a: st.a, w: r.w || W[k]?.text || '' };
        if (!R.miss.some((x) => x.s === m.s && x.a === m.a)) R.miss.push(m);
        ctx.onMiss?.(m);
        await sleep(1400);
      }
    }
    return 'done';
  }
  /* ---------- 📖 القراءة المتصلة ---------- */
  // يقرأ الطالب المقطع متصلاً والميكروفون مفتوح. عند خطأ واضح (كلمة خاطئة أو متروكة وقرأ بعدها كلمتين)
  // أو سكوت طويل: «أعِد» من بداية الآية إن كانت قصيرة، وإلا من قبل الخطأ بكلمتين. وفي الثالثة يقرأ القارئ الموضع فقط، ثم يعيده الطالب ويكمل.
  const SHORT = 6, WIN = 80;
  async function readStep(st, my) {
    const cut = () => my !== tok || dead || ending;
    if (!R.rd) {
      const W = rangeWords(st.s, st.a, st.to), ay = {};
      W.forEach((w, i) => { const x = (ay[w.ayah] = ay[w.ayah] || { i0: i, n: 0 }); x.n++; });
      const ok = new Uint8Array(W.length);
      R.rd = { s: st.s, W, ay, ok, nA: Object.keys(ay).length, pos: 0, errAt: -1, errN: 0, done: new Set(), helped: new Set(), retried: new Set(), okN: () => ok.reduce((a, b) => a + b, 0) };
    }
    const D = R.rd;
    while (!cut()) {
      if (D.pos >= D.W.length) return 'done';
      const r = await readRun(D, my);
      if (cut() || r.type === 'cut') return 'cut';
      if (r.type === 'err') { const g = await readErr(D, r.e, r.stall, my); if (g === 'cut') return 'cut'; }
    }
    return 'cut';
  }
  function paintRead(D, bad = -1) {
    // تُعرض الآية التي فيها أول كلمة لم تُقرأ بعد
    const first = bad >= 0 ? bad : Math.min(D.W.length - 1, D.ok.findIndex((x, i) => i >= D.pos && !x) < 0 ? D.W.length - 1 : D.ok.findIndex((x, i) => i >= D.pos && !x));
    const a = D.W[first].ayah, A = D.ay[a];
    ov.querySelector('#cSu').textContent = `سورة ${surahName(D.s)}، آية ${ar(a)}`;
    const el = ov.querySelector('#cAy');
    if (el) el.innerHTML = D.W.slice(A.i0, A.i0 + A.n).map((w, j) => { const g = A.i0 + j; return g === bad ? `<span class="bad">${esc(w.text)}</span>` : D.ok[g] ? `<span class="w">${esc(w.text)}</span>` : '<span class="dot">•</span>'; }).join(' ');
  }
  function creditAyahs(D) {
    Object.entries(D.ay).forEach(([a, A]) => {
      a = +a; if (D.done.has(a)) return;
      for (let i = A.i0; i < A.i0 + A.n; i++) if (!D.ok[i]) return;
      D.done.add(a); R.tried++;
      if (D.helped.has(a)) return;
      R.ok++; if (!D.retried.has(a)) R.first++;
      const percent = D.retried.has(a) ? 90 : 100;
      ctx.onAyah?.({ surah: D.s, from: a, to: a, percent, statuses: '', duration: Math.round(A.n * 0.8) });
      ctx.onHit?.({ s: D.s, a });
    });
    paintTime();
  }
  /** جلسة استماع متصلة من D.pos حتى خطأ أو نهاية نافذة الكلمات */
  function readRun(D, my) {
    return new Promise((resolve) => {
      let over = false;
      const base = D.pos, target = D.W.slice(base, base + WIN);
      const bars = [...ov.querySelectorAll('#cWv i')];
      const out = (r) => { if (over) return; over = true; cutListen = null; const s0 = sess; sess = null; try { s0?.cancel(); } catch {} resolve(r); };
      cutListen = () => out({ type: 'cut' });
      if (my !== tok) return out({ type: 'cut' });
      ov.querySelector('#cSt').textContent = base === 0 && !D.started ? '🎙️ ابدأ القراءة' : '🎙️ أكمل القراءة';
      D.started = true;
      ov.querySelector('#cFb').textContent = '';
      setPhase('mic', '🎙️', 'أسمعك…'); paintRead(D); tone('go');
      sess = new RecitationSession({
        stream, ac, idleSeconds: 8, maxSeconds: 3600,
        onLevel: (v) => bars.forEach((b, i) => (b.style.height = 6 + Math.round(v * (18 + ((i * 7) % 13) * 2)) + 'px')),
        onTranscript: (tx) => {
          if (over) return;
          const res = align(target, tx, { partial: true }), st = res.status;
          st.forEach((x, j) => { if (x === 'correct') D.ok[base + j] = 1; });
          // خطأ واضح: كلمة خاطئة أو متروكة، وقرأ بعدها كلمتين على الأقل
          const e = st.findIndex((x) => x === 'wrong' || x === 'missing');
          if (e >= 0 && st.slice(e + 1).filter((x) => x !== 'pending').length >= 2) { for (let j = e; j < st.length; j++) D.ok[base + j] = 0; return out({ type: 'err', e: base + e }); }
          creditAyahs(D); paintRead(D);
          if (st.every((x) => x === 'correct')) { D.pos = base + target.length; out({ type: 'win' }); }
        },
        onError: (m) => { const f = ov.querySelector('#cFb'); if (f) f.textContent = m; },
      });
      // سكت طويلاً: نعدّه توقفاً عند أول كلمة لم يقرأها
      sess.onAutoStop = () => { const j = D.ok.findIndex((x, i) => i >= base && !x); if (j < 0) { D.pos = D.W.length; out({ type: 'win' }); } else out({ type: 'err', e: j, stall: true }); };
      sess.start().catch((e) => out({ type: 'err', e: base, stall: true, msg: e.message }));
    });
  }
  async function readErr(D, e, stall, my) {
    const cut = () => my !== tok || dead || ending;
    const w = D.W[e], a = w.ayah, A = D.ay[a];
    if (D.errAt >= 0 && Math.abs(e - D.errAt) <= 1) D.errN++; else { D.errAt = e; D.errN = 1; }
    const restart = A.n <= SHORT ? A.i0 : Math.max(A.i0, e - 2);
    for (let i = restart; i < D.W.length; i++) D.ok[i] = 0;
    D.pos = restart; D.retried.add(a); R.errs++;
    paintRead(D, e);
    if (D.errN <= 2) {
      setPhase('no', '↺', 'أعِد');
      ov.querySelector('#cSt').textContent = stall ? '🔁 توقفت؟ أعِد' : '🔁 أعِد';
      ov.querySelector('#cFb').textContent = restart === A.i0 ? 'من بداية الآية' : `من «${D.W[restart].text}»`;
      await sayAgain(); if (cut()) return 'cut';
      await sleep(250);
      return 'again';
    }
    // الثالثة: يقرأ القارئ الموضع فقط، ثم يعيده الطالب ويكمل
    D.helped.add(a);
    const m = { s: D.s, a, w: w.text };
    if (!R.miss.some((x) => x.s === m.s && x.a === m.a)) R.miss.push(m);
    ctx.onMiss?.(m);
    tone('bad');
    setPhase('spk', '🔊', 'اسمع الموضع ثم أعده وأكمل');
    ov.querySelector('#cSt').textContent = '🔊 القارئ يقرأ الموضع';
    ov.querySelector('#cFb').textContent = `الصحيح: «${w.text}»`;
    const el = ov.querySelector('#cAy');
    if (el) el.innerHTML = D.W.slice(A.i0, A.i0 + A.n).map((x, j) => { const g = A.i0 + j; return g >= restart && g <= e + 1 ? `<span class="q">${esc(x.text)}</span>` : g < restart ? `<span class="w">${esc(x.text)}</span>` : '<span class="dot">•</span>'; }).join(' ');
    await sleep(400); if (cut()) return 'cut';
    const AW = D.W.slice(A.i0, A.i0 + A.n);
    await playPart(D.s, a, AW, Math.min(A.n, e - A.i0 + 2), restart - A.i0);
    if (cut()) return 'cut';
    D.errN = 2; // إن أخطأ فيه مرة أخرى يُعاد له الموضع مباشرة
    await sleep(300);
    return 'again';
  }

  /** يفتح الميكروفون ويستمع حتى يكمل أو يسكت */
  function hear(target, W, k, my) {
    return new Promise((resolve) => {
      let over = false;
      const shown = [];
      const bars = [...ov.querySelectorAll('#cWv i')];
      const end = async () => {
        if (over) return; over = true;
        const s0 = sess; sess = null; cutListen = null;
        let r = { transcript: '', duration: 0 };
        try { r = (await s0?.stop()) || r; } catch {}
        const tx = r.transcript || s0?.transcript || '';
        const a1 = align(target, tx), p1 = score(a1, r.duration || 0, target).percent;
        let best = a1, p = p1;
        if (k > 0) { const a2 = align(W, tx), p2 = score(a2, r.duration || 0, W).percent; if (p2 > p) { p = p2; best = { ...a2, status: a2.status.slice(k) }; } }
        const j = best.status.findIndex((x) => x !== 'correct');
        resolve({ percent: p, dur: r.duration || 0, heard: !!tx.trim(), w: j >= 0 ? target[j]?.text : '', bad: best.status.map((x) => x !== 'correct') });
      };
      cutListen = () => { if (!over) { over = true; resolve({ percent: 0, cut: true }); } };
      if (my !== tok) return cutListen();
      sess = new RecitationSession({
        stream, ac, idleSeconds: 6, maxSeconds: Math.min(120, Math.max(15, 8 + target.length * 2.2)),
        onLevel: (v) => bars.forEach((b, i) => (b.style.height = 6 + Math.round(v * (18 + ((i * 7) % 13) * 2)) + 'px')),
        onTranscript: (tx) => {
          if (over) return;
          const res = align(target, tx, { partial: true });
          res.status.forEach((x, j) => (shown[j] = x === 'correct' || shown[j]));
          paintAyah(W, { k, shown });
          if (res.status.every((x) => x === 'correct')) end();
        },
        onError: (m) => { const f = ov.querySelector('#cFb'); if (f) f.textContent = m; },
      });
      sess.onAutoStop = end;
      sess.start().catch((e) => { if (!over) { over = true; sess = null; resolve({ err: e.code === 'cancelled' ? '' : '🎙️ ' + e.message }); } });
    });
  }
  function finish() {
    if (!R || ending) return;
    ending = true; tok++; player.stop(); try { sess?.cancel(); } catch {} sess = null; cutListen?.();
    const sec = Math.round(elapsed()), S = R; R = null; ending = false; paused = false; resume?.(); resume = null;
    try { lock?.release(); } catch {} lock = null;
    ctx.onEnd?.({ sec, ok: S.ok });
    const h1 = ctx.himma?.(), gain = S.h0 != null && h1 != null ? Math.max(0, h1 - S.h0) : null;
    const listen = P.mode === 'listen', mins = Math.max(1, Math.round(sec / 60));
    ov.innerHTML = `<div class="car-sum">
      <h2>🚗 وصلت بالسلامة!</h2>
      ${listen ? `<div class="car-big">${ar(S.played)}</div><div class="car-sub">آية استمعت إليها في ${ar(mins)} ${mins <= 10 && mins > 2 ? 'دقائق' : 'دقيقة'}</div>`
        : `<div class="car-big">${ar(S.ok)} / ${ar(S.tried)}</div><div class="car-sub">آية ${P.mode === 'read' ? 'قرأتها دون مساعدة القارئ' : 'أتقنتها'} في ${ar(mins)} ${mins <= 10 && mins > 2 ? 'دقائق' : 'دقيقة'}</div>
      <div class="car-tiles"><div><b>⭐ ${gain != null ? `+${ar(gain)}` : ar(S.ok)}</b><span>همّة</span></div><div><b>🎯 ${ar(S.tried ? Math.round((S.first / S.tried) * 100) : 0)}٪</b><span>${P.mode === 'read' ? 'بلا تنبيه' : 'من أول مرة'}</span></div>
      <div><b>${ar(S.miss.length)}</b><span>للمراجعة${P.mode === 'read' && S.errs ? `، ${S.errs === 1 ? 'تنبيه واحد' : S.errs === 2 ? 'تنبيهان' : `${ar(S.errs)} ${S.errs <= 10 ? 'تنبيهات' : 'تنبيهاً'}`}` : ''}</span></div><div><b>⏱ ${ar(mins)}</b><span>دقيقة</span></div></div>`}
      ${S.miss.length ? `<div class="car-weak"><b>📌 أُضيفت لدفتر الأخطاء:</b>${S.miss.slice(0, 6).map((m) => `<p>${esc(surahName(m.s))} ${ar(m.a)}: ${esc(m.w)}</p>`).join('')}</div>` : ''}
      <div class="car-sbtn">${S.miss.length ? '<button type="button" class="car-go gold" id="cMs">🔁 راجعها الآن</button>' : ''}
      <button type="button" class="car-go" id="cAg">↺ جلسة جديدة</button><button type="button" class="car-b" id="cCl">✕ إغلاق</button></div></div>`;
    const ms = ov.querySelector('#cMs');
    if (ms) ms.onclick = () => { if (P.mode === 'listen' || P.mode === 'read') P.mode = 'complete'; start(S.miss.map((m) => ({ s: m.s, a: m.a })), 'list'); };
    ov.querySelector('#cAg').onclick = setup;
    ov.querySelector('#cCl').onclick = destroy;
  }
  function destroy() {
    if (dead) return;
    if (R) finish();
    dead = true; tok++; player.stop(); try { sess?.cancel(); } catch {} cutListen?.(); resume?.();
    try { lock?.release(); } catch {}
    stream?.getTracks().forEach((t) => t.stop()); stream = null;
    try { ac?.close(); } catch {}
    document.removeEventListener('visibilitychange', onVis);
    document.documentElement.classList.remove('car-on');
    ov.remove();
    ctx.onClose?.();
  }
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__car = { step: () => R?.steps[R.i], R: () => R }; // للتجارب المحلية فقط
  setup();
  return { destroy, el: ov, _steps: () => R?.steps };
}
