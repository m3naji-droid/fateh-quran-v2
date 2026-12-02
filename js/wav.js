// أصوات قصيرة بصيغة WAV تعمل في كل المتصفحات (آيفون يخفض صوت WebAudio أثناء فتح الميكروفون)
/** يحوّل عينات أحادية إلى رابط data:audio/wav (١٦ بت) */
export function wavUrl(samples, sr) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  const u8 = new Uint8Array(buf); let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}
/** نغمة من نوتات [تردد، بداية، مدة] بالثواني */
export function toneUrl(seq, sr = 16000) {
  const len = Math.ceil(Math.max(...seq.map(([, t, d]) => t + d)) * sr) + 200, out = new Float32Array(len);
  seq.forEach(([f, t, d]) => {
    const s0 = Math.floor(t * sr), n = Math.floor(d * sr);
    for (let i = 0; i < n; i++) { const env = Math.min(1, i / (0.01 * sr), (n - i) / (0.06 * sr)); out[s0 + i] += 0.5 * env * Math.sin((2 * Math.PI * f * i) / sr); }
  });
  return wavUrl(out, sr);
}
/** تسجيل (Blob) إلى WAV أحادي ١٦ كيلوهرتز، بلا سكوت في طرفيه، وبصوت مرتفع موحّد */
export async function blobToWav(blob, sr = 16000) {
  const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
  const ab = await blob.arrayBuffer();
  // سفاري القديم لا يعيد Promise من decodeAudioData
  const audio = await new Promise((res, rej) => { const p = ac.decodeAudioData(ab, res, rej); if (p?.then) p.then(res, rej); }).catch(() => { throw new Error('تعذّر قراءة التسجيل. أعد المحاولة.'); });
  try { ac.close(); } catch {}
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * sr), sr), src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  let x = (await off.startRendering()).getChannelData(0);
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.02) throw new Error('لم يُلتقط صوت. اقترب من الميكروفون وأعد التسجيل.');
  const th = peak * 0.08, win = Math.floor(sr * 0.02);
  let a = 0, b = x.length;
  while (a < b - win && Math.max(...x.subarray(a, a + win).map(Math.abs)) < th) a += win;
  while (b > a + win && Math.max(...x.subarray(b - win, b).map(Math.abs)) < th) b -= win;
  a = Math.max(0, a - Math.floor(sr * 0.08)); b = Math.min(x.length, b + Math.floor(sr * 0.12));
  x = x.slice(a, Math.min(b, a + sr * 3)); // ٣ ثوانٍ على الأكثر
  const g = 0.92 / peak; for (let i = 0; i < x.length; i++) x[i] *= g;
  return { url: wavUrl(x, sr), sec: x.length / sr };
}
