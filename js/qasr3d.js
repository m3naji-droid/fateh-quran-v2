// 🏰 المشاهد ثلاثية الأبعاد لأرض المقرأة: الخريطة، والقصر من الخارج والداخل، ودار وقف المصاحف.
// تُحمَّل مكتبة Three.js (js/vendor/three) عند فتح الصفحة فقط، ويتوقف الرسم إذا خرج المشهد من الصفحة.
let T = null;
export async function loadThree() { if (!T) T = await import('./vendor/three/three.module.js'); return T; }

/** الوقت بتوقيت الرياض (ساعة عشرية) والطور: نهار، أو غروب/فجر، أو ليل */
export const riyadhHour = (d = new Date()) => ((d.getUTCHours() + 3) % 24) + d.getUTCMinutes() / 60;
export const phase = (h = riyadhHour()) => (h >= 18.4 || h < 4.6 ? 'night' : (h >= 17 && h < 18.4) || (h >= 4.6 && h < 6) ? 'dusk' : 'day');
export const isNight = () => phase() === 'night';
const AR = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

/* ------------------------------------------------ المشهد العام: كاميرا تدور بالإصبع، ولمس الأجسام، وعناوين فوقها */
export class Scene3D {
  constructor(host, { night = isNight(), shadows = true, onTap = null, minD = 8, maxD = 90, target = [0, 2, 0], dist = 40, ang = 0.55, el = 0.42, fov = 42, bg = null } = {}) {
    this.host = host; this.night = night; this.onTap = onTap; this.minD = minD; this.maxD = maxD;
    this.phase = night ? 'night' : phase() === 'dusk' ? 'dusk' : 'day';
    this.cam = { ang, el, dist, tx: target[0], ty: target[1], tz: target[2] }; this.anim = []; this.labels = []; this.tween = null; this.dead = false;
    const W = host.clientWidth || 360, H = host.clientHeight || 420;
    this.R = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    this.R.setPixelRatio(Math.min(2, devicePixelRatio || 1)); this.R.setSize(W, H);
    this.R.shadowMap.enabled = shadows; this.R.shadowMap.type = T.PCFSoftShadowMap;
    this.R.toneMapping = T.ACESFilmicToneMapping; this.R.toneMappingExposure = 1.1; this.R.outputColorSpace = T.SRGBColorSpace;
    this.R.domElement.className = 'q3-cv'; host.prepend(this.R.domElement);
    this.lbl = document.createElement('div'); this.lbl.className = 'q3-lbls'; host.append(this.lbl);
    this.S = new T.Scene(); if (bg != null) this.S.background = new T.Color(bg);
    this.C = new T.PerspectiveCamera(fov, W / H, 0.1, 400);
    this.clock = new T.Clock(); this.ray = new T.Raycaster(); this.pick = [];
    this.place();
    this._wire();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    const loop = () => { if (this.dead) return; if (!this.host.isConnected) { this.dispose(); return; } this.raf = requestAnimationFrame(loop); if (document.hidden) return; this.frame(); };
    this.raf = requestAnimationFrame(loop);
  }
  resize() { const W = this.host.clientWidth, H = this.host.clientHeight; if (!W || !H) return; this.R.setSize(W, H); this.C.aspect = W / H; this.C.updateProjectionMatrix(); }
  place() {
    const c = this.cam;
    this.C.position.set(c.tx + Math.sin(c.ang) * c.dist * Math.cos(c.el), c.ty + Math.sin(c.el) * c.dist, c.tz + Math.cos(c.ang) * c.dist * Math.cos(c.el));
    this.C.lookAt(c.tx, c.ty, c.tz);
  }
  /** انتقال سلس للكاميرا */
  fly(to, ms = 900) { const from = { ...this.cam }; this.tween = { from, to: { ...from, ...to }, t: 0, ms }; }
  _wire() {
    const el = this.R.domElement, pts = new Map(); let moved = 0, pinch = 0;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; this.tween = null; });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const [x0, y0] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; moved += 10; return; }
      const dx = e.clientX - x0, dy = e.clientY - y0; moved += Math.abs(dx) + Math.abs(dy);
      if (this.pan && (e.shiftKey || e.buttons === 2)) return;
      this.cam.ang -= dx * 0.008; this.cam.el = Math.min(1.35, Math.max(0.12, this.cam.el + dy * 0.005)); this.place();
    });
    const up = (e) => { const was = pts.has(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (was && moved < 8 && e.type === 'pointerup') this.tap(e); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
  }
  zoom(f) { this.cam.dist = Math.min(this.maxD, Math.max(this.minD, this.cam.dist * f)); this.place(); }
  tap(e) {
    if (!this.onTap) return;
    const r = this.R.domElement.getBoundingClientRect(), v = new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.C);
    const hit = this.ray.intersectObjects(this.pick, true)[0];
    let o = hit?.object; while (o && !o.userData?.tap) o = o.parent;
    this.onTap(o?.userData?.tap || null);
  }
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()), t = this.clock.elapsedTime;
    if (this.tween) { const w = this.tween; w.t += dt * 1000; const k = Math.min(1, w.t / w.ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; for (const key of Object.keys(w.to)) this.cam[key] = w.from[key] + (w.to[key] - w.from[key]) * e; this.place(); if (k >= 1) this.tween = null; }
    for (let i = this.anim.length - 1; i >= 0; i--) if (this.anim[i](dt, t) === false) this.anim.splice(i, 1);
    this.R.render(this.S, this.C);
    if (this.labels.length) this.drawLabels();
  }
  drawLabels() {
    const W = this.host.clientWidth, H = this.host.clientHeight, v = new T.Vector3();
    if (this.lbl.childElementCount !== this.labels.length) this.lbl.innerHTML = this.labels.map((l) => `<div class="q3-l ${l.cls || ''}">${l.html}</div>`).join('');
    this.labels.forEach((l, i) => {
      const d = this.lbl.children[i]; v.set(...l.p).project(this.C);
      const hide = v.z > 1 || (l.maxD && this.cam.dist > l.maxD);
      d.style.display = hide ? 'none' : ''; if (hide) return;
      d.classList.toggle('pin', !!l.pin);
      d.style.transform = `translate(${(v.x * 0.5 + 0.5) * W}px, ${(-v.y * 0.5 + 0.5) * H}px) translate(-50%, -100%)`;
    });
  }
  setLabels(L) { this.labels = L; this.lbl.innerHTML = ''; }
  /** تختفي الأسماء بعد ms ولا تعود إلا اسم القصر الذي يُضغط عليه (رسائل الدعابات لا تختفي) */
  autoHide(ms = 10000) {
    const go = () => { this.lbl.classList.remove('hid'); clearTimeout(this._hT); if (!this.keepLbl) this._hT = setTimeout(() => this.lbl.classList.add('hid'), ms); };
    this.showLbl = go;
    go();
  }
  setKeepLabels(v) { this.keepLbl = !!v; if (v) { clearTimeout(this._hT); this.lbl.classList.remove('hid'); } else this.lbl.classList.add('hid'); }
  /** يُظهر اسم قطعة واحدة (أو لا شيء) */
  pinLabel(id) { this.labels.forEach((l) => (l.pin = !!id && l.id === id)); }
  addLabel(l) { this.labels.push(l); this.lbl.innerHTML = ''; return l; }
  dropLabel(l) { const i = this.labels.indexOf(l); if (i >= 0) { this.labels.splice(i, 1); this.lbl.innerHTML = ''; } }
  snapshot() { this.R.render(this.S, this.C); return this.R.domElement.toDataURL('image/png'); }
  dispose() {
    if (this.dead) return; this.dead = true; cancelAnimationFrame(this.raf); this.ro?.disconnect();
    this.S.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
    this.R.dispose(); this.R.forceContextLoss?.(); this.R.domElement.remove(); this.lbl.remove();
  }
}

/* ------------------------------------------------ أدوات البناء */
function kit(S) {
  const std = (o) => new T.MeshStandardMaterial(o);
  const tex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; };
  const add = (geo, mat, x, y, z, p) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; p.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, p) => add(new T.BoxGeometry(w, h, d), mat, x, y, z, p);
  const archGeo = (w, h, depth) => { const s = new T.Shape(), r = w / 2; s.moveTo(-r, 0); s.lineTo(-r, h - r); s.absarc(0, h - r, r, Math.PI, 0, true); s.lineTo(r, 0); s.lineTo(-r, 0); return new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 18 }); };
  const arch = (w, h, mat, x, y, z, p, ry = 0, depth = 0.1) => { const m = add(archGeo(w, h, depth), mat, x, y, z, p); m.rotation.y = ry; return m; };
  const cren = (len, axis, x, y, z, mat, p, step = 0.9) => { const g = new T.BoxGeometry(0.45, 0.5, 0.45); for (let t = -len / 2 + 0.3; t <= len / 2 - 0.2; t += step) add(g, mat, axis === 'x' ? x + t : x, y, axis === 'x' ? z : z + t, p); };
  return { std, tex, add, box, arch, cren };
}
const MATS = {};
function mats(night) {
  const k = night ? 'n' : 'd'; if (MATS[k]) return MATS[k];
  const std = (o) => new T.MeshStandardMaterial(o);
  return (MATS[k] = {
    stone: [std({ color: 0xf1dfbd, roughness: 0.8 }), std({ color: 0xfbf8f2, roughness: 0.35 }), std({ color: 0xfbf1d8, roughness: 0.3, metalness: 0.15 })],
    stone2: std({ color: 0xd4b583, roughness: 0.85 }), trim: [std({ color: 0xb98f52, roughness: 0.7 }), std({ color: 0xc9c2b4, roughness: 0.4 }), std({ color: 0xffc23d, metalness: 0.8, roughness: 0.3 })],
    gold: std({ color: 0xffc23d, metalness: 0.85, roughness: 0.25, emissive: 0x4a2e00, emissiveIntensity: 0.3 }),
    dome: { teal: std({ color: 0x14857a, metalness: 0.3, roughness: 0.35 }), blue: std({ color: 0x2554c7, metalness: 0.3, roughness: 0.35 }), gold: std({ color: 0xffc23d, metalness: 0.85, roughness: 0.25 }), green: std({ color: 0x0d5c46, metalness: 0.2, roughness: 0.4 }) },
    green: std({ color: 0x0d5c46, roughness: 0.5 }), wood: std({ color: 0x8a5a2b, roughness: 0.7 }),
    win: std({ color: 0x1a2c52, emissive: night ? 0xffb84a : 0x000000, emissiveIntensity: night ? 1.3 : 0 }),
    grass: std({ color: 0x4a9a55, roughness: 1 }), sand: std({ color: 0xe3c890, roughness: 1 }), road: std({ color: 0xe8d3a6, roughness: 1 }),
    water: std({ color: 0x5ec8f5, roughness: 0.1, emissive: 0x0a4a6a, emissiveIntensity: 0.4 }),
    trunk: std({ color: 0x7a4a1c }), leaf: std({ color: 0x2f9a4a, side: T.DoubleSide }),
    lamp: std({ color: 0xffcf4a, emissive: 0xffa21a, emissiveIntensity: night ? 2 : 0.5 }),
    ghost: new T.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }),
    flags: [0x0d5c46, 0xc0263e, 0xffc23d, 0x2554c7].map((c) => std({ color: c, side: T.DoubleSide })),
    flower: [0xff6b9a, 0xffd23f, 0xffffff, 0xff8c42].map((c) => std({ color: c })),
    noor: std({ color: 0xfff1c4, emissive: 0xffc860, emissiveIntensity: night ? 2.4 : 1 }),
  });
}

export function sky(sc, night) {
  const S = sc.S, { tex } = kit(S);
  const dusk = !night && sc.phase === 'dusk';
  S.background = tex(4, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); if (night) { g.addColorStop(0, '#071330'); g.addColorStop(0.7, '#1d3a78'); g.addColorStop(1, '#3a5aa0'); } else if (dusk) { g.addColorStop(0, '#3b4f8f'); g.addColorStop(0.55, '#f08a5d'); g.addColorStop(1, '#ffd08a'); } else { g.addColorStop(0, '#4f9fe8'); g.addColorStop(1, '#d9eeff'); } x.fillStyle = g; x.fillRect(0, 0, w, h); });
  S.add(new T.HemisphereLight(night ? 0x6d8cff : dusk ? 0xffc9a0 : 0xffffff, 0x8a6a3a, night ? 0.55 : dusk ? 0.8 : 1.1));
  const sun = new T.DirectionalLight(night ? 0xaac4ff : dusk ? 0xffa060 : 0xfff1d0, night ? 0.8 : dusk ? 1.5 : 2.2); sun.position.set(20, 32, 16); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 120 }); sun.shadow.camera.updateProjectionMatrix(); S.add(sun);
  if (night) { const p = []; for (let i = 0; i < 300; i++) { const th = Math.random() * 6.28, ph = 0.15 + Math.random() * 1.2; p.push(150 * Math.cos(th) * Math.cos(ph), 150 * Math.sin(ph), 150 * Math.sin(th) * Math.cos(ph)); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); S.add(new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 0.7 }))); }
}

/* ------------------------------------------------ القصر: ١٢ مرحلة تُبنى بالترتيب */
// st = { lv, mat: 0|1|2, dome: 'teal'|'blue'|'gold'|'green', name } ؛ ghost: يرسم المرحلة التالية شبحاً
export function buildPalace(sc, st, { detail = true, ghost = false, night = sc.night, onPart = null } = {}) {
  const K = kit(sc.S), M = mats(night), G = new T.Group(), lv = st.lv || 0, mi = Math.min(2, st.mat || 0);
  const STONE = M.stone[mi], TRIM = M.trim[mi], DOME = M.dome[st.dome] || M.dome.teal;
  const P = {};
  const part = (n, fn) => { const show = lv >= n, gh = ghost && n === lv + 1; if (!show && !gh) return; const g = new T.Group(); g.userData.stage = n; fn(g, gh ? M.ghost : null); if (gh) g.traverse((o) => { if (o.isMesh) { o.material = M.ghost; o.castShadow = false; } }); G.add(g); P[n] = g; onPart?.(n, g, gh); };
  const { box, add, arch, cren } = K, WX = 22, WZ = 17;
  part(1, (g) => { // الأساس والسور
    add(new T.CylinderGeometry(15.5, 15.5, 0.3, 48), M.grass, 0, -0.15, 0, g);
    for (const s of [-1, 1]) { box(WX, 1.4, 0.6, M.stone2, 0, 0.7, -WZ / 2, g); box(0.6, 1.4, WZ, M.stone2, s * WX / 2, 0.7, 0, g); box(8.6, 1.4, 0.6, M.stone2, s * 6.7, 0.7, WZ / 2, g); }
    box(12, 0.5, 8, TRIM, 0, 0.25, -2.5, g); box(2.4, 0.05, 9, M.sand, 0, 0.03, 9.5, g);
    if (detail) { cren(WX, 'x', 0, 1.65, -WZ / 2, M.stone2, g); cren(WZ, 'z', -WX / 2, 1.65, 0, M.stone2, g); cren(WZ, 'z', WX / 2, 1.65, 0, M.stone2, g); for (const s of [-1, 1]) cren(8, 'x', s * 7, 1.65, WZ / 2, M.stone2, g); }
  });
  part(2, (g) => { box(11, 4.4, 7, STONE, 0, 2.7, -2.5, g); arch(2, 3, M.green, 0, 0.5, 1.01, g); box(11.4, 0.35, 7.4, TRIM, 0, 5.05, -2.5, g); });
  part(3, (g) => { for (const x of [-3.6, -2.1, 2.1, 3.6]) { arch(0.85, 1.5, M.win, x, 1.6, 1.01, g, 0, 0.06); arch(0.85, 1.3, M.win, x, 3.4, 1.01, g, 0, 0.06); } for (const s of [-1, 1]) for (const z of [-4.5, -1]) { const a = arch(0.85, 1.4, M.win, s * 5.51, 2.2, z, g, s * Math.PI / 2, 0.06); a.position.x = s * 5.51; }
    box(3.2, 0.2, 1, TRIM, 0, 3.7, 1.4, g); if (detail) for (const x of [-1.4, -0.7, 0, 0.7, 1.4]) box(0.12, 0.5, 0.12, M.gold, x, 4, 1.85, g); });
  part(4, (g) => { cren(11, 'x', 0, 5.45, 1, STONE, g); cren(11, 'x', 0, 5.45, -6, STONE, g); cren(7, 'z', -5.5, 5.45, -2.5, STONE, g); cren(7, 'z', 5.5, 5.45, -2.5, STONE, g); });
  const tower = (g, x, z, h) => { box(2.2, h, 2.2, STONE, x, h / 2, z, g); box(2.6, 0.35, 2.6, TRIM, x, h + 0.1, z, g); if (detail) { for (const [dx, dz, ax] of [[0, 1.05, 'x'], [0, -1.05, 'x'], [1.05, 0, 'z'], [-1.05, 0, 'z']]) cren(2.4, ax, x + dx, h + 0.55, z + dz, STONE, g, 0.8); for (const y of [2.5, 4.5]) arch(0.55, 1, M.win, x, y, z + 1.11, g, 0, 0.05); } };
  part(5, (g) => { tower(g, -6, 1, 7.5); tower(g, 6, 1, 7.5); });
  part(6, (g) => { // بوابة السور واسم القصر
    for (const s of [-1, 1]) { box(1.6, 4.2, 1.6, STONE, s * 2.6, 2.1, WZ / 2, g); if (detail) cren(1.4, 'x', s * 2.6, 4.45, WZ / 2 + 0.55, STONE, g, 0.7); }
    box(3.6, 1, 1.4, STONE, 0, 3.6, WZ / 2, g); arch(3.2, 3.1, M.wood, 0, 0, WZ / 2 + 0.7, g);
    if (detail && st.name) { const t = K.tex(512, 96, (x, w, h) => { x.fillStyle = '#0d5c46'; x.fillRect(0, 0, w, h); x.strokeStyle = '#ffd666'; x.lineWidth = 6; x.strokeRect(4, 4, w - 8, h - 8); x.fillStyle = '#ffd666'; x.font = 'bold 50px "Noto Sans Arabic", sans-serif'; x.textAlign = 'center'; x.direction = 'rtl'; x.fillText('قصر ' + st.name, w / 2, 64); }); add(new T.PlaneGeometry(3, 0.55), new T.MeshBasicMaterial({ map: t }), 0, 3.75, WZ / 2 + 0.72, g); }
    const gate = new T.Group(); gate.userData.tap = { kind: 'gate' }; g.add(gate); box(3.4, 3.6, 0.4, new T.MeshBasicMaterial({ visible: false }), 0, 1.8, WZ / 2 + 0.8, gate);
  });
  part(7, (g) => { // الفناء
    add(new T.CylinderGeometry(1.5, 1.6, 0.45, 28), M.stone2, 0, 0.22, 5, g); const w = add(new T.CylinderGeometry(1.3, 1.3, 0.1, 28), M.water, 0, 0.46, 5, g); add(new T.CylinderGeometry(0.15, 0.2, 1, 10), STONE, 0, 0.9, 5, g);
    if (detail) { const jet = add(new T.ConeGeometry(0.35, 0.9, 12, 1, true), new T.MeshStandardMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.55 }), 0, 1.7, 5, g); jet.rotation.x = Math.PI; sc.anim.push((dt, t) => { jet.scale.y = 1 + Math.sin(t * 6) * 0.12; w.rotation.y += dt * 0.3; }); }
    for (const s of [-1, 1]) for (const z of [3, 7]) { box(0.12, 1.6, 0.12, TRIM, s * 1.6, 0.8, z, g); box(0.32, 0.42, 0.32, M.lamp, s * 1.6, 1.75, z, g); }
  });
  part(8, (g) => { add(new T.CylinderGeometry(1.6, 1.6, 0.9, 32), STONE, 0, 5.7, -2.5, g); add(new T.SphereGeometry(1.7, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), DOME, 0, 6.15, -2.5, g); add(new T.SphereGeometry(0.18, 12, 8), M.gold, 0, 8, -2.5, g); });
  part(9, (g) => { tower(g, -6, -6, 6.5); tower(g, 6, -6, 6.5); });
  part(10, (g) => { // الرايات والزخارف
    const flag = (x, y, z, i) => { box(0.07, 2.2, 0.07, TRIM, x, y + 1.1, z, g); const f = add(new T.PlaneGeometry(1.1, 0.7, 6, 1), M.flags[i % 4], x + 0.58, y + 1.85, z, g); f.rotation.y = 0.3; if (detail) { const p = f.geometry.attributes.position, base = p.array.slice(); sc.anim.push((dt, t) => { for (let k = 0; k < p.count; k++) { const xx = base[k * 3]; p.array[k * 3 + 2] = Math.sin(t * 4 + xx * 4) * 0.08 * (xx + 0.55); } p.needsUpdate = true; }); } };
    flag(-6, 7.8, 1, 0); flag(6, 7.8, 1, 2); flag(-2.6, 4.2, WZ / 2, 0); flag(2.6, 4.2, WZ / 2, 1);
    box(11.5, 0.18, 0.1, M.gold, 0, 4.6, 1.06, g); for (const x of [-4.5, 4.5]) add(new T.SphereGeometry(0.22, 12, 8), M.gold, x, 5.4, 1.1, g);
  });
  part(11, (g) => { // النخيل والزهور
    const palm = (x, z, h) => { add(new T.CylinderGeometry(0.16, 0.24, h, 8), M.trunk, x, h / 2, z, g); const top = new T.Group(); top.position.set(x, h, z); g.add(top); for (let i = 0; i < 8; i++) { const r = new T.Group(); r.rotation.y = i * 0.785; top.add(r); const l = box(0.5, 0.06, 2.2, M.leaf, 0, -0.35, 1.05, r); l.rotation.x = 0.45; } if (detail) { const ph = Math.random() * 6; sc.anim.push((dt, t) => { top.rotation.z = Math.sin(t * 1.2 + ph) * 0.05; }); } };
    for (const [x, z, h] of [[-8.5, 5, 3.8], [8.5, 5.5, 3.8], [-8.6, -1, 3.6], [8.4, -1.5, 3.6], [-4, 6.5, 3], [4.2, 6.8, 3]]) palm(x, z, h);
    if (detail) { const fg = new T.SphereGeometry(0.2, 8, 6); for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) add(fg, M.flower[i % 4], sx * (3 + (i % 6) * 0.45), 0.2, 2.6 + Math.floor(i / 6) * 0.5, g); }
  });
  part(12, (g) => { // قصر من نور
    for (const [x, z] of [[-6, 1], [6, 1], [-6, -6], [6, -6]]) add(new T.TorusGeometry(1.5, 0.08, 8, 32), M.noor, x, 8.4, z, g).rotation.x = Math.PI / 2;
    add(new T.TorusGeometry(1.75, 0.08, 8, 40), M.noor, 0, 6.2, -2.5, g).rotation.x = Math.PI / 2;
    if (detail) { const pts = []; for (let i = 0; i < 120; i++) pts.push((Math.random() - 0.5) * 20, 1 + Math.random() * 10, (Math.random() - 0.5) * 16); const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); const pp = new T.Points(pg, new T.PointsMaterial({ color: 0xffd666, size: 0.18, transparent: true, opacity: 0.9 })); g.add(pp); sc.anim.push((dt, t) => { pp.rotation.y = t * 0.08; pp.material.opacity = 0.6 + Math.sin(t * 2) * 0.3; }); }
  });
  return { G, P };
}

/* ------------------------------------------------ مبانٍ التوسعة (القطعة الثانية) */
export function buildExt(sc, n, { detail = true, ghost = false } = {}) {
  const K = kit(sc.S), M = mats(sc.night), G = new T.Group(), { box, add } = K;
  const part = (k, fn) => { if (n >= k) { const g = new T.Group(); fn(g); G.add(g); } else if (ghost && k === n + 1) { const g = new T.Group(); fn(g); g.traverse((o) => { if (o.isMesh) o.material = M.ghost; }); G.add(g); } };
  add(new T.CylinderGeometry(15.5, 15.5, 0.3, 48), M.grass, 0, -0.15, 0, G);
  part(1, (g) => { for (let i = 0; i < 9; i++) { const x = -8 + (i % 3) * 8, z = -6 + Math.floor(i / 3) * 6; add(new T.CylinderGeometry(0.18, 0.25, 3.4, 8), M.trunk, x, 1.7, z, g); for (let j = 0; j < 8; j++) { const r = new T.Group(); r.position.set(x, 3.4, z); r.rotation.y = j * 0.785; g.add(r); const l = box(0.5, 0.06, 2, M.leaf, 0, -0.3, 1, r); l.rotation.x = 0.45; } } });
  part(2, (g) => { box(8, 3, 4, M.wood, -4, 1.5, -2, g); box(8.6, 0.3, 4.6, M.trim[0], -4, 3.1, -2, g); for (const x of [-6, -4, -2]) { const h = new T.Group(); h.position.set(x, 0, 1.5); g.add(h); box(0.6, 0.9, 1.8, new T.MeshStandardMaterial({ color: [0x7a4a1c, 0xf5f5f5, 0x2b2b2b][(x + 6) / 2] }), 0, 1.2, 0, h); box(0.35, 0.9, 0.5, new T.MeshStandardMaterial({ color: 0x7a4a1c }), 0, 1.75, 0.9, h); for (const dx of [-0.2, 0.2]) for (const dz of [-0.6, 0.6]) box(0.14, 0.8, 0.14, M.trunk, dx, 0.4, dz, h); } });
  part(3, (g) => { const w = add(new T.CylinderGeometry(4.5, 4.5, 0.2, 40), M.water, 4, 0.1, 2, g); const br = box(1.4, 0.3, 9.5, M.wood, 4, 0.4, 2, g); br.rotation.y = 0.6; });
  part(4, (g) => { box(6, 4, 5, M.stone[1], 4, 2, -5, g); add(new T.SphereGeometry(1.6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.dome.gold, 4, 4, -5, g); K.arch(1.6, 2.6, M.green, 4, 0, -2.49, g); });
  return { G };
}

/* ------------------------------------------------ دار وقف المصاحف (مبنى وسط الخريطة) */
export function buildWaqfHouse(sc, { detail = true, fill = 0 } = {}) {
  const K = kit(sc.S), M = mats(sc.night), G = new T.Group(), { box, add, arch } = K, W = M.stone[1];
  box(16, 0.6, 14, M.stone2, 0, 0.3, 0, G);
  box(12, 6, 9, W, 0, 3.6, -1, G); box(12.6, 0.4, 9.6, M.gold, 0, 6.8, -1, G);
  add(new T.CylinderGeometry(3, 3, 1.2, 40), W, 0, 7.5, -1, G); add(new T.SphereGeometry(3.2, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), M.gold, 0, 8.1, -1, G); add(new T.CylinderGeometry(0.07, 0.07, 1.4, 8), M.gold, 0, 11.9, -1, G);
  for (const s of [-1, 1]) { add(new T.CylinderGeometry(0.7, 0.85, 12, 20), W, s * 7, 6.6, -4.5, G); const b = add(new T.TorusGeometry(0.9, 0.14, 8, 24), M.gold, s * 7, 9.5, -4.5, G); b.rotation.x = Math.PI / 2; add(new T.ConeGeometry(0.75, 2, 20), M.gold, s * 7, 13.6, -4.5, G); }
  arch(3, 4.6, M.green, 0, 0.6, 3.51, G);
  for (const x of [-4, -2.2, 2.2, 4]) arch(1.1, 2.4, M.win, x, 2, 3.51, G, 0, 0.06);
  // مصحف مفتوح فوق المدخل
  const bk = new T.Group(); bk.position.set(0, 5.6, 3.9); G.add(bk);
  for (const s of [-1, 1]) { const pg = box(1.5, 0.08, 1.9, new T.MeshStandardMaterial({ color: 0xfffaf0 }), s * 0.76, 0, 0, bk); pg.rotation.z = -s * 0.28; const cv = box(1.56, 0.06, 1.96, M.green, s * 0.76, -0.06, 0, bk); cv.rotation.z = -s * 0.28; }
  bk.rotation.x = -0.5;
  G.userData.tap = { kind: 'waqf' };
  return { G };
}

/* ------------------------------------------------ الخريطة: N×N قطعة، والوسط لدار الوقف */
export function plotXY(id, N, P = 34) { const [c, r] = id.split('_').map(Number); return [(c - (N - 1) / 2) * P, (r - (N - 1) / 2) * P]; }
export function buildMap(sc, { N, plots, me, sel, center, waqfFill = 0, lit = null }) {
  const K = kit(sc.S), M = mats(sc.night), P = 34, half = (N * P) / 2, { box, add } = K;
  sky(sc, sc.night);
  add(new T.CylinderGeometry(half * 1.5, half * 1.55, 2, 64), M.sand, 0, -1.2, 0, sc.S);
  const sea = add(new T.CircleGeometry(half * 4, 64), new T.MeshStandardMaterial({ color: 0x2b8fd6, roughness: 0.2 }), 0, -1.6, 0, sc.S); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = false;
  add(new T.CylinderGeometry(half * 1.38, half * 1.38, 0.3, 64), M.grass, 0, -0.25, 0, sc.S);
  for (let i = 0; i <= N; i++) { const o = (i - N / 2) * P; box(N * P + 3, 0.08, 3, M.road, 0, 0.05, o, sc.S); box(3, 0.08, N * P + 3, M.road, o, 0.05, 0, sc.S); }
  const tileG = new T.BoxGeometry(P - 4, 0.2, P - 4);
  const tm = { free: new T.MeshStandardMaterial({ color: 0x9fd3a8, transparent: true, opacity: 0.85 }), own: new T.MeshStandardMaterial({ color: 0x5fae6c }), mine: new T.MeshStandardMaterial({ color: 0x7cc98a, emissive: 0x0d5c46, emissiveIntensity: 0.25 }), sel: new T.MeshStandardMaterial({ color: 0xffd666, emissive: 0xffb000, emissiveIntensity: 0.7 }) };
  const pinG = new T.ConeGeometry(1, 2.4, 4), pinM = new T.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 });
  const byId = Object.fromEntries(plots.map((p) => [p.id, p])), labels = [], tiles = {};
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const id = c + '_' + r, [x, z] = plotXY(id, N, P);
    if (id === center) {
      box(P - 4, 0.3, P - 4, new T.MeshStandardMaterial({ color: 0xf3e3c3 }), x, 0.15, z, sc.S);
      const { G } = buildWaqfHouse(sc, { detail: true, fill: waqfFill }); G.position.set(x, 0, z); G.scale.setScalar(1.3); sc.S.add(G); sc.pick.push(G);
      labels.push({ p: [x, 22, z], html: '📖 دار وقف المصاحف', cls: 'w' }); continue;
    }
    const p = byId[id], mine = p && p.pn === me;
    const tile = add(tileG, id === sel ? tm.sel : mine ? tm.mine : p ? tm.own : tm.free, x, 0.1, z, sc.S); tile.userData.tap = { kind: 'plot', id }; sc.pick.push(tile); tiles[id] = tile;
    if (p) {
      const { G } = p.main ? buildExt(sc, p.ext || 0, { detail: false }) : buildPalace(sc, { lv: p.lv || 0, mat: p.mat, dome: p.dome, name: '' }, { detail: false });
      // ليلاً: نوافذ قصر من لم يتدرّب اليوم مطفأة
      if (sc.night && lit && !lit.has(p.pn)) { const off = (MATS.off ||= new T.MeshStandardMaterial({ color: 0x1a2340, roughness: 0.6 })); G.traverse((o) => { if (o.isMesh && o.material === M.win) o.material = off; }); }
      mergeStatic(G); G.scale.setScalar(p.main ? 0.95 : 1.05); G.position.set(x, 0, z); G.traverse((o) => (o.castShadow = o.receiveShadow = false));
      G.userData.tap = { kind: 'plot', id }; sc.S.add(G); sc.pick.push(G);
      if (!p.main) { const g = buildGarden(p.sk); if (g) { g.position.set(x, 0, z); sc.S.add(g); } }
      const likes = Object.keys(p.likes || {}).length;
      labels.push({ id, p: [x, (p.lv || 0) >= 5 ? 11 : 5, z], html: `${mine ? '⭐ ' : ''}${esc(first(p.name))}${p.main ? ' (توسعة)' : ''}${likes ? ` <small>❤${AR(likes)}</small>` : ''}`, cls: mine ? 'me' : '' });
    } else { const pin = add(pinG, pinM, x, 1.6, z, sc.S); pin.rotation.x = Math.PI; pin.castShadow = false; }
  }
  sc.setLabels(labels);
  return { tiles, P };
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const first = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).join(' ');

/* ------------------------------------------------ داخل القصر */
// items: { rug, majlis: 0..3, dallah, shelf: 0..2, plaque, chand, lanterns, trophy, certw } ؛ stats: { cups, certs, waqf }
export const ROOM_VIEWS = { majlis: { tx: -4, ty: 1.4, tz: 0.5, ang: 0.9, el: 0.25, dist: 9 }, library: { tx: 0, ty: 2.4, tz: -5, ang: 0.15, el: 0.15, dist: 10 }, trophy: { tx: 6, ty: 2.2, tz: -1.5, ang: -1.2, el: 0.18, dist: 9 }, all: { tx: 0, ty: 2.4, tz: -1, ang: 0.35, el: 0.32, dist: 15 } };
export function buildInterior(sc, items = {}, stats = {}) {
  const K = kit(sc.S), M = mats(false), S = sc.S, { box, add, arch, tex } = K, std = K.std;
  S.background = new T.Color(0x1a1208);
  S.add(new T.HemisphereLight(0xfff1d6, 0x3a2a14, items.chand ? 0.8 : 0.6));
  const key = new T.PointLight(0xffd59a, items.chand ? 110 : 60, 30); key.position.set(0, 6.2, 0); key.castShadow = true; S.add(key);
  const fill = new T.DirectionalLight(0xffffff, 0.5); fill.position.set(4, 8, 10); S.add(fill);
  const W = 14, D = 12, H = 7;
  add(new T.PlaneGeometry(W, D), std({ map: tex(512, 512, (x) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#efe6d4' : '#dcccad'; x.fillRect(i * 64, j * 64, 64, 64); } }), roughness: 0.3 }), 0, 0, 0, S).rotation.x = -Math.PI / 2;
  const wall = std({ color: 0xf3e6cc, roughness: 0.9 });
  box(W, H, 0.3, wall, 0, H / 2, -D / 2, S); box(0.3, H, D, wall, -W / 2, H / 2, 0, S); box(0.3, H, D, wall, W / 2, H / 2, 0, S); box(W, 0.4, D, std({ color: 0xe9d6ad }), 0, H, 0, S);
  const band = tex(1024, 64, (x, w, h) => { x.fillStyle = '#0d5c46'; x.fillRect(0, 0, w, h); x.strokeStyle = '#e8b84a'; x.lineWidth = 3; for (let i = 0; i < w; i += 48) { x.save(); x.translate(i + 24, 32); x.rotate(Math.PI / 4); x.strokeRect(-12, -12, 24, 24); x.restore(); x.strokeRect(i + 12, 20, 24, 24); } });
  add(new T.PlaneGeometry(W, 0.55), std({ map: band }), 0, 5.6, -D / 2 + 0.16, S); for (const s of [-1, 1]) { const b = add(new T.PlaneGeometry(D, 0.55), std({ map: band }), s * (W / 2 - 0.16), 5.6, 0, S); b.rotation.y = -s * Math.PI / 2; }
  for (const s of [-1, 1]) for (const z of [-3.5, 0, 3.5]) { add(new T.CylinderGeometry(0.22, 0.26, 4.6, 16), M.stone[0], s * 5.6, 2.3, z, S); box(0.6, 0.3, 0.6, M.gold, s * 5.6, 4.7, z, S); }
  const tap = (o, kind) => { o.userData.tap = { kind }; sc.pick.push(o); return o; };
  // السجادة
  if (items.rug) { const rug = add(new T.PlaneGeometry(7, 5), std({ map: tex(512, 360, (x, w, h) => { x.fillStyle = '#8f1d2c'; x.fillRect(0, 0, w, h); x.strokeStyle = '#e8b84a'; x.lineWidth = 14; x.strokeRect(18, 18, w - 36, h - 36); x.lineWidth = 4; x.strokeRect(44, 44, w - 88, h - 88); x.fillStyle = '#1d3f7a'; x.beginPath(); for (let k = 0; k < 8; k++) { const an = (k * Math.PI) / 4; x.lineTo(w / 2 + Math.cos(an) * 90, h / 2 + Math.sin(an) * 90); x.lineTo(w / 2 + Math.cos(an + 0.39) * 50, h / 2 + Math.sin(an + 0.39) * 50); } x.fill(); }) }), 0, 0.01, 0.8, S); rug.rotation.x = -Math.PI / 2; rug.castShadow = false; }
  // المكتبة: رف أو رفان
  const shelfN = Math.min(2, items.shelf || 0);
  for (let k = 0; k < shelfN; k++) { const sx = k === 0 ? 1 : -1, x0 = sx * 3.6, g = new T.Group(); S.add(g); tap(g, 'library');
    box(4.2, 4.4, 0.15, M.wood, x0, 2.4, -D / 2 + 0.25, g); for (const e of [-1, 1]) box(0.12, 4.4, 0.7, M.wood, x0 + e * 2.05, 2.4, -D / 2 + 0.5, g);
    for (let r = 0; r < 4; r++) { box(4, 0.08, 0.55, std({ color: 0x5a3818 }), x0, 0.9 + r * 1.05, -D / 2 + 0.55, g); let x = x0 - 1.8, i = 0; while (x < x0 + 1.75) { const w = 0.12 + ((i * 37) % 9) / 100, h = 0.55 + ((i * 53) % 30) / 100, isM = r === 1; box(w, isM ? 0.7 : h, 0.38, isM ? std({ color: 0x0d5c46 }) : std({ color: [0x8f1d2c, 0x1d3f7a, 0x6b4a1c, 0x2f6b4a, 0x9a6a1c][i % 5] }), x + w / 2, 0.95 + r * 1.05 + (isM ? 0.35 : h / 2), -D / 2 + 0.55, g); if (isM) box(w * 0.6, 0.1, 0.39, M.gold, x + w / 2, 0.95 + r * 1.05 + 0.4, -D / 2 + 0.55, g); x += w + 0.03; i++; } } }
  if (stats.waqf) { const wm = std({ color: 0xffc23d, metalness: 0.7, roughness: 0.3, emissive: 0x5a3800, emissiveIntensity: 0.5 }); box(0.5, 0.7, 0.36, wm, 0, 1.3, -D / 2 + 0.6, S); }
  // لوحة الآية
  if (items.plaque) { arch(1.8, 3.2, M.green, 0, 0.6, -D / 2 + 0.2, S, 0, 0.08); const ay = tex(256, 160, (x, w) => { x.fillStyle = '#0d5c46'; x.fillRect(0, 0, w, 160); x.fillStyle = '#ffd666'; x.font = 'bold 30px "Noto Naskh Arabic", serif'; x.textAlign = 'center'; x.direction = 'rtl'; x.fillText('وَقُل رَّبِّ', w / 2, 70); x.fillText('زِدْنِي عِلْمًا', w / 2, 115); }); add(new T.PlaneGeometry(1.5, 0.95), new T.MeshBasicMaterial({ map: ay }), 0, 2.4, -D / 2 + 0.3, S); }
  // المجلس بدرجاته
  const mj = items.majlis || 0;
  if (mj) { const g = new T.Group(); S.add(g); tap(g, 'majlis'); const col = [0, 0x8f1d2c, 0x9a5b2b, 0xb8860b][mj], back = std({ color: col, metalness: mj === 3 ? 0.4 : 0, roughness: 0.6 }), seat = std({ color: col }); const acc = mj >= 2 ? M.gold : M.trim[0];
    for (const z of [-3.5, -1.5, 0.5, 2.5]) { box(1.1, 0.45, 1.9, seat, -6.2, 0.23, z, g); box(0.35, 0.9, 1.9, back, -6.65, 0.7, z, g); box(0.5, 0.4, 0.5, acc, -6.0, 0.62, z - 0.6, g); } }
  if (items.dallah) { add(new T.CylinderGeometry(0.8, 0.8, 0.08, 24), M.gold, -3.6, 0.35, 0.5, S); add(new T.CylinderGeometry(0.06, 0.06, 0.3, 8), M.trim[0], -3.6, 0.15, 0.5, S); add(new T.LatheGeometry([[0, 0], [0.18, 0], [0.22, 0.15], [0.12, 0.35], [0.08, 0.45], [0.14, 0.55], [0, 0.62]].map(([a, b]) => new T.Vector2(a, b)), 24), M.gold, -3.4, 0.39, 0.4, S); }
  // قاعة الأوسمة: الكؤوس بعدد ألقابه، والشهادات بعدد شهاداته
  if (items.trophy) { const g = new T.Group(); S.add(g); tap(g, 'trophy'); box(0.5, 3.2, 5, M.wood, 6.6, 1.9, -1.5, g); for (const y of [1.05, 2.25]) box(0.6, 0.07, 5, std({ color: 0x5a3818 }), 6.35, y, -1.5, g);
    const cupG = new T.LatheGeometry([[0, 0], [0.2, 0], [0.2, 0.05], [0.06, 0.1], [0.06, 0.3], [0.25, 0.45], [0.28, 0.75], [0, 0.72]].map(([a, b]) => new T.Vector2(a, b)), 20);
    const n = Math.min(6, stats.cups || 0); for (let i = 0; i < n; i++) add(cupG, M.gold, 6.3, i < 3 ? 1.1 : 2.3, -3.2 + (i % 3) * 1.7, g); }
  if (items.certw) { const n = Math.min(3, Math.max(1, stats.certs || 0)); for (let i = 0; i < 3; i++) { const has = i < (stats.certs || 0), col = ['#c99a1d', '#8f8f8f', '#0d5c46'][i]; const t = tex(256, 180, (x, w, h) => { x.fillStyle = has ? '#fffaf0' : '#f3efe6'; x.fillRect(0, 0, w, h); x.strokeStyle = has ? col : '#ccc'; x.lineWidth = 12; x.strokeRect(6, 6, w - 12, h - 12); x.fillStyle = has ? col : '#aaa'; x.font = 'bold 28px "Noto Sans Arabic", sans-serif'; x.textAlign = 'center'; x.direction = 'rtl'; x.fillText(has ? 'شهادة تقدير' : 'شهادتك القادمة', w / 2, 98); }); const p = add(new T.PlaneGeometry(1.4, 1), new T.MeshBasicMaterial({ map: t }), W / 2 - 0.18, 4.1, -3.2 + i * 1.7, S); p.rotation.y = -Math.PI / 2; } void n; }
  if (items.chand) { const ch = new T.Group(); ch.position.set(0, 5.6, 0.6); S.add(ch); box(0.05, 1.2, 0.05, M.gold, 0, 0.6, 0, ch); add(new T.TorusGeometry(1, 0.05, 8, 32), M.gold, 0, 0, 0, ch).rotation.x = Math.PI / 2; for (let i = 0; i < 10; i++) { const an = (i / 10) * 6.28; add(new T.SphereGeometry(0.11, 10, 8), std({ color: 0xfff1c4, emissive: 0xffc860, emissiveIntensity: 3 }), Math.cos(an), 0.05, Math.sin(an), ch); } sc.anim.push((dt) => { ch.rotation.y += dt * 0.1; }); }
  if (items.lanterns) for (const [x, z] of [[-6.8, -5], [6.8, 3.5], [-6.8, 4]]) add(new T.CylinderGeometry(0.18, 0.14, 0.45, 6), std({ color: 0xffcf4a, emissive: 0xffa21a, emissiveIntensity: 2 }), x, 3.5, z, S);
}

/* ------------------------------------------------ داخل دار الوقف: رفوف تمتلئ بالمصاحف */
export function buildWaqfHall(sc, fill = 0, units = 50) {
  const K = kit(sc.S), M = mats(false), S = sc.S, { box, add, arch, tex } = K, std = K.std, done = fill >= 1;
  S.background = new T.Color(0x20170c);
  S.add(new T.HemisphereLight(0xfff1d6, 0x3a2a14, 0.75));
  const key = new T.PointLight(0xffd59a, done ? 140 : 80, 30); key.position.set(0, 6, 2); key.castShadow = true; S.add(key);
  const dl = new T.DirectionalLight(0xffffff, 0.5); dl.position.set(3, 6, 10); S.add(dl);
  const W = 16, D = 10, H = 7.5;
  add(new T.PlaneGeometry(W, D), std({ map: tex(512, 320, (x, w) => { for (let r = 0; r < 8; r++) { x.fillStyle = r % 2 ? '#7a1626' : '#8f1d2c'; x.fillRect(0, r * 40, w, 40); x.strokeStyle = '#d9a640'; x.lineWidth = 2; for (let i = 0; i < w; i += 40) { x.beginPath(); x.moveTo(i + 6, r * 40 + 36); x.lineTo(i + 6, r * 40 + 14); x.arc(i + 20, r * 40 + 14, 14, Math.PI, 0); x.lineTo(i + 34, r * 40 + 36); x.stroke(); } } }), roughness: 0.9 }), 0, 0, 0, S).rotation.x = -Math.PI / 2;
  const wall = std({ color: 0xf3e6cc, roughness: 0.9 });
  box(W, H, 0.3, wall, 0, H / 2, -D / 2, S); box(0.3, H, D, wall, -W / 2, H / 2, 0, S); box(0.3, H, D, wall, W / 2, H / 2, 0, S);
  arch(2.6, 4.6, std({ color: 0x0d5c46 }), 0, 0, -D / 2 + 0.16, S); arch(2.1, 4.1, std({ color: 0xc99a1d, metalness: 0.6, roughness: 0.3 }), 0, 0.2, -D / 2 + 0.2, S); arch(1.8, 3.8, std({ color: 0x0b4a38 }), 0, 0.3, -D / 2 + 0.24, S);
  const band = tex(1600, 90, (x, w, h) => { x.fillStyle = '#0d5c46'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd666'; x.font = 'bold 50px "Noto Naskh Arabic", serif'; x.textAlign = 'center'; x.direction = 'rtl'; x.fillText('إِنَّ الَّذِينَ يَتْلُونَ كِتَابَ اللَّهِ … يَرْجُونَ تِجَارَةً لَّن تَبُورَ', w / 2, 62); });
  add(new T.PlaneGeometry(W - 1, 0.9), std({ map: band }), 0, 6.3, -D / 2 + 0.17, S);
  const mush = std({ color: 0x0d5c46, roughness: 0.5 }), gold = std({ color: 0xffc23d, metalness: 0.8, roughness: 0.3 }), ghost = new T.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.18 }), wood = M.wood, dark = std({ color: 0x5a3818 });
  const slots = []; for (const sx of [-1, 1]) { const x0 = sx * 4.6; box(5.4, 5, 0.2, wood, x0, 2.6, -D / 2 + 0.3, S); for (const e of [-1, 1]) box(0.15, 5, 0.8, wood, x0 + e * 2.65, 2.6, -D / 2 + 0.6, S);
    for (let r = 0; r < 5; r++) { box(5.3, 0.08, 0.75, dark, x0, 0.35 + r, -D / 2 + 0.62, S); for (let i = 0; i < 22; i++) slots.push([x0 - 2.45 + i * 0.232, 0.35 + r + 0.38, -D / 2 + 0.62]); } }
  slots.sort((a, b) => a[1] - b[1] || Math.abs(a[0]) - Math.abs(b[0]));
  const nFull = Math.round(slots.length * Math.min(1, fill)), bg = new T.BoxGeometry(0.2, 0.66, 0.5), bandG = new T.BoxGeometry(0.205, 0.08, 0.51);
  slots.forEach(([x, y, z], i) => { if (i < nFull) { add(bg, mush, x, y, z, S); add(bandG, gold, x, y + 0.16, z, S); add(bandG, gold, x, y - 0.2, z, S); } else add(bg, ghost, x, y, z, S).castShadow = false; });
  const rahl = new T.Group(); rahl.position.set(0, 0, 0.8); S.add(rahl);
  for (const s of [-1, 1]) { const p = box(0.08, 1.3, 1.1, wood, s * 0.35, 0.65, 0, rahl); p.rotation.z = s * 0.5; }
  const book = new T.Group(); book.position.set(0, 1.22, 0); rahl.add(book);
  for (const s of [-1, 1]) { const pg = box(0.75, 0.04, 0.95, std({ color: 0xfffaf0 }), s * 0.38, 0, 0, book); pg.rotation.z = -s * 0.22; const cv = box(0.78, 0.03, 0.98, mush, s * 0.38, -0.03, 0, book); cv.rotation.z = -s * 0.22; }
  const ch = new T.Group(); ch.position.set(0, 5.4, 1.2); S.add(ch); box(0.05, 2, 0.05, gold, 0, 1, 0, ch); add(new T.TorusGeometry(1.3, 0.05, 8, 40), gold, 0, 0, 0, ch).rotation.x = Math.PI / 2;
  for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.28; add(new T.SphereGeometry(0.12, 10, 8), std({ color: 0xfff1c4, emissive: 0xffc860, emissiveIntensity: done ? 4 : 2.2 }), Math.cos(a) * 1.3, 0.05, Math.sin(a) * 1.3, ch); }
  sc.anim.push((dt) => { ch.rotation.y += dt * 0.08; });
  if (done) { const pts = []; for (let i = 0; i < 300; i++) pts.push((Math.random() - 0.5) * 14, Math.random() * 7, (Math.random() - 0.5) * 6); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); const pp = new T.Points(g, new T.PointsMaterial({ color: 0xffd666, size: 0.08 })); S.add(pp); sc.anim.push((dt, t) => { pp.rotation.y = t * 0.05; }); }
  void units;
}

/** حركة بناء: الجزء ينزل من الأعلى ويكبر، مع غبار */
export function buildAnim(sc, g) {
  const y0 = g.position.y; g.position.y = y0 + 6; g.scale.setScalar(0.6); let t = 0;
  const dust = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(Array.from({ length: 240 }, () => (Math.random() - 0.5) * 10), 3)), new T.PointsMaterial({ color: 0xd9c49a, size: 0.25, transparent: true, opacity: 0 }));
  sc.S.add(dust);
  sc.anim.push((dt) => { t += dt; const k = Math.min(1, t / 0.9), e = 1 - (1 - k) ** 3; g.position.y = y0 + 6 * (1 - e); g.scale.setScalar(0.6 + 0.4 * e); if (k >= 1) { dust.material.opacity = Math.max(0, 0.8 - (t - 0.9) * 0.8); dust.scale.setScalar(1 + (t - 0.9)); if (t > 2) { sc.S.remove(dust); return false; } } });
}

/** يدمج أجزاء المبنى حسب الخامة لتخفيف الرسم في الخريطة */
export function mergeStatic(G) {
  G.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(G.matrixWorld).invert(), groups = new Map();
  G.traverse((o) => { if (!o.isMesh || o.material?.map) return; const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld)); const k = o.material.uuid; if (!groups.has(k)) groups.set(k, { m: o.material, gs: [] }); groups.get(k).gs.push(g); });
  const keep = []; G.traverse((o) => { if (o.isMesh && o.material?.map) keep.push(o); });
  const tap = G.userData.tap; G.clear(); G.userData.tap = tap;
  for (const { m, gs } of groups.values()) {
    let n = 0; gs.forEach((g) => (n += g.attributes.position.count));
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
    gs.forEach((g) => { pos.set(g.attributes.position.array, o * 3); if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; g.dispose(); });
    const bg = new T.BufferGeometry(); bg.setAttribute('position', new T.BufferAttribute(pos, 3)); bg.setAttribute('normal', new T.BufferAttribute(nor, 3));
    const mesh = new T.Mesh(bg, m); G.add(mesh);
  }
  keep.forEach((o) => G.add(o));
  return G;
}

/* ------------------------------------------------ 🎉 المؤثرات: دعابات الزملاء واحتفالات الخريطة (لا تهدم شيئاً) */
let DOT = null;
const dotTex = () => DOT || (DOT = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(0.4, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); const t = new T.CanvasTexture(c); return t; })());
const CANDY = [0xff4d8d, 0xffd23f, 0x4ade80, 0x60a5fa, 0xc084fc, 0xff8c42, 0xffffff];
const FIRE = [[0xffd23f, 0xff8c42], [0x60a5fa, 0xffffff], [0xff4d8d, 0xffd23f], [0x4ade80, 0xa7f3d0], [0xc084fc, 0xff4d8d]];
/** p = [x, z] موضع القصر، وارتفاع القصر نحو ١٥ */
export function fxKit(sc) {
  const S = sc.S, std = (o) => new T.MeshStandardMaterial(o), live = [];
  const own = (o) => { S.add(o); live.push(o); return o; };
  const kill = (o) => { S.remove(o); o.traverse?.((q) => { q.geometry?.dispose?.(); q.material?.dispose?.(); }); };
  /** انفجار جزيئات ملونة */
  function burst(x, y, z, { n = 150, colors = CANDY, speed = 13, life = 1.9, size = 1.3, grav = -7, add = true } = {}) {
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = new Float32Array(n * 3), c = new T.Color();
    for (let i = 0; i < n; i++) {
      pos.set([x, y, z], i * 3);
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, r = Math.sqrt(1 - u * u), v = speed * (0.55 + Math.random() * 0.45);
      vel.set([r * Math.cos(th) * v, u * v, r * Math.sin(th) * v], i * 3);
      c.set(colors[i % colors.length]); col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3));
    const m = new T.PointsMaterial({ size, map: dotTex(), vertexColors: true, transparent: true, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending });
    const P = new T.Points(g, m); S.add(P); let t = 0;
    sc.anim.push((dt) => {
      t += dt; const k = Math.pow(0.985, dt * 60);
      for (let i = 0; i < n; i++) { vel[i * 3 + 1] += grav * dt; for (let j = 0; j < 3; j++) { vel[i * 3 + j] *= k; pos[i * 3 + j] += vel[i * 3 + j] * dt; } }
      g.attributes.position.needsUpdate = true; m.opacity = Math.max(0, 1 - (t / life) ** 2);
      if (t >= life) { S.remove(P); g.dispose(); m.dispose(); return false; }
    });
  }
  /** صاروخ ينطلق بقوس من a إلى b ثم ينفجر حلوى */
  function rocket(a, b, done) {
    const R = new T.Group(), body = std({ color: 0xffffff, metalness: 0.2, roughness: 0.4 }), red = std({ color: 0xe11d48 });
    R.add(new T.Mesh(new T.CylinderGeometry(0.7, 0.7, 3.2, 16), body));
    const nose = new T.Mesh(new T.ConeGeometry(0.7, 1.4, 16), red); nose.position.y = 2.3; R.add(nose);
    for (let i = 0; i < 3; i++) { const f = new T.Mesh(new T.BoxGeometry(0.1, 1.1, 0.9), red); const an = (i / 3) * 6.283; f.position.set(Math.cos(an) * 0.7, -1.3, Math.sin(an) * 0.7); f.rotation.y = -an; R.add(f); }
    const win = new T.Mesh(new T.SphereGeometry(0.32, 12, 8), std({ color: 0x60a5fa, emissive: 0x1d4ed8, emissiveIntensity: 0.6 })); win.position.set(0, 0.6, 0.62); R.add(win);
    own(R); R.scale.setScalar(1.3);
    const p0 = new T.Vector3(a[0], 4, a[1]), p1 = new T.Vector3(b[0], 17, b[1]), h = 26 + p0.distanceTo(p1) * 0.25, dur = 1.6 + p0.distanceTo(p1) / 120;
    let t = 0, last = 0; const at = (k) => new T.Vector3().lerpVectors(p0, p1, k).setY(p0.y + (p1.y - p0.y) * k + h * 4 * k * (1 - k));
    sc.anim.push((dt) => {
      t += dt; const k = Math.min(1, t / dur), P = at(k), Q = at(Math.min(1, k + 0.02));
      R.position.copy(P); R.lookAt(Q); R.rotateX(Math.PI / 2);
      if (t - last > 0.04) { last = t; burst(P.x, P.y, P.z, { n: 6, colors: [0xffd23f, 0xff8c42, 0xcccccc], speed: 2, life: 0.7, size: 1.2, grav: 1 }); }
      if (k >= 1) { kill(R); burst(p1.x, p1.y + 2, p1.z, { n: 220, colors: CANDY, speed: 15, life: 2.4, size: 1.5, grav: -6, add: false }); candies(b); done?.(); return false; }
    });
  }
  /** حلوى ملونة تتساقط حول القصر وتبقى */
  function candies(p, n = 40, inst = false) {
    const G = own(new T.Group()); G.position.set(p[0], 0, p[1]);
    const geo = new T.SphereGeometry(0.45, 8, 6), ms = CANDY.slice(0, 6).map((c) => std({ color: c, roughness: 0.3 }));
    const L = []; for (let i = 0; i < n; i++) { const m = new T.Mesh(geo, ms[i % ms.length]); const an = Math.random() * 6.283, r = 6 + Math.random() * 9; m.position.set(Math.cos(an) * r, inst ? 0.5 : 18 + Math.random() * 8, Math.sin(an) * r); m.scale.set(1, 0.6, 1); G.add(m); L.push([m, 2 + Math.random() * 3]); }
    sc.anim.push((dt) => { let go = false; L.forEach(([m, v]) => { if (m.position.y > 0.5) { m.position.y = Math.max(0.5, m.position.y - v * dt * 4); go = true; } }); return go; });
  }
  /** بالون رسالة يحوم فوق القصر */
  function balloon(p, html, { color = 0xff4d8d, appear = true } = {}) {
    const B = own(new T.Group()), y1 = 21;
    const ball = new T.Mesh(new T.SphereGeometry(2.2, 24, 18), std({ color, roughness: 0.25, metalness: 0.1 })); ball.scale.set(1, 1.18, 1); B.add(ball);
    const knot = new T.Mesh(new T.ConeGeometry(0.35, 0.6, 8), ball.material); knot.position.y = -2.7; knot.rotation.x = Math.PI; B.add(knot);
    const str = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 6, 4), std({ color: 0xffffff })); str.position.y = -5.9; B.add(str);
    const card = new T.Mesh(new T.BoxGeometry(2.4, 1.5, 0.1), std({ color: 0xfffaf0 })); card.position.y = -9; B.add(card);
    B.position.set(p[0] + 5, appear ? 0 : y1, p[1] + 3);
    const L = html ? sc.addLabel({ p: [p[0] + 5, y1 + 4, p[1] + 3], html, cls: 'fx' }) : null;
    let t = 0;
    sc.anim.push((dt) => { t += dt; B.position.y = Math.min(y1, appear ? t * 9 : y1) + Math.sin(t * 1.6) * 0.6; B.rotation.y = Math.sin(t * 0.7) * 0.3; if (L) L.p[1] = B.position.y + 4; return B.parent === S; });
    return B;
  }
  /** حمامة تطير من a إلى b وتقف فوق القصر */
  function pigeon(a, b, html, inst = false) {
    const P = own(new T.Group()), w = std({ color: 0xffffff, roughness: 0.6, side: T.DoubleSide });
    const bd = new T.Mesh(new T.SphereGeometry(0.9, 14, 10), w); bd.scale.set(1.5, 0.9, 0.9); P.add(bd);
    const hd = new T.Mesh(new T.SphereGeometry(0.55, 12, 8), w); hd.position.set(1.3, 0.5, 0); P.add(hd);
    const bk = new T.Mesh(new T.ConeGeometry(0.18, 0.5, 6), std({ color: 0xffa21a })); bk.position.set(1.85, 0.45, 0); bk.rotation.z = -Math.PI / 2; P.add(bk);
    const env = new T.Mesh(new T.BoxGeometry(0.9, 0.6, 0.1), std({ color: 0xffe08a })); env.position.set(0.2, -0.9, 0); P.add(env);
    const wings = [-1, 1].map((sd) => { const g = new T.Group(); const m = new T.Mesh(new T.PlaneGeometry(1.6, 2.4), w); m.position.z = sd * 1.2; m.rotation.x = Math.PI / 2; g.add(m); P.add(g); return [g, sd]; });
    P.scale.setScalar(1.4);
    const p0 = new T.Vector3(a[0], 20, a[1]), p1 = new T.Vector3(b[0], 17.5, b[1]), dur = inst ? 0.01 : 2.2 + p0.distanceTo(p1) / 70;
    let t = 0, L = null;
    sc.anim.push((dt) => {
      t += dt; const k = Math.min(1, t / dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      P.position.lerpVectors(p0, p1, e); P.position.y += Math.sin(k * Math.PI) * 10;
      if (k < 1) P.lookAt(p1.x, P.position.y, p1.z), P.rotateY(-Math.PI / 2);
      const flap = k < 1 ? Math.sin(t * 18) * 0.8 : Math.sin(t * 3) * 0.08 + 0.15;
      wings.forEach(([g, sd]) => (g.rotation.x = sd * flap));
      if (k >= 1 && html && !L) L = sc.addLabel({ p: [p1.x, p1.y + 4, p1.z], html, cls: 'fx' });
      return P.parent === S;
    });
    return P;
  }
  /** مطر ورود يتساقط ويبقى على الأرض */
  function roses(p, n = 90, inst = false) {
    const G = own(new T.Group()); G.position.set(p[0], 0, p[1]);
    const geo = new T.PlaneGeometry(0.7, 0.5), ms = [0xe11d48, 0xff6b9a, 0xffffff, 0xf43f5e].map((c) => std({ color: c, side: T.DoubleSide, roughness: 0.7 }));
    const L = []; for (let i = 0; i < n; i++) { const m = new T.Mesh(geo, ms[i % 4]); const an = Math.random() * 6.283, r = Math.random() * 14; m.position.set(Math.cos(an) * r, inst ? 0.3 : 22 + Math.random() * 22, Math.sin(an) * r); m.rotation.set(Math.random() * 6, Math.random() * 6, 0); G.add(m); L.push([m, 2 + Math.random() * 2, Math.random() * 6]); }
    let t = 0;
    sc.anim.push((dt) => { t += dt; let go = false; L.forEach(([m, v, ph]) => { if (m.position.y > 0.3) { m.position.y = Math.max(0.3, m.position.y - v * dt * 2.2); m.position.x += Math.sin(t * 2 + ph) * dt * 1.5; m.rotation.x += dt * 2; m.rotation.z += dt * 1.3; go = true; } else { m.rotation.set(-Math.PI / 2, 0, ph); } }); return go; });
  }
  /** بالون ماء يسقط على القصر، ثم مظلة فوقه */
  function water(p, done) {
    const b = own(new T.Mesh(new T.SphereGeometry(1.4, 16, 12), std({ color: 0x38bdf8, transparent: true, opacity: 0.85, roughness: 0.1 })));
    b.position.set(p[0], 45, p[1]); let t = 0;
    sc.anim.push((dt) => { t += dt; b.position.y -= dt * (10 + t * 18); b.scale.set(1, 1.15 + Math.sin(t * 20) * 0.08, 1); if (b.position.y <= 16) { kill(b); burst(p[0], 16, p[1], { n: 180, colors: [0x38bdf8, 0xbae6fd, 0xffffff, 0x0ea5e9], speed: 11, life: 1.4, size: 1.2, grav: -18, add: false }); umbrella(p); done?.(); return false; } });
  }
  function umbrella(p) {
    const U = own(new T.Group()); U.position.set(p[0], 14.5, p[1]);
    const top = new T.Mesh(new T.SphereGeometry(9, 16, 6, 0, 6.283, 0, Math.PI / 2.4), new T.MeshStandardMaterial({ color: 0x38bdf8, side: T.DoubleSide, roughness: 0.5 }));
    top.scale.y = 0.5; U.add(top);
    const pole = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 4, 6), std({ color: 0x334155 })); pole.position.y = -1; U.add(pole);
    for (let i = 0; i < 8; i++) { const s = new T.Mesh(new T.SphereGeometry(9.05, 2, 6, (i / 8) * 6.283, 0.39, 0, Math.PI / 2.4), new T.MeshStandardMaterial({ color: 0xffffff, side: T.DoubleSide })); s.scale.y = 0.5; U.add(s); }
    let t = 0; U.scale.setScalar(0.01);
    sc.anim.push((dt) => { t += dt; U.scale.setScalar(Math.min(1, t * 2)); U.rotation.y += dt * 0.2; return U.parent === S; });
  }
  /** ألعاب نارية فوق قصر: loop = تتكرر ما دام المشهد مفتوحاً */
  function fireworks(p, { n = 4, big = true, loop = false } = {}) {
    let t = 0, next = 0, shot = 0;
    sc.anim.push((dt) => {
      t += dt;
      if (t >= next) {
        const c = FIRE[Math.floor(Math.random() * FIRE.length)], x = p[0] + (Math.random() - 0.5) * 14, z = p[1] + (Math.random() - 0.5) * 14, y = (big ? 32 : 24) + Math.random() * 10;
        // ذيل صاعد ثم انفجار
        let k = 0; const y0 = 14;
        sc.anim.push((d2) => { k += d2 / 0.6; burst(x, y0 + (y - y0) * Math.min(1, k), z, { n: 3, colors: [0xffe9a8], speed: 1, life: 0.4, size: 0.9, grav: 0 }); if (k >= 1) { burst(x, y, z, { n: big ? 170 : 90, colors: c, speed: big ? 14 : 9, life: 2, size: big ? 1.6 : 1.2, grav: -4 }); return false; } });
        shot++; next = t + (loop ? 1.6 + Math.random() * 1.8 : 0.45 + Math.random() * 0.4);
      }
      return loop ? !sc.dead : shot < n;
    });
  }
  /** كشاف ضوء يخرج من القصر ويتحرك في السماء */
  function spotlight(p) {
    const G = own(new T.Group()); G.position.set(p[0], 14, p[1]);
    const cone = new T.Mesh(new T.ConeGeometry(5, 70, 24, 1, true), new T.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.16, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }));
    cone.position.y = 35; cone.rotation.x = Math.PI; const arm = new T.Group(); arm.add(cone); G.add(arm);
    let t = 0; sc.anim.push((dt) => { t += dt; arm.rotation.z = Math.sin(t * 0.6) * 0.35; arm.rotation.x = Math.cos(t * 0.45) * 0.3; return G.parent === S; });
  }
  /** قوس قزح فوق القصر، يكبر مع طول السلسلة */
  function rainbow(p, days = 7) {
    const G = own(new T.Group()), k = Math.min(1.5, 0.8 + days / 30);
    [0xef4444, 0xf97316, 0xfacc15, 0x22c55e, 0x3b82f6, 0x8b5cf6].forEach((c, i) => { const m = new T.Mesh(new T.TorusGeometry(16 - i * 0.9, 0.45, 6, 48, Math.PI), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.75 })); G.add(m); });
    G.position.set(p[0], 0, p[1] - 6); G.scale.setScalar(k);
    let t = 0; sc.anim.push((dt) => { t += dt; G.children.forEach((m, i) => (m.material.opacity = 0.55 + Math.sin(t * 1.5 + i * 0.5) * 0.15)); return G.parent === S; });
  }
  /** راية الصف الفائز */
  function flag(p, color = 0xffc23d) {
    const G = own(new T.Group()); G.position.set(p[0] - 11, 0, p[1] - 11);
    const pole = new T.Mesh(new T.CylinderGeometry(0.18, 0.18, 16, 6), std({ color: 0xe5e7eb, metalness: 0.6 })); pole.position.y = 8; G.add(pole);
    const ball = new T.Mesh(new T.SphereGeometry(0.4, 10, 8), std({ color: 0xffc23d, metalness: 0.8 })); ball.position.y = 16.2; G.add(ball);
    const geo = new T.PlaneGeometry(5, 3.2, 12, 1), fl = new T.Mesh(geo, std({ color, side: T.DoubleSide })); fl.position.set(2.6, 14, 0); G.add(fl);
    const base = geo.attributes.position.array.slice(); let t = 0;
    sc.anim.push((dt) => { t += dt; const a = geo.attributes.position.array; for (let i = 0; i < a.length; i += 3) { const x = base[i] + 2.5; a[i + 2] = Math.sin(x * 1.3 - t * 5) * 0.35 * (x / 5); } geo.attributes.position.needsUpdate = true; return G.parent === S; });
  }
  /** 🏆 كأس دوري الأبطال في حديقة القصر: ذهبي للبطل، فضي للوصيف، برونزي للثالث (يدور ويلمع) */
  function cup(p, tier = 'g') {
    const C = { g: [0xffc83d, 0xb7791f], s: [0xe2e8f0, 0x94a3b8], b: [0xd08a4a, 0x8a4b1c] }[tier] || [0xffc83d, 0xb7791f];
    const G = own(new T.Group()); G.position.set(p[0] + 11, 0, p[1] + 9);
    const stone = std({ color: 0xf1ece0, roughness: 0.8 }), metal = std({ color: C[0], metalness: 0.85, roughness: 0.25, emissive: C[0], emissiveIntensity: sc.night ? 0.45 : 0.12 });
    const ped = new T.Mesh(new T.CylinderGeometry(2.4, 2.8, 2.2, 16), stone); ped.position.y = 1.1; G.add(ped);
    const ped2 = new T.Mesh(new T.BoxGeometry(2.6, 1.2, 2.6), std({ color: C[1], metalness: 0.5 })); ped2.position.y = 2.8; G.add(ped2);
    const T2 = new T.Group(); T2.position.y = 3.4; G.add(T2);
    const prof = [[0, 0], [1.3, 0], [1.3, 0.35], [0.45, 0.6], [0.35, 1.6], [0.6, 2.1], [1.7, 2.6], [2.2, 3.6], [2.3, 4.8], [2.05, 4.9], [1.9, 3.8], [0.2, 2.8]].map(([x, y]) => new T.Vector2(x, y));
    const body = new T.Mesh(new T.LatheGeometry(prof, 28), metal); T2.add(body);
    [-1, 1].forEach((k) => { const h = new T.Mesh(new T.TorusGeometry(0.85, 0.2, 8, 20, Math.PI * 1.2), metal); h.position.set(k * 2.35, 3.8, 0); h.rotation.z = k > 0 ? -Math.PI * 0.6 : Math.PI * 1.6; T2.add(h); });
    const star = new T.Mesh(new T.OctahedronGeometry(0.55), metal); star.position.y = 5.7; T2.add(star);
    const n = 40, pos = []; for (let i = 0; i < n; i++) { const an = Math.random() * 6.283, r = 2 + Math.random() * 3; pos.push(Math.cos(an) * r, 3 + Math.random() * 6, Math.sin(an) * r); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    const pm = new T.PointsMaterial({ color: C[0], size: 0.9, map: dotTex(), transparent: true, depthWrite: false, blending: T.AdditiveBlending }); G.add(new T.Points(g, pm));
    G.scale.setScalar(tier === 'g' ? 1.9 : 1.55);
    let t = 0; sc.anim.push((dt) => { t += dt; T2.rotation.y += dt * 0.8; star.rotation.y -= dt * 2; pm.opacity = 0.5 + Math.sin(t * 3) * 0.4; return G.parent === S; });
  }
  /** نجوم متلألئة حول القصر (الختمة) */
  function sparkle(p) {
    const n = 120, pos = []; for (let i = 0; i < n; i++) { const an = Math.random() * 6.283, r = 4 + Math.random() * 12; pos.push(p[0] + Math.cos(an) * r, 3 + Math.random() * 24, p[1] + Math.sin(an) * r); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    const m = new T.PointsMaterial({ color: 0xffe08a, size: 1.4, map: dotTex(), transparent: true, depthWrite: false, blending: T.AdditiveBlending }); const P = own(new T.Points(g, m));
    let t = 0; sc.anim.push((dt) => { t += dt; m.opacity = 0.6 + Math.sin(t * 4) * 0.35; P.rotation.y = 0; return P.parent === S; });
  }
  /** آثار أقدام الزوار أمام البوابة */
  function footprints(n) {
    const G = own(new T.Group()), m = new T.MeshBasicMaterial({ color: 0x5b4636, transparent: true, opacity: 0.55 }), geo = new T.CircleGeometry(0.28, 10);
    for (let i = 0; i < Math.min(14, n) * 2; i++) { const f = new T.Mesh(geo, m); f.scale.set(1, 1.7, 1); f.rotation.x = -Math.PI / 2; f.position.set(((i % 2) - 0.5) * 0.9 + Math.sin(i * 0.7) * 0.6, 0.62, 13 - i * 0.75); G.add(f); }
  }
  /** زينة رمضان: فوانيس مضيئة وهلال */
  function ramadan(N, P = 34) {
    const G = own(new T.Group()), half = (N * P) / 2, lm = std({ color: 0xffd666, emissive: 0xffa21a, emissiveIntensity: sc.night ? 2.2 : 0.8 }), fr = std({ color: 0x7c2d12, metalness: 0.5 });
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j += 2) { const x = (i - N / 2) * P, z = (j - N / 2) * P; if (Math.abs(x) > half || Math.abs(z) > half) continue; const L = new T.Group(); L.position.set(x, 7, z); const c = new T.Mesh(new T.CylinderGeometry(0.7, 0.9, 1.8, 6), lm); L.add(c); const tp = new T.Mesh(new T.ConeGeometry(0.9, 0.9, 6), fr); tp.position.y = 1.3; L.add(tp); const pl = new T.Mesh(new T.CylinderGeometry(0.08, 0.08, 7, 4), fr); pl.position.y = -3.5; L.add(pl); G.add(L); }
    const moon = new T.Mesh(new T.TorusGeometry(10, 2.4, 10, 40, Math.PI * 1.25), new T.MeshBasicMaterial({ color: 0xfff1b0 })); moon.position.set(-half * 0.8, 70, -half * 1.1); moon.rotation.z = 0.9; G.add(moon);
    let t = 0; sc.anim.push((dt) => { t += dt; G.children.forEach((L, i) => { if (L.children.length === 3) L.rotation.z = Math.sin(t * 1.2 + i) * 0.08; }); return G.parent === S; });
  }
  function clear() { live.splice(0).forEach(kill); sc.labels.filter((l) => l.cls === 'fx').forEach((l) => sc.dropLabel(l)); }
  return { burst, rocket, candies, balloon, pigeon, roses, water, umbrella, fireworks, spotlight, rainbow, flag, cup, sparkle, footprints, ramadan, clear };
}

/** يطفئ نوافذ القصر (ليلاً لمن لم يتدرّب اليوم) */
export function windowsOff(G) { const M = mats(true), off = (MATS.off ||= new T.MeshStandardMaterial({ color: 0x1a2340, roughness: 0.6 })); G.traverse((o) => { if (o.isMesh && o.material === M.win) o.material = off; }); }


/* ------------------------------------------------ 🌳 حديقة القصر: تكبر مع أيام المواظبة المتتالية، وتذبل قليلاً إن انقطع يومين (ولا تموت) */
const dayN = (d) => Math.floor(Date.parse(d + 'T12:00:00Z') / 864e5);
const todayR = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
export function gardenStage(sk) {
  const n = Math.max(sk?.n || 0, sk?.m || 0);
  const st = n >= 30 ? 4 : n >= 14 ? 3 : n >= 7 ? 2 : n >= 3 ? 1 : 0;
  const wilt = !!sk?.d && dayN(todayR()) - dayN(sk.d) >= 2;
  return { st, wilt };
}
const GM = {};
function gMats() {
  if (GM.leaf) return GM;
  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.9, ...o });
  Object.assign(GM, { leaf: std({ color: 0x2f8f46 }), leafW: std({ color: 0xb59a3a }), bush: std({ color: 0x3f9d55 }), bushW: std({ color: 0x9c9a4a }), trunk: std({ color: 0x8a5a2b }),
    sprout: std({ color: 0x5cbf6a }), soil: std({ color: 0x8b6b45 }), stone: std({ color: 0xe9e2d0 }), water: std({ color: 0x5ab8ea, emissive: 0x1d6fa5, emissiveIntensity: 0.25, roughness: 0.2 }),
    fl: [0xe65a7a, 0xf0c02a, 0x9b6bd6, 0xff8a3d].map((c) => std({ color: c })) });
  return GM;
}
function palm(G, x, z, h, leafM, sway = false) {
  const M = gMats(), g = new T.Group(); g.position.set(x, 0, z); G.add(g);
  const tr = new T.Mesh(new T.CylinderGeometry(0.22, 0.32, h, 6), M.trunk); tr.position.y = h / 2; g.add(tr);
  const top = new T.Group(); top.position.y = h; g.add(top);
  for (let i = 0; i < 6; i++) { const l = new T.Mesh(new T.BoxGeometry(2.6, 0.08, 0.55), leafM); l.position.set(Math.cos((i * Math.PI) / 3) * 1.1, -0.25, Math.sin((i * Math.PI) / 3) * 1.1); l.rotation.y = -(i * Math.PI) / 3; l.rotation.z = -0.35; top.add(l); }
  if (sway) top.userData.sway = Math.random() * 6;
  return top;
}
/** مجسمات الحديقة حول القصر (مدمجة في مجسم واحد لخفة الرسم) */
export function buildGarden(sk) {
  const { st, wilt } = gardenStage(sk), M = gMats(), G = new T.Group();
  const leaf = wilt ? M.leafW : M.leaf, bush = wilt ? M.bushW : M.bush, E = 11.5;
  const add = (geo, m, x, y, z) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); G.add(o); return o; };
  if (st === 0) {
    [[-E, E], [E, E], [-E, -E], [E, -E]].forEach(([x, z]) => { add(new T.CylinderGeometry(0.9, 0.9, 0.12, 8), M.soil, x, 0.25, z); add(new T.ConeGeometry(0.25, 0.7, 5), M.sprout, x, 0.6, z); });
  } else {
    const bushes = [[-E, E], [E, E], [-E, -E], [E, -E], [0, -E], [-E, 0], [E, 0]].slice(0, st >= 2 ? 7 : 4);
    bushes.forEach(([x, z], i) => { if ((st >= 2 && i < 2) || (st >= 4 && i === 6)) return; add(new T.IcosahedronGeometry(1.1, 0), bush, x, 0.9, z); add(new T.IcosahedronGeometry(0.8, 0), bush, x + 0.9, 0.7, z + 0.3); });
    if (st >= 2) { palm(G, -E, E, 5, leaf); palm(G, E, E, 5, leaf); }
    if (st >= 3) { palm(G, -E, -E, 6, leaf); palm(G, E, -E, 6, leaf); if (!wilt) for (let i = 0; i < 8; i++) add(new T.SphereGeometry(0.32, 6, 4), M.fl[i % 4], -6 + i * 1.7, 0.45, E + 0.6); }
    if (st >= 4) { add(new T.CylinderGeometry(2, 2.2, 0.6, 12), M.stone, E, 0.4, 0); add(new T.CylinderGeometry(1.6, 1.6, 0.1, 12), M.water, E, 0.72, 0); add(new T.CylinderGeometry(0.2, 0.25, 1.4, 6), M.stone, E, 1.2, 0); add(new T.SphereGeometry(0.45, 8, 6), M.water, E, 2, 0); }
  }
  G.traverse((o) => (o.castShadow = o.receiveShadow = false));
  return mergeStatic(G);
}

/* ------------------------------------------------ 🚗 حياة الأرض: سيارات ومشاة وطيور وقوارب وسحب ونخيل يتمايل، وشاحنة توصيل، وزائر يمشي، ووقت الصلاة */
export function ambient(sc, { N, P = 34 }) {
  const half = (N * P) / 2, S = sc.S, root = new T.Group(); S.add(root);
  const std = (o) => new T.MeshStandardMaterial({ roughness: 0.7, ...o }), night = sc.night;
  const nodes = Array.from({ length: N + 1 }, (_, i) => (i - N / 2) * P);
  const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const okNode = (i, j) => i >= 0 && j >= 0 && i <= N && j <= N;
  const agents = [];
  /* وكيل يمشي على شبكة الشوارع */
  function agent(obj, { speed, lane, bob = 0, i, j, d, path = null, onEnd = null }) {
    const a = { obj, speed, lane, bob, i, j, d, t: 0, path, onEnd, ph: Math.random() * 6, mode: 'walk' };
    root.add(obj); agents.push(a); return a;
  }
  const pickDir = (a) => {
    if (a.path?.length) { const [ti, tj] = a.path[0]; if (ti === a.i && tj === a.j) { a.path.shift(); if (!a.path.length) return -1; } const [ni, nj] = a.path[0]; return ni > a.i ? 0 : nj > a.j ? 1 : ni < a.i ? 2 : 3; }
    if (a.path) return -1;
    const opts = [0, 1, 2, 3].filter((d) => okNode(a.i + DIR[d][0], a.j + DIR[d][1]) && d !== (a.d + 2) % 4);
    return opts.includes(a.d) && Math.random() < 0.6 ? a.d : opts[Math.floor(Math.random() * opts.length)] ?? (a.d + 2) % 4;
  };
  function step(a, dt, t) {
    if (a.mode === 'gone') return;
    a.t += (dt * a.speed) / P;
    while (a.t >= 1) { a.i += DIR[a.d][0]; a.j += DIR[a.d][1]; a.t -= 1; const nd = pickDir(a); if (nd < 0) { a.t = 0; a.mode = 'gone'; a.obj.visible = false; a.onEnd?.(a); return; } a.d = nd; }
    const [dx, dz] = DIR[a.d], x = nodes[a.i] + dx * a.t * P, z = nodes[a.j] + dz * a.t * P;
    a.obj.position.set(x - dz * a.lane, a.bob ? Math.abs(Math.sin(t * 9 + a.ph)) * a.bob : 0, z + dx * a.lane);
    a.obj.rotation.y = -Math.atan2(dz, dx);
  }
  /* الأشكال */
  const CAR_C = [0xd94b4b, 0x3b7dd8, 0xf2f2f2, 0x2f2f2f, 0xf0b429, 0x3aa86b, 0x8e5bd6];
  const lightM = std({ color: 0xfff3c4, emissive: 0xffe08a, emissiveIntensity: night ? 2.2 : 0.3 });
  const glassM = std({ color: 0x9fc6e8, roughness: 0.2 }), wheelM = std({ color: 0x222222 });
  function car(color, truck = false) {
    const g = new T.Group(), body = std({ color });
    const L = truck ? 3.2 : 2.4;
    const b = new T.Mesh(new T.BoxGeometry(L, truck ? 1.3 : 0.7, 1.2), truck ? std({ color: 0xffffff }) : body); b.position.y = truck ? 1.05 : 0.6; g.add(b);
    const c = new T.Mesh(new T.BoxGeometry(truck ? 1 : 1.3, 0.55, 1.1), truck ? body : glassM); c.position.set(truck ? L / 2 - 0.1 : -0.1, truck ? 0.7 : 1.15, 0); g.add(c);
    [[-L / 2 + 0.5, 0.62], [L / 2 - 0.5, 0.62], [-L / 2 + 0.5, -0.62], [L / 2 - 0.5, -0.62]].forEach(([x, z]) => { const w = new T.Mesh(new T.CylinderGeometry(0.28, 0.28, 0.2, 8), wheelM); w.rotation.x = Math.PI / 2; w.position.set(x, 0.28, z); g.add(w); });
    [0.35, -0.35].forEach((z) => { const h = new T.Mesh(new T.BoxGeometry(0.08, 0.18, 0.25), lightM); h.position.set(L / 2 + (truck ? 0.55 : 0), truck ? 0.5 : 0.6, z); g.add(h); });
    if (truck) { const box = new T.Mesh(new T.BoxGeometry(0.6, 0.6, 0.6), std({ color: 0xc89b5a })); box.position.set(-0.6, 2, 0); g.add(box); }
    g.traverse((o) => (o.castShadow = false));
    return g;
  }
  const thobe = std({ color: 0xf7f7f2 }), skin = [0xc99a6b, 0xa8774c, 0xe0b48a].map((c) => std({ color: c })), shmagh = [std({ color: 0xf7f7f2 }), std({ color: 0xc8443f })];
  function person() {
    const g = new T.Group();
    const b = new T.Mesh(new T.CylinderGeometry(0.22, 0.34, 1.3, 7), thobe); b.position.y = 0.65; g.add(b);
    const h = new T.Mesh(new T.SphereGeometry(0.22, 8, 6), skin[Math.floor(Math.random() * 3)]); h.position.y = 1.5; g.add(h);
    const s = new T.Mesh(new T.ConeGeometry(0.3, 0.32, 8), shmagh[Math.random() < 0.6 ? 0 : 1]); s.position.y = 1.72; g.add(s);
    g.scale.setScalar(1.25); g.traverse((o) => (o.castShadow = false));
    return g;
  }
  const rnd = (n) => Math.floor(Math.random() * n);
  const spawnAt = () => { const i = rnd(N + 1), j = rnd(N + 1); const opts = [0, 1, 2, 3].filter((d) => okNode(i + DIR[d][0], j + DIR[d][1])); return { i, j, d: opts[rnd(opts.length)] }; };
  const cars = [], walkers = [];
  const nC = Math.min(8, 3 + N), nW = Math.min(12, 4 + N);
  for (let k = 0; k < nC; k++) cars.push(agent(car(CAR_C[k % CAR_C.length]), { speed: 7 + Math.random() * 3, lane: 0.75, ...spawnAt(), t: Math.random() }));
  for (let k = 0; k < nW; k++) walkers.push(agent(person(), { speed: 1.6 + Math.random() * 0.6, lane: 1.9 * (Math.random() < 0.5 ? 1 : -1), bob: 0.08, ...spawnAt() }));
  /* طيور */
  const birdM = std({ color: 0xf4f4f4 }), birds = new T.Group(); root.add(birds);
  const wing = (s) => { const w = new T.Mesh(new T.BoxGeometry(0.9, 0.05, 0.4), birdM); w.position.x = s * 0.45; return w; };
  const flock = Array.from({ length: 7 }, (_, k) => { const g = new T.Group(), l = new T.Group(), r = new T.Group(); l.add(wing(-1)); r.add(wing(1)); g.add(l, r, new T.Mesh(new T.BoxGeometry(0.25, 0.2, 0.7), birdM)); g.userData = { l, r, o: k }; birds.add(g); return g; });
  birds.visible = !night;
  /* قوارب ونوارس */
  const boats = [0, 1].map((k) => { const g = new T.Group(); const h = new T.Mesh(new T.BoxGeometry(5, 1, 2), std({ color: k ? 0xffffff : 0x8a5a2b })); h.position.y = -0.9; g.add(h); const sail = new T.Mesh(new T.ConeGeometry(1.4, 4, 3), std({ color: 0xf8f1e0 })); sail.position.set(0, 1.6, 0); g.add(sail); root.add(g); g.userData.o = k * Math.PI; return g; });
  /* سحب */
  const cloudM = new T.MeshStandardMaterial({ color: night ? 0x8090a8 : 0xffffff, transparent: true, opacity: night ? 0.5 : 0.92, roughness: 1 });
  const clouds = Array.from({ length: 5 }, (_, k) => { const g = new T.Group(); for (let i = 0; i < 4; i++) { const m = new T.Mesh(new T.SphereGeometry(2.5 + Math.random() * 1.5, 8, 6), cloudM); m.position.set(i * 2.6 - 4, Math.random(), Math.random() * 2); g.add(m); } g.position.set(-half * 1.4 + (k * half * 2.8) / 5, 42 + k * 3, -half * 0.8 + ((k * 37) % 5) * half * 0.4); root.add(g); return g; });
  /* نخيل يتمايل على حافة الجزيرة */
  const tops = [];
  for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2, r = half * 1.28; tops.push(palm(root, Math.cos(a) * r, Math.sin(a) * r, 6 + (k % 3), gMats().leaf, true)); }
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });

  let on = true, prayUntil = 0;
  const center = Math.floor(N / 2);
  sc.anim.push((dt, t) => {
    if (sc.dead) return false;
    if (!on) return;
    agents.forEach((a) => step(a, dt, t));
    flock.forEach((b) => { const o = b.userData.o, a = t * 0.25 + o * 0.35, r = half * 0.45 + (o % 3) * 3; b.position.set(Math.cos(a) * r, 26 + Math.sin(t + o) * 1.5, Math.sin(a) * r); b.rotation.y = -a; const f = Math.sin(t * 10 + o) * 0.6; b.userData.l.rotation.z = f; b.userData.r.rotation.z = -f; });
    boats.forEach((b) => { const a = t * 0.03 + b.userData.o, r = half * 1.75; b.position.set(Math.cos(a) * r, Math.sin(t * 1.3 + b.userData.o) * 0.15, Math.sin(a) * r); b.rotation.y = -a; b.rotation.z = Math.sin(t * 1.1 + b.userData.o) * 0.05; });
    clouds.forEach((c) => { c.position.x += dt * 1.6; if (c.position.x > half * 1.6) c.position.x = -half * 1.6; });
    tops.forEach((tp) => { tp.rotation.z = Math.sin(t * 1.3 + tp.userData.sway) * 0.07; tp.rotation.x = Math.cos(t * 0.9 + tp.userData.sway) * 0.04; });
    if (prayUntil && Date.now() > prayUntil) { prayUntil = 0; walkers.forEach((a) => { if (a.mode === 'gone' || a.path) { Object.assign(a, spawnAt(), { path: null, mode: 'walk', t: 0 }); a.obj.visible = true; } }); }
  });
  /* مسار من عقدة إلى عقدة على الشبكة (أفقي ثم عمودي) */
  const route = (i0, j0, i1, j1) => { const p = []; let i = i0, j = j0; while (i !== i1) { i += Math.sign(i1 - i); p.push([i, j]); } while (j !== j1) { j += Math.sign(j1 - j); p.push([i, j]); } return p; };
  const nodeOf = (x, z) => [Math.max(0, Math.min(N, Math.round(x / P + N / 2))), Math.max(0, Math.min(N, Math.round(z / P + N / 2)))];
  const cornerOf = (id) => { const [c, r] = id.split('_').map(Number); return [c + 1, r + 1]; }; // زاوية القطعة الأمامية
  function travel(obj, fromId, toId, speed, lane, onEnd) {
    const [i0, j0] = cornerOf(fromId), [i1, j1] = cornerOf(toId), path = route(i0, j0, i1, j1);
    if (!path.length) { onEnd?.(); return null; }
    const [ni, nj] = path[0], d = ni > i0 ? 0 : nj > j0 ? 1 : ni < i0 ? 2 : 3;
    return agent(obj, { speed, lane, bob: lane > 1 ? 0.08 : 0, i: i0, j: j0, d, path, onEnd: (a) => { root.remove(a.obj); agents.splice(agents.indexOf(a), 1); onEnd?.(); } });
  }
  return {
    setOn(v) { on = !!v; root.visible = on; },
    /** 🚚 شاحنة توصيل من طرف الأرض إلى قصر */
    truck(toId, onEnd) { const edge = `0_${N - 1}`; return travel(car(0x0f5c46, true), edge, toId, 9, 0.75, onEnd); },
    /** 🚶 زائر يمشي من قصره إلى قصر زميله */
    walk(fromId, toId, onEnd, speed = 14) { const p = person(); p.scale.setScalar(1.8); return travel(p, fromId, toId, speed, 1.9, onEnd); },
    /** 🕌 وقت الصلاة: يتجه المشاة إلى وسط الأرض */
    pray(ms = 15 * 60e3) {
      prayUntil = Date.now() + ms;
      walkers.forEach((a) => { if (a.mode === 'gone') return; const ti = center + (a.i > center ? 1 : 0), tj = center + (a.j > center ? 1 : 0); const nx = a.i + DIR[a.d][0], nz = a.j + DIR[a.d][1]; a.path = route(nx, nz, ti, tj); a.path.unshift([nx, nz]); });
    },
  };
}
