// 💾 نسخة احتياطية لتسجيل مباراة الأبطال على جهاز الطالب حتى يتأكد وصوله إلى الخادم،
// ويُعاد رفعها تلقائياً عند فتح المقرأة إن فشل الرفع (انقطاع إنترنت، إغلاق الصفحة…).
import { store } from './store.js';

const DB = () => new Promise((res, rej) => { const r = indexedDB.open('fp_herobak', 1); r.onupgradeneeded = () => r.result.createObjectStore('b', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const tx = async (mode, fn) => { const db = await DB(); return new Promise((res, rej) => { const t = db.transaction('b', mode), s = t.objectStore('b'); const r = fn(s); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }); };

export const bakPut = (tid, key, blob) => tx('readwrite', (s) => s.put({ id: `${tid}/${key}`, tid, key, blob, at: Date.now() })).catch((e) => console.warn('herobak', e));
export const bakDel = (tid, key) => tx('readwrite', (s) => s.delete(`${tid}/${key}`)).catch(() => {});
const bakAll = () => tx('readonly', (s) => s.getAll()).catch(() => []);

/** يرفع ما بقي من نسخ لم تصل. إن وُجد تسجيل محفوظ بالاسم نفسه (لا يُستبدل) يُرفع باسم احتياطي «_r» */
export async function bakFlush() {
  const L = (await bakAll()) || [];
  for (const x of L) {
    if (Date.now() - x.at > 14 * 864e5) { await bakDel(x.tid, x.key); continue; }
    try {
      const have = await store.getMatchAudio(x.tid, x.key).catch(() => null);
      if (!have?.b64) { if ((await store.saveMatchAudio(x.tid, x.key, x.blob)) === false) continue; }
      await bakDel(x.tid, x.key);
    } catch (e) {
      try { if ((await store.saveMatchAudio(x.tid, x.key + '_r', x.blob)) !== false) await bakDel(x.tid, x.key); } catch (e2) { console.warn('herobak flush', e2); }
    }
  }
}
