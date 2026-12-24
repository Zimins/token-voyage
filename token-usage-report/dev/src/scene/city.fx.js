// 도시 · 지방 레이어가 함께 쓰는 재질과 지오메트리 도우미 (조명 없는 셰이더: 빛은 kit 의 LIGHT_DIR 하나로 계산한다).
//   lights   — 밤 불빛 점: 실제 크기(레이어 단위)를 화면 픽셀로 바꿔 그리고, 멀어지면 순위가 낮은 것부터 솎아 낸다. 반짝임은 uTime 의 함수.
//   ribbons  — 길: 화면에서 최소 굵기를 지키는 띠. 그 위로 불빛이 흐른다(오가는 차의 긴 노출 사진처럼).
//   blocks   — 건물: 인스턴스 상자. 어두운 면 + 가는 모서리 빛 + 창 불빛.
//   strip    — 강: 두 기슭을 잇는 납작한 띠.
// 모든 재질은 engine.layers.fade 에 등록하고 uniforms.uOpacity 로 레이어 페이드를 받는다. update 에서는 uniform 숫자만 바꾼다.
import {
  AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  LineSegments, Mesh, Points, ShaderMaterial,
} from 'three';
import { LIGHT_DIR } from './kit.js';

const HASH = /* glsl */`
float hash(vec2 p, float seed) {
  uvec2 v = uvec2(ivec2(floor(p)) + ivec2(4096)) + uvec2(uint(seed * 65535.0));
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  return float(v.x >> 8) / 16777216.0;
}`;

// 지구 곡면 위에 그릴 때: 구(중심 (0, -uGlobe, 0), 반경 uGlobe, 레이어 단위) 뒤로 넘어간 점을 지운다. uGlobe = 0 이면 평평한 세계.
// 레이어마다 따로 깊이 가림막을 두지 않아도, 지평선 너머의 불빛과 선이 지구를 뚫고 비치지 않는다.
const LIMB = /* glsl */`
uniform float uGlobe;
float limb(vec3 mv) {
  if (uGlobe <= 0.0) return 1.0;
  vec3 c = (modelViewMatrix * vec4(0.0, -uGlobe, 0.0, 1.0)).xyz;
  float r = uGlobe * length(modelViewMatrix[0].xyz), len = length(mv), t = dot(c, mv) / len;
  if (t <= 0.0 || t >= len) return 1.0;
  return smoothstep(-0.0016 * r, -0.0003 * r, length(c - mv * (t / len)) - r);
}`;

const LIGHT_VERT = /* glsl */`
${LIMB}
attribute vec4 aLight;   // 실제 지름(레이어 단위), 순위(0 = 끝까지 남는다 … 1), 위상, 밝기
attribute vec4 aColor;   // rgb + 종류(0 = 보통, 1 = 천천히 깜박이는 표지등)
uniform float uDpr, uOpacity, uTime, uLod, uPixel, uUnit, uMinPx, uMaxPx, uTwinkle, uGain;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float px = aLight.x * uUnit / (uPixel * max(-mv.z, 1e-4));   // 화면에서의 지름 (CSS px)
  float keep = 1.0 - smoothstep(uLod, uLod * 1.35 + 0.01, aLight.y);
  float wave = sin(uTime * (1.3 + aLight.z * 2.9) + aLight.z * 61.0);
  float tw = mix(1.0 + uTwinkle * wave, 0.25 + 0.75 * smoothstep(0.55, 0.95, sin(uTime * 1.9 + aLight.z * 6.2832)), aColor.a * step(0.001, uTwinkle));
  float dim = clamp(px / uMinPx, 0.55, 1.0);                    // 최소 크기로 그려야 할 만큼 작아진 불빛은 조금 어둡게
  vColor = vec4(aColor.rgb, aLight.w * keep * tw * dim * uGain * uOpacity * limb(mv.xyz));
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(px, uMinPx, uMaxPx) * uDpr;
}`;
const LIGHT_FRAG = /* glsl */`
precision highp float;
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.1, 1.0, d)) * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

const RIBBON_VERT = /* glsl */`
${LIMB}
attribute vec3 aDir;     // 길의 방향 (레이어 좌표, 단위 벡터)
attribute vec4 aRoad;    // 옆(-1 · +1), 길을 따라 잰 거리(레이어 단위), 반폭(레이어 단위), 씨앗
attribute vec4 aLook;    // 최소 굵기(px), 밝기, 흐르는 빛의 세기, 색(0 = 호박색 … 1 = 따뜻한 흰색, 2 = 물빛)
uniform float uPixel, uUnit, uMinor;
varying float vSide, vHalf, vArc, vSeed;
varying vec3 vLook;
varying float vTone;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 dir = normalize(mat3(modelMatrix) * aDir);
  vec3 toCam = cameraPosition - wp.xyz;
  float px = uPixel * length(toCam);                            // 이 거리에서 CSS 1px 의 크기
  float hw = max(aRoad.z * uUnit, aLook.x * 0.5 * px);
  float ext = hw + 2.5 * px;                                    // 빛무리와 AA 여유
  vec3 n = normalize(cross(dir, toCam));
  vSide = aRoad.x * ext / px; vHalf = hw / px; vArc = aRoad.y; vSeed = aRoad.w; vLook = aLook.xyz; vTone = aLook.w;
  vLook.yz *= mix(uMinor, 1.0, step(1.75, aLook.x)) * limb((viewMatrix * wp).xyz); // 가는 길은 멀리서 먼저 흐려진다
  gl_Position = projectionMatrix * viewMatrix * vec4(wp.xyz + n * aRoad.x * ext, 1.0);
}`;
const RIBBON_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity, uTime, uDashA, uDashB, uBlend, uFlow, uTraffic;
uniform vec3 uAmber, uWhite, uRed, uWater;
varying float vSide, vHalf, vArc, vSeed;
varying vec3 vLook;
varying float vTone;
${HASH}
// 길을 따라 흐르는 빛줄기 둘: x = 앞으로 가는 따뜻한 흰빛(전조등), y = 거꾸로 가는 붉은빛(후미등). 머리가 밝고 꼬리가 길다.
vec2 streaks(float dash) {
  float u = vArc / dash + vSeed * 37.0, t = uTime * uFlow;
  float x1 = u - t, x2 = u * 0.87 + t * 0.81 + 0.37;
  float f1 = fract(x1), f2 = 1.0 - fract(x2);
  float p1 = f1 * f1 * f1 * (1.0 - smoothstep(0.84, 1.0, f1)) * step(0.3, hash(vec2(floor(x1), 3.0), vSeed));
  float p2 = f2 * f2 * f2 * (1.0 - smoothstep(0.84, 1.0, f2)) * step(0.3, hash(vec2(floor(x2), 7.0), vSeed));
  return vec2(p1, p2) * 1.9;
}
void main() {
  float d = abs(vSide), s = vSide / max(vHalf, 0.5);
  float wide = smoothstep(1.6, 4.5, vHalf);                       // 길의 실제 폭이 보일 만큼 가까운가
  float core = 1.0 - smoothstep(vHalf - 0.5, vHalf + 0.5, d);
  float glow = exp(-d * d / (vHalf * vHalf * 3.0 + 1.6)) * 0.3;
  vec3 base = vTone > 1.5 ? uWater : mix(uAmber, uWhite, vTone);
  vec3 col = base * vLook.y * (core * mix(1.0, 0.3, wide) + glow * (1.0 - wide));
  // 보기 배율에 맞춘 두 길이의 무늬를 섞는다: 어느 배율에서도 빛줄기가 화면에서 비슷한 길이로 흐른다.
  vec2 p = mix(streaks(uDashA), streaks(uDashB), uBlend);
  float lane1 = mix(1.0 - smoothstep(vHalf + 0.2, vHalf + 1.8, d), exp(-(s - 0.42) * (s - 0.42) * 14.0), wide);
  float lane2 = mix(1.0 - smoothstep(vHalf + 0.2, vHalf + 1.8, d), exp(-(s + 0.42) * (s + 0.42) * 14.0), wide);
  col += (uWhite * p.x * lane1 + uRed * p.y * lane2) * vLook.z * uTraffic;
  float peak = max(col.r, max(col.g, col.b));
  if (peak * uOpacity < 0.004) discard;
  gl_FragColor = vec4(col, uOpacity);
}`;

const BLOCK_VERT = /* glsl */`
attribute vec4 iBox;     // x, z(레이어 단위), 회전, 씨앗
attribute vec3 iSize;    // 폭, 깊이, 높이
uniform float uGround;
varying vec3 vNormal;
varying vec2 vUv, vFace;
varying float vSeed, vSide;
void main() {
  float c = cos(iBox.z), s = sin(iBox.z);
  vec3 p = position * vec3(iSize.x, iSize.z, iSize.y);
  vec3 q = vec3(p.x * c - p.z * s + iBox.x, p.y + uGround, p.x * s + p.z * c + iBox.y);
  vNormal = normalize(mat3(modelMatrix) * vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c));
  vSide = 1.0 - abs(normal.y);
  vFace = vSide < 0.5 ? iSize.xy : vec2(abs(normal.x) > 0.5 ? iSize.y : iSize.x, iSize.z);
  vUv = uv; vSeed = iBox.w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}`;
const BLOCK_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
uniform vec2 uCell;
uniform vec3 uLight, uBody, uEdge, uWarm;
varying vec3 vNormal;
varying vec2 vUv, vFace;
varying float vSeed, vSide;
${HASH}
void main() {
  float lit = max(dot(normalize(vNormal), uLight), 0.0);
  vec3 col = uBody * (0.45 + 0.55 * lit) * mix(1.0, 0.55 + 0.45 * vUv.y, vSide);   // 아래로 갈수록 어둡게: 땅의 어둠에 잠긴다
  // 모서리 빛: 화면에서 1px 남짓. 면이 몇 픽셀밖에 안 되면 약하게 (면 전체가 선이 되지 않게)
  vec2 fw = max(fwidth(vUv), vec2(1e-5));
  vec2 e = min(vUv, 1.0 - vUv) / fw;
  float edge = 1.0 - smoothstep(0.35, 1.35, min(e.x, e.y));
  float big = clamp(min(1.0 / fw.x, 1.0 / fw.y) / 7.0, 0.0, 1.0);
  col += uEdge * edge * big;
  // 창: 옆면을 칸으로 나눠 절반쯤 켠다. 칸이 픽셀보다 작아지면 평균 밝기로.
  vec2 g = vUv * max(vFace / uCell, vec2(1.0)), f = fract(g);
  float on = step(0.5, hash(g, vSeed));
  float pane = smoothstep(0.1, 0.2, f.x) * (1.0 - smoothstep(0.8, 0.9, f.x)) * smoothstep(0.16, 0.28, f.y) * (1.0 - smoothstep(0.7, 0.82, f.y));
  float gw = max(fwidth(g.x), fwidth(g.y));
  float win = mix(on * pane * (0.55 + 0.45 * hash(g + 31.0, vSeed)), 0.15, smoothstep(0.4, 1.0, gw));
  col += uWarm * win * vSide;
  gl_FragColor = vec4(col, uOpacity);
}`;

const STRIP_VERT = /* glsl */`
attribute float aAcross;   // -1 · +1 = 두 기슭
varying float vAcross;
void main() { vAcross = aAcross; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const STRIP_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
uniform vec3 uDeep, uBank;
varying float vAcross;
void main() {
  float v = abs(vAcross), w = fwidth(v);
  float bank = smoothstep(1.0 - max(0.16, w * 2.5), 1.0, v);                  // 물가를 따라 밝은 선
  float a = (0.82 + 0.18 * bank) * (1.0 - smoothstep(1.0 - w, 1.0, v)) * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uDeep, uBank, bank * 0.75), a);
}`;

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

// ── 불빛
// 모아 두었다가 한 번에 Points 로 만든다. add(x, y, z, 지름, 순위, 밝기, 색 [r, g, b], 종류 = 0)
export function lightBatch(rand) {
  const pos = [], light = [], color = [];
  return {
    get count() { return pos.length / 3; },
    add(x, y, z, size, rank, bright, c, kind = 0) { pos.push(x, y, z); light.push(size, rank, rand(), bright); color.push(c[0], c[1], c[2], kind); },
    // 순위가 낮은(끝까지 남는) 것부터 늘어놓는다: 멀리서는 setDrawRange 로 앞쪽만 그린다.
    build(material) {
      const n = pos.length / 3, order = Array.from({ length: n }, (_, i) => i).sort((a, b) => light[a * 4 + 1] - light[b * 4 + 1] || a - b);
      const P = new Float32Array(n * 3), L = new Float32Array(n * 4), C = new Float32Array(n * 4);
      order.forEach((from, to) => {
        for (let k = 0; k < 3; k++) P[to * 3 + k] = pos[from * 3 + k];
        for (let k = 0; k < 4; k++) { L[to * 4 + k] = light[from * 4 + k]; C[to * 4 + k] = color[from * 4 + k]; }
      });
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(P, 3));
      g.setAttribute('aLight', new Float32BufferAttribute(L, 4));
      g.setAttribute('aColor', new Float32BufferAttribute(C, 4));
      const p = new Points(g, material); p.frustumCulled = false;
      // 순위가 lod 이하인 점까지만 그린다 (셰이더의 솎아 내기와 같은 기준: lod × 1.35 + 0.01)
      p.userData.limit = (lod) => { let lo = 0, hi = n; const cut = lod * 1.35 + 0.01; while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid * 4 + 1] <= cut) lo = mid + 1; else hi = mid; } return lo; };
      return p;
    },
  };
}
export function lightMaterial(app, { minPx = 1.5, maxPx = 9, twinkle = 0.16 } = {}) {
  return app.engine.layers.fade(new ShaderMaterial({
    vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uGlobe: { value: 0 }, uDpr: { value: 1 }, uOpacity: { value: 1 }, uTime: { value: 0 }, uLod: { value: 1 }, uPixel: { value: 0.001 }, uUnit: { value: 1 }, uMinPx: { value: minPx }, uMaxPx: { value: maxPx }, uTwinkle: { value: twinkle }, uGain: { value: 1 } },
  }), 1);
}

// ── 길
// add(points, look): points = [x, y, z, …] 꺾은선(레이어 단위), look = { half, minPx, bright, flow, tone, seed }
export function ribbonBatch() {
  const pos = [], dir = [], road = [], look = [], index = [];
  return {
    get segments() { return index.length / 6; },
    // weights: 점마다 밝기에 곱할 값(없으면 1). stretch: 길을 따라 잰 거리에 곱하는 배율(작을수록 빛줄기가 길다).
    add(pts, { half = 0, minPx = 1.2, bright = 1, flow = 0, tone = 0, seed = 0, stretch = 1 } = {}, weights = null) {
      let s = 0;
      for (let i = 0; i + 5 < pts.length; i += 3) {
        const ax = pts[i], ay = pts[i + 1], az = pts[i + 2], bx = pts[i + 3], by = pts[i + 4], bz = pts[i + 5];
        const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
        if (!(len > 1e-9)) continue;
        const base = pos.length / 3, wa = weights ? weights[i / 3] : 1, wb = weights ? weights[i / 3 + 1] : 1;
        for (let k = 0; k < 4; k++) {
          const end = k >> 1, side = k & 1 ? 1 : -1, wt = end ? wb : wa;
          pos.push(end ? bx : ax, end ? by : ay, end ? bz : az);
          dir.push(dx / len, dy / len, dz / len);
          road.push(side, (end ? s + len : s) * stretch, half, seed);
          look.push(minPx, bright * wt, flow * wt, tone);
        }
        index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        s += len;
      }
      return s;
    },
    build(material) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('aDir', new Float32BufferAttribute(dir, 3));
      g.setAttribute('aRoad', new Float32BufferAttribute(road, 4));
      g.setAttribute('aLook', new Float32BufferAttribute(look, 4));
      g.setIndex(index);
      const m = new Mesh(g, material); m.frustumCulled = false;
      return m;
    },
  };
}
// setDash(material, length): 빛줄기 한 칸의 길이(레이어 단위)를 정한다. 2의 거듭제곱 두 단계 사이를 섞어, 배율이 바뀌어도 무늬가 튀지 않는다.
export function setDash(material, length) {
  const l = Math.log2(Math.max(length, 1e-9)), n = Math.floor(l), k = l - n, u = material.uniforms;
  u.uDashA.value = 2 ** n; u.uDashB.value = 2 ** (n + 1); u.uBlend.value = k * k * (3 - 2 * k);
}
export function ribbonMaterial(app, { flow = 0.3 } = {}) {
  return app.engine.layers.fade(new ShaderMaterial({
    vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: {
      uGlobe: { value: 0 }, uPixel: { value: 0.001 }, uUnit: { value: 1 }, uMinor: { value: 1 }, uOpacity: { value: 1 }, uTime: { value: 0 }, uDashA: { value: 1 }, uDashB: { value: 2 }, uBlend: { value: 0 }, uFlow: { value: flow }, uTraffic: { value: 1 },
      uAmber: { value: rgb('#ff9f47') }, uWhite: { value: rgb('#ffe6c4') }, uRed: { value: rgb('#ff5a36') }, uWater: { value: rgb('#4f8fc4') },
    },
  }), 1);
}

// ── 건물 (바닥 없는 단위 상자를 인스턴스로)
const FACES = [ // 법선, 그리고 면의 두 축 (u, v)
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
];
// list = [x, z, 폭, 깊이, 높이, 회전, 씨앗, …] (7개씩)
export function blockMesh(list, material) {
  const pos = [], normal = [], uv = [], index = [];
  for (const [n, u, v] of FACES) {
    const base = pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const a = k & 1 ? 0.5 : -0.5, b = k >> 1 ? 0.5 : -0.5;
      // 옆면은 y 가 0 … 1, 지붕은 y = 1
      const x = n[0] * 0.5 + u[0] * a + v[0] * b, y = n[1] === 1 ? 1 : b + 0.5, z = n[2] * 0.5 + u[2] * a + v[2] * b;
      pos.push(x, y, z); normal.push(n[0], n[1], n[2]); uv.push(a + 0.5, b + 0.5);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const count = list.length / 7, box = new Float32Array(count * 4), size = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const j = i * 7;
    box[i * 4] = list[j]; box[i * 4 + 1] = list[j + 1]; box[i * 4 + 2] = list[j + 5]; box[i * 4 + 3] = list[j + 6];
    size[i * 3] = list[j + 2]; size[i * 3 + 1] = list[j + 3]; size[i * 3 + 2] = list[j + 4];
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.setAttribute('iBox', new InstancedBufferAttribute(box, 4));
  g.setAttribute('iSize', new InstancedBufferAttribute(size, 3));
  g.instanceCount = count;
  const m = new Mesh(g, material); m.frustumCulled = false;
  return m;
}
export function blockMaterial(app, { ground = 0, cell = 0.009 } = {}) {
  return app.engine.layers.fade(new ShaderMaterial({
    vertexShader: BLOCK_VERT, fragmentShader: BLOCK_FRAG, transparent: true, depthWrite: true,
    uniforms: {
      uGround: { value: ground }, uOpacity: { value: 1 }, uCell: { value: [cell, cell * 0.78] }, uLight: { value: [LIGHT_DIR[0], LIGHT_DIR[1], LIGHT_DIR[2]] },
      uBody: { value: rgb('#10151f') }, uEdge: { value: rgb('#56637f') }, uWarm: { value: rgb('#ffb469') },
    },
  }), 1);
}

// ── 땅에 깔리는 빛무리: 불빛이 많은 곳 위로 번지는 옅은 빛. list = [x, y, z, 반경, 밝기, …] (5개씩), 색은 하나.
const GLOW_VERT = /* glsl */`
attribute vec3 aGlow;   // 원 안의 자리 (-1 … 1) 둘, 밝기
varying vec3 vGlow;
${LIMB}
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vGlow = aGlow; vGlow.z *= limb(mv.xyz); gl_Position = projectionMatrix * mv; }`;
const GLOW_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
uniform vec3 uColor;
varying vec3 vGlow;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  float r = length(vGlow.xy), a = (1.0 - smoothstep(0.0, 1.0, r));
  a = a * a * vGlow.z * uOpacity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * a + hash12(gl_FragCoord.xy) / 255.0, 1.0);   // 고정 잡음: 옅은 빛의 띠 무늬를 막는다
}`;
export function glowMaterial(app, color) {
  return app.engine.layers.fade(new ShaderMaterial({
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: { uGlobe: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: color } },
  }), 1);
}
// place(x, z, out) 를 주면 네 귀퉁이를 그 함수로 옮긴다 (지구 곡면 위에 깔 때). 없으면 높이 y 의 평면에 놓는다.
export function glowMesh(list, material, place = null) {
  const pos = [], glow = [], index = [], q = [0, 0, 0];
  for (let i = 0; i < list.length; i += 5) {
    const base = pos.length / 3, r = list[i + 3];
    for (let k = 0; k < 4; k++) {
      const a = k & 1 ? 1 : -1, b = k >> 1 ? 1 : -1;
      if (place) { place(list[i] + a * r, list[i + 2] + b * r, q); pos.push(q[0], q[1], q[2]); } else pos.push(list[i] + a * r, list[i + 1], list[i + 2] + b * r);
      glow.push(a, b, list[i + 4]);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aGlow', new Float32BufferAttribute(glow, 3));
  g.setIndex(index);
  const m = new Mesh(g, material); m.frustumCulled = false;
  return m;
}

// ── 강: 왼쪽 기슭 · 오른쪽 기슭 점들을 번갈아 준다 [lx, ly, lz, rx, ry, rz, …]
export function stripMesh(banks, material) {
  const n = banks.length / 6, across = new Float32Array(n * 2), index = [];
  for (let i = 0; i < n; i++) { across[i * 2] = -1; across[i * 2 + 1] = 1; if (i < n - 1) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(banks, 3));
  g.setAttribute('aAcross', new Float32BufferAttribute(across, 1));
  g.setIndex(index);
  const m = new Mesh(g, material); m.frustumCulled = false;
  return m;
}
export function stripMaterial(app) {
  return app.engine.layers.fade(new ShaderMaterial({
    vertexShader: STRIP_VERT, fragmentShader: STRIP_FRAG, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { uOpacity: { value: 1 }, uDeep: { value: rgb('#0a1a2c') }, uBank: { value: rgb('#3d76a6') } },
  }), 1);
}

// ── 꼭짓점마다 색이 다른 가는 선 [x, y, z, …] + [r, g, b, …]
const LINE_VERT = /* glsl */`
attribute vec3 color;
varying vec3 vColor;
${LIMB}
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vColor = color * limb(mv.xyz); gl_Position = projectionMatrix * mv; }`;
const LINE_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
varying vec3 vColor;
void main() { gl_FragColor = vec4(vColor * uOpacity, 1.0); }`;
// 꼭짓점마다 색이 다른 가는 선 (더하기 혼합: 색의 밝기가 곧 불투명도다)
export function tintedLines(app, positions, colors) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const line = new LineSegments(g, app.engine.layers.fade(new ShaderMaterial({
    vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uGlobe: { value: 0 }, uOpacity: { value: 1 } },
  }), 1));
  line.frustumCulled = false;
  return line;
}
