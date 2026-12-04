import * as THREE from './three.module.js';

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const choice = (arr) => arr[(Math.random() * arr.length) | 0];
const storageGet = (key) => {
  try { return localStorage.getItem(key); } catch (e) { return null; }
};
const storageSet = (key, val) => {
  try { localStorage.setItem(key, val); } catch (e) { /* ignore */ }
};

/* ------------------------------------------------------------------ */
/* 音频引擎                                                            */
/* ------------------------------------------------------------------ */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = {};
    this.muted = storageGet('nl-muted') === '1';
    this.preloaded = null;
  }

  async init(resume = true) {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (resume && this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (e) { /* ignore */ }
    }
    return this.ctx;
  }

  async preload() {
    if (!this.ctx) return [];
    if (this.preloaded) return this.preloaded;
    const files = {
      laugh1: 'media/laugh1.mp3',
      laugh2: 'media/laugh2.mp3',
      laugh3: 'media/laugh3.mp3',
      giggle: 'media/giggle.mp3',
    };
    this.preloaded = Promise.all(
      Object.entries(files).map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const arr = await res.arrayBuffer();
          this.buffers[key] = await this.ctx.decodeAudioData(arr);
        } catch (err) {
          console.warn('音频加载失败:', key, err);
        }
      })
    );
    return this.preloaded;
  }

  duration(name) {
    return this.buffers[name] ? this.buffers[name].duration : 0;
  }

  play(name, { gain = 1, rate = 1 } = {}) {
    if (!this.ctx || !this.buffers[name]) return null;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers[name];
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(this.master);
      src.start();
      return src;
    } catch (e) {
      return null;
    }
  }

  boing(kind = 'boop') {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      const f0 = kind === 'pop' ? 560 : 330;
      const f1 = kind === 'pop' ? 980 : 185;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 0.19);
    } catch (e) { /* ignore */ }
  }

  setMuted(m) {
    this.muted = m;
    storageSet('nl-muted', m ? '1' : '0');
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }
}

/* ------------------------------------------------------------------ */
/* 录音机                                                              */
/* ------------------------------------------------------------------ */
class Recorder {
  constructor(sound) {
    this.sound = sound;
    this.recording = false;
    this.chunks = [];
    this.stream = null;
    this.source = null;
    this.proc = null;
    this.sink = null;
  }

  async start() {
    if (this.recording) return;
    await this.sound.init();
    if (!this.sound.ctx) throw new Error('no-audio');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('insecure');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const ctx = this.sound.ctx;
    this.source = ctx.createMediaStreamSource(this.stream);
    this.proc = ctx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];
    this.proc.onaudioprocess = (e) => {
      if (!this.recording) return;
      this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.proc);
    this.proc.connect(this.sink);
    this.sink.connect(ctx.destination);
    this.recording = true;
  }

  stop() {
    if (!this.recording) return null;
    this.recording = false;
    try {
      this.proc.disconnect();
      this.source.disconnect();
      this.sink.disconnect();
    } catch (e) { /* ignore */ }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    const ctx = this.sound.ctx;
    if (!ctx) return null;
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    if (total < ctx.sampleRate * 0.18) return null;
    const buffer = ctx.createBuffer(1, total, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let off = 0;
    for (const chunk of this.chunks) {
      data.set(chunk, off);
      off += chunk.length;
    }
    this.chunks = [];
    return buffer;
  }
}

/* ------------------------------------------------------------------ */
/* 音频处理：裁静音 / 变声 / 音量包络                                    */
/* ------------------------------------------------------------------ */
function trimSilence(ctx, buffer) {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const threshold = 0.013;
  let start = 0;
  let end = data.length - 1;
  while (start < data.length && Math.abs(data[start]) < threshold) start++;
  while (end > start && Math.abs(data[end]) < threshold) end--;
  if (end - start < sr * 0.15) return null;
  const pad = Math.floor(sr * 0.035);
  start = Math.max(0, start - pad);
  end = Math.min(data.length - 1, end + pad);
  const out = ctx.createBuffer(1, end - start + 1, sr);
  out.getChannelData(0).set(data.subarray(start, end + 1));
  return out;
}

function pitchShiftBuffer(ctx, buffer, semitones = 6) {
  const input = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const pitch = Math.pow(2, semitones / 12);
  const grain = Math.max(512, Math.floor(sr * 0.06));
  const hop = Math.floor(grain / 3);
  const N = input.length;
  const out = new Float32Array(N);
  const wsum = new Float32Array(N);
  const win = new Float32Array(grain);
  for (let i = 0; i < grain; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, grain - 1));
  }
  for (let start = 0; start < N; start += hop) {
    const center = start + grain / 2;
    for (let i = 0; i < grain; i++) {
      const src = center + (i - grain / 2) * pitch;
      const i0 = Math.floor(src);
      if (i0 < 0 || i0 >= N - 1) continue;
      const frac = src - i0;
      const sample = input[i0] * (1 - frac) + input[i0 + 1] * frac;
      out[start + i] += sample * win[i];
      wsum[start + i] += win[i];
    }
  }
  for (let i = 0; i < N; i++) {
    if (wsum[i] > 0.0005) out[i] /= wsum[i];
  }
  const fade = Math.min(Math.floor(sr * 0.025), Math.floor(N / 4));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    out[i] *= g;
    out[N - 1 - i] *= g;
  }
  // 轻微软削波，避免爆音
  for (let i = 0; i < N; i++) {
    out[i] = Math.tanh(out[i] * 1.15) * 0.92;
  }
  const outBuf = ctx.createBuffer(1, N, sr);
  outBuf.getChannelData(0).set(out);
  return outBuf;
}

function makeEnvelope(buffer) {
  const sr = buffer.sampleRate;
  const step = 0.04;
  const seg = Math.max(1, Math.floor(sr * step));
  const data = buffer.getChannelData(0);
  const env = [];
  let max = 0.0001;
  for (let i = 0; i < data.length; i += seg) {
    let sum = 0;
    const end = Math.min(i + seg, data.length);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    env.push(rms);
    if (rms > max) max = rms;
  }
  return { env: env.map((v) => v / max), step };
}

/* ------------------------------------------------------------------ */
/* DOM                                                                 */
/* ------------------------------------------------------------------ */
const canvas = $('#scene');
const els = {
  loading: $('#loading'),
  toast: $('#toast'),
  mic: $('#btn-mic'),
  micLabel: $('.mic-label'),
  laugh: $('#btn-laugh'),
  dance: $('#btn-dance'),
  sound: $('#btn-sound'),
  help: $('#btn-help'),
  helpModal: $('#help-modal'),
  recBadge: $('#rec-badge'),
  recText: $('#rec-badge .rec-text'),
  recTime: $('#rec-badge .rec-time'),
};

let toastTimer = 0;
function toast(msg, ms = 2400) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), ms);
}

/* ------------------------------------------------------------------ */
/* 声音 & 录音状态                                                      */
/* ------------------------------------------------------------------ */
const sound = new SoundEngine();
const recorder = new Recorder(sound);

let muted = sound.muted;
function refreshSoundButton() {
  els.sound.classList.toggle('muted', muted);
  els.sound.setAttribute('aria-label', muted ? '打开声音' : '关闭声音');
  els.sound.setAttribute('aria-pressed', muted ? 'true' : 'false');
}
refreshSoundButton();

let warmed = false;
async function warmup() {
  if (warmed) return;
  warmed = true;
  await sound.init(true);
  sound.preload();
}
window.addEventListener('pointerdown', warmup, { once: true, capture: true });
window.addEventListener('keydown', warmup, { once: true, capture: true });

// 尽早解码笑声，让第一次点按钮就能响
sound.init(false).then(() => sound.preload()).catch(() => {});

let recording = false;
let micPressed = false;
let processing = false;
let recStartedAt = 0;
let recTimer = 0;
let recAutoStop = 0;
let talk = null;

function fmtTime(ms) {
  return (Math.min(ms, 8000) / 1000).toFixed(1) + 's';
}

function setBusyUI(busy) {
  els.laugh.classList.toggle('disabled', busy);
  els.dance.classList.toggle('disabled', busy);
}

async function startRecording() {
  if (recording || processing) return;
  processing = true;
  setBusyUI(true);
  try {
    await recorder.start();
    recording = true;
    processing = false;
    recStartedAt = performance.now();
    els.mic.classList.add('recording');
    els.micLabel.textContent = '松开结束';
    els.recBadge.hidden = false;
    els.recTime.textContent = '0.0s';
    els.recText.textContent = '正在听…';
    recTimer = window.setInterval(() => {
      els.recTime.textContent = fmtTime(performance.now() - recStartedAt);
    }, 100);
    recAutoStop = window.setTimeout(() => finishRecording(), 8000);
    if (!micPressed) finishRecording();
  } catch (err) {
    processing = false;
    recording = false;
    setBusyUI(false);
    els.mic.classList.remove('recording');
    els.micLabel.textContent = '按住说话';
    let msg = '麦克风打开失败了，再试一次';
    if (err && err.name === 'NotAllowedError') msg = '麦克风权限被拒绝了，允许后再试';
    else if (err && err.name === 'NotFoundError') msg = '没有找到麦克风设备';
    else if (err && err.message === 'insecure') msg = '麦克风需要 HTTPS 或 localhost 环境';
    toast(msg, 3200);
    console.warn(err);
  }
}

function finishRecording() {
  if (!recording) return;
  recording = false;
  clearInterval(recTimer);
  clearTimeout(recAutoStop);
  els.mic.classList.remove('recording');
  els.micLabel.textContent = '按住说话';
  els.recBadge.hidden = true;
  setBusyUI(false);
  const raw = recorder.stop();
  if (!raw) {
    toast('太短啦，按住多说一会儿');
    return;
  }
  const trimmed = trimSilence(sound.ctx, raw);
  if (!trimmed) {
    toast('没听清，再说一次吧');
    return;
  }
  processing = true;
  els.mic.classList.add('busy');
  els.micLabel.textContent = '变声中…';
  window.setTimeout(() => {
    try {
      playVoice(trimmed);
      toast('奶龙学会啦');
    } catch (err) {
      console.warn(err);
      toast('变声失败了，再试一次');
    }
    processing = false;
    els.mic.classList.remove('busy');
    els.micLabel.textContent = '按住说话';
  }, 80);
}

function stopTalk() {
  if (talk && talk.src) {
    try {
      talk.src.onended = null;
      talk.src.stop();
    } catch (e) { /* ignore */ }
  }
  talk = null;
}

function playVoice(buffer) {
  stopTalk();
  const ctx = sound.ctx;
  const shifted = pitchShiftBuffer(ctx, buffer, 6);
  const envInfo = makeEnvelope(shifted);
  const src = ctx.createBufferSource();
  src.buffer = shifted;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 75;
  const gain = ctx.createGain();
  gain.gain.value = 0.95;
  const delay = ctx.createDelay(0.5);
  delay.delayTime.value = 0.13;
  const fb = ctx.createGain();
  fb.gain.value = 0.14;
  const wet = ctx.createGain();
  wet.gain.value = 0.1;
  src.connect(hp);
  hp.connect(gain);
  gain.connect(sound.master);
  hp.connect(delay);
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(wet);
  wet.connect(sound.master);
  talk = {
    active: true,
    src,
    start: ctx.currentTime,
    env: envInfo.env,
    step: envInfo.step,
    duration: shifted.duration,
  };
  src.onended = () => {
    if (talk && talk.src === src) talk.active = false;
  };
  src.start();
}

/* ------------------------------------------------------------------ */
/* Three.js 场景                                                       */
/* ------------------------------------------------------------------ */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (err) {
  els.loading.innerHTML = '<p style="padding:0 30px;text-align:center;line-height:1.8">当前浏览器不支持 3D 渲染，<br>换一个现代浏览器再试试吧。</p>';
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffdfa4, 10.5, 27);

const camera = new THREE.PerspectiveCamera(37, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.9, 7.2);

const camTarget = new THREE.Vector3(0, 1.52, 0);
let camBaseZ = 7.2;

/* 灯光 */
const hemi = new THREE.HemisphereLight(0xfff7e2, 0xffce8a, 1.05);
scene.add(hemi);

const ambient = new THREE.AmbientLight(0xfff2d8, 0.35);
scene.add(ambient);

const keyLight = new THREE.DirectionalLight(0xfff1cf, 2.6);
keyLight.position.set(4.2, 8, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -6;
keyLight.shadow.camera.right = 6;
keyLight.shadow.camera.top = 8;
keyLight.shadow.camera.bottom = -2;
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 24;
keyLight.shadow.bias = -0.0006;
keyLight.shadow.normalBias = 0.02;
keyLight.shadow.radius = 4;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0xffc56b, 1.5);
rimLight.position.set(-5, 3.5, -4);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0xffe9c8, 0.8);
fillLight.position.set(-2, 2, 6);
scene.add(fillLight);

/* 地面 */
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(48, 72),
  new THREE.MeshStandardMaterial({ color: 0xffe3a6, roughness: 0.97, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

/* 纹理工具 */
function radialTexture(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [p, color] of stops) grad.addColorStop(p, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* 背景光晕 */
const glowTex = radialTexture(256, [
  [0, 'rgba(255,255,255,0.85)'],
  [0.45, 'rgba(255,246,214,0.45)'],
  [1, 'rgba(255,240,190,0)'],
]);
const glow = new THREE.Sprite(
  new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.9 })
);
glow.position.set(0, 2.1, -3.4);
glow.scale.set(11, 8, 1);
scene.add(glow);

/* 脚下柔和阴影 */
const contactTex = radialTexture(256, [
  [0, 'rgba(120,72,14,0.34)'],
  [0.55, 'rgba(140,86,20,0.16)'],
  [1, 'rgba(140,86,20,0)'],
]);
const contact = new THREE.Mesh(
  new THREE.PlaneGeometry(3.6, 2.5),
  new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false })
);
contact.rotation.x = -Math.PI / 2;
contact.position.set(0, 0.015, 0.12);
scene.add(contact);

/* ------------------------------------------------------------------ */
/* 粒子                                                                */
/* ------------------------------------------------------------------ */
function shapeTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  g.fillStyle = '#fff';
  if (kind === 'heart') {
    g.beginPath();
    g.moveTo(0, 34);
    g.bezierCurveTo(-52, -2, -34, -42, 0, -16);
    g.bezierCurveTo(34, -42, 52, -2, 0, 34);
    g.fill();
  } else if (kind === 'star') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 50 : 21;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
  } else {
    g.font = '900 92px "Trebuchet MS", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('♪', 0, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const particleTex = {
  heart: shapeTexture('heart'),
  star: shapeTexture('star'),
  note: shapeTexture('note'),
};

const particles = [];
const particleColors = {
  heart: [0xff8fa3, 0xff7288, 0xffa8b8, 0xffc2cf],
  star: [0xffd54a, 0xffc83d, 0xffe57a],
  note: [0xffd54a, 0x8ed0ff, 0xffa8d0, 0xa6e6b8],
};

function spawnParticle(kind, origin, opts = {}) {
  if (particles.length > 70) return;
  const tex = particleTex[kind] || particleTex.star;
  const color = opts.color != null ? opts.color : choice(particleColors[kind] || particleColors.star);
  const baseScale = opts.scale != null ? opts.scale : rand(0.16, 0.26);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color: new THREE.Color(color),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.position.copy(origin);
  sp.scale.setScalar(baseScale);
  scene.add(sp);
  particles.push({
    sp,
    baseScale,
    vel: new THREE.Vector3(
      opts.vx != null ? opts.vx : rand(-0.55, 0.55),
      opts.vy != null ? opts.vy : rand(0.75, 1.5),
      opts.vz != null ? opts.vz : rand(-0.25, 0.35)
    ),
    spin: rand(-2, 2),
    life: 0,
    max: rand(1.15, 1.95),
  });
}

function burst(kind, count, origin, opts = {}) {
  for (let i = 0; i < count; i++) {
    spawnParticle(kind, origin, {
      ...opts,
      vx: rand(-0.9, 0.9),
      vy: rand(0.7, 1.8),
      vz: rand(-0.2, 0.6),
    });
  }
}

const tmpOrigin = new THREE.Vector3();
function charPoint(x, y, z) {
  tmpOrigin.set(x, y, z).add(char.position);
  return tmpOrigin;
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    p.sp.position.addScaledVector(p.vel, dt);
    p.vel.x *= 1 - 1.4 * dt;
    p.vel.z *= 1 - 1.2 * dt;
    p.sp.material.rotation += p.spin * dt;
    const k = p.life / p.max;
    p.sp.material.opacity = Math.sin(clamp(k, 0, 1) * Math.PI) * 0.95;
    const sc = p.baseScale * (0.75 + k * 0.7);
    p.sp.scale.setScalar(sc);
    if (k >= 1) {
      scene.remove(p.sp);
      p.sp.material.dispose();
      particles.splice(i, 1);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 装饰：云朵 / 气球 / 星星                                             */
/* ------------------------------------------------------------------ */
const cloudMat = new THREE.MeshStandardMaterial({ color: 0xfffbf1, roughness: 1, metalness: 0 });
const clouds = [];
function createCloud(x, y, z, s, phase) {
  const g = new THREE.Group();
  const parts = [
    [0, 0, 0, 0.8],
    [0.85, -0.08, 0.1, 0.6],
    [-0.9, -0.1, 0, 0.55],
    [0.3, 0.32, -0.1, 0.5],
  ];
  for (const [px, py, pz, r] of parts) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), cloudMat);
    m.position.set(px, py, pz);
    g.add(m);
  }
  g.position.set(x, y, z);
  g.scale.setScalar(s);
  scene.add(g);
  clouds.push({ g, baseX: x, baseY: y, phase });
}
createCloud(-3.6, 4.1, -6.5, 1.25, 0);
createCloud(3.7, 4.75, -7.6, 0.95, 2);

const balloonGroup = new THREE.Group();
balloonGroup.position.set(2.35, 0, -2.4);
scene.add(balloonGroup);

function addBalloon(x, y, z, color, s) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 20), mat);
  body.scale.set(0.92, 1.12, 0.92);
  g.add(body);
  const knot = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.09, 10), mat);
  knot.position.y = -0.49;
  knot.rotation.x = Math.PI;
  g.add(knot);
  const stringGeo = new THREE.CylinderGeometry(0.006, 0.006, 1.15, 6);
  const string = new THREE.Mesh(stringGeo, new THREE.MeshBasicMaterial({ color: 0xd8b481 }));
  string.position.y = -1.05;
  g.add(string);
  g.position.set(x, y, z);
  g.scale.setScalar(s);
  balloonGroup.add(g);
}
addBalloon(0, 2.45, 0, 0xff9d7d, 1.0);
addBalloon(0.42, 3.05, -0.25, 0x9fe0bf, 0.82);
addBalloon(-0.32, 3.3, 0.1, 0xb9c8ff, 0.66);

const decoStars = [];
for (let i = 0; i < 7; i++) {
  const m = new THREE.SpriteMaterial({
    map: particleTex.star,
    color: new THREE.Color(i % 2 ? 0xffd75e : 0xfff0a8),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(m);
  const x = rand(-2.6, 2.6);
  const y = rand(1.4, 3.8);
  const z = rand(-1.6, -0.6);
  sp.position.set(x, y, z);
  sp.scale.setScalar(rand(0.1, 0.17));
  scene.add(sp);
  decoStars.push({ sp, baseY: y, speed: rand(0.3, 0.7), phase: rand(0, Math.PI * 2) });
}

/* ------------------------------------------------------------------ */
/* 奶龙角色                                                            */
/* ------------------------------------------------------------------ */
function vertexGradient(geo, stops) {
  const pos = geo.attributes.position;
  const count = pos.count;
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const height = Math.max(0.0001, bb.max.y - bb.min.y);
  const colors = new Float32Array(count * 3);
  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    let t = (pos.getY(i) - bb.min.y) / height;
    let seg = 0;
    while (seg < stops.length - 2 && t > stops[seg + 1][0]) seg++;
    const a = stops[seg];
    const b = stops[Math.min(seg + 1, stops.length - 1)];
    const span = b[0] - a[0];
    const f = span <= 0 ? 0 : clamp((t - a[0]) / span, 0, 1);
    cA.setHex(a[1]);
    cB.setHex(b[1]);
    c.copy(cA).lerp(cB, f);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

const char = new THREE.Group();
scene.add(char);
const bodyGroup = new THREE.Group();
char.add(bodyGroup);

const bodyMat = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  vertexColors: true,
  roughness: 0.46,
  metalness: 0,
  clearcoat: 0.32,
  clearcoatRoughness: 0.5,
  sheen: 0.5,
  sheenColor: new THREE.Color(0xfff2b0),
  sheenRoughness: 0.85,
});

const limbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.52, metalness: 0 });

const creamMat = new THREE.MeshPhysicalMaterial({
  color: 0xfff2d2,
  roughness: 0.55,
  metalness: 0,
  clearcoat: 0.18,
  clearcoatRoughness: 0.6,
});

const footMat = new THREE.MeshStandardMaterial({ color: 0x483327, roughness: 0.5, metalness: 0 });

const bodyProfile = [
  [0.0, 0.62],
  [0.24, 0.635],
  [0.44, 0.70],
  [0.60, 0.82],
  [0.74, 1.00],
  [0.84, 1.22],
  [0.89, 1.46],
  [0.905, 1.70],
  [0.89, 1.93],
  [0.83, 2.12],
  [0.73, 2.30],
  [0.63, 2.47],
  [0.55, 2.64],
  [0.50, 2.80],
  [0.45, 2.95],
  [0.38, 3.06],
  [0.26, 3.15],
  [0.12, 3.20],
  [0.0, 3.21],
];

const bodyGeo = new THREE.LatheGeometry(bodyProfile.map(([r, y]) => new THREE.Vector2(r, y)), 72);
vertexGradient(bodyGeo, [
  [0, 0xf0b71d],
  [0.3, 0xf8c82b],
  [0.62, 0xfdd23a],
  [1, 0xffe268],
]);
const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
bodyMesh.castShadow = true;
bodyMesh.receiveShadow = true;
bodyGroup.add(bodyMesh);

const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), creamMat);
belly.scale.set(0.61, 0.725, 0.55);
belly.position.set(0, 1.58, 0.475);
belly.castShadow = false;
bodyGroup.add(belly);
const bellyBaseScale = belly.scale.clone();

function createArm(side) {
  const g = new THREE.Group();
  g.position.set(side * 0.9, 2.07, 0.02);
  const geo = new THREE.CapsuleGeometry(0.13, 0.5, 8, 20);
  vertexGradient(geo, [
    [0, 0x3d2b1f],
    [0.3, 0x6c4a2a],
    [0.62, 0xd7a726],
    [1, 0xffd94f],
  ]);
  const arm = new THREE.Mesh(geo, limbMat);
  arm.position.y = -0.34;
  arm.castShadow = true;
  g.add(arm);

  const handGeo = new THREE.SphereGeometry(0.14, 24, 20);
  vertexGradient(handGeo, [
    [0, 0x291c13],
    [0.55, 0x432f22],
    [1, 0x5e452f],
  ]);
  const hand = new THREE.Mesh(handGeo, limbMat);
  hand.position.set(0, -0.66, 0.012);
  hand.scale.set(1, 1.12, 0.82);
  hand.castShadow = true;
  g.add(hand);

  g.rotation.z = side * 0.12;
  bodyGroup.add(g);
  return g;
}

const armL = createArm(-1);
const armR = createArm(1);

function createLeg(side) {
  const g = new THREE.Group();
  g.position.set(side * 0.345, 0.86, 0);
  const geo = new THREE.CapsuleGeometry(0.155, 0.38, 8, 20);
  vertexGradient(geo, [
    [0, 0x4a3527],
    [0.2, 0x8a5a2c],
    [0.46, 0xf0bc28],
    [1, 0xffd84f],
  ]);
  const leg = new THREE.Mesh(geo, limbMat);
  leg.position.y = -0.26;
  leg.castShadow = true;
  g.add(leg);

  const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), footMat);
  foot.scale.set(0.195, 0.105, 0.29);
  foot.position.set(0, -0.695, 0.11);
  foot.castShadow = true;
  g.add(foot);

  g.rotation.z = side * 0.05;
  bodyGroup.add(g);
  return g;
}

const legL = createLeg(-1);
const legR = createLeg(1);

/* 眼睛 */
const irisMat = new THREE.MeshStandardMaterial({ color: 0x6ebd6f, roughness: 0.28, metalness: 0 });
const happyEyeMat = new THREE.MeshStandardMaterial({ color: 0x6b411d, roughness: 0.65, metalness: 0 });
const pupilMat = new THREE.MeshStandardMaterial({ color: 0x11180e, roughness: 0.3, metalness: 0 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0x33502b, roughness: 0.6, metalness: 0 });
const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

function createEye(side) {
  const g = new THREE.Group();
  g.position.set(side * 0.205, 2.70, 0.455);
  g.rotation.y = side * 0.1;

  const iris = new THREE.Mesh(new THREE.SphereGeometry(0.122, 32, 24), irisMat);
  iris.scale.set(1, 1, 0.55);
  iris.castShadow = false;
  g.add(iris);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.117, 0.0085, 10, 40), rimMat);
  rim.position.z = 0.048;
  g.add(rim);

  const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.053, 24, 18), pupilMat);
  pupil.scale.set(1, 1, 0.45);
  pupil.position.z = 0.065;
  g.add(pupil);

  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), glintMat);
  glint.position.set(0.025, 0.031, 0.088);
  g.add(glint);

  const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), glintMat);
  glint2.position.set(-0.021, -0.026, 0.089);
  g.add(glint2);

  bodyGroup.add(g);
  return g;
}

const eyeL = createEye(-1);
const eyeR = createEye(1);
const eyeBaseL = eyeL.position.clone();
const eyeBaseR = eyeR.position.clone();

/* 开心时的弯弯笑眼 */
function createHappyEye(side) {
  const g = new THREE.Group();
  g.position.set(side * 0.205, 2.7, 0.548);
  g.rotation.y = side * 0.1;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.095, -0.012, 0),
    new THREE.Vector3(0, 0.062, 0.014),
    new THREE.Vector3(0.095, -0.012, 0),
  ]);
  const arc = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.0125, 6, false), happyEyeMat);
  g.add(arc);
  g.visible = false;
  bodyGroup.add(g);
  return g;
}
const happyEyeL = createHappyEye(-1);
const happyEyeR = createHappyEye(1);

/* 嘴巴 */
const lipMat = new THREE.MeshStandardMaterial({ color: 0x6b411d, roughness: 0.65, metalness: 0 });
const smileCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-0.172, 2.49, 0.596),
  new THREE.Vector3(-0.09, 2.45, 0.648),
  new THREE.Vector3(0, 2.437, 0.664),
  new THREE.Vector3(0.09, 2.45, 0.648),
  new THREE.Vector3(0.172, 2.49, 0.596),
]);
const smile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 32, 0.0115, 8, false), lipMat);
bodyGroup.add(smile);

const mouthGroup = new THREE.Group();
mouthGroup.position.set(0, 2.515, 0.625);
bodyGroup.add(mouthGroup);

const mouthDarkMat = new THREE.MeshStandardMaterial({ color: 0x4a201a, roughness: 0.9, metalness: 0 });
const mouthOpen = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 22), mouthDarkMat);
mouthOpen.scale.set(0.155, 0.095, 0.06);
mouthOpen.position.set(0, -0.075, 0);
mouthGroup.add(mouthOpen);

const tongueMat = new THREE.MeshStandardMaterial({ color: 0xff9a9a, roughness: 0.7, metalness: 0 });
const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 16), tongueMat);
tongue.scale.set(0.075, 0.032, 0.038);
tongue.position.set(0, -0.052, 0.032);
mouthGroup.add(tongue);
mouthGroup.visible = false;

/* 点击判定体（不可见） */
const hitMeshes = [];
const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
function addHit(part, x, y, z, r) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), hitMat);
  m.position.set(x, y, z);
  m.userData.part = part;
  char.add(m);
  hitMeshes.push(m);
}
addHit('head', 0, 2.72, 0.2, 0.52);
addHit('belly', 0, 1.62, 0.6, 0.62);
addHit('footL', -0.345, 0.2, 0.22, 0.28);
addHit('footR', 0.345, 0.2, 0.22, 0.28);

/* ------------------------------------------------------------------ */
/* 姿态 / 动作                                                          */
/* ------------------------------------------------------------------ */
const pose = {
  y: 0,
  rotX: 0,
  rotY: 0,
  rotZ: 0,
  sY: 1,
  armLx: 0,
  armLz: -0.12,
  armRx: 0,
  armRz: 0.12,
  armStretch: 1,
  eyeY: 1,
  eyeTilt: 0,
  mouth: 0,
  belly: 1,
};

let action = null;
let now = 0;
let fxNext = 0;

function setAction(type, duration, data = {}) {
  action = { type, start: now, duration, ...data };
  fxNext = 0;
}

let nextBlink = 2;
let blinkStart = -1;

const gaze = { x: 0, y: 0 };
const pointer = { x: 0, y: 0, active: false };

function updateCharacter(dt, t) {
  const breathe = Math.sin(t * 1.7);
  const T = {
    y: 0.006 * breathe,
    rotX: 0,
    rotY: gaze.x * 0.26,
    rotZ: 0.012 * Math.sin(t * 0.9) + gaze.x * 0.02,
    sY: 1 + 0.011 * breathe,
    armLx: 0.045 * Math.sin(t * 1.7 + 0.3),
    armLz: -0.12,
    armRx: 0.045 * Math.sin(t * 1.7 + 1.9),
    armRz: 0.12,
    armStretch: 1,
    eyeY: 1,
    eyeTilt: 0,
    mouth: 0,
    belly: 1,
  };

  if (recording) {
    T.rotY = gaze.x * 0.16;
    T.rotZ = 0.06;
    T.rotX = 0.01;
    T.eyeY = 1.06;
    T.mouth = 0.28 + 0.06 * Math.sin(t * 5);
    T.armRx = -0.2;
    T.armRz = -2.1;
    T.armLx = 0.05;
    T.armLz = -0.16;
  }

  if (talk && talk.active) {
    const idx = Math.floor((sound.ctx.currentTime - talk.start) / talk.step);
    let v = 0;
    if (idx >= 0 && idx < talk.env.length) {
      v = talk.env[idx];
      if (idx > 0) v = Math.max(v, talk.env[idx - 1]);
      if (idx + 1 < talk.env.length) v = Math.max(v, talk.env[idx + 1]);
    }
    T.mouth = clamp(0.06 + v * 1.15, 0, 1.05);
    T.eyeY = 0.9;
    T.rotZ = 0.02 * Math.sin(t * 4.2);
    T.y = 0.006 * Math.sin(t * 7.5);
    T.armLz = -0.16 + 0.05 * Math.sin(t * 3.6);
    T.armRz = 0.16 - 0.05 * Math.sin(t * 3.6);
  }

  let laughing = false;
  let dancing = false;
  if (action) {
    const at = now - action.start;
    if (at > action.duration) {
      action = null;
    } else {
      switch (action.type) {
        case 'laugh': {
          laughing = true;
          const beat = Math.abs(Math.sin(at * 7.2));
          T.y = 0.055 * beat;
          T.sY = 1 + 0.03 * Math.sin(at * 14.4);
          T.rotX = -0.11;
          T.rotZ = 0.045 * Math.sin(at * 7.2);
          T.eyeY = 0.32;
          T.eyeTilt = 0.32;
          T.mouth = 0.8 + 0.18 * Math.abs(Math.sin(at * 15));
          T.armStretch = 1.18;
          T.armLx = -0.88;
          T.armLz = 0.44 + 0.05 * Math.sin(at * 15);
          T.armRx = -0.88;
          T.armRz = -0.44 - 0.05 * Math.sin(at * 15);
          break;
        }
        case 'dance': {
          dancing = true;
          const b = at * 6.4;
          T.y = 0.09 * Math.abs(Math.sin(b));
          T.rotY = 0.22 * Math.sin(at * 3.2);
          T.rotZ = 0.14 * Math.sin(b);
          T.rotX = 0.04 * Math.sin(at * 6.4);
          T.armLz = -1.9 + 0.55 * Math.sin(b);
          T.armRz = 1.9 - 0.55 * Math.sin(b + Math.PI);
          T.armLx = 0.3 * Math.sin(b + Math.PI / 2);
          T.armRx = 0.3 * Math.sin(b - Math.PI / 2);
          T.eyeY = 0.78;
          T.eyeTilt = 0;
          T.mouth = 0.34 + 0.12 * Math.sin(b);
          T.sY = 1 + 0.02 * Math.sin(b * 2);
          break;
        }
        case 'pet': {
          const side = action.side || 1;
          T.rotZ = side * 0.1;
          T.rotX = 0.05;
          T.rotY = side * 0.1;
          T.eyeY = 0.13;
          T.mouth = 0;
          T.armLz = -0.18;
          T.armRz = 0.18;
          break;
        }
        case 'poke': {
          const p = 1 - Math.min(1, at / 0.6);
          T.sY = 0.93 + 0.09 * Math.abs(Math.sin(at * 16)) * p;
          T.y = 0.02 * Math.abs(Math.sin(at * 12)) * p;
          T.eyeY = 0.42;
          T.mouth = 0.42;
          T.belly = 1 + 0.18 * p * Math.abs(Math.sin(at * 14));
          break;
        }
        case 'tickle': {
          const wig = at * 21;
          T.y = 0.1 * Math.abs(Math.sin(wig));
          T.rotZ = 0.09 * Math.sin(wig * 0.9);
          T.rotX = 0.03;
          T.eyeY = 1.28;
          T.mouth = 0.7;
          T.armLz = -1.4 - 0.3 * Math.sin(wig);
          T.armRz = 1.4 + 0.3 * Math.sin(wig);
          T.armLx = 0.3 * Math.cos(wig);
          T.armRx = 0.3 * Math.cos(wig);
          break;
        }
      }
    }
  }

  /* 平滑过渡 */
  pose.y = damp(pose.y, T.y, 20, dt);
  pose.rotX = damp(pose.rotX, T.rotX, 9, dt);
  pose.rotY = damp(pose.rotY, T.rotY, 7, dt);
  pose.rotZ = damp(pose.rotZ, T.rotZ, 9, dt);
  pose.sY = damp(pose.sY, T.sY, 16, dt);
  pose.armLx = damp(pose.armLx, T.armLx, 13, dt);
  pose.armLz = damp(pose.armLz, T.armLz, 13, dt);
  pose.armRx = damp(pose.armRx, T.armRx, 13, dt);
  pose.armRz = damp(pose.armRz, T.armRz, 13, dt);
  pose.armStretch = damp(pose.armStretch, T.armStretch, 12, dt);
  pose.eyeY = damp(pose.eyeY, T.eyeY, 16, dt);
  pose.eyeTilt = damp(pose.eyeTilt, T.eyeTilt, 12, dt);
  pose.mouth = damp(pose.mouth, T.mouth, 24, dt);
  pose.belly = damp(pose.belly, T.belly, 15, dt);

  /* 眨眼 */
  if (t > nextBlink) {
    blinkStart = t;
    nextBlink = t + rand(2.2, 5.2);
  }
  let blink = 1;
  if (blinkStart >= 0) {
    const bp = (t - blinkStart) / 0.16;
    if (bp >= 1) blinkStart = -1;
    else blink = 1 - Math.sin(Math.PI * bp) * 0.94;
  }

  /* 应用 */
  char.position.y = pose.y;
  char.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
  const sxz = 1 + (1 - pose.sY) * 0.55;
  bodyGroup.scale.set(sxz, pose.sY, sxz);

  armL.rotation.set(pose.armLx, 0, pose.armLz);
  armR.rotation.set(pose.armRx, 0, pose.armRz);
  armL.scale.set(1, pose.armStretch, 1);
  armR.scale.set(1, pose.armStretch, 1);

  const eyeScale = Math.max(0.055, pose.eyeY * blink);
  eyeL.scale.set(1, eyeScale, 1);
  eyeR.scale.set(1, eyeScale, 1);
  eyeL.rotation.z = pose.eyeTilt * 0.6;
  eyeR.rotation.z = -pose.eyeTilt * 0.6;
  eyeL.position.x = eyeBaseL.x + gaze.x * 0.012;
  eyeL.position.y = eyeBaseL.y + gaze.y * 0.01;
  eyeR.position.x = eyeBaseR.x + gaze.x * 0.012;
  eyeR.position.y = eyeBaseR.y + gaze.y * 0.01;

  const happy = pose.eyeY < 0.5;
  eyeL.visible = !happy;
  eyeR.visible = !happy;
  happyEyeL.visible = happy;
  happyEyeR.visible = happy;

  belly.scale.set(
    bellyBaseScale.x * (1 + (pose.belly - 1) * 0.16),
    bellyBaseScale.y * (1 + (pose.belly - 1) * 0.16),
    bellyBaseScale.z * (1 + (pose.belly - 1) * 0.85)
  );

  mouthGroup.visible = pose.mouth > 0.03;
  smile.visible = pose.mouth < 0.3;
  mouthGroup.scale.set(0.85 + pose.mouth * 0.35, 0.25 + pose.mouth * 2.05, 1);

  /* 动作粒子 */
  if (laughing && now > fxNext) {
    fxNext = now + rand(0.28, 0.42);
    burst(Math.random() < 0.65 ? 'heart' : 'star', 2, charPoint(rand(-0.5, 0.5), rand(2.1, 2.8), rand(0.35, 0.75)), {
      scale: rand(0.13, 0.22),
    });
  } else if (dancing && now > fxNext) {
    fxNext = now + rand(0.35, 0.55);
    spawnParticle('note', charPoint(rand(-1.1, 1.1), rand(1.6, 2.6), rand(0.2, 0.8)), {
      scale: rand(0.16, 0.26),
      vy: rand(0.8, 1.4),
    });
  }
}

/* ------------------------------------------------------------------ */
/* 鼠标视线 / 点击互动                                                  */
/* ------------------------------------------------------------------ */
window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
  pointer.active = true;
});

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

function raycastPart(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(hitMeshes, false);
  return hits.length ? hits[0].object.userData.part : null;
}

const pokeTimes = [];
function pokeBelly() {
  const t = performance.now();
  while (pokeTimes.length && t - pokeTimes[0] > 2000) pokeTimes.shift();
  pokeTimes.push(t);
  sound.boing('boop');
  if (pokeTimes.length >= 3) {
    pokeTimes.length = 0;
    const key = choice(['laugh1', 'laugh2', 'laugh3']);
    sound.play(key, { gain: 1 });
    setAction('laugh', Math.max(sound.duration(key) || 3.2, 2.6));
    burst('star', 10, charPoint(rand(-0.7, 0.7), 2.1, 0.7));
    burst('heart', 8, charPoint(rand(-0.7, 0.7), 1.8, 0.8));
    toast('哈哈哈哈，被你戳到笑点啦');
  } else {
    sound.play('giggle', { gain: 0.5 });
    setAction('poke', 0.95);
    burst('heart', 4, charPoint(rand(-0.2, 0.2), 1.45, 0.95), { scale: rand(0.14, 0.2) });
  }
}

function petHead(side) {
  setAction('pet', 1.6, { side });
  if (Math.random() < 0.55) sound.play('giggle', { gain: 0.36 });
  burst('heart', 5, charPoint(rand(-0.35, 0.35), 2.85, 0.4), { scale: rand(0.13, 0.2) });
}

function tickleFeet() {
  setAction('tickle', 1.15);
  sound.play('giggle', { gain: 0.6 });
  burst('star', 6, charPoint(rand(-0.5, 0.5), 0.35, 0.4), { scale: rand(0.12, 0.18) });
}

function handleTap(clientX, clientY) {
  const part = raycastPart(clientX, clientY);
  if (!part) return;
  if (part === 'head') petHead(clientX < window.innerWidth / 2 ? -1 : 1);
  else if (part === 'belly') pokeBelly();
  else if (part === 'footL' || part === 'footR') tickleFeet();
}

let tapStart = null;
canvas.addEventListener('pointerdown', (e) => {
  tapStart = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
});
canvas.addEventListener('pointerup', (e) => {
  if (!tapStart) return;
  const dx = e.clientX - tapStart.x;
  const dy = e.clientY - tapStart.y;
  const dt = performance.now() - tapStart.t;
  tapStart = null;
  if (Math.hypot(dx, dy) < 9 && dt < 700) handleTap(e.clientX, e.clientY);
});
canvas.addEventListener('pointercancel', () => { tapStart = null; });

let lastHover = 0;
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const t = performance.now();
  if (t - lastHover < 110) return;
  lastHover = t;
  const part = raycastPart(e.clientX, e.clientY);
  canvas.style.cursor = part ? 'pointer' : 'default';
});

/* ------------------------------------------------------------------ */
/* 按钮                                                                */
/* ------------------------------------------------------------------ */
function startLaugh() {
  if (recording || processing) return;
  const key = choice(['laugh1', 'laugh2', 'laugh3']);
  sound.play(key, { gain: 1 });
  setAction('laugh', Math.max(sound.duration(key) || 3.2, 2.4));
  burst('heart', 6, charPoint(0, 2.3, 0.6), { scale: rand(0.14, 0.22) });
}

function startDance() {
  if (recording || processing) return;
  sound.boing('pop');
  setAction('dance', 6.5);
}

els.laugh.addEventListener('click', () => {
  warmup();
  startLaugh();
});

els.dance.addEventListener('click', () => {
  warmup();
  startDance();
});

els.sound.addEventListener('click', () => {
  warmup();
  muted = sound.toggleMute();
  refreshSoundButton();
  toast(muted ? '已静音' : '声音已开启');
});

/* 麦克风交互 */
async function onMicDown(e) {
  if (e.button != null && e.button !== 0) return;
  e.preventDefault();
  if (recording || processing) return;
  micPressed = true;
  try {
    els.mic.setPointerCapture(e.pointerId);
  } catch (err) { /* ignore */ }
  await startRecording();
}

function onMicUp() {
  micPressed = false;
  if (recording) finishRecording();
}

els.mic.addEventListener('pointerdown', onMicDown);
els.mic.addEventListener('pointerup', onMicUp);
els.mic.addEventListener('pointercancel', onMicUp);
window.addEventListener('pointerup', () => {
  if (recording) {
    micPressed = false;
    finishRecording();
  }
});
els.mic.addEventListener('contextmenu', (e) => e.preventDefault());

els.mic.addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
    e.preventDefault();
    micPressed = true;
    startRecording();
  }
});
els.mic.addEventListener('keyup', (e) => {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    onMicUp();
  }
});
els.mic.addEventListener('blur', () => {
  if (recording) {
    micPressed = false;
    finishRecording();
  }
});
window.addEventListener('blur', () => {
  if (recording) {
    micPressed = false;
    finishRecording();
  }
});

/* 帮助弹窗 */
function openHelp() { els.helpModal.hidden = false; }
function closeHelp() { els.helpModal.hidden = true; }
els.help.addEventListener('click', openHelp);
els.helpModal.addEventListener('click', (e) => {
  if (e.target.dataset.close) closeHelp();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.helpModal.hidden) closeHelp();
});

/* ------------------------------------------------------------------ */
/* 相机 / 自适应                                                        */
/* ------------------------------------------------------------------ */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / h;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  camera.fov = aspect < 0.8 ? 42 : 37;
  camBaseZ = aspect < 0.62 ? 9.2 : aspect < 0.85 ? 8.4 : aspect < 1.15 ? 7.7 : 7.15;
  camera.updateProjectionMatrix();
  const showProps = aspect >= 0.7;
  balloonGroup.visible = showProps;
  for (const c of clouds) c.g.visible = showProps;
}
window.addEventListener('resize', resize);
resize();

function updateCamera(dt) {
  const tx = pointer.active ? pointer.x * 0.24 : Math.sin(clock.elapsedTime * 0.25) * 0.06;
  const ty = 1.9 + (pointer.active ? pointer.y * 0.1 : 0);
  camera.position.x = damp(camera.position.x, tx, 3, dt);
  camera.position.y = damp(camera.position.y, ty, 3, dt);
  camera.position.z = damp(camera.position.z, camBaseZ, 2.5, dt);
  camera.lookAt(camTarget);
}

/* ------------------------------------------------------------------ */
/* 循环                                                                */
/* ------------------------------------------------------------------ */
const clock = new THREE.Clock();
let firstFrame = true;

function updateProps(t, dt) {
  for (const c of clouds) {
    c.g.position.x = c.baseX + Math.sin(t * 0.08 + c.phase) * 0.5;
    c.g.position.y = c.baseY + Math.sin(t * 0.3 + c.phase) * 0.08;
  }
  balloonGroup.rotation.z = Math.sin(t * 0.55) * 0.025;
  balloonGroup.position.y = Math.sin(t * 0.8) * 0.03;
  for (const s of decoStars) {
    s.sp.position.y = s.baseY + Math.sin(t * s.speed + s.phase) * 0.13;
    s.sp.material.rotation = Math.sin(t * 0.4 + s.phase) * 0.3;
    s.sp.material.opacity = 0.65 + Math.sin(t * 1.1 + s.phase) * 0.2;
  }
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  now = t;

  const targetGazeX = pointer.active ? pointer.x : Math.sin(t * 0.42) * 0.28;
  const targetGazeY = pointer.active ? pointer.y : Math.sin(t * 0.31 + 1) * 0.15;
  gaze.x = damp(gaze.x, targetGazeX, 2.8, dt);
  gaze.y = damp(gaze.y, targetGazeY, 2.8, dt);

  updateCharacter(dt, t);
  updateParticles(dt);
  updateProps(t, dt);
  updateCamera(dt);

  renderer.render(scene, camera);

  if (firstFrame) {
    firstFrame = false;
    window.setTimeout(() => {
      els.loading.classList.add('hide');
      window.setTimeout(() => {
        els.loading.style.display = 'none';
        toast('按住麦克风，教奶龙说话', 3000);
      }, 600);
    }, 350);
  }
});
