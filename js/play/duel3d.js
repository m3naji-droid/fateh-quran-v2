// 🎮 مشاهد المبارزة ثلاثية الأبعاد: ⚽ ملعب ركلات الترجيح، 🏎️ مضمار السباق، 🪢 شدّ الحبل على الشاطئ.
// تُرسم بالبرمجة (بلا صور ولا نماذج خارجية)، وتخفّ تلقائياً على الجوالات الضعيفة.
let T = null;
const rnd = (a, b) => a + Math.random() * (b - a);
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const COL = { a: 0xdc2626, b: 0x2563eb };

/** يبني المشهد. kind: pen | race | rope. يعيد null إن تعذّر WebGL */
export async function createStage(kind, host, { names = {}, me = 'a' } = {}) {
  try { T = T || (await import('../vendor/three/three.module.js')); } catch { return null; }
  const low = (navigator.hardwareConcurrency || 4) <= 4 || /Android [4-8]\b/.test(navigator.userAgent);
  let R;
  try { R = new T.WebGLRenderer({ antialias: !low, powerPreference: 'high-performance' }); } catch { return null; }
  R.setPixelRatio(Math.min(devicePixelRatio || 1, low ? 1.25 : 2));
  R.shadowMap.enabled = !low; R.shadowMap.type = T.PCFSoftShadowMap; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.outputColorSpace = T.SRGBColorSpace;
  R.domElement.className = 'dv3-cv'; host.prepend(R.domElement);
  const sc = new T.Scene(), cam = new T.PerspectiveCamera(52, 1, 0.1, 600);
  const colOf = (k) => (k === me ? 0xdc2626 : 0x2563eb); // لاعبك أحمر دائماً، وزميلك أزرق
  const size = () => { const w = host.clientWidth || 360, h = host.clientHeight || 600; R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  size(); const ro = new ResizeObserver(size); ro.observe(host);
  const std = (c, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: 0.75, ...o });
  const add = (g, m, p = sc, x = 0, y = 0, z = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = !low; p.add(o); return o; };
  const tex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  const skyGrad = (top, bot) => (sc.background = tex(2, 256, (x) => { const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, top); g.addColorStop(1, bot); x.fillStyle = g; x.fillRect(0, 0, 2, 256); }));
  const sunL = (c, i, p, ext = 30) => { const s = new T.DirectionalLight(c, i); s.position.set(...p); s.castShadow = !low; s.shadow.mapSize.set(low ? 512 : 2048, low ? 512 : 2048); Object.assign(s.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext }); sc.add(s); return s; };
  /* لاعب بلباس رياضي */
  function person(shirt, { skin = 0xc99a6b, shorts = 0xffffff, num = '', socks = null } = {}) {
    const g = new T.Group(), M = std(shirt), Sk = std(skin), Sh = std(shorts), So = std(socks ?? shirt);
    add(new T.CapsuleGeometry(0.32, 0.55, 6, 12), M, g, 0, 1.25, 0);
    add(new T.CapsuleGeometry(0.3, 0.15, 6, 12), Sh, g, 0, 0.85, 0);
    add(new T.SphereGeometry(0.27, 20, 16), Sk, g, 0, 1.92, 0);
    add(new T.SphereGeometry(0.28, 20, 16, 0, Math.PI * 2, 0, Math.PI / 2.2), std(0x1b1b1b), g, 0, 1.95, -0.02);
    const arm = (s) => { const a = new T.Group(); a.position.set(s * 0.42, 1.5, 0); g.add(a); add(new T.CapsuleGeometry(0.1, 0.42, 4, 8), M, a, 0, -0.22, 0); add(new T.SphereGeometry(0.11, 10, 8), Sk, a, 0, -0.52, 0); return a; };
    const leg = (s) => { const l = new T.Group(); l.position.set(s * 0.16, 0.78, 0); g.add(l); add(new T.CapsuleGeometry(0.12, 0.42, 4, 8), Sk, l, 0, -0.2, 0); add(new T.CapsuleGeometry(0.12, 0.22, 4, 8), So, l, 0, -0.5, 0); add(new T.BoxGeometry(0.22, 0.12, 0.36), std(0x111111), l, 0, -0.72, 0.06); return l; };
    g.userData = { la: arm(1), ra: arm(-1), ll: leg(1), rl: leg(-1), M };
    if (num) { const t = tex(128, 128, (x) => { x.fillStyle = '#fff'; x.font = 'bold 80px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(num, 64, 70); }); const p = new T.Mesh(new T.PlaneGeometry(0.45, 0.45), new T.MeshBasicMaterial({ map: t, transparent: true })); p.position.set(0, 1.32, -0.33); p.rotation.y = Math.PI; g.add(p); }
    return g;
  }
  const setShirt = (p, c) => p.userData.M.color.setHex(c);
  const resetPose = (p) => { const u = p.userData; [u.la, u.ra, u.ll, u.rl].forEach((x) => x.rotation.set(0, 0, 0)); };
  /* حلقة الرسم والحركات */
  const tw = []; let dead = false, raf = 0, last = performance.now(), tick = null;
  const anim = (ms, fn) => new Promise((res) => tw.push({ t0: performance.now(), ms, fn, res }));
  const loop = (now) => {
    if (dead) return; raf = requestAnimationFrame(loop);
    if (!host.isConnected) return api.dispose();
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (let i = tw.length - 1; i >= 0; i--) { const w = tw[i], k = Math.min(1, (now - w.t0) / w.ms); w.fn(k); if (k >= 1) { tw.splice(i, 1); w.res(); } }
    tick?.(dt, now / 1000);
    R.render(sc, cam);
  };
  const api = { dispose() { if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect(); sc.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); }); R.dispose(); R.forceContextLoss?.(); R.domElement.remove(); } };
  const crowd = (n, rows, x0, x1, zf, y0, step = 1.2, colors = [0xdc2626, 0xffffff, 0x2563eb, 0xfacc15, 0x16a34a, 0x111827]) => {
    const L = [];
    for (let t = 0; t < rows; t++) {
      const st = add(new T.BoxGeometry(x1 - x0 + 4, step, 2), std(0x4b5563), sc, (x0 + x1) / 2, y0 + 0.6 + t * step, zf(t)); st.castShadow = false;
      const m = low ? Math.round(n / 2) : n, im = new T.InstancedMesh(new T.CapsuleGeometry(0.22, 0.4, 3, 6), std(0xffffff), m), d = new T.Object3D(), base = [];
      for (let i = 0; i < m; i++) { const p = [x0 + (i / m) * (x1 - x0) + rnd(-0.1, 0.1), y0 + 1.6 + t * step + rnd(0, 0.2), zf(t)]; base.push(p); d.position.set(...p); d.updateMatrix(); im.setMatrixAt(i, d.matrix); im.setColorAt(i, new T.Color(colors[Math.floor(Math.random() * colors.length)])); }
      sc.add(im); L.push({ im, base, ph: base.map(() => Math.random() * 6) });
    }
    const d = new T.Object3D();
    return (amp, t) => L.forEach(({ im, base, ph }) => { base.forEach((p, i) => { d.position.set(p[0], p[1] + Math.max(0, Math.sin(t * 10 + ph[i])) * amp, p[2]); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.instanceMatrix.needsUpdate = true; });
  };

  /* ============================ ⚽ ركلات الترجيح ============================ */
  if (kind === 'pen') {
    skyGrad('#0b1a3a', '#3b4d7a');
    sc.add(new T.HemisphereLight(0xcfe0ff, 0x1a3a1a, 0.75));
    sunL(0xffffff, 2.2, [-20, 40, 25]);
    for (let i = -8; i < 8; i++) { const m = add(new T.PlaneGeometry(80, 5), std(i % 2 ? 0x2f8f46 : 0x3aa157), sc, 0, 0, i * 5); m.rotation.x = -Math.PI / 2; m.castShadow = false; }
    const line = (w, d, x, z) => { const m = add(new T.BoxGeometry(w, 0.02, d), std(0xffffff, { emissive: 0x444444 }), sc, x, 0.02, z); m.castShadow = false; };
    line(30, 0.15, 0, -12); line(0.15, 12, -15, -6); line(0.15, 12, 15, -6); line(16, 0.15, 0, -6.5); line(0.15, 5.5, -8, -9.25); line(0.15, 5.5, 8, -9.25); line(0.5, 0.5, 0, 0);
    const G = new T.Group(); G.position.z = -12; sc.add(G);
    const post = std(0xffffff, { roughness: 0.3 });
    add(new T.CylinderGeometry(0.12, 0.12, 2.6, 12), post, G, -3.7, 1.3, 0); add(new T.CylinderGeometry(0.12, 0.12, 2.6, 12), post, G, 3.7, 1.3, 0);
    const bar = add(new T.CylinderGeometry(0.12, 0.12, 7.6, 12), post, G, 0, 2.6, 0); bar.rotation.z = Math.PI / 2;
    const net = new T.Group(); G.add(net);
    const pts = [];
    for (let x = -3.7; x <= 3.71; x += 0.3) pts.push(x, 2.6, 0, x, 2.6, -1.6, x, 2.6, -1.6, x, 0, -2.2);
    for (let y = 0; y <= 2.61; y += 0.3) { const z = -1.6 - (1 - y / 2.6) * 0.6; pts.push(-3.7, y, z, 3.7, y, z); }
    for (let z = 0; z >= -2.2; z -= 0.3) { pts.push(-3.7, 0, z, -3.7, 2.6, Math.max(z, -1.6)); pts.push(3.7, 0, z, 3.7, 2.6, Math.max(z, -1.6)); }
    const ng = new T.BufferGeometry(); ng.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); net.add(new T.LineSegments(ng, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })));
    const keeper = person(COL.b, { num: '1', shorts: 0x111827 }); keeper.rotation.order = 'YXZ'; keeper.rotation.y = Math.PI; sc.add(keeper);
    [keeper.userData.la, keeper.userData.ra].forEach((a) => add(new T.SphereGeometry(0.15, 10, 8), std(0x22c55e), a, 0, -0.55, 0));
    const kicker = person(COL.a, { num: '7' }); sc.add(kicker);
    const ballTex = tex(256, 128, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 128); x.fillStyle = '#111'; for (let i = 0; i < 9; i++) { const px = (i * 61) % 256, py = (i * 37) % 128; x.beginPath(); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; x.lineTo(px + Math.cos(a) * 14, py + Math.sin(a) * 14); } x.fill(); } });
    const ball = add(new T.SphereGeometry(0.22, 24, 18), new T.MeshStandardMaterial({ map: ballTex, roughness: 0.4 }), sc);
    const trailM = new T.MeshBasicMaterial({ color: 0xfff3a3, transparent: true, opacity: 0 }); let trail = null;
    const j1 = crowd(90, low ? 4 : 6, -34, 34, (t) => -22 - t * 2, 0), j2 = crowd(70, low ? 3 : 5, -30, 30, (t) => 16 + t * 2, 0);
    const jump = (a, t) => { j1(a, t); j2(a, t); };
    ['#0f5c46', '#b45309', '#1d4ed8'].forEach((c, i) => { const t = tex(512, 64, (x) => { x.fillStyle = c; x.fillRect(0, 0, 512, 64); x.fillStyle = '#fff'; x.font = 'bold 40px Tajawal, sans-serif'; x.textAlign = 'center'; x.fillText(['مقرأة الفاتح', 'العب وتعلّم', 'متحدي المراجعة'][i], 256, 46); }); add(new T.BoxGeometry(14, 1, 0.2), new T.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.5 }), sc, -15 + i * 15, 0.5, -17); });
    [-26, 26].forEach((x) => { add(new T.CylinderGeometry(0.3, 0.4, 22, 8), std(0x9ca3af), sc, x, 11, -28); const p = add(new T.BoxGeometry(5, 3, 0.4), std(0xffffff, { emissive: 0xfff7d6, emissiveIntensity: 3 }), sc, x, 22.5, -28); if (!low) { const L = new T.SpotLight(0xfff3d6, 300, 90, 0.5, 0.5); L.position.copy(p.position); L.target.position.set(0, 0, -10); sc.add(L, L.target); } });
    let cheer = 0, view = 'k', idle = true;
    const CAMK = { p: [-0.8, 3.1, 10.5], t: [0.4, 2.4, -10] }, CAMG = { p: [0.9, 3.6, -20.5], t: [0, 0.9, 3] };
    const setCam = (c) => { cam.position.set(...c.p); cam.lookAt(...c.t); };
    const reset = () => {
      ball.position.set(0, 0.22, 0.2); ball.rotation.set(0, 0, 0);
      kicker.position.set(0.7, 0, 3.2); kicker.rotation.set(0, 0.15, 0); resetPose(kicker);
      keeper.position.set(0, 0, -11.4); keeper.rotation.set(0, Math.PI, 0); resetPose(keeper); keeper.userData.la.rotation.z = 0.5; keeper.userData.ra.rotation.z = -0.5;
      net.scale.set(1, 1, 1); if (trail) { sc.remove(trail); trail.geometry.dispose(); trail = null; }
    };
    reset(); setCam(CAMK);
    tick = (dt, t) => { if (cheer > 0) { cheer -= dt; jump(0.6, t); } else if (!low) jump(0.08, t); if (idle) { keeper.position.x = Math.sin(t * 2.2) * 0.35; keeper.userData.la.rotation.z = 0.5 + Math.sin(t * 4) * 0.15; } };
    /** دور الجولة: من يركل (a/b)، فتلبس الشخصيتان لونيهما، وتنتقل الكاميرا خلف لاعبك */
    api.round = (kickerKey) => { reset(); idle = true; setShirt(kicker, colOf(kickerKey)); setShirt(keeper, colOf(kickerKey === 'a' ? 'b' : 'a')); view = kickerKey === me ? 'k' : 'g'; setCam(view === 'k' ? CAMK : CAMG); };
    /** الركلة: L = { kok, kd, gok, gd, goal } */
    api.kick = async (L) => {
      idle = false;
      const X = [-2.5, 0, 2.5], tx = L.kok ? X[L.kd] : (L.kd >= 0 ? X[L.kd] : 0) + (Math.random() < 0.5 ? -2.4 : 2.4), ty = L.kok ? rnd(0.6, 2.1) : 3.6;
      const save = L.kok && L.gok && L.gd === L.kd;
      const p0 = new T.Vector3(0, 0.22, 0.2), p2 = new T.Vector3(tx, ty, save ? -11.2 : L.kok ? -12.6 : -14), p1 = new T.Vector3(tx * 0.5, ty + 1.6, -5);
      const curve = new T.QuadraticBezierCurve3(p0, p1, p2);
      // الركض نحو الكرة
      await anim(550, (k) => { kicker.position.z = 3.2 - k * 2.6; kicker.position.x = 0.7 - k * 0.6; const s = Math.sin(k * Math.PI * 3); kicker.userData.ll.rotation.x = s * 0.7; kicker.userData.rl.rotation.x = -s * 0.7; kicker.userData.la.rotation.x = -s * 0.5; kicker.userData.ra.rotation.x = s * 0.5; });
      kicker.userData.rl.rotation.x = -1.2; kicker.userData.ll.rotation.x = 0.4;
      trail = new T.Mesh(new T.TubeGeometry(curve, 40, 0.06, 6), trailM); sc.add(trail); trailM.opacity = 0.5;
      const dive = L.gok ? (L.gd === 0 ? -1 : L.gd === 2 ? 1 : 0) : (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.5 ? 1 : 0);
      const diveP = anim(620, (k) => { const e = ease(k); keeper.position.x = dive * 2.2 * e; keeper.position.y = dive ? Math.sin(k * Math.PI) * 0.9 + e * 0.1 : Math.sin(k * Math.PI) * 0.5; keeper.rotation.z = -dive * 1.15 * e; keeper.userData.la.rotation.z = 0.5 + 2.2 * e; keeper.userData.ra.rotation.z = -0.5 - 2.2 * e; });
      await anim(L.kok ? 700 : 850, (k) => { ball.position.copy(curve.getPointAt(Math.min(1, k))); ball.rotation.x -= 0.5; if (view === 'g') cam.lookAt(ball.position.x * 0.3, 1.4, ball.position.z * 0.5 + 2); });
      await diveP;
      if (save) await anim(500, (k) => { ball.position.set(tx + (tx > 0 ? 1 : -1) * k * 2, Math.max(0.22, ty * (1 - k) + Math.sin(k * Math.PI) * 0.6), -11.2 + k * 4); });
      else if (L.goal) { cheer = 2.4; await anim(450, (k) => { net.scale.z = 1 + Math.sin(k * Math.PI) * 0.35; ball.position.z = -12.6 - k * 0.8; ball.position.y = Math.max(0.22, ball.position.y - k * 0.06); }); }
      else await anim(300, () => {});
      trailM.opacity = 0;
      await anim(700, () => {});
    };
  }

  /* ============================ 🏎️ السباق ============================ */
  if (kind === 'race') {
    skyGrad('#5aa9e6', '#cfe8ff'); sc.fog = new T.Fog(0xcfe8ff, 70, 220);
    sc.add(new T.HemisphereLight(0xffffff, 0x4a7a3a, 0.9));
    const sun = sunL(0xfff1d6, 2.4, [30, 50, 20], 40);
    const gr = add(new T.PlaneGeometry(600, 600), std(0x5fae4c), sc); gr.rotation.x = -Math.PI / 2; gr.castShadow = false;
    const path = new T.CatmullRomCurve3([[0, 0, 0], [0, 0, -40], [18, 0, -75], [55, 0, -90], [85, 0, -70], [90, 0, -30], [70, 0, 0], [70, 0, 30]].map((p) => new T.Vector3(...p)));
    const N = 260, W2 = 6.5, pos = [], idx = [];
    for (let i = 0; i <= N; i++) { const u = i / N, p = path.getPointAt(u), tg = path.getTangentAt(u), sd = new T.Vector3(-tg.z, 0, tg.x).normalize(); pos.push(p.x + sd.x * W2, 0.03, p.z + sd.z * W2, p.x - sd.x * W2, 0.03, p.z - sd.z * W2); if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const rg = new T.BufferGeometry(); rg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); rg.setIndex(idx); rg.computeVertexNormals();
    const road = new T.Mesh(rg, std(0x3a3d44, { roughness: 0.9, side: T.DoubleSide })); road.receiveShadow = true; sc.add(road);
    const side = (u, d) => { const p = path.getPointAt(u), tg = path.getTangentAt(u), sd = new T.Vector3(-tg.z, 0, tg.x).normalize(); return { p: p.clone().addScaledVector(sd, d), a: Math.atan2(tg.x, tg.z) }; };
    for (let i = 0; i < 160; i++) { const u = i / 160; [W2 + 0.4, -W2 - 0.4].forEach((d) => { const { p, a } = side(u, d); const m = add(new T.BoxGeometry(0.6, 0.15, 1.3), std(i % 2 ? 0xffffff : 0xdc2626), sc, p.x, 0.08, p.z); m.rotation.y = a; m.castShadow = false; }); if (i % 2 === 0) { const { p, a } = side(u, 0); const m = add(new T.BoxGeometry(0.25, 0.05, 2), std(0xffffff), sc, p.x, 0.05, p.z); m.rotation.y = a; m.castShadow = false; } }
    for (let i = 0; i < (low ? 40 : 90); i++) { const u = Math.random(), d = (Math.random() < 0.5 ? 1 : -1) * rnd(12, 35), { p } = side(u, d); add(new T.CylinderGeometry(0.3, 0.4, 2.4, 6), std(0x7c4a21), sc, p.x, 1.2, p.z); add(new T.ConeGeometry(2, 4.5, 8), std(0x2f7d3a), sc, p.x, 4.2, p.z); }
    for (let i = 0; i < 50; i++) { const u = i / 50, { p, a } = side(u, (i % 2 ? 1 : -1) * (W2 + 3)); const b = add(new T.BoxGeometry(0.5, 0.8, 2.8), std(i % 4 < 2 ? 0xffffff : 0x1d4ed8), sc, p.x, 0.4, p.z); b.rotation.y = a; }
    const chk = tex(256, 64, (x) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); } });
    const gate = (u, label) => { const { p, a } = side(u, 0), g = new T.Group(); g.position.copy(p); g.rotation.y = a; sc.add(g); add(new T.BoxGeometry(0.6, 7, 0.6), std(0x111827), g, -W2 - 1, 3.5, 0); add(new T.BoxGeometry(0.6, 7, 0.6), std(0x111827), g, W2 + 1, 3.5, 0); add(new T.BoxGeometry(2 * W2 + 2.6, 1.6, 0.4), new T.MeshStandardMaterial({ map: label ? tex(512, 64, (x) => { x.fillStyle = '#0f5c46'; x.fillRect(0, 0, 512, 64); x.fillStyle = '#fff'; x.font = 'bold 40px Tajawal, sans-serif'; x.textAlign = 'center'; x.fillText(label, 256, 46); }) : chk }), g, 0, 7, 0); };
    gate(0.035, 'انطلق'); gate(0.965, '');
    function car(col) {
      const g = new T.Group(), body = std(col, { roughness: 0.35, metalness: 0.3 });
      add(new T.BoxGeometry(2, 0.55, 4.2), body, g, 0, 0.6, 0); add(new T.BoxGeometry(1.6, 0.5, 1.8), std(0x93c5fd, { roughness: 0.1, metalness: 0.4 }), g, 0, 1.1, 0.2); add(new T.BoxGeometry(1.7, 0.08, 1.9), body, g, 0, 1.38, 0.2); add(new T.BoxGeometry(2.2, 0.1, 0.5), std(0x111111), g, 0, 1.2, -1.9);
      const wheels = [[-1, -1.3], [1, -1.3], [-1, 1.3], [1, 1.3]].map(([x, z]) => { const w = add(new T.CylinderGeometry(0.42, 0.42, 0.35, 16), std(0x111111), g, x, 0.42, z); w.rotation.z = Math.PI / 2; add(new T.CylinderGeometry(0.2, 0.2, 0.37, 8), std(0xd1d5db, { metalness: 0.8 }), w, 0, 0, 0); return w; });
      [-0.6, 0.6].forEach((x) => add(new T.BoxGeometry(0.4, 0.15, 0.1), std(0xfef3c7, { emissive: 0xfff2b3, emissiveIntensity: 2 }), g, x, 0.65, 2.12));
      [-0.6, 0.6].forEach((x) => add(new T.BoxGeometry(0.4, 0.15, 0.1), std(0xef4444, { emissive: 0xff2222, emissiveIntensity: 2 }), g, x, 0.65, -2.12));
      g.userData.wheels = wheels; sc.add(g); return g;
    }
    const cars = { a: car(colOf('a')), b: car(colOf('b')) }, lane = { a: 2.6, b: -2.6 }, prog = { a: 0, b: 0 }, tgt = { a: 0, b: 0 }, shake = { a: 0, b: 0 };
    const smokeM = new T.MeshStandardMaterial({ color: 0xeeeeee, transparent: true, opacity: 0.55 }), puffs = [];
    const U = (p) => 0.035 + (p / 8) * 0.93;
    const place = (k) => { const u = U(prog[k]), { p, a } = side(Math.min(0.999, u), lane[k]); const c = cars[k]; c.position.set(p.x + (shake[k] ? rnd(-0.08, 0.08) : 0), 0, p.z); c.rotation.y = a; };
    place('a'); place('b');
    tick = (dt, t) => {
      ['a', 'b'].forEach((k) => { const d = tgt[k] - prog[k]; const v = Math.min(Math.abs(d), dt * 1.6); prog[k] += Math.sign(d) * v; cars[k].userData.wheels.forEach((w) => (w.rotation.x += v * 12)); if (shake[k] > 0) shake[k] -= dt; place(k); if (v > 0.001 && Math.random() < 0.6) { const m = new T.Mesh(new T.SphereGeometry(rnd(0.2, 0.45), 6, 5), smokeM.clone()); const back = cars[k].localToWorld(new T.Vector3(rnd(-0.5, 0.5), 0.4, -2.4)); m.position.copy(back); sc.add(m); puffs.push({ m, life: 1 }); } });
      for (let i = puffs.length - 1; i >= 0; i--) { const q = puffs[i]; q.life -= dt * 1.4; q.m.position.y += dt * 0.6; q.m.scale.multiplyScalar(1 + dt * 1.2); q.m.material.opacity = Math.max(0, q.life * 0.5); if (q.life <= 0) { sc.remove(q.m); q.m.geometry.dispose(); q.m.material.dispose(); puffs.splice(i, 1); } }
      const c = cars[me], back = c.localToWorld(new T.Vector3(-lane[me] * 0.4, 5.5, -11)), look = c.localToWorld(new T.Vector3(-lane[me] * 0.4, 0.8, 12));
      cam.position.lerp(back, Math.min(1, dt * 4)); cam.lookAt(look);
      sun.position.set(c.position.x + 30, 50, c.position.z + 20); sun.target.position.copy(c.position); sun.target.updateMatrixWorld();
    };
    { const c = cars[me]; cam.position.copy(c.localToWorld(new T.Vector3(0, 5.5, -11))); }
    api.progress = (k, p) => { tgt[k] = Math.max(0, Math.min(8, p)); };
    api.stall = (k) => { shake[k] = 1.2; };
  }

  /* ============================ 🪢 شدّ الحبل ============================ */
  if (kind === 'rope') {
    skyGrad('#f59e0b', '#fde68a'); sc.fog = new T.Fog(0xfde68a, 50, 140);
    sc.add(new T.HemisphereLight(0xfff7e6, 0xc8a26a, 0.9));
    sunL(0xffe2b0, 2.6, [-25, 30, 18], 25);
    const sand = add(new T.PlaneGeometry(200, 200, low ? 20 : 80, low ? 20 : 80), std(0xe8c98f, { roughness: 1 }), sc); sand.rotation.x = -Math.PI / 2; sand.castShadow = false;
    { const p = sand.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 0.3) * Math.cos(p.getY(i) * 0.25) * 0.15); sand.geometry.computeVertexNormals(); }
    const sea = add(new T.PlaneGeometry(400, 120), std(0x1e88c8, { roughness: 0.15, metalness: 0.2 }), sc, 0, 0.05, -70); sea.rotation.x = -Math.PI / 2;
    const foam = []; for (let i = 0; i < 5; i++) { const f = add(new T.PlaneGeometry(400, 0.8), std(0xffffff, { transparent: true, opacity: 0.6 }), sc, 0, 0.08, -11 - i * 2.5); f.rotation.x = -Math.PI / 2; foam.push(f); }
    add(new T.SphereGeometry(8, 24, 16), new T.MeshBasicMaterial({ color: 0xfff1b8 }), sc, 30, 18, -150).castShadow = false;
    const palm = (x, z, h) => { const g = new T.Group(); g.position.set(x, 0, z); sc.add(g); for (let i = 0; i < 7; i++) add(new T.CylinderGeometry(0.32 - i * 0.02, 0.36 - i * 0.02, h / 7, 8), std(0x8a5a2b), g, i * 0.12, (i + 0.5) * (h / 7), 0); const top = new T.Group(); top.position.set(0.85, h - 0.4, 0); g.add(top); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, l = add(new T.ConeGeometry(0.5, 4, 4), std(0x2f8f46), top, Math.cos(a) * 1.8, 0, Math.sin(a) * 1.8); l.rotation.z = Math.PI / 2 - 0.4; l.rotation.y = -a; } return top; };
    const tops = [palm(-14, -6, 8), palm(15, -8, 9), palm(-20, 2, 7), palm(19, 3, 7.5)];
    const AR = new T.Group(); AR.rotation.y = -0.75; sc.add(AR);
    const pit = add(new T.CircleGeometry(1.6, 24), std(0xc9a36a, { roughness: 1 }), AR, 0, 0.03, 0); pit.rotation.x = -Math.PI / 2; pit.castShadow = false;
    [-2.4, 2.4].forEach((x) => { const m = add(new T.BoxGeometry(0.15, 0.03, 3), std(0xffffff), AR, x, 0.05, 0); m.castShadow = false; });
    const RG = new T.Group(); AR.add(RG); // الحبل واللاعبان يتحركون معاً
    const rope = add(new T.CylinderGeometry(0.08, 0.08, 9.5, 10), std(0xb07a3a), RG, 0.5, 1.15, 0); rope.rotation.z = Math.PI / 2;
    add(new T.BoxGeometry(0.12, 0.6, 0.45), std(0xdc2626), RG, 0.5, 0.8, 0);
    const PA = person(colOf('a'), { num: '١' }), PB = person(colOf('b'), { num: '٢', skin: 0xa8774c });
    // «a» على اليمين (مثل ترتيب الأسماء)
    PA.rotation.order = PB.rotation.order = 'YXZ';
    PA.position.set(3.6, 0, 0); PA.rotation.y = Math.PI / 2; RG.add(PA);
    PB.position.set(-2.6, 0, 0); PB.rotation.y = -Math.PI / 2; RG.add(PB);
    const pose = (P, lean) => { P.rotation.x = -lean; P.userData.la.rotation.x = -1.35; P.userData.ra.rotation.x = -1.35; P.userData.ll.rotation.x = 0.5 * lean * 2; P.userData.rl.rotation.x = -0.4 * lean * 2; };
    pose(PA, 0.3); pose(PB, 0.3);
    const dustM = new T.MeshStandardMaterial({ color: 0xf3dfb2, transparent: true, opacity: 0.7 }), dust = [];
    const burst = (x) => { for (let i = 0; i < (low ? 6 : 14); i++) { const m = new T.Mesh(new T.SphereGeometry(rnd(0.1, 0.28), 6, 5), dustM.clone()); m.position.set(x + rnd(-0.5, 0.5), rnd(0.1, 0.4), rnd(-0.5, 0.5)); AR.add(m); dust.push({ m, v: new T.Vector3(rnd(-1, 1), rnd(0.5, 1.6), rnd(-1, 1)), life: 1 }); } };
    const jump = low ? null : (() => { const cc = [0xdc2626, 0x2563eb, 0xfacc15, 0xffffff, 0x16a34a], L = []; for (let i = 0; i < 12; i++) { const p = person(cc[i % cc.length], { shorts: 0x374151 }); p.scale.setScalar(0.8); p.position.set(-11 + i * 1.9, 0, -8 - (i % 3) * 0.7); sc.add(p); L.push(p); } return (amp, t) => L.forEach((p, i) => { p.position.y = Math.max(0, Math.sin(t * 9 + i)) * amp; p.userData.la.rotation.z = 2.6 * (amp > 0.1 ? 1 : 0.3); p.userData.ra.rotation.z = -2.6 * (amp > 0.1 ? 1 : 0.3); }); })();
    let cur = 0, tgtX = 0, cheer = 0;
    cam.fov = 58; cam.updateProjectionMatrix(); cam.position.set(1.6, 5.4, 12.5); cam.lookAt(0.9, 1.0, -1);
    tick = (dt, t) => {
      cur += (tgtX - cur) * Math.min(1, dt * 5); RG.position.x = cur;
      const wob = Math.sin(t * 14) * 0.03; PA.rotation.x = -0.3 - wob; PB.rotation.x = -0.3 + wob;
      tops.forEach((tp, i) => (tp.rotation.z = Math.sin(t * 1.3 + i) * 0.06));
      foam.forEach((f, i) => (f.position.z = -11 - i * 2.5 + Math.sin(t * 0.8 + i) * 0.6));
      for (let i = dust.length - 1; i >= 0; i--) { const q = dust[i]; q.life -= dt * 1.3; q.m.position.addScaledVector(q.v, dt); q.v.y -= dt * 2; q.m.material.opacity = Math.max(0, q.life * 0.7); if (q.life <= 0) { AR.remove(q.m); q.m.geometry.dispose(); q.m.material.dispose(); dust.splice(i, 1); } }
      if (jump) { if (cheer > 0) { cheer -= dt; jump(0.5, t); } else jump(0.05, t); }
    };
    /** pos: الموجب نحو «a» (اليمين)، والفوز عند ٤ */
    api.pos = (pos, puller) => { tgtX = pos * 0.45; if (puller) { burst(puller === 'a' ? -2.6 + pos * 0.45 : 3.6 + pos * 0.45); const P = puller === 'a' ? PA : PB; anim(450, (k) => pose(P, 0.3 + Math.sin(k * Math.PI) * 0.35)); cheer = 0.8; } };
    api.fall = async (loser) => { const P = loser === 'a' ? PA : PB; cheer = 3; burst(P.position.x + RG.position.x); await anim(700, (k) => { P.rotation.x = (loser === 'a' ? 1 : 1) * 1.3 * ease(k); P.position.y = -0.2 * k; }); };
  }

  raf = requestAnimationFrame(loop);
  return api;
}
