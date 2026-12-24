// 배경: view.log 의 함수. 실내의 어둠 → 땅 가까이의 해질녘 하늘 → 고도가 오르며 나타나는 별 → 은하 밖의 깊은 우주.
// 보기 단위로 만든다(unitLog: null). 하늘은 화면 전체 사각형의 셰이더, 별은 카메라를 따라다니는 아주 먼 점들.
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, Mesh, PlaneGeometry, Points, ShaderMaterial } from 'three';
import { rng } from '../util/rng.js';
import { smoothstep } from '../util/ease.js';
import { GALAXY } from '../data/world.js';

const STAR_RADIUS = 4e5; // 다른 모든 것보다 멀리 (far = 1e7 안쪽)
const STARS = 5200, STARS_LOW = 2200, DEEP = 1500, DEEP_LOW = 700;

const SKY_VERT = /* glsl */`
uniform vec2 uTan;
varying vec3 vDir;
void main() {
  vec3 dirCam = vec3(position.x * uTan.x, position.y * uTan.y, -1.0);
  vDir = dirCam * mat3(viewMatrix); // 카메라 공간 → 세계 공간 (회전의 전치)
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
const SKY_FRAG = /* glsl */`
precision highp float;
uniform float uLog;
varying vec3 vDir;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y, up = max(h, 0.0), down = max(-h, 0.0);
  // 실내: 어두운 중성색, 아래로 갈수록 더 어둡게
  vec3 indoor = mix(vec3(0.034, 0.036, 0.048), vec3(0.015, 0.016, 0.023), smoothstep(-0.05, -0.85, h));
  // 해질녘: 지평선의 붉은 빛 + 보랏빛 띠 + 남색 하늘. 땅 쪽은 지평선에 가까울수록 빛이 번진다.
  vec3 zenith = vec3(0.020, 0.036, 0.086);
  vec3 band = vec3(0.150, 0.096, 0.205);
  vec3 glow = vec3(0.520, 0.250, 0.165);
  vec3 sky = zenith + band * exp(-up * 3.2) + glow * exp(-up * 10.0) * 0.75;
  vec3 ground = vec3(0.013, 0.016, 0.025) + (band * 0.50 + glow * 0.28) * exp(-down * 7.5);
  vec3 dusk = mix(ground, sky, smoothstep(-0.004, 0.004, h));
  vec3 space = vec3(0.004, 0.005, 0.011);
  float a = smoothstep(0.7, 1.7, uLog);   // 실내 → 해질녘
  float b = smoothstep(3.6, 6.4, uLog);   // 해질녘 → 우주
  vec3 col = mix(mix(indoor, dusk, a), space, b);
  // 높이 올라가면 지평선에 얇게 남는 대기의 푸른 빛
  col += vec3(0.09, 0.20, 0.40) * exp(-abs(h) * 18.0) * smoothstep(4.2, 5.4, uLog) * (1.0 - smoothstep(6.0, 7.2, uLog)) * 0.55;
  // 깊은 우주: 아주 옅은 푸른 기운
  col += vec3(0.004, 0.003, 0.010) * smoothstep(19.0, 23.0, uLog);
  col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0; // 띠 무늬 방지용 고정 잡음
  gl_FragColor = vec4(col, 1.0);
}`;
const STAR_VERT = /* glsl */`
attribute float aSize;
attribute vec4 aColor;
uniform float uDpr, uOpacity, uHorizon;
varying vec4 vColor;
void main() {
  vec3 dir = normalize(position);
  // 땅 가까이에서는 지평선 위의 별만 (uHorizon 1 → 0 으로 풀린다)
  float above = mix(1.0, smoothstep(-0.02, 0.12, dir.y), uHorizon);
  vColor = vec4(aColor.rgb, aColor.a * uOpacity * above);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr;
}`;
const STAR_FRAG = /* glsl */`
precision highp float;
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

function starField(count, seed, { band = 0, deep = false } = {}) {
  const rand = rng(seed);
  const pos = new Float32Array(count * 3), size = new Float32Array(count), color = new Float32Array(count * 4);
  const p = [0, 0, 0];
  // 은하수 띠의 축 = 은하 북극 (data/world.js): 은하 레이어의 원반과 같은 면에 놓인다
  const [ax, ay, az] = GALAXY.northDir;
  for (let i = 0; i < count; i++) {
    rand.sphere(p);
    if (rand() < band) { // 띠 쪽으로 눌러 모은다
      const k = p[0] * ax + p[1] * ay + p[2] * az, squeeze = 0.82 + rand() * 0.16;
      p[0] -= ax * k * squeeze; p[1] -= ay * k * squeeze; p[2] -= az * k * squeeze;
      const n = Math.hypot(p[0], p[1], p[2]) || 1; p[0] /= n; p[1] /= n; p[2] /= n;
    }
    pos[i * 3] = p[0] * STAR_RADIUS; pos[i * 3 + 1] = p[1] * STAR_RADIUS; pos[i * 3 + 2] = p[2] * STAR_RADIUS;
    const m = rand() ** (deep ? 3 : 5); // 대부분 어둡고 몇 개만 밝다
    size[i] = deep ? 1.4 + m * 3.2 + (rand() < 0.08 ? 2.5 : 0) : 1.1 + m * 3.4;
    const warm = rand();
    color[i * 4] = deep ? 0.75 + warm * 0.25 : 0.78 + warm * 0.22;
    color[i * 4 + 1] = deep ? 0.72 + rand() * 0.2 : 0.82 + rand() * 0.12;
    color[i * 4 + 2] = deep ? 0.7 + (1 - warm) * 0.3 : 0.8 + (1 - warm) * 0.2;
    color[i * 4 + 3] = deep ? 0.16 + m * 0.5 : 0.28 + m * 0.72;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aSize', new Float32BufferAttribute(size, 1));
  g.setAttribute('aColor', new Float32BufferAttribute(color, 4));
  return g;
}

export function createLayer(app) {
  const object = new Group();
  const skyMaterial = new ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: { uLog: { value: 0 }, uTan: { value: [1, 1] } }, depthTest: false, depthWrite: false });
  const sky = new Mesh(new PlaneGeometry(2, 2), skyMaterial);
  sky.frustumCulled = false; sky.renderOrder = -1000;
  const starMaterial = (seed) => new ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms: { uDpr: { value: 1 }, uOpacity: { value: 0 }, uHorizon: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, name: seed });
  const stars = new Points(starField(STARS, 'backdrop-stars', { band: 0.34 }), starMaterial('stars'));
  const deep = new Points(starField(DEEP, 'backdrop-deep', { deep: true }), starMaterial('deep'));
  for (const p of [stars, deep]) { p.frustumCulled = false; p.renderOrder = -900; }
  object.add(sky, stars, deep);

  return {
    id: 'backdrop',
    unitLog: null, // 보기 단위
    range: null,   // 언제나 보인다
    object,
    update(frame) {
      const log = frame.view.log, cam = frame.camera;
      const tan = Math.tan((cam.fov * Math.PI) / 360);
      skyMaterial.uniforms.uLog.value = log;
      skyMaterial.uniforms.uTan.value[0] = tan * cam.aspect; skyMaterial.uniforms.uTan.value[1] = tan;
      // 별: 고도가 오르며 나타나고(4.3→6.3), 은하 밖으로 나가면 먼 은하들과 같은 구간(18.6→20.6)에서 맞바꾼다: 둘의 합이 1 이라 중간에 하늘이 비지 않는다.
      const out = smoothstep(18.6, 20.6, log);
      const starOpacity = smoothstep(4.3, 6.3, log) * (1 - out);
      // 관측 가능한 우주의 공이 화면에 들어올 때(26.3)는 하나도 없어야 한다: 그 밖은 볼 수 없는 곳이다
      const deepOpacity = out * (1 - 0.55 * smoothstep(22.5, 25, log)) * (1 - smoothstep(25.3, 26.3, log));
      const low = frame.quality === 'low';
      stars.visible = starOpacity > 0.003; deep.visible = deepOpacity > 0.003;
      stars.position.copy(cam.position); deep.position.copy(cam.position);
      stars.geometry.setDrawRange(0, low ? STARS_LOW : STARS); deep.geometry.setDrawRange(0, low ? DEEP_LOW : DEEP);
      stars.material.uniforms.uOpacity.value = starOpacity * frame.opacity; deep.material.uniforms.uOpacity.value = deepOpacity * frame.opacity;
      stars.material.uniforms.uHorizon.value = 1 - smoothstep(6.2, 7.6, log); deep.material.uniforms.uHorizon.value = 0;
      stars.material.uniforms.uDpr.value = frame.dpr; deep.material.uniforms.uDpr.value = frame.dpr;
    },
    labels() { return null; },
    dispose() { sky.geometry.dispose(); skyMaterial.dispose(); for (const p of [stars, deep]) { p.geometry.dispose(); p.material.dispose(); } },
  };
}
