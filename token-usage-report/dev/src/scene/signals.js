// 다른 사람들의 신호 (SHARE.md §6). /signals 페이지에만 있다.
// 신호는 저마다의 거리(토큰 × 1cm)에서 빛나는 점이고, 거리 고리와 같은 평면(XZ)에 놓인다: 레이더 화면처럼,
// 어느 고리 바깥에 있는지가 곧 얼마나 멀리 닿았는지다. 방향에는 뜻이 없다(web/signals.calc.js 의 directionOf).
//   그리기   점 300개를 한 번에(Points). 자리 · 밝기 · 물결은 셰이더가 배율과 시간에서 셈한다: 프레임마다 버퍼를 올리지 않는다.
//   이름표   화면 크기에 맞는 수만, 언제나 같은 차례(rank)로 고른다: 배율이 바뀌어도 이름표가 이리저리 옮겨 다니지 않는다.
//   고르기   이름표가 없는 점도 누를 수 있다: engine.labels.addPicker. 고른 신호(버스 'explore:focus')는 이름표와 거리 고리가 켜진다.
// 목록은 app.signals.list 에서 온다 (web/signals.js 가 채우고 버스 'signals' 로 알린다).
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, Points, ShaderMaterial, Vector3 } from 'three';
import { circleXZ, lineMaterial } from './kit.js';
import { THEME, hexToRgb } from '../util/color.js';
import { publicModelName } from '../util/names.js';
import { smoothstep } from '../util/ease.js';
import { MAX_SIGNALS, firstBeyond } from '../web/signals.calc.js';

// 보기 반경에 견준 거리 r 에 따른 페이드: 가운데로 몰려 한 점이 되기 전에 거두고, 화면 밖으로 멀리 나가면 거둔다
const R_IN0 = 0.03, R_IN1 = 0.13, R_OUT0 = 1.7, R_OUT1 = 2.8;
const NAME_IN0 = 0.13, NAME_IN1 = 0.24, NAME_OUT0 = 1.15, NAME_OUT1 = 1.5; // 이름표는 고리들이 읽히는 띠에서만
const PERIOD = 7;          // 물결 하나의 주기 (초). HOUR 를 나누어떨어지게 한다
const HOUR = 4200;         // 시간을 접는 길이: 셰이더의 float 가 뭉개지지 않게
const RIPPLES = 30;        // 한꺼번에 물결을 내는 신호의 수: 많을수록 조용해야 한다
const SPRITE = 62;         // 점 하나의 칸 (CSS 픽셀): 물결의 끝까지
const PICK = 10;           // 점을 고를 수 있는 반경 (CSS 픽셀, 손가락이면 pad 가 더해진다)
const fadeOf = (r) => smoothstep(R_IN0, R_IN1, r) * (1 - smoothstep(R_OUT0, R_OUT1, r));

const VERT = /* glsl */`
attribute vec4 aSignal;   // 방향, log10(미터)
attribute vec2 aPlace;    // 번호(-1 = 원점의 빛), 차례(0..1)
uniform float uLog, uTime, uDpr, uShare, uCore, uSize;
uniform vec2 uHot;        // 고른 신호 · 마우스 아래의 신호
varying float vFade, vWave, vHot, vPx;
void main() {
  float r = exp2((aSignal.w - uLog) * 3.321928095), core = step(aPlace.x, -0.5);
  vFade = mix(smoothstep(${R_IN0.toFixed(3)}, ${R_IN1.toFixed(3)}, r) * (1.0 - smoothstep(${R_OUT0.toFixed(3)}, ${R_OUT1.toFixed(3)}, r)), uCore, core);
  vHot = max(1.0 - step(0.5, abs(aPlace.x - uHot.x)), 0.6 * (1.0 - step(0.5, abs(aPlace.x - uHot.y)))) * (1.0 - core);
  // 물결: 저마다 다른 때에 시작해 주기의 앞쪽 절반 동안 번진다. 음수면 쉬는 중
  float t = fract(uTime / ${PERIOD.toFixed(1)} + aPlace.y * 7.13) * 2.0;
  vWave = uTime < 0.0 || core > 0.5 || (aPlace.y > uShare && vHot < 0.5) || t > 1.0 ? -1.0 : t;
  float size = mix(mix(0.5, 1.0, smoothstep(0.06, 0.5, r)) * mix(uSize, 1.0, vHot), 1.0, core) * (1.0 + 0.3 * vHot);
  vPx = ${SPRITE.toFixed(1)};
  gl_PointSize = ${SPRITE.toFixed(1)} * size * uDpr;
  gl_Position = vFade > 0.003 ? projectionMatrix * viewMatrix * vec4(aSignal.xyz * r * (1.0 - core), 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
uniform vec3 uColor;
varying float vFade, vWave, vHot, vPx;
void main() {
  float d = length(gl_PointCoord - 0.5) * vPx;             // 가운데에서 CSS 픽셀
  float core = 1.0 - smoothstep(1.7, 2.9, d);
  float glow = exp(-d * d / 46.0) * 0.55 + exp(-d * d / 240.0) * 0.12;
  float ring = exp(-pow((d - 7.5) / 0.75, 2.0)) * (0.34 + 0.6 * vHot);   // 별과 구별되는 표지: 점을 두른 가는 고리
  float wave = 0.0;
  if (vWave >= 0.0) { float w = d - (7.5 + vWave * 21.0); wave = exp(-w * w / 1.3) * pow(1.0 - vWave, 1.6) * smoothstep(0.0, 0.08, vWave) * 0.62; }
  float a = (core + glow + ring + wave) * vFade * uOpacity * (1.0 - smoothstep(vPx * 0.46, vPx * 0.5, d));
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.8), min(a, 1.0));
}`;

export function createLayer(app) {
  if (app.web?.kind !== 'signals') return null;
  const { engine, t, fmt } = app;
  const object = new Group();

  // 맨 앞의 한 점은 신호가 아니라 원점의 빛이다: 멀리 물러나 신호들이 한 점으로 모였을 때 "모두 저 안에 있다" 를 보인다
  const geo = new BufferGeometry(), signalAt = new BufferAttribute(new Float32Array((MAX_SIGNALS + 1) * 4), 4), placeAt = new BufferAttribute(new Float32Array((MAX_SIGNALS + 1) * 2).fill(-1), 2);
  geo.setAttribute('position', new BufferAttribute(new Float32Array((MAX_SIGNALS + 1) * 3), 3)); // 쓰지 않는다 (three 가 점의 수를 이것으로 센다)
  geo.setAttribute('aSignal', signalAt); geo.setAttribute('aPlace', placeAt);
  geo.setDrawRange(0, 0);
  const mat = engine.layers.fade(new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: { uLog: { value: 0 }, uTime: { value: 0 }, uDpr: { value: 1 }, uShare: { value: 1 }, uSize: { value: 1 }, uCore: { value: 0 }, uHot: { value: [-9, -9] }, uColor: { value: hexToRgb(THEME.signal) }, uOpacity: { value: 1 } },
  }));
  const dots = new Points(geo, mat); dots.frustumCulled = false; dots.renderOrder = 90;
  const ring = circleXZ(1, lineMaterial(app, THEME.signal, 0.5, { additive: true }), { segments: 256 }); // 고른 신호의 거리
  ring.material.depthTest = false; ring.renderOrder = 89; ring.visible = false;
  object.add(ring, dots);

  // ── 이름표 (객체를 재사용한다)
  let list = [], labels = [], from = 0, to = 0; // from … to: 지금 그려지는 구간
  const out = [], hot = mat.uniforms.uHot.value;
  function refreshTexts() {
    for (const L of labels) {
      const s = L.signal, distance = fmt.distance(s.m, { digits: 2 });
      L.text = t('signals.name', { count: fmt.count(s.tokens), tokens: fmt.compact(s.tokens) }); L.sub = distance;
      const f = L.fact;
      f.vars.distance = fmt.distance(s.m, { digits: 2, long: true }); f.kicker = t('signals.kind'); f.foot = t('signals.note');
      f.lines = s.models.length ? [t('signals.models', { models: fmt.list(s.models.map((n) => (n === 'other' ? t('rank.other.model') : publicModelName(n)))) })] : [];
    }
  }
  function rebuild() {
    list = app.signals?.list ?? []; from = to = 0;
    labels = list.map((signal) => ({ id: signal.id, pos: [0, 0, 0], text: '', sub: '', kind: 'signal', priority: 0, opacity: 0, anchor: 'right', mark: false, signal, fact: { key: 'signals.fact', vars: { distance: '' }, go: 'signals.go', kicker: '', lines: [], foot: '' } }));
    list.forEach((s, i) => { signalAt.setXYZW(i + 1, ...s.dir, s.log); placeAt.setXY(i + 1, i, s.rank); });
    signalAt.needsUpdate = placeAt.needsUpdate = true;
    geo.setDrawRange(0, list.length ? list.length + 1 : 0);
    hot[0] = hot[1] = -9;
    refreshTexts(); engine.requestRender();
  }
  const offs = [
    app.bus.on('signals', rebuild),
    app.bus.on('lang', refreshTexts),
    app.bus.on('explore:focus', ({ chosen, hover }) => { hot[0] = labels.findIndex((L) => L.id === chosen); hot[1] = labels.findIndex((L) => L.id === hover); if (hot[0] < 0) hot[0] = -9; if (hot[1] < 0) hot[1] = -9; engine.requestRender(); }),
  ];

  // ── 고르기: 화면의 점 (x, y) 에서 가장 가까운 신호. 마지막에 그린 프레임의 카메라로 본다.
  const v = new Vector3();
  function pick(x, y, pad) {
    const cam = engine.camera, { w, h } = engine.size, reach = PICK + pad;
    let best = -1, gap = reach * reach, bx = 0, by = 0;
    for (let i = from; i < to; i++) {
      const p = labels[i].pos;
      if (fadeOf(v.fromArray(p).length()) < 0.3) continue;
      v.project(cam);
      if (v.z > 1) continue;
      const px = (v.x * 0.5 + 0.5) * w, py = (0.5 - v.y * 0.5) * h, d = (px - x) ** 2 + (py - y) ** 2;
      if (d < gap) { gap = d; best = i; bx = px; by = py; }
    }
    return best < 0 ? null : { label: labels[best], layerId: 'signals', rect: { x: bx - 11, y: by - 11, w: 22, h: 22 }, point: { x: bx, y: by } };
  }
  engine.labels.addPicker('signals', pick);

  return {
    id: 'signals',
    unitLog: null, range: null, // 자기 거리에서 저마다 나타나고 사라진다
    object,
    labelOf: (id) => labels.find((L) => L.id === id) ?? null,
    animated: () => !app.reducedMotion && to > from,
    update(frame) {
      const log = frame.view.log, u = mat.uniforms, cam = frame.camera.matrixWorld.elements;
      for (let i = from; i < to && i < labels.length; i++) labels[i].opacity = 0;
      from = firstBeyond(list, log + Math.log10(R_IN0)); to = firstBeyond(list, log + Math.log10(R_OUT1));
      const crowd = Math.max(1, firstBeyond(list, log + Math.log10(NAME_OUT1)) - firstBeyond(list, log + Math.log10(NAME_IN0)));
      // 이름표의 수는 화면 넓이에 맞춘다: 전화기 6개쯤, 넓은 화면 20개까지
      const area = (frame.size.w * frame.size.h) / 1e6, share = Math.min(20, Math.max(6, area * 18)) / crowd;
      let core = from; // 한 점으로 모인 신호의 수
      for (let i = from; i < to; i++) {
        const s = list[i], L = labels[i], r = 10 ** (s.log - log), chosen = i === hot[0];
        core += 1 - smoothstep(R_IN0, R_IN1, r);
        L.pos[0] = s.dir[0] * r; L.pos[1] = s.dir[1] * r; L.pos[2] = s.dir[2] * r;
        L.opacity = chosen ? fadeOf(r) : smoothstep(NAME_IN0, NAME_IN1, r) * (1 - smoothstep(NAME_OUT0, NAME_OUT1, r)) * (1 - smoothstep(share, share * 1.15, s.rank));
        L.priority = chosen ? 150 : 50 + (1 - s.rank) * 8;
        L.anchor = L.pos[0] * cam[0] + L.pos[2] * cam[2] < 0 ? 'left' : 'right'; // 글자가 가운데가 아니라 바깥쪽에 놓이게
      }
      u.uLog.value = log; u.uDpr.value = frame.dpr;
      u.uTime.value = app.reducedMotion ? -1 : frame.time % HOUR;
      u.uShare.value = RIPPLES * Math.min(1, area) / crowd;
      u.uSize.value = 1 - 0.42 * smoothstep(30, 200, crowd / Math.min(1, area)); // 붐빌수록 작게
      u.uCore.value = list.length ? 0.85 * Math.min(1, core / list.length) ** 2 : 0;
      const c = hot[0], rc = c >= from && c < to ? 10 ** (list[c].log - log) : 0;
      ring.visible = rc > 0;
      if (rc > 0) { ring.scale.setScalar(rc); ring.material.userData.fadeBase = 0.5 * fadeOf(rc); }
    },
    labels() {
      let n = 0;
      for (let i = from; i < to; i++) if (labels[i].opacity > 0.02) out[n++] = labels[i];
      out.length = n; // 먼저 비우고 채우면 프레임마다 배열을 새로 잡는다
      return out;
    },
    dispose() { for (const off of offs) off(); engine.labels.removePicker('signals'); },
  };
}
