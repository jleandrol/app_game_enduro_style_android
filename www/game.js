'use strict';

/* ============================================================
   ENDURO - estilo Atari 2600, feito em Electron
   Estrada pseudo-3D, dias, carros para ultrapassar.
   Controles: setas / WASD, P = pausa, Enter = começar
   ============================================================ */

// ---------- Canvas ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const WIDTH = canvas.width;
const HEIGHT = canvas.height;
const overlay = document.getElementById('overlay');

// ---------- Constantes ----------
const SEGMENT_LENGTH = 200;
const RUMBLE_LENGTH = 3;
const ROAD_WIDTH = 1100;          // meia largura da pista (unidades de mundo)
const LANES = 3;
const FIELD_OF_VIEW = 100;
const CAMERA_HEIGHT = 1000;
const CAMERA_DEPTH = 1 / Math.tan((FIELD_OF_VIEW / 2) * Math.PI / 180);
const DRAW_DISTANCE = 200;        // segmentos visíveis à frente
const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;

const MAX_SPEED = SEGMENT_LENGTH * 60;   // 12000 u/s
const ACCEL = MAX_SPEED / 5;
const BRAKE = -MAX_SPEED / 2;
const COAST = -MAX_SPEED / 8;
const OFF_ROAD_DECEL = -MAX_SPEED / 2.5;
const OFF_ROAD_LIMIT = MAX_SPEED / 3.5;
const CENTRIFUGAL = 0.15;
const STEER = 1.6;                // unidades de pista/s (na velocidade máxima)

const CAR_W = 0.34;               // largura do carro em unidades de pista
const TRUCK_W = 0.44;

// modo de teste: abrir com ?autoplay=1 (dirige sozinho, para testes)
const TEST_AUTO = location.search.includes('autoplay');
const TEST_CRASH = location.search.includes('crashtest');

// ---------- Mobile / touch (Capacitor + Android) ----------
const IS_TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
const touch = { left: false, right: false, gas: false, brake: false };

function fitCanvas() {
  // mantém a lógica interna em 960x720, só escala o CSS (não quebra a projeção)
  const ww = window.innerWidth;
  const wh = window.innerHeight;
  const scale = Math.min(ww / WIDTH, wh / HEIGHT);
  canvas.style.width = Math.floor(WIDTH * scale) + 'px';
  canvas.style.height = Math.floor(HEIGHT * scale) + 'px';
  const hint = document.getElementById('rotate-hint');
  if (hint) hint.classList.toggle('show', IS_TOUCH && wh > ww);
}
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 100));
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitCanvas);

function showTouchUI(show) {
  const t = document.getElementById('touch');
  const p = document.getElementById('btn-pause');
  if (t) t.classList.toggle('on', show && IS_TOUCH);
  if (p) p.classList.toggle('on', show && IS_TOUCH);
}

function bindHold(id, prop) {
  const el = document.getElementById(id);
  if (!el) return;
  const on = e => {
    e.preventDefault();
    initAudio();
    touch[prop] = true;
    el.classList.add('pressed');
  };
  const off = e => {
    if (e) e.preventDefault();
    touch[prop] = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('touchstart', on, { passive: false });
  el.addEventListener('touchend', off);
  el.addEventListener('touchcancel', off);
  el.addEventListener('mousedown', on);
  el.addEventListener('mouseup', off);
  el.addEventListener('mouseleave', off);
  // evita menu de contexto no segurar
  el.addEventListener('contextmenu', e => e.preventDefault());
}

// ---------- Paletas (ciclo dia / entardecer / noite) ----------
const PALETTES = [
  { skyTop: '#3a7bd5', skyBottom: '#9fd3ff', fog: '#cfe9ff',
    grass: ['#1e9e2e', '#17872a'], road: ['#6e6e6e', '#666666'],
    rumble: ['#d42b2b', '#f2f2f2'], lane: '#f5f5f5',
    mountain: '#5a7a9a', sun: '#fff36b', stars: false },
  { skyTop: '#3b2d6e', skyBottom: '#ff9a5c', fog: '#ffd9a0',
    grass: ['#2e7d32', '#25692a'], road: ['#6b6b6b', '#636363'],
    rumble: ['#c62828', '#efebe9'], lane: '#fff8e1',
    mountain: '#6d4c7b', sun: '#ffdd57', stars: false },
  { skyTop: '#05060f', skyBottom: '#1b2340', fog: '#2c3a63',
    grass: ['#0d3f16', '#0a3312'], road: ['#3a3a42', '#33333a'],
    rumble: ['#a32020', '#cfcfcf'], lane: '#c8c8d8',
    mountain: '#141a30', sun: '#e8e8f0', stars: true }
];

const CAR_COLORS = ['#e8e8e8', '#2f6fd8', '#f2c200', '#22aa55', '#ee7a1f',
                    '#8b45c9', '#d8d8d8', '#c93a3a'];

// ---------- Estado ----------
let state = 'menu';               // menu | playing | paused | dayend
let position = 0;                 // posição do jogador na pista
let playerX = 0;                  // -1..1 (borda da pista)
let speed = 0;
let day = 1;
let needed = 6;                   // carros a passar no dia
let passed = 0;
let score = 0;
let dayBonus = 0;
let dayTimer = 0;
let shake = 0;
let flash = 0;
let crashCooldown = 0;
let bobPhase = 0;
let steerLean = 0;
let skyOffset = 0;
let autoSteer = 0;

const cars = [];
const segments = [];
const visibleSegments = [];

const keys = {};

// ---------- Utilidades de cor ----------
const rgbCache = new Map();
function toRgb(hex) {
  let v = rgbCache.get(hex);
  if (!v) {
    v = [parseInt(hex.slice(1, 3), 16),
         parseInt(hex.slice(3, 5), 16),
         parseInt(hex.slice(5, 7), 16)];
    rgbCache.set(hex, v);
  }
  return v;
}
function blend(a, b, t) {
  const A = toRgb(a), B = toRgb(b);
  const r = Math.round(A[0] + (B[0] - A[0]) * t);
  const g = Math.round(A[1] + (B[1] - A[1]) * t);
  const bl = Math.round(A[2] + (B[2] - A[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
function shade(hex, amt) {
  const c = toRgb(hex);
  const f = v => Math.max(0, Math.min(255, v + amt)).toString(16).padStart(2, '0');
  return '#' + f(c[0]) + f(c[1]) + f(c[2]);
}
function palette() { return PALETTES[(day - 1) % PALETTES.length]; }
function wrap(v, len) { return ((v % len) + len) % len; }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeIn(a, b, t) { return a + (b - a) * t * t; }
function easeInOut(a, b, t) { return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5); }

// ---------- Áudio (WebAudio, sem arquivos externos) ----------
let actx = null;
let engineOsc = null;
let engineGain = null;
let noiseBuf = null;

function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    actx = new AC();
  } catch (e) { return; }
  engineOsc = actx.createOscillator();
  engineOsc.type = 'sawtooth';
  const filt = actx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 500;
  filt.Q.value = 5;
  engineGain = actx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(filt);
  filt.connect(engineGain);
  engineGain.connect(actx.destination);
  engineOsc.start();
  noiseBuf = actx.createBuffer(1, Math.floor(actx.sampleRate * 0.4), actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function engineSound(pct, on) {
  if (!actx) return;
  const t = actx.currentTime;
  engineOsc.frequency.setTargetAtTime(45 + pct * 180, t, 0.08);
  engineGain.gain.setTargetAtTime(on ? 0.04 + pct * 0.05 : 0, t, 0.1);
}

function sfxBeep(freq, dur, vol = 0.1, type = 'square', delay = 0) {
  if (!actx) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(t); o.stop(t + dur + 0.05);
}

function sfxCrash() {
  if (!actx || !noiseBuf) return;
  const t = actx.currentTime;
  const src = actx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = actx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 900;
  const g = actx.createGain();
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  src.connect(filt); filt.connect(g); g.connect(actx.destination);
  src.start(t);
}

function sfxJingle() {
  sfxBeep(523, 0.12, 0.1);
  sfxBeep(659, 0.12, 0.1, 'square', 0.14);
  sfxBeep(784, 0.12, 0.1, 'square', 0.28);
  sfxBeep(1047, 0.3, 0.1, 'square', 0.42);
}

// ---------- Entrada ----------
window.addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.repeat) return;
  keys[e.code] = true;

  if (e.code === 'Enter' && state === 'menu') startGame();
  if (e.code === 'KeyP') {
    if (state === 'playing') state = 'paused';
    else if (state === 'paused') state = 'playing';
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

// toque no overlay / botão JOGAR começa o jogo (mobile não tem Enter)
function uiStart() {
  initAudio();
  if (state === 'menu') startGame();
}
const overlayEl = document.getElementById('overlay');
if (overlayEl) {
  overlayEl.addEventListener('touchstart', e => {
    // deixa o botão receber o toque; se tocou fora do botão, começa mesmo assim
    initAudio();
  }, { passive: true });
  overlayEl.addEventListener('click', e => {
    if (e.target && e.target.id === 'tapstart') return; // botão cuida
    uiStart();
  });
}
const tapBtn = document.getElementById('tapstart');
if (tapBtn) {
  tapBtn.addEventListener('touchstart', e => { e.stopPropagation(); uiStart(); }, { passive: true });
  tapBtn.addEventListener('click', e => { e.stopPropagation(); uiStart(); });
}
bindHold('btn-left', 'left');
bindHold('btn-right', 'right');
bindHold('btn-gas', 'gas');
bindHold('btn-brake', 'brake');
const pauseBtn = document.getElementById('btn-pause');
if (pauseBtn) {
  pauseBtn.addEventListener('touchstart', e => {
    e.preventDefault(); e.stopPropagation();
    initAudio();
    if (state === 'playing') state = 'paused';
    else if (state === 'paused') state = 'playing';
  }, { passive: false });
  pauseBtn.addEventListener('click', e => {
    e.stopPropagation();
    if (state === 'playing') state = 'paused';
    else if (state === 'paused') state = 'playing';
  });
}
// primeiro toque em qualquer lugar destrava o áudio (política mobile)
window.addEventListener('touchstart', () => initAudio(), { passive: true });
// evita gestos que quebram o jogo: zoom por pinça, duplo toque, scroll
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', e => {
  if (e.target && e.target.closest && e.target.closest('#touch')) e.preventDefault();
});
// pausa automática ao minimizar / trocar de app
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') state = 'paused';
});

const keyLeft  = () => TEST_AUTO ? autoSteer < 0 : (keys.ArrowLeft || keys.KeyA || touch.left);
const keyRight = () => TEST_AUTO ? autoSteer > 0 : (keys.ArrowRight || keys.KeyD || touch.right);
const keyUp    = () => TEST_AUTO || keys.ArrowUp || keys.KeyW || touch.gas;
const keyDown  = () => TEST_AUTO ? false : (keys.ArrowDown || keys.KeyS || touch.brake);

// ---------- Construção da pista ----------
function lastY() { return segments.length ? segments[segments.length - 1].p2.world.y : 0; }

function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n,
    p1: { world: { x: 0, y: lastY(), z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
    p2: { world: { x: 0, y: y, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
    curve: curve,
    objects: [],
    cars: [],
    clip: HEIGHT,
    fog: 1
  });
}

function addRoad(enter, hold, leave, curve, y) {
  const startY = lastY();
  const endY = startY + (y || 0) * SEGMENT_LENGTH;
  const total = enter + hold + leave;
  for (let i = 0; i < enter; i++) addSegment(easeIn(0, curve, i / enter), easeInOut(startY, endY, i / total));
  for (let i = 0; i < hold; i++) addSegment(curve, easeInOut(startY, endY, (enter + i) / total));
  for (let i = 0; i < leave; i++) addSegment(easeInOut(curve, 0, i / leave), easeInOut(startY, endY, (enter + hold + i) / total));
}

function addStraight(n) { addRoad(n, n, n, 0, 0); }
function addCurve(n, curve, y) { addRoad(n, n, n, curve, y); }
function addHill(n, y) { addRoad(n, n, n, 0, y); }

function addSCurves() {
  addRoad(50, 50, 50, -2.5, 0);
  addRoad(50, 50, 50, 4, 20);
  addRoad(50, 50, 50, 2.5, -20);
  addRoad(50, 50, 50, -4, 40);
}

function addBumps() {
  addRoad(10, 10, 10, 0, 5);
  addRoad(10, 10, 10, 0, -3);
  addRoad(10, 10, 10, 0, 6);
  addRoad(10, 10, 10, 0, -4);
}

function addLowRollingHills() {
  addRoad(25, 25, 25, 0, 20);
  addRoad(25, 25, 25, 0, -14);
  addRoad(25, 25, 25, 3, 18);
  addRoad(25, 25, 25, 0, -12);
  addRoad(25, 25, 25, -3, 10);
  addRoad(25, 25, 25, 0, -12);
}

function buildTrack() {
  segments.length = 0;
  addStraight(25);
  addLowRollingHills();
  addSCurves();
  addCurve(100, 4, 20);
  addBumps();
  addLowRollingHills();
  addCurve(200, 4, 40);
  addStraight(50);
  addHill(50, 60);
  addSCurves();
  addCurve(100, -4, 0);
  addHill(100, 60);
  addCurve(100, 4, -20);
  addBumps();
  addStraight(50);
  addSCurves();
  // desce de volta ao nível zero para fechar o loop
  addRoad(200, 200, 200, -2.5, -lastY() / SEGMENT_LENGTH);

  // objetos da beira da pista (árvores)
  for (const seg of segments) {
    if (seg.index % 14 === 0 && Math.random() < 0.75) {
      const side = Math.random() < 0.5 ? -1 : 1;
      seg.objects.push({ type: 'tree', offset: side * (1.35 + Math.random() * 1.6), size: 0.45 + Math.random() * 0.25 });
    }
  }
}

const trackLength = () => segments.length * SEGMENT_LENGTH;
function findSegment(z) {
  return segments[Math.floor(wrap(z, trackLength()) / SEGMENT_LENGTH) % segments.length];
}

// ---------- Carros (tráfego) ----------
function spawnCars() {
  // limpa atribuição dos segmentos antigos
  for (const seg of segments) seg.cars.length = 0;
  cars.length = 0;

  const count = needed;
  const start = position + 6000;
  const spread = Math.min(50000 + count * 4500, trackLength() * 0.4);
  const dayMul = Math.min(1 + (day - 1) * 0.03, 1.45);

  for (let i = 0; i < count; i++) {
    const truck = Math.random() < 0.25;
    const z = wrap(start + (i / count) * spread + Math.random() * 2500, trackLength());
    const lane = [-0.6, 0, 0.6][Math.floor(Math.random() * 3)];
    const car = {
      z: z,
      offset: lane + (Math.random() * 0.16 - 0.08),
      speed: (truck ? 3500 + Math.random() * 1200 : 5000 + Math.random() * 3200) * dayMul,
      color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
      type: truck ? 'truck' : 'car',
      halfW: truck ? TRUCK_W / 2 : CAR_W / 2,
      passed: false,
      prevFwd: undefined,
      segment: null
    };
    cars.push(car);
  }

  // associa cada carro ao seu segmento para poder ser desenhado
  updateCarSegments();
}

function updateCarSegments() {
  for (const car of cars) {
    if (car.segment) {
      const i = car.segment.cars.indexOf(car);
      if (i >= 0) car.segment.cars.splice(i, 1);
    }
    car.segment = findSegment(car.z);
    car.segment.cars.push(car);
  }
}

// ---------- Projeção ----------
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAMERA_DEPTH / p.camera.z;
  p.screen.x = Math.round(WIDTH / 2 + p.screen.scale * p.camera.x * WIDTH / 2);
  p.screen.y = Math.round(HEIGHT / 2 - p.screen.scale * p.camera.y * HEIGHT / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * WIDTH / 2);
}

function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function withClip(clipY, fn) {
  if (clipY <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, WIDTH, clipY);
  ctx.clip();
  fn();
  ctx.restore();
}

// ---------- Desenho: céu ----------
function mountainHeight(x) {
  return Math.max(6, 40 + Math.sin(x * 0.011) * 28 +
    Math.sin(x * 0.027 + 1.7) * 16 + Math.sin(x * 0.005 + 4.2) * 36);
}

function drawSky(pal) {
  const g = ctx.createLinearGradient(0, 0, 0, HEIGHT * 0.62);
  g.addColorStop(0, pal.skyTop);
  g.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  if (pal.stars) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 70; i++) {
      const sx = (i * 137 + 41) % WIDTH;
      const sy = (i * 79 + 13) % Math.floor(HEIGHT * 0.42);
      ctx.fillRect(sx, sy, 2, 2);
    }
  }

  // sol / lua
  ctx.fillStyle = pal.sun;
  ctx.beginPath();
  ctx.arc(WIDTH * 0.78 + skyOffset * 0.15, HEIGHT * 0.2, 42, 0, Math.PI * 2);
  ctx.fill();

  // montanhas distantes
  const base = HEIGHT * 0.56;
  ctx.fillStyle = pal.mountain;
  ctx.beginPath();
  ctx.moveTo(-20, base + 40);
  for (let sx = -20; sx <= WIDTH + 20; sx += 12) {
    ctx.lineTo(sx, base - mountainHeight(sx + skyOffset));
  }
  ctx.lineTo(WIDTH + 20, base + 40);
  ctx.closePath();
  ctx.fill();
}

// ---------- Desenho: segmento de estrada ----------
function drawSegment(seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const pal = palette();
  const alt = Math.floor(seg.index / RUMBLE_LENGTH) % 2;
  const fogT = 1 - seg.fog;

  const grassCol = blend(pal.grass[alt], pal.fog, fogT);
  const rumbleCol = blend(pal.rumble[alt], pal.fog, fogT);
  const roadCol = blend(pal.road[alt], pal.fog, fogT);
  const laneCol = blend(pal.lane, pal.fog, fogT);

  // grama
  ctx.fillStyle = grassCol;
  ctx.fillRect(0, p2.y, WIDTH, p1.y - p2.y + 1);

  const r1 = p1.w / 6, r2 = p2.w / 6;
  const l1 = Math.max(1, p1.w / 32), l2 = Math.max(1, p2.w / 32);

  // acostamentos
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y,
       p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, rumbleCol);
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y,
       p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, rumbleCol);

  // asfalto
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y,
       p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, roadCol);

  // faixas
  const lw1 = p1.w * 2 / LANES, lw2 = p2.w * 2 / LANES;
  let lx1 = p1.x - p1.w + lw1, lx2 = p2.x - p2.w + lw2;
  for (let lane = 1; lane < LANES; lane++) {
    poly(lx1 - l1 / 2, p1.y, lx1 + l1 / 2, p1.y,
         lx2 + l2 / 2, p2.y, lx2 - l2 / 2, p2.y, laneCol);
    lx1 += lw1;
    lx2 += lw2;
  }
}

// ---------- Desenho: objetos da beira ----------
function drawTree(x, bottomY, w, fogT) {
  const pal = palette();
  const h = w * 2.4;
  ctx.fillStyle = blend('#6b4a26', pal.fog, fogT);
  ctx.fillRect(x - w * 0.1, bottomY - h * 0.3, w * 0.2, h * 0.3);
  ctx.fillStyle = blend('#1f7a2e', pal.fog, fogT);
  const tiers = [
    [bottomY - h, w * 0.55, h * 0.42],
    [bottomY - h * 0.72, w * 0.78, h * 0.4],
    [bottomY - h * 0.45, w * 0.95, h * 0.4]
  ];
  for (const [ty, tw, th] of tiers) {
    ctx.beginPath();
    ctx.moveTo(x, ty);
    ctx.lineTo(x - tw / 2, ty + th);
    ctx.lineTo(x + tw / 2, ty + th);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------- Desenho: carros ----------
function drawCarRear(x, bottomY, w, body, kind, fogT, stripes) {
  const pal = palette();
  const col = c => blend(c, pal.fog, fogT);
  const truck = kind === 'truck';
  const h = w * (truck ? 1.05 : 0.68);
  const top = bottomY - h;

  // sombra
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(x, bottomY, w * 0.55, Math.max(1, h * 0.12), 0, 0, Math.PI * 2);
  ctx.fill();

  if (truck) {
    // rodas
    ctx.fillStyle = col('#141414');
    ctx.fillRect(x - w * 0.5, bottomY - h * 0.22, w * 0.16, h * 0.22);
    ctx.fillRect(x + w * 0.34, bottomY - h * 0.22, w * 0.16, h * 0.22);
    // caçamba
    ctx.fillStyle = col(body);
    ctx.fillRect(x - w * 0.48, top, w * 0.96, h * 0.78);
    ctx.strokeStyle = col('#333333');
    ctx.lineWidth = Math.max(1, w * 0.02);
    ctx.strokeRect(x - w * 0.44, top + h * 0.06, w * 0.88, h * 0.64);
    // portas traseiras
    ctx.beginPath();
    ctx.moveTo(x, top + h * 0.06);
    ctx.lineTo(x, top + h * 0.7);
    ctx.stroke();
    // luzes
    ctx.fillStyle = col('#ff2222');
    ctx.fillRect(x - w * 0.46, bottomY - h * 0.2, w * 0.1, h * 0.08);
    ctx.fillRect(x + w * 0.36, bottomY - h * 0.2, w * 0.1, h * 0.08);
    // para-choque
    ctx.fillStyle = col('#bbbbbb');
    ctx.fillRect(x - w * 0.48, bottomY - h * 0.12, w * 0.96, h * 0.06);
    return;
  }

  // rodas
  ctx.fillStyle = col('#141414');
  ctx.fillRect(x - w * 0.5, bottomY - h * 0.28, w * 0.16, h * 0.28);
  ctx.fillRect(x + w * 0.34, bottomY - h * 0.28, w * 0.16, h * 0.28);

  // corpo
  ctx.fillStyle = col(body);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w * 0.48, bottomY - h * 0.72, w * 0.96, h * 0.5, Math.max(2, w * 0.08));
  else ctx.rect(x - w * 0.48, bottomY - h * 0.72, w * 0.96, h * 0.5);
  ctx.fill();

  // faixas de corrida (carro do jogador)
  if (stripes) {
    ctx.fillStyle = col('#f5f5f5');
    ctx.fillRect(x - w * 0.1, bottomY - h * 0.72, w * 0.08, h * 0.5);
    ctx.fillRect(x + w * 0.02, bottomY - h * 0.72, w * 0.08, h * 0.5);
  }

  // cabine
  ctx.fillStyle = col(shade(body, -35));
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w * 0.34, top, w * 0.68, h * 0.42, Math.max(2, w * 0.07));
  else ctx.rect(x - w * 0.34, top, w * 0.68, h * 0.42);
  ctx.fill();

  // janela traseira
  ctx.fillStyle = col('#1a2a3a');
  ctx.fillRect(x - w * 0.27, top + h * 0.07, w * 0.54, h * 0.22);

  // luzes traseiras
  ctx.fillStyle = col('#ff2222');
  ctx.fillRect(x - w * 0.42, bottomY - h * 0.44, w * 0.14, h * 0.1);
  ctx.fillRect(x + w * 0.28, bottomY - h * 0.44, w * 0.14, h * 0.1);

  // para-choque
  ctx.fillStyle = col('#cccccc');
  ctx.fillRect(x - w * 0.46, bottomY - h * 0.24, w * 0.92, Math.max(1, h * 0.07));
}

// ---------- HUD ----------
function drawMiniCar(x, y, w, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, w * 0.45);
  ctx.fillRect(x + w * 0.2, y - w * 0.25, w * 0.6, w * 0.3);
}

function drawHUD() {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, WIDTH, 46);
  ctx.font = 'bold 22px "Courier New", monospace';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffcc00';
  ctx.fillText('DIA ' + day, 16, 23);

  ctx.fillStyle = '#66ff66';
  ctx.fillText('PASSADOS ' + passed + '/' + needed, 130, 23);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PONTOS ' + score, WIDTH / 2, 23);

  const mph = Math.round(speed / MAX_SPEED * 220);
  ctx.textAlign = 'right';
  ctx.fillStyle = speed > MAX_SPEED * 0.9 ? '#ff6666' : '#66ccff';
  ctx.fillText(mph + ' KM/H', WIDTH - 16, 23);

  // mini carros restantes
  const remaining = needed - passed;
  if (remaining > 0) {
    const total = remaining * 18;
    let mx = WIDTH / 2 - total / 2;
    for (let i = 0; i < remaining; i++) {
      drawMiniCar(mx, 66, 14, '#ffcc00');
      mx += 18;
    }
  }
  ctx.textBaseline = 'alphabetic';
}

function drawBanner(title, sub, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(0, HEIGHT * 0.3, WIDTH, 150);
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.font = 'bold 46px "Courier New", monospace';
  ctx.fillText(title, WIDTH / 2, HEIGHT * 0.3 + 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px "Courier New", monospace';
  ctx.fillText(sub, WIDTH / 2, HEIGHT * 0.3 + 112);
}

// ---------- Render ----------
function render() {
  const baseSegment = findSegment(position);
  const basePercent = (wrap(position, trackLength()) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerSegment = findSegment(position + PLAYER_Z);
  const playerPercent = (wrap(position + PLAYER_Z, trackLength()) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
  const pal = palette();

  ctx.save();
  if (shake > 0.5) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }

  drawSky(pal);

  let maxy = HEIGHT;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  visibleSegments.length = 0;

  for (let n = 0; n < DRAW_DISTANCE; n++) {
    const seg = segments[(baseSegment.index + n) % segments.length];
    const looped = seg.index < baseSegment.index;
    const camZ = position - (looped ? trackLength() : 0);
    const dist = n / DRAW_DISTANCE;
    seg.fog = 1 / Math.pow(Math.E, dist * dist * 5);
    seg.clip = maxy;

    project(seg.p1, playerX * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, camZ);
    project(seg.p2, playerX * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, camZ);
    x += dx;
    dx += seg.curve;

    if (seg.p1.camera.z <= CAMERA_DEPTH ||
        seg.p2.screen.y >= seg.p1.screen.y ||
        seg.p2.screen.y >= maxy) continue;

    drawSegment(seg);
    maxy = seg.p2.screen.y;
    visibleSegments.push(seg);
  }

  // objetos e carros: do mais distante para o mais próximo
  for (let n = visibleSegments.length - 1; n >= 0; n--) {
    const seg = visibleSegments[n];
    const sx = seg.p1.screen.x;
    const sy = seg.p1.screen.y;
    const sw = seg.p1.screen.w;
    const fogT = 1 - seg.fog;

    for (const obj of seg.objects) {
      const ox = sx + obj.offset * sw;
      const w = obj.size * sw;
      withClip(seg.clip, () => drawTree(ox, sy, w, fogT));
    }

    for (const car of seg.cars) {
      const cx = sx + car.offset * sw;
      const w = (car.type === 'truck' ? TRUCK_W : CAR_W) * sw;
      withClip(seg.clip, () => drawCarRear(cx, sy, w, car.color, car.type, fogT, false));
    }
  }

  // carro do jogador
  const speedPct = speed / MAX_SPEED;
  bobPhase += speedPct * 0.2;
  const playerBottom = HEIGHT - 34 + Math.sin(bobPhase) * 2 * speedPct;
  drawCarRear(WIDTH / 2 + steerLean * 10, playerBottom, 170, '#d8232a', 'car', 0, true);

  ctx.restore();

  // flash de batida
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,0,0,${Math.min(0.45, flash * 0.45)})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  // HUD e telas
  if (state === 'playing' || state === 'paused' || state === 'dayend') {
    drawHUD();
  }
  if (state === 'paused') {
    drawBanner('PAUSA', 'Pressione P para continuar', '#ffcc00');
  } else if (state === 'dayend') {
    drawBanner('DIA ' + day + ' COMPLETO!', '+' + dayBonus + ' PONTOS  \u2013  pr\u00f3ximo dia em ' + Math.ceil(dayTimer), '#66ff66');
  }
}

// ---------- Atualização ----------
function update(dt) {
  shake = Math.max(0, shake - shake * 9 * dt);
  flash = Math.max(0, flash - dt * 2.5);
  if (crashCooldown > 0) crashCooldown -= dt;

  if (state === 'menu') {
    position = wrap(position + 3500 * dt, trackLength());
    engineSound(0.3, false);
    return;
  }
  if (state === 'dayend') {
    dayTimer -= dt;
    engineSound(0.15, false);
    if (dayTimer <= 0) nextDay();
    return;
  }
  if (state !== 'playing') {
    engineSound(0, false);
    return;
  }

  const playerSegment = findSegment(position + PLAYER_Z);
  const speedPct = speed / MAX_SPEED;

  // piloto automático de teste: desvia dos carros e mantém na pista
  if (TEST_AUTO) {
    if (Math.abs(playerX) > 0.8) {
      autoSteer = playerX > 0 ? -1 : 1;
    } else {
      let danger = null;
      let bestD = 8000;
      for (const car of cars) {
        if (car.passed) continue;
        const d = wrap(car.z - (position + PLAYER_Z), trackLength());
        if (d < bestD) { bestD = d; danger = car; }
      }
      autoSteer = 0;
      if (danger && Math.abs(playerX - danger.offset) < 0.45) {
        autoSteer = danger.offset >= playerX ? -1 : 1;
        if (autoSteer < 0 && playerX < -0.5) autoSteer = 1;
        if (autoSteer > 0 && playerX > 0.5) autoSteer = -1;
      }
      // teste de colisão: dirige de encontro ao carro mais próximo
      if (TEST_CRASH && danger && bestD < 6000) {
        autoSteer = danger.offset > playerX + 0.05 ? 1 :
                    (danger.offset < playerX - 0.05 ? -1 : 0);
      }
    }
  }

  // direção
  const steerAmt = STEER * speedPct * dt;
  let steerInput = 0;
  if (keyLeft()) { playerX -= steerAmt; steerInput = -1; }
  if (keyRight()) { playerX += steerAmt; steerInput = 1; }
  steerLean += (steerInput - steerLean) * Math.min(1, dt * 10);

  // força centrífuga nas curvas
  playerX -= playerSegment.curve * CENTRIFUGAL * speedPct * dt;

  // fora da pista
  if (Math.abs(playerX) > 1) {
    if (speed > OFF_ROAD_LIMIT) speed = Math.max(OFF_ROAD_LIMIT, speed + OFF_ROAD_DECEL * dt);
    else speed = Math.max(0, speed + COAST * dt);
    if (speed > 1000) shake = Math.max(shake, 4);
    const lim = 1.5;
    if (playerX > lim) playerX = lim;
    if (playerX < -lim) playerX = -lim;
  }

  // acelerar / frear
  if (keyUp()) speed += ACCEL * dt;
  else if (keyDown()) speed += BRAKE * dt;
  else speed += COAST * dt;
  speed = Math.max(0, Math.min(MAX_SPEED, speed));

  // avança na pista
  position = wrap(position + speed * dt, trackLength());

  // parallax do céu com as curvas
  skyOffset += playerSegment.curve * speedPct * dt * 25;
  if (skyOffset > WIDTH) skyOffset = -WIDTH;
  if (skyOffset < -WIDTH) skyOffset = WIDTH;

  // tráfego
  const len = trackLength();
  const playerZ = position + PLAYER_Z;
  let dayComplete = false;

  for (const car of cars) {
    car.z = wrap(car.z + car.speed * dt, len);
    const fwd = wrap(car.z - position, len);

    // ultrapassagem: o carro "pula" para trás do jogador em um único frame
    if (!car.passed && car.prevFwd !== undefined &&
        car.prevFwd < 2000 && fwd > len * 0.5 && fwd > car.prevFwd) {
      car.passed = true;
      passed++;
      score += 50 * day;
      sfxBeep(880, 0.08, 0.08);
      if (passed >= needed) dayComplete = true;
    }
    car.prevFwd = fwd;

    // colisão
    const d = wrap(car.z - playerZ, len);
    if (!car.passed && crashCooldown <= 0 &&
        (d < 400 || d > len - 150) &&
        Math.abs(playerX - car.offset) < car.halfW + CAR_W / 2) {
      speed = Math.max(speed * 0.3, MAX_SPEED * 0.06);
      crashCooldown = 0.8;
      shake = 20;
      flash = 1;
      const push = (playerX - car.offset) >= 0 ? 1 : -1;
      playerX += push * 0.18;
      console.log('COLISAO! dia', day, 'vel', Math.round(speed), 'carro', car.type);
      sfxCrash();
    }
  }

  // redesenha a associação carros <-> segmentos (a cada frame, pois os carros andam)
  updateCarSegments();

  engineSound(speedPct, speed > 100);

  if (dayComplete) completeDay();
}

// ---------- Fluxo do jogo ----------
function startGame() {
  initAudio();
  overlay.classList.add('hidden');
  day = 1;
  needed = carsNeeded();
  passed = 0;
  score = 0;
  position = 0;
  playerX = 0;
  speed = MAX_SPEED * 0.4;
  state = 'playing';
  spawnCars();
  showTouchUI(true);
  sfxBeep(660, 0.1, 0.1);
  sfxBeep(880, 0.15, 0.1, 'square', 0.12);
}

function carsNeeded() { return Math.min(4 + day * 2, 20); }

function completeDay() {
  state = 'dayend';
  dayTimer = 3;
  dayBonus = passed * 100 * day;
  score += dayBonus;
  sfxJingle();
}

function nextDay() {
  day++;
  needed = carsNeeded();
  passed = 0;
  speed = MAX_SPEED * 0.5;
  playerX = 0;
  state = 'playing';
  spawnCars();
  sfxBeep(740, 0.1, 0.1);
  sfxBeep(980, 0.15, 0.1, 'square', 0.13);
}

// ---------- Loop principal ----------
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;      // evita saltos grandes
  update(dt);
  render();
  requestAnimationFrame(frame);
}

buildTrack();
console.log('Segmentos:', segments.length, 'Comprimento da pista:', trackLength());
fitCanvas();
showTouchUI(false);
if (TEST_AUTO) setTimeout(startGame, 250);
requestAnimationFrame(frame);
