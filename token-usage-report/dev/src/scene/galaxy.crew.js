// 승무원자리: 토큰 보이저를 함께 만든 사람들의 별자리 (MISSIONS.md 의 "승무원", 명단은 data/crew.json). 은하 레이어가 부른다.
//   자리   명단의 차례만으로 정한다(crewSky): 뒤에 누가 더 와도 앞사람의 별은 움직이지 않는다. 새 별은 앞선 별 가운데 가장 가까운 것과 이어진다.
//   때     탐색 모드에서 태양 둘레를 볼 때(19.2 ~ 19.9)만, 태양의 왼쪽 위 빈 하늘에(세로 화면에서는 위쪽 가운데에). 이름의 우선순위는 이 레이어의 다른 라벨보다 낮다: 겹치면 이쪽이 물러난다.
//          스토리 · 영상 · 고정 화면(freeze) · 패널이 열린 동안에는 그리지 않는다.
// createCrew(app) → { object, labels, update(frame), refresh(), find(github) }
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Group, Points, ShaderMaterial } from 'three';
import CREW from '../data/crew.json' with { type: 'json' };
import { clamp, rangeFade } from '../util/ease.js';
import { rng } from '../util/rng.js';
import { lineMaterial, segments } from './kit.js';

export const CREW_LOG = 19.5;                    // "내 별 보러 가기" 가 가는 배율. 별자리는 이 배율의 시점에 맞춰 세워져 있다
const RANGE = [19.2, 19.36, 19.7, 19.88], NAMES = 40; // NAMES: 이름을 붙이는 별의 수 (레이어 하나가 낼 수 있는 라벨은 64개)
const VIEW = 10 ** (CREW_LOG - 20), YAW = 0.51, PITCH = 0.55; // 은하 레이어의 단위로 본 그 배율의 반경과, 그때의 카메라 방향 (galaxy.js 의 poses)
const CENTRE = [-0.74, 0.54], TALL = [-0.18, 1.14], GOLDEN = Math.PI * (3 - Math.sqrt(5));

// 별 n 개의 자리(보기 단위, 화면을 마주 본 평면의 x · y 와 얕은 깊이 z)와 이을 앞 별의 번호
export function crewSky(n) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const rand = rng(`crew:${i}`), r = 0.115 * Math.sqrt(i) * (1 + 0.12 * (rand() - 0.5)), a = -0.5 + i * GOLDEN + (0.7 / Math.sqrt(i + 2)) * (rand() - 0.5);
    const s = { x: 1.35 * r * Math.cos(a), y: 0.8 * r * Math.sin(a), z: 0.16 * (rand() - 0.5), size: 0.75 + 0.5 * rand(), link: -1 };
    let near = Infinity;
    for (let j = 0; j < i; j++) { const d = Math.hypot(list[j].x - s.x, list[j].y - s.y); if (d < near) { near = d; s.link = j; } }
    list.push(s);
  }
  return list;
}

const VERT = /* glsl */`
attribute float aSize;
uniform float uSize, uTime, uTwinkle;
varying float vLight;
void main() {
  vLight = 1.0 + uTwinkle * sin(uTime * (0.7 + aSize) + aSize * 47.0);
  gl_PointSize = aSize * uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// 가운데의 밝은 점과 네 갈래 빛살
const FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
varying float vLight;
void main() {
  vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
  float d = length(q);
  if (d > 1.0) discard;
  float core = exp(-d * d * 60.0), halo = exp(-d * d * 9.0) * 0.26;
  float rays = (exp(-q.y * 26.0) * (1.0 - q.x) + exp(-q.x * 26.0) * (1.0 - q.y)) * (1.0 - d) * 0.85;
  float a = min(1.0, core + halo + rays) * uOpacity * vLight;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core), a);
}`;

export function createCrew(app) {
  const object = new Group(), sky = crewSky(CREW.length);
  const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
  // 화면의 오른쪽 · 위 · 앞으로 x · y · z 만큼 간 점 (은하 레이어의 좌표)
  const place = (x, y, z = 0) => [
    VIEW * (x * cy - y * sp * sy + z * cp * sy), VIEW * (y * cp + z * sp), VIEW * (-x * sy - y * sp * cy + z * cp * cy)];
  const at = sky.map((s) => place(CENTRE[0] + s.x, CENTRE[1] + s.y, s.z));

  const starMat = app.engine.layers.fade(new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uSize: { value: 1 }, uTime: { value: 0 }, uTwinkle: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: new Color('#9fe6ff') } },
  }), 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at.flat(), 3));
  g.setAttribute('aSize', new Float32BufferAttribute(sky.map((s) => s.size), 1));
  const stars = new Points(g, starMat);
  stars.frustumCulled = false; stars.renderOrder = 6;
  object.add(stars);
  const lineMat = lineMaterial(app, '#8fd8ff', 0.5, { additive: true }), pairs = [];
  // 선은 별에 닿기 전에 멈춘다: 성도처럼
  sky.forEach((s, i) => { if (s.link >= 0) { const a = at[i], b = at[s.link]; for (const k of [0.14, 0.86]) pairs.push(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k); } });
  if (pairs.length) { const lines = segments(pairs, lineMat); lines.renderOrder = 5; object.add(lines); }

  // 이름표: 별마다 하나, 그리고 별자리의 이름(맨 아래 별의 조금 아래)
  const low = sky.reduce((min, s) => Math.min(min, s.y), 0);
  const title = { id: 'galaxy:crew', pos: place(CENTRE[0], CENTRE[1] + low - 0.055), text: '', kind: 'place', priority: 31, opacity: 0, anchor: 'bottom', mark: false, fact: { key: 'missions.crew.count', vars: { count: CREW.length, n: '' }, lines: [], foot: '' } };
  const people = CREW.map((c, i) => ({ id: `galaxy:crew:${c.github.toLowerCase()}`, pos: at[i], text: c.github, kind: 'place', priority: 30 - Math.min(20, i * 0.1), opacity: 0, anchor: 'right', mark: false,
    fact: { key: 'missions.crew.fact', vars: { what: c.for }, title: c.github, kicker: '', foot: '' } }));
  const labels = [title, ...people.slice(0, NAMES)];
  // 세로 화면이 되거나 돌아올 때만 별자리를 통째로 옮긴다
  const shift = place(TALL[0] - CENTRE[0], TALL[1] - CENTRE[1]);
  let tall = false;
  function stand(now) {
    if (now === tall) return;
    tall = now;
    const k = tall ? 1 : -1;
    if (tall) object.position.set(shift[0], shift[1], shift[2]); else object.position.set(0, 0, 0);
    title.pos[0] += k * shift[0]; title.pos[1] += k * shift[1]; title.pos[2] += k * shift[2];
    for (const p of people) { p.pos[0] += k * shift[0]; p.pos[1] += k * shift[1]; p.pos[2] += k * shift[2]; }
  }

  return {
    object, labels,
    find: (github) => people[CREW.findIndex((c) => c.github === github)] ?? null,
    // 언어가 바뀌면 글자만 새로
    refresh() {
      const { t, fmt } = app, foot = t('missions.crew.foot');
      title.text = t('missions.crew.title'); title.fact.vars.n = fmt.full(CREW.length); title.fact.foot = foot;
      title.fact.lines = CREW.length === 1 ? [t('missions.crew.alone')] : [];
      for (const p of people) { p.fact.kicker = title.text; p.fact.foot = foot; }
    },
    update(frame) {
      const on = frame.mode === 'explore' && !app.frozen && !app.engine.fixedSize && !app.ui.panelOpen() ? rangeFade(RANGE, frame.view.log) : 0;
      object.visible = on > 0.01;
      for (let i = 0; i < labels.length; i++) labels[i].opacity = on;
      stand(frame.size.w < frame.size.h * 0.8);
      if (!object.visible) return;
      const u = starMat.uniforms;
      starMat.userData.fadeBase = on; lineMat.userData.fadeBase = 0.5 * on;
      u.uSize.value = 34 * frame.dpr * (tall ? 0.8 : 1) * clamp(VIEW / frame.view.radius, 0.45, 1.25); u.uTime.value = frame.time; u.uTwinkle.value = app.reducedMotion || frame.quality === 'low' ? 0 : 0.16;
    },
  };
}
