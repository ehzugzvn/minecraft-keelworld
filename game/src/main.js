// KEELWORLD — a voxel raft that floats, and that leans toward the weight you build.
//
// The one bent rule: gravity is local to the raft. Every block you place moves the
// island's centre of mass, the whole raft rolls toward that mass, and "down" rotates
// with the deck. A tower at the centre is safe; a heavy stack near the rim is not.
// Pass 34 degrees of tilt and the keel gives up: the island capsizes and you lose.
//
// Single-file engine: world, balance model, player, render and HUD, all here.
// Pure vanilla JS over a vendored three.js build. No network requests, no build step.

const THREE = globalThis.THREE;

// ---------------------------------------------------------------- constants

const DECK = 0;                    // y of the deck block layer, its top face is y = 1
const TILT_GAIN = 0.56;            // radians of roll per block of centre-of-mass offset
const CAPSIZE = 0.594;             // 34 degrees, in radians
const TOWER_TARGET = 20;
const CHARM_TOTAL = 5;
const REACH = 6.2;
const GRAVITY = 27;
const JUMP = 9.1;
const EYE = 1.62;
const PLAYER_HALF = 0.3;
const PLAYER_H = 1.78;
const STEP = 1 / 120;

const WEIGHT = {
  grass: 1, soil: 1, stone: 1, dark: 1, crystal: 1, charm: 1, keelcore: 1,
  plank: 5, ballast: 20,
};

const PALETTE = {
  grass:   { top: 0x7fbf5f, side: 0x6a9d4c, bottom: 0x6a5a44 },
  soil:    { top: 0x7c6247, side: 0x6d543d, bottom: 0x5c4633 },
  stone:   { top: 0x6f7d84, side: 0x5d6a71, bottom: 0x4c575d },
  dark:    { top: 0x4d5b63, side: 0x414d55, bottom: 0x333d44 },
  crystal: { top: 0x9fe8d6, side: 0x74c7b4, bottom: 0x5aa899 },
  charm:   { top: 0xffcf6b, side: 0xf2a93f, bottom: 0xd88a2a },
  plank:   { top: 0xd9a961, side: 0xb98a4c, bottom: 0x9a6f3d },
  ballast: { top: 0x8f7d9c, side: 0x736580, bottom: 0x584d63 },
  keelcore:{ top: 0x5d7f8f, side: 0x4a6a78, bottom: 0x395360 },
};

// ---------------------------------------------------------------- seeded rng

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- renderer

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight, false);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb7c6c2, 55, 210);

const world = new THREE.Group();       // the raft: everything that leans
scene.add(world);

const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.08, 600);
camera.rotation.order = 'YXZ';
scene.add(camera);                     // placed in world space; it leans with the raft in play

// ---------------------------------------------------------------- sky & sea

function buildSky() {
  const geo = new THREE.SphereGeometry(320, 24, 18);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0x102a3c);
  const mid = new THREE.Color(0x7c9fa8);
  const horizon = new THREE.Color(0xf0c08a);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.clamp(pos.getY(i) / 320, -0.25, 1);
    if (h > 0.18) c.copy(mid).lerp(top, Math.min(1, (h - 0.18) / 0.7));
    else c.copy(horizon).lerp(mid, THREE.MathUtils.clamp((h + 0.25) / 0.43, 0, 1));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }));
  scene.add(mesh);

  // low sun
  const sun = new THREE.Mesh(new THREE.CircleGeometry(11, 32), new THREE.MeshBasicMaterial({ color: 0xffe1a3, fog: false, transparent: true, opacity: 0.92 }));
  sun.position.set(-120, 26, -230);
  sun.lookAt(0, 20, 0);
  scene.add(sun);
}
buildSky();

function buildSea() {
  const geo = new THREE.PlaneGeometry(900, 900, 90, 90);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c1 = new THREE.Color(0x24596b);
  const c2 = new THREE.Color(0x2f7484);
  const rnd = mulberry32(88);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = Math.sin(x * 0.08) * 0.6 + Math.cos(z * 0.11) * 0.5 + (rnd() - 0.5) * 0.5;
    pos.setY(i, y);
    const c = c1.clone().lerp(c2, (y + 1) * 0.5);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const sea = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }));
  sea.position.y = -30;
  scene.add(sea);

  // distant rocks, so the sea is not empty
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x51636b, roughness: 1, flatShading: true });
  const deco = new THREE.Group();
  const spots = [[-70, -22, -120, 12], [90, -18, -95, 8], [-110, -24, 40, 15], [60, -26, 90, 6], [10, -24, -170, 20]];
  for (const [x, y, z, s] of spots) {
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(rockGeo, rockMat);
      m.position.set(x + (i - 1.5) * s * 0.5, y - i * s * 0.15, z + (i % 2) * s * 0.4);
      m.scale.setScalar(s * (0.5 + ((i * 37) % 10) / 22));
      m.rotation.set(i, i * 1.7, i * 0.6);
      deco.add(m);
    }
  }
  scene.add(deco);

  // clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf3ece0, transparent: true, opacity: 0.62, fog: false });
  const rnd2 = mulberry32(21);
  for (let i = 0; i < 22; i++) {
    const g = new THREE.Group();
    const n = 3 + Math.floor(rnd2() * 3);
    for (let j = 0; j < n; j++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), cloudMat);
      m.scale.set(5 + rnd2() * 9, 1.1 + rnd2() * 1.2, 3 + rnd2() * 5);
      m.position.set((rnd2() - 0.5) * 16, (rnd2() - 0.5) * 2, (rnd2() - 0.5) * 8);
      g.add(m);
    }
    const a = rnd2() * Math.PI * 2, r = 70 + rnd2() * 120;
    g.position.set(Math.cos(a) * r, 26 + rnd2() * 34, Math.sin(a) * r);
    scene.add(g);
  }
}
buildSea();

// lights
scene.add(new THREE.HemisphereLight(0xcfe6ea, 0x5c6a55, 1.45));
const sunLight = new THREE.DirectionalLight(0xffe3c0, 1.75);
sunLight.position.set(-38, 52, -24);
scene.add(sunLight);
const fillLight = new THREE.DirectionalLight(0x7fb6d9, 0.5);
fillLight.position.set(30, -18, 28);
scene.add(fillLight);

// ---------------------------------------------------------------- block grid

const blocks = new Map();                       // "x,y,z" -> { x, y, z, t }
const key = (x, y, z) => `${x},${y},${z}`;
const solidAt = (x, y, z) => blocks.has(key(x, y, z));

function generate() {
  blocks.clear();
  const rnd = mulberry32(20261130);
  const RAD = 8.2;
  for (let x = -10; x <= 9; x++) {
    for (let z = -10; z <= 9; z++) {
      const cx = x + 0.5, cz = z + 0.5;
      const r = Math.hypot(cx, cz);
      const wobble = (rnd() - 0.5) * 0.55;
      const edge = RAD + wobble;
      if (r > edge) continue;
      const put = (y, t) => blocks.set(key(x, y, z), { x, y, z, t });
      put(0, 'grass');
      if (r < edge - 0.85) put(-1, 'soil');
      if (r < edge - 1.75) put(-2, 'stone');
      if (r < edge - 2.7) put(-3, 'stone');
      if (r < edge - 3.7) put(-4, 'dark');
      if (r < edge - 4.9 && rnd() < 0.85) put(-5, 'dark');
      if (r < 2.2 && rnd() < 0.9) put(-6, 'keelcore');
      if (r > 2.6 && r < 6.4 && rnd() < 0.16) put(-4, 'crystal');
    }
  }
  // drifting charm blocks: the reason to walk the rim
  const charms = [[5, 1, 4], [-5, 1, 3], [3, 1, -6], [-6, 1, -2], [1, 1, -7]];
  for (const [x, y, z] of charms) {
    if (solidAt(x, DECK, z)) blocks.set(key(x, y, z), { x, y, z, t: 'charm' });
  }
}
generate();

// ---------------------------------------------------------------- block meshes

function faceColors(type) {
  const p = PALETTE[type] ?? PALETTE.stone;
  const top = new THREE.Color(p.top);
  const side = new THREE.Color(p.side);
  const bottom = new THREE.Color(p.bottom);
  // BoxGeometry group order: +x, -x, +y, -y, +z, -z, four vertices each
  const cols = [];
  const push = (c) => { for (let i = 0; i < 4; i++) cols.push(c.r, c.g, c.b); };
  push(side); push(side); push(top); push(bottom); push(side); push(side);
  return new Float32Array(cols);
}

const blockGeo = new THREE.BoxGeometry(1, 1, 1);
const geoByType = {};
const matByType = {};
for (const type of Object.keys(PALETTE)) {
  const g = blockGeo.clone();
  g.setAttribute('color', new THREE.BufferAttribute(faceColors(type), 3));
  geoByType[type] = g;
  matByType[type] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.02, flatShading: true });
}
matByType.charm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, emissive: 0x5a3a00, emissiveIntensity: 0.8 });
matByType.ballast = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 });
matByType.crystal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15, emissive: 0x1d5a50, emissiveIntensity: 0.5 });

const blockRoot = new THREE.Group();
world.add(blockRoot);
let meshes = [];

const tmpMatrix = new THREE.Matrix4();
const tmpColor = new THREE.Color();

function rebuildMeshes() {
  for (const m of meshes) { blockRoot.remove(m); m.dispose(); }
  meshes = [];
  const byType = new Map();
  for (const b of blocks.values()) {
    let list = byType.get(b.t);
    if (!list) { list = []; byType.set(b.t, list); }
    list.push(b);
  }
  for (const [type, list] of byType) {
    const mesh = new THREE.InstancedMesh(geoByType[type], matByType[type], list.length);
    const cells = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      tmpMatrix.makeTranslation(b.x + 0.5, b.y + 0.5, b.z + 0.5);
      mesh.setMatrixAt(i, tmpMatrix);
      const v = 0.94 + (((b.x * 73 + b.y * 151 + b.z * 37) % 13) / 13) * 0.12;
      mesh.setColorAt(i, tmpColor.setRGB(v, v, v));
      cells.push(key(b.x, b.y, b.z));
    }
    mesh.userData.cells = cells;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    blockRoot.add(mesh);
    meshes.push(mesh);
  }
}

// ---------------------------------------------------------------- balance model

const state = {
  phase: 'title',        // title | play | flipping | lost | won
  charmCount: 0,
  ballast: 0,
  selected: 'plank',
  towerHeight: 0,
  tilt: { x: 0, z: 0 },
  target: { x: 0, z: 0 },
  com: { x: 0, z: 0 },
  offset: { x: 0, z: 0 },
  flipT: 0,
};

function recomputeBalance() {
  let sx = 0, sy = 0, sz = 0, sw = 0;
  for (const b of blocks.values()) {
    const w = WEIGHT[b.t] ?? 1;
    sx += w * (b.x + 0.5);
    sy += w * (b.y + 0.5);
    sz += w * (b.z + 0.5);
    sw += w;
  }
  const com = { x: sx / sw, z: sz / sw };
  state.com = com;
  state.offset = { x: com.x, z: com.z };
  state.target = { x: com.x * TILT_GAIN, z: com.z * TILT_GAIN };
}

function recomputeTower() {
  let best = 0;
  for (const b of blocks.values()) {
    if (b.t !== 'plank' && b.t !== 'ballast') continue;
    if (Math.abs(b.x + 0.5) <= 3.05 && Math.abs(b.z + 0.5) <= 3.05) {
      best = Math.max(best, b.y + 1);
    }
  }
  state.towerHeight = best;
}

function tiltMagnitude() {
  return Math.hypot(state.tilt.x, state.tilt.z);
}

// ---------------------------------------------------------------- player

const player = {
  x: 0.5, y: 1, z: 6.2,
  vx: 0, vy: 0, vz: 0,
  yaw: 0, pitch: -0.08,
  onGround: false,
};

function collides(px, py, pz) {
  const minX = Math.floor(px - PLAYER_HALF), maxX = Math.floor(px + PLAYER_HALF - 1e-6);
  const minY = Math.floor(py), maxY = Math.floor(py + PLAYER_H - 1e-6);
  const minZ = Math.floor(pz - PLAYER_HALF), maxZ = Math.floor(pz + PLAYER_HALF - 1e-6);
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++)
      for (let z = minZ; z <= maxZ; z++)
        if (solidAt(x, y, z)) return true;
  return false;
}

function moveAxis(axis, delta) {
  if (delta === 0) return false;
  const next = { x: player.x, y: player.y, z: player.z };
  next[axis] += delta;
  if (!collides(next.x, next.y, next.z)) {
    player[axis] = next[axis];
    return false;
  }
  // slide up to the obstacle one small step at a time
  const steps = Math.ceil(Math.abs(delta) / 0.08);
  const inc = delta / steps;
  for (let i = 0; i < steps; i++) {
    const probe = { x: player.x, y: player.y, z: player.z };
    probe[axis] += inc;
    if (collides(probe.x, probe.y, probe.z)) return true;
    player[axis] = probe[axis];
  }
  return false;
}

function physics(dt) {
  if (state.phase !== 'play') return;
  const speed = 4.9;
  let wishX = 0, wishZ = 0;
  if (keys.has('KeyW')) wishZ -= 1;
  if (keys.has('KeyS')) wishZ += 1;
  if (keys.has('KeyA')) wishX -= 1;
  if (keys.has('KeyD')) wishX += 1;
  const len = Math.hypot(wishX, wishZ);
  if (len > 0) { wishX /= len; wishZ /= len; }
  const cos = Math.cos(player.yaw), sin = Math.sin(player.yaw);
  const dx = wishX * cos - wishZ * sin;
  const dz = wishX * sin + wishZ * cos;
  const accel = player.onGround ? 44 : 16;
  player.vx += (dx * speed - player.vx) * Math.min(1, accel * dt);
  player.vz += (dz * speed - player.vz) * Math.min(1, accel * dt);

  player.vy -= GRAVITY * dt;
  if (keys.has('Space') && player.onGround) {
    player.vy = JUMP;
    player.onGround = false;
  }

  moveAxis('x', player.vx * dt);
  moveAxis('z', player.vz * dt);
  const hitY = moveAxis('y', player.vy * dt);
  if (hitY) {
    if (player.vy < 0) player.onGround = true;
    player.vy = 0;
  } else {
    player.onGround = false;
  }
  // stand on top of the deck: the deck's collision already does this, keep a floor guard
  if (player.y < -18) fail('FALLEN', 'You stepped off the raft and the sea took you.');
}

// ---------------------------------------------------------------- input

const keys = new Set();
let pointerLocked = false;
let camOverride = null;

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'KeyR') resetGame();
  if (e.code === 'Digit1') selectBlock('plank');
  if (e.code === 'Digit2') selectBlock('ballast');
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousedown', (e) => {
  if (state.phase === 'title') return;
  if (shotMode) return;
  if (!pointerLocked) { canvas.requestPointerLock?.(); return; }
  if (state.phase !== 'play') return;
  if (e.button === 0) breakBlock();
  if (e.button === 2) placeBlock();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  document.getElementById('crosshair').classList.toggle('on', pointerLocked && state.phase === 'play');
});
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked || state.phase !== 'play') return;
  player.yaw -= e.movementX * 0.0024;
  player.pitch -= e.movementY * 0.0024;
  player.pitch = THREE.MathUtils.clamp(player.pitch, -1.35, 1.35);
});

function selectBlock(kind) {
  if (kind === 'ballast' && state.ballast <= 0) { toast('No ballast yet — break a charm'); return; }
  state.selected = kind;
  document.getElementById('slot1').classList.toggle('sel', kind === 'plank');
  document.getElementById('slot2').classList.toggle('sel', kind === 'ballast');
}

// ---------------------------------------------------------------- edit blocks

const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

function pickBlock() {
  raycaster.setFromCamera(screenCenter, camera);
  raycaster.far = REACH + 2;
  const hits = raycaster.intersectObjects(meshes, false);
  for (const hit of hits) {
    const cell = hit.object.userData.cells[hit.instanceId];
    const b = blocks.get(cell);
    if (!b) continue;
    if (hit.distance > REACH) return null;
    const local = world.worldToLocal(hit.point.clone());
    const n = hit.face.normal;
    return { block: b, local, normal: { x: n.x, y: n.y, z: n.z } };
  }
  return null;
}

function breakBlock() {
  const hit = pickBlock();
  if (!hit) return;
  const { block } = hit;
  if (block.t === 'keelcore' && block.y <= -5) { toast('The keel core is not yours to break'); return; }
  blocks.delete(key(block.x, block.y, block.z));
  if (block.t === 'charm') {
    state.charmCount++;
    state.ballast += 3;
    toast(`Charm salvaged — 3 ballast blocks`);
  }
  afterEdit();
}

function placeBlock() {
  const hit = pickBlock();
  if (!hit) return;
  const n = hit.normal;
  const tx = hit.block.x + n.x, ty = hit.block.y + n.y, tz = hit.block.z + n.z;
  if (solidAt(tx, ty, tz)) return;
  if (ty < -6) return;
  const kind = state.selected === 'ballast' && state.ballast > 0 ? 'ballast' : 'plank';
  if (kind === 'ballast') state.ballast--;
  blocks.set(key(tx, ty, tz), { x: tx, y: ty, z: tz, t: kind });
  // a placed block nudges the player out of the way rather than trapping them
  if (collides(player.x, player.y, player.z)) player.y = Math.min(player.y + 1, ty + 1);
  afterEdit();
}

function afterEdit() {
  rebuildMeshes();
  recomputeBalance();
  recomputeTower();
  updateHud();
  if (state.towerHeight >= TOWER_TARGET && state.phase === 'play') win();
  if (state.selected === 'ballast' && state.ballast <= 0) selectBlock('plank');
}

// ---------------------------------------------------------------- HUD

const el = (id) => document.getElementById(id);
const hud = el('hud');
let toastTimer = 0;

function toast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}

function updateHud() {
  el('towerH').textContent = state.towerHeight;
  el('towerBar').style.width = `${Math.min(100, (state.towerHeight / TOWER_TARGET) * 100)}%`;
  el('charms').textContent = state.charmCount;
  el('ballastN').textContent = state.ballast;
  const deg = THREE.MathUtils.radToDeg(tiltMagnitude());
  el('tiltTxt').textContent = `${deg.toFixed(1)}\u00b0`;
  el('tiltTxt').style.color = deg > 26 ? '#ff6b5e' : (deg > 16 ? '#ffcf6b' : '#f2e7d0');
  const needle = el('needle');
  const frac = THREE.MathUtils.clamp(0.5 + state.tilt.x / (CAPSIZE * 2), 0.03, 0.97);
  needle.style.left = `${(0.06 + frac * 0.88) * 100}%`;
  const dot = el('comDot');
  dot.style.left = `${50 + THREE.MathUtils.clamp(state.com.x / 7.5, -1, 1) * 42}%`;
  dot.style.top = `${50 + THREE.MathUtils.clamp(state.com.z / 7.5, -1, 1) * 42}%`;
}

// ---------------------------------------------------------------- flow

function startGame() {
  el('title').classList.remove('on');
  el('win').classList.remove('on');
  el('lose').classList.remove('on');
  hud.classList.add('on');
  state.phase = 'play';
  updateHud();
  canvas.requestPointerLock?.();
}

function resetGame() {
  generate();
  rebuildMeshes();
  recomputeBalance();
  recomputeTower();
  state.phase = 'play';
  state.charmCount = 0;
  state.ballast = 0;
  state.selected = 'plank';
  state.tilt.x = 0; state.tilt.z = 0;
  state.flipT = 0;
  player.x = 0.5; player.y = 1.2; player.z = 6.2;
  player.vx = player.vy = player.vz = 0;
  player.yaw = 0; player.pitch = -0.08;
  el('win').classList.remove('on');
  el('lose').classList.remove('on');
  el('title').classList.remove('on');
  hud.classList.add('on');
  document.querySelectorAll('.slot').forEach((s) => s.classList.remove('sel'));
  el('slot1').classList.add('sel');
  camOverride = null;
  updateHud();
}

function win() {
  state.phase = 'won';
  el('winTower').textContent = state.towerHeight;
  el('winTilt').textContent = `${THREE.MathUtils.radToDeg(tiltMagnitude()).toFixed(1)}\u00b0`;
  el('winCharms').textContent = state.charmCount;
  el('win').classList.add('on');
  document.exitPointerLock?.();
}

function fail(titleText, body) {
  if (state.phase === 'lost' || state.phase === 'won') return;
  state.phase = 'lost';
  el('loseTitle').textContent = titleText;
  el('loseText').textContent = body;
  el('loseTower').textContent = state.towerHeight;
  el('loseTilt').textContent = `${THREE.MathUtils.radToDeg(tiltMagnitude()).toFixed(1)}\u00b0`;
  el('loseCharms').textContent = state.charmCount;
  el('lose').classList.add('on');
  document.exitPointerLock?.();
}

el('startBtn').addEventListener('click', startGame);
el('winBtn').addEventListener('click', resetGame);
el('loseBtn').addEventListener('click', resetGame);

// ---------------------------------------------------------------- tilt update

const flipAxis = new THREE.Vector2(1, 0);

function updateTilt(dt) {
  if (state.phase === 'play' || state.phase === 'title') {
    const k = 1 - Math.pow(0.0018, dt);
    state.tilt.x += (state.target.x - state.tilt.x) * k;
    state.tilt.z += (state.target.z - state.tilt.z) * k;
    const mag = tiltMagnitude();
    if (mag > CAPSIZE && state.phase === 'play') {
      state.phase = 'flipping';
      state.flipT = 0;
      flipAxis.set(state.tilt.x, state.tilt.z).normalize();
      document.exitPointerLock?.();
    }
  }
  if (state.phase === 'flipping') {
    state.flipT += dt;
    const t = Math.min(1, state.flipT / 1.5);
    const ease = t * t * (3 - 2 * t);
    state.tilt.x += flipAxis.x * dt * 1.9 * ease;
    state.tilt.z += flipAxis.y * dt * 1.9 * ease;
    if (t >= 1) fail('CAPSIZED', 'The weight went too far to one side and the island rolled over.');
  }
  world.rotation.z = -state.tilt.x;
  world.rotation.x = state.tilt.z;
}

// ---------------------------------------------------------------- camera

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

function updateCamera(dt) {
  world.updateMatrixWorld();
  if (camOverride) {
    camera.position.copy(world.localToWorld(tmpV.set(camOverride.pos[0], camOverride.pos[1], camOverride.pos[2])));
    if (camOverride.level !== false) {
      // observer shot: horizon stays level so the leaning raft is plain to see
      camera.up.set(0, 1, 0);
      camera.lookAt(world.localToWorld(tmpV2.set(camOverride.target[0], camOverride.target[1], camOverride.target[2])));
    } else {
      const dir = tmpV2.set(
        camOverride.target[0] - camOverride.pos[0],
        camOverride.target[1] - camOverride.pos[1],
        camOverride.target[2] - camOverride.pos[2],
      ).normalize();
      const yaw = Math.atan2(-dir.x, -dir.z);
      const pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
      camera.quaternion.copy(world.quaternion).multiply(tmpQ.setFromEuler(tmpE.set(pitch, yaw, 0, 'YXZ')));
    }
    return;
  }
  const bob = state.phase === 'play' && player.onGround
    ? Math.sin(performance.now() * 0.008) * Math.min(0.035, Math.hypot(player.vx, player.vz) * 0.01)
    : 0;
  // feet-on-deck view: position and roll both follow the raft, so local gravity is felt
  camera.position.copy(world.localToWorld(tmpV.set(player.x, player.y + EYE + bob, player.z)));
  camera.quaternion.copy(world.quaternion).multiply(tmpQ.setFromEuler(tmpE.set(player.pitch, player.yaw, 0, 'YXZ')));
}

// ---------------------------------------------------------------- loop

let last = performance.now();
let frameCount = 0;

function frame(now) {
  const raw = (now - last) / 1000;
  last = now;
  const dt = Math.min(raw, 0.05);

  if (state.phase === 'play') {
    let remaining = dt;
    while (remaining > 0) {
      const step = Math.min(STEP, remaining);
      physics(step);
      remaining -= step;
    }
  }
  updateTilt(dt);
  updateCamera(dt);
  updateHud();
  renderer.render(scene, camera);
  frameCount++;
  if (staging && frameCount > 6) {
    window.__shotReady = true;
    staging = false;
  }
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------- shot staging

// ?shot=start|build|tilt|win stages a scene for a real screenshot. Same renderer,
// same world, same HUD — it only sets the camera and a few blocks.
const params = new URLSearchParams(location.search);
const shotMode = params.has('shot');
let staging = false;

function stageTower(height, x = 0, z = 0, type = 'plank') {
  for (let i = 1; i <= height; i++) {
    const yy = DECK + i;
    blocks.set(key(x, yy, z), { x, y: yy, z, t: type });
  }
}

function stageBlocks(list) {
  for (const [x, y, z, t] of list) {
    const yy = DECK + y;
    blocks.set(key(x, yy, z), { x, y: yy, z, t: t ?? 'plank' });
  }
}

function showOverlay(which) {
  el('title').classList.toggle('on', which === 'title');
  el('win').classList.toggle('on', which === 'win');
  el('lose').classList.toggle('on', which === 'lose');
}

function stageShot(name) {
  staging = true;
  hud.classList.toggle('on', name !== 'start');
  showOverlay(null);
  const hint = el('titleHint');
  if (name === 'start') {
    showOverlay('title');
    el('titleHint2').style.display = 'none';
    state.phase = 'title';
    hint.innerHTML = 'Past <b>34&deg;</b> the keel gives up and the world rolls over.';
    // a little leaning settlement behind the title
    stageTower(7, 0, 0);
    stageBlocks([[3, 1, 1, 'plank'], [3, 2, 1, 'plank'], [4, 1, 1, 'plank'], [2, 1, -1, 'plank'], [2, 2, -1, 'plank']]);
    stageBlocks([[-2, 1, 2, 'ballast'], [-2, 2, 2, 'ballast'], [-3, 1, 2, 'ballast'], [3, 1, 3], [3, 2, 3], [3, 3, 3]]);
    state.tilt.x = 0.13; state.tilt.z = -0.05;
    camOverride = { pos: [0.6, 4.6, 20.5], target: [0, 4.6, 0], level: true };
    player.pitch = 0.02;
  } else if (name === 'build') {
    state.phase = 'play';
    stageTower(9);
    stageBlocks([[2, 1, 1], [2, 2, 1], [2, 3, 1], [1, 1, 2], [1, 2, 2], [-2, 1, 1], [-2, 2, 1], [3, 1, -2], [3, 2, -2]]);
    stageBlocks([[4, 1, -3, 'ballast'], [4, 2, -3, 'ballast']]);
    state.charmCount = 2; state.ballast = 6;
    state.tilt.x = -0.22; state.tilt.z = 0.07;
    camOverride = { pos: [13.5, 6.4, 16.5], target: [0, 5.4, 0], level: true };
    el('slot2').classList.add('sel');
    el('slot1').classList.remove('sel');
  } else if (name === 'tilt') {
    state.phase = 'play';
    stageTower(11);
    stageBlocks([[3, 1, 2], [3, 2, 2], [3, 3, 2], [4, 1, 2], [4, 2, 2], [4, 3, 2], [3, 1, 3], [3, 2, 3], [5, 1, 2]]);
    stageBlocks([[4, 1, -1, 'ballast'], [4, 2, -1, 'ballast'], [5, 1, -1, 'ballast'], [3, 1, -1, 'ballast'], [4, 1, -2, 'ballast'], [4, 2, -2, 'ballast']]);
    state.charmCount = 4; state.ballast = 9;
    state.tilt.x = 0.5; state.tilt.z = -0.13;
    camOverride = { pos: [-15.5, 5.2, 17.5], target: [0.5, 5.2, 0], level: true };
    state.selected = 'ballast';
    el('slot2').classList.add('sel');
    el('slot1').classList.remove('sel');
  } else if (name === 'win') {
    state.phase = 'won';
    stageTower(19);
    stageBlocks([[2, 1, 2], [2, 2, 2], [-2, 1, 2], [-2, 2, 2], [3, 1, -2], [3, 2, -2]]);
    state.charmCount = 5; state.ballast = 15;
    state.tilt.x = 0.06; state.tilt.z = 0.02;
    el('winTower').textContent = '20';
    el('winTilt').textContent = '3.6\u00b0';
    el('winCharms').textContent = '5';
    showOverlay('win');
    camOverride = { pos: [-15, 7.2, 16], target: [0, 8.5, 0], level: true };
  }
  rebuildMeshes();
  recomputeBalance();
  recomputeTower();
  if (name !== 'win') state.tilt.x = state.tilt.x, state.tilt.z = state.tilt.z;
  state.target.x = state.tilt.x;
  state.target.z = state.tilt.z;
  world.rotation.z = -state.tilt.x;
  world.rotation.x = state.tilt.z;
  updateHud();
}

// ---------------------------------------------------------------- boot

rebuildMeshes();
recomputeBalance();
updateHud();
if (shotMode) {
  stageShot(params.get('shot'));
} else {
  // idle title camera, a slow drift over the raft
  state.phase = 'title';
  camOverride = { pos: [0.5, 3.4, 12.5], target: [0, 3.2, 0] };
  el('titleHint2').textContent = 'click to start \u00b7 mouse look \u00b7 R restarts';
}
requestAnimationFrame(frame);
