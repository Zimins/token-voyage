// 은하·우주 레이어가 함께 쓰는 재질: 길이로 된 지름을 가진 점(빛 방울)과, 은하 원반의 부드러운 빛 면.
// 점의 겉보기 크기는 실제 투영으로 정하고 [uMin, uMax] px 로 자른다. uMin 보다 작아지면 그만큼 어둡게 해서
// 멀리서는 고운 빛 덩어리로, 가까이서는 낱낱의 별로 보이고 면 밝기는 배율과 무관하게 이어진다.
// 모든 재질은 engine.layers.fade 에 등록한다(uOpacity). 장면에는 조명이 없다: 색은 화면에 그대로 나가는 값이다.
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, LineSegments, Matrix4, Mesh, NormalBlending, PlaneGeometry, Points, ShaderMaterial } from 'three';
import { packCloud } from './galaxy.cloud.js';

const DEG = Math.PI / 180;

const POINT_VERT = /* glsl */`
attribute vec4 aColor;
attribute vec4 aData;   // 지름(레이어 단위) · 나타나는 배율 · 사라지는 배율 · 씨앗
uniform float uLog, uPx, uDpr, uOpacity, uTime, uTwinkle, uMin, uMax, uFar, uFarPower, uGain;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-5);
  float d = aData.x * uPx / dist;                      // 겉보기 지름 (CSS px)
  float flux = min(1.0, d / uMin);
  float win = smoothstep(aData.y - 0.2, aData.y + 0.2, uLog) * (1.0 - smoothstep(aData.z - 0.28, aData.z + 0.28, uLog));
  float far = pow(min(1.0, uFar / dist), uFarPower);   // 카메라가 구름 안에 있을 때 먼 점은 희미한 배경이 된다
  float near = smoothstep(0.12, 0.8, dist);            // 카메라 코앞의 점은 지운다
  float tw = 1.0 + uTwinkle * sin(uTime * (0.6 + aData.w * 1.9) + aData.w * 61.0);
  float a = aColor.a * flux * flux * win * far * near * tw * uGain * uOpacity;
  vColor = vec4(aColor.rgb, a);
  gl_PointSize = clamp(d, uMin, max(uMin, uMax * (0.34 + 0.66 * aData.w * aData.w))) * uDpr; // 크기 한계는 점마다 다르게: 가까이서 고른 구슬처럼 보이지 않게
  gl_Position = a < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
const POINT_FRAG = /* glsl */`
precision highp float;
uniform float uSoft;
varying vec4 vColor;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r2 = dot(q, q) * 4.0;
  if (r2 > 1.0) discard;
  float a = exp(-r2 * uSoft) * (1.0 - r2 * r2) * vColor.a;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

// 점 재질. min · max = 화면에서의 지름 한계(CSS px), soft = 가장자리가 흐려지는 정도, farPower = 먼 점이 어두워지는 정도(0 = 그대로).
export function spriteMaterial(app, { min = 1.5, max = 5, soft = 2.6, additive = true, opacity = 1, farPower = 2 } = {}) {
  const material = new ShaderMaterial({
    vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, transparent: true, depthWrite: false, depthTest: false,
    blending: additive ? AdditiveBlending : NormalBlending,
    uniforms: {
      uLog: { value: 0 }, uPx: { value: 1 }, uDpr: { value: 1 }, uOpacity: { value: opacity }, uTime: { value: 0 }, uTwinkle: { value: 0 },
      uMin: { value: min }, uMax: { value: max }, uFar: { value: 6 }, uFarPower: { value: farPower }, uGain: { value: 1 }, uSoft: { value: soft },
    },
  });
  return app.engine.layers.fade(material, opacity);
}
// 매 프레임 점 재질의 값을 맞춘다. scale = 레이어 객체의 배율(object.scale.x), twinkle = 반짝임의 세기(0 = 멈춤).
export function updateSprites(material, frame, scale, twinkle = 0, gain = 1) {
  const u = material.uniforms, cam = frame.camera;
  u.uLog.value = frame.view.log;
  // 세로 화면에서는 카메라가 폭에 맞춰 물러난다(engine/rig.js 와 같은 식). 그만큼 점이 어두워지지 않게 겉보기 지름을 (거의) 되돌려 준다.
  u.uPx.value = ((scale * frame.size.h) / (2 * Math.tan((cam.fov * DEG) / 2))) * Math.max(1, 1.07 / cam.aspect) ** 0.8;
  u.uDpr.value = frame.dpr;
  u.uTime.value = frame.time;
  u.uTwinkle.value = twinkle;
  u.uFar.value = cam.position.length() * 1.75;
  u.uGain.value = gain;
}
// 점 묶음 → Points. shuffle(씨앗)을 주면 순서를 섞어 setDrawRange 로 고르게 줄일 수 있다.
export function cloudPoints(cloud, material, shuffle = null) {
  const packed = packCloud(cloud, shuffle), g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(packed.pos, 3));
  g.setAttribute('aColor', new Float32BufferAttribute(packed.color, 4));
  g.setAttribute('aData', new Float32BufferAttribute(packed.data, 4));
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.userData.count = packed.count;
  return points;
}

// 가는 실(선분): 점과 같은 속성(색 · 보이는 배율)을 쓰고, 멀수록 흐려진다. 거대 구조의 필라멘트에 쓴다.
const THREAD_VERT = /* glsl */`
attribute vec4 aColor;
attribute vec4 aData;
uniform float uLog, uOpacity, uFar, uFarPower, uGain;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 1e-5);
  float win = smoothstep(aData.y - 0.2, aData.y + 0.2, uLog) * (1.0 - smoothstep(aData.z - 0.28, aData.z + 0.28, uLog));
  vColor = vec4(aColor.rgb, aColor.a * win * pow(min(1.0, uFar / dist), uFarPower) * smoothstep(0.12, 0.8, dist) * uGain * uOpacity);
  gl_Position = projectionMatrix * mv;
}`;
const THREAD_FRAG = /* glsl */`
precision highp float;
varying vec4 vColor;
void main() { gl_FragColor = vColor; }`;
export function threadMaterial(app, { opacity = 1, farPower = 2 } = {}) {
  const material = new ShaderMaterial({
    vertexShader: THREAD_VERT, fragmentShader: THREAD_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: {
      uLog: { value: 0 }, uPx: { value: 1 }, uDpr: { value: 1 }, uOpacity: { value: opacity }, uTime: { value: 0 }, uTwinkle: { value: 0 },
      uFar: { value: 6 }, uFarPower: { value: farPower }, uGain: { value: 1 },
    },
  });
  return app.engine.layers.fade(material, opacity);
}
export function cloudLines(cloud, material) {
  const packed = packCloud(cloud), g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(packed.pos, 3));
  g.setAttribute('aColor', new Float32BufferAttribute(packed.color, 4));
  g.setAttribute('aData', new Float32BufferAttribute(packed.data, 4));
  const lines = new LineSegments(g, material);
  lines.frustumCulled = false;
  return lines;
}

const GLOW_VERT = /* glsl */`
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// 원반의 빛: 지수 원반 × 로그 나선팔(두 갈래 + 네 갈래) + 막대와 팽대부. 좌표는 원반 평면(중심이 원점, 단위는 uUnit).
const GLOW_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity, uLevel, uRoot, uTan, uPhase, uH, uEdge, uBulge;
uniform vec3 uBar;      // 긴 쪽 σ · 짧은 쪽 σ · 방위
uniform vec3 uShape;    // 두 갈래 팔의 몫 · 네 갈래 팔의 몫 · 팔 사이의 밝기
uniform vec3 uCore, uArm;
varying vec2 vP;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  float r = length(vP), th = atan(vP.y, vP.x);
  float psi = th - log(max(r, 0.02) / uRoot) / uTan - uPhase;
  float arms = uShape.x * pow(0.5 + 0.5 * cos(2.0 * psi), 3.0) + uShape.y * pow(0.5 + 0.5 * cos(4.0 * psi), 5.0);
  float lane = pow(0.5 + 0.5 * cos(2.0 * psi + 1.05), 6.0);          // 팔 안쪽의 먼지 띠
  float outside = smoothstep(uRoot * 0.72, uRoot * 1.18, r);          // 팔은 막대 끝에서 시작한다
  float disc = exp(-r / uH) * (1.0 - smoothstep(uEdge * 0.78, uEdge * 1.04, r));
  vec2 q = vec2(cos(uBar.z) * vP.x + sin(uBar.z) * vP.y, cos(uBar.z) * vP.y - sin(uBar.z) * vP.x);
  float bar = exp(-0.5 * (q.x * q.x / (uBar.x * uBar.x) + q.y * q.y / (uBar.y * uBar.y)));
  float bulge = exp(-0.5 * r * r / (uBulge * uBulge));
  vec3 col = uCore * (bulge * 0.5 + bar * 0.3 + disc * 0.2 * (1.0 - outside))
    + mix(uCore, uArm, 0.3 + 0.7 * arms) * disc * outside * (uShape.z + arms * (1.0 - 0.45 * lane)) * 1.6;
  col *= uLevel * uOpacity;
  col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 0.03, col.r + col.g + col.b); // 띠 무늬 방지 (빛이 있는 곳에만)
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;
// 원반 평면에 놓인 빛 면. frame = 모형 틀(galaxy.model.js 의 galaxyFrame 모양: origin · ea · eb · en · scale), half = 면의 반 변(모형 단위).
// shape: { root, tan, phase, h, edge, bulge, bar: [σ긴, σ짧은, 방위], arms: [두 갈래, 네 갈래, 팔 사이], core, arm } (길이는 모형 단위)
export function glowDisc(app, frame, half, shape, level = 1) {
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: {
      uOpacity: { value: 1 }, uLevel: { value: level }, uRoot: { value: shape.root }, uTan: { value: shape.tan }, uPhase: { value: shape.phase },
      uH: { value: shape.h }, uEdge: { value: shape.edge }, uBulge: { value: shape.bulge }, uBar: { value: shape.bar }, uShape: { value: shape.arms },
      uCore: { value: shape.core }, uArm: { value: shape.arm },
    },
  }), 1);
  const mesh = new Mesh(new PlaneGeometry(half * 2, half * 2), material);
  const { origin: o, ea, eb, en, scale: s } = frame;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(new Matrix4().set(
    ea[0] * s, eb[0] * s, en[0] * s, o[0],
    ea[1] * s, eb[1] * s, en[1] * s, o[1],
    ea[2] * s, eb[2] * s, en[2] * s, o[2],
    0, 0, 0, 1));
  mesh.frustumCulled = false;
  return mesh;
}
