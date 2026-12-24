// 지구본. 지구 레이어와 달 레이어가 함께 쓴다: 두 레이어가 교차 페이드할 때 같은 그림이 겹치도록 한곳에서 만든다.
//   몸체  구 하나에 셰이더로 그린다: 육지 마스크(data/landmask.js)를 점 격자로, 낮과 밤, 해질녘 띠, 경위선, 가장자리의 대기 빛.
//   대기  가장자리 밖의 얇은 빛. 두께는 실제 높이(카르만 선, 100 km)이고 그 바깥 경계가 카르만 선이다.
//   불빛  밤 쪽에서만 켜지는 도시 불빛 점 (scene/earth.lights.js).
// 그룹 안의 좌표는 지구 고정 좌표(z = 북극)다. 그룹을 돌려 "우리 집"(app.home)을 구의 꼭대기 = 레이어 원점에 놓는다 (kit.geoToLocal 과 같은 회전).
// 태양은 data/world.js 의 SUN 방향(-X)에 있다: 집은 해가 지는 경계 위에 있고, 토큰 줄(+X)은 밤 쪽으로 뻗는다.
// 조명 객체는 없다. 재질은 모두 자기 셰이더이고 engine.layers.fade 에 등록한다.
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, Float32BufferAttribute, Group, LinearFilter, Matrix4, Mesh, Points,
  RedFormat, RepeatWrapping, ShaderMaterial, SphereGeometry, UnsignedByteType, Vector3, Vector4,
} from 'three';
import { clamp, smoothstep } from '../util/ease.js';
import { LANDMASK, landCells } from '../data/landmask.js';
import { EARTH, SUN } from '../data/world.js';
import { ecefToLocal } from './earth.math.js';
import { cityLights } from './earth.lights.js';

export const KARMAN = 1e5;        // 카르만 선의 높이 (m). source: FAI 의 정의, 해수면 위 100 km
const BODY = 0.999;               // 몸체는 조금 작게: 지표에 꼭 붙여 그리는 이웃 레이어(지방)의 점·선과 깊이가 다투지 않게
const MAX_LEVEL = 7.5;            // 점 격자를 육지 마스크(0.25°)의 두 배보다 잘게 쪼개지 않는다
const HALO = 0.16;                // 대기 빛을 그리는 껍질의 여유 (반경의 배수)
const D0 = Math.PI / 8;           // 점 격자 단계 0 의 간격 (셰이더의 D0 와 같아야 한다)
const SPACING = [2.4, 7.5];       // 점 간격의 범위 (CSS 픽셀): 지구가 작게 보이면 촘촘히, 크게 보이면 성기게

const BODY_VERT = /* glsl */`
varying vec3 vObj;
varying vec3 vWorld;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// 점 격자: 위도 줄은 간격 D0/2^k, 줄마다 경도 간격을 cos(위도)에 맞춰 2 의 거듭제곱으로 고른다. 단계가 올라가면 사이사이에 새 점이 자라난다
// (굵은 격자의 점은 가는 격자의 점이기도 하다 → 배율이 바뀌어도 점이 튀지 않는다).
const BODY_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMask;
uniform vec3 uSun, uCentre;
uniform vec3 uView;   // 점 격자의 단계, 점 → 고른 면, 경위선
uniform float uOpacity;
#define uLevel uView.x
#define uSolid uView.y
#define uGrid uView.z
varying vec3 vObj;
varying vec3 vWorld;
const float PI = 3.141592653589793;
const float D0 = 0.39269908169872414;
const float RHO = 0.30;
const float GRID = PI / 12.0;

float landAt(float lat, float lon) { return texture2D(uMask, vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI)).r; }
float grow(float f) { return smoothstep(0.4, 0.95, f); }
// 점 (pLat, pLon) 이 이 픽셀을 덮는 정도. area = 그 점이 맡은 넓이(각거리의 제곱)
float dotCover(float lat, float lon, float pLat, float pLon, float area, float aa) {
  float r = RHO * sqrt(area) * smoothstep(0.3, 0.7, landAt(pLat, pLon));
  float dl = lon - pLon;
  dl -= 2.0 * PI * floor(dl / (2.0 * PI) + 0.5);
  float d = length(vec2(lat - pLat, dl * cos(pLat)));
  return (1.0 - smoothstep(r - aa, r + aa, d)) * clamp(r / aa, 0.0, 1.0);
}
// 위도 rowLat 인 줄에서 가장 가까운 점들. span = 그 줄이 맡은 위도 폭
float rowCover(float lat, float lon, float rowLat, float span, float aa) {
  float c = max(cos(rowLat), 0.002);
  float lo = max(uLevel + log2(c), -3.0);
  float k = floor(lo), f = grow(lo - k);
  float dc = D0 * exp2(-k), df = dc * 0.5;
  float cov = dotCover(lat, lon, rowLat, floor(lon / dc + 0.5) * dc, span * dc * c * (1.0 - 0.5 * f), aa);
  float j = floor(lon / df + 0.5);
  return max(cov, mod(j, 2.0) * dotCover(lat, lon, rowLat, j * df, span * df * c * f, aa));
}
void main() {
  vec3 e = normalize(vObj);
  float lat = asin(clamp(e.z, -1.0, 1.0)), lon = atan(e.y, e.x);
  float fp = max(length(dFdx(e)), length(dFdy(e)));   // 기기 픽셀 하나가 덮는 각거리
  float k = floor(uLevel), f = grow(uLevel - k);
  float dc = D0 * exp2(-k), df = dc * 0.5, aa = fp * 0.75;
  float cov = rowCover(lat, lon, floor(lat / dc + 0.5) * dc, dc * (1.0 - 0.5 * f), aa);
  float i = floor(lat / df + 0.5);
  cov = max(cov, mod(i, 2.0) * rowCover(lat, lon, i * df, df * f, aa));
  float here = smoothstep(0.35, 0.65, landAt(lat, lon));
  // 점이 픽셀보다 잘아지는 곳(가장자리, 작게 보이는 지구)에서는 같은 밝기의 고른 색으로 바꾼다
  float fine = smoothstep(0.22, 0.5, fp / (dc * (1.0 - 0.5 * f)));
  float ink = mix(cov, here * 0.30, fine);

  float s = dot(e, uSun);
  float day = smoothstep(-0.10, 0.24, s);
  float dusk = exp(-s * s / 0.012);
  vec3 ocean = mix(vec3(0.010, 0.017, 0.036), vec3(0.030, 0.075, 0.150), day);
  vec3 soil = mix(vec3(0.030, 0.042, 0.062), vec3(0.085, 0.125, 0.175), day);
  vec3 dotColor = mix(vec3(0.22, 0.30, 0.42), vec3(0.66, 0.74, 0.84), day);
  dotColor = mix(dotColor, vec3(1.0, 0.62, 0.40), dusk * 0.28);
  vec3 col = mix(ocean, soil, here * mix(0.55, 1.0, uSolid));
  col = mix(col, dotColor, ink);
  col += vec3(1.0, 0.55, 0.30) * dusk * 0.018;

  // 경위선 (15° 마다), 적도는 조금 더 밝게. 선의 굵기는 좌표의 화면 미분으로 잰다: 비스듬히 보이는 곳에서도 한 픽셀이다.
  float gu = lat / GRID, wu = max(fwidth(gu), 1e-5);
  float gv = lon / GRID, wv = max(min(fwidth(gv), fwidth(fract(gv / 24.0 + 0.5) * 24.0)), 1e-5);   // 경도가 ±180° 에서 끊기는 자리를 피한다
  float grid = (1.0 - smoothstep(0.3 * wu, 0.8 * wu, abs(fract(gu + 0.5) - 0.5))) * (1.0 - smoothstep(0.12, 0.35, wu));
  grid = max(grid, (1.0 - smoothstep(0.3 * wv, 0.8 * wv, abs(fract(gv + 0.5) - 0.5))) * (1.0 - smoothstep(0.12, 0.35, wv)) * smoothstep(0.08, 0.3, cos(lat)));
  grid += (1.0 - smoothstep(0.3 * wu, 0.8 * wu, abs(gu))) * 0.5;
  col += vec3(0.050, 0.085, 0.150) * grid * uGrid * mix(0.6, 1.0, day);

  // 가장자리의 대기 빛
  vec3 nw = normalize(vWorld - uCentre), v = normalize(cameraPosition - vWorld);
  float rim = pow(1.0 - max(dot(nw, v), 0.0), 3.2);
  col += vec3(0.20, 0.50, 1.0) * rim * mix(0.10, 0.62, smoothstep(-0.45, 0.35, s));
  gl_FragColor = vec4(col, uOpacity);
}`;

const HALO_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// 시선이 지구 중심에서 가장 가까워지는 거리(충돌 매개변수)만으로 빛의 세기를 정한다: 어느 쪽에서 보아도 가장자리에 고르게 붙는다.
const HALO_FRAG = /* glsl */`
precision highp float;
uniform vec3 uCentre, uSun;
uniform vec3 uShell;   // 지구의 반지름, 카르만 선의 높이, 선의 세기
uniform float uOpacity;
#define uRadius uShell.x
#define uKarman uShell.y
#define uLine uShell.z
varying vec3 vWorld;
void main() {
  vec3 rd = normalize(vWorld - cameraPosition), oc = uCentre - cameraPosition;
  vec3 q = cameraPosition + rd * max(dot(oc, rd), 0.0) - uCentre;   // 시선이 지구 중심에 가장 가까워지는 점 (카메라 뒤쪽은 치지 않는다)
  float b = length(q), alt = max(b - uRadius, 0.0), px = fwidth(b);
  float glow = exp(-alt / max(uKarman * 0.3, px * 1.3));
  float bloom = exp(-alt / (uRadius * 0.05)) * 0.17;
  float line = (1.0 - smoothstep(px * 0.5, px * 1.5, abs(alt - uKarman))) * uLine;
  float lit = mix(0.24, 1.0, smoothstep(-0.55, 0.35, dot(q / b, uSun)));
  vec3 col = mix(vec3(0.20, 0.48, 1.0), vec3(0.56, 0.82, 1.0), glow);
  float a = ((glow * 0.8 + bloom) * lit + line * 0.30) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, a);
}`;

const LIGHT_VERT = /* glsl */`
attribute vec4 aSeed;   // 크기, 밝기, 깜박임 위상, 깜박임 빠르기
uniform vec3 uSun;
uniform vec4 uPoint;   // 화소 비율, 점의 크기, 밝기, 시간
uniform float uOpacity;
#define uDpr uPoint.x
#define uSize uPoint.y
#define uGain uPoint.z
#define uTime uPoint.w
varying float vAlpha;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(position), nw = normalize(mat3(modelMatrix) * position);
  float night = 1.0 - smoothstep(-0.14, 0.06, dot(n, uSun));
  float facing = smoothstep(0.0, 0.3, dot(nw, normalize(cameraPosition - w.xyz)));    // 지구 뒤쪽의 불빛은 그리지 않는다. 가장자리에서는 점이 겹치므로 어둡게
  float twinkle = 1.0 + 0.22 * sin(uTime * (0.6 + aSeed.w * 1.5) + aSeed.z * 6.2832);
  vAlpha = night * facing * aSeed.y * twinkle * uGain * uOpacity;
  gl_Position = projectionMatrix * viewMatrix * w;
  gl_PointSize = max(aSeed.x * uSize, 1.5) * uDpr;
}`;
const LIGHT_FRAG = /* glsl */`
precision highp float;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = ((1.0 - smoothstep(0.25, 0.6, d)) * 0.75 + exp(-d * d * 3.5) * 0.45) * (1.0 - smoothstep(0.8, 1.0, d)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(1.0, 0.74, 0.42, a);
}`;

// 육지 마스크 → 텍스처 (0 또는 255 를 한 번 번지게 해서, 점의 크기가 해안에서 부드럽게 줄어들게 한다)
function maskTexture() {
  const { width: W, height: H } = LANDMASK, cells = landCells();
  const tmp = new Uint8Array(W * H), data = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) for (let c = 0, o = r * W; c < W; c++) tmp[o + c] = (cells[o + (c + W - 1) % W] + 2 * cells[o + c] + cells[o + (c + 1) % W]) * 63.75;
  for (let r = 0; r < H; r++) { const a = Math.max(r - 1, 0) * W, b = r * W, d = Math.min(r + 1, H - 1) * W; for (let c = 0; c < W; c++) data[b + c] = (tmp[a + c] + 2 * tmp[b + c] + tmp[d + c]) / 4; }
  const texture = new DataTexture(data, W, H, RedFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping; texture.magFilter = LinearFilter; texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// 표식 점: 점마다 크기(CSS 픽셀)와 색, 모양(0 = 빛나는 점, 1 = 가는 고리)을 준다. 지구와 달 레이어가 함께 쓴다.
const MARK_VERT = /* glsl */`
attribute vec2 aMark;   // 크기, 모양
attribute vec4 aColor;
uniform float uDpr;
varying vec4 vColor;
varying vec2 vMark;
void main() {
  vColor = aColor; vMark = vec2(aMark.x * uDpr, aMark.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aMark.x * uDpr;
}`;
const MARK_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
varying vec4 vColor;
varying vec2 vMark;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, px = 2.0 / vMark.x;   // px = 기기 픽셀 하나 (점 좌표에서)
  float dotShape = (1.0 - smoothstep(0.30, 0.30 + px * 1.5, d)) + exp(-d * d * 6.0) * 0.5 * (1.0 - smoothstep(0.8, 1.0, d));
  float ring = 1.0 - smoothstep(px * 0.6, px * 1.8, abs(d - (1.0 - px * 2.5)));
  float a = mix(dotShape, ring, step(0.5, vMark.y)) * vColor.a * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;
// count 개의 표식을 담는 점 객체. 돌려준 배열(position · mark · color)을 고치고 touch() 를 부른다.
export function createMarkers(app, count) {
  const position = new Float32Array(count * 3), mark = new Float32Array(count * 2), color = new Float32Array(count * 4);
  const geometry = new BufferGeometry();
  // BufferAttribute 는 배열을 베끼지 않는다 (Float32BufferAttribute 는 베낀다)
  const pa = new BufferAttribute(position, 3).setUsage(DynamicDrawUsage), ma = new BufferAttribute(mark, 2).setUsage(DynamicDrawUsage), ca = new BufferAttribute(color, 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', pa); geometry.setAttribute('aMark', ma); geometry.setAttribute('aColor', ca);
  const material = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uDpr: { value: 1 }, uOpacity: { value: 1 } },
  }), 1);
  const object = new Points(geometry, material);
  object.frustumCulled = false; object.renderOrder = 20;
  return {
    object, position, mark, color, material,
    // i 번째 표식을 채운다. rgb = [r, g, b] (0..1)
    set(i, x, y, z, size, shape, rgb, alpha) {
      position[i * 3] = x; position[i * 3 + 1] = y; position[i * 3 + 2] = z;
      mark[i * 2] = size; mark[i * 2 + 1] = shape;
      color[i * 4] = rgb[0]; color[i * 4 + 1] = rgb[1]; color[i * 4 + 2] = rgb[2]; color[i * 4 + 3] = alpha;
    },
    // 고친 배열을 다시 올린다. dpr 을 주면 점 크기의 화소 비율도 맞춘다 (바뀔 때만 쓴다: 실수를 넣을 때마다 실수 상자가 생긴다)
    touch(dpr) {
      const u = material.uniforms.uDpr;
      if (dpr !== undefined && u.value !== dpr) u.value = dpr;
      pa.needsUpdate = true; ma.needsUpdate = true; ca.needsUpdate = true;
    },
  };
}

// 지구본을 만든다. 돌려주는 group 은 레이어의 object 바로 아래에 붙인다 (그 배율을 읽는다).
//   radius    레이어 단위의 지구 반경
//   segments  구의 가로 분할 수 (크게 보이는 레이어일수록 많이)
//   lights    불빛 점의 수
//   shrink    몸체 반경의 배수. 두 레이어의 지구본이 겹쳐 보이는 구간에서 깊이가 다투지 않도록 서로 다르게 준다
//   order     몸체의 renderOrder (대기 · 불빛은 +1 · +2). 더 작은 쪽(안쪽) 지구본을 먼저 그려야 교차 페이드 중에 비쳐 보이지 않는다
//   twinkle   불빛이 깜박이는가 (깜박이면 레이어가 animated 여야 한다)
export function createGlobe(app, { radius, segments = 96, lights = 6000, shrink = BODY, order = -30, twinkle = true }) {
  const fade = (material) => app.engine.layers.fade(material, 1);
  const group = new Group();
  group.position.set(0, -radius, 0);
  const sunLocal = new Vector3(SUN.position[0], SUN.position[1], SUN.position[2]).normalize();
  const sunEarth = new Vector3(), centre = new Vector3(), matrix = new Matrix4(), rows = new Array(9);

  const bodyMat = fade(new ShaderMaterial({
    vertexShader: BODY_VERT, fragmentShader: BODY_FRAG, transparent: true, depthWrite: true,
    uniforms: { uMask: { value: maskTexture() }, uSun: { value: sunEarth }, uCentre: { value: centre }, uView: { value: new Vector3(4, 0, 1) }, uOpacity: { value: 1 } },
  }));
  const body = new Mesh(new SphereGeometry(radius * shrink, segments, Math.round(segments * 0.6)), bodyMat);
  body.renderOrder = order;

  const haloMat = fade(new ShaderMaterial({
    vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, side: BackSide, blending: AdditiveBlending,
    uniforms: { uCentre: { value: centre }, uSun: { value: sunLocal }, uShell: { value: new Vector3(1, 0.01, 0) }, uOpacity: { value: 1 } },
  }));
  const halo = new Mesh(new SphereGeometry(radius * (1 + HALO), 64, 32), haloMat);
  halo.renderOrder = order + 1;

  const lit = cityLights(lights);
  const lightGeo = new BufferGeometry();
  {
    const pos = new Float32Array(lit.count * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = lit.positions[i] * radius;
    lightGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    lightGeo.setAttribute('aSeed', new Float32BufferAttribute(lit.seeds, 4));
  }
  const lightMat = fade(new ShaderMaterial({
    vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uSun: { value: sunEarth }, uPoint: { value: new Vector4(1, 1, 1, 0) }, uOpacity: { value: 1 } },
  }));
  const lightPoints = new Points(lightGeo, lightMat);
  lightPoints.frustumCulled = false; lightPoints.renderOrder = order + 2;
  group.add(body, halo, lightPoints);

  const globe = {
    group, radius,
    rows,              // 지구 고정 좌표 → 레이어 좌표의 회전 (행 우선 9칸). orient 가 채운다
    screenRadius: 0,   // 화면에 보이는 반지름 (CSS 픽셀). update 가 채운다
    // "우리 집"을 구의 꼭대기로 돌린다. 언어가 바뀌어 집이 바뀌면(시간대를 모를 때) 다시 부른다.
    orient(home) {
      const m = ecefToLocal(home, rows);
      matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
      group.quaternion.setFromRotationMatrix(matrix);
      // 태양 방향을 지구 고정 좌표로 (회전의 전치)
      sunEarth.set(m[0] * sunLocal.x + m[3] * sunLocal.y + m[6] * sunLocal.z, m[1] * sunLocal.x + m[4] * sunLocal.y + m[7] * sunLocal.z, m[2] * sunLocal.x + m[5] * sunLocal.y + m[8] * sunLocal.z);
    },
    // 레이어 좌표의 점 p = [x, y, z] 가 지금 카메라에서 지구에 가려지는가.
    // (실수를 인자로 넘기면 부를 때마다 실수 상자가 생긴다: 점은 배열로 받고 배율은 레이어의 object 에서 읽는다)
    hides(frame, p) {
      const c = frame.camera.position, scale = group.parent.scale.x, world = radius * scale * shrink;
      const dx = p[0] * scale - c.x, dy = p[1] * scale - c.y, dz = p[2] * scale - c.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const lx = -c.x, ly = -radius * scale - c.y, lz = -c.z;
      const along = (lx * dx + ly * dy + lz * dz) / len;
      if (along <= 0) return false;
      const off2 = lx * lx + ly * ly + lz * lz - along * along;
      return off2 < world * world && along - Math.sqrt(world * world - off2) < len;
    },
    // 화면에서 지구의 바로 아래쪽 가장자리에서 gap 픽셀(CSS, 정수) 더 내려간 곳 (레이어 좌표). update 뒤에 부른다.
    // 라벨을 지구본 위가 아니라 그 밑에 붙이는 데 쓴다: 라벨의 기준점 표시가 지구를 가리지 않는다.
    below(frame, out, gap = 0) {
      const e = frame.camera.matrixWorld.elements, k = radius * 1.03 * (1 + gap / Math.max(globe.screenRadius, 1e-6));   // e[4..6] = 카메라의 위쪽 방향
      out[0] = -e[4] * k; out[1] = -radius - e[5] * k; out[2] = -e[6] * k;
      return out;
    },
    // 프레임마다 부른다: 객체를 만들지 않는다. 배율(레이어 단위 → 보기 단위)은 레이어의 object 에서 읽는다.
    update(frame) {
      const cam = frame.camera, world = radius * group.parent.scale.x;
      centre.set(0, -world, 0);
      const dist = cam.position.distanceTo(centre);
      const pixel = (2 * Math.tan((cam.fov * Math.PI) / 360)) / frame.size.h;   // 거리 1 에서 CSS 픽셀 하나의 크기
      const horizon = Math.sqrt(Math.max(dist * dist - world * world, 1e-12));   // 카메라에서 지구의 가장자리까지
      const rpx = world / (pixel * horizon);
      globe.screenRadius = rpx;
      const spacing = clamp(rpx / 40, SPACING[0], SPACING[1]);
      // 숫자 유니폼은 벡터에 담아 고친다: { value: 숫자 } 에 실수를 넣으면 프레임마다 실수 상자가 하나씩 생긴다
      const karman = (KARMAN / EARTH.radius) * world;
      bodyMat.uniforms.uView.value.set(clamp(Math.log2((D0 * world) / (spacing * pixel * Math.min(cam.position.length(), horizon))), 0, MAX_LEVEL), 1 - smoothstep(26, 70, rpx), smoothstep(40, 140, rpx));
      // 카르만 선은 지표에서 몇 픽셀 이상 떨어져 보일 때만 긋는다
      haloMat.uniforms.uShell.value.set(world * shrink, karman + world * (1 - shrink), smoothstep(4, 9, karman / (pixel * horizon)));
      // 작게 보일수록 불빛이 겹치므로 어둡게
      lightMat.uniforms.uPoint.value.set(frame.dpr, clamp(Math.sqrt(rpx / 60), 1, 4.2), clamp((rpx / 170) ** 1.4, 0.035, 1), twinkle && !app.reducedMotion ? frame.time : 0);
    },
  };
  globe.orient(app.home);
  return globe;
}
