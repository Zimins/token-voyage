// 네온 관 그리기 공통 부품. 스탬프(stamps.js)와 배지(badges.art.js)가 함께 쓴다.
// 약속: 그리는 함수는 프레임마다 불려도 객체·배열·문자열·클로저를 만들지 않는다. 경로는 한 번 만들어 두고, 색은 모두 상수다.
// 좌표: 도안은 가운데가 (0,0) 인 단위 좌표로 그리고, 부르는 쪽이 ctx.scale 로 크기를 정한다 (관 굵기도 단위 좌표).

// 관 색: tube = 관, glow = 빛무리, core = 관 속의 흰 심. hot = 같은 색의 더 뜨거운(흰) 부분: 불 켜진 창·별·점에 쓴다.
const hue = (tube, glow, core) => ({ tube, glow, core, hot: { tube: core, glow: tube, core: '#ffffff', hot: null } });
export const NEON = {
  amber: hue('#ffb070', '#ff7a2f', '#fff1e2'),   // 책상·집: 등불
  coral: hue('#ff9482', '#ff5a4d', '#ffece8'),   // 골목·동네: 가로등
  pink: hue('#ff86c8', '#ff3d9a', '#ffe9f5'),    // 도시의 밤
  green: hue('#8ff0a4', '#2fd46a', '#eafff0'),   // 땅·나라
  cyan: hue('#6fd6ff', '#1fa8ff', '#e8f8ff'),    // 지구
  silver: hue('#dbe5f3', '#8fa9d6', '#ffffff'),  // 달
  cream: hue('#ffe2b8', '#e8a35c', '#fff8ec'),   // 금성
  red: hue('#ff8468', '#ff4a2a', '#ffeae4'),     // 화성
  orange: hue('#ffa24d', '#ff6a1a', '#fff0dc'),  // 태양
  tan: hue('#f0c39a', '#c98a55', '#fff5ea'),     // 목성
  sand: hue('#e9d8bd', '#b89a6c', '#fffaf0'),    // 토성
  aqua: hue('#a5eef0', '#3fc8d0', '#effeff'),    // 천왕성
  blue: hue('#7fa2ff', '#3f66ff', '#e8eeff'),    // 해왕성
  rose: hue('#f1c4bd', '#c98a8a', '#fff3f0'),    // 명왕성
  ice: hue('#bff3ff', '#35c9ff', '#f4fdff'),     // 별·빛: 토큰 줄과 같은 색
  violet: hue('#b9a6ff', '#7a5cff', '#f1edff'),  // 은하
  magenta: hue('#ff9be0', '#d94fd0', '#ffeefb'), // 우주
  teal: hue('#7ff0dc', '#22c9ac', '#eafffb'),
  lime: hue('#cdee72', '#93c92a', '#f8ffe2'),
  gold: hue('#ffd36a', '#ffab2e', '#fff7dc'),    // 업적 전용 (실제 랭킹 데이터가 있을 때만)
};
export const LINE = NEON.ice; // 내 줄이 다가오는 표시(다음 스탬프의 진행 고리)

// 꺼진 관: 어두운 유리관과 가장자리의 옅은 빛
const UNLIT_TUBE = '#2c3346', UNLIT_EDGE = '#55607b';
export const PLAQUE = '#090c13', RIM = '#ffffff';

// 점화 밝기 곡선 (0..1 → 0..1): 번쩍 → 잠깐 어두워짐 → 켜짐 → 한 번 흔들림 → 자리 잡음. 입력만으로 정해진다.
export function flicker(k) {
  if (!(k > 0)) return 0;
  if (k >= 0.62) return 1;
  if (k < 0.10) return k * 9;                        // → 0.9
  if (k < 0.20) return 0.9 - (k - 0.10) * 7;          // → 0.2
  if (k < 0.36) return 0.2 + (k - 0.20) * 5;          // → 1
  if (k < 0.48) return 1 - (k - 0.36) * (0.35 / 0.12); // → 0.65
  return 0.65 + (k - 0.48) * (0.35 / 0.14);           // → 1
}

// 관 굵기(픽셀): 작은 크기에서도 2px 안팎으로 읽히고, 커져도 뭉툭해지지 않게 크기보다 천천히 굵어진다.
export const tubeWidth = (size) => 2.1 * Math.pow(Math.max(size, 24) / 64, 0.78);

// 관 한 줄. path 가 null 이면 ctx 에 이미 만들어 둔 경로를 쓴다. lit: 0(꺼짐)..1(켜짐), w: 굵기(단위 좌표), glow: 빛무리 반경(픽셀), dim: 꺼진 관의 진하기.
export function strokeTube(ctx, path, pal, lit, w, glow, dim = 1) {
  const base = ctx.globalAlpha;
  if (lit < 1) {
    ctx.globalAlpha = base * (1 - lit) * dim;
    ctx.lineWidth = w; ctx.strokeStyle = UNLIT_TUBE;
    if (path) ctx.stroke(path); else ctx.stroke();
    ctx.globalAlpha = base * (1 - lit) * dim * 0.55;
    ctx.lineWidth = w * 0.3; ctx.strokeStyle = UNLIT_EDGE;
    if (path) ctx.stroke(path); else ctx.stroke();
  }
  if (lit > 0) {
    ctx.shadowColor = pal.glow;
    ctx.globalAlpha = base * lit * 0.3; ctx.shadowBlur = glow;
    ctx.lineWidth = w * 2.5; ctx.strokeStyle = pal.glow;
    if (path) ctx.stroke(path); else ctx.stroke();
    ctx.globalAlpha = base * lit; ctx.shadowBlur = glow * 0.45;
    ctx.lineWidth = w; ctx.strokeStyle = pal.tube;
    if (path) ctx.stroke(path); else ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = base * lit * 0.92;
    ctx.lineWidth = w * 0.36; ctx.strokeStyle = pal.core;
    if (path) ctx.stroke(path); else ctx.stroke();
  }
  ctx.globalAlpha = base;
}

// 채운 점(창의 불빛, 별, 위성). 관과 같은 규칙으로 켜지고 꺼진다.
export function fillDot(ctx, path, pal, lit, glow, dim = 1) {
  const base = ctx.globalAlpha;
  if (lit < 1) {
    ctx.globalAlpha = base * (1 - lit) * dim;
    ctx.fillStyle = UNLIT_TUBE;
    if (path) ctx.fill(path); else ctx.fill();
  }
  if (lit > 0) {
    ctx.globalAlpha = base * lit; ctx.shadowColor = pal.glow; ctx.shadowBlur = glow * 0.7;
    ctx.fillStyle = pal.tube;
    if (path) ctx.fill(path); else ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = base;
}

// ── 경로 문자열 도우미 (SVG path). 모듈을 읽을 때 한 번만 돈다.
const r2 = (v) => Math.round(v * 100) / 100;
const rad = (deg) => (deg * Math.PI) / 180;
export const P = {
  circle: (cx, cy, r) => `M${r2(cx - r)} ${r2(cy)}a${r} ${r} 0 1 0 ${r2(2 * r)} 0a${r} ${r} 0 1 0 ${r2(-2 * r)} 0Z`,
  // 기울어진 타원 위의 점 (각도는 도, 화면 기준 시계 방향)
  at(cx, cy, rx, ry, rot, deg) {
    const c = Math.cos(rad(rot)), s = Math.sin(rad(rot)), u = rx * Math.cos(rad(deg)), v = ry * Math.sin(rad(deg));
    return [r2(cx + u * c - v * s), r2(cy + u * s + v * c)];
  },
  ellipse(cx, cy, rx, ry, rot = 0) {
    const [x0, y0] = P.at(cx, cy, rx, ry, rot, 0), [x1, y1] = P.at(cx, cy, rx, ry, rot, 180);
    return `M${x0} ${y0}A${rx} ${ry} ${rot} 1 1 ${x1} ${y1}A${rx} ${ry} ${rot} 1 1 ${x0} ${y0}Z`;
  },
  // 타원 호: a0 → a1 (도). a1 > a0 이면 시계 방향.
  arc(cx, cy, rx, ry, rot, a0, a1) {
    const [x0, y0] = P.at(cx, cy, rx, ry, rot, a0), [x1, y1] = P.at(cx, cy, rx, ry, rot, a1);
    return `M${x0} ${y0}A${rx} ${ry} ${rot} ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${x1} ${y1}`;
  },
  rect(x, y, w, h, r = 0) {
    if (!(r > 0)) return `M${x} ${y}h${w}v${h}h${-w}Z`;
    return `M${r2(x + r)} ${y}h${r2(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${r2(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${r2(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${r2(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  },
  poly: (points, close = false) => `M${points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}${close ? 'Z' : ''}`,
  // 네 갈래 반짝임 (옆구리가 오목한 별)
  spark: (cx, cy, r, ry = r) => `M${cx} ${r2(cy - ry)}Q${cx} ${cy} ${r2(cx + r)} ${cy}Q${cx} ${cy} ${cx} ${r2(cy + ry)}Q${cx} ${cy} ${r2(cx - r)} ${cy}Q${cx} ${cy} ${cx} ${r2(cy - ry)}Z`,
  // 정다각형 (꼭짓점 하나가 rot 도 방향)
  ngon(cx, cy, r, sides, rot = -90) {
    const pts = [];
    for (let i = 0; i < sides; i++) pts.push([cx + r * Math.cos(rad(rot + (360 / sides) * i)), cy + r * Math.sin(rad(rot + (360 / sides) * i))]);
    return P.poly(pts, true);
  },
  // 로그 나선 한 가닥 (은하 팔)
  spiral(cx, cy, r0, r1, a0, sweep, steps = 28) {
    const pts = [];
    for (let i = 0; i <= steps; i++) { const t = i / steps, r = r0 * Math.pow(r1 / r0, t), a = rad(a0 + sweep * t); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a) * 0.82]); }
    return P.poly(pts);
  },
  // 지도 핀: 머리(원)와 아래 꼭짓점
  pin: (cx, cy, r) => `M${cx} ${r2(cy + 2.3 * r)}C${r2(cx - 0.45 * r)} ${r2(cy + 1.4 * r)} ${r2(cx - r)} ${r2(cy + 0.75 * r)} ${r2(cx - r)} ${cy}A${r} ${r} 0 1 1 ${r2(cx + r)} ${cy}C${r2(cx + r)} ${r2(cy + 0.75 * r)} ${r2(cx + 0.45 * r)} ${r2(cy + 1.4 * r)} ${cx} ${r2(cy + 2.3 * r)}Z`,
  // 박공지붕 집: 바닥 가운데 cx, 바닥 y, 폭, 벽 높이, 지붕 높이
  house: (cx, base, w, wall, roof) => `M${r2(cx - w / 2)} ${base}V${r2(base - wall)}L${cx} ${r2(base - wall - roof)}L${r2(cx + w / 2)} ${r2(base - wall)}V${base}`,
  dots: (list, r) => list.map(([x, y, rr]) => P.circle(x, y, rr ?? r)).join(''),
};

// 경로 문자열 → Path2D. 처음 그릴 때 한 번 만든다 (Path2D 는 브라우저에만 있다).
export function compile(art) {
  const make = (d) => (d ? new Path2D(d) : null);
  return { a: make(art.a), b: make(art.b), f: make(art.f), g: make(art.g) };
}
