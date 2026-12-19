// 🎚️ تحسين الصوت: صدى المكان، وتوحيد الصوت ورفعه، وتنقية الضجيج، وصفاء ودفء.
// يعمل أثناء التشغيل (لا يغيّر التسجيل الأصلي)، ومباشرة من الميكروفون في «المحراب».
// الإعدادات: { rv: 'none'|'room'|'hall'|'mosque'|'dome', wet: 0..1, norm: 0..1, nr: 0..1, tone: -1..1 }

export const PLACES = {
  none: { t: 'بلا صدى', ic: '🎙️' },
  room: { t: 'غرفة', ic: '🏠', d: 0.7, pre: 0.006, er: [] },
  hall: { t: 'قاعة', ic: '🏛️', d: 1.7, pre: 0.012, er: [[0.019, 0.5], [0.031, 0.35]] },
  mosque: { t: 'مسجد', ic: '🕌', d: 2.9, pre: 0.022, er: [[0.027, 0.55], [0.043, 0.42], [0.061, 0.3]] },
  dome: { t: 'مسجد كبير بقبة', ic: '🌙', d: 4.6, pre: 0.035, er: [[0.041, 0.55], [0.067, 0.45], [0.094, 0.35], [0.13, 0.25]] },
};
export const PRESETS = {
  natural: { t: 'طبيعي', fx: { rv: 'none', wet: 0, norm: 0.6, nr: 0.3, tone: 0 } },
  hall: { t: 'قاعة', fx: { rv: 'hall', wet: 0.25, norm: 0.7, nr: 0.4, tone: 0.15 } },
  mosque: { t: 'مسجد', fx: { rv: 'mosque', wet: 0.35, norm: 0.8, nr: 0.4, tone: 0.1 } },
  dome: { t: 'مسجد كبير', fx: { rv: 'dome', wet: 0.42, norm: 0.8, nr: 0.5, tone: 0 } },
};
export const FX_OFF = { rv: 'none', wet: 0, norm: 0, nr: 0, tone: 0 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
export function normFx(f) {
  f = f || {};
  return { rv: PLACES[f.rv] ? f.rv : 'none', wet: clamp(f.wet, 0, 1), norm: clamp(f.norm, 0, 1), nr: clamp(f.nr, 0, 1), tone: clamp(f.tone, -1, 1) };
}
export const fxOn = (f) => { f = normFx(f); return (f.rv !== 'none' && f.wet > 0) || f.norm > 0 || f.nr > 0 || f.tone !== 0; };

let AC = null;
/** يُستدعى مباشرة عند ضغطة المستخدم (آيفون لا يشغّل الصوت إلا بعدها) */
export function unlock() {
  try { AC = AC || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); if (AC.state === 'suspended') AC.resume(); } catch {}
  return AC;
}
export const ctx = () => unlock();
/** سياق صوت جديد بمعدل العتاد الحالي (يُنشأ عند الضغطة نفسها). آيفون يغيّر معدل الصوت حين يُفتح الميكروفون ويُغلق، فالسياق القديم يُخرج صوتاً مشوشاً */
export function fresh(opts = {}) { try { const c = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive', ...opts }); if (c.state === 'suspended') c.resume().catch(() => {}); return c; } catch { return null; } }

/** استجابة صدى صناعية: انعكاسات أولى ثم ذيل يخفت وتلين حدّته مع الوقت */
const IRS = {};
function impulse(ac, rv, live = false) {
  const P0 = PLACES[rv]; if (!P0?.d) return null;
  // المباشر: انعكاسات أقرب وتأخر أولي أقصر، حتى لا يُحسّ القارئ بأن صوته يتأخر عنه
  const P = live ? { ...P0, pre: P0.pre * 0.35, er: P0.er.map(([d, g]) => [d * 0.55, g * 0.8]) } : P0;
  const key = rv + ac.sampleRate + (live ? 'L' : ''); if (IRS[key]) return IRS[key];
  const sr = ac.sampleRate, n = Math.floor(sr * (P.d + P.pre)), buf = ac.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(c), p0 = Math.floor(P.pre * sr);
    let lp = 0;
    for (let i = p0; i < n; i++) {
      const t = (i - p0) / sr, env = Math.pow(1 - t / P.d, 2.2) * Math.exp(-3.2 * t / P.d);
      const a = 0.35 + 0.6 * Math.exp(-t * 2.5); // تلين الذيل
      lp = lp + a * ((Math.random() * 2 - 1) - lp);
      x[i] = lp * env;
    }
    P.er.forEach(([d, g], k) => { const j = Math.floor((d + (c ? 0.0037 * (k + 1) : 0)) * sr); if (j < n) x[j] += g * (k % 2 ? -1 : 1); });
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(x[i])); if (pk) for (let i = 0; i < n; i++) x[i] /= pk * 2.2;
  }
  return (IRS[key] = buf);
}

/* بوابة ضجيج خفيفة: تخفض الصوت حين لا يتكلم القارئ (لا تكتمه كلياً) */
const GATE = `class G extends AudioWorkletProcessor{static get parameterDescriptors(){return[{name:'th',defaultValue:0.01},{name:'floor',defaultValue:0.3}]}constructor(){super();this.e=0;this.g=1}
process(i,o,p){const a=i[0],b=o[0];if(!a||!a.length)return true;const th=p.th[0],fl=p.floor[0],at=Math.exp(-1/(sampleRate*0.004)),rl=Math.exp(-1/(sampleRate*0.18));
for(let s=0;s<a[0].length;s++){let m=0;for(let c=0;c<a.length;c++)m=Math.max(m,Math.abs(a[c][s]));this.e=m>this.e?m:this.e*0.9995;const tg=this.e>th?1:fl;this.g=tg>this.g?at*this.g+(1-at)*tg:rl*this.g+(1-rl)*tg;for(let c=0;c<b.length;c++)b[c][s]=(a[c]||a[0])[s]*this.g}return true}}registerProcessor('fp-gate',G)`;
const gateReady = new WeakMap();
async function loadGate(ac) {
  if (!ac.audioWorklet) return false;
  if (!gateReady.has(ac)) gateReady.set(ac, ac.audioWorklet.addModule(URL.createObjectURL(new Blob([GATE], { type: 'application/javascript' }))).then(() => true).catch(() => false));
  return gateReady.get(ac);
}

/**
 * سلسلة المؤثرات: input ← بوابة ← مرشّحات الضجيج ← صفاء/دفء ← ضاغط ورفع ← (جاف + صدى) ← out
 * تعيد { input, out, dry, set(fx), dispose }. dry: الصوت المحسَّن بلا صدى (للتسجيل والترشيح).
 */
export async function chain(ac, fx, { live = false } = {}) {
  // المباشر (المحراب): بلا بوابة ضجيج (كانت تقطّع الصوت وتسبب تشويشاً)، وضاغط هادئ، ومحدِّد في النهاية يمنع التشبّع
  const ok = !live && (await loadGate(ac));
  const input = ac.createGain();
  // آيفون مع السماعة السلكية: الميكروفون أحادي لكن يصل في القناة اليسرى فقط، فكان الصوت المباشر في الأذن اليسرى وحدها.
  // نأخذ القناة الأولى صوتاً أحادياً، فيوزَّع على الأذنين معاً عند الإخراج
  if (live) { input.channelCount = 1; input.channelCountMode = 'explicit'; input.channelInterpretation = 'discrete'; }
  const gate = ok ? new AudioWorkletNode(ac, 'fp-gate', { outputChannelCount: [1] }) : ac.createGain();
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.Q.value = 0.7;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass';
  const warm = ac.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 220;
  const clear = ac.createBiquadFilter(); clear.type = 'peaking'; clear.frequency.value = 3200; clear.Q.value = 0.8;
  const air = ac.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 8000;
  const comp = ac.createDynamicsCompressor(), make = ac.createGain();
  const dry = ac.createGain(), conv = ac.createConvolver(), wet = ac.createGain(), bus = ac.createGain(), lim = ac.createDynamicsCompressor(), out = ac.createGain();
  lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  out.gain.value = live ? 0.9 : 1;
  // مخرج التسجيل: الصوت المحسَّن بلا صدى، بمحدِّد خاص حتى لا يتشقق التسجيل
  const recLim = ac.createDynamicsCompressor(), rec = ac.createGain();
  recLim.threshold.value = -3; recLim.knee.value = 0; recLim.ratio.value = 20; recLim.attack.value = 0.002; recLim.release.value = 0.12; rec.gain.value = 0.9;
  input.connect(gate).connect(hp).connect(lp).connect(warm).connect(clear).connect(air).connect(comp).connect(make);
  make.connect(recLim).connect(rec);
  make.connect(dry).connect(bus); make.connect(conv).connect(wet).connect(bus); bus.connect(lim).connect(out);
  let cur = null;
  function set(f) {
    f = normFx(f); const t = ac.currentTime;
    if (ok) { gate.parameters.get('th').setValueAtTime(0.004 + f.nr * 0.03, t); gate.parameters.get('floor').setValueAtTime(1 - f.nr * 0.75, t); }
    hp.frequency.setValueAtTime(live ? 80 : 40 + f.nr * 110, t);
    lp.frequency.setValueAtTime(!live && f.nr ? 15000 - f.nr * 6000 : 20000, t);
    warm.gain.setValueAtTime(Math.max(0, -f.tone) * 6, t);
    clear.gain.setValueAtTime(Math.max(0, f.tone) * 5, t);
    air.gain.setValueAtTime(Math.max(0, f.tone) * 2.5 - Math.max(0, -f.tone) * 2, t);
    if (live) { comp.threshold.setValueAtTime(-22, t); comp.ratio.setValueAtTime(2.5, t); comp.knee.setValueAtTime(12, t); comp.attack.setValueAtTime(0.01, t); comp.release.setValueAtTime(0.25, t); make.gain.setValueAtTime(1.15, t); }
    else { comp.threshold.setValueAtTime(-12 - f.norm * 14, t); comp.ratio.setValueAtTime(1 + f.norm * 2.5, t); comp.knee.setValueAtTime(18, t); comp.attack.setValueAtTime(0.01, t); comp.release.setValueAtTime(0.25, t); make.gain.setValueAtTime(1 + f.norm * 0.45, t); }
    if (!cur || cur.rv !== f.rv) { const ir = impulse(ac, f.rv, live); if (ir) conv.buffer = ir; }
    const w = f.rv === 'none' ? 0 : f.wet;
    dry.gain.setTargetAtTime(live ? 1 : 1 - w * 0.3, t, 0.03); // المباشر: الصوت الأصلي كاملاً فيبقى أوضح من الصدى wet.gain.setTargetAtTime(w * (live ? 0.85 : 1), t, 0.03);
    cur = f;
  }
  set(fx);
  return { input, out, dry: make, rec, set, dispose: () => { try { input.disconnect(); out.disconnect(); make.disconnect(); bus.disconnect(); rec.disconnect(); } catch {} } };
}

/** يقص السكوت من الطرفين ويوحّد أعلى مستوى للصوت */
function prep(buf, f, ac0) {
  const ac = ac0 || ctx(), ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  let pk = 0; for (let c = 0; c < ch; c++) { const x = buf.getChannelData(c); for (let i = 0; i < n; i += 4) pk = Math.max(pk, Math.abs(x[i])); }
  const th = pk * 0.05, w = Math.floor(sr * 0.02), d0 = buf.getChannelData(0);
  const quiet = (a) => { let m = 0; for (let i = a; i < a + w && i < n; i++) m = Math.max(m, Math.abs(d0[i])); return m < th; };
  let a = 0, b = n; while (a < n - w && quiet(a)) a += w; while (b > a + w && quiet(b - w)) b -= w;
  a = Math.max(0, a - Math.floor(sr * 0.1)); b = Math.min(n, b + Math.floor(sr * 0.25));
  // توحيد إلى -٦ ديسيبل تقريباً، ورفع ٤ أضعاف على الأكثر (أكثر من ذلك يرفع الضجيج)
  const out = ac.createBuffer(ch, b - a, sr), g = f.norm && pk ? Math.min(4, 0.5 / pk) : 1;
  for (let c = 0; c < ch; c++) { const s = buf.getChannelData(c).subarray(a, b), o = out.getChannelData(c); for (let i = 0; i < s.length; i++) o[i] = s[i] * g; }
  return out;
}

/**
 * مشغّل بالمؤثرات بواجهة قريبة من Audio: play()، pause()، paused، onended، setFx(fx)
 * src: رابط (data: أو blob:) أو Blob
 */
export function player(src, fx, { ac: AC0 = null } = {}) {
  const P = { paused: true, onended: null, fx: normFx(fx) };
  let buf = null, node = null, ch = null, tail = 0;
  async function load() {
    if (buf) return buf;
    const ab = src instanceof Blob ? await src.arrayBuffer() : await (await fetch(src)).arrayBuffer();
    const ac = AC0 || ctx();
    const raw = await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p?.then) p.then(res, rej); });
    return (buf = prep(raw, P.fx, ac));
  }
  P.play = async () => {
    const ac = AC0 || unlock(); if (ac.state === 'suspended') ac.resume().catch(() => {}); await load();
    if (!ch) { ch = await chain(ac, P.fx); ch.out.connect(ac.destination); }
    P.pause(true);
    node = ac.createBufferSource(); node.buffer = buf; node.connect(ch.input);
    const me = node; node.onended = () => { if (node !== me) return; tail = setTimeout(() => { if (node === me) { node = null; P.paused = true; P.onended?.(); } }, (PLACES[P.fx.rv]?.d || 0) * 600); };
    node.start(); P.paused = false;
  };
  P.pause = (quiet) => { clearTimeout(tail); if (node) { const n = node; node = null; try { n.stop(); } catch {} } if (!quiet) P.paused = true; };
  P.setFx = (f) => { P.fx = normFx(f); ch?.set(P.fx); };
  P.dispose = () => { P.pause(); ch?.dispose(); ch = null; };
  return P;
}

/** شاشة ضبط التحسين: قوالب + أشرطة + قبل/بعد. تعيد HTML وتربطه عبر wire(el, getSrc, fx, onChange) */
const pct = (v) => Math.round(v * 100);
export function editorHtml(fx) {
  const f = normFx(fx);
  const sl = (k, t, min, max, hint) => `<label class="fx-sl"><span>${t}<small>${hint}</small></span><input type="range" min="${min}" max="${max}" step="1" data-fx="${k}" value="${pct(f[k])}"><b data-fxv="${k}"></b></label>`;
  return `<div class="fx-ed">
    <div class="fx-pre">${Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-pre="${k}">${PLACES[p.fx.rv].ic} ${p.t}</button>`).join('')}</div>
    <label class="fx-sl"><span>🏛️ المكان</span><select data-fx="rv">${Object.entries(PLACES).map(([k, p]) => `<option value="${k}" ${f.rv === k ? 'selected' : ''}>${p.ic} ${p.t}</option>`).join('')}</select></label>
    ${sl('wet', '🕌 مقدار الصدى', 0, 100, 'كلما زاد امتد الصوت')}
    ${sl('norm', '📢 توحيد الصوت ورفعه', 0, 100, 'يرفع الخافت ويهدّئ المرتفع')}
    ${sl('nr', '🧹 تنقية الضجيج', 0, 100, 'يخفف الهمهمة والمكيّف')}
    ${sl('tone', '🎛️ دفء ↔ صفاء', -100, 100, 'يسار: عمق، يمين: وضوح الحروف')}
    <div class="fx-ab"><button type="button" class="btn" data-ab="before">▶ قبل</button><button type="button" class="btn primary" data-ab="after">▶ بعد</button></div></div>`;
}
export function wireEditor(el, getSrc, fx, onChange) {
  let f = normFx(fx), pA = null, pB = null, srcP = null;
  const src = () => (srcP ||= Promise.resolve(getSrc()));
  const show = () => {
    el.querySelectorAll('[data-fx]').forEach((i) => { if (i.dataset.fx === 'rv') i.value = f.rv; else i.value = pct(f[i.dataset.fx]); });
    el.querySelectorAll('[data-fxv]').forEach((b) => { const k = b.dataset.fxv, v = f[k]; b.textContent = k === 'tone' ? (v === 0 ? 'متوازن' : v < 0 ? `دفء ${pct(-v)}٪` : `صفاء ${pct(v)}٪`) : `${pct(v)}٪`; });
    el.querySelectorAll('[data-pre]').forEach((b) => b.classList.toggle('on', JSON.stringify(PRESETS[b.dataset.pre].fx) === JSON.stringify(f)));
    pB?.setFx(f); onChange?.(f);
  };
  el.querySelectorAll('[data-pre]').forEach((b) => (b.onclick = () => { f = normFx(PRESETS[b.dataset.pre].fx); show(); }));
  el.querySelectorAll('[data-fx]').forEach((i) => (i.oninput = () => { f = normFx({ ...f, [i.dataset.fx]: i.dataset.fx === 'rv' ? i.value : +i.value / 100 }); show(); }));
  const btns = el.querySelectorAll('[data-ab]');
  const reset = () => btns.forEach((b) => (b.textContent = b.dataset.ab === 'before' ? '▶ قبل' : '▶ بعد'));
  btns.forEach((b) => (b.onclick = async () => {
    unlock();
    const isB = b.dataset.ab === 'after', P = isB ? pB : pA;
    if (P && !P.paused) { P.pause(); reset(); return; }
    pA?.pause(); pB?.pause(); reset();
    b.disabled = true; b.textContent = '…';
    try {
      const s = await src(); if (!s) throw new Error('التسجيل غير متاح');
      if (isB) { pB ||= player(s, f); pB.setFx(f); } else pA ||= player(s, FX_OFF);
      const Q = isB ? pB : pA; Q.onended = reset; await Q.play(); b.textContent = '⏸ إيقاف';
    } catch (e) { b.textContent = '⚠️ تعذّر التشغيل'; console.warn('fx play', e); }
    b.disabled = false;
  }));
  show();
  return { get: () => f, stop: () => { pA?.dispose(); pB?.dispose(); } };
}
