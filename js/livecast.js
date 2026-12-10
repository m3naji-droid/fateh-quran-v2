// 🎙️ البث شبه المباشر لتلاوة المتنافس في مباريات الأبطال:
// جهاز المتنافس يقطع التسجيل مقاطع مستقلة كل ٤ ثوانٍ (كل مقطع ملف كامل يعمل وحده في كل المتصفحات)،
// ويرفعها، والمشاهد يشغّلها متتالية بتأخير بضع ثوانٍ.
import { store } from './store.js';
import { b64ToBlob } from './images.js';

const SLICE = 4000;
const pickMime = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';

export class LiveCaster {
  constructor(stream, { tid, key, onChunk = () => {}, onFail = () => {} }) { Object.assign(this, { stream, tid, key, onChunk, onFail, n: 0, up: 0, fails: 0, active: false, rec: null, mime: pickMime(), t0: Date.now() }); }
  start() {
    if (this.active || !this.stream || !window.MediaRecorder) return;
    this.active = true; this.next();
  }
  next() {
    if (!this.active) return;
    let rec;
    try { rec = new MediaRecorder(this.stream, { ...(this.mime ? { mimeType: this.mime } : {}), audioBitsPerSecond: 32000 }); } catch (e) { console.warn('livecast', e); this.active = false; return; }
    const parts = [];
    rec.ondataavailable = (e) => e.data?.size && parts.push(e.data);
    rec.onstop = () => {
      if (!parts.length) { this.empty = (this.empty || 0) + 1; return; }
      const blob = new Blob(parts, { type: rec.mimeType || this.mime || 'audio/webm' }), n = ++this.n;
      store.saveLiveChunk(this.tid, `${this.key}_${n}`, blob).then(() => { this.up++; this.fails = 0; this.onChunk(n); }).catch((e) => { this.fails++; console.warn('livecast up', e); this.onFail(e); });
    };
    const old = this.rec; this.rec = rec;
    rec.start();
    old?.state === 'recording' && old.stop(); // يبدأ الجديد ثم يُوقف القديم: أقل فجوة ممكنة
    this.t = setTimeout(() => this.next(), SLICE);
  }
  stop() { this.active = false; clearTimeout(this.t); try { this.rec?.state === 'recording' && this.rec.stop(); } catch {} }
}

export class LivePlayer {
  constructor({ tid, key }) { Object.assign(this, { tid, key, want: 1, have: 0, q: [], au: null, on: false, busy: false, dead: false }); }
  /** آخر مقطع مرفوع */
  feed(n) { if (n > this.have) { this.have = n; this.pull(); } }
  async pull() {
    if (this.busy || this.dead) return; this.busy = true;
    try {
      while (this.want <= this.have && !this.dead) {
        const d = await store.getLiveChunk(this.tid, `${this.key}_${this.want}`).catch(() => null);
        if (!d) break;
        this.q.push(URL.createObjectURL(b64ToBlob(d.b64, d.mime || 'audio/webm'))); this.want++;
        if (this.on && !this.au) this.play();
      }
    } finally { this.busy = false; }
  }
  /** يبدأ السماع (يحتاج ضغطة من المستخدم). يتخطى ما فات ليقترب من المباشر */
  listen() { this.on = true; if (this.q.length > 2) { this.q.splice(0, this.q.length - 2).forEach((u) => URL.revokeObjectURL(u)); } if (!this.au) this.play(); }
  mute() { this.on = false; this.au?.pause(); this.au = null; }
  play() {
    if (!this.on || this.dead) return;
    const u = this.q.shift(); if (!u) { this.au = null; return; }
    const a = new Audio(u); this.au = a;
    const go = () => { URL.revokeObjectURL(u); if (this.au === a) { this.au = null; this.play(); } };
    a.onended = go; a.onerror = go;
    a.play().catch(go);
  }
  stop() { this.dead = true; this.mute(); this.q.forEach((u) => URL.revokeObjectURL(u)); this.q = []; }
}

/** يجمع مقاطع البث المباشر لمتنافس في تسجيل واحد (WAV أحادي ١٦ كيلوهرتز)،
 *  احتياطاً إن لم يُحفظ تسجيله الكامل (لسماعه وتحليل تجويده). key مثل L_{mid}_{side}_{tb} */
export async function stitchLive(tid, key, { max = 200, onProgress = () => {} } = {}) {
  const SR = 16000, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const parts = []; let miss = 0, len = 0;
  for (let n = 1; n <= max && miss < 3; n++) {
    const d = await store.getLiveChunk(tid, `${key}_${n}`).catch(() => null);
    if (!d?.b64) { miss++; continue; }
    miss = 0; onProgress(n);
    try {
      const ab = await b64ToBlob(d.b64, d.mime || 'audio/webm').arrayBuffer();
      const ctx = new OAC(1, SR, SR);
      const buf = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p?.then) p.then(res, rej); });
      // تحويل إلى ١٦ كيلوهرتز أحادي
      const off = new OAC(1, Math.max(1, Math.ceil(buf.duration * SR)), SR), src = off.createBufferSource();
      src.buffer = buf; src.connect(off.destination); src.start();
      const x = (await off.startRendering()).getChannelData(0);
      parts.push(x); len += x.length;
    } catch (e) { console.warn('stitch chunk', n, e); }
  }
  if (!len) return null;
  const all = new Float32Array(len); let o = 0; parts.forEach((p) => { all.set(p, o); o += p.length; });
  const buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf), str = (q, s) => { for (let i = 0; i < s.length; i++) v.setUint8(q + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const s = Math.max(-1, Math.min(1, all[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}
