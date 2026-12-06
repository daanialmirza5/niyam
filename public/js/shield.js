// The "compliance shield": a low-poly geodesic shell whose colour and
// integrity follow the readiness score. Low score: red, fractured, restless.
// High score: teal, whole, calm. Loaded lazily; the page works without WebGL.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let THREE_P = null;
const loadThree = () => (THREE_P ||= import('/vendor/three/three.module.js'));

function webgl() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

export async function mountShield(host, { score = 50, interactive = true, distance = 8.4 } = {}) {
  if (!webgl()) return { setScore() {}, destroy() {} };
  const THREE = await loadThree();
  const w = () => host.clientWidth || 360, h = () => host.clientHeight || 360;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w(), h());
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, w() / h(), 0.1, 100);
  camera.position.set(0, 0, distance);

  const group = new THREE.Group();
  scene.add(group);

  // Shell: icosahedron faces split into separate shards so they can drift apart.
  const base = new THREE.IcosahedronGeometry(1.45, 1).toNonIndexed();
  const pos = base.attributes.position;
  const faces = pos.count / 3;
  const centers = [], normals = [];
  for (let f = 0; f < faces; f++) {
    const c = new THREE.Vector3();
    for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(pos, f * 3 + k));
    c.divideScalar(3);
    centers.push(c.clone()); normals.push(c.clone().normalize());
  }
  const orig = pos.array.slice();
  const shellMat = new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false });
  const shell = new THREE.Mesh(base, shellMat);
  // Each shard gets its own outline (3 segments), updated in place every frame.
  const edgeArr = new Float32Array(faces * 18);
  const edgesGeo = new THREE.BufferGeometry();
  edgesGeo.setAttribute('position', new THREE.BufferAttribute(edgeArr, 3));
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.75 });
  const edges = new THREE.LineSegments(edgesGeo, edgeMat);
  edges.frustumCulled = false; shell.frustumCulled = false;
  group.add(shell, edges);

  // Vertex sparks.
  const vGeo = new THREE.IcosahedronGeometry(1.45, 1);
  const dotMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.05, transparent: true, opacity: 0.9 });
  const dots = new THREE.Points(vGeo, dotMat);
  group.add(dots);

  // Inner core glow (sprite with radial gradient texture).
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'); const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.35, 'rgba(255,255,255,.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const coreMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), color: 0x2dd4bf, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const core = new THREE.Sprite(coreMat); core.scale.set(2.6, 2.6, 1);
  group.add(core);

  // Orbit ring with a few travelling particles (data in motion).
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.006, 8, 160), new THREE.MeshBasicMaterial({ color: 0x8b9cff, transparent: true, opacity: 0.45 }));
  ring.rotation.x = Math.PI / 2.35; ring.rotation.y = 0.35;
  scene.add(ring);
  const orbiters = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), new THREE.MeshBasicMaterial({ color: 0xc7d0ff }));
    m.userData.phase = (i / 5) * Math.PI * 2; m.userData.speed = 0.25 + i * 0.03;
    ring.add(m); orbiters.push(m);
  }

  const RED = new THREE.Color(0xfb7185), AMBER = new THREE.Color(0xfbbf24), TEAL = new THREE.Color(0x2dd4bf);
  let target = score, cur = score;
  const colorFor = s => s < 50 ? RED.clone().lerp(AMBER, s / 50) : AMBER.clone().lerp(TEAL, (s - 50) / 50);

  let mx = 0, my = 0;
  const onMove = e => { const r = host.getBoundingClientRect(); mx = ((e.clientX - r.left) / r.width - 0.5); my = ((e.clientY - r.top) / r.height - 0.5); };
  if (interactive) addEventListener('pointermove', onMove, { passive: true });

  let visible = true, raf = 0, t0 = performance.now();
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) loop(); });
  io.observe(host);
  const ro = new ResizeObserver(() => { renderer.setSize(w(), h()); camera.aspect = w() / h(); camera.updateProjectionMatrix(); if (reduce) frame(0); });
  ro.observe(host);

  function frame(t) {
    cur += (target - cur) * 0.05;
    const s = Math.max(0, Math.min(100, cur));
    const broken = 1 - s / 100;
    const col = colorFor(s);
    edgeMat.color.copy(col); shellMat.color.copy(col); coreMat.color.copy(col);
    edgeMat.opacity = 0.45 + 0.4 * (s / 100);
    coreMat.opacity = 0.25 + 0.4 * (s / 100);
    // Shards drift outward and jitter in proportion to non-compliance.
    const arr = pos.array;
    for (let f = 0; f < faces; f++) {
      const n = normals[f];
      const wob = reduce ? 0 : Math.sin(t * 0.0012 + f * 1.7) * 0.5 + 0.5;
      const d = broken * (0.12 + 0.22 * wob) * ((f * 7919) % 5 === 0 ? 1.6 : 1);
      for (let k = 0; k < 3; k++) {
        const i = (f * 3 + k) * 3;
        arr[i] = orig[i] + n.x * d; arr[i + 1] = orig[i + 1] + n.y * d; arr[i + 2] = orig[i + 2] + n.z * d;
      }
      // Outline: (v0,v1) (v1,v2) (v2,v0)
      const b = f * 9, e = f * 18;
      const order = [0, 1, 1, 2, 2, 0];
      for (let s = 0; s < 6; s++) { const src = b + order[s] * 3; edgeArr[e + s * 3] = arr[src]; edgeArr[e + s * 3 + 1] = arr[src + 1]; edgeArr[e + s * 3 + 2] = arr[src + 2]; }
    }
    pos.needsUpdate = true;
    edgesGeo.attributes.position.needsUpdate = true;
    const spin = reduce ? 0 : t * 0.00018 * (1 + broken * 1.5);
    group.rotation.y = spin + mx * 0.6;
    group.rotation.x = 0.25 + my * 0.4 + (reduce ? 0 : Math.sin(t * 0.0004) * 0.08);
    for (const o of orbiters) { const a = o.userData.phase + (reduce ? 0 : t * 0.001 * o.userData.speed); o.position.set(Math.cos(a) * 2.25, Math.sin(a) * 2.25, 0); }
    renderer.render(scene, camera);
  }
  function loop() {
    raf = 0;
    if (!visible) return;
    frame(performance.now() - t0);
    if (!reduce) raf = requestAnimationFrame(loop);
  }
  loop();

  return {
    setScore(n) { target = n; if (reduce) { cur = n; frame(0); } },
    destroy() { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); removeEventListener('pointermove', onMove); renderer.dispose(); renderer.domElement.remove(); },
  };
}
