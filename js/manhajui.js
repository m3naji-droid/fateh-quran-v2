// 📝 واجهة «اختبرني في المنهج»: بطاقة الطالب، والاختبار، والنتيجة، وجولة الأخطاء، ولوحة المعلم.
import { store } from './store.js';
import * as M from './manhaj.js';
import { loadQuran, ayahWords, toArabicDigits as ar } from './quran.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rday = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(d);
const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const shuf = (a, seed) => { const r = seeded(seed), b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const half = (n) => ar(Math.round(n * 2) / 2);
const TYPE_LBL = { mcq: 'اختيار', tf: 'صح أو خطأ', fill: 'أكمل الفراغ', mat: 'صِل', open: 'سؤال مقالي', rec: 'تلاوة' };
const LV = { 1: 'سهل', 2: 'متوسط', 3: 'صعب' };
const markLbl = (m) => (m === 1 ? 'درجة' : m === 2 ? 'درجتان' : m === 0.5 ? 'نصف درجة' : `${half(m)} درجات`);

/** هل الاختبار متاح لهذا الطالب الآن؟ */
export function examFor(ex, me, d = rday()) {
  if (!ex?.on || !(ex.lessons || []).length) return false;
  const who = (!ex.classes?.length && !ex.pns?.length) || ex.classes?.includes(me.classId) || ex.pns?.includes(me.id);
  return who && (!ex.from || d >= ex.from) && (!ex.to || d <= ex.to);
}
/** سؤال كامل من سجل المحاولة */
function full(q, over) { if (q.t === 'rec') return q; const b = M.findQ(q.id, over); return b ? { ...b, ...q } : null; }

/* ============================ 🎙️ الإجابة بالصوت ============================ */
function micBtn(target, onText) {
  if (!SR) return '';
  return `<button class="btn sm mh-mic" type="button" data-mic="${target}">🎙️ أجب بصوتك</button>`;
}
function wireMic(root, toast) {
  root.querySelectorAll('[data-mic]').forEach((b) => (b.onclick = () => {
    const box = root.querySelector('#' + b.dataset.mic); if (!box || !SR) return;
    if (b._rec) { b._rec.stop(); return; }
    const r = new SR(); r.lang = 'ar-SA'; r.interimResults = true; r.continuous = true; b._rec = r;
    const base = box.value ? box.value.trim() + ' ' : '';
    b.classList.add('on'); b.textContent = '⏹ توقّف (أسمعك…)';
    r.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + ' '; box.value = (base + t).trim(); box.dispatchEvent(new Event('input')); };
    r.onerror = (e) => { if (e.error === 'not-allowed') toast('اسمح للمقرأة باستخدام المايك من إعدادات المتصفح.'); };
    r.onend = () => { b._rec = null; b.classList.remove('on'); b.textContent = '🎙️ أجب بصوتك'; box.dispatchEvent(new Event('change')); };
    try { r.start(); } catch { b._rec = null; }
  }));
}

/* ============================ بطاقة الطالب ============================ */
export function mountManhajCard(host, ctx) {
  const { me, toast } = ctx;
  let cfg = null, atts = [], alive = true;
  const load = async () => {
    try { [cfg, atts] = await Promise.all([store.getManhajCfg().catch(() => null), store.listMyManhaj(me.id).catch(() => [])]); } catch { return; }
    if (alive) paint();
  };
  const paint = () => {
    const L = (cfg?.exams || []).filter((ex) => examFor(ex, me));
    const mis = M.mistakes(atts);
    if (!L.length && !mis.length) { host.innerHTML = ''; return; }
    host.innerHTML = `<div class="card mh-card"><div class="mh-card-h"><b>📝 اختبرني في المنهج</b><span class="small muted">٣٠ درجة · أسئلة متجددة لا تتكرر</span></div>
      ${L.map((ex) => {
        const mine = atts.filter((a) => a.eid === ex.id && a.kind !== 'fix'), done = mine.filter((a) => a.status === 'done'), run = mine.find((a) => a.status === 'run');
        const best = done.length ? Math.max(...done.map((a) => a.score || 0)) : null, left = ex.tries ? Math.max(0, ex.tries - mine.length) : null;
        return `<div class="mh-ex"><div><b>${esc(ex.t)}</b><small class="muted">${ar(ex.lessons.length)} ${ex.lessons.length <= 10 && ex.lessons.length > 2 ? 'دروس' : 'درساً'} · ${ex.min ? `${ar(ex.min)} دقيقة` : 'بلا وقت'}${ex.mode === 'adaptive' ? ' · 🎯 تكيّفي' : ''}${left != null ? ` · بقي ${ar(left)} من ${ar(ex.tries)} محاولات` : ''}${ex.to ? ` · حتى ${esc(ar(ex.to.slice(5).replace('-', '/')))}` : ''}</small>
          ${best != null ? `<small>أفضل درجة: <b>${half(best)} / ٣٠</b> · ${esc(M.gradeLabel(best))}</small>` : ''}</div>
          <div class="row" style="gap:6px">${done.length ? `<button class="btn sm ghost" type="button" data-mhr="${esc(done.sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''))[0].id)}">النتيجة</button>` : ''}
          ${run ? `<button class="btn sm primary" type="button" data-mhc="${esc(run.id)}">▶ أكمل</button>` : left === 0 ? '<span class="pill">انتهت المحاولات</span>' : `<button class="btn sm primary" type="button" data-mhs="${esc(ex.id)}">ابدأ</button>`}</div></div>`;
      }).join('')}
      ${mis.length ? `<button class="btn sm gold mh-fix" type="button" id="mhFix">🔁 راجع أخطاءك (${ar(Math.min(10, mis.length))})</button>` : ''}</div>`;
    host.querySelectorAll('[data-mhs]').forEach((b) => (b.onclick = () => start(cfg.exams.find((x) => x.id === b.dataset.mhs))));
    host.querySelectorAll('[data-mhc]').forEach((b) => (b.onclick = () => { const a = atts.find((x) => x.id === b.dataset.mhc); runExam({ ...ctx, cfg, atts, reload: load }, cfg.exams.find((x) => x.id === a.eid) || { t: 'اختبار', lessons: [] }, a); }));
    host.querySelectorAll('[data-mhr]').forEach((b) => (b.onclick = () => { const a = atts.find((x) => x.id === b.dataset.mhr); showResult({ ...ctx, cfg, atts, reload: load }, cfg.exams.find((x) => x.id === a.eid) || { t: 'اختبار' }, a); }));
    host.querySelector('#mhFix') && (host.querySelector('#mhFix').onclick = () => fixRound({ ...ctx, cfg, atts, reload: load }, mis.slice(0, 10)));
  };
  const start = async (ex) => {
    if (!(await ctx.confirmBox(`${ex.t}\n٣٠ درجة${ex.min ? ` في ${ar(ex.min)} دقيقة` : ''}، والأسئلة جديدة عليك.\nيمكنك الإجابة كتابةً أو بصوتك. هل أنت مستعد؟`, 'ابدأ الاختبار'))) return;
    await loadQuran().catch(() => {});
    const over = await store.getPlayQ().catch(() => null), seen = M.seenOf(atts);
    M.adaptLevel(null);
    const qs = M.buildExam(ex, { seen, over, adaptive: ex.mode === 'adaptive' });
    if (ex.mode === 'adaptive') { const f = M.nextAdaptive(ex, new Set(qs.map((q) => q.id)), null, { seen, over }); if (f) qs.unshift(f); }
    const a = { pn: me.id, name: me.name, classId: me.classId || '', eid: ex.id, kind: 'exam', status: 'run', qs, res: [], startAt: new Date().toISOString() };
    try { a.id = await store.addManhaj(a); } catch (e) { toast('تعذّر بدء الاختبار: ' + (e.code || e.message)); return; }
    atts.push(a);
    runExam({ ...ctx, cfg, atts, over, reload: load }, ex, a);
  };
  load();
  return () => { alive = false; };
}

/* ============================ الاختبار ============================ */
async function runExam(ctx, ex, a) {
  const { app, toast } = ctx;
  await loadQuran().catch(() => {});
  const over = ctx.over ?? (await store.getPlayQ().catch(() => null));
  const seen = M.seenOf(ctx.atts.filter((x) => x.id !== a.id));
  ctx.enter?.();
  let i = Math.min(a.cur || 0, a.qs.length - 1), comp = null, timer = null, saving = null, ended = false;
  const res = a.res ? [...a.res] : [];
  const deadline = ex.min ? Date.parse(a.startAt || a.at || Date.now()) + ex.min * 60e3 : 0;
  const adapt = ex.mode === 'adaptive';
  const secCount = () => a.qs.filter((q) => q.sec === 1).length;
  app.innerHTML = `<div class="mh-run"><div class="mh-top"><button class="btn sm ghost" type="button" id="mhOut">→ خروج</button><b>${esc(ex.t)}</b><span class="mh-clock" id="mhClock"></span></div>
    <div class="mh-prog"><i id="mhBar"></i></div><div id="mhQ"></div></div>`;
  const Q = app.querySelector('#mhQ');
  const save = (patch = {}) => { clearTimeout(saving); saving = setTimeout(() => store.saveManhaj(a.id, { res, cur: i, qs: a.qs, ...patch }).catch((e) => console.warn('mh save', e)), 600); };
  app.querySelector('#mhOut').onclick = async () => { if (await ctx.confirmBox('تخرج الآن وتكمل لاحقاً؟ يبقى الوقت يجري.', 'خروج')) { comp?.destroy?.(); clearInterval(timer); await store.saveManhaj(a.id, { res, cur: i, qs: a.qs }).catch(() => {}); ctx.onBack?.(); } };
  if (deadline) {
    const tick = () => { const s = Math.max(0, Math.round((deadline - Date.now()) / 1000)); const el = app.querySelector('#mhClock'); if (el) { el.textContent = `⏱ ${ar(Math.floor(s / 60))}:${ar(String(s % 60).padStart(2, '0'))}`; el.classList.toggle('low', s < 120); } if (!s && !ended) finish(true); };
    tick(); timer = setInterval(tick, 1000);
  }
  const answered = (k) => res[k] && res[k].a != null && res[k].a !== '';
  const draw = () => {
    comp?.destroy?.(); comp = null;
    const q = full(a.qs[i], over); if (!q) { i++; return i < a.qs.length ? draw() : finish(); }
    const n = adapt ? a.qs.length - secCount() + 8 : a.qs.length;
    app.querySelector('#mhBar').style.width = `${Math.round((i / n) * 100)}%`;
    const prevSec = i > 0 ? a.qs[i - 1].sec : 0, r = res[i] || {};
    let body = '';
    if (q.t === 'mcq') {
      const opts = shuf(q.a.map(String), hash(a.id + q.id));
      body = `${q.v ? `<div class="mh-v">${esc(q.v)}</div>` : ''}${q.vh ? `<div class="mh-v">${q.vh}</div>` : ''}<div class="mh-opts">${opts.map((o) => `<button type="button" class="mh-opt${r.a === o ? ' on' : ''}" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    } else if (q.t === 'tf') {
      body = `<div class="mh-opts tf"><button type="button" class="mh-opt${r.a === true ? ' on' : ''}" data-tf="1">✓ صح</button><button type="button" class="mh-opt${r.a === false ? ' on' : ''}" data-tf="0">✗ خطأ</button></div>`;
    } else if (q.t === 'fill') {
      body = `<input class="mh-in" id="mhA" value="${esc(r.a || '')}" placeholder="اكتب الكلمة الناقصة" autocomplete="off">${micBtn('mhA')}`;
    } else if (q.t === 'open') {
      body = `<textarea class="mh-in" id="mhA" rows="4" placeholder="اكتب إجابتك، أو اضغط المايك وأجب بصوتك">${esc(r.a || '')}</textarea>${micBtn('mhA')}<small class="muted">يُصحَّح بالكلمات المفتاحية للإجابة، ويمكنك طلب مراجعة المعلم بعد النتيجة.</small>`;
    } else if (q.t === 'mat') {
      const means = shuf(q.a.map((p) => p[1]), hash(a.id + q.id + 'm'));
      body = `<div class="mh-mat">${q.a.map(([w]) => `<label><b>${esc(w)}</b><select data-mw="${esc(w)}"><option value="">اختر…</option>${means.map((m) => `<option${r.a?.[w] === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>`).join('')}</div>`;
    } else if (q.t === 'rec') {
      body = `<div class="mh-give">﴿ ${esc(ayahWords(q.s, q.from).slice(0, q.k).join(' '))} … ﴾</div>${r.a != null ? `<div class="notice">سُجّلت تلاوتك: ${ar(Math.round(r.a))}٪ من الكلمات صحيحة. يمكنك المتابعة، أو إعادة التلاوة مرة واحدة.</div>` : ''}<div id="mhRc"></div>`;
    }
    Q.innerHTML = `${prevSec !== q.sec ? `<div class="mh-sec">${esc(M.secTitle(q.sec))}</div>` : ''}
      <div class="card stack mh-qcard"><div class="mh-meta"><span>السؤال ${ar(i + 1)} من ${ar(n)}</span><span>${esc(TYPE_LBL[q.t])} · ${esc(LV[q.l || 2] || '')} · ${markLbl(q.m || M.markOf(q))}</span></div>
      <div class="mh-qt">${q.t === 'rec' ? 'أكمل التلاوة من قوله تعالى:' : esc(M.qText(q))}</div>${body}</div>
      <div class="row mh-nav"><button class="btn ghost" type="button" id="mhPrev" ${i === 0 || q.t === 'rec' || adapt && q.sec === 1 ? 'disabled' : ''}>→ السابق</button>
      <span class="small muted">${ar(res.filter((x, k) => answered(k)).length)} مُجاب</span>
      <button class="btn primary" type="button" id="mhNext">${i + 1 >= n ? 'إنهاء وتسليم ✓' : 'التالي ←'}</button></div>`;
    const set = (v) => { res[i] = { a: v }; save(); };
    Q.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { Q.querySelectorAll('[data-o]').forEach((x) => x.classList.remove('on')); b.classList.add('on'); set(b.dataset.o); }));
    Q.querySelectorAll('[data-tf]').forEach((b) => (b.onclick = () => { Q.querySelectorAll('[data-tf]').forEach((x) => x.classList.remove('on')); b.classList.add('on'); set(b.dataset.tf === '1'); }));
    const inp = Q.querySelector('#mhA'); if (inp) { inp.oninput = () => { res[i] = { a: inp.value, v: res[i]?.v }; save(); }; inp.onchange = inp.oninput; }
    Q.querySelectorAll('[data-mic]').forEach((b) => b.addEventListener('click', () => { res[i] = { ...(res[i] || {}), v: 1 }; }));
    wireMic(Q, toast);
    Q.querySelectorAll('[data-mw]').forEach((s) => (s.onchange = () => { const o = {}; Q.querySelectorAll('[data-mw]').forEach((x) => x.value && (o[x.dataset.mw] = x.value)); set(o); }));
    if (q.t === 'rec' && ctx.mountRecite && !(r.n >= 2)) {
      comp = ctx.mountRecite(Q.querySelector('#mhRc'), {
        surah: q.s, from: q.from, to: q.to, mode: 'hifz', lockMode: true, noAi: true, noListen: true, reveal: q.k, autoEnd: true, maxSeconds: 150,
        confirmStart: 'أكمل التلاوة من حيث توقفت البداية. هل أنت مستعد؟',
        onFinal: (s) => setTimeout(() => { res[i] = { a: s.percent ?? 0, n: (r.n || 0) + 1, v: 1 }; save(); draw(); }, 0),
      });
    }
    Q.querySelector('#mhPrev').onclick = () => { if (i > 0) { i--; draw(); } };
    Q.querySelector('#mhNext').onclick = () => {
      if (adapt && q.sec === 1 && i === secCount() - 1 && secCount() < 8) {
        const ok = M.grade(q, res[i]?.a).ok, nx = M.nextAdaptive(ex, new Set(a.qs.map((x) => x.id)), answered(i) ? ok : false, { seen, over });
        if (nx) a.qs.splice(i + 1, 0, nx);
      }
      if (i + 1 >= n) return finish(false);
      i++; save(); draw(); window.scrollTo({ top: 0 });
    };
  };
  async function finish(timeUp) {
    if (ended) return;
    if (!timeUp) {
      const miss = a.qs.filter((_, k) => !answered(k)).length;
      if (!(await ctx.confirmBox(miss ? `بقي ${ar(miss)} ${miss <= 10 && miss > 2 ? 'أسئلة' : 'سؤالاً'} بلا إجابة. تسلّم الاختبار الآن؟` : 'تسلّم الاختبار الآن؟', 'سلّم'))) return;
    }
    ended = true; clearInterval(timer); clearTimeout(saving); comp?.destroy?.();
    Q.innerHTML = '<div class="loading">جارٍ التصحيح…</div>';
    a.qs.forEach((q0, k) => { const q = full(q0, over); const g = q ? M.grade(q, res[k]?.a) : { g: 0, ok: false }; res[k] = { ...(res[k] || {}), g: g.g, ok: g.ok, ...(g.hit ? { hit: g.hit } : {}) }; });
    const score = M.total(res, a.qs);
    Object.assign(a, { res, score, status: 'done', doneAt: new Date().toISOString() });
    try { await store.saveManhaj(a.id, { res, score, status: 'done', doneAt: a.doneAt, cur: i, qs: a.qs }); } catch (e) { toast('تعذّر حفظ النتيجة: ' + (e.code || e.message)); }
    if (timeUp) toast('⏱ انتهى الوقت وسُلّم الاختبار.');
    if (score >= M.CERT) ctx.confetti?.();
    showResult(ctx, ex, a);
  }
  draw();
}

/* ============================ النتيجة ============================ */
async function showResult(ctx, ex, a) {
  const { app, toast } = ctx;
  await loadQuran().catch(() => {});
  const over = await store.getPlayQ().catch(() => null);
  ctx.enter?.();
  const score = a.score ?? M.total(a.res, a.qs);
  const bySec = M.SECS.map((s) => ({ s, got: a.qs.reduce((k, q, i) => k + (q.sec === s.k ? a.res?.[i]?.tg ?? a.res?.[i]?.g ?? 0 : 0), 0), max: M.sumMarks(a.qs.filter((q) => q.sec === s.k)) })).filter((x) => x.max);
  const rq = new Set(a.rq || []);
  const ansTxt = (q, r) => { const v = r?.a; if (v == null || v === '') return '<i class="muted">لم تُجب</i>'; if (q.t === 'tf') return v ? 'صح' : 'خطأ'; if (q.t === 'mat') return esc(Object.entries(v).map(([w, m]) => `${w} ← ${m}`).join('، ')); if (q.t === 'rec') return `تلاوة صحيحة بنسبة ${ar(Math.round(v))}٪`; return esc(v); };
  app.innerHTML = `<div class="mh-run"><div class="mh-top"><button class="btn sm ghost" type="button" id="mhBack">→ رجوع</button><b>نتيجة ${esc(ex.t)}</b><span></span></div>
    <div class="card mh-score ${score >= M.CERT ? 'top' : score >= M.PASS ? 'ok' : 'low'}"><div class="mh-big">${half(score)}<small> / ٣٠</small></div><b>${esc(M.gradeLabel(score))}</b>
      <div class="mh-secs">${bySec.map((x) => `<span>${esc(x.s.t.split(':')[0])}<b>${half(x.got)}/${half(x.max)}</b></span>`).join('')}</div>
      ${(a.rq || []).some((k) => a.res?.[k]?.tg == null) ? '<small class="muted">⏳ بعض إجاباتك عند المعلم للمراجعة، وقد تتغير درجتك.</small>' : ''}
      <div class="row" style="gap:8px;justify-content:center;flex-wrap:wrap">${score >= M.CERT ? '<button class="btn gold" type="button" id="mhCert">🎓 شهادتي</button>' : ''}<button class="btn ghost" type="button" id="mhFix2">🔁 راجع أخطاءك</button></div></div>
    <div class="stack" style="gap:10px">${a.qs.map((q0, i) => {
      const q = full(q0, over); if (!q) return '';
      const r = a.res?.[i] || {}, g = r.tg ?? r.g ?? 0, mx = q.m || M.markOf(q), ok = g >= mx;
      return `${i === 0 || a.qs[i - 1].sec !== q.sec ? `<div class="mh-sec">${esc(M.secTitle(q.sec))}</div>` : ''}<div class="card mh-rv ${ok ? 'ok' : g > 0 ? 'mid' : 'bad'}">
        <div class="mh-meta"><span>${ok ? '✅' : g > 0 ? '🟡' : '❌'} السؤال ${ar(i + 1)}</span><b>${half(g)} / ${half(mx)}${r.tg != null ? ' <small>(بعد مراجعة المعلم)</small>' : ''}</b></div>
        <div class="mh-qt">${esc(M.qText(q))}</div>
        <div class="small"><span class="muted">إجابتك:</span> ${ansTxt(q, r)}${r.v ? ' <span class="pill">🎙️ بالصوت</span>' : ''}</div>
        ${ok && q.t !== 'open' ? '' : `<div class="small mh-key"><span class="muted">${q.t === 'open' ? 'الإجابة النموذجية' : 'الصواب'}:</span> ${esc(M.answerText(q))}</div>`}
        ${q.x && !ok ? `<div class="small muted">💡 ${esc(q.x)}</div>` : ''}
        ${(q.t === 'open' || q.t === 'fill') && !ok && r.a ? (rq.has(i) ? '<span class="pill">⏳ أُرسلت للمعلم للمراجعة</span>' : `<button class="btn sm ghost" type="button" data-rq="${i}">🙋 اطلب مراجعة المعلم</button>`) : ''}
      </div>`;
    }).join('')}</div></div>`;
  app.querySelector('#mhBack').onclick = () => { ctx.reload?.(); ctx.onBack?.(); };
  app.querySelectorAll('[data-rq]').forEach((b) => (b.onclick = async () => {
    const k = +b.dataset.rq; rq.add(k);
    try { await store.saveManhaj(a.id, { rq: [...rq] }); a.rq = [...rq]; b.outerHTML = '<span class="pill">⏳ أُرسلت للمعلم للمراجعة</span>'; toast('أُرسلت إجابتك للمعلم ليراجعها.'); } catch (e) { toast('تعذّر الإرسال: ' + (e.code || e.message)); }
  }));
  app.querySelector('#mhFix2').onclick = () => { const mis = M.mistakes(ctx.atts || [a], Date.now() + 864e5); if (!mis.length) return toast('لا أخطاء لمراجعتها، أحسنت!'); fixRound(ctx, mis.slice(0, 10)); };
  const cb = app.querySelector('#mhCert');
  if (cb) cb.onclick = async () => {
    cb.disabled = true;
    try {
      const { examCertPNG } = await import('./exams.js');
      const blob = await examCertPNG({ name: ctx.me.name, title: `${ex.t} — التربية الإسلامية`, total: Math.round((score / 30) * 100), label: `${M.gradeLabel(score)} (${half(score)} من ٣٠)`, date: new Date(a.doneAt || Date.now()).toLocaleDateString('ar'), signer: ctx.signer || '' });
      const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = `شهادة-${ctx.me.name}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    } catch (e) { toast('تعذّر إنشاء الشهادة: ' + (e.message || e)); }
    cb.disabled = false;
  };
}

/* ============================ 🔁 جولة الأخطاء ============================ */
async function fixRound(ctx, ids) {
  const { app, toast, me } = ctx;
  await loadQuran().catch(() => {});
  const over = await store.getPlayQ().catch(() => null);
  const qs = ids.map((id) => M.findQ(id, over)).filter(Boolean);
  if (!qs.length) return toast('لا أخطاء لمراجعتها.');
  ctx.enter?.();
  let i = 0; const res = [];
  const draw = () => {
    const q = qs[i];
    let body = '';
    if (q.t === 'mcq') body = `<div class="mh-opts">${shuf(q.a.map(String), hash(q.id + i)).map((o) => `<button type="button" class="mh-opt" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    else if (q.t === 'tf') body = `<div class="mh-opts tf"><button type="button" class="mh-opt" data-tf="1">✓ صح</button><button type="button" class="mh-opt" data-tf="0">✗ خطأ</button></div>`;
    else if (q.t === 'mat') { const means = shuf(q.a.map((p) => p[1]), hash(q.id)); body = `<div class="mh-mat">${q.a.map(([w]) => `<label><b>${esc(w)}</b><select data-mw="${esc(w)}"><option value="">اختر…</option>${means.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>`).join('')}</div><button class="btn primary" type="button" id="mhChk">تحقّق</button>`; }
    else body = `${q.t === 'open' ? '<textarea class="mh-in" id="mhA" rows="3"></textarea>' : '<input class="mh-in" id="mhA" autocomplete="off">'}${micBtn('mhA')}<button class="btn primary" type="button" id="mhChk">تحقّق</button>`;
    app.innerHTML = `<div class="mh-run"><div class="mh-top"><button class="btn sm ghost" type="button" id="mhOut">→ خروج</button><b>🔁 جولة الأخطاء</b><span class="small">${ar(i + 1)} / ${ar(qs.length)}</span></div>
      <div class="mh-prog"><i style="width:${Math.round((i / qs.length) * 100)}%"></i></div>
      <div class="card stack mh-qcard"><div class="mh-meta"><span>${esc(M.lessonTitle(q.L))}</span><span>${esc(TYPE_LBL[q.t])}</span></div><div class="mh-qt">${esc(q.q)}</div>${body}<div id="mhFb"></div></div></div>`;
    app.querySelector('#mhOut').onclick = () => { ctx.reload?.(); ctx.onBack?.(); };
    wireMic(app, toast);
    const verdict = (v) => {
      const g = M.grade(q, v); res[i] = { a: v, g: g.g, ok: g.ok };
      app.querySelectorAll('.mh-opt,#mhChk').forEach((b) => (b.disabled = true));
      app.querySelector('#mhFb').innerHTML = `<div class="notice ${g.ok ? 'ok' : 'warn'}">${g.ok ? '✅ أحسنت! صحّحت خطأك.' : `❌ الصواب: ${esc(M.answerText(q))}`}${q.x && !g.ok ? `<br><small>💡 ${esc(q.x)}</small>` : ''}</div><button class="btn primary" type="button" id="mhNx">${i + 1 < qs.length ? 'التالي ←' : 'إنهاء'}</button>`;
      app.querySelector('#mhNx').onclick = () => { if (++i < qs.length) draw(); else end(); };
    };
    app.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { b.classList.add('on'); verdict(b.dataset.o); }));
    app.querySelectorAll('[data-tf]').forEach((b) => (b.onclick = () => { b.classList.add('on'); verdict(b.dataset.tf === '1'); }));
    const chk = app.querySelector('#mhChk');
    if (chk) chk.onclick = () => { if (q.t === 'mat') { const o = {}; app.querySelectorAll('[data-mw]').forEach((x) => x.value && (o[x.dataset.mw] = x.value)); verdict(o); } else verdict(app.querySelector('#mhA').value); };
  };
  const end = async () => {
    const ok = res.filter((r) => r?.ok).length;
    const a = { pn: me.id, name: me.name, classId: me.classId || '', eid: 'fix', kind: 'fix', status: 'run', qs: qs.map((q) => ({ id: q.id, sec: 0, t: q.t, m: M.markOf(q) })), res: [], startAt: new Date().toISOString() };
    try { a.id = await store.addManhaj(a); const doneAt = new Date().toISOString(); await store.saveManhaj(a.id, { res, status: 'done', doneAt, score: ok }); Object.assign(a, { res, status: 'done', doneAt }); ctx.atts?.push(a); } catch (e) { console.warn('fix save', e); }
    app.innerHTML = `<div class="mh-run"><div class="card mh-score ${ok === qs.length ? 'top' : 'ok'}"><div class="mh-big">${ar(ok)}<small> / ${ar(qs.length)}</small></div><b>${ok === qs.length ? 'أتقنت كل أخطائك! 🌟' : 'أحسنت المحاولة، وما بقي يعود إليك بعد يوم لتتقنه.'}</b><button class="btn primary" type="button" id="mhBack">رجوع</button></div></div>`;
    if (ok === qs.length) ctx.confetti?.();
    app.querySelector('#mhBack').onclick = () => { ctx.reload?.(); ctx.onBack?.(); };
  };
  draw();
}

/* ============================ لوحة المعلم ============================ */
export function mountManhajTeacher(host, ctx) {
  const { classes = [], students = [], toast, confirmBox, openModal, closeModal } = ctx;
  let cfg = null, atts = [], alive = true, open = null;
  const load = async () => {
    [cfg, atts] = await Promise.all([store.getManhajCfg().catch(() => null), store.listManhaj().catch(() => [])]);
    cfg = { ...M.MANHAJ_DEFAULT, ...(cfg || {}) }; cfg.exams = cfg.exams || [];
    if (alive) paint();
  };
  const saveCfg = async () => { await store.setManhajCfg({ exams: cfg.exams }); };
  const clsName = (id) => classes.find((c) => c.id === id)?.name || '';
  const paint = () => {
    const exs = cfg.exams;
    const pend = atts.filter((a) => (a.rq || []).some((k) => a.res?.[k]?.tg == null)).length;
    host.innerHTML = `<div class="card stack mh-tc" style="gap:10px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><b>📝 اختبرني في المنهج</b><div class="row" style="gap:6px"><button class="btn sm primary" type="button" id="mhNew">➕ اختبار جديد</button></div></div>
      <p class="small muted" style="margin:0">اختبار من ٣٠ درجة في الدروس التي تحددها: اختيار (٨)، صح وخطأ (٥)، أكمل وصِل (٥)، علّل واذكر (٦)، وتلاوة الآيات بالمايك (٦). الأسئلة متجددة لكل طالب، ويجيب كتابةً أو بصوته.</p>
      ${pend ? `<div class="notice warn">🙋 ${ar(pend)} ${pend === 1 ? 'محاولة فيها' : 'محاولات فيها'} طلب مراجعة لإجابة. افتح الاختبار ثم «طلبات المراجعة».</div>` : ''}
      ${exs.length ? exs.map((ex) => {
        const A = atts.filter((a) => a.eid === ex.id && a.status === 'done'), who = new Set(A.map((a) => a.pn));
        const best = [...who].map((pn) => Math.max(...A.filter((a) => a.pn === pn).map((a) => a.score || 0))), avg = best.length ? best.reduce((k, x) => k + x, 0) / best.length : null;
        return `<div class="mh-ex"><div><b>${esc(ex.t)}</b> ${ex.on ? '<span class="pill ok">متاح</span>' : '<span class="pill">موقوف</span>'}
          <small class="muted">${ar(ex.lessons.length)} درس · ${ex.classes?.length ? esc(ex.classes.map(clsName).join('، ')) : 'كل الصفوف'}${ex.from || ex.to ? ` · ${esc(ar(ex.from || '…'))} ← ${esc(ar(ex.to || '…'))}` : ''} · ${ex.tries ? `${ar(ex.tries)} محاولات` : 'محاولات بلا حد'}${ex.mode === 'adaptive' ? ' · 🎯 تكيّفي' : ''}</small>
          <small>${ar(who.size)} طالب · ${avg == null ? '—' : `متوسط أفضل الدرجات ${half(avg)} / ٣٠`}</small></div>
          <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" type="button" data-mho="${esc(ex.id)}">📊 النتائج</button><button class="btn sm ghost" type="button" data-mhe="${esc(ex.id)}">✏️ تعديل</button><button class="btn sm ghost" type="button" data-mhp="${esc(ex.id)}">🖨️ نسخة ورقية</button></div></div>`;
      }).join('') : '<p class="muted small" style="margin:0">لا اختبارات بعد. أنشئ أول اختبار.</p>'}
      <div id="mhDet"></div></div>`;
    host.querySelector('#mhNew').onclick = () => edit(M.EXAM_NEW(), true);
    host.querySelectorAll('[data-mhe]').forEach((b) => (b.onclick = () => edit({ ...cfg.exams.find((x) => x.id === b.dataset.mhe) })));
    host.querySelectorAll('[data-mho]').forEach((b) => (b.onclick = () => { open = open === b.dataset.mho ? null : b.dataset.mho; details(); }));
    host.querySelectorAll('[data-mhp]').forEach((b) => (b.onclick = () => printAB(cfg.exams.find((x) => x.id === b.dataset.mhp))));
    details();
  };
  function edit(ex, isNew = false) {
    const D = M.DOMAINS;
    openModal(`<h3>${isNew ? '➕ اختبار جديد' : '✏️ تعديل الاختبار'}</h3><div class="stack" style="gap:10px">
      <label class="field">العنوان<input id="meT" maxlength="60" value="${esc(ex.t)}"></label>
      <div><b>الدروس</b> <small class="muted">(اختر ٣ دروس فأكثر حتى لا تتكرر الأسئلة سريعاً)</small>
        ${D.map((d) => `<div class="mh-dom"><small>${d.ic} ${esc(d.t)}</small>${M.LESSONS.filter((L) => L.d === d.id).map((L) => `<label class="chk"><input type="checkbox" data-ml="${L.id}" ${ex.lessons.includes(L.id) ? 'checked' : ''}> ${esc(L.t)}${L.ayat ? ' 📖' : ''}</label>`).join('')}</div>`).join('')}
        <small class="muted">📖 درس فيه آيات للتلاوة بالمايك (السؤال الخامس). إن لم تختر درساً فيه آيات تُستبدل أسئلة التلاوة بأسئلة أخرى.</small></div>
      <div><b>الصفوف</b> <small class="muted">(بلا اختيار = كل الصفوف)</small><div class="row" style="flex-wrap:wrap;gap:6px">${classes.map((c) => `<label class="chk"><input type="checkbox" data-mc="${c.id}" ${ex.classes?.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div></div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><label class="field">من<input type="date" id="meF" value="${esc(ex.from)}"></label><label class="field">إلى<input type="date" id="meTo" value="${esc(ex.to)}"></label></div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><label class="field">عدد المحاولات<select id="meN">${[1, 2, 3, 5, 10, 0].map((n) => `<option value="${n}" ${+ex.tries === n ? 'selected' : ''}>${n ? ar(n) : 'بلا حد'}</option>`).join('')}</select></label>
        <label class="field">الوقت (دقيقة)<select id="meM">${[20, 30, 40, 45, 60, 90, 0].map((n) => `<option value="${n}" ${+ex.min === n ? 'selected' : ''}>${n ? ar(n) : 'بلا وقت'}</option>`).join('')}</select></label>
        <label class="field">النوع<select id="meMd"><option value="std" ${ex.mode !== 'adaptive' ? 'selected' : ''}>عادي</option><option value="adaptive" ${ex.mode === 'adaptive' ? 'selected' : ''}>🎯 تكيّفي (يصعب إن أصاب)</option></select></label></div>
      <label class="chk"><input type="checkbox" id="meOn" ${ex.on ? 'checked' : ''}> متاح للطلاب</label>
      <small class="muted">🔒 في فترة قفل الاختبارات يكون متاحاً مع «العب وتعلّم» في وقت مراجعة التربية الإسلامية.</small>
      <div class="row" style="gap:8px"><button class="btn primary" type="button" id="meSave">احفظ</button>${isNew ? '' : '<button class="btn ghost danger" type="button" id="meDel">حذف</button>'}<button class="btn ghost" type="button" data-close>إلغاء</button></div></div>`);
    const m = document.querySelector('#modal');
    m.querySelector('#meSave').onclick = async () => {
      const n = { ...ex, t: m.querySelector('#meT').value.trim() || 'اختبار المنهج', lessons: [...m.querySelectorAll('[data-ml]:checked')].map((x) => x.dataset.ml), classes: [...m.querySelectorAll('[data-mc]:checked')].map((x) => x.dataset.mc),
        from: m.querySelector('#meF').value, to: m.querySelector('#meTo').value, tries: +m.querySelector('#meN').value, min: +m.querySelector('#meM').value, mode: m.querySelector('#meMd').value, on: m.querySelector('#meOn').checked };
      if (!n.lessons.length) return toast('اختر درساً واحداً على الأقل.');
      cfg.exams = isNew ? [...cfg.exams, n] : cfg.exams.map((x) => (x.id === n.id ? n : x));
      try { await saveCfg(); closeModal(); toast(n.lessons.length < 3 ? 'حُفظ. تنبيه: مع أقل من ٣ دروس قد تتكرر الأسئلة من المحاولة الثانية.' : 'حُفظ الاختبار ✓'); paint(); } catch (e) { toast('تعذّر الحفظ: ' + (e.code || e.message)); }
    };
    const del = m.querySelector('#meDel');
    if (del) del.onclick = async () => { if (!(await confirmBox('حذف هذا الاختبار؟ تبقى محاولات الطلاب السابقة محفوظة.', 'احذف'))) return; cfg.exams = cfg.exams.filter((x) => x.id !== ex.id); await saveCfg().catch(() => {}); paint(); };
  }
  async function details() {
    const box = host.querySelector('#mhDet'); if (!box) return;
    const ex = cfg.exams.find((x) => x.id === open); if (!ex) { box.innerHTML = ''; return; }
    await loadQuran().catch(() => {});
    const over = await store.getPlayQ().catch(() => null);
    const A = atts.filter((a) => a.eid === ex.id && a.status === 'done');
    const pns = [...new Set(A.map((a) => a.pn))];
    const rows = pns.map((pn) => { const L = A.filter((a) => a.pn === pn), b = L.reduce((x, y) => ((y.score || 0) > (x.score || 0) ? y : x)); return { pn, name: b.name, cls: clsName(b.classId), n: L.length, best: b.score || 0, last: L.map((a) => a.doneAt).sort().pop() || '' }; }).sort((x, y) => y.best - x.best);
    // تحليل الدروس والأسئلة
    const perL = {}, perQ = {};
    A.forEach((a) => a.qs.forEach((q, i) => { const r = a.res?.[i]; if (!r) return; const g = r.tg ?? r.g ?? 0, mx = q.m || 1, L = q.id.split('.')[0]; (perL[L] = perL[L] || [0, 0]); perL[L][0] += g; perL[L][1] += mx; if (q.t !== 'rec') { (perQ[q.id] = perQ[q.id] || [0, 0]); perQ[q.id][0] += g; perQ[q.id][1] += mx; } }));
    const hard = Object.entries(perQ).filter(([, v]) => v[1] >= 2).map(([id, v]) => ({ id, p: v[0] / v[1], n: v[1] })).sort((x, y) => x.p - y.p).slice(0, 10);
    const reqs = A.flatMap((a) => (a.rq || []).map((k) => ({ a, k }))).filter(({ a, k }) => a.res?.[k]?.tg == null);
    const col = (p) => (p >= 0.8 ? '#1d8348' : p >= 0.6 ? '#b26a00' : '#c0392b');
    box.innerHTML = `<div class="stack mh-det" style="gap:12px"><b>📊 ${esc(ex.t)}</b>
      ${reqs.length ? `<div class="card stack" style="gap:8px"><b>🙋 طلبات المراجعة (${ar(reqs.length)})</b>${reqs.map(({ a, k }) => { const q = full(a.qs[k], over); const r = a.res[k]; return q ? `<div class="mh-rq"><small><b>${esc(a.name)}</b> · ${esc(M.qText(q))}</small><div class="small">إجابته: ${esc(r.a)}</div><div class="small muted">النموذجية: ${esc(M.answerText(q))}</div>
        <div class="row" style="gap:6px;align-items:center">الدرجة: <select data-tg="${esc(a.id)}|${k}">${Array.from({ length: (q.m || M.markOf(q)) * 2 + 1 }, (_, j) => j / 2).map((v) => `<option value="${v}" ${v === (r.g || 0) ? 'selected' : ''}>${half(v)}</option>`).join('')}</select> من ${half(q.m || M.markOf(q))} <button class="btn sm primary" type="button" data-tgs="${esc(a.id)}|${k}">اعتمد</button></div></div>` : ''; }).join('')}</div>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" type="button" id="mhXl">⬇️ تصدير Excel</button></div>
      <div class="card"><b>🗺️ إتقان الدروس</b><div class="mh-heat">${ex.lessons.map((L) => { const v = perL[L]; const p = v ? v[0] / v[1] : null; return `<div><span>${esc(M.lessonTitle(L))}</span><i style="width:${p == null ? 0 : Math.round(p * 100)}%;background:${p == null ? '#ccc' : col(p)}"></i><b>${p == null ? '—' : ar(Math.round(p * 100)) + '٪'}</b></div>`; }).join('')}</div></div>
      ${hard.length ? `<div class="card"><b>⚠️ أصعب الأسئلة على الطلاب</b><ol class="small mh-hard">${hard.map((h) => { const q = M.findQ(h.id, over); return q ? `<li><span style="color:${col(h.p)}">${ar(Math.round(h.p * 100))}٪</span> ${esc(q.q)} <small class="muted">(${esc(M.lessonTitle(q.L))})</small></li>` : ''; }).join('')}</ol></div>` : ''}
      <div class="card"><b>👥 الطلاب (${ar(rows.length)})</b>${rows.length ? `<table class="mh-tbl"><tr><th>الطالب</th><th>الصف</th><th>المحاولات</th><th>الأفضل</th></tr>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.cls)}</td><td>${ar(r.n)}</td><td><b style="color:${col(r.best / 30)}">${half(r.best)}</b></td></tr>`).join('')}</table>` : '<p class="muted small">لم يختبر أحد بعد.</p>'}</div></div>`;
    box.querySelectorAll('[data-tgs]').forEach((b) => (b.onclick = async () => {
      const [id, k] = b.dataset.tgs.split('|'), a = atts.find((x) => x.id === id), v = +box.querySelector(`[data-tg="${id}|${k}"]`).value;
      const res = [...a.res]; res[+k] = { ...res[+k], tg: v }; const score = M.total(res, a.qs);
      try { await store.saveManhaj(id, { res, score }); Object.assign(a, { res, score }); toast('اعتُمدت الدرجة ✓'); ctx.onGrade?.(a); details(); paint(); } catch (e) { toast('تعذّر الحفظ: ' + (e.code || e.message)); }
    }));
    box.querySelector('#mhXl').onclick = () => {
      if (!window.XLSX) return toast('مكتبة Excel لم تُحمّل بعد.');
      const X = window.XLSX, wb = X.utils.book_new();
      const s1 = X.utils.json_to_sheet(rows.map((r) => ({ الطالب: r.name, الصف: r.cls, المحاولات: r.n, 'أفضل درجة (من ٣٠)': r.best, 'آخر محاولة': (r.last || '').slice(0, 10) })));
      const s2 = X.utils.json_to_sheet(ex.lessons.map((L) => { const v = perL[L]; return { الدرس: M.lessonTitle(L), 'نسبة الإتقان ٪': v ? Math.round((v[0] / v[1]) * 100) : '' }; }));
      const s3 = X.utils.json_to_sheet(Object.entries(perQ).map(([id, v]) => { const q = M.findQ(id, over); return { السؤال: q?.q || id, الدرس: M.lessonTitle(id.split('.')[0]), 'نسبة الصواب ٪': Math.round((v[0] / v[1]) * 100), 'مرات الظهور': v[1] }; }).sort((x, y) => x['نسبة الصواب ٪'] - y['نسبة الصواب ٪']));
      [s1, s2, s3].forEach((s) => (s['!dir'] = 'rtl'));
      X.utils.book_append_sheet(wb, s1, 'الطلاب'); X.utils.book_append_sheet(wb, s2, 'الدروس'); X.utils.book_append_sheet(wb, s3, 'الأسئلة');
      X.writeFile(wb, `${ex.t}-${rday()}.xlsx`);
    };
  }
  /** 🖨️ نسختان (أ) و(ب) مع مفتاح الإجابة */
  async function printAB(ex) {
    await loadQuran().catch(() => {});
    const over = await store.getPlayQ().catch(() => null);
    const A = M.buildExam(ex, { over }), B = M.buildExam(ex, { over, seen: new Set(A.map((q) => q.id)) });
    const paper = (qs, v) => {
      let html = `<section class="pg"><header><div><b>مملكة البحرين</b><br>${esc(M.TERM.book)}</div><div class="v">نموذج (${v})</div></header><h1>${esc(ex.t)}</h1><div class="nm">اسم الطالب: ........................................ الصف: .............. الدرجة: ...... / ٣٠</div>`;
      let sec = 0, n = 0;
      qs.forEach((q0) => {
        const q = full(q0, over); if (!q) return;
        if (q.sec !== sec) { sec = q.sec; n = 0; html += `<h2>${esc(M.secTitle(sec))} <small>(${half(M.sumMarks(qs.filter((x) => x.sec === sec)))} ${M.sumMarks(qs.filter((x) => x.sec === sec)) > 10 ? 'درجة' : 'درجات'})</small></h2>`; }
        n++;
        let b = '';
        if (q.t === 'mcq') b = `<ol class="op">${shuf(q.a.map(String), hash(v + q.id)).map((o) => `<li>${esc(o)}</li>`).join('')}</ol>`;
        else if (q.t === 'tf') b = '<span class="tf">(&nbsp;&nbsp;&nbsp;&nbsp;)</span>';
        else if (q.t === 'mat') { const mm = shuf(q.a.map((p) => p[1]), hash(v + q.id)); b = `<table class="mt">${q.a.map(([w], j) => `<tr><td>${esc(w)}</td><td></td><td>${esc(mm[j])}</td></tr>`).join('')}</table>`; }
        else if (q.t === 'open') b = '<div class="ln"></div><div class="ln"></div>';
        else if (q.t === 'rec') b = '<div class="small">(يُتلى على المعلم شفهياً)</div>';
        html += `<div class="q"><b>${ar(n)}-</b> ${esc(M.qText(q).replace('____', '..................'))} ${b}</div>`;
      });
      return html + '</section>';
    };
    const key = (qs, v) => `<section class="pg"><h1>مفتاح الإجابة — نموذج (${v})</h1><ol>${qs.map((q0) => { const q = full(q0, over); return q ? `<li>${esc(M.answerText(q))} <small>(${half(q.m || M.markOf(q))})</small></li>` : ''; }).join('')}</ol></section>`;
    const w = window.open('', '_blank'); if (!w) return toast('اسمح بالنوافذ المنبثقة لطباعة الاختبار.');
    w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(ex.t)}</title><style>
      body{font-family:'Amiri','Traditional Arabic',serif;font-size:17px;margin:0} .pg{padding:18mm 16mm;page-break-after:always} header{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px;font-size:14px}
      .v{border:2px solid #000;padding:4px 14px;font-size:20px;font-weight:bold;height:fit-content} h1{text-align:center;font-size:24px;margin:10px 0} h2{font-size:18px;background:#eee;padding:4px 8px;margin:14px 0 6px} .nm{margin:6px 0 10px}
      .q{margin:6px 0 10px;line-height:1.9} .op{margin:2px 0;padding-inline-start:28px;list-style:arabic-indic;columns:2} .ln{border-bottom:1px dotted #000;height:26px} .mt td{padding:3px 14px;border-bottom:1px dotted #999} .tf{float:left}
      @media print{button{display:none}}</style></head><body><button onclick="print()" style="position:fixed;top:8px;left:8px;padding:8px 16px">🖨️ طباعة</button>${paper(A, 'أ')}${paper(B, 'ب')}${key(A, 'أ')}${key(B, 'ب')}</body></html>`);
    w.document.close();
  }
  load();
  return () => { alive = false; };
}
