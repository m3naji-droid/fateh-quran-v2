// طبقة البيانات: سحابية (Firebase) مع بديل محلي تلقائي (localStorage + IndexedDB)
import { FIREBASE } from './firebase-config.js';

const FB_VER = '10.12.2';
const ONCE_MSG = 'سبق أن أرسلت هذا الواجب. لكل واجب محاولة واحدة، ويمكن لمعلمك أن يطلب منك إعادته.';
export const NOTIF_DAYS = 30; // مدة بقاء التنبيه في جرس الموقع
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => new Date().toISOString();

export const blobToB64 = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
export const b64ToBlob = (b64, mime) => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime || 'audio/webm' });
};

/* ---------------- النسخة المحلية ---------------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('fp_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fp_' + k, JSON.stringify(v)); } catch (e) { console.warn(e); } },
};
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fateh-plus', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('audio');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbPut(key, val) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction('audio', 'readwrite'); tx.objectStore('audio').put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction('audio').objectStore('audio').get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}

/** كلمة سر من ٦ أرقام (سهلة الكتابة على جوال الطالب) */
export function genPassword() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000));
}
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);
const byName = (a, b) => a.name.localeCompare(b.name, 'ar');

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const DEFAULT_CLASSES = [
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `g2-${n}`, name: `الثاني الإعدادي ${'٠١٢٣٤٥٦٧٨٩'[n]}`, createdAt: now() })),
];

const local = {
  mode: 'local',
  async init() { if (!LS.get('classes')) LS.set('classes', DEFAULT_CLASSES); },
  // المعلم
  async teacherState() { return { hasPassword: !!LS.get('tpass'), name: LS.get('tname', '') }; },
  async teacherSignIn(name, password) {
    const h = await sha(password);
    const saved = LS.get('tpass');
    if (!saved) { LS.set('tpass', h); LS.set('tname', name || 'المعلم'); return { name: name || 'المعلم' }; }
    if (saved !== h) throw new Error('كلمة المرور غير صحيحة.');
    return { name: LS.get('tname', 'المعلم') };
  },
  async signOut() {},
  async idToken() { return null; },
  // حسابات الطلاب (محلياً: كلمة السر محفوظة في هذا المتصفح فقط)
  async listDirectory(classId) {
    return Object.entries(LS.get('roster', {})).filter(([, v]) => v.classId === classId).map(([id, v]) => ({ id, name: v.name, hasAccount: !!v.pw })).sort(byName);
  },
  async studentSignIn(classId, id, password) {
    const s = LS.get('roster', {})[id];
    if (!s || s.classId !== classId) throw new Error('لم نجد هذا الطالب في الصف المختار.');
    if (!s.pw) throw new Error('لم يُنشأ حساب لهذا الطالب بعد. راجع معلمك.');
    if (s.pw !== String(password).trim()) throw new Error('كلمة السر غير صحيحة.');
    const { pw, ...rest } = s;
    return { id, ...rest };
  },
  async isStudentAuthed() { return true; },
  async changePassword(student, current, next) {
    const r = LS.get('roster', {});
    if (!r[student.id] || r[student.id].pw !== current) throw new Error('كلمة السر الحالية غير صحيحة.');
    r[student.id] = { ...r[student.id], pw: next, pwChanged: true, pwChangedAt: now() };
    LS.set('roster', r);
  },
  async createAccounts(list, onProgress = () => {}) {
    const r = LS.get('roster', {});
    const created = [];
    list.forEach((s, k) => { const pw = genPassword(); r[s.id] = { ...r[s.id], pw, hasAccount: true, pwChanged: false }; created.push({ id: s.id, password: pw }); onProgress(k + 1, list.length); });
    LS.set('roster', r);
    return { created, failed: [] };
  },
  async resetPassword(student) { const { created } = await this.createAccounts([student]); return created[0].password; },
  async listCards() {
    const out = {};
    Object.entries(LS.get('roster', {})).forEach(([id, v]) => { if (v.pw) out[id] = { password: v.pwChanged ? null : v.pw, name: v.name, classId: v.classId }; });
    return out;
  },
  async rebuildDirectory() {},
  // الصفوف
  async listClasses() { return LS.get('classes', []); },
  async saveClass(c) { const all = LS.get('classes', []); const i = all.findIndex((x) => x.id === c.id); if (i >= 0) all[i] = { ...all[i], ...c }; else all.push({ id: uid(), createdAt: now(), ...c }); LS.set('classes', all); },
  async deleteClass(id) { LS.set('classes', LS.get('classes', []).filter((c) => c.id !== id)); },
  // الطلاب
  async listStudents() { const r = LS.get('roster', {}); return Object.entries(r).map(([id, v]) => { const { pw, ...rest } = v; return { id, ...rest, hasAccount: !!pw }; }); },
  async saveStudents(list) { const r = LS.get('roster', {}); list.forEach((s) => { r[s.id] = { ...r[s.id], name: s.name, classId: s.classId, createdAt: r[s.id]?.createdAt || now() }; }); LS.set('roster', r); },
  async deleteStudent(id) { const r = LS.get('roster', {}); delete r[id]; LS.set('roster', r); },
  // الواجبات
  async listTasks() { return LS.get('tasks', []); },
  async saveTask(t) { const all = LS.get('tasks', []); const i = all.findIndex((x) => x.id === t.id); let id = t.id; if (i >= 0) all[i] = { ...all[i], ...t }; else { id = uid(); all.push({ id, createdAt: now(), ...t }); } LS.set('tasks', all); return id; },
  async deleteTask(id) { LS.set('tasks', LS.get('tasks', []).filter((t) => t.id !== id)); },
  // التسليمات
  async addSubmission(pn, sub, audio, fixedId) {
    const id = fixedId || uid();
    const all = LS.get('subs', []);
    if (fixedId && all.some((s) => s.id === id && s.pn === pn)) throw new Error(ONCE_MSG);
    all.push({ ...sub, id, pn, createdAt: now(), hasAudio: !!audio, audioBytes: audio ? Math.ceil(audio.size * 4 / 3) : 0 });
    LS.set('subs', all);
    if (audio) await idbPut(id, audio);
    return id;
  },
  async studentSubmissions(pn) { return LS.get('subs', []).filter((s) => s.pn === pn); },
  watchMySubs(pn, cb) { let last = ''; const f = () => { const L = LS.get('subs', []).filter((s) => s.pn === pn), v = JSON.stringify(L.map((x) => [x.id, x.teacher?.total, x.teacher?.at])); if (v !== last) { last = v; cb(L); } }; f(); const id = setInterval(f, 2000); return () => clearInterval(id); },
  async allSubmissions() { return LS.get('subs', []); },
  watchSubmissions(cb) { cb(LS.get('subs', [])); const h = (e) => { if (e.key === 'fp_subs') cb(LS.get('subs', [])); }; addEventListener('storage', h); return () => removeEventListener('storage', h); },
  async getAudio(pn, id) { return idbGet(id); },
  async updateSubmission(pn, id, patch) { const all = LS.get('subs', []); const i = all.findIndex((s) => s.id === id); if (i >= 0) { all[i] = { ...all[i], ...patch }; LS.set('subs', all); } },
  async deleteSubmission(pn, id) { LS.set('subs', LS.get('subs', []).filter((s) => s.id !== id)); },
  async deleteAudio(pn, id) {
    try { const db = await idb(); await new Promise((res) => { const tx = db.transaction('audio', 'readwrite'); tx.objectStore('audio').delete(id); tx.oncomplete = res; tx.onerror = res; }); } catch {}
    await this.updateSubmission(pn, id, { hasAudio: false, audioBytes: 0, audioDeletedAt: now() });
  },
  async updateOwnAi(pn, id, ai) { await this.updateSubmission(pn, id, { ai }); },
  // سجل النشاط اليومي (للسلسلة)
  async logActivity(pn, day, kind, sec) { const a = LS.get('activity', {}); const k = pn + '|' + day; const cur = a[k] || { d: day, practice: 0, tasks: 0, sec: 0 }; cur[kind === 'task' ? 'tasks' : 'practice']++; cur.sec += Math.round(sec || 0); cur.at = now(); a[k] = cur; LS.set('activity', a); },
  async listActivity(pn, fromDay) { return Object.entries(LS.get('activity', {})).filter(([k, v]) => k.startsWith(pn + '|') && v.d >= fromDay).map(([, v]) => v); },
  // طلبات إعادة التسميع
  async addRetake(pn, r) { const all = LS.get('retakes', []); const id = uid(); all.push({ id, pn, createdAt: now(), ...r }); LS.set('retakes', all); return id; },
  async listRetakes(pn) { return LS.get('retakes', []).filter((r) => r.pn === pn); },
  // المواسم والمسابقات
  // بطولة «الأبطال»: البطولة، ومبارياتها، والسباق المباشر، والتسجيلات
  async listTourneys() { return LS.get('tourneys', []); },
  async saveTourney(x) { const all = LS.get('tourneys', []); const id = x.id || uid(); const i = all.findIndex((s) => s.id === id); const d = { ...(i >= 0 ? all[i] : {}), ...x, id }; if (i >= 0) all[i] = d; else all.push(d); LS.set('tourneys', all); return id; },
  async deleteTourney(id) { LS.set('tourneys', LS.get('tourneys', []).filter((s) => s.id !== id)); LS.set('tmatch_' + id, []); },
  async listMatches(tid) { return LS.get('tmatch_' + tid, []); },
  async saveMatches(tid, list) { const all = LS.get('tmatch_' + tid, []); list.forEach((m) => { const id = m.id || uid(); const i = all.findIndex((x) => x.id === id); if (i >= 0) all[i] = { ...all[i], ...m, id }; else all.push({ ...m, id }); }); LS.set('tmatch_' + tid, all); },
  async updateMatch(tid, mid, patch) { const all = LS.get('tmatch_' + tid, []); const i = all.findIndex((x) => x.id === mid); if (i >= 0) { all[i] = { ...all[i], ...patch }; LS.set('tmatch_' + tid, all); } },
  watchMatches(tid, cb) { let last = ''; const tick = () => { const v = JSON.stringify(LS.get('tmatch_' + tid, [])); if (v !== last) { last = v; cb(JSON.parse(v)); } }; tick(); const iv = setInterval(tick, 1000); return () => clearInterval(iv); },
  async setLive(tid, mid, side, d) { const all = LS.get('tlive_' + tid, {}); all[mid] = { ...(all[mid] || {}), [side]: { ...((all[mid] || {})[side] || {}), ...d, at: now() } }; LS.set('tlive_' + tid, all); },
  async setLiveGo(tid, mid, k, at) { const all = LS.get('tlive_' + tid, {}); const d = all[mid] || {}; d.go = { ...(d.go || {}), [k]: at }; all[mid] = d; LS.set('tlive_' + tid, all); },
  async getLive(tid, mid) { return LS.get('tlive_' + tid, {})[mid] || {}; },
  async setPick(tid, mid, pn, side) { const m = LS.get('tpick', {}); m[`${tid}/${mid}/${pn}`] = side; LS.set('tpick', m); },
  async getPick(tid, mid, pn) { return LS.get('tpick', {})[`${tid}/${mid}/${pn}`] || null; },
  async listPicks(tid, mid) { return Object.entries(LS.get('tpick', {})).filter(([k]) => k.startsWith(`${tid}/${mid}/`)).map(([k, side]) => ({ pn: k.split('/').pop(), side })); },
  async pingHere(tid, mid, who) { const m = LS.get('there', {}); m[`${tid}/${mid}/${who}`] = Date.now(); LS.set('there', m); },
  async getHere(tid, mid) { const m = LS.get('there', {}), o = {}; Object.entries(m).forEach(([k, v]) => { if (k.startsWith(`${tid}/${mid}/`)) o[k.split('/').pop()] = v; }); return o; },
  watchLive(tid, mid, cb) { let last = ''; const tick = () => { const v = JSON.stringify(LS.get('tlive_' + tid, {})[mid] || {}); if (v !== last) { last = v; cb(JSON.parse(v)); } }; tick(); const iv = setInterval(tick, 700); return () => clearInterval(iv); },
  async saveMatchAudio(tid, key, blob) { const m = LS.get('taudio', {}); m[tid + '/' + key] = { b64: await blobToB64(blob), mime: blob.type }; try { LS.set('taudio', m); } catch {} },
  async getMatchAudio(tid, key) { return LS.get('taudio', {})[tid + '/' + key] || null; },
  // 🎙️ البث المباشر لتلاوة المتنافس: مقاطع قصيرة متتالية
  async saveLiveChunk(tid, key, blob) { const m = LS.get('tlchunk', {}); m[tid + '/' + key] = { b64: await blobToB64(blob), mime: blob.type }; try { LS.set('tlchunk', m); } catch {} },
  async getLiveChunk(tid, key) { return LS.get('tlchunk', {})[tid + '/' + key] || null; },
  // 👀 عدّاد المشاهدين: نبضة لكل مشاهد
  async pingWatch(tid, mid, pn) { const m = LS.get('twatch', {}); m[`${tid}/${mid}/${pn}`] = Date.now(); LS.set('twatch', m); },
  async countWatch(tid, mid) { const m = LS.get('twatch', {}), t = Date.now() - 50e3; return Object.entries(m).filter(([k, v]) => k.startsWith(`${tid}/${mid}/`) && v >= t).length; },
  async saveChAudio(cid, side, blob) { const m = LS.get('chaudio', {}); m[cid + '/' + side] = { b64: await blobToB64(blob), mime: blob.type }; try { LS.set('chaudio', m); } catch {} return true; },
  async getChAudio(cid, side) { return LS.get('chaudio', {})[cid + '/' + side] || null; },
  async listSeasons() { return LS.get('seasons', []); },
  async saveSeason(x) { const all = LS.get('seasons', []); const id = x.id || uid(); const i = all.findIndex((s) => s.id === id); const d = { ...(i >= 0 ? all[i] : {}), ...x, id }; if (i >= 0) all[i] = d; else all.push(d); LS.set('seasons', all); return id; },
  async deleteSeason(id) { LS.set('seasons', LS.get('seasons', []).filter((s) => s.id !== id)); },
  async addBadges(map) { const r = LS.get('roster', {}); Object.entries(map).forEach(([pn, b]) => { if (r[pn]) r[pn].badges = [...(r[pn].badges || []).filter((x) => x.id !== b.id), b]; }); LS.set('roster', r); },
  // ختمات الصفوف
  async listKhatmas() { return LS.get('khatmas', []); },
  async saveKhatma(k) { const all = LS.get('khatmas', []); const id = k.id || uid(); const i = all.findIndex((x) => x.id === id); const d = { ...(i >= 0 ? all[i] : {}), ...k, id }; if (i >= 0) all[i] = d; else all.push(d); LS.set('khatmas', all); return id; },
  async deleteKhatma(id) { LS.set('khatmas', LS.get('khatmas', []).filter((x) => x.id !== id)); },
  async addKhatmaDone(id, entries, completedAt = null) { const all = LS.get('khatmas', []); const k = all.find((x) => x.id === id); if (!k) return; k.done = { ...(k.done || {}) }; Object.entries(entries).forEach(([key, v]) => { if (!k.done[key]) k.done[key] = v; }); if (completedAt) k.completedAt = completedAt; LS.set('khatmas', all); },
  // التحديات الودّية
  async chToday() { return null; },
  async createChallenge(c) { const all = LS.get('challenges', []); const id = uid(); all.push({ ...c, id }); LS.set('challenges', all); return id; },
  async listMyChallenges(pn) { return LS.get('challenges', []).filter((c) => c.pns.includes(pn)); },
  async listAllChallenges() { return LS.get('challenges', []); },
  watchAllChallenges(cb) { let last = ''; const f = () => { const v = localStorage.fp_challenges || ''; if (v !== last) { last = v; cb(LS.get('challenges', [])); } }; f(); const id = setInterval(f, 3000); return () => clearInterval(id); },
  async getChallenge(id) { return LS.get('challenges', []).find((c) => c.id === id) || null; },
  async updateChallenge(id, patch) { const all = LS.get('challenges', []); const i = all.findIndex((c) => c.id === id); if (i >= 0) { all[i] = { ...all[i], ...patch }; LS.set('challenges', all); } },
  // تشجيع المباريات المباشرة: مستند لكل مشجّع في كل مباراة (آخر تشجيع وعدّاده)
  async getCheerCfg() { return LS.get('cheerCfg', null); },
  async setCheerCfg(c) { LS.set('cheerCfg', c); },
  async sendCheer(tid, mid, pn, name, to, k) { const all = LS.get('cheers_' + tid, {}); const id = mid + '_' + pn; const c = all[id] || { cm: mid, pn, name, na: 0, nb: 0 }; c[to === 'a' ? 'na' : 'nb']++; Object.assign(c, { to, k, at: now(), seq: (c.seq || 0) + 1 }); all[id] = c; LS.set('cheers_' + tid, all); },
  watchCheers(tid, mid, cb) { let last = ''; const tick = () => { const L = Object.values(LS.get('cheers_' + tid, {})).filter((c) => c.cm === mid); const v = JSON.stringify(L); if (v !== last) { last = v; cb(L); } }; tick(); const iv = setInterval(tick, 700); return () => clearInterval(iv); },
  // نقاط «الهمة العالية» اليومية لكل طالب
  async logHimma(pn, day, x) { const a = LS.get('himma', {}); const k = pn + '|' + day; const c = a[k] || { pn, d: day, hp: 0, ha: 0, hm: 0 }; c.hs = (c.hs || 0) + (x.secs || 0); c.hp = Math.min(200, c.hp + (x.pts || 0)); c.ha += x.ayat || 0; c.hm = Math.min(30, c.hm + (x.mins || 0)); a[k] = c; LS.set('himma', a); },
  async listAllHimma() { return Object.values(LS.get('himma', {})); },
  async getMyHimma(pn, day) { return LS.get('himma', {})[pn + '|' + day] || null; },
  watchMyHimmaAll(pn, cb) { let last = ''; const f = () => { const L = Object.values(LS.get('himma', {})).filter((h) => h.pn === pn), v = JSON.stringify(L); if (v !== last) { last = v; cb(L); } }; f(); const id = setInterval(f, 2000); return () => clearInterval(id); },
  watchAllHimma(cb) { let last = ''; const f = () => { const v = localStorage.fp_himma || ''; if (v !== last) { last = v; cb(Object.values(LS.get('himma', {}))); } }; f(); const id = setInterval(f, 3000); return () => clearInterval(id); },
  async getChallengeCfg() { return LS.get('chCfg', { off: false }); },
  async getLimits() { return LS.get('limits', {}); },
  async setLimits(x) { LS.set('limits', x); },
  async setChallengeCfg(c) { LS.set('chCfg', c); },
  // «مصحفي»: خريطة الحفظ (مستند واحد لكل طالب)
  async getProgress(pn) { return LS.get('progress_' + pn, null); },
  async saveProgress(pn, patch) { LS.set('progress_' + pn, { ...(LS.get('progress_' + pn, {}) || {}), ...patch }); },
  // «اقرأ وارتقِ»: إعداد المعلم (الطلاب المختارون والعدد والنسبة)، وتقدم الطالب، والكلمات المتعثرة لسماع المعلم
  async getIqraCfg() { return LS.get('iqraCfg', null); },
  // «العب وتعلّم»
  async getPlayCfg() { return LS.get('playCfg', null); },
  async setPlayCfg(c) { LS.set('playCfg', { ...c, at: now() }); },
  async getPlayQ() { return LS.get('playQ', null); },
  async setPlayQ(q) { LS.set('playQ', { ...q, at: now() }); },
  async getPlay(pn) { return LS.get('play_' + pn, null); },
  async savePlay(pn, id, rec) { const x = LS.get('play_' + pn, {}) || {}; x.st = { ...(x.st || {}), [id]: rec }; x.at = now(); LS.set('play_' + pn, x); },
  async setIqraCfg(c) { LS.set('iqraCfg', c); },
  async getIqra(pn) { return LS.get('iqra_' + pn, null); },
  async saveIqra(pn, patch) { LS.set('iqra_' + pn, { ...(LS.get('iqra_' + pn, {}) || {}), ...patch, at: now() }); },
  async addIqraRev(pn, r) { const all = LS.get('iqrarev', []); const id = r.id || uid(); all.push({ ...r, id, pn, at: now(), status: 'pending' }); LS.set('iqrarev', all); return id; },
  async listIqraRev(pn) { return LS.get('iqrarev', []).filter((x) => x.pn === pn).map(({ b64, ...x }) => ({ ...x, hasAudio: !!b64 })); },
  async getIqraRevAudio(pn, id) { const x = LS.get('iqrarev', []).find((r) => r.pn === pn && r.id === id); return x?.b64 ? { b64: x.b64, mime: x.mime } : null; },
  async getIqraAudioIdx() { return LS.get('iqraAudioIdx', {}); },
  async setIqraAudioIdx(key, v) { const x = LS.get('iqraAudioIdx', {}); if (v) x[key] = v; else delete x[key]; LS.set('iqraAudioIdx', x); },
  async getIqraAudio(key) { const db = await idb(); return new Promise((res) => { const q = db.transaction('audio').objectStore('audio').get('iq_' + key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); },
  async saveIqraAudio(key, d) { await idbPut('iq_' + key, d); },
  async deleteIqraAudio(key) { try { const db = await idb(); await new Promise((res) => { const tx = db.transaction('audio', 'readwrite'); tx.objectStore('audio').delete('iq_' + key); tx.oncomplete = res; tx.onerror = res; }); } catch {} },
  async getIqraTts() { return null; },
  async addIqraFlag(f) { const all = LS.get('iqraFlags', []); const id = f.key + '_' + (f.pn || ''); if (!all.some((x) => x.id === id)) all.push({ ...f, id, at: now() }); LS.set('iqraFlags', all); },
  async listIqraFlags() { return LS.get('iqraFlags', []); },
  async deleteIqraFlags(key) { LS.set('iqraFlags', LS.get('iqraFlags', []).filter((x) => x.key !== key)); },
  async decideIqraRev(pn, id, patch) { const all = LS.get('iqrarev', []); const i = all.findIndex((x) => x.pn === pn && x.id === id); if (i >= 0) { all[i] = { ...all[i], ...patch, b64: null, decidedAt: now() }; LS.set('iqrarev', all); } },
  // رأيك يهمنا: ملاحظات الطلاب وردود المعلم
  async enqueueAi() {},
  async requestLate(pn, taskId, d) { const all = LS.get('late', []).filter((x) => !(x.pn === pn && x.id === taskId)); all.push({ ...d, id: taskId, pn, status: 'pending', at: now() }); LS.set('late', all); },
  async listMyLate(pn) { return LS.get('late', []).filter((x) => x.pn === pn); },
  async listAllLate() { return LS.get('late', []); },
  async decideLate(pn, taskId, status, extra = {}) { const all = LS.get('late', []); const i = all.findIndex((x) => x.pn === pn && x.id === taskId); const d = { ...(i >= 0 ? all[i] : { id: taskId, pn, at: now() }), ...extra, status, decidedAt: now() }; if (i >= 0) all[i] = d; else all.push(d); LS.set('late', all); },
  async startFeedback(pn, f, at) { const all = LS.get('feedback', []); const id = uid(); all.push({ ...f, id, pn, createdAt: at }); LS.set('feedback', all); return id; },
  async addFeedback(pn, f) { const all = LS.get('feedback', []); const id = uid(); all.push({ ...f, id, pn, createdAt: now() }); LS.set('feedback', all); return id; },
  async listMyFeedback(pn) { return LS.get('feedback', []).filter((x) => x.pn === pn); },
  async listAllFeedback() { return LS.get('feedback', []); },
  watchAllFeedback(cb) { let last = ''; const f = () => { const v = localStorage.fp_feedback || ''; if (v !== last) { last = v; cb(LS.get('feedback', [])); } }; const id = setInterval(f, 3000); return () => clearInterval(id); },
  async updateFeedback(pn, id, patch) { const all = LS.get('feedback', []); const i = all.findIndex((x) => x.id === id && x.pn === pn); if (i >= 0) { all[i] = { ...all[i], ...patch }; LS.set('feedback', all); } },
  async deleteFeedback(pn, id) { LS.set('feedback', LS.get('feedback', []).filter((x) => !(x.id === id && x.pn === pn))); },
  // محادثة الملاحظة: رسائل متتابعة بين الطالب والمعلم
  async listFbMsgs(pn, fid) { return LS.get('fbmsgs', []).filter((m) => m.pn === pn && m.fid === fid).sort((a, b) => a.at.localeCompare(b.at)); },
  async addFbMsg(pn, fid, m, thread) { const id = uid(), at = now(), all = LS.get('fbmsgs', []); all.push({ ...m, id, pn, fid, at }); LS.set('fbmsgs', all); await this.updateFeedback(pn, fid, { ...thread, lastAt: at, lastFrom: m.from, lastText: m.text ? m.text.slice(0, 120) : m.voice ? '🎙️ رسالة صوتية' : '📷 صورة' }); return { id, at }; },
  watchFbThread(pn, fid, cb) { let last = ''; const f = async () => { const t = LS.get('feedback', []).find((x) => x.pn === pn && x.id === fid) || null, ms = await this.listFbMsgs(pn, fid), v = JSON.stringify([t, ms.length]); if (v !== last) { last = v; cb(t, ms); } }; f(); const id = setInterval(f, 2000); return () => clearInterval(id); },
  async getQuickReplies() { return LS.get('fbquick', null); },
  async saveQuickReplies(L) { LS.set('fbquick', L); },
  // شكاوى التعرف على الكلام
  async addSpeechIssue(pn, f) { const all = LS.get('speechIssues', []); const id = uid(); all.push({ ...f, id, pn, createdAt: now() }); LS.set('speechIssues', all); return id; },
  async listMySpeechIssues(pn) { return LS.get('speechIssues', []).filter((x) => x.pn === pn); },
  async listAllSpeechIssues() { return LS.get('speechIssues', []); },
  async updateSpeechIssue(pn, id, patch) { const all = LS.get('speechIssues', []); const i = all.findIndex((x) => x.id === id && x.pn === pn); if (i >= 0) { all[i] = { ...all[i], ...patch }; LS.set('speechIssues', all); } },
  async deleteSpeechIssue(pn, id) { LS.set('speechIssues', LS.get('speechIssues', []).filter((x) => !(x.id === id && x.pn === pn))); },
  async getModel() { return LS.get('model', null); },
  async setModel(m) { LS.set('model', m); },
  // لوحة الشرف
  async getBoard() { return LS.get('board', null); },
  watchBoard(cb) { let last = ''; const f = () => { const v = localStorage.fp_board || ''; if (v !== last) { last = v; cb(LS.get('board', null)); } }; f(); const id = setInterval(f, 3000); return () => clearInterval(id); },
  watchMyRank(me, cb) { let last = ''; const f = () => { const r = LS.get('roster', {})[me.id]; const v = JSON.stringify(r?.rank || null); if (v !== last) { last = v; cb(r ? { ...(r.rank || {}), _badges: r.badges || [] } : null); } }; f(); const id = setInterval(f, 3000); return () => clearInterval(id); },
  async getAiUsage() { return LS.get('aiUsage', null); },
  // التنبيهات داخل الموقع (محلياً: في هذا المتصفح فقط، والإشعارات على الجوال تحتاج النسخة السحابية)
  async addNotif(n) { const all = LS.get('notifs', []); const id = uid(); all.push({ id, createdAt: now(), ...n }); LS.set('notifs', all.slice(-200)); return id; },
  async addStudentNotif(pn, n) { return this.addNotif({ ...n, classId: 'stu:' + pn, studentId: pn }); },
  // 🗑️ التنبيهات التي حذفها الطالب من قائمته: { ids: [...], before: iso } (تُخفى عنده فقط)
  async getNotifHide(pn) { return LS.get('notifHide_' + pn, null); },
  async setNotifHide(pn, v) { LS.set('notifHide_' + pn, v); },
  async listNotifs(classId, pn) { const from = Date.now() - NOTIF_DAYS * 864e5; return LS.get('notifs', []).filter((n) => (n.classId === 'all' || n.classId === classId || (pn && n.classId === 'stu:' + pn) || classId === '*') && new Date(n.createdAt).getTime() > from); },
  watchNotifs(classId, cb, pn) { this.listNotifs(classId, pn).then(cb); const h = (e) => { if (e.key === 'fp_notifs') this.listNotifs(classId, pn).then(cb); }; addEventListener('storage', h); return () => removeEventListener('storage', h); },
  async cleanupNotifs() { const from = Date.now() - NOTIF_DAYS * 864e5; LS.set('notifs', LS.get('notifs', []).filter((n) => new Date(n.createdAt).getTime() > from)); },
  // الإعلانات (محلياً تُنشر من المتصفح نفسه، ولا إشعارات جوال)
  async saveAnnouncement(a) { const all = LS.get('anns', []); const id = a.id || uid(); const i = all.findIndex((x) => x.id === id); const doc = { ...(i >= 0 ? all[i] : { createdAt: now() }), ...a, id }; if (i >= 0) all[i] = doc; else all.push(doc); LS.set('anns', all); return id; },
  async listAnnouncements() { return LS.get('anns', []); },
  async publishAnnouncementLocal(id) {
    const all = LS.get('anns', []); const a = all.find((x) => x.id === id); if (!a || a.status === 'sent') return;
    const n = { type: 'ann', annId: id, title: '📢 ' + (a.title || 'إعلان من معلمك'), body: a.body, hasImage: !!a.hasImage, imgN: a.imgN || (a.hasImage ? 1 : 0), hasVoice: !!a.hasVoice, voiceSec: a.voiceSec || 0, act: a.act || null, poll: a.poll || null, popup: !!a.popup, link: './#/student/ann/' + id, tag: 'ann-' + id };
    const t = a.target || { type: 'all' };
    if (t.type === 'student') await this.addNotif({ ...n, classId: 'stu:' + t.studentId, studentId: t.studentId });
    else for (const cid of t.type === 'classes' ? t.classIds : ['all']) await this.addNotif({ ...n, classId: cid });
    a.status = 'sent'; a.sentAt = now(); LS.set('anns', all);
  },
  async deleteAnnouncement(a) { LS.set('anns', LS.get('anns', []).filter((x) => x.id !== a.id)); LS.set('notifs', LS.get('notifs', []).filter((n) => n.annId !== a.id)); await this.deleteAnnImage(a.id); for (let i = 1; i < (a.imgN || 0); i++) await this.deleteAnnImage(`${a.id}__${i}`); await this.deleteAnnImage(`${a.id}__voice`); },
  async voteAnn(aid, pn, o) { const v = LS.get('annVotes', {}); (v[aid] = v[aid] || {})[pn] = { o, at: now() }; LS.set('annVotes', v); },
  async getMyVote(aid, pn) { return LS.get('annVotes', {})[aid]?.[pn]?.o ?? null; },
  async listAnnVotes(aid) { return Object.entries(LS.get('annVotes', {})[aid] || {}).map(([pn, x]) => ({ pn, ...x })); },
  // صور الإعلانات (محلياً في هذا المتصفح)
  async saveAnnImage(aid, img) { const all = LS.get('annImgs', {}); all[aid] = { ...img, createdAt: now() }; LS.set('annImgs', all); },
  async getAnnImage(aid) { return LS.get('annImgs', {})[aid] || null; },
  async deleteAnnImage(aid) { const all = LS.get('annImgs', {}); delete all[aid]; LS.set('annImgs', all); },
  async cleanupAnnImages() { const all = LS.get('annImgs', {}); const t = now(); Object.keys(all).forEach((k) => { if ((all[k].exp || '') < t) delete all[k]; }); LS.set('annImgs', all); },
  async markAnnRead(aid, pn) { const r = LS.get('annReads', {}); (r[aid] = r[aid] || {})[pn] = now(); LS.set('annReads', r); },
  async listAnnReads(aid) { return Object.keys(LS.get('annReads', {})[aid] || {}); },
  async getCronStatus() { return null; },
  async getErrorCatalog() { return LS.get('errCatalog', null); },
  async saveErrorCatalog(c) { LS.set('errCatalog', c); },
  async getMonthResult(ym) { return LS.get('results', {})[ym] || null; },
  async saveMonthResult(ym, r) { const all = LS.get('results', {}); all[ym] = r; LS.set('results', all); },
  async listResults() { return Object.values(LS.get('results', {})); },
  async addStudentNotifId(pn, id, n) { const all = LS.get('notifs', []).filter((x) => !(x.id === id && x.studentId === pn)); all.push({ id, createdAt: now(), ...n, classId: 'stu:' + pn, studentId: pn }); LS.set('notifs', all.slice(-400)); return id; },
  async getNotifySettings() { return LS.get('notifySettings', {}); },
  async getAttention() { return LS.get('attention', {}); },
  async saveAttention(pn, v) { const a = LS.get('attention', {}); a[pn] = v; LS.set('attention', a); },
  async setNotifySettings(v) { LS.set('notifySettings', { ...LS.get('notifySettings', {}), ...v }); },
  async pushToken() { return null; },
  async savePushToken() {},
  async deletePushToken() {},
  async listPushTokens() { return []; },
  async setPushMute() {},
  async setBoard(b) { LS.set('board', b); },
  async saveRanks(ranks) { const r = LS.get('roster', {}); Object.entries(ranks).forEach(([id, v]) => { if (r[id]) r[id].rank = v; }); LS.set('roster', r); },
  async getMyRank(me) { const r = LS.get('roster', {})[me.id]; return r ? { ...(r.rank || {}), _badges: r.badges || [], _rw: { wallet: r.wallet || {}, owned: r.owned || [], ach: r.ach || {}, look: r.look || null } } : null; },
  // المكافآت: المتجر، وزينة الأسماء، ومحفظة الطالب، وصوت الأسبوع
  async getShop() { return LS.get('shop', null); },
  async getCertCfg() { return LS.get('certCfg', null); },
  async getPrizeCfg() { return LS.get('prizeCfg', null); },
  async setPrizeCfg(c) { LS.set('prizeCfg', c); },
  async setCertCfg(c) { LS.set('certCfg', c); },
  async getCertOrd() { return LS.get('certOrd', null); },
  async getHeroReg() { return LS.get('heroReg', null); },
  // 🏰 أرض المقرأة ووقف المصاحف
  async getQasrCfg() { return LS.get('qasrCfg', null); },
  async getCarCfg() { return LS.get('carCfg', null); },
  async getCarVoice() { return LS.get('carVoice', null); },
  async setCarVoice(v) { LS.set('carVoice', v ? { ...v, at: now() } : null); },
  async setCarCfg(c) { LS.set('carCfg', { ...c, at: now() }); },
  // 📁 ملفات المقرأة: يرفعها المعلم ويحمّلها الطلاب
  async addFile(meta, blob, onProg) { const m = LS.get('files', {}), id = uid(); m[id] = { ...meta, at: now(), parts: 1, b64: await blobToB64(blob) }; LS.set('files', m); onProg?.(1, 1); return id; },
  async listFiles() { return Object.entries(LS.get('files', {})).map(([id, v]) => { const { b64, ...r } = v; return { id, ...r }; }); },
  async getFileData(id, onProg) { const v = LS.get('files', {})[id]; onProg?.(1, 1); return v ? { b64: v.b64, mime: v.mime } : null; },
  async updateFile(id, patch) { const m = LS.get('files', {}); if (m[id]) { m[id] = { ...m[id], ...patch }; LS.set('files', m); } },
  async delFile(id) { const m = LS.get('files', {}); delete m[id]; LS.set('files', m); },
  // 🎯 الأهداف الشخصية و🤝 رفيق الحفظ
  async getGoalsCfg() { return LS.get('goalsCfg', null); },
  async setGoalsCfg(c) { LS.set('goalsCfg', { ...c, at: now() }); },
  async getBuddyCfg() { return LS.get('buddyCfg', null); },
  async setBuddyCfg(c) { LS.set('buddyCfg', { ...c, at: now() }); },
  async addGoal(g) { const m = LS.get('goals', {}), id = uid(); m[id] = { ...g, uid: 'u' + g.pn, at: now() }; LS.set('goals', m); return id; },
  async saveGoal(id, patch) { const m = LS.get('goals', {}); if (m[id]) { m[id] = { ...m[id], ...patch }; LS.set('goals', m); } },
  async listGoals() { return Object.entries(LS.get('goals', {})).map(([id, v]) => ({ id, ...v })); },
  async listMyGoals(pn) { return (await this.listGoals()).filter((g) => g.pn === pn); },
  async getBuddies() { return LS.get('buddies', null); },
  async setBuddies(v) { LS.set('buddies', { ...v, at: now() }); },
  async setBuddyProg(wk, pn, v) { const m = LS.get('buddyProg', {}); m[wk + '_' + pn] = { ...v, pn, wk, at: now() }; LS.set('buddyProg', m); },
  async getBuddyProg(wk, pn) { return LS.get('buddyProg', {})[wk + '_' + pn] || null; },
  async listBuddyProg(wk) { return Object.values(LS.get('buddyProg', {})).filter((x) => x.wk === wk); },
  // 🕌 المحراب: من يراه، وترشيحات الطلاب لصوت الأسبوع
  async getMihrabCfg() { return LS.get('mihrabCfg', null); },
  // 🎓 اختبرني
  async getExamCfg() { return LS.get('examCfg', null); },
  async getRankCfg() { return LS.get('rankCfg', null); },
  async getLockCfg() { return LS.get('lockCfg', null); },
  async getAdhanMeta() { return LS.get('adhanMeta', null); },
  // ⚔️ مبارزة الدروس الحية (محلياً: localStorage مشترك بين نوافذ المتصفح، ومراقبة بالاستطلاع)
  async setPlayOn(pn, v) { const m = LS.get('playOn', {}); m[pn] = { ...v, at: now() }; LS.set('playOn', m); },
  async listPlayOn(since) { return Object.entries(LS.get('playOn', {})).filter(([, v]) => (v.at || '') >= since).map(([pn, v]) => ({ pn, ...v })); },
  async addDuel(x) { const m = LS.get('duels', {}), id = uid(); m[id] = { ...x, ua: 'u' + x.a.pn, ub: 'u' + x.b.pn, at: now() }; LS.set('duels', m); return id; },
  async saveDuel(id, patch) { const m = LS.get('duels', {}); if (!m[id]) return; const o = m[id]; Object.entries(patch).forEach(([k, v]) => { if (k.includes('.')) { const [a, b] = k.split('.'); o[a] = { ...(o[a] || {}), [b]: v }; } else o[k] = v; }); LS.set('duels', m); },
  watchDuel(id, cb) { let last = ''; const f = () => { const v = LS.get('duels', {})[id]; const j = JSON.stringify(v || null); if (j !== last) { last = j; cb(v ? { id, ...v } : null); } }; f(); const t = setInterval(f, 250); return () => clearInterval(t); },
  watchDuelInvites(pn, cb) { let last = ''; const f = () => { const L = Object.entries(LS.get('duels', {})).filter(([, v]) => v.b?.pn === pn && v.status === 'invite').map(([id, v]) => ({ id, ...v })); const j = JSON.stringify(L.map((x) => x.id)); if (j !== last) { last = j; cb(L); } }; f(); const t = setInterval(f, 700); return () => clearInterval(t); },
  async listDuels() { return Object.entries(LS.get('duels', {})).map(([id, v]) => ({ id, ...v })); },
  async delDuel(id) { const m = LS.get('duels', {}); delete m[id]; LS.set('duels', m); },
  async setAdhan(blob) { if (!blob) { LS.set('adhanMeta', null); LS.set('adhanB64', null); return; } const b64 = await blobToB64(blob); LS.set('adhanB64', b64); LS.set('adhanMeta', { parts: 1, type: blob.type, at: now(), kb: Math.round(blob.size / 1024) }); },
  async getAdhan() { const m = LS.get('adhanMeta', null), b = LS.get('adhanB64', null); return m && b ? { b64: b, type: m.type } : null; },
  async setLockCfg(c) { LS.set('lockCfg', { ...c, at: now() }); },
  async getLockImg() { return LS.get('lockImg', null); },
  async setLockImg(x) { LS.set('lockImg', x); },
  async setRankCfg(c) { LS.set('rankCfg', { ...c, at: now() }); },
  async setExamCfg(c) { LS.set('examCfg', { ...c, at: now() }); },
  async getManhajCfg() { return LS.get('manhajCfg', null); },
  async setManhajCfg(c) { LS.set('manhajCfg', { ...c, at: now() }); },
  async addManhaj(x) { const m = LS.get('manhaj', {}), id = uid(); m[id] = { ...x, uid: 'u' + x.pn, at: now() }; LS.set('manhaj', m); return id; },
  async saveManhaj(id, patch) { const m = LS.get('manhaj', {}); if (m[id]) { m[id] = { ...m[id], ...patch }; LS.set('manhaj', m); } },
  async listManhaj() { return Object.entries(LS.get('manhaj', {})).map(([id, v]) => ({ id, ...v })); },
  async listMyManhaj(pn) { return Object.entries(LS.get('manhaj', {})).filter(([, v]) => v.pn === pn).map(([id, v]) => ({ id, ...v })); },
  async addExam(x) { const m = LS.get('exams', {}), id = uid(); m[id] = { ...x, uid: 'u' + x.pn, at: now() }; LS.set('exams', m); return id; },
  async saveExam(id, patch) { const m = LS.get('exams', {}); if (m[id]) { m[id] = { ...m[id], ...patch }; LS.set('exams', m); } },
  async listExams() { return Object.entries(LS.get('exams', {})).map(([id, v]) => ({ id, ...v })); },
  async listMyExams(pn) { return Object.entries(LS.get('exams', {})).filter(([, v]) => v.pn === pn).map(([id, v]) => ({ id, ...v })); },
  async delExam(id) { const m = LS.get('exams', {}); delete m[id]; LS.set('exams', m); LS.set('examAudio_' + id, null); },
  async saveExamAudio(id, i, blob) { const m = LS.get('examAudio_' + id, {}) || {}; m[i] = { b64: await blobToB64(blob), mime: blob.type }; try { LS.set('examAudio_' + id, m); } catch {} return { parts: 1, mime: blob.type }; },
  async getExamAudio(id, i) { return (LS.get('examAudio_' + id, {}) || {})[i] || null; },
  async setMihrabCfg(c) { LS.set('mihrabCfg', { ...c, at: now() }); },
  async addVoiceNom(meta, blob) { const m = LS.get('voiceNoms', {}), id = uid(); m[id] = { ...meta, uid: 'u' + meta.pn, at: now(), b64: await blobToB64(blob), mime: blob.type }; LS.set('voiceNoms', m); return id; },
  async listVoiceNoms() { return Object.entries(LS.get('voiceNoms', {})).map(([id, v]) => { const { b64, ...r } = v; return { id, ...r }; }); },
  async listMyVoiceNoms(pn) { return (await this.listVoiceNoms()).filter((x) => x.pn === pn); },
  async getVoiceNomAudio(id) { const v = LS.get('voiceNoms', {})[id]; return v ? { b64: v.b64, mime: v.mime } : null; },
  async delVoiceNom(id) { const m = LS.get('voiceNoms', {}); delete m[id]; LS.set('voiceNoms', m); },
  async setQasrCfg(c) { LS.set('qasrCfg', c); },
  async listPlots() { return Object.entries(LS.get('plots', {})).map(([id, v]) => ({ id, ...v })); },
  myUid() { const s = LS.get('session', null); return s?.student ? 'u' + s.student.id : ''; },
  async claimPlot(id, v, pn, spent) { const m = LS.get('plots', {}); if (m[id]) throw Object.assign(new Error('taken'), { code: 'already-exists' }); m[id] = { ...v, uid: 'u' + pn }; LS.set('plots', m); this._spend(pn, spent); },
  async savePlot(id, patch, pn, spent) { const m = LS.get('plots', {}); m[id] = { ...(m[id] || {}), ...patch }; LS.set('plots', m); if (pn) this._spend(pn, spent); },
  async likePlot(id, uidKey) { const m = LS.get('plots', {}); if (m[id]) { m[id].likes = { ...(m[id].likes || {}), [uidKey]: true }; LS.set('plots', m); } },
  async delPlot(id) { const m = LS.get('plots', {}); delete m[id]; LS.set('plots', m); },
  // 🎉 دعابات الخريطة واحتفالاتها (mapfx)، وزيارات القصور وسجل زوارها
  async sendFx(v, pn, spent) { const m = LS.get('mapfx', {}), id = uid(); m[id] = { ...v, uid: 'u' + (v.from || 'teacher') }; LS.set('mapfx', m); if (pn) this._spend(pn, spent); return id; },
  async listFxSince(iso) { return Object.entries(LS.get('mapfx', {})).map(([id, v]) => ({ id, ...v })).filter((x) => x.at >= iso); },
  async listFxBy(k, pn) { return Object.entries(LS.get('mapfx', {})).map(([id, v]) => ({ id, ...v })).filter((x) => x[k] === pn); },
  async delFx(id) { const m = LS.get('mapfx', {}); delete m[id]; LS.set('mapfx', m); },
  async plotMark(id, field, uidKey, val) { const m = LS.get('plots', {}); if (m[id]) { m[id][field] = { ...(m[id][field] || {}), [uidKey]: val }; LS.set('plots', m); } },
  _spend(pn, spent) { const r = LS.get('roster', {}); if (r[pn] && spent != null) { r[pn].wallet = { ...(r[pn].wallet || {}), spent }; LS.set('roster', r); } },
  async getWaqf() { return LS.get('waqf', null); },
  async setWaqf(c) { LS.set('waqf', c); },
  async getWaqfDon() { return LS.get('waqfDon', {}); },
  async resetWaqfDon(id) { LS.set('waqfDon', { _id: id }); },
  async donateWaqf(pn, entry, spent) { const m = LS.get('waqfDon', {}); m['u' + pn] = entry; LS.set('waqfDon', m); this._spend(pn, spent); },
  async listWaqfArchive() { return LS.get('waqfArch', []); },
  async archiveWaqf(w) { LS.set('waqfArch', [w, ...LS.get('waqfArch', []).filter((x) => x.id !== w.id)]); },
  async setHeroReg(c) { LS.set('heroReg', c); },
  async patchHeroReg(p) { LS.set('heroReg', { ...(LS.get('heroReg', null) || {}), ...p }); },
  async claimHeroReg(id, by) { const r = LS.get('heroReg', null); if (!r || r.id !== id || r.status !== 'open') return false; LS.set('heroReg', { ...r, status: 'drawing', drawAt: now(), drawBy: by }); return true; },
  async getHeroRegs() { return LS.get('heroRegs', {}); },
  async resetHeroRegs(id) { LS.set('heroRegs', { _id: id }); },
  async setMyHeroReg(pn, v) { const m = LS.get('heroRegs', {}); if (v) m['u' + pn] = v; else delete m['u' + pn]; LS.set('heroRegs', m); },
  async setHeroRegKey(k, v) { const m = LS.get('heroRegs', {}); if (v) m[k] = v; else delete m[k]; LS.set('heroRegs', m); },
  async setCertOrd(c) { LS.set('certOrd', c); },
  async setShop(x) { LS.set('shop', x); },
  async getLooks() { return LS.get('looks', {}); },
  async setMyLook(pn, look) { const m = LS.get('looks', {}); m['u' + pn] = { ...(look || {}), pn }; LS.set('looks', m); },
  async saveRewards(pn, patch) { const r = LS.get('roster', {}); r[pn] = { ...(r[pn] || {}), ...patch }; LS.set('roster', r); },
  async grantItem(pn, id) { const r = LS.get('roster', {}); if (r[pn]) { r[pn].owned = [...new Set([...(r[pn].owned || []), id])]; LS.set('roster', r); } },
  async setDisc(pn, d) { const r = LS.get('roster', {}); if (r[pn]) { r[pn].wallet = { ...(r[pn].wallet || {}), disc: d }; LS.set('roster', r); } },
  async grantCoins(pn, n) { const r = LS.get('roster', {}); if (r[pn]) { r[pn].wallet = { ...(r[pn].wallet || {}), bonus: (r[pn].wallet?.bonus || 0) + n }; LS.set('roster', r); } },
  async getVoice() { return LS.get('voice', null); },
  // موعد العد التنازلي لإعلان الفائزين (يحدده المعلم، وإلا فبداية الشهر)
  async getCountdown() { return LS.get('countdown', null); },
  async setCountdown(x) { LS.set('countdown', x); },
  async setVoice(v) { LS.set('voice', v); const a = LS.get('voices', []); LS.set('voices', [...a.filter((x) => x.id !== v.id), v]); },
  async listVoices() { return LS.get('voices', []); },
  // نقاط شرف يمنحها المعلم (تُحسب في لوحة الشرف)
  async listGrants() { return LS.get('grants', []); },
  async addGrants(L) { const all = LS.get('grants', []), out = L.map((g) => ({ ...g, id: uid() })); LS.set('grants', [...all, ...out]); return out; },
  async deleteGrant(id) { LS.set('grants', LS.get('grants', []).filter((g) => g.id !== id)); },
  async archiveVoice(v) { const a = LS.get('voices', []); LS.set('voices', [...a.filter((x) => x.id !== v.id), v]); },
  async likeVoice(pn) { const v = LS.get('voice', null); if (v) { v.likes = { ...(v.likes || {}), ['u' + pn]: true }; LS.set('voice', v); } },
  async saveVoiceAudio(id, blob) { const m = LS.get('vaudio', {}); m[id] = { b64: await blobToB64(blob), mime: blob.type }; try { LS.set('vaudio', m); } catch {} return true; },
  async getVoiceAudio(id) { return LS.get('vaudio', {})[id] || null; },
  // الحضور (متصل الآن) ودقائق الاستخدام في كل ساعة
  async beat(pn, x) { const m = LS.get('presence', {}); m[pn] = { ...(m[pn] || {}), ...x, pn, t: Date.now(), off: 0 }; LS.set('presence', m); },
  async beatOff(pn) { const m = LS.get('presence', {}); if (m[pn]) { m[pn].t = Date.now() - 6e5; m[pn].off = Date.now(); LS.set('presence', m); } },
  watchPresence(cb) { const f = () => cb(Object.values(LS.get('presence', {}))); f(); const id = setInterval(f, 15000); const h = (e) => { if (e.key === 'fp_presence') f(); }; addEventListener('storage', h); return () => { clearInterval(id); removeEventListener('storage', h); }; },
  async onlineCount() { const t = Date.now() - 150e3; return Object.values(LS.get('presence', {})).filter((x) => x.t > t).length; },
  async addUsage(pn, cls, add) { const m = LS.get('usage', {}); const u = (m[pn] = m[pn] || { pn, cls, d: {} }); u.cls = cls; Object.entries(add).forEach(([day, hs]) => { u.d[day] = u.d[day] || {}; Object.entries(hs).forEach(([h, n]) => (u.d[day][h] = (u.d[day][h] || 0) + n)); }); LS.set('usage', m); },
  async listUsage() { return Object.values(LS.get('usage', {})); },
};

/** معرّف ثابت لمستند الجهاز من رمز الإشعار (الرمز طويل وفيه رموز لا تصلح معرّفاً) */
async function tokenId(token) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(h)].slice(0, 20).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ---------------- النسخة السحابية ---------------- */
async function makeCloud() {
  const base = `https://www.gstatic.com/firebasejs/${FB_VER}`;
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-firestore.js`),
    import(`${base}/firebase-auth.js`),
  ]);
  const app = initializeApp(FIREBASE.config);
  const db = FIREBASE.databaseId ? fs.getFirestore(app, FIREBASE.databaseId) : fs.getFirestore(app);
  const auth = au.getAuth(app);
  const { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collectionGroup, onSnapshot, query, limit, where, increment } = fs;
  const list = async (path) => (await getDocs(collection(db, path))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const ready = new Promise((res) => { const u = au.onAuthStateChanged(auth, () => { u(); res(); }); });
  let creator = null;

  async function ensureAnon() {
    await ready;
    // الزائر يحتاج دخولاً مجهولاً لقراءة الصفوف؛ قد يتعثر أحياناً (شبكة ضعيفة)، فنعيد المحاولة
    for (let i = 0; i < 3 && !auth.currentUser; i++) {
      try { await au.signInAnonymously(auth); } catch (e) { console.warn('anon auth', e.code); await new Promise((r) => setTimeout(r, 600 * (i + 1))); }
    }
  }
  // شاشة الدخول (الصفوف وأسماء الطلاب) مقروءة للجميع، فلا تحتاج دخولاً مجهولاً يستهلك حد إنشاء الحسابات.
  // إن لم تُنشر القواعد الجديدة بعد، نرجع إلى الدخول المجهول.
  async function open(fn) {
    await ready;
    try { return await fn(); } catch (e) {
      if (e?.code !== 'permission-denied' && e?.code !== 'unauthenticated') throw e;
      return authed(fn);
    }
  }
  // عند رفض الصلاحية (جلسة قديمة انتهت أو لم يكتمل الدخول بعد): نجدد الجلسة ثم نعيد الطلب مرة واحدة
  async function authed(fn) {
    await ensureAnon();
    try { return await fn(); } catch (e) {
      if (e?.code !== 'permission-denied' && e?.code !== 'unauthenticated') throw e;
      try { if (auth.currentUser) await auth.currentUser.getIdToken(true); } catch { try { await au.signOut(auth); } catch {} }
      if (!auth.currentUser) await ensureAnon();
      await new Promise((r) => setTimeout(r, 400));
      return fn();
    }
  }

  const delAudioDocs = async (pn, id) => { const ds = (await getDocs(collection(db, 'roster', pn, 'subs', id, 'audio'))).docs; for (const d of ds) await deleteDoc(d.ref); };
  return {
    mode: 'cloud',
    async init() { await ready; },
    async teacherState() { return { hasPassword: true, cloud: true }; },
    async teacherSignIn(email, password) {
      try {
        const cred = await au.signInWithEmailAndPassword(auth, email.trim(), password);
        const t = await getDoc(doc(db, 'teachers', cred.user.uid)).catch(() => null);
        if (t && !t.exists()) {
          const err = new Error('تم تسجيل الدخول، لكن هذا الحساب غير مضاف كمعلم بعد.');
          err.uid = cred.user.uid;
          throw err;
        }
        return { name: t?.data()?.name || cred.user.email };
      } catch (e) {
        if (e.uid) throw e;
        const map = {
          'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة.',
          'auth/wrong-password': 'كلمة المرور غير صحيحة.',
          'auth/user-not-found': 'لا يوجد حساب بهذا البريد.',
          'auth/operation-not-allowed': 'فعّل تسجيل الدخول بالبريد وكلمة المرور في Firebase Authentication.',
          'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
        };
        throw new Error(map[e.code] || 'تعذر تسجيل الدخول: ' + (e.code || e.message));
      }
    },
    async signOut() { try { await au.signOut(auth); } catch {} },
    async idToken() { await ensureAnon(); return auth.currentUser ? auth.currentUser.getIdToken() : null; },

    /* ---- حسابات الطلاب: لكل طالب حساب في Firebase Authentication (كلمة السر لا تُحفظ في قاعدة البيانات) ---- */
    async listDirectory(classId) {
      const d = await open(() => getDoc(doc(db, 'directory', classId)));
      return d.exists() ? (d.data().students || []).map(({ id, name, email }) => ({ id, name, hasAccount: !!email })).sort(byName) : [];
    },
    async studentSignIn(classId, id, password) {
      const d = await open(() => getDoc(doc(db, 'directory', classId)));
      const entry = d.exists() ? (d.data().students || []).find((x) => x.id === id) : null;
      if (!entry) throw new Error('لم نجد هذا الطالب في الصف المختار.');
      if (!entry.email) throw new Error('لم يُنشأ حساب لهذا الطالب بعد. راجع معلمك.');
      try {
        await au.signInWithEmailAndPassword(auth, entry.email, String(password).trim());
      } catch (e) {
        const map = {
          'auth/invalid-credential': 'كلمة السر غير صحيحة.',
          'auth/wrong-password': 'كلمة السر غير صحيحة.',
          'auth/user-not-found': 'حساب هذا الطالب غير موجود. راجع معلمك.',
          'auth/too-many-requests': 'محاولات كثيرة خاطئة. انتظر دقائق ثم أعد المحاولة.',
          'auth/network-request-failed': 'تحقق من اتصال الإنترنت.',
        };
        throw new Error(map[e.code] || 'تعذر الدخول: ' + (e.code || e.message));
      }
      const r = await getDoc(doc(db, 'roster', id));
      return { id, ...r.data() };
    },
    async isStudentAuthed(student) {
      await ready;
      const u = auth.currentUser;
      return !!(u && !u.isAnonymous && student?.uid && u.uid === student.uid);
    },
    async changePassword(student, current, next) {
      const u = auth.currentUser;
      if (!u || u.isAnonymous) throw new Error('انتهت جلسة الدخول. ادخل من جديد.');
      try {
        await au.reauthenticateWithCredential(u, au.EmailAuthProvider.credential(u.email, current));
      } catch (e) {
        throw new Error(e.code === 'auth/too-many-requests' ? 'محاولات كثيرة. انتظر قليلاً.' : 'كلمة السر الحالية غير صحيحة.');
      }
      try { await au.updatePassword(u, next); }
      catch (e) { throw new Error(e.code === 'auth/weak-password' ? 'كلمة السر الجديدة ضعيفة: ٦ خانات على الأقل.' : 'تعذر تغيير كلمة السر: ' + (e.code || e.message)); }
      await updateDoc(doc(db, 'roster', student.id), { pwChanged: true, pwChangedAt: now() }).catch(() => {});
    },
    /** المعلم ينشئ حسابات الطلاب دون أن يخرج من حسابه (تطبيق Firebase ثانٍ في الذاكرة) */
    async createAccounts(list, onProgress = () => {}) {
      if (!creator) {
        const app2 = initializeApp(FIREBASE.config, 'account-creator');
        creator = au.initializeAuth(app2, { persistence: au.inMemoryPersistence });
      }
      const created = [], failed = [];
      for (let k = 0; k < list.length; k++) {
        const s = list[k];
        const password = genPassword();
        const email = `s${randHex(12)}@students.fateh-maqraa.app`;
        try {
          const cred = await au.createUserWithEmailAndPassword(creator, email, password);
          const b = writeBatch(db);
          b.set(doc(db, 'roster', s.id), { uid: cred.user.uid, email, pwChanged: false, accountAt: now() }, { merge: true });
          b.set(doc(db, 'cards', s.id), { password, email, name: s.name, classId: s.classId, at: now() });
          await b.commit();
          await au.signOut(creator).catch(() => {});
          created.push({ id: s.id, password });
        } catch (e) {
          const msg = e.code === 'auth/too-many-requests' || e.code === 'auth/quota-exceeded'
            ? 'وصلت Firebase إلى حد إنشاء الحسابات المؤقت. أكمل الباقين بعد ساعة.'
            : e.code === 'auth/operation-not-allowed' ? 'فعّل Email/Password في Firebase Authentication.' : (e.code || e.message);
          failed.push({ id: s.id, error: msg });
          if (e.code === 'auth/too-many-requests' || e.code === 'auth/quota-exceeded' || e.code === 'auth/operation-not-allowed') {
            list.slice(k + 1).forEach((x) => failed.push({ id: x.id, error: msg }));
            break;
          }
        }
        onProgress(k + 1, list.length);
      }
      return { created, failed };
    },
    async resetPassword(student) {
      const { created, failed } = await this.createAccounts([student]);
      if (!created.length) throw new Error(failed[0]?.error || 'تعذر إنشاء كلمة سر جديدة.');
      return created[0].password;
    },
    async listCards() {
      const out = {};
      (await list('cards')).forEach((c) => { out[c.id] = c; });
      return out;
    },
    /** قائمة أسماء كل صف لشاشة الدخول (بلا أي بيانات سرية) */
    async rebuildDirectory(classIds, students) {
      for (const cid of new Set(classIds)) {
        const arr = students.filter((s) => s.classId === cid).map((s) => ({ id: s.id, name: s.name, email: s.email || null }));
        await setDoc(doc(db, 'directory', cid), { students: arr, at: now() });
      }
    },
    async listClasses() { return open(() => list('classes')); },
    async saveClass(c) { const id = c.id || uid(); await setDoc(doc(db, 'classes', id), { name: c.name, createdAt: c.createdAt || now(), ...('guest' in c ? { guest: !!c.guest } : {}) }, { merge: true }); },
    async deleteClass(id) { await deleteDoc(doc(db, 'classes', id)); },
    async listStudents() { return list('roster'); },
    async saveStudents(arr) {
      for (let i = 0; i < arr.length; i += 400) {
        const b = writeBatch(db);
        arr.slice(i, i + 400).forEach((s) => b.set(doc(db, 'roster', s.id), { name: s.name, classId: s.classId, createdAt: s.createdAt || now() }, { merge: true }));
        await b.commit();
      }
    },
    async deleteStudent(id) { await deleteDoc(doc(db, 'cards', id)).catch(() => {}); await deleteDoc(doc(db, 'roster', id)); },
    async listTasks() { return authed(() => list('tasks')); },
    async saveTask(t) { const id = t.id || uid(); const { id: _, ...rest } = t; await setDoc(doc(db, 'tasks', id), t.id ? rest : { createdAt: now(), ...rest }, { merge: true }); return id; },
    async deleteTask(id) { await deleteDoc(doc(db, 'tasks', id)); },
    async addSubmission(pn, sub, audio, fixedId) {
      await ensureAnon();
      const id = fixedId || uid();
      let audioDoc = null, extra = [];
      if (audio) {
        // التسجيلات الطويلة تُقسم على أجزاء (حد المستند الواحد نحو ميغابايت)
        const b64 = await blobToB64(audio), P = 900000, n = Math.ceil(b64.length / P);
        if (n <= 12) { audioDoc = { b64: b64.slice(0, P), mime: audio.type, ...(n > 1 ? { parts: n } : {}) }; for (let k = 1; k < n; k++) extra.push(b64.slice(k * P, (k + 1) * P)); }
        audioDoc && (audioDoc.total = b64.length);
      }
      try {
        // الصوت أولاً: إن تعذر رفعه لا يُحسب التسليم، فيستطيع الطالب الإرسال مرة أخرى
        if (audioDoc) {
          try { for (let k = 0; k < extra.length; k++) await setDoc(doc(db, 'roster', pn, 'subs', id, 'audio', 'p' + (k + 1)), { b64: extra[k] }).catch((e) => { if (!(fixedId && e.code === 'permission-denied')) throw e; }); /* جزء مرفوع من محاولة سابقة */ await setDoc(doc(db, 'roster', pn, 'subs', id, 'audio', 'main'), audioDoc); }
          catch (e) {
            // الصوت مرفوع من محاولة سابقة انقطعت قبل حفظ التسليم: نكمل الحفظ
            if (!(fixedId && e.code === 'permission-denied')) throw e;
            if ((await getDoc(doc(db, 'roster', pn, 'subs', id))).exists()) throw e;
          }
        }
        await setDoc(doc(db, 'roster', pn, 'subs', id), { ...sub, pn, createdAt: now(), hasAudio: !!audioDoc, audioBytes: audioDoc ? audioDoc.total : 0 });
      } catch (e) {
        if (fixedId && e.code === 'permission-denied') throw new Error(ONCE_MSG);
        throw e;
      }
      return id;
    },
    async logActivity(pn, day, kind, sec) {
      const ref = doc(db, 'roster', pn, 'activity', day);
      const cur = await getDoc(ref).catch(() => null);
      const v = cur?.exists() ? cur.data() : { d: day, practice: 0, tasks: 0, sec: 0 };
      await setDoc(ref, { d: day, practice: (v.practice || 0) + (kind === 'task' ? 0 : 1), tasks: (v.tasks || 0) + (kind === 'task' ? 1 : 0), sec: (v.sec || 0) + Math.round(sec || 0), at: now() });
    },
    async listActivity(pn, fromDay) { await ensureAnon(); return (await getDocs(query(collection(db, 'roster', pn, 'activity'), where('d', '>=', fromDay)))).docs.map((d) => d.data()); },
    async updateOwnAi(pn, id, ai) { await updateDoc(doc(db, 'roster', pn, 'subs', id), { ai }); },
    async addRetake(pn, r) { const id = uid(); await setDoc(doc(db, 'roster', pn, 'retakes', id), { ...r, pn, createdAt: now() }); return id; },
    async listRetakes(pn) { await ensureAnon(); return list(`roster/${pn}/retakes`); },
    async listTourneys() { await ensureAnon(); return list('tourneys'); },
    async saveTourney(x) { const id = x.id || uid(); const { id: _, ...rest } = x; await setDoc(doc(db, 'tourneys', id), rest, { merge: true }); return id; },
    async deleteTourney(id) {
      for (const sub of ['matches', 'live', 'audio']) { const ds = (await getDocs(collection(db, 'tourneys', id, sub))).docs; for (let i = 0; i < ds.length; i += 400) { const b = writeBatch(db); ds.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); } }
      await deleteDoc(doc(db, 'tourneys', id));
    },
    async listMatches(tid) { await ensureAnon(); return list(`tourneys/${tid}/matches`); },
    async saveMatches(tid, L) { for (let i = 0; i < L.length; i += 400) { const b = writeBatch(db); L.slice(i, i + 400).forEach((m) => { const id = m.id || uid(); const { id: _, ...rest } = m; b.set(doc(db, 'tourneys', tid, 'matches', id), rest, { merge: true }); }); await b.commit(); } },
    async updateMatch(tid, mid, patch) { await updateDoc(doc(db, 'tourneys', tid, 'matches', mid), patch); },
    watchMatches(tid, cb) { return onSnapshot(collection(db, 'tourneys', tid, 'matches'), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn('matches', e)); },
    async setLive(tid, mid, side, d) { await setDoc(doc(db, 'tourneys', tid, 'live', mid), { [side]: { ...d, at: now() } }, { merge: true }); },
    async setLiveGo(tid, mid, k, at) { await setDoc(doc(db, 'tourneys', tid, 'live', mid), { go: { [k]: at } }, { merge: true }); },
    async getLive(tid, mid) { const d = await getDoc(doc(db, 'tourneys', tid, 'live', mid)); return d.exists() ? d.data() : {}; },
    // 🟢 حضور المتسابقَين والمعلم في المباراة المباشرة (وثائق منفصلة لا تدخل في عدّاد المشاهدين)
    // 🔮 توقّعات الجمهور للفائز
    async setPick(tid, mid, pn, side) { await setDoc(doc(db, 'tourneys', tid, 'live', `k_${mid}_${pn}`), { pk: mid, pn, side, at: Date.now() }); },
    async getPick(tid, mid, pn) { const d = await getDoc(doc(db, 'tourneys', tid, 'live', `k_${mid}_${pn}`)); return d.exists() ? d.data().side : null; },
    async listPicks(tid, mid) { return (await getDocs(query(collection(db, 'tourneys', tid, 'live'), where('pk', '==', mid)))).docs.map((d) => ({ pn: d.data().pn, side: d.data().side })); },
    async pingHere(tid, mid, who) { await setDoc(doc(db, 'tourneys', tid, 'live', `p_${mid}_${who}`), { pm: mid, who, at: Date.now() }); },
    async getHere(tid, mid) { const o = {}; (await getDocs(query(collection(db, 'tourneys', tid, 'live'), where('pm', '==', mid)))).docs.forEach((d) => { const x = d.data(); o[x.who] = x.at || 0; }); return o; },
    watchLive(tid, mid, cb) { return onSnapshot(doc(db, 'tourneys', tid, 'live', mid), (s) => cb(s.exists() ? s.data() : {}), (e) => console.warn('live', e)); },
    async saveMatchAudio(tid, key, blob) { const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P); if (n > 12) return false; for (let k = 1; k < n; k++) await setDoc(doc(db, 'tourneys', tid, 'audio', key + '_p' + k), { b64: b64.slice(k * P, (k + 1) * P) }); await setDoc(doc(db, 'tourneys', tid, 'audio', key), { b64: b64.slice(0, P), mime: blob.type, parts: n }); return true; },
    async saveChAudio(cid, side, blob) { const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P); if (n > 12) return false; for (let k = 1; k < n; k++) await setDoc(doc(db, 'challenges', cid, 'audio', side + '_p' + k), { b64: b64.slice(k * P, (k + 1) * P) }); await setDoc(doc(db, 'challenges', cid, 'audio', side), { b64: b64.slice(0, P), mime: blob.type, parts: n }); return true; },
    async getChAudio(cid, side) { await ensureAnon(); const d = await getDoc(doc(db, 'challenges', cid, 'audio', side)); if (!d.exists()) return null; const m = d.data(); let b64 = m.b64; for (let k = 1; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'challenges', cid, 'audio', side + '_p' + k)); b64 += p.exists() ? p.data().b64 : ''; } return { ...m, b64 }; },
    // 👀 كل مشاهد له وثيقة صغيرة (لا يكتب الجميع في وثيقة واحدة)
    async pingWatch(tid, mid, pn) { await setDoc(doc(db, 'tourneys', tid, 'live', `w_${mid}_${pn}`), { mid, at: Date.now() }); },
    async countWatch(tid, mid) { await ensureAnon(); const t = Date.now() - 50e3; return (await getDocs(query(collection(db, 'tourneys', tid, 'live'), where('mid', '==', mid)))).docs.filter((d) => (d.data().at || 0) >= t).length; },
    async saveLiveChunk(tid, key, blob) { await setDoc(doc(db, 'tourneys', tid, 'audio', key), { b64: await blobToB64(blob), mime: blob.type || '' }); },
    async getLiveChunk(tid, key) { const d = await getDoc(doc(db, 'tourneys', tid, 'audio', key)); return d.exists() ? d.data() : null; },
    async getMatchAudio(tid, key) { await ensureAnon(); const d = await getDoc(doc(db, 'tourneys', tid, 'audio', key)); if (!d.exists()) return null; const m = d.data(); let b64 = m.b64; for (let k = 1; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'tourneys', tid, 'audio', key + '_p' + k)); b64 += p.exists() ? p.data().b64 : ''; } return { ...m, b64 }; },
    async listSeasons() { await ensureAnon(); return list('seasons'); },
    async saveSeason(x) { const id = x.id || uid(); const { id: _, ...rest } = x; await setDoc(doc(db, 'seasons', id), rest, { merge: true }); return id; },
    async deleteSeason(id) { await deleteDoc(doc(db, 'seasons', id)); },
    async addBadges(map) {
      const L = Object.entries(map);
      for (let i = 0; i < L.length; i += 400) {
        const b = writeBatch(db);
        for (const [pn, badge] of L.slice(i, i + 400)) {
          const cur = (await getDoc(doc(db, 'roster', pn)).catch(() => null))?.data()?.badges || [];
          b.set(doc(db, 'roster', pn), { badges: [...cur.filter((x) => x.id !== badge.id), badge] }, { merge: true });
        }
        await b.commit();
      }
    },
    async listKhatmas() { await ensureAnon(); return list('khatmas'); },
    async saveKhatma(k) { const id = k.id || uid(); const { id: _, ...rest } = k; await setDoc(doc(db, 'khatmas', id), rest, { merge: true }); return id; },
    async deleteKhatma(id) { await deleteDoc(doc(db, 'khatmas', id)); },
    async addKhatmaDone(id, entries, completedAt = null) {
      const patch = {}; Object.entries(entries).forEach(([key, v]) => (patch['done.' + key] = v));
      if (completedAt) patch.completedAt = completedAt;
      await updateDoc(doc(db, 'khatmas', id), patch);
    },
    async createChallenge(c, limit = 3) {
      const id = uid(), day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date()).replace(/-/g, '');
      const cref = doc(db, 'roster', c.a.pn, 'chday', day), cur = await getDoc(cref);
      const n = (cur.exists() ? cur.data().n || 0 : 0) + 1;
      const AR = (x) => String(x).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
      if (n > limit) { const e = new Error(`وصلت إلى ${AR(limit)} تحديات اليوم. عُد غداً!`); e.code = 'daily-limit'; throw e; }
      const b = writeBatch(db); b.set(cref, { n }); b.set(doc(db, 'challenges', id), c);
      try { await b.commit(); } catch (e) { if (e.code === 'permission-denied') { const x = new Error(`لم يُقبل التحدي: إما أنك وصلت إلى ${AR(limit)} تحديات اليوم، أو أن تاريخ جهازك ووقته غير صحيحين، أو أن زميلك لم يعد متاحاً للتحدي من خارج صفه.`); x.code = 'daily-limit'; throw x; } throw e; }
      return id;
    },
    async chToday(pn) { const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date()).replace(/-/g, ''); const d = await getDoc(doc(db, 'roster', pn, 'chday', day)).catch(() => null); return d?.exists() ? d.data().n || 0 : null; },
    async listMyChallenges(pn) { await ensureAnon(); return (await getDocs(query(collection(db, 'challenges'), where('pns', 'array-contains', pn), limit(200)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async listAllChallenges() { return (await getDocs(query(collection(db, 'challenges'), limit(5000)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    watchAllChallenges(cb) { return onSnapshot(query(collection(db, 'challenges'), limit(5000)), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn('challenges watch', e)); },
    async getChallenge(id) { await ensureAnon(); const d = await getDoc(doc(db, 'challenges', id)); return d.exists() ? { id: d.id, ...d.data() } : null; },
    async updateChallenge(id, patch) { await updateDoc(doc(db, 'challenges', id), patch); },
    /** نقاط «الهمة العالية»: مستند يومي لكل طالب roster/{pn}/himma/{day} */
    async logHimma(pn, day, x) { await setDoc(doc(db, 'roster', pn, 'himma', day), { d: day, hp: increment(x.pts || 0), ha: increment(x.ayat || 0), hm: increment(x.mins || 0), ...(x.secs ? { hs: increment(x.secs) } : {}), at: now() }, { merge: true }); },
    async getMyHimma(pn, day) { const d = await getDoc(doc(db, 'roster', pn, 'himma', day)); return d.exists() ? d.data() : null; },
    watchMyHimmaAll(pn, cb) { return onSnapshot(collection(db, 'roster', pn, 'himma'), (s) => cb(s.docs.map((d) => ({ pn, ...d.data() }))), (e) => console.warn('my himma', e)); },
    async listAllHimma() { await ensureAnon(); return (await getDocs(collectionGroup(db, 'himma'))).docs.map((d) => ({ pn: d.ref.parent.parent.id, ...d.data() })); },
    // نقاط الهمّة لكل الطلاب لحظة بلحظة (للمعلم): يُعاد حساب اللوحة فور تدرّب أي طالب
    watchAllHimma(cb) { return onSnapshot(collectionGroup(db, 'himma'), (s) => cb(s.docs.map((d) => ({ pn: d.ref.parent.parent.id, ...d.data() }))), (e) => console.warn('himma watch', e)); },
    async getCheerCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'cheerCfg')).catch(() => null); return d?.exists() ? d.data() : null; },
    async setCheerCfg(c) { await setDoc(doc(db, 'leaderboard', 'cheerCfg'), c); },
    /** مستند لكل مشجّع في المباراة داخل tourneys/{tid}/live (يكتبه كل مسجّل دخول): آخر تشجيع وعدّاده لكل لاعب */
    async sendCheer(tid, mid, pn, name, to, k) { await setDoc(doc(db, 'tourneys', tid, 'live', `c_${mid}_${pn}`), { cm: mid, pn, name, to, k, at: now(), seq: increment(1), [to === 'a' ? 'na' : 'nb']: increment(1) }, { merge: true }); },
    watchCheers(tid, mid, cb) { let off = () => {}; ensureAnon().then(() => { off = onSnapshot(query(collection(db, 'tourneys', tid, 'live'), where('cm', '==', mid)), (s) => cb(s.docs.map((d) => d.data())), (e) => console.warn('cheers', e)); }); return () => off(); },
    async getChallengeCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'challengeCfg')).catch(() => null); return d?.exists() ? d.data() : { off: false }; },
    async getLimits() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'limits')).catch(() => null); return d?.exists() ? d.data() : {}; },
    async setLimits(x) { await setDoc(doc(db, 'leaderboard', 'limits'), x); },
    async setChallengeCfg(c) { await setDoc(doc(db, 'leaderboard', 'challengeCfg'), c); },
    async getProgress(pn) { await ensureAnon(); const d = await getDoc(doc(db, 'roster', pn, 'progress', 'map')); return d.exists() ? d.data() : null; },
    async saveProgress(pn, patch) { await setDoc(doc(db, 'roster', pn, 'progress', 'map'), { ...patch, at: now() }, { merge: true }); },
    async getIqraCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'iqraCfg')); return d.exists() ? d.data() : null; },
    // «العب وتعلّم»: الإعداد والأسئلة المعدّلة في leaderboard، وتقدّم الطالب في progress/play
    async getPlayCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'playCfg')); return d.exists() ? d.data() : null; },
    async setPlayCfg(c) { await setDoc(doc(db, 'leaderboard', 'playCfg'), { ...c, at: now() }); },
    async getPlayQ() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'playQ')); return d.exists() ? d.data() : null; },
    async setPlayQ(q) { await setDoc(doc(db, 'leaderboard', 'playQ'), { ...q, at: now() }); },
    async getPlay(pn) { await ensureAnon(); const d = await getDoc(doc(db, 'roster', pn, 'progress', 'play')); return d.exists() ? d.data() : null; },
    async savePlay(pn, id, rec) { await setDoc(doc(db, 'roster', pn, 'progress', 'play'), { st: { [id]: rec }, at: now() }, { merge: true }); },
    async setIqraCfg(c) { await setDoc(doc(db, 'leaderboard', 'iqraCfg'), { ...c, at: now() }); },
    async getIqra(pn) { await ensureAnon(); const d = await getDoc(doc(db, 'roster', pn, 'progress', 'iqra')); return d.exists() ? d.data() : null; },
    async saveIqra(pn, patch) { const d = { ...patch, at: now() }; await setDoc(doc(db, 'roster', pn, 'progress', 'iqra'), d, { mergeFields: Object.keys(d) }); }, // الحقول تُستبدل كاملة (لا دمج عميق) فيُحذف ما حُذف من الخرائط
    async addIqraRev(pn, r) { const id = r.id || uid(); await setDoc(doc(db, 'roster', pn, 'iqrarev', id), { ...r, id, pn, at: now(), status: 'pending' }); return id; },
    async listIqraRev(pn) { await ensureAnon(); return (await getDocs(collection(db, 'roster', pn, 'iqrarev'))).docs.map((d) => { const { b64, ...x } = d.data(); return { ...x, id: d.id, hasAudio: !!b64 }; }); },
    async getIqraRevAudio(pn, id) { const d = await getDoc(doc(db, 'roster', pn, 'iqrarev', id)); const x = d.exists() ? d.data() : null; return x?.b64 ? { b64: x.b64, mime: x.mime } : null; },
    async getIqraAudioIdx() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'iqraAudioIdx')); return d.exists() ? (d.data().k || {}) : {}; },
    async setIqraAudioIdx(key, v) { const d = await getDoc(doc(db, 'leaderboard', 'iqraAudioIdx')); const k = d.exists() ? (d.data().k || {}) : {}; if (v) k[key] = v; else delete k[key]; await setDoc(doc(db, 'leaderboard', 'iqraAudioIdx'), { k, at: now() }); },
    async getIqraAudio(key) { await ensureAnon(); const d = await getDoc(doc(db, 'iqraAudio', key)); return d.exists() ? d.data() : null; },
    async saveIqraAudio(key, d) { await setDoc(doc(db, 'iqraAudio', key), d); },
    async deleteIqraAudio(key) { await deleteDoc(doc(db, 'iqraAudio', key)); },
    async getIqraTts(id) { await ensureAnon(); const d = await getDoc(doc(db, 'iqraTts', id)); return d.exists() ? d.data() : null; },
    async addIqraFlag(f) { await setDoc(doc(db, 'iqraFlags', f.key + '_' + (f.pn || 'x')), { ...f, at: now() }); },
    async listIqraFlags() { return (await getDocs(collection(db, 'iqraFlags'))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async deleteIqraFlags(key) { const ds = (await getDocs(query(collection(db, 'iqraFlags'), where('key', '==', key)))).docs; for (const d of ds) await deleteDoc(d.ref); },
    async decideIqraRev(pn, id, patch) { await updateDoc(doc(db, 'roster', pn, 'iqrarev', id), { ...patch, b64: null, decidedAt: now() }); },
    async requestLate(pn, taskId, d) { await setDoc(doc(db, 'roster', pn, 'late', taskId), { ...d, pn, status: 'pending', at: now() }); },
    /** طابور تحليل التجويد على الخادم: تسليم لم يكتمل تحليله على جهاز الطالب */
    async enqueueAi(pn, sid, running = false) { await setDoc(doc(db, 'aiq', pn + '__' + sid), { pn, sid, status: 'queued', running: !!running, at: now() }); },
    async listMyLate(pn) { await ensureAnon(); return list(`roster/${pn}/late`); },
    async listAllLate() { return (await getDocs(query(collectionGroup(db, 'late'), limit(3000)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async decideLate(pn, taskId, status, extra = {}) { await setDoc(doc(db, 'roster', pn, 'late', taskId), { ...extra, pn, status, decidedAt: now() }, { merge: true }); },
    async startFeedback(pn, f, at) { const id = uid(); await setDoc(doc(db, 'roster', pn, 'feedback', id), { ...f, pn, createdAt: at }); return id; },
    async addFeedback(pn, f) { const id = uid(); await setDoc(doc(db, 'roster', pn, 'feedback', id), { ...f, pn, createdAt: now() }); return id; },
    async listMyFeedback(pn) { await ensureAnon(); return list(`roster/${pn}/feedback`); },
    watchAllFeedback(cb) { return onSnapshot(query(collectionGroup(db, 'feedback'), limit(2000)), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn('fb watch', e)); },
    async listAllFeedback() { return (await getDocs(query(collectionGroup(db, 'feedback'), limit(2000)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async updateFeedback(pn, id, patch) { await updateDoc(doc(db, 'roster', pn, 'feedback', id), patch); },
    async deleteFeedback(pn, id) { const ms = await getDocs(collection(db, 'roster', pn, 'feedback', id, 'msgs')).catch(() => null); if (ms) for (const d of ms.docs) await deleteDoc(d.ref); await deleteDoc(doc(db, 'roster', pn, 'feedback', id)); },
    async listFbMsgs(pn, fid) { await ensureAnon(); return (await getDocs(collection(db, 'roster', pn, 'feedback', fid, 'msgs'))).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.at || '').localeCompare(b.at || '')); },
    async addFbMsg(pn, fid, m, thread) { const id = uid(), at = now(); await setDoc(doc(db, 'roster', pn, 'feedback', fid, 'msgs', id), { ...m, at }); await updateDoc(doc(db, 'roster', pn, 'feedback', fid), { ...thread, lastAt: at, lastFrom: m.from, lastText: m.text ? m.text.slice(0, 120) : m.voice ? '🎙️ رسالة صوتية' : '📷 صورة' }); return { id, at }; },
    watchFbThread(pn, fid, cb) {
      let t = null, ms = null; const fire = () => t !== null && ms !== null && cb(t, ms);
      const a = onSnapshot(doc(db, 'roster', pn, 'feedback', fid), (d) => { t = d.exists() ? { id: d.id, ...d.data() } : false; fire(); }, (e) => console.warn('fb thread', e));
      const b = onSnapshot(collection(db, 'roster', pn, 'feedback', fid, 'msgs'), (s) => { ms = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => (x.at || '').localeCompare(y.at || '')); fire(); }, (e) => console.warn('fb msgs', e));
      return () => { a(); b(); };
    },
    async getQuickReplies() { const d = await getDoc(doc(db, 'settings', 'fbquick')).catch(() => null); return d?.exists() ? d.data().L || null : null; },
    async saveQuickReplies(L) { await setDoc(doc(db, 'settings', 'fbquick'), { L }); },
    async addSpeechIssue(pn, f) { const id = uid(); await setDoc(doc(db, 'roster', pn, 'speechIssues', id), { ...f, pn, createdAt: now() }); return id; },
    async listMySpeechIssues(pn) { await ensureAnon(); return list(`roster/${pn}/speechIssues`); },
    async listAllSpeechIssues() { return (await getDocs(query(collectionGroup(db, 'speechIssues'), limit(2000)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async updateSpeechIssue(pn, id, patch) { await updateDoc(doc(db, 'roster', pn, 'speechIssues', id), patch); },
    async deleteSpeechIssue(pn, id) { await deleteDoc(doc(db, 'roster', pn, 'speechIssues', id)); },
    async studentSubmissions(pn) { await ensureAnon(); return list(`roster/${pn}/subs`); },
    watchMySubs(pn, cb) { let off = () => {}, dead = false; ensureAnon().then(() => { if (!dead) off = onSnapshot(collection(db, 'roster', pn, 'subs'), (q) => cb(q.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn('my subs', e)); }); return () => { dead = true; off(); }; },
    async allSubmissions() { return (await getDocs(query(collectionGroup(db, 'subs'), limit(10000)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    watchSubmissions(cb, onErr) {
      return onSnapshot(query(collectionGroup(db, 'subs'), limit(10000)), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);
    },
    async getAudio(pn, id) {
      const d = await getDoc(doc(db, 'roster', pn, 'subs', id, 'audio', 'main'));
      if (!d.exists()) return null;
      const m = d.data(); let b64 = m.b64;
      for (let k = 1; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'roster', pn, 'subs', id, 'audio', 'p' + k)); b64 += p.exists() ? p.data().b64 : ''; }
      return b64ToBlob(b64, m.mime);
    },
    async updateSubmission(pn, id, patch) { await updateDoc(doc(db, 'roster', pn, 'subs', id), patch); },
    async deleteSubmission(pn, id) { await delAudioDocs(pn, id).catch(() => {}); await deleteDoc(doc(db, 'roster', pn, 'subs', id)); },
    /** حذف التسجيل الصوتي فقط مع إبقاء التسليم ودرجاته */
    async deleteAudio(pn, id) {
      await delAudioDocs(pn, id);
      await updateDoc(doc(db, 'roster', pn, 'subs', id), { hasAudio: false, audioBytes: 0, audioDeletedAt: now() });
    },
    // نموذج التعلم من تقييمات المعلم (يقرؤه الطلاب، ويكتبه المعلم)
    async getModel() { await ensureAnon(); try { const d = await getDoc(doc(db, 'model', 'tajweed')); return d.exists() ? d.data() : null; } catch { return null; } },
    async setModel(m) { await setDoc(doc(db, 'model', 'tajweed'), m); },
    // لوحة الشرف: يحسبها المعلم وينشرها (الأسماء والنقاط فقط)، ومرتبة كل طالب في مستنده
    // التنبيهات: مستند لكل تنبيه موجّه لصف أو للجميع، يقرؤه طلاب الصف ويكتبه المعلم
    async addNotif(n) { const id = uid(); await setDoc(doc(db, 'notifs', id), { ...n, createdAt: now() }); return id; },
    async addStudentNotif(pn, n) { const id = uid(); await setDoc(doc(db, 'roster', pn, 'notifs', id), { ...n, studentId: pn, createdAt: now() }); return id; },
    // 🗑️ ما حذفه الطالب من تنبيهاته (يُخفى عنده فقط، ويبقى لغيره): roster/{pn}/notifs/_hide
    async getNotifHide(pn) { await ensureAnon(); const d = await getDoc(doc(db, 'roster', pn, 'notifs', '_hide')).catch(() => null); return d?.exists() ? d.data() : null; },
    async setNotifHide(pn, v) { await setDoc(doc(db, 'roster', pn, 'notifs', '_hide'), { ids: (v.ids || []).slice(-400), before: v.before || '', at: now() }); },
    async listNotifs(classId) {
      await ensureAnon();
      const from = Date.now() - NOTIF_DAYS * 864e5;
      const q = classId === '*' ? collection(db, 'notifs') : query(collection(db, 'notifs'), where('classId', 'in', [classId, 'all']));
      return (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() })).filter((n) => new Date(n.createdAt).getTime() > from);
    },
    watchNotifs(classId, cb, pn) {
      const from = () => Date.now() - NOTIF_DAYS * 864e5;
      const parts = { cls: [], mine: [] };
      const emit = () => cb([...parts.cls, ...parts.mine].filter((n) => new Date(n.createdAt).getTime() > from()));
      const offs = [];
      ensureAnon().then(() => {
        offs.push(onSnapshot(query(collection(db, 'notifs'), where('classId', 'in', [classId, 'all'])),
          (snap) => { parts.cls = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
          (e) => console.warn('notifs', e.code)));
        if (pn) offs.push(onSnapshot(collection(db, 'roster', pn, 'notifs'),
          (snap) => { parts.mine = snap.docs.filter((d) => d.id !== '_hide').map((d) => ({ id: d.id, ...d.data(), mine: true })); emit(); },
          (e) => console.warn('my notifs', e.code)));
      });
      return () => offs.forEach((f) => f());
    },
    async cleanupNotifs() {
      const from = Date.now() - NOTIF_DAYS * 864e5;
      const old = (await getDocs(collection(db, 'notifs'))).docs.filter((d) => new Date(d.data().createdAt).getTime() < from);
      for (const d of old) await deleteDoc(d.ref).catch(() => {});
      return old.length;
    },
    // الإعلانات: ينشرها خادم الإشعارات (فوراً أو في موعدها)
    async saveAnnouncement(a) { const id = a.id || uid(); const { id: _, ...rest } = a; await setDoc(doc(db, 'announcements', id), a.id ? rest : { ...rest, createdAt: now() }, { merge: true }); return id; },
    async listAnnouncements() { return list('announcements'); },
    async publishAnnouncementLocal() {},
    async deleteAnnouncement(a) {
      for (const p of a.notifPaths || []) await deleteDoc(doc(db, p)).catch(() => {});
      if (a.hasImage) await deleteDoc(doc(db, 'annImages', a.id)).catch(() => {});
      for (let i = 1; i < (a.imgN || 0); i++) await deleteDoc(doc(db, 'annImages', `${a.id}__${i}`)).catch(() => {});
      if (a.hasVoice) await deleteDoc(doc(db, 'annImages', `${a.id}__voice`)).catch(() => {});
      await deleteDoc(doc(db, 'announcements', a.id));
    },
    // استطلاع الإعلان: صوت لكل طالب
    async voteAnn(aid, pn, o) { await setDoc(doc(db, 'announcements', aid, 'votes', pn), { o, at: now() }); },
    async getMyVote(aid, pn) { const d = await getDoc(doc(db, 'announcements', aid, 'votes', pn)).catch(() => null); return d?.exists() ? d.data().o : null; },
    async listAnnVotes(aid) { return (await getDocs(collection(db, 'announcements', aid, 'votes'))).docs.map((d) => ({ pn: d.id, ...d.data() })); },
    async saveAnnImage(aid, img) { await setDoc(doc(db, 'annImages', aid), { ...img, createdAt: now() }); },
    async getAnnImage(aid) { await ensureAnon(); const d = await getDoc(doc(db, 'annImages', aid)); return d.exists() ? d.data() : null; },
    async deleteAnnImage(aid) { await deleteDoc(doc(db, 'annImages', aid)); },
    async cleanupAnnImages() {
      const old = (await getDocs(query(collection(db, 'annImages'), where('exp', '<', now())))).docs;
      for (const d of old) await deleteDoc(d.ref).catch(() => {});
      return old.length;
    },
    async markAnnRead(aid, pn) { await setDoc(doc(db, 'announcements', aid, 'reads', pn), { at: now() }).catch(() => {}); },
    async listAnnReads(aid) { return (await getDocs(collection(db, 'announcements', aid, 'reads'))).docs.map((d) => d.id); },
    async getErrorCatalog() { await ensureAnon(); const d = await getDoc(doc(db, 'catalog', 'errors')).catch(() => null); return d?.exists() ? d.data() : null; },
    async saveErrorCatalog(c) { await setDoc(doc(db, 'catalog', 'errors'), c); },
    async getMonthResult(ym) { await ensureAnon(); const d = await getDoc(doc(db, 'results', ym)); return d.exists() ? d.data() : null; },
    async saveMonthResult(ym, r) { await setDoc(doc(db, 'results', ym), r); },
    async listResults() { await ensureAnon(); return (await getDocs(collection(db, 'results'))).docs.map((d) => ({ ym: d.id, ...d.data() })); },
    async addStudentNotifId(pn, id, n) { await setDoc(doc(db, 'roster', pn, 'notifs', id), { ...n, studentId: pn, createdAt: now() }); return id; },
    async getCronStatus() { const d = await getDoc(doc(db, 'settings', 'cron')); return d.exists() ? d.data() : null; },
    async getAttention() { const d = await getDoc(doc(db, 'settings', 'attention')).catch(() => null); return d?.exists() ? d.data() : {}; },
    async saveAttention(pn, v) { await setDoc(doc(db, 'settings', 'attention'), { [pn]: v }, { merge: true }); },
    async getNotifySettings() { const d = await getDoc(doc(db, 'settings', 'notify')).catch(() => null); return d?.exists() ? d.data() : {}; },
    async setNotifySettings(v) { await setDoc(doc(db, 'settings', 'notify'), v, { merge: true }); },
    // الإشعارات على الجوال (Firebase Cloud Messaging)
    async pushToken(vapidKey, registration) {
      const m = await import(`${base}/firebase-messaging.js`);
      if (!(await m.isSupported())) throw new Error('هذا المتصفح لا يدعم الإشعارات.');
      return m.getToken(m.getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
    },
    async savePushToken(token, info) {
      const u = auth.currentUser;
      if (!u || u.isAnonymous) throw new Error('ادخل بحسابك أولاً.');
      await setDoc(doc(db, 'pushTokens', await tokenId(token)), { token, uid: u.uid, ...info, updatedAt: now() });
    },
    async listPushTokens() { return (await getDocs(collection(db, 'pushTokens'))).docs.map((d) => { const { token, ...rest } = d.data(); return { id: d.id, ...rest }; }); },
    async setPushMute(token, mute) { await updateDoc(doc(db, 'pushTokens', await tokenId(token)), { mute }); },
    async deletePushToken(token) { if (token) await deleteDoc(doc(db, 'pushTokens', await tokenId(token))).catch(() => {}); },
    async getAiUsage(month) { const d = await getDoc(doc(db, 'usage', 'ai-' + month)); return d.exists() ? d.data() : null; },
    async getBoard() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'main')); return d.exists() ? d.data() : null; },
    // لوحة الشرف وترتيب الطالب لحظة بلحظة
    watchBoard(cb) { let off = () => {}; ensureAnon().then(() => { off = onSnapshot(doc(db, 'leaderboard', 'main'), (d) => cb(d.exists() ? d.data() : null), (e) => console.warn('board', e)); }); return () => off(); },
    watchMyRank(me, cb) { return onSnapshot(doc(db, 'roster', me.id), (d) => { const x = d.exists() ? d.data() : null; cb(x ? { ...(x.rank || {}), _badges: x.badges || [] } : null); }, (e) => console.warn('rank', e)); },
    async setBoard(b) { await setDoc(doc(db, 'leaderboard', 'main'), b); },
    async saveRanks(ranks, students) {
      const changed = students.filter((s) => ranks[s.id] && JSON.stringify(s.rank || null) !== JSON.stringify(ranks[s.id]));
      for (let i = 0; i < changed.length; i += 400) {
        const b = writeBatch(db);
        changed.slice(i, i + 400).forEach((s) => b.set(doc(db, 'roster', s.id), { rank: ranks[s.id] }, { merge: true }));
        await b.commit();
      }
      changed.forEach((s) => (s.rank = ranks[s.id]));
    },
    async getMyRank(me) { const d = await getDoc(doc(db, 'roster', me.id)); if (!d.exists()) return null; const x = d.data(); return { ...(x.rank || {}), _badges: x.badges || [], _rw: { wallet: x.wallet || {}, owned: x.owned || [], ach: x.ach || {}, look: x.look || null } }; },
    async getShop() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'shop')); return d.exists() ? d.data() : null; },
    // الموقّعون على شهادات التقدير (المدير والمعلم الأول)
    async getCertCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'certCfg')); return d.exists() ? d.data() : null; },
    async setCertCfg(c) { await setDoc(doc(db, 'leaderboard', 'certCfg'), c); },
    // ترتيب الشهادات (أساس الترتيب وعدد المراكز)
    // ✋ التسجيل المسبق في بطولة الأبطال: leaderboard/heroReg (إعداد المعلم) و leaderboard/heroRegs (كل طالب مفتاحه)
    // 🏰 أرض المقرأة: leaderboard/qasrCfg، وقطع الأرض في plots/{c_r}، والشراء يُخصم من المحفظة في الدفعة نفسها
    async getQasrCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'qasrCfg')); return d.exists() ? d.data() : null; },
    async getCarCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'carCfg')); return d.exists() ? d.data() : null; },
    // صوت «أعِد» بصوت المعلم: WAV صغير (أقل من ١٥٠ ك.ب) داخل مستند
    async getCarVoice() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'carVoice')); const v = d.exists() ? d.data() : null; return v?.url ? v : null; },
    async setCarVoice(v) { await setDoc(doc(db, 'leaderboard', 'carVoice'), v ? { ...v, at: now() } : { url: '', at: now() }); },
    async setCarCfg(c) { await setDoc(doc(db, 'leaderboard', 'carCfg'), { ...c, at: now() }); },
    // 📁 ملفات المقرأة: أجزاء (٩٠٠ ك.ب) في files/{id}/parts، والوصف في المستند
    async addFile(meta, blob, onProg) {
      const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P) || 1;
      if (n > 16) throw new Error('الملف أكبر من ١٠ ميغابايت');
      const r = doc(collection(db, 'files'));
      for (let k = 0; k < n; k++) { await setDoc(doc(db, 'files', r.id, 'parts', 'p' + k), { b64: b64.slice(k * P, (k + 1) * P) }); onProg?.(k + 1, n); }
      await setDoc(r, { ...meta, parts: n, at: now() });
      return r.id;
    },
    async listFiles() { await ensureAnon(); return list('files'); },
    async getFileData(id, onProg) { await ensureAnon(); const d = await getDoc(doc(db, 'files', id)); if (!d.exists()) return null; const m = d.data(); let b64 = ''; for (let k = 0; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'files', id, 'parts', 'p' + k)); b64 += p.exists() ? p.data().b64 : ''; onProg?.(k + 1, m.parts || 1); } return { b64, mime: m.mime }; },
    async updateFile(id, patch) { await updateDoc(doc(db, 'files', id), patch); },
    async delFile(id) { const d = await getDoc(doc(db, 'files', id)); const n = d.exists() ? d.data().parts || 1 : 1; for (let k = 0; k < n; k++) await deleteDoc(doc(db, 'files', id, 'parts', 'p' + k)).catch(() => {}); await deleteDoc(doc(db, 'files', id)); },
    // 🎯 الأهداف الشخصية و🤝 رفيق الحفظ
    async getGoalsCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'goalsCfg')); return d.exists() ? d.data() : null; },
    async setGoalsCfg(c) { await setDoc(doc(db, 'leaderboard', 'goalsCfg'), { ...c, at: now() }); },
    async getBuddyCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'buddyCfg')); return d.exists() ? d.data() : null; },
    async setBuddyCfg(c) { await setDoc(doc(db, 'leaderboard', 'buddyCfg'), { ...c, at: now() }); },
    async addGoal(g) { const r = doc(collection(db, 'goals')); await setDoc(r, { ...g, uid: auth.currentUser.uid, at: now() }); return r.id; },
    async saveGoal(id, patch) { await updateDoc(doc(db, 'goals', id), patch); },
    async listGoals() { await ensureAnon(); return list('goals'); },
    async listMyGoals() { await ensureAnon(); return (await getDocs(query(collection(db, 'goals'), where('uid', '==', auth.currentUser.uid)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async getBuddies() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'buddies')); return d.exists() ? d.data() : null; },
    async setBuddies(v) { await setDoc(doc(db, 'leaderboard', 'buddies'), { ...v, at: now() }); },
    async setBuddyProg(wk, pn, v) { await setDoc(doc(db, 'buddyProg', wk + '_' + pn), { ...v, pn, wk, at: now() }); },
    async getBuddyProg(wk, pn) { await ensureAnon(); const d = await getDoc(doc(db, 'buddyProg', wk + '_' + pn)); return d.exists() ? d.data() : null; },
    async listBuddyProg(wk) { await ensureAnon(); return (await getDocs(query(collection(db, 'buddyProg'), where('wk', '==', wk)))).docs.map((d) => d.data()); },
    // 🕌 المحراب
    async getMihrabCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'mihrabCfg')); return d.exists() ? d.data() : null; },
    // 🎓 اختبرني: exams/{id} وتسجيلات كل سؤال في exams/{id}/audio/q{i}_p{k}
    // ⚔️ مبارزة الدروس الحية: playOn/{pn} من في «العب وتعلّم» الآن، وduels/{id} المبارزة نفسها
    async setPlayOn(pn, v) { await setDoc(doc(db, 'playOn', pn), { ...v, uid: auth.currentUser.uid, at: now() }); },
    async listPlayOn(since) { await ensureAnon(); return (await getDocs(query(collection(db, 'playOn'), where('at', '>=', since)))).docs.map((d) => ({ pn: d.id, ...d.data() })); },
    async addDuel(x) { const r = doc(collection(db, 'duels')); await setDoc(r, { ...x, ua: auth.currentUser.uid, at: now() }); return r.id; },
    async saveDuel(id, patch) { await updateDoc(doc(db, 'duels', id), patch); },
    watchDuel(id, cb) { return onSnapshot(doc(db, 'duels', id), (d) => cb(d.exists() ? { id: d.id, ...d.data() } : null), (e) => console.warn('duel watch', e)); },
    watchDuelInvites(pn, cb) { return onSnapshot(query(collection(db, 'duels'), where('ub', '==', auth.currentUser.uid), where('status', '==', 'invite')), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn('duel invites', e)); },
    async listDuels() { await ensureAnon(); return (await getDocs(query(collection(db, 'duels'), where('status', '==', 'done')))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async delDuel(id) { await deleteDoc(doc(db, 'duels', id)); },
    // 🕌 صوت الأذان في أرض المقرأة: leaderboard/adhanMeta وأجزاؤه leaderboard/adhan_p{k}
    async getAdhanMeta() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'adhanMeta')); return d.exists() ? d.data() : null; },
    async setAdhan(blob) {
      if (!blob) { await setDoc(doc(db, 'leaderboard', 'adhanMeta'), { parts: 0, at: now() }); return; }
      const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P);
      if (n > 4) throw new Error('الملف كبير، والحد نحو ٢٫٥ ميغابايت');
      for (let k = 0; k < n; k++) await setDoc(doc(db, 'leaderboard', 'adhan_p' + k), { b64: b64.slice(k * P, (k + 1) * P) });
      await setDoc(doc(db, 'leaderboard', 'adhanMeta'), { parts: n, type: blob.type, at: now(), kb: Math.round(blob.size / 1024) });
    },
    async getAdhan() { const m = await this.getAdhanMeta(); if (!m?.parts) return null; let b64 = ''; for (let k = 0; k < m.parts; k++) { const d = await getDoc(doc(db, 'leaderboard', 'adhan_p' + k)); b64 += d.exists() ? d.data().b64 : ''; } return { b64, type: m.type, at: m.at }; },
    async getLockCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'lockCfg')); return d.exists() ? d.data() : null; },
    async setLockCfg(c) { await setDoc(doc(db, 'leaderboard', 'lockCfg'), { ...c, at: now() }); },
    async getLockImg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'lockImg')); return d.exists() ? d.data() : null; },
    async setLockImg(x) { await setDoc(doc(db, 'leaderboard', 'lockImg'), x || { b64: '' }); },
    async getRankCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'rankCfg')); return d.exists() ? d.data() : null; },
    async setRankCfg(c) { await setDoc(doc(db, 'leaderboard', 'rankCfg'), { ...c, at: now() }); },
    async getExamCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'examCfg')); return d.exists() ? d.data() : null; },
    async setExamCfg(c) { await setDoc(doc(db, 'leaderboard', 'examCfg'), { ...c, at: now() }); },
    // 📝 اختبرني في المنهج
    async getManhajCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'manhajCfg')); return d.exists() ? d.data() : null; },
    async setManhajCfg(c) { await setDoc(doc(db, 'leaderboard', 'manhajCfg'), { ...c, at: now() }); },
    async addManhaj(x) { const r = doc(collection(db, 'manhaj')); await setDoc(r, { ...x, uid: auth.currentUser.uid, at: now() }); return r.id; },
    async saveManhaj(id, patch) { await updateDoc(doc(db, 'manhaj', id), patch); },
    async listManhaj() { await ensureAnon(); return list('manhaj'); },
    async listMyManhaj() { await ensureAnon(); return (await getDocs(query(collection(db, 'manhaj'), where('uid', '==', auth.currentUser.uid)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async addExam(x) { const r = doc(collection(db, 'exams')); await setDoc(r, { ...x, uid: auth.currentUser.uid, at: now() }); return r.id; },
    async saveExam(id, patch) { await updateDoc(doc(db, 'exams', id), patch); },
    async listExams() { await ensureAnon(); return list('exams'); },
    async listMyExams() { await ensureAnon(); return (await getDocs(query(collection(db, 'exams'), where('uid', '==', auth.currentUser.uid)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async delExam(id) { const ds = (await getDocs(collection(db, 'exams', id, 'audio'))).docs; for (const d of ds) await deleteDoc(d.ref).catch(() => {}); await deleteDoc(doc(db, 'exams', id)); },
    async saveExamAudio(id, i, blob) {
      const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P);
      if (n > 6) throw new Error('التسجيل طويل جداً');
      for (let k = 0; k < n; k++) await setDoc(doc(db, 'exams', id, 'audio', `q${i}_p${k}`), { b64: b64.slice(k * P, (k + 1) * P) });
      return { parts: n, mime: blob.type };
    },
    async getExamAudio(id, i, parts = 1, mime = '') { await ensureAnon(); let b64 = ''; for (let k = 0; k < parts; k++) { const p = await getDoc(doc(db, 'exams', id, 'audio', `q${i}_p${k}`)); b64 += p.exists() ? p.data().b64 : ''; } return b64 ? { b64, mime } : null; },
    async setMihrabCfg(c) { await setDoc(doc(db, 'leaderboard', 'mihrabCfg'), { ...c, at: now() }); },
    // ترشيح لصوت الأسبوع: المستند أولاً ثم أجزاء الصوت (القواعد تتحقق من صاحب المستند)
    async addVoiceNom(meta, blob) {
      const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P);
      if (n > 4) throw new Error('التسجيل طويل جداً');
      const r = doc(collection(db, 'voiceNoms'));
      await setDoc(r, { ...meta, uid: auth.currentUser.uid, at: now(), mime: blob.type, parts: n });
      for (let k = 0; k < n; k++) await setDoc(doc(db, 'voiceNoms', r.id, 'audio', 'p' + k), { b64: b64.slice(k * P, (k + 1) * P) });
      return r.id;
    },
    async listVoiceNoms() { await ensureAnon(); return list('voiceNoms'); },
    async listMyVoiceNoms() { await ensureAnon(); return (await getDocs(query(collection(db, 'voiceNoms'), where('uid', '==', auth.currentUser.uid)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async getVoiceNomAudio(id) { await ensureAnon(); const d = await getDoc(doc(db, 'voiceNoms', id)); if (!d.exists()) return null; const m = d.data(); let b64 = ''; for (let k = 0; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'voiceNoms', id, 'audio', 'p' + k)); b64 += p.exists() ? p.data().b64 : ''; } return { b64, mime: m.mime }; },
    async delVoiceNom(id) { const d = await getDoc(doc(db, 'voiceNoms', id)); const n = d.exists() ? d.data().parts || 1 : 1; for (let k = 0; k < n; k++) await deleteDoc(doc(db, 'voiceNoms', id, 'audio', 'p' + k)).catch(() => {}); await deleteDoc(doc(db, 'voiceNoms', id)); },
    async setQasrCfg(c) { await setDoc(doc(db, 'leaderboard', 'qasrCfg'), c); },
    async listPlots() { await ensureAnon(); return list('plots'); },
    myUid() { return auth.currentUser?.uid || ''; },
    async claimPlot(id, v, pn, spent) { if ((await getDoc(doc(db, 'plots', id))).exists()) throw Object.assign(new Error('taken'), { code: 'already-exists' }); const b = writeBatch(db); b.set(doc(db, 'plots', id), { ...v, uid: auth.currentUser.uid }); b.update(doc(db, 'roster', pn), { 'wallet.spent': spent }); await b.commit(); },
    async savePlot(id, patch, pn, spent) { const b = writeBatch(db); b.update(doc(db, 'plots', id), patch); if (pn) b.update(doc(db, 'roster', pn), { 'wallet.spent': spent }); await b.commit(); },
    async likePlot(id) { await updateDoc(doc(db, 'plots', id), { ['likes.' + auth.currentUser.uid]: true }); },
    async delPlot(id) { await deleteDoc(doc(db, 'plots', id)); },
    // 🎉 دعابات الخريطة: تُخصم العملات من محفظة المرسل في الدفعة نفسها
    async sendFx(v, pn, spent) { const r = doc(collection(db, 'mapfx')), b = writeBatch(db); b.set(r, { ...v, uid: auth.currentUser.uid }); if (pn && spent != null) b.update(doc(db, 'roster', pn), { 'wallet.spent': spent }); await b.commit(); return r.id; },
    async listFxSince(iso) { await ensureAnon(); return (await getDocs(query(collection(db, 'mapfx'), where('at', '>=', iso), limit(300)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async listFxBy(k, pn) { await ensureAnon(); return (await getDocs(query(collection(db, 'mapfx'), where(k, '==', pn), limit(300)))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async delFx(id) { await deleteDoc(doc(db, 'mapfx', id)); },
    // زيارة القصر (vis) وسجل الزوار (gb): كل زائر يكتب مفتاحه فقط
    async plotMark(id, field, uidKey, val) { await updateDoc(doc(db, 'plots', id), { [field + '.' + auth.currentUser.uid]: val }); },
    // 📖 وقف المصاحف: leaderboard/waqf (المعلم) و leaderboard/waqfDon (كل طالب مفتاحه، ويُخصم من محفظته في الدفعة نفسها)
    async getWaqf() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'waqf')); return d.exists() ? d.data() : null; },
    async setWaqf(c) { await setDoc(doc(db, 'leaderboard', 'waqf'), c); },
    async getWaqfDon() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'waqfDon')); return d.exists() ? d.data() : {}; },
    async resetWaqfDon(id) { await setDoc(doc(db, 'leaderboard', 'waqfDon'), { _id: id }); },
    async donateWaqf(pn, entry, spent) { const b = writeBatch(db); b.update(doc(db, 'leaderboard', 'waqfDon'), { [auth.currentUser.uid]: entry }); b.update(doc(db, 'roster', pn), { 'wallet.spent': spent }); await b.commit(); },
    async listWaqfArchive() { await ensureAnon(); return (await list('waqfs')).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); },
    async archiveWaqf(w) { await setDoc(doc(db, 'waqfs', w.id), w); },
    async getHeroReg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'heroReg')); return d.exists() ? d.data() : null; },
    async setHeroReg(c) { await setDoc(doc(db, 'leaderboard', 'heroReg'), c); },
    async patchHeroReg(p) { await setDoc(doc(db, 'leaderboard', 'heroReg'), p, { merge: true }); },
    /** يحجز القرعة لجهاز واحد (المعلم أو الخادم) حتى لا تُجرى مرتين */
    async claimHeroReg(id, by) {
      const r = doc(db, 'leaderboard', 'heroReg');
      return fs.runTransaction(db, async (tr) => { const d = await tr.get(r); const x = d.exists() ? d.data() : null; if (!x || x.id !== id || x.status !== 'open') return false; tr.update(r, { status: 'drawing', drawAt: now(), drawBy: by }); return true; });
    },
    async getHeroRegs() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'heroRegs')); return d.exists() ? d.data() : {}; },
    async resetHeroRegs(id) { await setDoc(doc(db, 'leaderboard', 'heroRegs'), { _id: id }); },
    async setMyHeroReg(pn, v) { await updateDoc(doc(db, 'leaderboard', 'heroRegs'), { [auth.currentUser.uid]: v || fs.deleteField() }); },
    async setHeroRegKey(k, v) { await updateDoc(doc(db, 'leaderboard', 'heroRegs'), { [k]: v || fs.deleteField() }); },
    async getCertOrd() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'certOrd')); return d.exists() ? d.data() : null; },
    async setCertOrd(c) { await setDoc(doc(db, 'leaderboard', 'certOrd'), c); },
    // مبالغ الجوائز (حاسبة الجوائز)
    async getPrizeCfg() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'prizeCfg')); return d.exists() ? d.data() : null; },
    async setPrizeCfg(c) { await setDoc(doc(db, 'leaderboard', 'prizeCfg'), c); },
    async setShop(x) { await setDoc(doc(db, 'leaderboard', 'shop'), { ...x, at: now() }); },
    async getLooks() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'looks')); return d.exists() ? d.data() : {}; },
    async setLooksAll(m) { await setDoc(doc(db, 'leaderboard', 'looks'), m, { merge: true }); },
    async ensureLooks() { const r = doc(db, 'leaderboard', 'looks'); const d = await getDoc(r); if (!d.exists()) await setDoc(r, {}); },
    async setMyLook(pn, look) { await updateDoc(doc(db, 'leaderboard', 'looks'), { [auth.currentUser.uid]: { ...(look || {}), pn } }); },
    async saveRewards(pn, patch) { await updateDoc(doc(db, 'roster', pn), patch); },
    async grantItem(pn, id) { const r = doc(db, 'roster', pn); const d = await getDoc(r); await updateDoc(r, { owned: [...new Set([...(d.data()?.owned || []), id])] }); },
    async grantCoins(pn, n) { await updateDoc(doc(db, 'roster', pn), { 'wallet.bonus': increment(n) }); },
    async setDisc(pn, d) { await updateDoc(doc(db, 'roster', pn), { 'wallet.disc': d }); },
    async getVoice() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'voice')); return d.exists() ? d.data() : null; },
    async getCountdown() { await ensureAnon(); const d = await getDoc(doc(db, 'leaderboard', 'countdown')); return d.exists() ? d.data() : null; },
    async setCountdown(x) { await setDoc(doc(db, 'leaderboard', 'countdown'), { ...x, at: now() }); },
    async setVoice(v) { await setDoc(doc(db, 'leaderboard', 'voice'), v); await setDoc(doc(db, 'voices', v.id), v); },
    async listVoices() { await ensureAnon(); return list('voices'); },
    async listGrants() { await ensureAnon(); return list('grants'); },
    async addGrants(L) { const out = L.map((g) => ({ ...g, id: uid() })); for (let i = 0; i < out.length; i += 400) { const b = writeBatch(db); out.slice(i, i + 400).forEach(({ id, ...g }) => b.set(doc(db, 'grants', id), g)); await b.commit(); } return out; },
    async deleteGrant(id) { await deleteDoc(doc(db, 'grants', id)); },
    async archiveVoice(v) { await setDoc(doc(db, 'voices', v.id), v); },
    async likeVoice() { await updateDoc(doc(db, 'leaderboard', 'voice'), { ['likes.' + auth.currentUser.uid]: true }); },
    async saveVoiceAudio(id, blob) { const b64 = await blobToB64(blob), P = 900000, n = Math.ceil(b64.length / P); if (n > 12) return false; for (let k = 1; k < n; k++) await setDoc(doc(db, 'voices', id, 'audio', 'p' + k), { b64: b64.slice(k * P, (k + 1) * P) }); await setDoc(doc(db, 'voices', id, 'audio', 'main'), { b64: b64.slice(0, P), mime: blob.type, parts: n }); return true; },
    async getVoiceAudio(id) { await ensureAnon(); const d = await getDoc(doc(db, 'voices', id, 'audio', 'main')); if (!d.exists()) return null; const m = d.data(); let b64 = m.b64; for (let k = 1; k < (m.parts || 1); k++) { const p = await getDoc(doc(db, 'voices', id, 'audio', 'p' + k)); b64 += p.exists() ? p.data().b64 : ''; } return { ...m, b64 }; },
    // الحضور: مستند لكل طالب يحدّثه كل دقيقة ما دامت الصفحة مفتوحة (t = آخر نبضة بالملّي ثانية)
    async beat(pn, x) { await setDoc(doc(db, 'presence', pn), { ...x, pn, t: Date.now(), off: 0 }, { merge: true }); },
    async beatOff(pn) { await setDoc(doc(db, 'presence', pn), { pn, t: Date.now() - 6e5, off: Date.now() }, { merge: true }); },
    watchPresence(cb) { return onSnapshot(collection(db, 'presence'), (s) => cb(s.docs.map((d) => d.data())), (e) => console.warn('presence', e)); },
    async onlineCount() { await ensureAnon(); const s = await fs.getCountFromServer(query(collection(db, 'presence'), where('t', '>', Date.now() - 150e3))); return s.data().count; },
    // دقائق الاستخدام: d.{اليوم}.{الساعة} تزداد، ولا يقرؤها إلا المعلم
    async addUsage(pn, cls, add) { const d = {}; Object.entries(add).forEach(([day, hs]) => { d[day] = {}; Object.entries(hs).forEach(([h, n]) => (d[day][h] = increment(n))); }); await setDoc(doc(db, 'usage2', pn), { pn, cls, d }, { merge: true }); },
    async listUsage() { return (await getDocs(collection(db, 'usage2'))).docs.map((x) => x.data()); },
    // ترحيل بيانات النسخة القديمة (مقرأة الفاتح) إلى البنية الجديدة
    async migrateLegacy() {
      const oldStudents = await list('students').catch(() => []);
      const oldAsg = await list('assignments').catch(() => []);
      const st = oldStudents.filter((s) => s.personalNumber).map((s) => ({ id: String(s.personalNumber).trim(), name: s.name, classId: s.classId }));
      await this.saveStudents(st);
      for (const a of oldAsg) {
        await setDoc(doc(db, 'tasks', 'legacy-' + a.id), { title: a.title, classId: a.classId || 'all', surah: 36, from: a.startAyah, to: a.endAyah, mode: 'recite', notes: a.instructions || '', createdAt: a.createdAt || now() }, { merge: true });
      }
      return { students: st.length, tasks: oldAsg.length };
    },
  };
}

export let store = local;
export let cloudError = null;

export async function initStore() {
  if (window.__DEMO) { await local.init(); store = local; await import('./demo.js').then((d) => d.seedDemo(local)).catch((e) => console.warn('demo', e)); return store; }
  if (FIREBASE.enabled) {
    try {
      const c = await Promise.race([makeCloud(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 8000))]);
      await c.init();
      store = c;
      return store;
    } catch (e) {
      cloudError = e;
      console.warn('Cloud unavailable, using local mode', e);
    }
  }
  await local.init();
  store = local;
  return store;
}
