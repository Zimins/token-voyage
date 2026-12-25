// 도달 레이어: 토큰 줄(+X 로 뻗는 글자 무늬 띠), 내 도달 고리와 끝점 표시, 사다리 단계의 눈금 고리, 큰 이야기 고리.
// 줄은 언제나 원점에서 내 도달 거리까지 이어지므로 미터가 아니라 보기 단위(보기 반경 = 1)로 만든다(unitLog: null).
// 그래서 어느 배율에서도 글자 무늬와 선 굵기가 화면 픽셀 기준으로 또렷하다.
import { FONT_STACK } from '../fonts.js';
import { LIGHT_DAY } from '../format.js';
import {
  AdditiveBlending, BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, Points, ShaderMaterial, Vector3,
} from 'three';
import { THEME, hexToRgb } from '../util/color.js';
import { smoothstep } from '../util/ease.js';
import { historyIncomplete, dateAbout } from '../passport/stamps.text.js';

const RING_SEGMENTS = 512, MAX_RINGS = 64, LINE_SEGMENTS = 160;
const GLYPH_PX = 10;       // 글자 높이 (CSS 픽셀). 저해상도 화면(dpr < 1.5)에서는 점이 뭉개지지 않게 12
const BAND = 3.2;          // 띠 반폭 = 글자 높이 × BAND (바깥은 빛무리)
const CELL = 0.74;         // 글자 한 칸의 길이 = 글자 높이 × CELL
const FLOW = 5.5;          // 초당 흘러가는 칸 수
const ARROW_BOX = 22;      // 줄이 화면을 벗어나는 곳의 화살표가 차지하는 칸
const HINT_BOX = 40;       // 조준 표시가 차지하는 칸의 한 변 (CSS 픽셀): 고리 11 + 눈금 7 + 여유
const LINE_MAX = 600;      // 줄을 그리는 최대 길이 (보기 단위)
const STAGE_ANGLE = 0.95;  // 단계 라벨을 붙이는 고리 위의 방위 (라디안, +X 에서 +Z 쪽)
const STORY_ANGLE = 2.25;
const FRONT_MIN = 0.22;   // 세로 화면에서 큰 이야기 라벨을 다는 가장 작은 고리 (보기 단위): 이보다 작으면 글자가 가운데의 것을 덮는다
// 사다리 단계 → 그 단계가 가리키는 것의 이름(라벨의 names). 장면이 같은 것에 이름표를 달면 고리의 라벨은 물러난다.
// 크기에 빗댄 단계(지구를 뚫고, 우리은하 끝에서 끝까지 …)는 그 천체를 가리키지 않으므로 이름을 대지 않는다.
const NAMES = { l2: 'webb', 'light-day': 'voyager1', 'trappist-1': 'trappist1', 'orion-nebula': 'orionNebula', 'crab-nebula': 'crab', 'galactic-centre': 'centre' };
const namesOf = (s) => (s.variant || s.measure === 'size' ? null : NAMES[s.id] ?? s.id);
const DEG = Math.PI / 180;

const LINE_VERT = /* glsl */`
uniform float uLen, uHalf, uRef;
varying vec2 vUv;
void main() {
  float t = position.x;
  float x = uLen * t * t * t;                 // 원점 가까이를 촘촘하게
  vec3 p = vec3(x, 0.0, 0.0);
  vec3 toCam = cameraPosition - p;
  vec3 n = normalize(cross(vec3(1.0, 0.0, 0.0), toCam)); // 줄을 축으로 카메라를 향해 세운다
  float hw = uHalf * max(1.0, length(toCam) / uRef);     // 멀어져도 화면에서 가늘어지지 않게
  vUv = vec2(x, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + n * position.y * hw, 1.0);
}`;
const LINE_FRAG = /* glsl */`
precision highp float;
uniform float uCell, uFlow, uEnd, uBand, uOpacity, uRainbow;
uniform vec3 uColor, uGlow;
varying vec2 vUv;
float hash(ivec2 p) {
  uvec2 v = uvec2(p);
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  return float(v.x >> 8) / 16777216.0;
}
void main() {
  float gy = vUv.y * uBand;                   // 글자 높이 단위: 글자는 |gy| < 0.5
  float cx = vUv.x / uCell - uFlow;           // 칸 번호 (흐름 포함)
  float id = floor(cx);
  vec2 q = vec2(fract(cx) * 4.0, (gy + 0.5) * 5.0); // 한 칸 = 4열(3열 글자 + 자간) × 5행
  vec2 qi = floor(q);
  float bit = step(0.42, hash(ivec2(int(id) * 4 + int(qi.x), int(qi.y))));
  bit *= step(qi.x, 2.5);                                   // 자간
  bit *= step(0.17, hash(ivec2(int(id), 977)));             // 가끔 빈 칸 (낱말 사이)
  float wx = fwidth(cx) * 4.0, wy = fwidth(gy) * 5.0;       // 화면 한 픽셀이 덮는 점의 수
  vec2 qf = abs(fract(q) - 0.5);
  float dotMask = (1.0 - smoothstep(0.40 - wx * 0.5, 0.40 + wx * 0.5, qf.x)) * (1.0 - smoothstep(0.40 - wy * 0.5, 0.40 + wy * 0.5, qf.y));
  float inBand = 1.0 - smoothstep(0.5 - wy * 0.1, 0.5 + wy * 0.1, abs(gy));
  float glyph = bit * dotMask * inBand;
  // 멀어서 점이 뭉개질 때는 같은 밝기의 실선으로 바꾼다
  float lod = smoothstep(0.62, 1.05, wx);
  float solid = 0.36 * (1.0 - smoothstep(0.30, 0.55, abs(gy)));
  float core = mix(glyph, solid, lod);
  float glow = exp(-gy * gy * 0.9) * 0.20;
  float fade = smoothstep(0.0, uCell * 3.0, vUv.x) * (1.0 - smoothstep(uEnd - uCell * 2.0, uEnd, vUv.x));
  float a = (core + glow) * fade * uOpacity;
  if (a < 0.003) discard;
  vec3 hue = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.67, 0.33) - cx / 52.0)); // 비밀 임무를 모두 마친 보상: 글자와 함께 흐르는 무지개
  gl_FragColor = vec4(mix(mix(uGlow, hue, uRainbow), mix(uColor, 0.3 + 0.7 * hue, uRainbow), core / (core + glow + 1e-4)), a);
}`;

const RING_VERT = /* glsl */`
attribute vec4 iRing;   // 반경(보기 단위), 굵기(px), 점선 수(0 = 실선), 빛무리 세기
attribute vec4 iColor;
uniform float uPixel;   // 거리 1 에서 CSS 1px 의 크기
varying float vSide, vArc;
varying vec4 vColor;
varying vec3 vRing;
void main() {
  float th = position.x;
  vec3 dir = vec3(cos(th), 0.0, sin(th));
  vec3 p = dir * iRing.x;
  vec3 toCam = cameraPosition - p;
  vec3 n = normalize(cross(vec3(-dir.z, 0.0, dir.x), toCam));
  float halfPx = iRing.y * 0.5 * (1.0 + iRing.w * 6.0) + 1.5;  // 빛무리와 AA 여유
  vSide = position.y * halfPx; vArc = th / 6.2831853; vColor = iColor; vRing = vec3(iRing.z, iRing.w, iRing.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + n * position.y * halfPx * uPixel * length(toCam), 1.0);
}`;
const RING_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
varying float vSide, vArc;
varying vec4 vColor;
varying vec3 vRing;
void main() {
  float d = abs(vSide), hw = vRing.z * 0.5;
  float core = 1.0 - smoothstep(hw - 0.6, hw + 0.6, d);
  float glow = vRing.y * exp(-d * d / (hw * hw * 14.0 + 2.0)) * 0.42;
  float dash = 1.0;
  if (vRing.x > 0.0) {
    float u = fract(vArc * vRing.x), w = fwidth(vArc * vRing.x);
    dash = smoothstep(0.0, w, u) * (1.0 - smoothstep(0.56, 0.56 + w, u));
    dash = mix(dash, 0.56, smoothstep(0.2, 0.55, w));   // 점선이 뭉개질 만큼 작아지면 옅은 실선
  }
  float a = (core + glow) * dash * vColor.a * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

const DOT_VERT = /* glsl */`
attribute float aSize;
attribute vec4 aColor;
uniform float uDpr;
varying vec4 vColor;
void main() { vColor = aColor; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uDpr; }`;
const DOT_FRAG = /* glsl */`
precision highp float;
uniform float uOpacity;
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = ((1.0 - smoothstep(0.16, 0.24, d)) + exp(-d * d * 5.5) * 0.55) * (1.0 - smoothstep(0.85, 1.0, d)) * vColor.a * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

export function createLayer(app) {
  const fade = (m) => app.engine.layers.fade(m);
  const object = new Group();
  object.renderOrder = 1000;

  // ── 토큰 줄
  const lineGeo = new BufferGeometry();
  {
    const pos = new Float32Array((LINE_SEGMENTS + 1) * 6), index = [];
    for (let i = 0; i <= LINE_SEGMENTS; i++) { const t = i / LINE_SEGMENTS; pos.set([t, -1, 0, t, 1, 0], i * 6); if (i < LINE_SEGMENTS) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    lineGeo.setAttribute('position', new Float32BufferAttribute(pos, 3)); lineGeo.setIndex(index);
  }
  const lineMat = fade(new ShaderMaterial({
    vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uLen: { value: 1 }, uHalf: { value: 0.01 }, uRef: { value: 3 }, uCell: { value: 0.01 }, uFlow: { value: 0 }, uEnd: { value: 1 }, uBand: { value: BAND }, uOpacity: { value: 1 }, uRainbow: { value: 0 }, uColor: { value: hexToRgb(THEME.line) }, uGlow: { value: hexToRgb(THEME.lineGlow) } },
  }));
  const line = new Mesh(lineGeo, lineMat); line.frustumCulled = false; line.renderOrder = 1001;

  // ── 고리들 (한 번의 그리기 호출: 인스턴싱)
  const ringGeo = new InstancedBufferGeometry();
  const ringData = new Float32Array(MAX_RINGS * 4), ringColor = new Float32Array(MAX_RINGS * 4);
  {
    const pos = new Float32Array((RING_SEGMENTS + 1) * 6), index = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) { const th = (i / RING_SEGMENTS) * Math.PI * 2; pos.set([th, -1, 0, th, 1, 0], i * 6); if (i < RING_SEGMENTS) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    ringGeo.setAttribute('position', new Float32BufferAttribute(pos, 3)); ringGeo.setIndex(index);
    ringGeo.setAttribute('iRing', new InstancedBufferAttribute(ringData, 4).setUsage(DynamicDrawUsage));
    ringGeo.setAttribute('iColor', new InstancedBufferAttribute(ringColor, 4).setUsage(DynamicDrawUsage));
  }
  const ringMat = fade(new ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uPixel: { value: 0.001 }, uOpacity: { value: 1 } } }));
  const rings = new Mesh(ringGeo, ringMat); rings.frustumCulled = false; rings.renderOrder = 1000;

  // ── 점: 원점(내 컴퓨터)과 줄의 끝
  const dotGeo = new BufferGeometry();
  const dotPos = new Float32Array(6), dotSize = new Float32Array([7, 16]), dotColor = new Float32Array(8);
  dotGeo.setAttribute('position', new Float32BufferAttribute(dotPos, 3).setUsage(DynamicDrawUsage));
  dotGeo.setAttribute('aSize', new Float32BufferAttribute(dotSize, 1).setUsage(DynamicDrawUsage));
  dotGeo.setAttribute('aColor', new Float32BufferAttribute(dotColor, 4).setUsage(DynamicDrawUsage));
  const dotMat = fade(new ShaderMaterial({ vertexShader: DOT_VERT, fragmentShader: DOT_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, uniforms: { uDpr: { value: 1 }, uOpacity: { value: 1 } } }));
  const dots = new Points(dotGeo, dotMat); dots.frustumCulled = false; dots.renderOrder = 1002;
  object.add(rings, line, dots);

  const nobody = app.web?.kind === 'signals'; // 다른 사람들의 신호만 있는 페이지: 닿은 단계와 닿지 못한 단계를 가를 "내 줄" 이 없다
  const cLine = hexToRgb(THEME.line), cStage = hexToRgb('#9fb4cc'), cStory = hexToRgb(THEME.violet);
  let ringCount = 0;
  function pushRing(radius, width, dashes, glow, c, alpha) {
    if (ringCount >= MAX_RINGS || alpha <= 0.004) return;
    const i = ringCount++ * 4;
    ringData[i] = radius; ringData[i + 1] = width; ringData[i + 2] = dashes; ringData[i + 3] = glow;
    ringColor[i] = c[0]; ringColor[i + 1] = c[1]; ringColor[i + 2] = c[2]; ringColor[i + 3] = alpha;
  }

  // ── 라벨 (객체를 재사용한다)
  const youLabel = { id: 'reach:you', pos: [0, 0, 0], text: '', sub: '', kind: 'you', priority: 100, anchor: 'top', opacity: 1 };
  let stageLabels = [], storyLabels = [], textsFor = null;
  const out = [];
  function refreshTexts() {
    const { t, fmt, journey } = app;
    textsFor = journey;
    const passedKey = historyIncomplete(app.model) ? 'reach.fact.stageReachedBy' : 'reach.fact.stageReached'; // 지워진 기록이 있을 수 있으면 "늦어도 그날" (여권과 같은 기준)
    youLabel.text = t('reach.you'); youLabel.sub = fmt.distance(journey.reach.m);
    // 설명 문장 속의 거리: 광일 · 광년은 풀어 쓴다. 줄임말이 마침표로 끝나는 언어(es "d. l." · pt "a.l.")에서 문장 끝의 마침표와 겹치지 않게.
    const spelled = (m, digits) => fmt.distance(m, { digits, long: m >= LIGHT_DAY });
    // fact: 탐색 모드에서 고리 라벨을 고르면 보이는 설명 (engine/labels.js 의 labelFact 가 푼다)
    stageLabels = journey.stages.map((s) => {
      const distance = fmt.distance(s.m, { digits: s.digits });
      return {
        id: `reach:stage:${s.id}`, pos: [0, 0, 0], text: t.has(s.labelKey) ? t(s.labelKey) : t(`journey.stage.${s.id}`), sub: distance, kind: 'stage', priority: 0, opacity: 0, anchor: 'right', names: namesOf(s), stage: s,
        fact: { key: s.reached && s.date ? (dateAbout(app.model, s.date) ? 'reach.fact.stageReachedAbout' : passedKey) : 'reach.fact.stage', vars: { count: fmt.count(s.tokens), tokens: fmt.compact(s.tokens), distance: spelled(s.m, s.digits), date: s.date ? fmt.date(s.date) : '' }, source: s.source, kicker: t(`journey.measure.${s.measure}`) },
      };
    });
    storyLabels = journey.rings.map((r) => ({
      id: `reach:ring:${r.id}`, pos: [0, 0, 0], text: t(r.labelKey), sub: t(r.estimate ? 'reach.ringSubEstimate' : 'reach.ringSub', { count: fmt.count(r.tokens), tokens: fmt.compact(r.tokens), distance: fmt.distance(r.m, { digits: 2 }) }), kind: 'story', priority: 0, opacity: 0, anchor: 'left', ring: r,
      fact: { key: r.estimate ? 'reach.fact.ringEstimate' : 'reach.fact.ring', vars: { count: fmt.count(r.tokens), tokens: fmt.compact(r.tokens), distance: spelled(r.m, 2) }, source: r.source, note: 'journey.note.rings', kicker: t('reach.ringKicker', { kind: t(`journey.kind.${r.kind}`), basis: t(`journey.basis.${r.basis}`) }) },
    }));
  }
  refreshTexts();
  const offLang = app.bus.on('lang', refreshTexts); // 기간이 바뀌면 app.journey 가 새것이 되고, update 가 그것을 보고 다시 만든다

  // 가장자리 방향 표시의 상태 (update 에서 계산, 오버레이 단계에서 그림)
  const hint = { kind: null, x: 0, y: 0, dx: 1, dy: 0 };
  const text = { x: 0, y: 0, w: 0, h: 0 }; // 'out' 표시의 글자 상자 (기기 픽셀)
  const va = new Vector3(), vb = new Vector3();
  let reachRadius = 0; // 보기 단위

  function updateHint(frame) {
    hint.kind = null;
    if (frame.mode !== 'explore' || !(app.journey.reach.m > 0)) return;
    const cam = frame.camera, W = frame.size.w, H = frame.size.h; // CSS 픽셀로 계산
    const safe = app.engine.labels.safe;
    const x0 = safe.left + 34, x1 = W - safe.right - 34, y0 = safe.top + 30, y1 = H - safe.bottom - 34;
    va.set(0, 0, 0).applyMatrix4(cam.matrixWorldInverse);
    vb.set(Math.min(reachRadius, 60), 0, 0).applyMatrix4(cam.matrixWorldInverse);
    const near = -cam.near * 4;
    if (va.z > near) return;
    let clipped = false;
    if (vb.z > near) { vb.lerpVectors(va, vb, (near - va.z) / (vb.z - va.z)); clipped = true; }
    va.applyMatrix4(cam.projectionMatrix); vb.applyMatrix4(cam.projectionMatrix);
    const ax = (va.x * 0.5 + 0.5) * W, ay = (1 - (va.y * 0.5 + 0.5)) * H, bx = (vb.x * 0.5 + 0.5) * W, by = (1 - (vb.y * 0.5 + 0.5)) * H;
    if (reachRadius < 0.035) { hint.kind = 'in'; hint.x = ax; hint.y = ay; return; }
    const inside = !clipped && reachRadius <= 60 && bx >= x0 && bx <= x1 && by >= y0 && by <= y1;
    if (inside) return;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 1 || ax < x0 || ax > x1 || ay < y0 || ay > y1) return;
    // 원점에서 줄 방향으로 나아가 안전 영역의 테두리와 만나는 점
    let k = Infinity;
    if (dx > 0) k = Math.min(k, (x1 - ax) / dx); else if (dx < 0) k = Math.min(k, (x0 - ax) / dx);
    if (dy > 0) k = Math.min(k, (y1 - ay) / dy); else if (dy < 0) k = Math.min(k, (y0 - ay) / dy);
    hint.kind = 'out'; hint.x = ax + dx * k; hint.y = ay + dy * k; hint.dx = dx / len; hint.dy = dy / len;
  }

  // 글자 상자를 잡는다: 줄이 내려가며 나가면 줄 아래, 올라가며 나가면 줄 위 (어느 쪽이든 상자가 줄을 밟지 않는다).
  // 안전 영역의 끝에 막혀 화살표 쪽으로 밀려나면, 그 높이에서 줄이 지나는 자리만큼 옆으로 비킨다.
  let fontsFor = 0, stackFor = '', fontA = '', fontB = '', measuredA = null, measuredB = null, w1 = 0, w2 = 0; // 글자가 바뀔 때만 폭을 다시 잰다
  function placeText(overlay) {
    const { ctx, dpr } = overlay, safe = app.engine.labels.safe;
    if (fontsFor !== dpr || stackFor !== FONT_STACK) { fontsFor = dpr; stackFor = FONT_STACK; fontA = overlay.font(13, 700); fontB = overlay.font(12, 400); measuredA = null; }
    if (measuredA !== youLabel.text || measuredB !== youLabel.sub) { measuredA = youLabel.text; measuredB = youLabel.sub; ctx.font = fontA; w1 = ctx.measureText(youLabel.text).width; ctx.font = fontB; w2 = ctx.measureText(youLabel.sub).width; }
    const w = Math.max(w1, w2), h = 34 * dpr, x = hint.x * dpr, y = hint.y * dpr, gap = 12 * dpr;
    const down = hint.dy >= 0, right = hint.dx >= 0;
    const top = (safe.top + 8) * dpr, bottom = overlay.height - (safe.bottom + 8) * dpr - h;
    let by = Math.min(Math.max(down ? y + gap : y - gap - h, top), bottom);
    let bx = right ? x + 26 * dpr - w : x - 26 * dpr;
    const over = down ? y + gap - by : by + h - (y - gap); // 줄 쪽으로 밀려난 높이
    if (over > 0) {
      const lean = Math.abs(hint.dx) / Math.max(1e-3, Math.abs(hint.dy)), side = over * Math.min(8, lean) + gap;
      // 줄이 거의 누워 있으면 옆으로 한참 비켜야 한다: 글자가 화살표에서 떨어지지 않게 줄의 반대쪽에 놓는다
      const other = down ? y - gap - h - w / Math.max(lean, 1e-3) : y + gap + w / Math.max(lean, 1e-3);
      if (side > w && other >= top && other <= bottom) by = other; else bx = right ? x - side - w : x + side;
    }
    text.x = Math.min(Math.max(bx, (safe.left + 8) * dpr), overlay.width - (safe.right + 8) * dpr - w); text.y = by; text.w = w; text.h = h;
  }

  function drawHint(ctx, frame, overlay) {
    if (!hint.kind) return;
    const dpr = overlay.dpr, x = hint.x * dpr, y = hint.y * dpr;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.direction = app.lang.dir === 'rtl' ? 'rtl' : 'ltr';
    if (hint.kind === 'in') {
      // 고리가 너무 작아 보이지 않을 때: 원점을 감싸는 조준 표시
      const r = 11 * dpr, base = ctx.globalAlpha;
      ctx.globalAlpha = base * hint.alpha;
      ctx.strokeStyle = THEME.halo; ctx.lineWidth = 4 * dpr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = THEME.line; ctx.lineWidth = 1.5 * dpr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832);
      for (let i = 0; i < 4; i++) { const a = i * 1.5708; ctx.moveTo(x + Math.cos(a) * (r + 2 * dpr), y + Math.sin(a) * (r + 2 * dpr)); ctx.lineTo(x + Math.cos(a) * (r + 7 * dpr), y + Math.sin(a) * (r + 7 * dpr)); }
      ctx.stroke();
      ctx.globalAlpha = base;
      return;
    }
    // 고리가 화면 밖에 있을 때: 줄이 화면을 벗어나는 곳에 화살표와 거리
    const s = 9 * dpr, nx = -hint.dy, ny = hint.dx;
    for (let pass = 0; pass < 2; pass++) { // 어두운 테두리 → 밝은 선
      ctx.strokeStyle = pass ? THEME.line : THEME.halo; ctx.lineWidth = (pass ? 2.4 : 6) * dpr;
      ctx.beginPath(); ctx.moveTo(x - hint.dx * s + nx * s * 0.75, y - hint.dy * s + ny * s * 0.75); ctx.lineTo(x, y); ctx.lineTo(x - hint.dx * s - nx * s * 0.75, y - hint.dy * s - ny * s * 0.75);
      ctx.stroke();
    }
    placeText(overlay);
    const title = youLabel.text, sub = youLabel.sub, right = hint.dx >= 0; // 오른쪽으로 나가면 오른쪽 맞춤
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.strokeStyle = THEME.halo; ctx.lineWidth = 3.4 * dpr;
    const x1 = right ? text.x + text.w - w1 : text.x, x2 = right ? text.x + text.w - w2 : text.x;
    ctx.font = fontA; ctx.strokeText(title, x1, text.y + 9 * dpr); ctx.fillStyle = '#f0fcff'; ctx.fillText(title, x1, text.y + 9 * dpr);
    ctx.font = fontB; ctx.strokeText(sub, x2, text.y + 26 * dpr); ctx.fillStyle = '#a5e9ff'; ctx.fillText(sub, x2, text.y + 26 * dpr);
  }
  app.engine.overlay.addPass('reach:hint', drawHint, 5);
  // 이 표시들은 라벨이 아니라 오버레이에 직접 그린다: 라벨이 그 위에 놓이지 않게 자리를 알린다 (조준 표시 한가운데의 이름은 그 바깥에 붙는다)
  app.engine.labels.addBlocker('reach:hint', (frame, overlay, box) => {
    if (!hint.kind) return false;
    if (hint.kind === 'in') { const side = HINT_BOX * overlay.dpr; box.x = hint.x * overlay.dpr - side / 2; box.y = hint.y * overlay.dpr - side / 2; box.w = side; box.h = side; return true; }
    placeText(overlay);
    box.x = text.x; box.y = text.y; box.w = text.w; box.h = text.h;
    return true;
  }, { around: true });
  app.engine.labels.addBlocker('reach:arrow', (frame, overlay, box) => { // 화살표(18px)도 라벨의 글자를 지나지 않게
    if (hint.kind !== 'out') return false;
    const s = ARROW_BOX * overlay.dpr;
    box.x = (hint.x - hint.dx * 5) * overlay.dpr - s / 2; box.y = (hint.y - hint.dy * 5) * overlay.dpr - s / 2; box.w = s; box.h = s;
    return true;
  });

  return {
    id: 'reach',
    unitLog: null,
    range: null,
    object,
    hint,
    // 시간만 흘러도 그림이 바뀌는가: 줄의 흐름과 끝점의 숨쉬기. 움직임 줄이기에서는 둘 다 멈춘다 → 엔진이 가만히 있는 화면을 다시 그리지 않는다.
    animated: () => !app.reducedMotion && (line.visible || dotColor[7] > 0),
    update(frame) {
      const log = frame.view.log, j = app.journey, cam = frame.camera;
      if (textsFor !== j) refreshTexts();
      // 스토리가 "지금까지 찍힌 토큰 수"를 주면 그만큼만, 아니면 전체 도달 거리
      const tokens = frame.story?.reachTokens;
      const reachLog = tokens != null ? j.at(tokens).log : j.reach.log;
      const r = Number.isFinite(reachLog) ? 10 ** (reachLog - log) : 0;
      reachRadius = r;
      const pixel = (2 * Math.tan((cam.fov * DEG) / 2)) / frame.size.h; // 거리 1 에서 CSS 1px
      const ref = cam.position.length();
      const glyph = (frame.dpr < 1.5 ? 12 : GLYPH_PX) * pixel * ref; // 글자 높이 (보기 단위)
      const cell = glyph * CELL;

      // 줄
      const len = Math.min(r, LINE_MAX);
      line.visible = len > cell * 3;
      const u = lineMat.uniforms;
      u.uLen.value = len; u.uHalf.value = glyph * BAND; u.uRef.value = ref; u.uCell.value = cell;
      u.uEnd.value = r > LINE_MAX ? 1e9 : r;
      u.uFlow.value = app.reducedMotion ? 0 : (frame.time * FLOW) % 65536;
      u.uRainbow.value = app.missions?.shimmer && !app.frozen && !app.engine.fixedSize && !app.ui.panelOpen() ? 1 : 0;

      // 세로 화면에서는 고리 옆에 긴 이름을 둘 폭이 없어 글자가 가운데(지구 · 내 줄)를 덮는다: 고리의 앞쪽 끝 아래에 단다.
      // 스토리에서는 내 고리 안쪽의 이름도 뺀다 (이미 지난 고리는 beyond 슬라이드의 목록에 있다).
      const tall = frame.size.w < frame.size.h * 0.8, front = Math.atan2(cam.position.z, cam.position.x), stageFront = tall && frame.mode === 'story';
      const stageAngle = stageFront ? front : STAGE_ANGLE;

      // 고리
      ringCount = 0;
      ringMat.uniforms.uPixel.value = pixel;
      if (r > 0.004 && r < 400) pushRing(r, 2.2, 0, 1, cLine, 0.95 * (1 - smoothstep(80, 400, r)));
      for (let i = 0; i < j.stages.length; i++) {
        const s = j.stages[i], rs = 10 ** (s.log - log);
        if (rs < 0.045 || rs > 3.6) { stageLabels[i].opacity = 0; continue; }
        const vis = smoothstep(0.045, 0.11, rs) * (1 - smoothstep(1.7, 3.6, rs));
        pushRing(rs, 1.1, s.reached || nobody ? 0 : 150, 0, cStage, (s.reached ? 0.34 : 0.2) * vis); // 닿지 못한 단계는 점선
        const L = stageLabels[i];
        L.opacity = smoothstep(0.09, 0.16, rs) * (1 - smoothstep(1.25, 1.7, rs));
        L.pos[0] = rs * Math.cos(stageAngle); L.pos[2] = rs * Math.sin(stageAngle); L.anchor = stageFront ? 'bottom' : 'right';
        L.priority = 60 - Math.abs(Math.log10(rs) + 0.2) * 22;
      }
      const inner = !tall ? 0 : frame.mode === 'story' ? Math.max(FRONT_MIN, r) : FRONT_MIN;
      for (let i = 0; i < j.rings.length; i++) {
        const g = j.rings[i], rs = 10 ** (g.log - log);
        if (rs < 0.03 || rs > 40) { storyLabels[i].opacity = 0; continue; }
        const vis = smoothstep(0.03, 0.08, rs) * (1 - smoothstep(8, 40, rs));
        pushRing(rs, 1.6, 72, 0.5, cStory, 0.6 * vis);
        const L = storyLabels[i];
        L.opacity = smoothstep(0.08, 0.15, rs) * (1 - smoothstep(1.3, 1.9, rs));
        if (tall) L.opacity *= smoothstep(inner, inner * 1.12, rs);
        const angle = tall ? front : STORY_ANGLE;
        L.pos[0] = rs * Math.cos(angle); L.pos[2] = rs * Math.sin(angle); L.anchor = tall ? 'bottom' : 'left';
        L.priority = 72 - Math.abs(Math.log10(rs)) * 12;
      }
      ringGeo.instanceCount = ringCount;
      rings.visible = ringCount > 0;
      ringGeo.attributes.iRing.needsUpdate = true; ringGeo.attributes.iColor.needsUpdate = true;

      // 점: 원점은 책상보다 넓게 볼 때부터, 끝점은 화면 근처에 있을 때
      const origin = smoothstep(0.6, 1.4, log);
      dotPos[3] = Math.min(r, 400);
      for (let k = 0; k < 2; k++) { dotColor[k * 4] = cLine[0]; dotColor[k * 4 + 1] = cLine[1]; dotColor[k * 4 + 2] = cLine[2]; }
      dotColor[3] = 0.85 * origin; dotColor[7] = r > 0.004 && r < 400 ? 1 : 0;
      // 끝점은 천천히 숨 쉰다 (시간의 순수 함수)
      dotSize[1] = 16 + (app.reducedMotion ? 0 : Math.sin(frame.time * 2.2) * 2.5);
      dotGeo.attributes.position.needsUpdate = true; dotGeo.attributes.aColor.needsUpdate = true; dotGeo.attributes.aSize.needsUpdate = true;
      dotMat.uniforms.uDpr.value = frame.dpr;

      // 내 줄의 끝: 스토리에서 줄이 자라는 동안에는 이름표를 감춘다 (적힌 거리는 다 뻗은 뒤의 것이다)
      const growing = tokens != null && tokens < j.reach.tokens;
      youLabel.opacity = growing ? 0 : r >= 0.035 && r < 60 ? 1 : r < 0.035 ? (frame.mode === 'explore' ? 1 : smoothstep(0.004, 0.02, r)) : 0;
      updateHint(frame);
      if (hint.kind === 'out') youLabel.opacity = 0; // 끝이 화면 밖이면 화살표가 이름과 거리를 적는다: 같은 글자가 두 번 나오지 않게
      // 고리가 점이 될 만큼 멀어지면 이름표를 화면 위쪽으로 띄운다: 그 자리의 것(조준 표시, 작아진 우리은하)을 글자가 덮지 않게
      const lift = frame.mode === 'explore' ? (1 - smoothstep(0.02, 0.06, r)) * 26 * pixel * ref : 0, m = cam.matrixWorld.elements;
      youLabel.pos[0] = r + m[4] * lift; youLabel.pos[1] = m[5] * lift; youLabel.pos[2] = m[6] * lift;
      youLabel.mark = hint.kind === 'in' ? false : undefined;
      // 이름표는 고리의 바깥쪽 위에 단다: 가운데 위에 달면 글자가 밝은 고리와 줄을 밟는다
      youLabel.anchor = r < 0.06 ? 'top' : m[0] >= 0 ? 'top-right' : 'top-left';
      hint.alpha = 1 - 0.65 * smoothstep(21.1, 21.4, log) * (1 - smoothstep(22.9, 23.2, log)); // 우리은하가 조준 표시만큼 작은 동안에는 표시를 옅게
    },
    labels() {
      out.length = 0;
      if (youLabel.opacity > 0 && app.journey.reach.m > 0) out.push(youLabel);
      for (let i = 0; i < storyLabels.length; i++) if (storyLabels[i].opacity > 0.02) out.push(storyLabels[i]);
      for (let i = 0; i < stageLabels.length; i++) if (stageLabels[i].opacity > 0.02) out.push(stageLabels[i]);
      return out;
    },
    dispose() {
      offLang(); app.engine.overlay.removePass('reach:hint'); app.engine.labels.removeBlocker('reach:hint'); app.engine.labels.removeBlocker('reach:arrow');
      lineGeo.dispose(); ringGeo.dispose(); dotGeo.dispose(); lineMat.dispose(); ringMat.dispose(); dotMat.dispose();
    },
  };
}
