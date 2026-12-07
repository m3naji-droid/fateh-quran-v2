// 🕌 المحراب: يتلو الطالب ويسمع صوته مباشرة في السماعة بصدى المسجد.
// يسجّل تلاوته ويسمعها (تبقى على جهازه)، ويرشّحها لصوت الأسبوع، وتُحتسب دقائق التلاوة همّة.
import * as SFX from './sfx.js';
import { getSurahs, toArabicDigits as ar } from './quran.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (s) => `${ar(Math.floor(s / 60))}:${ar(String(Math.floor(s % 60)).padStart(2, '0'))}`;
const PK = 'fp_pref_mihrab';
const loadP = () => { try { return JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch { return {}; } };
const saveP = (p) => { try { localStorage.setItem(PK, JSON.stringify(p)); } catch {} };
export const NOM_WEEK = 2; // ترشيحات الطالب لصوت الأسبوع في الأسبوع
const REC_MAX = 180;      // أطول تسجيل بالثواني

/* تسجيلات الطالب على جهازه (IndexedDB)، آخر ٦ فقط */
const IDB = () => new Promise((res, rej) => { const r = indexedDB.open('fp_mihrab', 1); r.onupgradeneeded = () => r.result.createObjectStore('takes', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx(mode, fn) { const db = await IDB(); return new Promise((res, rej) => { const t = db.transaction('takes', mode), s = t.objectStore('takes'); const out = fn(s); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); }
const listTakes = async (pn) => { try { const all = await tx('readonly', (s) => s.getAll()); return (all || []).filter((x) => x.pn === pn).sort((a, b) => b.at.localeCompare(a.at)); } catch { return []; } };
const putTake = (t) => tx('readwrite', (s) => s.put(t)).catch(() => {});
const delTake = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});

/**
 * ctx: { me, toast, confirmBox, onVoiced(sec), nominate(blob, meta) → Promise, myNoms() → Promise<[{at}]>, weekFrom: iso, onClose }
 */
export function mountMihrab(ctx) {
  const me = ctx.me;
  const ov = document.createElement('div'); ov.className = 'car-ov mh'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'المحراب');
  document.body.appendChild(ov); document.documentElement.classList.add('car-on');
  const P = { rv: 'mosque', wet: 0.4, vol: 0.85, hp: false, ns: true, ...loadP() };
  const LOG = [], log = (t) => { LOG.push(`${new Date().toISOString().slice(11, 19)} ${t}`); if (LOG.length > 60) LOG.shift(); };
  let dst = null, pac = null, diag = {}, ac = null, stream = null, ch = null, vol = null, an = null, raf = 0, t0 = 0, voiced = 0, lastT = 0, rec = null, recT0 = 0, recTimer = 0, takes = [], dead = false, lock = null, playing = null, credited = 0;
  // التسجيل نُقّي من المتصفح، فلا بوابة ضجيج عند تشغيله (كانت تقطّعه)
  const fx = () => ({ ...SFX.PRESETS[P.rv === 'room' ? 'natural' : P.rv === 'hall' ? 'hall' : P.rv === 'dome' ? 'dome' : 'mosque'].fx, rv: P.rv, wet: P.wet, nr: 0 });
  const $ = (q) => ov.querySelector(q);

  function setup() {
    ov.innerHTML = `<div class="car-setup">
      <div class="car-hd"><h2>🕌 المحراب</h2><button type="button" class="car-x" id="mhX" aria-label="إغلاق">✕</button></div>
      <p class="car-note">اتلُ بصوتك واسمعه مباشرة في السماعة وكأنك في مسجد. سجّل تلاوتك واسمعها، ورشّح أجملها لصوت الأسبوع. وتُحتسب دقائق تلاوتك همّة.</p>
      <div class="mh-hp"><div class="mh-hp-ic">🎧</div><div><b>ضع السماعة أولاً</b><small>بدون سماعة يعود الصوت من مكبر الجوال إلى الميكروفون فيحدث صفير. والسماعة السلكية أفضل: سماعات البلوتوث تؤخر صوتك قليلاً.</small></div></div>
      <label class="mh-ok"><input type="checkbox" id="mhHp" ${P.hp ? 'checked' : ''}> وضعتُ السماعة</label>
      <label class="mh-ok"><input type="checkbox" id="mhNs" ${P.ns ? 'checked' : ''}> 🧹 تقليل الضجيج وتوحيد الصوت <small style="opacity:.7">(أوقفه في مكان هادئ لصوت أنقى)</small></label>
      <button type="button" class="car-go" id="mhGo" ${P.hp ? '' : 'disabled'}>▶ ادخل المحراب</button>
      <div id="mhTakes"></div>
      <button type="button" class="mh-diag-b" id="mhDiag">🩺 تشخيص الصوت</button></div>`;
    $('#mhX').onclick = destroy;
    $('#mhDiag').onclick = showDiag;
    $('#mhHp').onchange = (e) => { P.hp = e.target.checked; saveP(P); $('#mhGo').disabled = !P.hp; };
    $('#mhNs').onchange = (e) => { P.ns = e.target.checked; saveP(P); };
    $('#mhGo').onclick = start;
    paintTakes();
  }

  async function start() {
    const b = $('#mhGo'); b.disabled = true; b.textContent = '…';
    playing?.p.dispose(); playing = null; try { pac?.close(); } catch {} pac = null;
    // سياق مؤقت يُفتح بالضغطة نفسها (لا يُستعمل للصوت) حتى يسمح المتصفح بالتشغيل
    const warm = SFX.fresh();
    try {
      // إلغاء الصدى يبقى مطفأً دائماً (وإلا مسح المتصفح صوتك المسموع)، وتقليل الضجيج وتوحيد الصوت اختياريان
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: !!P.ns, autoGainControl: !!P.ns, channelCount: 1, latency: 0 } });
    } catch (e) { b.disabled = false; b.textContent = '▶ ادخل المحراب'; ctx.toast?.('🎙️ اسمح للموقع باستخدام الميكروفون: ' + (e.message || '')); return; }
    // سياق جديد لكل جلسة بمعدل الميكروفون نفسه: إعادة استعمال سياق قديم بعد فتح الميكروفون وإغلاقه كانت تسبب التشويش والانقطاع
    const tr = stream.getAudioTracks()[0], st = tr?.getSettings?.() || {};
    try { warm?.close(); } catch {}
    ac = SFX.fresh(st.sampleRate ? { sampleRate: st.sampleRate } : {}) || SFX.fresh();
    log(`start ac=${ac.sampleRate}Hz state=${ac.state} mic=${st.sampleRate || '?'}Hz ch=${st.channelCount || '?'} ns=${st.noiseSuppression} agc=${st.autoGainControl} ec=${st.echoCancellation}`);
    { const A = ac; A.onstatechange = () => log('ac ' + A.state); }
    tr && (tr.onended = () => log('mic ended'));
    if (ac.state !== 'running') { try { await ac.resume(); } catch {} }
    if (ac.state !== 'running') {
      // آيفون أحياناً يحتاج ضغطة ثانية بعد إذن الميكروفون
      b.disabled = false; b.textContent = '▶ اضغط مرة أخرى لبدء الصوت';
      b.onclick = async () => { try { await ac.resume(); } catch {} b.onclick = start; if (ac.state === 'running') begin(); };
      return;
    }
    begin();
  }
  async function begin() {
    const src = ac.createMediaStreamSource(stream);
    ch = await SFX.chain(ac, fx(), { live: true });
    vol = ac.createGain(); vol.gain.value = P.vol;
    an = ac.createAnalyser(); an.fftSize = 1024;
    src.connect(ch.input); ch.out.connect(vol).connect(ac.destination); ch.dry.connect(an);
    dst = ac.createMediaStreamDestination(); ch.rec.connect(dst); // مخرج تسجيل واحد للجلسة كلها
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    t0 = performance.now(); lastT = t0; voiced = 0; credited = 0;
    // تشخيص: تأخر الصوت، ونوع السماعة (البلوتوث يحوّل الجوال إلى وضع المكالمات فتنخفض الجودة)
    const lab = stream.getAudioTracks()[0]?.label || '', lat = Math.round(((ac.baseLatency || 0) + (ac.outputLatency || 0)) * 1000);
    diag = { bt: /bluetooth|airpods|hands-?free|headset|buds|wh-|jbl|beats/i.test(lab), lat, lab };
    run();
  }

  function run() {
    ov.innerHTML = `<div class="car-run mh-run">
      <div class="car-top"><span id="mhT">⏱ ٠:٠٠</span><span id="mhV">🌟 تلاوتك: ٠ دقيقة</span></div>
      ${diag.bt ? '<div class="mh-warn">🎧 يبدو أنك تستخدم سماعة بلوتوث: يتحول الجوال فيها إلى «وضع المكالمات» فينخفض صفاء الصوت ويتأخر. السماعة السلكية أفضل بكثير.</div>' : ''}
      ${diag.lat > 120 ? `<div class="mh-warn">⏱️ جهازك يؤخر الصوت نحو ${ar(diag.lat)} ملّي ثانية، فقد تسمع نفسك متأخراً قليلاً.</div>` : ''}
      <div class="mh-orb" id="mhOrb"><i>🕌</i></div>
      <canvas class="mh-wave" id="mhWave" width="600" height="120"></canvas>
      <div class="mh-places">${['room', 'hall', 'mosque', 'dome'].map((k) => `<button type="button" data-pl="${k}" class="${P.rv === k ? 'on' : ''}">${SFX.PLACES[k].ic} ${SFX.PLACES[k].t}</button>`).join('')}</div>
      <label class="mh-sl">🕌 مقدار الصدى<input type="range" id="mhW" min="0" max="100" value="${Math.round(P.wet * 100)}"></label>
      <label class="mh-sl">🔊 صوتك في السماعة<input type="range" id="mhVol" min="0" max="150" value="${Math.round(P.vol * 100)}"></label>
      <div class="car-btns"><button type="button" class="car-b rec" id="mhRec">⏺ سجّل</button><button type="button" class="car-b end" id="mhEnd">⏹ اخرج</button></div>
      <button type="button" class="mh-diag-b" id="mhDiag">🩺 تشخيص الصوت</button>
      <small class="mh-diag">${diag.lat ? `⏱️ تأخر الصوت: ${ar(diag.lat)} ملّي ثانية · ` : ''}🎙️ ${esc(diag.lab || 'الميكروفون')}</small>
      <div id="mhTakes"></div></div>`;
    ov.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = () => { P.rv = b.dataset.pl; saveP(P); ch.set(fx()); ov.querySelectorAll('[data-pl]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#mhW').oninput = (e) => { P.wet = +e.target.value / 100; saveP(P); ch.set(fx()); };
    $('#mhVol').oninput = (e) => { P.vol = +e.target.value / 100; saveP(P); vol.gain.setTargetAtTime(P.vol, ac.currentTime, 0.02); };
    $('#mhRec').onclick = () => (rec ? stopRec() : startRec());
    $('#mhEnd').onclick = stop;
    $('#mhDiag').onclick = showDiag;
    paintTakes();
    const cv = $('#mhWave'), g = cv.getContext('2d'), data = new Uint8Array(an.fftSize), orb = $('#mhOrb');
    const loop = () => {
      if (dead || !an) return;
      an.getByteTimeDomainData(data);
      let s = 0; for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; s += v * v; }
      const rms = Math.sqrt(s / data.length), now = performance.now();
      if (rms > 0.035) voiced += Math.min(0.25, (now - lastT) / 1000);
      lastT = now;
      orb.style.transform = `scale(${1 + Math.min(0.35, rms * 3)})`;
      orb.classList.toggle('on', rms > 0.035);
      g.clearRect(0, 0, cv.width, cv.height); g.lineWidth = 3; g.strokeStyle = '#4ade80'; g.beginPath();
      for (let i = 0; i < data.length; i += 4) { const x = (i / data.length) * cv.width, y = cv.height / 2 + ((data[i] - 128) / 128) * cv.height * 0.9; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      const t = $('#mhT'); if (t) t.textContent = `⏱ ${mmss((now - t0) / 1000)}${rec ? `، 🔴 ${mmss((now - recT0) / 1000)}` : ''}`;
      const v = $('#mhV'); if (v) v.textContent = `🌟 تلاوتك: ${ar(Math.floor(voiced / 60))} ${Math.floor(voiced / 60) > 2 && Math.floor(voiced / 60) < 11 ? 'دقائق' : 'دقيقة'}`;
      // تُرسل دقائق التلاوة الفعلية همّةً كل دقيقة
      if (voiced - credited >= 60) { const n = Math.floor((voiced - credited) / 60) * 60; credited += n; ctx.onVoiced?.(n); }
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  function startRec() {
    try {
      const mt = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const T0 = performance.now();
      const r = new MediaRecorder(dst.stream, mt ? { mimeType: mt, audioBitsPerSecond: 48000 } : undefined), parts = [];
      r.ondataavailable = (e) => e.data?.size && parts.push(e.data);
      r.onstop = async () => {
        const dur = (performance.now() - T0) / 1000;
        if (dur < 3) { log(`rec short ${dur.toFixed(1)}s`); ctx.toast?.('التسجيل قصير جداً.'); return; }
        const t = { id: 't' + Date.now().toString(36), pn: me.id, at: new Date().toISOString(), dur: Math.round(dur), fx: fx(), blob: new Blob(parts, { type: r.mimeType || 'audio/webm' }) };
        log(`rec stop ${Math.round(dur)}s ${t.blob.type} ${Math.round(t.blob.size / 1024)}KB parts=${parts.length}`);
        await putTake(t);
        const all = await listTakes(me.id); for (const x of all.slice(6)) await delTake(x.id);
        ctx.toast?.('حُفظ تسجيلك على جهازك ✓'); paintTakes();
      };
      r.onerror = (e) => log('rec error ' + (e.error?.name || e.name));
      r.start(1000); rec = r; recT0 = T0; log(`rec start ${r.mimeType} ac=${ac.state}`);
      recTimer = setTimeout(stopRec, REC_MAX * 1000);
      const b = $('#mhRec'); b.textContent = '⏹ أوقف التسجيل'; b.classList.add('on');
    } catch (e) { ctx.toast?.('تعذّر التسجيل: ' + e.message); }
  }
  function stopRec() { clearTimeout(recTimer); if (rec && rec.state !== 'inactive') rec.stop(); rec = null; const b = $('#mhRec'); if (b) { b.textContent = '⏺ سجّل'; b.classList.remove('on'); } }

  async function paintTakes() {
    const h = $('#mhTakes'); if (!h) return;
    takes = await listTakes(me.id);
    let noms = []; try { noms = (await ctx.myNoms?.()) || []; } catch {}
    const wk = noms.filter((x) => x.at >= (ctx.weekFrom || '')), left = Math.max(0, NOM_WEEK - wk.length), nomd = new Set(noms.map((x) => x.take));
    if (!takes.length) { h.innerHTML = ''; return; }
    h.innerHTML = `<div class="mh-takes"><b>📼 تسجيلاتي (على جهازي)</b><small>ترشيحاتك لصوت الأسبوع: يتبقى ${ar(left)} من ${ar(NOM_WEEK)} هذا الأسبوع</small>
      ${takes.map((t, i) => `<div class="mh-take"><span>${esc(ar(new Date(t.at).toLocaleString('ar', { weekday: 'short', hour: 'numeric', minute: '2-digit' })))}<small>${mmss(t.dur)} · ${SFX.PLACES[t.fx?.rv]?.ic || ''} ${esc(SFX.PLACES[t.fx?.rv]?.t || '')}</small></span>
        <button type="button" data-tp="${i}">▶</button>${nomd.has(t.id) ? '<em>✓ رُشّح</em>' : `<button type="button" data-tn="${i}" ${left ? '' : 'disabled'}>📤 رشّح</button>`}<button type="button" data-td="${i}" aria-label="حذف">🗑</button></div>`).join('')}</div>`;
    h.querySelectorAll('[data-tp]').forEach((b) => (b.onclick = async () => {
      SFX.unlock();
      const t = takes[+b.dataset.tp];
      if (playing?.b === b && !playing.p.paused) { playing.p.pause(); b.textContent = '▶'; return; }
      playing?.p.dispose(); if (playing?.b) playing.b.textContent = '▶';
      if (ch && vol) vol.gain.setTargetAtTime(0, ac.currentTime, 0.02); // لا يختلط صوتك المباشر بالتسجيل
      // أثناء الجلسة: بسياقها نفسه. خارجها: سياق جديد بمعدل العتاد الحالي
      let pc = ac;
      if (!pc || pc.state === 'closed') { try { pac?.close(); } catch {} pac = SFX.fresh(); pc = pac; }
      const p = SFX.player(t.blob, { ...t.fx, nr: 0 }, { ac: pc }); playing = { p, b };
      log(`play take ${t.blob.type} ${Math.round(t.blob.size / 1024)}KB ctx=${pc.sampleRate}Hz ${pc.state}${ac ? ' (live)' : ''}`);
      p.onended = () => { b.textContent = '▶'; if (ch && vol) vol.gain.setTargetAtTime(P.vol, ac.currentTime, 0.05); };
      b.textContent = '⏸'; try { await p.play(); } catch (e) { b.textContent = '▶'; log('play error ' + e.message); ctx.toast?.('تعذّر التشغيل: ' + e.message); }
    }));
    h.querySelectorAll('[data-td]').forEach((b) => (b.onclick = async () => { await delTake(takes[+b.dataset.td].id); paintTakes(); }));
    h.querySelectorAll('[data-tn]').forEach((b) => (b.onclick = () => nominate(takes[+b.dataset.tn])));
  }

  function nominate(t) {
    const S = getSurahs();
    const box = document.createElement('div'); box.className = 'mh-sheet';
    box.innerHTML = `<div><h3>📤 رشّح لصوت الأسبوع</h3><p class="small">يصل تسجيلك لمعلمك فيستمع إليه، وقد يختاره «صوت الأسبوع» فيسمعه كل الطلاب.</p>
      <label>ماذا قرأت؟<select id="mhSu"><option value="">اختر السورة</option>${S.map((x, i) => `<option value="${i + 1}">${ar(i + 1)}. ${esc(x.name)}</option>`).join('')}</select></label>
      <div class="row"><button type="button" class="car-go" id="mhSend">📤 أرسل</button><button type="button" class="car-b" id="mhCancel">إلغاء</button></div></div>`;
    ov.appendChild(box);
    box.querySelector('#mhCancel').onclick = () => box.remove();
    box.querySelector('#mhSend').onclick = async (e) => {
      const su = +box.querySelector('#mhSu').value || 0, b = e.currentTarget;
      b.disabled = true; b.textContent = '…';
      try { await ctx.nominate(t.blob, { take: t.id, dur: t.dur, fx: { ...t.fx, nr: 0 }, surah: su }); box.remove(); ctx.toast?.('وصل ترشيحك لمعلمك 🎙️'); paintTakes(); }
      catch (x) { b.disabled = false; b.textContent = '📤 أرسل'; ctx.toast?.('تعذّر الإرسال: ' + (x.code || x.message)); }
    };
  }

  /** 🩺 تقرير تشخيص يُنسخ ويُرسل للمطوّر */
  function showDiag() {
    const ua = navigator.userAgent.replace(/\s*\([^)]*\)\s*/g, ' ').slice(0, 140), dev = (navigator.userAgent.match(/\(([^)]*)\)/) || [])[1] || '';
    const txt = [`الجهاز: ${dev}`, `المتصفح: ${ua}`, `الميكروفون: ${diag.lab || '-'}`, `بلوتوث: ${diag.bt ? 'نعم' : 'لا'} · تأخر: ${diag.lat || '?'}ms`,
      `السياق الآن: ${ac ? `${ac.sampleRate}Hz ${ac.state} base=${Math.round((ac.baseLatency || 0) * 1000)}ms out=${Math.round((ac.outputLatency || 0) * 1000)}ms` : 'لا جلسة'}`,
      `الإعدادات: مكان=${P.rv} صدى=${Math.round(P.wet * 100)}% صوت=${Math.round(P.vol * 100)}% ضجيج=${P.ns ? 'نعم' : 'لا'}`,
      `التسجيلات: ${takes.map((t) => `${t.blob?.type || '?'} ${Math.round((t.blob?.size || 0) / 1024)}KB ${t.dur}s`).join(' | ') || '-'}`, '— السجل —', ...LOG].join('\n');
    const box = document.createElement('div'); box.className = 'mh-sheet';
    box.innerHTML = `<div><h3>🩺 تشخيص الصوت</h3><p class="small">إن واجهت تشويشاً أو انقطاعاً فأرسل هذا التقرير لمعلمك، واكتب ما حدث، فيعرف مكان الخلل بالضبط.</p>
      ${ctx.sendReport ? '<textarea id="dgNote" rows="2" maxlength="200" placeholder="ماذا حدث؟ مثلاً: تشويش عند سماع التسجيل الثاني" style="width:100%;font:inherit;border-radius:10px;padding:8px"></textarea>' : ''}<pre class="mh-log">${esc(txt)}</pre>
      <div class="row">${ctx.sendReport ? '<button type="button" class="car-go" id="dgSend">📨 أرسل لمعلمي</button>' : ''}<button type="button" class="car-b" id="dgCp">📋 انسخ</button><button type="button" class="car-b" id="dgX">إغلاق</button></div></div>`;
    ov.appendChild(box);
    box.querySelector('#dgX').onclick = () => box.remove();
    const sb = box.querySelector('#dgSend');
    if (sb) sb.onclick = async () => {
      sb.disabled = true; sb.textContent = '…';
      try { await ctx.sendReport(txt, box.querySelector('#dgNote')?.value.trim() || ''); sb.textContent = '✓ وصل لمعلمك'; ctx.toast?.('📨 أُرسل تقرير الصوت لمعلمك'); }
      catch (e) { sb.disabled = false; sb.textContent = '📨 أرسل لمعلمي'; ctx.toast?.('تعذّر الإرسال: ' + (e.code || e.message)); }
    };
    box.querySelector('#dgCp').onclick = async (e) => { try { await navigator.clipboard.writeText(txt); e.currentTarget.textContent = '✓ نُسخ'; } catch { const r = document.createRange(); r.selectNodeContents(box.querySelector('pre')); getSelection().removeAllRanges(); getSelection().addRange(r); e.currentTarget.textContent = 'حدّد النص وانسخه'; } };
  }
  function stop() {
    stopRec(); cancelAnimationFrame(raf);
    if (voiced - credited >= 20) ctx.onVoiced?.(Math.round(voiced - credited)); // ما بقي من الدقيقة الأخيرة
    credited = voiced;
    ctx.onSession?.(Math.round(voiced));
    try { stream?.getTracks().forEach((x) => x.stop()); } catch {}
    try { ch?.dispose(); vol?.disconnect(); an?.disconnect(); } catch {}
    playing?.p.dispose(); playing = null;
    const old = ac; ac = null; setTimeout(() => { try { old?.close(); } catch {} }, 300);
    log('stop');
    stream = ch = vol = an = dst = null;
    try { lock?.release(); } catch {} lock = null;
    if (!dead) setup();
  }
  function destroy() {
    if (dead) return;
    if (stream) stop();
    dead = true; playing?.p.dispose(); try { pac?.close(); } catch {}
    document.documentElement.classList.remove('car-on'); ov.remove(); ctx.onClose?.();
  }
  setup();
  return { destroy, el: ov };
}
