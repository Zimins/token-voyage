// 가까운 세 레이어(desk · home · street)가 함께 쓰는 지오메트리 조립 도구.
// 면·선·점을 꼭짓점 색(RGBA, 선형 공간)과 함께 한 덩어리로 모아 그리기 호출을 줄인다. 빛은 색에 미리 구워 넣는다(장면에는 조명이 없다).
// 재질은 모두 scene/kit.js 의 도우미로 만들고(레이어 페이드에 등록된다) 꼭짓점 색·겹침 방식만 켠다.
//   shade(x, y, z, nx, ny, nz, out) → out[0..3] = r, g, b, a   (세계 좌표의 위치와 법선. 선·점은 법선이 0 이다)
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, LineSegments, Matrix4, Mesh, Points, Quaternion, Vector3 } from 'three';
import { lineMaterial, pointMaterial, solidMaterial } from './kit.js';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
// '#rrggbb'(sRGB) → 선형 [r, g, b] × gain
export function rgb(hex, gain = 1) {
  const n = parseInt(hex.slice(1), 16);
  return [toLinear(((n >> 16) & 255) / 255) * gain, toLinear(((n >> 8) & 255) / 255) * gain, toLinear((n & 255) / 255) * gain];
}
// 어디서나 같은 색
export const flat = (c, a = 1) => (x, y, z, nx, ny, nz, out) => { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = a; };

// 변환 스택: 물건을 제자리에 놓고 돌리는 데 쓴다 (만들 때만 쓴다).
export function createXf() {
  const m = new Matrix4(), t = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), dir = new Vector3(), stack = [];
  const xf = {
    m,
    push() { stack.push(m.clone()); return xf; },
    pop() { m.copy(stack.pop()); return xf; },
    reset() { m.identity(); stack.length = 0; return xf; },
    move(x, y, z) { m.multiply(t.makeTranslation(x, y, z)); return xf; },
    rotX(a) { m.multiply(t.makeRotationX(a)); return xf; },
    rotY(a) { m.multiply(t.makeRotationY(a)); return xf; },
    rotZ(a) { m.multiply(t.makeRotationZ(a)); return xf; },
    scale(x, y = x, z = x) { m.multiply(t.makeScale(x, y, z)); return xf; },
    // 지역 +Y 축이 (dx, dy, dz) 를 향하게 돌린다 (막대·갓처럼 한 방향으로 뻗은 물건)
    aim(dx, dy, dz) { m.multiply(t.makeRotationFromQuaternion(q.setFromUnitVectors(up, dir.set(dx, dy, dz).normalize()))); return xf; },
  };
  return xf;
}

const P = new Vector3(), N = new Vector3(), C = [0, 0, 0, 1];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// 면 모음 (삼각형, 색 RGBA, 필요하면 uv)
export class FaceSet {
  constructor(xf, { uv = false } = {}) { this.xf = xf; this.pos = []; this.col = []; this.uv = uv ? [] : null; this.idx = []; this.n = 0; }
  // 꼭짓점 하나: 지역 좌표와 법선을 변환한 뒤 shade 로 색을 정한다
  vert(x, y, z, nx, ny, nz, shade, u = 0, v = 0) {
    P.set(x, y, z).applyMatrix4(this.xf.m); N.set(nx, ny, nz).transformDirection(this.xf.m);
    shade(P.x, P.y, P.z, N.x, N.y, N.z, C);
    this.pos.push(P.x, P.y, P.z); this.col.push(C[0], C[1], C[2], C[3]);
    if (this.uv) this.uv.push(u, v);
    return this.n++;
  }
  tri(a, b, c, shade) {
    const n = cross3(sub3(b, a), sub3(c, a));
    const i = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], shade), j = this.vert(b[0], b[1], b[2], n[0], n[1], n[2], shade), k = this.vert(c[0], c[1], c[2], n[0], n[1], n[2], shade);
    this.idx.push(i, j, k);
  }
  // 사각형 a→b→c→d (앞에서 보아 반시계). nu × nv 로 잘게 나누면 구운 빛이 부드럽다. uv = [u0, v0, u1, v1] (a 가 u0·v0, c 가 u1·v1)
  quad(a, b, c, d, shade, nu = 1, nv = 1, uv = null) {
    const n = cross3(sub3(b, a), sub3(d, a)), base = this.n;
    for (let j = 0; j <= nv; j++) {
      const t = j / nv;
      for (let i = 0; i <= nu; i++) {
        const s = i / nu, w0 = (1 - s) * (1 - t), w1 = s * (1 - t), w2 = s * t, w3 = (1 - s) * t;
        this.vert(a[0] * w0 + b[0] * w1 + c[0] * w2 + d[0] * w3, a[1] * w0 + b[1] * w1 + c[1] * w2 + d[1] * w3, a[2] * w0 + b[2] * w1 + c[2] * w2 + d[2] * w3,
          n[0], n[1], n[2], shade, uv ? uv[0] + (uv[2] - uv[0]) * s : 0, uv ? uv[1] + (uv[3] - uv[1]) * t : 0);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const p = base + j * (nu + 1) + i, q = p + nu + 1;
      this.idx.push(p, p + 1, q + 1, p, q + 1, q);
    }
  }
  // 상자: 중심 (cx, cy, cz), 크기 (w, h, d). skip 에 적힌 면('+y', '-y', '+x', '-x', '+z', '-z')은 뺀다. tess = 긴 변을 나눌 조각 길이(0 = 나누지 않음)
  box(cx, cy, cz, w, h, d, shade, { skip = '', tess = 0 } = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const cut = (len) => (tess > 0 ? Math.max(1, Math.ceil(len / tess)) : 1);
    if (!skip.includes('+y')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], shade, cut(w), cut(d));
    if (!skip.includes('-y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], shade, cut(w), cut(d));
    if (!skip.includes('+z')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], shade, cut(w), cut(h));
    if (!skip.includes('-z')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], shade, cut(w), cut(h));
    if (!skip.includes('+x')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], shade, cut(d), cut(h));
    if (!skip.includes('-x')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], shade, cut(d), cut(h));
  }
  // Y 축 둘레의 원뿔대 옆면: 높이 y0 에서 반지름 r0, y1 에서 r1. inside = 안쪽 면(법선이 축을 향한다). rows = 높이 방향 조각 수
  tube(r0, r1, y0, y1, seg, shade, { inside = false, rows = 1, a0 = 0, a1 = Math.PI * 2 } = {}) {
    const base = this.n, slope = (r0 - r1) / (y1 - y0), sign = inside ? -1 : 1;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, r = r0 + (r1 - r0) * t, y = y0 + (y1 - y0) * t;
      for (let k = 0; k <= seg; k++) {
        const a = a0 + ((a1 - a0) * k) / seg, c = Math.cos(a), s = Math.sin(a);
        this.vert(c * r, y, s * r, c * sign, slope * sign, s * sign, shade, k / seg, t);
      }
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < seg; k++) {
      const p = base + j * (seg + 1) + k, q = p + seg + 1;
      if (inside) this.idx.push(p, p + 1, q + 1, p, q + 1, q); else this.idx.push(p, q, q + 1, p, q + 1, p + 1);
    }
  }
  // Y 축에 수직인 원판(또는 고리 r0…r). up = 위를 보는 면. rings = 반지름 방향 조각 수 (빛 웅덩이처럼 색이 반지름에 따라 변할 때 늘린다)
  disc(r, y, seg, shade, { up = true, rings = 1, r0 = 0 } = {}) {
    const base = this.n, ny = up ? 1 : -1;
    for (let j = 0; j <= rings; j++) {
      const rr = r0 + ((r - r0) * j) / rings;
      for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; this.vert(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, ny, 0, shade, k / seg, j / rings); }
    }
    for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) {
      const p = base + j * (seg + 1) + k, q = p + seg + 1;
      if (up) this.idx.push(p, q + 1, q, p, p + 1, q + 1); else this.idx.push(p, q, q + 1, p, q + 1, p + 1);
    }
  }
  get triangles() { return this.idx.length / 3; }
  mesh(material, renderOrder = 0) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 4));
    if (this.uv) g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false; mesh.renderOrder = renderOrder;
    return mesh;
  }
}

// 선 모음 (선분, 색 RGBA)
export class LineSet {
  constructor(xf) { this.xf = xf; this.pos = []; this.col = []; }
  // 선분 하나. cut 조각으로 나누면 구운 빛이 선을 따라 변한다
  seg(ax, ay, az, bx, by, bz, shade, cut = 1) {
    for (let i = 0; i < cut; i++) {
      for (let e = 0; e < 2; e++) {
        const t = (i + e) / cut;
        P.set(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t).applyMatrix4(this.xf.m);
        shade(P.x, P.y, P.z, 0, 0, 0, C);
        this.pos.push(P.x, P.y, P.z); this.col.push(C[0], C[1], C[2], C[3]);
      }
    }
  }
  // 꺾은선 [x, y, z, …]. closed 면 끝을 처음에 잇는다
  poly(pts, shade, closed = false, cut = 1) {
    const n = pts.length / 3;
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = ((i + 1) % n) * 3, k = i * 3; this.seg(pts[k], pts[k + 1], pts[k + 2], pts[j], pts[j + 1], pts[j + 2], shade, cut); }
  }
  // Y 축에 수직인 원(또는 호)
  circle(r, y, seg, shade, a0 = 0, a1 = Math.PI * 2) {
    for (let k = 0; k < seg; k++) {
      const a = a0 + ((a1 - a0) * k) / seg, b = a0 + ((a1 - a0) * (k + 1)) / seg;
      this.seg(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(b) * r, y, Math.sin(b) * r, shade);
    }
  }
  // 상자의 모서리 12개. cut = 선분을 나눌 조각 길이(0 = 나누지 않음)
  box(cx, cy, cz, w, h, d, shade, { tess = 0, skip = '' } = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const cut = (len) => (tess > 0 ? Math.max(1, Math.ceil(len / tess)) : 1);
    for (const y of [y0, y1]) {
      if (skip.includes(y === y0 ? '-y' : '+y')) continue;
      this.seg(x0, y, z0, x1, y, z0, shade, cut(w)); this.seg(x1, y, z0, x1, y, z1, shade, cut(d));
      this.seg(x1, y, z1, x0, y, z1, shade, cut(w)); this.seg(x0, y, z1, x0, y, z0, shade, cut(d));
    }
    if (!skip.includes('|')) for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) this.seg(x, y0, z, x, y1, z, shade, cut(h));
  }
  get segments() { return this.pos.length / 6; }
  object(material, renderOrder = 0) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 4));
    const line = new LineSegments(g, material);
    line.frustumCulled = false; line.renderOrder = renderOrder;
    return line;
  }
}

// 점 모음 (색 RGBA)
export class PointSet {
  constructor(xf) { this.xf = xf; this.pos = []; this.col = []; }
  pt(x, y, z, shade) {
    P.set(x, y, z).applyMatrix4(this.xf.m);
    shade(P.x, P.y, P.z, 0, 0, 0, C);
    this.pos.push(P.x, P.y, P.z); this.col.push(C[0], C[1], C[2], C[3]);
  }
  get count() { return this.pos.length / 3; }
  object(material, renderOrder = 0) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 4));
    const p = new Points(g, material);
    p.frustumCulled = false; p.renderOrder = renderOrder;
    return p;
  }
}

// ── 줄을 따라 놓는 라벨
// 내 줄이 원점에서 m 미터 지점까지 닿았으면 1, 아니면 0. 닿지 않은 곳에서 '줄이 여기를 지난다'고 말하지 않기 위한 것.
export function lineReaches(app, m) {
  const reach = app.journey?.reach?.m;
  return reach === undefined || reach >= m ? 1 : 0;
}

// ── 재질 (kit 의 재질에 꼭짓점 색을 켠 것)
// 면: depth = 깊이를 쓰는 단단한 물체(선이 면 위에 또렷하도록 살짝 뒤로 민다), additive = 빛처럼 더한다, map = 글자 아틀라스 등
export function faceMaterial(app, { opacity = 1, depth = false, additive = false, map = null, test = true } = {}) {
  const m = solidMaterial(app, '#ffffff', opacity, { depthWrite: depth });
  m.vertexColors = true; m.depthTest = test;
  if (additive) m.blending = AdditiveBlending;
  if (depth) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 2; }
  if (map) m.map = map;
  return m;
}
export function lineMat(app, { opacity = 1, depth = false, additive = false, test = true } = {}) {
  const m = lineMaterial(app, '#ffffff', opacity, { additive });
  m.vertexColors = true; m.depthWrite = depth; m.depthTest = test;
  return m;
}
// 점: size 는 CSS 픽셀. map 을 주면 둥글고 부드러운 점이 된다
export function pointMat(app, size, { opacity = 1, additive = true, map = null, test = true } = {}) {
  const m = pointMaterial(app, '#ffffff', size, opacity, { colors: true, additive });
  m.depthTest = test;
  if (map) { m.map = map; m.alphaMap = null; }
  return m;
}
