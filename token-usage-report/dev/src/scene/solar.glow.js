// 둥근 빛점(행성·탐사선·별의 표지)과 빛무리 원판. kit 의 pointMaterial 은 네모난 점이라 표지에는 이 셰이더를 쓴다.
// 조명이 없는(unlit) 재질이고, backdrop.js · reach.js 처럼 engine.layers.fade 에 등록한다: uOpacity 는 레이어 관리자가 fadeBase × 레이어 투명도로 채운다.
// solar.js 와 stars.js 가 함께 쓴다.
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, PlaneGeometry, Points, ShaderMaterial } from 'three';

const DOT_VERT = /* glsl */`
attribute float aSize;
attribute vec4 aColor;
uniform float uDpr, uGrow;
varying vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr * uGrow;
}`;
// 가운데 또렷한 알맹이 + 부드러운 빛무리. uSoft = 1 이면 알맹이 없이 빛무리만(먼지·먼 별).
const DOT_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity, uSoft;
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = (1.0 - smoothstep(0.30, 0.42, d)) * (1.0 - uSoft);
  float halo = exp(-d * d * 5.0) * mix(0.5, 1.0, uSoft) * (1.0 - smoothstep(0.8, 1.0, d));
  float a = (core + halo) * vColor.a * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vColor.rgb, vec3(1.0), core * 0.35), a);
}`;

// 점마다 크기(CSS px 지름)와 색(rgba)을 갖는 빛점 묶음. 그리기 한 번.
// positions [x,y,z…], sizes [px…], colors [r,g,b,a…]. 반환한 Points 의 material.uniforms.uDpr 는 update 에서 frame.dpr 로 채운다.
export function glowPoints(app, positions, sizes, colors, { opacity = 1, soft = false, depthTest = false } = {}) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
  g.setAttribute('aColor', new Float32BufferAttribute(colors, 4));
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, depthTest, blending: AdditiveBlending,
    uniforms: { uDpr: { value: 1 }, uGrow: { value: 1 }, uOpacity: { value: opacity }, uSoft: { value: soft ? 1 : 0 } },
  }), opacity);
  const p = new Points(g, material); p.frustumCulled = false;
  return p;
}

// 이름 없는 배경 별의 표본: 보는 배율(uLog)보다 훨씬 가까운 점은 지운다(가운데로 몰려 뭉치지 않게). aLogR = log10(태양까지의 거리 m).
const FIELD_VERT = /* glsl */`
attribute float aSize, aLogR, aPhase;
attribute vec3 aColor;
uniform float uDpr, uLog, uTime;
varying vec4 vColor;
void main() {
  float near = clamp(pow(10.0, 1.6 * (aLogR - uLog)) * 6.0, 0.0, 1.0); // 화면 반지름의 1/3 보다 가까운 점은 거리의 1.6제곱으로 어두워진다
  float twinkle = 0.86 + 0.14 * sin(uTime * (0.7 + aPhase) + aPhase * 40.0);
  vColor = vec4(aColor, near * twinkle);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr * (0.65 + 0.35 * near);
}`;
export function fieldPoints(app, positions, sizes, colors, logR, phase, { opacity = 1 } = {}) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
  g.setAttribute('aColor', new Float32BufferAttribute(colors, 3));
  g.setAttribute('aLogR', new Float32BufferAttribute(logR, 1));
  g.setAttribute('aPhase', new Float32BufferAttribute(phase, 1));
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: FIELD_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uDpr: { value: 1 }, uLog: { value: 16 }, uTime: { value: 0 }, uOpacity: { value: opacity }, uSoft: { value: 1 } },
  }), opacity);
  const p = new Points(g, material); p.frustumCulled = false;
  return p;
}

const DISC_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// 태양·별의 빛무리: 흰 알맹이에서 바깥으로 색이 번지며 사라진다. uCore = 알맹이 반지름(0..1).
const DISC_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor, uHalo;
uniform float uOpacity, uCore;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float core = 1.0 - smoothstep(uCore * 0.72, uCore, d);
  float glow = (exp(-d * d * 9.0) * 0.85 + exp(-d * 2.6) * 0.22) * (1.0 - smoothstep(0.7, 1.0, d));
  float a = clamp(core + glow, 0.0, 1.0) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uHalo, uColor, clamp(core + glow * glow, 0.0, 1.0)), a);
}`;
// 카메라를 향해 세우는 빛무리 원판(지름 1). 큰 점은 기기마다 gl_PointSize 한계가 달라 면으로 그린다.
// 쓰는 쪽이 update 에서 mesh.quaternion.copy(frame.camera.quaternion) 과 mesh.scale 을 정한다.
export function glowDisc(app, color, halo, { opacity = 1, core = 0.16 } = {}) {
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: DISC_VERT, fragmentShader: DISC_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uColor: { value: new Color(color) }, uHalo: { value: new Color(halo) }, uOpacity: { value: opacity }, uCore: { value: core } },
  }), opacity);
  const mesh = new Mesh(new PlaneGeometry(1, 1), material); mesh.frustumCulled = false;
  return mesh;
}

// 구 껍질을 밖에서 본 모습(가장자리가 밝은 원판, 지름 1): 태양권처럼 속이 빈 경계에 쓴다. 균일하게 빛나는 얇은 껍질은 시선이 껍질을 길게 지나는 가장자리가 밝다.
const SHELL_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float limb = min(1.0 / sqrt(max(1.0 - d * d, 0.0025)), 9.0) / 9.0;
  float a = (0.05 + limb * 0.95) * (1.0 - smoothstep(0.985, 1.0, d)) * uOpacity;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor, a);
}`;
export function shellDisc(app, color, { opacity = 1 } = {}) {
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: DISC_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: opacity } },
  }), opacity);
  const mesh = new Mesh(new PlaneGeometry(1, 1), material); mesh.frustumCulled = false;
  return mesh;
}

// 화면의 1 CSS px 이 그 자리에서 몇 월드 단위인지. (cam: PerspectiveCamera, x·y·z: 월드 좌표, height: 화면 높이 CSS px)
export function worldPerPixel(cam, x, y, z, height) {
  const p = cam.position;
  return (2 * Math.hypot(p.x - x, p.y - y, p.z - z) * Math.tan(cam.fov * Math.PI / 360)) / height;
}
