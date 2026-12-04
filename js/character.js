import * as THREE from './three.module.js';

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP_POLE = new THREE.Vector3(0, -1, 0);

function hermite(keys, y) {
  let i = 0;
  while (i < keys.length - 2 && y > keys[i + 1][0]) i += 1;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const h = Math.max(1e-5, k2[0] - k1[0]);
  const t = clamp((y - k1[0]) / h, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  const out = [];
  for (let c = 1; c < k1.length; c += 1) {
    const p0 = k0[c], p1 = k1[c], p2 = k2[c], p3 = k3[c];
    const m1 = (p2 - p0) / Math.max(1e-5, k2[0] - k0[0]);
    const m2 = (p3 - p1) / Math.max(1e-5, k3[0] - k1[0]);
    out.push(
      (2 * t3 - 3 * t2 + 1) * p1 +
      (t3 - 2 * t2 + t) * h * m1 +
      (-2 * t3 + 3 * t2) * p2 +
      (t3 - t2) * h * m2
    );
  }
  return out;
}

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/* ------------------------------------------------------------------ */
/* 身体截面：宽 / 深 / 前后偏移（依据三视图比例）                       */
/* ------------------------------------------------------------------ */
const BODY_BOTTOM = 0.92;
const BODY_TOP = 3.765;
const PROFILE = [
  [0.92, 0.000, 0.000, 0.000],
  [0.96, 0.280, 0.240, 0.008],
  [1.03, 0.470, 0.380, 0.018],
  [1.14, 0.640, 0.480, 0.028],
  [1.30, 0.790, 0.545, 0.040],
  [1.50, 0.875, 0.590, 0.050],
  [1.72, 0.910, 0.615, 0.055],
  [1.94, 0.916, 0.625, 0.055],
  [2.16, 0.898, 0.620, 0.052],
  [2.38, 0.850, 0.598, 0.047],
  [2.60, 0.775, 0.560, 0.041],
  [2.82, 0.675, 0.510, 0.034],
  [3.02, 0.565, 0.448, 0.028],
  [3.20, 0.472, 0.402, 0.024],
  [3.36, 0.402, 0.366, 0.020],
  [3.50, 0.356, 0.332, 0.016],
  [3.60, 0.306, 0.294, 0.012],
  [3.68, 0.238, 0.238, 0.008],
  [3.73, 0.150, 0.155, 0.004],
  [3.765, 0.000, 0.000, 0.000],
];

function bodyRadius(y) {
  return hermite(PROFILE, y);
}

/* ------------------------------------------------------------------ */
/* 纹理                                                                */
/* ------------------------------------------------------------------ */
function makeBodyTexture() {
  const [c, g] = canvas2d(1024, 1024);
  const base = g.createLinearGradient(0, 0, 0, 1024);
  base.addColorStop(0.00, '#ffdf4f');
  base.addColorStop(0.18, '#ffd23c');
  base.addColorStop(0.38, '#ffc42a');
  base.addColorStop(0.62, '#ffb21c');
  base.addColorStop(0.82, '#ef9a12');
  base.addColorStop(1.00, '#dd820c');
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 1024);

  const top = g.createRadialGradient(512, 30, 20, 512, 60, 560);
  top.addColorStop(0, 'rgba(255,251,206,0.34)');
  top.addColorStop(0.55, 'rgba(255,245,170,0.08)');
  top.addColorStop(1, 'rgba(255,240,160,0)');
  g.fillStyle = top;
  g.fillRect(0, 0, 1024, 1024);

  const bottom = g.createLinearGradient(0, 760, 0, 1024);
  bottom.addColorStop(0, 'rgba(162,82,10,0)');
  bottom.addColorStop(0.65, 'rgba(162,82,10,0.10)');
  bottom.addColorStop(1, 'rgba(146,68,6,0.26)');
  g.fillStyle = bottom;
  g.fillRect(0, 760, 1024, 264);

  /* 奶白色肚皮：软边椭圆，跟随 UV 正面 */
  const cx = 512;
  const cy = 690;
  const rx = 176;
  const ry = 292;
  g.save();
  g.translate(cx, cy);
  g.scale(1, ry / rx);
  const patch = g.createRadialGradient(0, 0, rx * 0.46, 0, 0, rx * 1.08);
  patch.addColorStop(0.00, 'rgba(247,236,219,1)');
  patch.addColorStop(0.62, 'rgba(245,233,215,1)');
  patch.addColorStop(0.82, 'rgba(242,228,206,0.84)');
  patch.addColorStop(0.94, 'rgba(240,225,202,0.38)');
  patch.addColorStop(1.00, 'rgba(240,224,200,0)');
  g.fillStyle = patch;
  g.beginPath();
  g.arc(0, 0, rx * 1.08, 0, Math.PI * 2);
  g.fill();
  g.restore();

  g.save();
  g.translate(cx, cy);
  g.scale(1, ry / rx);
  const inner = g.createRadialGradient(-46, -92, rx * 0.10, 0, 6, rx * 1.00);
  inner.addColorStop(0.00, 'rgba(255,250,240,0.28)');
  inner.addColorStop(0.50, 'rgba(255,246,231,0.02)');
  inner.addColorStop(0.82, 'rgba(214,182,142,0.02)');
  inner.addColorStop(1.00, 'rgba(190,150,104,0.02)');
  g.fillStyle = inner;
  g.beginPath();
  g.arc(0, 0, rx, 0, Math.PI * 2);
  g.fill();
  g.restore();

  /* 极细微颗粒，避免纯平的塑料感 */
  for (let i = 0; i < 9000; i += 1) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.014)' : 'rgba(120,60,0,0.012)';
    g.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeIrisTexture() {
  const [c, g] = canvas2d(256, 256);
  g.translate(128, 128);

  g.fillStyle = '#1d4624';
  g.beginPath();
  g.arc(0, 0, 122, 0, Math.PI * 2);
  g.fill();

  const green = g.createRadialGradient(-22, -30, 8, 0, 0, 116);
  green.addColorStop(0.00, '#bdeba0');
  green.addColorStop(0.30, '#86ce76');
  green.addColorStop(0.62, '#54ad5b');
  green.addColorStop(0.86, '#35894a');
  green.addColorStop(1.00, '#256d38');
  g.fillStyle = green;
  g.beginPath();
  g.arc(0, 0, 112, 0, Math.PI * 2);
  g.fill();

  /* 虹膜细纹 */
  g.globalAlpha = 0.20;
  g.strokeStyle = '#d8f3b8';
  g.lineWidth = 2;
  for (let i = 0; i < 40; i += 1) {
    const a = (i / 40) * Math.PI * 2;
    const r0 = 68;
    const r1 = 108;
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a + 0.035) * r1, Math.sin(a + 0.035) * r1);
    g.stroke();
  }
  g.globalAlpha = 1;

  const pupil = g.createRadialGradient(-10, -14, 4, 0, 0, 60);
  pupil.addColorStop(0.00, '#201b16');
  pupil.addColorStop(0.55, '#0c0a08');
  pupil.addColorStop(1.00, '#020202');
  g.fillStyle = pupil;
  g.beginPath();
  g.arc(0, 0, 58, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = 'rgba(255,255,255,0.94)';
  g.beginPath();
  g.ellipse(-25, -29, 24, 18, -0.45, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.36)';
  g.beginPath();
  g.ellipse(27, 25, 10, 8, 0.3, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMouthTexture() {
  const [c, g] = canvas2d(128, 128);
  const grad = g.createRadialGradient(58, 84, 6, 64, 64, 68);
  grad.addColorStop(0.00, '#7a2a24');
  grad.addColorStop(0.35, '#591913');
  grad.addColorStop(0.74, '#360d09');
  grad.addColorStop(1.00, '#1d0503');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const shade = g.createLinearGradient(0, 0, 0, 64);
  shade.addColorStop(0, 'rgba(0,0,0,0.55)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------------ */
/* 几何着色工具                                                        */
/* ------------------------------------------------------------------ */
function paintY(geo, cTop, cBottom) {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const a = new THREE.Color(cTop);
  const b = new THREE.Color(cBottom);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const t = clamp((pos.getY(i) - min.y) / Math.max(1e-5, max.y - min.y), 0, 1);
    tmp.copy(b).lerp(a, t);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function paintZ(geo, cFront, cBack) {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const a = new THREE.Color(cFront);
  const b = new THREE.Color(cBack);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const t = clamp((pos.getZ(i) - min.z) / Math.max(1e-5, max.z - min.z), 0, 1);
    tmp.copy(b).lerp(a, t);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function limbMaterial() {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.22,
    clearcoatRoughness: 0.55,
  });
}

function solidMat(hex, roughness = 0.52) {
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness,
    metalness: 0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.55,
  });
}

function quatFromDown(dir) {
  return new THREE.Quaternion().setFromUnitVectors(DOWN, dir.clone().normalize());
}

/* 一根带两节骨骼的平滑肢体（肩→肘→腕 / 髋→膝→踝） */
function buildSkinnedLimb({ length, boneAt, profile, colors, blend = 0.10, radial = 26, rows = 56 }) {
  const positions = [];
  const indices = [];
  const rings = rows + 1;

  for (let j = 0; j < rings; j += 1) {
    const d = (length * j) / rows;
    const r = Math.max(0.015, hermite(profile, d)[0]);
    for (let i = 0; i < radial; i += 1) {
      const a = (i / radial) * Math.PI * 2;
      positions.push(Math.sin(a) * r, -d, Math.cos(a) * r);
    }
  }
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < radial; i += 1) {
      const i2 = (i + 1) % radial;
      const a = j * radial + i;
      const b = j * radial + i2;
      const c = (j + 1) * radial + i;
      const dIdx = (j + 1) * radial + i2;
      indices.push(a, c, b, b, c, dIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(colors[0]);
  const cMid = new THREE.Color(colors[1]);
  const cLow = new THREE.Color(colors[2]);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const d = -pos.getY(i);
    if (d <= boneAt) tmp.copy(cTop).lerp(cMid, clamp(d / boneAt, 0, 1));
    else tmp.copy(cMid).lerp(cLow, clamp((d - boneAt) / Math.max(0.001, length - boneAt), 0, 1));
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const skIdx = new Uint16Array(pos.count * 4);
  const skW = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i += 1) {
    const d = -pos.getY(i);
    let w1 = 0;
    if (d >= boneAt + blend) w1 = 1;
    else if (d > boneAt - blend) w1 = smooth(boneAt - blend, boneAt + blend, d);
    skIdx[i * 4] = 0;
    skIdx[i * 4 + 1] = 1;
    skW[i * 4] = 1 - w1;
    skW[i * 4 + 1] = w1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));

  const bone0 = new THREE.Bone();
  const bone1 = new THREE.Bone();
  bone1.position.set(0, -boneAt, 0);
  bone0.add(bone1);

  const mesh = new THREE.SkinnedMesh(geo, limbMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.add(bone0);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([bone0, bone1]));

  return { mesh, bone0, bone1 };
}

/* ------------------------------------------------------------------ */
/* 角色                                                                */
/* ------------------------------------------------------------------ */
export class Naiwa {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'naiwa';
    this.ready = true;
    this.hitMeshes = [];

    this.bodyTex = makeBodyTexture();
    this.irisTex = makeIrisTexture();
    this.mouthTex = makeMouthTexture();

    this.bodyMat = new THREE.MeshPhysicalMaterial({
      map: this.bodyTex,
      roughness: 0.52,
      metalness: 0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.55,
      sheen: 0.10,
      sheenColor: new THREE.Color(0xffe7a6),
      sheenRoughness: 0.75,
    });

    this._buildBody();
    this._buildFace();
    this._buildArms();
    this._buildLegs();
    this._buildHits();

    this.mouthOpen = 0;
    this.handPose = 0;
    this.blink = 0;
    this.blinkPhase = -1;
    this.nextBlink = 2.2 + Math.random() * 2.6;
    this.armCur = [V(-0.93, -0.8, 0.16), V(0.93, -0.8, 0.16)];
  }

  /* ---------------- 身体（蒙皮） ---------------- */
  _buildBody() {
    const NX = 160;
    const NY = 190;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let j = 0; j <= NY; j += 1) {
      const v = j / NY;
      const y = BODY_BOTTOM + (BODY_TOP - BODY_BOTTOM) * v;
      const [rx, rz, zoff] = bodyRadius(y);
      for (let i = 0; i <= NX; i += 1) {
        const u = i / NX;
        const theta = -Math.PI + u * Math.PI * 2;
        const s = Math.sin(theta);
        const co = Math.cos(theta);
        positions.push(rx * s, y, rz * co + zoff);
        uvs.push(u, v);
      }
    }
    for (let j = 0; j < NY; j += 1) {
      for (let i = 0; i < NX; i += 1) {
        const a = j * (NX + 1) + i;
        const b = a + 1;
        const c = a + NX + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    /* 骨骼：髋 / 腰 / 胸 / 头 */
    const hip = new THREE.Bone();
    hip.position.set(0, 1.02, 0);
    const spine = new THREE.Bone();
    spine.position.set(0, 0.56, 0);
    hip.add(spine);
    const chest = new THREE.Bone();
    chest.position.set(0, 0.58, 0);
    spine.add(chest);
    const head = new THREE.Bone();
    head.position.set(0, 0.66, 0);
    chest.add(head);

    const bones = [hip, spine, chest, head];
    const heights = [1.02, 1.58, 2.16, 2.82];
    const skinIndices = new Uint16Array((positions.length / 3) * 4);
    const skinWeights = new Float32Array((positions.length / 3) * 4);

    for (let i = 0; i < positions.length / 3; i += 1) {
      const y = positions[i * 3 + 1];
      let b0 = 0;
      if (y <= heights[0]) b0 = 0;
      else if (y >= heights[3]) b0 = 3;
      else {
        while (b0 < 2 && y > heights[b0 + 1]) b0 += 1;
      }
      let w = 0;
      let b1 = b0;
      if (b0 < 3 && y > heights[b0]) {
        b1 = b0 + 1;
        w = smooth(0, 1, (y - heights[b0]) / (heights[b1] - heights[b0]));
      }
      if (y >= heights[3]) {
        b0 = 3;
        b1 = 3;
        w = 0;
      }
      skinIndices[i * 4] = b0;
      skinIndices[i * 4 + 1] = b1;
      skinWeights[i * 4] = 1 - w;
      skinWeights[i * 4 + 1] = w;
    }

    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    this.body = new THREE.SkinnedMesh(geo, this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = false;
    this.body.frustumCulled = false;
    this.body.add(hip);
    this.body.updateMatrixWorld(true);
    this.body.bind(new THREE.Skeleton(bones));

    this.root.add(this.body);
    this.hip = hip;
    this.spine = spine;
    this.chest = chest;
    this.head = head;
  }

  /* ---------------- 眼睛与嘴 ---------------- */
  _buildFace() {
    const yellow = solidMat(0xffd453, 0.46);
    this.eyes = [];

    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.192, 3.465 - 2.82, 0.272);
      eye.rotation.y = side * 0.22;
      eye.rotation.x = -0.02;
      eye.scale.setScalar(1.22);
      this.head.add(eye);

      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.118, 28, 20), yellow);
      ball.scale.set(1, 1, 0.60);
      ball.castShadow = false;
      eye.add(ball);

      const iris = new THREE.Group();
      iris.position.z = 0.060;
      eye.add(iris);

      const discGeo = new THREE.CircleGeometry(0.106, 48);
      const dp = discGeo.attributes.position;
      for (let i = 0; i < dp.count; i += 1) {
        const x = dp.getX(i);
        const y = dp.getY(i);
        const r2 = (x * x + y * y) / (0.118 * 0.118);
        const z = 0.014 * Math.max(0, 1 - r2) + 0.001;
        dp.setZ(i, z);
      }
      discGeo.computeVertexNormals();
      const disc = new THREE.Mesh(
        discGeo,
        new THREE.MeshStandardMaterial({
          map: this.irisTex,
          transparent: true,
          roughness: 0.34,
          metalness: 0,
        })
      );
      disc.renderOrder = 1;
      iris.add(disc);

      this.eyes.push({ group: eye, iris, disc, side });
    }

    /* 嘴：静态微笑线 + 可开合立体口腔 */
    const mx = 0;
    const my = 3.305 - 2.82;
    const mz = 0.428;
    this.mouthGroup = new THREE.Group();
    this.mouthGroup.position.set(mx, my, mz);
    this.head.add(this.mouthGroup);

    /* 微笑曲线 */
    const smilePts = [];
    const halfW = 0.225;
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      const x = -halfW + 2 * halfW * t;
      const nx = x / halfW;
      const y = -0.058 * (1 - nx * nx) + 0.004;
      const z = -0.055 * nx * nx;
      smilePts.push(V(x, y, z));
    }
    const smileGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(smilePts),
      56,
      0.0062,
      8,
      false
    );
    this.smileMat = new THREE.MeshStandardMaterial({
      color: 0x5a3a1e,
      roughness: 0.5,
      transparent: true,
      opacity: 1,
    });
    const smile = new THREE.Mesh(smileGeo, this.smileMat);
    smile.renderOrder = 2;
    this.mouthGroup.add(smile);
    this.smile = smile;

    /* 口腔组（按开合度纵向缩放） */
    const openGroup = new THREE.Group();
    openGroup.position.y = 0.002;
    this.mouthGroup.add(openGroup);
    this.openGroup = openGroup;

    const RX = 0.292;
    const RY = 0.196;
    const CY = -0.152;
    const CURVE_X = 0.110;
    const CURVE_Y = 0.044;

    const circle = new THREE.CircleGeometry(1, 56);
    const cp = circle.attributes.position;
    for (let i = 0; i < cp.count; i += 1) {
      const x = cp.getX(i) * RX;
      const y = cp.getY(i) * RY + CY;
      const z = -CURVE_X * (x / RX) ** 2 - CURVE_Y * ((y - CY) / RY) ** 2;
      cp.setXYZ(i, x, y, z);
    }
    circle.computeVertexNormals();
    this.cavity = new THREE.Mesh(
      circle,
      new THREE.MeshBasicMaterial({ map: this.mouthTex, toneMapped: true })
    );
    this.cavity.renderOrder = 3;
    openGroup.add(this.cavity);

    /* 唇缘 */
    const lipPts = [];
    for (let i = 0; i <= 72; i += 1) {
      const a = (i / 72) * Math.PI * 2;
      const x = Math.cos(a) * RX;
      const y = CY + Math.sin(a) * RY;
      const z = -CURVE_X * Math.cos(a) ** 2 - CURVE_Y * Math.sin(a) ** 2 + 0.002;
      lipPts.push(V(x, y, z));
    }
    const lipGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(lipPts, true),
      84,
      0.016,
      8,
      true
    );
    this.lipMat = new THREE.MeshStandardMaterial({ color: 0xe0993c, roughness: 0.45 });
    const lip = new THREE.Mesh(lipGeo, this.lipMat);
    lip.renderOrder = 4;
    openGroup.add(lip);

    /* 上排牙齿 */
    const teethPts = [];
    for (let i = 0; i <= 26; i += 1) {
      const a = Math.PI * (0.18 + 0.64 * (i / 26));
      const x = Math.cos(a) * (RX - 0.030);
      const y = CY + Math.sin(a) * (RY - 0.018);
      const z = -CURVE_X * Math.cos(a) ** 2 - CURVE_Y * Math.sin(a) ** 2 + 0.008;
      teethPts.push(V(x, y, z));
    }
    this.teethMat = new THREE.MeshStandardMaterial({
      color: 0xfff4de,
      roughness: 0.3,
      transparent: true,
      opacity: 1,
    });
    const teeth = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(teethPts), 40, 0.017, 8, false),
      this.teethMat
    );
    teeth.renderOrder = 5;
    openGroup.add(teeth);
    this.teeth = teeth;

    /* 舌头 */
    this.tongueMat = new THREE.MeshStandardMaterial({ color: 0x93423a, roughness: 0.55 });
    const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), this.tongueMat);
    tongue.scale.set(0.100, 0.048, 0.034);
    tongue.position.set(0, CY - 0.085, -0.028);
    tongue.renderOrder = 5;
    openGroup.add(tongue);
    this.tongue = tongue;

    openGroup.scale.y = 0.12;
    openGroup.visible = false;
  }

  /* ---------------- 手臂 ---------------- */
  _buildArms() {
    this.arms = [];
    const handMat = solidMat(0x5c554b, 0.5);
    const L1 = 0.63;
    const L2 = 0.60;
    const profile = [
      [0.00, 0.030],
      [0.025, 0.092],
      [0.065, 0.132],
      [0.140, 0.128],
      [0.300, 0.115],
      [0.500, 0.101],
      [0.630, 0.095],
      [0.760, 0.098],
      [0.980, 0.090],
      [1.120, 0.080],
      [1.230, 0.070],
    ];

    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.74, 2.52 - 2.16, 0.07);
      this.chest.add(shoulder);

      const limb = buildSkinnedLimb({
        length: L1 + L2,
        boneAt: L1,
        profile,
        colors: [0xffd84f, 0xf6c148, 0xe1aa3d],
        blend: 0.11,
      });
      shoulder.add(limb.mesh);

      const hand = new THREE.Group();
      hand.position.y = -L2;
      limb.bone1.add(hand);

      const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 16), handMat);
      palm.scale.set(0.112, 0.132, 0.057);
      palm.position.y = -0.086;
      palm.castShadow = true;
      hand.add(palm);

      const fingers = [];
      const fingerBase = [-0.070, -0.024, 0.024, 0.070];
      for (let f = 0; f < 4; f += 1) {
        const fg = new THREE.Group();
        fg.position.set(fingerBase[f], -0.160, 0);
        const cap = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.066, 6, 12), handMat);
        cap.position.y = -0.052;
        cap.castShadow = true;
        fg.add(cap);
        fg.userData.spread = (f - 1.5) * 0.17;
        fg.rotation.z = fg.userData.spread;
        hand.add(fg);
        fingers.push(fg);
      }

      const thumb = new THREE.Group();
      thumb.position.set(side * 0.090, -0.116, 0.016);
      const thumbCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.058, 6, 12), handMat);
      thumbCap.position.y = -0.046;
      thumbCap.castShadow = true;
      thumb.add(thumbCap);
      thumb.rotation.z = side * 0.55;
      hand.add(thumb);

      this.arms.push({
        side,
        shoulder,
        limb,
        hand,
        fingers,
        thumb,
        L1,
        L2,
        S: shoulder.position.clone(),
        pole: V(side * 0.62, -1.0, -0.28).normalize(),
      });
    }
  }

  /* ---------------- 腿与脚 ---------------- */
  _buildLegs() {
    this.legs = [];
    const THIGH = 0.47;
    const SHIN = 0.42;
    const profile = [
      [0.00, 0.060],
      [0.030, 0.170],
      [0.075, 0.242],
      [0.150, 0.262],
      [0.330, 0.230],
      [0.470, 0.196],
      [0.590, 0.178],
      [0.720, 0.152],
      [0.830, 0.130],
      [0.890, 0.115],
    ];

    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.35, 1.02, 0);
      hip.rotation.z = side * 0.07;
      hip.rotation.y = side * 0.03;
      this.root.add(hip);

      const limb = buildSkinnedLimb({
        length: THIGH + SHIN,
        boneAt: THIGH,
        profile,
        colors: [0xffcb4a, 0xf3bd45, 0xdfa83c],
        blend: 0.10,
        radial: 28,
      });
      hip.add(limb.mesh);

      const foot = new THREE.Group();
      foot.position.y = -SHIN;
      foot.rotation.y = side * 0.14;
      limb.bone1.add(foot);

      const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.118, 20, 14), limbMaterial());
      paintY(ankle.geometry, 0xdda63f, 0xdca43e);
      ankle.castShadow = true;
      foot.add(ankle);

      const soleGeo = new THREE.SphereGeometry(1, 32, 20);
      paintZ(soleGeo, 0x5c554a, 0xf3c351);
      const sole = new THREE.Mesh(soleGeo, limbMaterial());
      sole.scale.set(0.172, 0.076, 0.300);
      sole.position.set(0, -0.058, 0.120);
      sole.castShadow = true;
      foot.add(sole);

      const toes = [];
      for (let i = 0; i < 3; i += 1) {
        const tx = (i - 1) * 0.100;
        const toeGeo = new THREE.CapsuleGeometry(0.047, 0.110, 6, 14);
        paintY(toeGeo, 0x554e43, 0x7f7464);
        const toe = new THREE.Mesh(toeGeo, limbMaterial());
        toe.rotation.x = Math.PI / 2;
        toe.rotation.y = (i - 1) * 0.24;
        toe.position.set(tx, -0.070, 0.390);
        toe.castShadow = true;
        foot.add(toe);
        toes.push(toe);
      }

      this.legs.push({
        side,
        hip,
        limb,
        foot,
        baseHipZ: side * 0.07,
        baseFootY: side * 0.14,
        THIGH,
        SHIN,
      });
    }
  }

  /* ---------------- 交互判定 ---------------- */
  _buildHits() {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    const add = (part, x, y, z, r) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
      m.position.set(x, y, z);
      m.userData.part = part;
      this.root.add(m);
      this.hitMeshes.push(m);
    };
    add('head', 0, 3.34, 0.16, 0.54);
    add('belly', 0, 1.9, 0.42, 0.72);
    add('footL', -0.42, 0.16, 0.22, 0.30);
    add('footR', 0.42, 0.16, 0.22, 0.30);
  }

  /* ---------------- IK ---------------- */
  _solveArm(arm, target, handPose) {
    const S = arm.S;
    const L1 = arm.L1;
    const L2 = arm.L2;
    const delta = target.clone().sub(S);
    let d = delta.length();
    const maxD = L1 + L2 - 0.006;
    const minD = Math.abs(L1 - L2) + 0.08;
    d = clamp(d, minD, maxD);
    const u = delta.normalize();

    const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const A = Math.acos(cosA);

    let perp = arm.pole.clone().sub(u.clone().multiplyScalar(arm.pole.dot(u)));
    if (perp.lengthSq() < 1e-5) perp = V(0, 0, -1);
    perp.normalize();

    const upperDir = u.clone().multiplyScalar(Math.cos(A)).add(perp.multiplyScalar(Math.sin(A))).normalize();
    const elbowPos = S.clone().add(upperDir.clone().multiplyScalar(L1));
    let lowerDir = target.clone().sub(elbowPos);
    if (lowerDir.lengthSq() < 1e-6) lowerDir = upperDir.clone();
    lowerDir.normalize();

    const qUpper = quatFromDown(upperDir);
    arm.shoulder.quaternion.copy(qUpper);

    const lowerLocal = lowerDir.clone().applyQuaternion(qUpper.clone().invert()).normalize();
    arm.limb.bone1.quaternion.copy(quatFromDown(lowerLocal));

    /* 手掌朝向：站立时掌心朝内，捧腹时掌心贴向肚子 */
    const idleYaw = -arm.side * 1.38;
    const bellyYaw = arm.side * 0.25;
    arm.hand.rotation.set(
      0.10 * handPose,
      idleYaw * (1 - handPose) + bellyYaw * handPose,
      0.08 * handPose * arm.side
    );
    const spread = 0.10 + 0.32 * handPose;
    for (const fg of arm.fingers) {
      fg.rotation.z = fg.userData.spread * spread * arm.side;
    }
    arm.thumb.rotation.z = arm.side * (0.55 + 0.12 * handPose);
  }

  /* ---------------- 逐帧更新 ---------------- */
  update(dt, t, input) {
    const gaze = input.gaze || { x: 0, y: 0 };
    const action = input.action || null;
    let laughW = 0, danceW = 0, petW = 0, pokeW = 0, tickleW = 0;
    let at = 0;

    if (action) {
      at = Math.max(0, action.at || 0);
      const dur = Math.max(0.3, action.duration || 1);
      if (action.type === 'laugh') laughW = smooth(0, 0.18, at) * (1 - smooth(dur - 0.5, dur, at));
      else if (action.type === 'dance') danceW = smooth(0, 0.22, at) * (1 - smooth(dur - 0.55, dur, at));
      else if (action.type === 'pet') petW = smooth(0, 0.10, at) * (1 - smooth(dur - 0.55, dur, at));
      else if (action.type === 'poke') pokeW = smooth(0, 0.04, at) * (1 - smooth(dur - 0.6, dur, at));
      else if (action.type === 'tickle') tickleW = smooth(0, 0.04, at) * (1 - smooth(dur - 0.3, at));
    }

    const speaking = !!input.speaking;
    const breath = Math.sin(t * 1.55);
    let rootY = 0;
    let rootX = 0;
    let rootRotZ = 0;
    let sx = 1;
    let sy = 1;

    let hipX = 0;
    let hipZ = 0.008 * Math.sin(t * 0.72);
    let spineX = 0.006 + 0.006 * Math.sin(t * 1.18 + 0.6);
    let spineZ = 0;
    let chestX = 0.004 * Math.sin(t * 1.35);
    let chestZ = 0;
    let chestScaleX = 1 + 0.006 * breath;
    let chestScaleY = 1 + 0.0035 * breath;
    let chestScaleZ = 1 + 0.008 * breath;
    let headX = 0.012 * Math.sin(t * 1.25) - gaze.y * 0.026;
    let headY = gaze.x * 0.105;
    let headZ = -gaze.x * 0.020;
    let mouth = speaking ? clamp((input.mouth - 0.08) / 0.95, 0, 1) : 0;
    let squint = 0;
    let wide = 0;
    let handPoseT = 0;

    const idleL = V(-0.93, -0.80 + 0.008 * Math.sin(t * 1.2), 0.16 + 0.008 * Math.sin(t * 1.05 + 1));
    const idleR = V(0.93, -0.80 + 0.008 * Math.sin(t * 1.2 + 2), 0.16 + 0.008 * Math.sin(t * 1.05));
    const targetL = idleL.clone();
    const targetR = idleR.clone();
    const legAction = [
      { hipX: 0, hipZ: 0, knee: 0, footX: 0 },
      { hipX: 0, hipZ: 0, knee: 0, footX: 0 },
    ];

    if (speaking) {
      rootY += 0.004 * Math.abs(Math.sin(t * 6.2));
      hipZ += 0.014;
      headX += 0.026 * Math.sin(t * 7.2);
      headY += 0.02 * Math.sin(t * 3.1);
    }
    if (input.recording) {
      hipZ += 0.03;
      headX += 0.025;
      headZ += 0.02;
    }

    if (laughW > 0) {
      const beat = Math.abs(Math.sin(at * 7.3));
      rootY += 0.030 * laughW * beat;
      sy *= 1 - 0.020 * laughW + 0.010 * laughW * Math.sin(at * 14.6);
      sx *= 1 + 0.008 * laughW;
      hipX -= 0.014 * laughW;
      spineX -= 0.060 * laughW;
      chestX -= 0.080 * laughW;
      chestZ += 0.025 * laughW * Math.sin(at * 7.3);
      headX -= 0.020 * laughW;
      headZ += 0.028 * laughW * Math.sin(at * 7.3 + 0.5);
      chestScaleX += 0.012 * laughW * Math.sin(at * 14.6);
      mouth = Math.max(mouth, 0.94 * laughW + 0.035 * Math.sin(at * 22) * laughW);
      squint = Math.max(squint, 0.72 * laughW);
      handPoseT = Math.max(handPoseT, laughW);
      targetL.lerp(V(-0.315, -0.205 + 0.012 * Math.sin(at * 7.3), 0.665), laughW);
      targetR.lerp(V(0.315, -0.205 + 0.012 * Math.sin(at * 7.3 + 1.4), 0.665), laughW);
      const knee = 0.12 * laughW;
      legAction[0].knee += knee;
      legAction[1].knee += knee;
    }

    if (danceW > 0) {
      const phase = at * 2 * Math.PI * 1.85;
      const s = Math.sin(phase);
      const s2 = Math.sin(phase * 2);
      rootY += 0.045 * danceW * Math.abs(s);
      rootX += 0.032 * danceW * s;
      hipZ += 0.065 * danceW * s;
      spineZ -= 0.040 * danceW * s;
      chestZ += 0.055 * danceW * Math.sin(phase + 0.45);
      headZ -= 0.055 * danceW * s;
      headY += 0.13 * danceW * Math.sin(phase * 0.5);
      headX += 0.025 * danceW * Math.abs(s);
      sy *= 1 + 0.010 * danceW * s2;
      sx *= 1 - 0.006 * danceW * s2;
      handPoseT = Math.max(handPoseT, 0.45 * danceW);
      targetL.lerp(V(-1.00, -0.02 + 0.34 * s, 0.40 + 0.06 * Math.cos(phase)), danceW);
      targetR.lerp(V(1.00, -0.02 - 0.34 * s, 0.40 - 0.06 * Math.cos(phase)), danceW);
      const liftL = Math.max(0, s) * danceW;
      const liftR = Math.max(0, -s) * danceW;
      legAction[0].hipX += -0.30 * liftL;
      legAction[0].knee += 0.55 * liftL;
      legAction[0].footX += -0.22 * liftL;
      legAction[1].hipX += -0.30 * liftR;
      legAction[1].knee += 0.55 * liftR;
      legAction[1].footX += -0.22 * liftR;
      legAction[0].hipZ += 0.02 * danceW * s;
      legAction[1].hipZ += 0.02 * danceW * s;
    }

    if (petW > 0) {
      const side = action.side || 1;
      headZ += side * 0.19 * petW;
      headX += 0.075 * petW;
      chestZ -= side * 0.028 * petW;
      hipZ -= side * 0.018 * petW;
      rootY += 0.006 * petW * Math.sin(t * 9.5);
      squint = Math.max(squint, 0.46 * petW);
    }

    if (pokeW > 0) {
      const pulse = Math.sin(at * 18);
      sy *= 1 - 0.055 * pokeW + 0.025 * pokeW * pulse;
      sx *= 1 + 0.026 * pokeW - 0.010 * pokeW * pulse;
      headX += 0.11 * pokeW;
      chestX += 0.06 * pokeW;
      mouth = Math.max(mouth, 0.32 * pokeW);
      wide = Math.max(wide, 0.35 * pokeW);
      targetL.lerp(V(-1.01, -0.66, 0.13), pokeW * 0.7);
      targetR.lerp(V(1.01, -0.66, 0.13), pokeW * 0.7);
    }

    if (tickleW > 0) {
      const wig = Math.sin(t * 19.5);
      rootY += 0.022 * tickleW * Math.abs(wig);
      hipZ += 0.05 * tickleW * wig;
      headZ += 0.05 * tickleW * Math.sin(t * 17);
      mouth = Math.max(mouth, 0.82 * tickleW);
      squint = Math.max(squint, 0.50 * tickleW);
      handPoseT = Math.max(handPoseT, 0.25 * tickleW);
      targetL.lerp(V(-1.02, -0.28 + 0.14 * Math.sin(t * 18), 0.34), tickleW);
      targetR.lerp(V(1.02, -0.28 + 0.14 * Math.sin(t * 18 + 2), 0.34), tickleW);
      const kickL = Math.max(0, Math.sin(t * 17)) * tickleW;
      const kickR = Math.max(0, Math.sin(t * 17 + 2.2)) * tickleW;
      legAction[0].hipX += -0.34 * kickL;
      legAction[0].knee += 0.48 * kickL;
      legAction[0].footX += -0.18 * kickL;
      legAction[1].hipX += -0.34 * kickR;
      legAction[1].knee += 0.48 * kickR;
      legAction[1].footX += -0.18 * kickR;
    }

    /* 眨眼 */
    if (laughW < 0.25) {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) {
        this.blinkPhase = 0;
        this.nextBlink = 2.6 + Math.random() * 3.4;
      }
    }
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt;
      const k = this.blinkPhase / 0.17;
      if (k >= 1) {
        this.blinkPhase = -1;
        this.blink = 0;
      } else {
        this.blink = Math.sin(Math.PI * k);
      }
    }

    /* 姿态应用 */
    this.root.position.set(rootX, rootY, 0);
    this.root.rotation.z = rootRotZ;
    this.root.scale.set(sx, sy, sx);

    this.hip.rotation.set(hipX, 0, hipZ);
    this.spine.rotation.set(spineX, 0, spineZ);
    this.chest.rotation.set(chestX, 0, chestZ);
    this.chest.scale.set(chestScaleX, chestScaleY, chestScaleZ);
    this.head.rotation.set(headX, headY, headZ);
    this.mouthGroup.position.z = 0.428 + 0.10 * Math.max(0, -headX) + 0.035 * laughW;

    /* 手臂目标与 IK */
    handPoseT = clamp(handPoseT, 0, 1);
    this.handPose = damp(this.handPose, handPoseT, 10, dt);
    const follow = 1 - Math.exp(-12 * dt);
    this.armCur[0].lerp(targetL, follow);
    this.armCur[1].lerp(targetR, follow);
    for (let i = 0; i < 2; i += 1) {
      this._solveArm(this.arms[i], this.armCur[i], this.handPose);
    }

    /* 腿 */
    for (let i = 0; i < 2; i += 1) {
      const leg = this.legs[i];
      const A = legAction[i];
      const baseZ = i === 0 ? 0.07 : -0.07;
      leg.hip.rotation.x = damp(leg.hip.rotation.x, A.hipX, 18, dt);
      leg.hip.rotation.z = damp(leg.hip.rotation.z, baseZ + A.hipZ, 12, dt);
      leg.limb.bone1.rotation.x = damp(leg.limb.bone1.rotation.x, A.knee, 18, dt);
      leg.foot.rotation.x = damp(leg.foot.rotation.x, A.footX - A.hipX - A.knee, 18, dt);
    }

    /* 眼睛 */
    const eyeScaleY = (1 - 0.92 * this.blink) * (1 - 0.55 * squint);
    const eyeScaleX = 1 + 0.12 * wide - 0.04 * squint;
    for (const eye of this.eyes) {
      eye.iris.scale.set(eyeScaleX, Math.max(0.04, eyeScaleY), 1);
      eye.iris.position.x = gaze.x * 0.0085;
      eye.iris.position.y = gaze.y * 0.006;
      eye.group.rotation.z = -eye.side * 0.02 + eye.side * squint * 0.10;
    }

    /* 嘴 */
    this.mouthOpen = damp(this.mouthOpen, clamp(mouth, 0, 1), 24, dt);
    const mo = this.mouthOpen;
    this.openGroup.visible = mo > 0.035;
    this.openGroup.scale.y = 0.10 + 0.98 * mo;
    this.smileMat.opacity = clamp(1 - mo * 7, 0, 1);
    this.teethMat.opacity = smooth(0.45, 0.9, mo);
    this.teeth.visible = mo > 0.35;
    this.tongue.visible = mo > 0.22;
    this.tongue.scale.set(0.100, 0.048 * (0.6 + 0.4 * mo), 0.034);
  }
}

export function createNaiwa() {
  return new Naiwa();
}
