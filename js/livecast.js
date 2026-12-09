// 🎙️ البث شبه المباشر لتلاوة المتنافس في مباريات الأبطال:
// جهاز المتنافس يقطع التسجيل مقاطع مستقلة كل ٤ ثوانٍ (كل مقطع ملف كامل يعمل وحده في كل المتصفحات)،
// ويرفعها، والمشاهد يشغّلها متتالية بتأخير بضع ثوانٍ.
import { store } from './store.js';
import { b64ToBlob } from './images.js';

const SLICE = 4000;
const pickMime = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';

export class LiveCaster {
  constructor(stream, { tid, key, onChunk = () => {} }) { Object.assign(this, { stream, tid, key, onChunk, n: 0, active: false, rec: null, mime: pickMime() }); }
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
      if (!parts.length) return;
      const blob = new Blob(parts, { type: rec.mimeType || this.mime || 'audio/webm' }), n = ++this.n;
      store.saveLiveChunk(this.tid, `${this.key}_${n}`, blob).then(() => this.onChunk(n)).catch((e) => console.warn('livecast up', e));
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
