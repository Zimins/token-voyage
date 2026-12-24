// 장면 레이어들이 함께 쓰는 작은 도구 (동결 파일: 자기만 쓰는 도우미는 src/scene/<레이어 id>.*.js 에 둔다).
// 재질 도우미는 모두 engine.layers.fade() 에 등록해 레이어 페이드를 따르게 한다. createLayer · update 밖(이벤트 구독 안)에서 부를 때는
// engine.layers.within('<레이어 id>', () => …) 로 감싼다.
// 장면에는 조명이 없다. 입체감이 필요하면 shadedMaterial 을 쓴다: 모든 레이어가 같은 방향(LIGHT_DIR)의 빛을 받는 것처럼 보인다.
import {
  AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, LineBasicMaterial, LineLoop, LineSegments,
  Mesh, MeshBasicMaterial, Points, PointsMaterial, BoxGeometry, EdgesGeometry, ShaderMaterial, Vector3,
} from 'three';

const DEG = Math.PI / 180;

// 빛이 오는 방향 (세계 좌표, 단위 벡터). 태양이 -X 에 있으므로(SPEC §5.3) 빛은 -X 쪽 위에서 온다. 모든 배율에서 같다.
export const LIGHT_DIR = Object.freeze([-0.640, 0.640, 0.426]);

// 선 재질 (1px). additive = 빛처럼 더해지는 선
export function lineMaterial(app, color, opacity = 1, { additive = false } = {}) {
  const options = { color, transparent: true, opacity, depthWrite: false };
  if (additive) options.blending = AdditiveBlending;
  return app.engine.layers.fade(new LineBasicMaterial(options));
}
// 점 재질. size 는 CSS 픽셀(거리와 무관). colors=true 면 꼭짓점 색을 쓴다.
export function pointMaterial(app, color, size = 2, opacity = 1, { colors = false, additive = true } = {}) {
  const options = { color, size, sizeAttenuation: false, transparent: true, opacity, depthWrite: false, vertexColors: colors };
  if (additive) options.blending = AdditiveBlending;
  return app.engine.layers.fade(new PointsMaterial(options));
}
// 빛을 받지 않는 면 재질 (어디서 보나 같은 색).
export function solidMaterial(app, color, opacity = 1, { depthWrite = true } = {}) {
  return app.engine.layers.fade(new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite }));
}
// 고정된 빛(LIGHT_DIR)으로 음영을 넣은 면 재질 (조명 객체 없이 셰이더로 계산한다). 빛을 정면으로 받는 면은 solidMaterial 과 같은 색이고,
// 등진 면은 ambient 배(0..1)로 어둡다. 지오메트리에 normal 이 있어야 한다 (three 의 기본 도형은 모두 있다).
export function shadedMaterial(app, color, opacity = 1, { ambient = 0.35, depthWrite = true } = {}) {
  return app.engine.layers.fade(new ShaderMaterial({
    transparent: true, depthWrite,
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: opacity }, uAmbient: { value: ambient }, uLight: { value: new Vector3(LIGHT_DIR[0], LIGHT_DIR[1], LIGHT_DIR[2]) } },
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      void main() { vNormal = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor, uLight;
      uniform float uOpacity, uAmbient;
      varying vec3 vNormal;
      void main() {
        float lit = max(dot(normalize(vNormal), uLight), 0.0);
        gl_FragColor = vec4(uColor * (uAmbient + (1.0 - uAmbient) * lit), uOpacity);
        #include <colorspace_fragment>
      }`,
  }), opacity);
}

// XZ 평면(지면)에 놓인 원. 중심 (cx, y, cz)
export function circleXZ(radius, material, { segments = 160, cx = 0, y = 0, cz = 0 } = {}) {
  const pos = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) { const a = (i / segments) * Math.PI * 2; pos[i * 3] = cx + Math.cos(a) * radius; pos[i * 3 + 1] = y; pos[i * 3 + 2] = cz + Math.sin(a) * radius; }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const line = new LineLoop(g, material); line.frustumCulled = false;
  return line;
}
// 선분 목록 [x1,y1,z1, x2,y2,z2, …]
export function segments(positions, material) {
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const line = new LineSegments(g, material); line.frustumCulled = false;
  return line;
}
// 점 목록 [x,y,z, …] (+ 색 [r,g,b, …])
export function points(positions, material, colors = null) {
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (colors) g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const p = new Points(g, material); p.frustumCulled = false;
  return p;
}
// 상자의 모서리 선. 크기 (w, h, d) = (X, Y, Z 방향 길이), 중심 (x, y, z)
export function boxEdges(w, h, d, x, y, z, material) {
  const line = new LineSegments(new EdgesGeometry(new BoxGeometry(w, h, d)), material);
  line.position.set(x, y, z);
  return line;
}
// 상자(면). 크기 (w, h, d), 중심 (x, y, z)
export function box(w, h, d, x, y, z, material) {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}
// 지면 격자: 한 변 size, 간격 step, 높이 y
export function gridXZ(size, step, y, material) {
  const half = size / 2, pos = [];
  for (let v = -half; v <= half + 1e-9; v += step) pos.push(-half, y, v, half, y, v, v, y, -half, v, y, half);
  return segments(pos, material);
}

// 위도·경도 → 레이어 좌표. "우리 집"(home)이 구의 꼭대기(원점)에 오고, 동쪽이 +X, 북쪽이 -Z, 위가 +Y 가 되도록 돌린다.
// 구의 중심은 (0, -radius, 0). altitude 는 지표 위 높이(같은 단위).
export function geoToLocal(latDeg, lonDeg, home, radius, out = [0, 0, 0], altitude = 0) {
  const la = latDeg * DEG, lo = lonDeg * DEG, la0 = home.lat * DEG, lo0 = home.lon * DEG;
  const ex = Math.cos(la) * Math.cos(lo), ey = Math.cos(la) * Math.sin(lo), ez = Math.sin(la);
  const east = -Math.sin(lo0) * ex + Math.cos(lo0) * ey;
  const north = -Math.sin(la0) * Math.cos(lo0) * ex - Math.sin(la0) * Math.sin(lo0) * ey + Math.cos(la0) * ez;
  const up = Math.cos(la0) * Math.cos(lo0) * ex + Math.cos(la0) * Math.sin(lo0) * ey + Math.sin(la0) * ez;
  const r = radius + altitude;
  out[0] = east * r; out[1] = up * r - radius; out[2] = -north * r;
  return out;
}
// 원점에서 지표를 따라 s 만큼(같은 단위), 방위 phi(라디안, +X 에서 +Z 쪽으로) 떨어진 지표 위의 점
export function onGlobe(s, phi, radius, out = [0, 0, 0]) {
  const a = s / radius;
  out[0] = radius * Math.sin(a) * Math.cos(phi); out[1] = radius * Math.cos(a) - radius; out[2] = radius * Math.sin(a) * Math.sin(phi);
  return out;
}
