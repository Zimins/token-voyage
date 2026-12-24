// 비밀 손님 일곱의 그림 (MISSIONS.md). 도장과 같은 네온 관 선화이고, 몸은 어둡게 채워 밝은 장면 위에서도 읽힌다.
//   drawVisitor(ctx, id, { x, y, size, out, wave, time, edge })
//     x · y   그림 상자(한 변 size 픽셀)의 가운데. 네온의 빛무리는 상자 밖으로 조금 번진다
//     out     0(숨음) … 1(다 나옴, 기본). 저마다 앞에 둔 것(덤불 · 지붕 · 달 · 바위 · 별 · 책) 뒤에서 나온다
//     wave    0 … 1: 손 흔들기의 진행 (0 과 1 은 가만히 있는 자세). 흔드는 동안 웃는다
//     time    초: 두리번거리기 · 눈 깜빡임 · 비상등. 주지 않으면 가만히 있는다
//     edge    'lamp' 만: 화면에 보이는 모서리의 기울기(라디안). 주면 (x, y + LAMP_CUT × size) 를 지나는 그 선 아래로는 몸을 그리지 않는다 (노트북 뒤)
// 인자만으로 그림이 정해지고, 부를 때마다 새로 만드는 객체가 없다. 여권(찾은 손님)도 이 함수로 그린다.
// 좌표: 가운데가 (0,0) 이고 한 변이 100 인 상자. 색은 모두 상수다.
import { NEON, P, strokeTube, tubeWidth } from '../passport/stamps.neon.js';
import { clamp, lerp, outBack, smoothstep } from '../util/ease.js';

export const VISITOR_IDS = ['lamp', 'hedge', 'roof', 'farside', 'belt', 'proxima', 'between'];
export const LAMP_CUT = 0.27; // 'lamp' 이 모서리 뒤에 서는 높이 (상자의 가운데에서 아래로, size 의 배수)

const TAU = Math.PI * 2;
// 경로는 처음 그릴 때 한 번 Path2D 로 만든다 (Path2D 는 브라우저에만 있다)
const D = {
  lamp: {
    body: 'M-30 50C-40 30 -31 4 -14 -13C-6 -21 -4 -30 5 -38C5 -28 9 -20 16 -13C33 4 40 30 30 50Z', curl: 'M5 -38C9 -46 19 -45 18 -38C17.500 -34 12 -34 12.500 -38',
    glass1: P.rect(-23, -8, 21, 15, 4.5), glass2: P.rect(4, -8, 21, 15, 4.5), bridge: 'M-2 -2Q1 -5 4 -2M-23 -3L-27 -6M25 -3L29 -6',
    paper: 'M-13 17L14 15L16 45Q16 51 10 51Q5 51 5.500 46L5 43L-11 44Z', text: 'M-8 22.500L8 21.300M-8 27.500L4 26.700M-8 32.500L10 31.300M-8 37.500L5 36.600',
    clip: 'M7 12V21.500a2.600 2.600 0 0 0 5.200 0V10.500a4 4 0 0 0 -8 0V20', hand: 'M-19 27C-19 21 -12 20 -11 24.500C-10 29 -16 32 -19 27Z', arm: 'M0 0C3 -8 2 -14 5 -19M5 -19L1 -24M5 -19L6.500 -25.500M5 -19L11 -22.500',
  },
  hedge: {
    body: 'M-15 50C-22 24 -13 14 -12 3C-11 -9 -7 -15 0 -15C7 -15 11 -9 12 3C13 14 22 24 15 50Z',
    stalk1: 'M-5 -14C-7 -21 -13 -22 -14 -30', stalk2: 'M5 -14C6 -18 10 -20 11 -24',
    leaf: 'M1 -15C-4 -24 1 -31 8 -32C9 -25 7 -19 1 -15ZM1 -15L5 -27',
    map: 'M-25 1L-9 6L8 0L25 5V27L8 22L-9 28L-25 23Z', fold: 'M-9 6V28M8 0V22', route: 'M-20 18C-14 9 -10 22 -3 17S7 6 12 11', cross: 'M15 10L21 16M21 10L15 16',
    bush: 'M-46 50C-50 41 -44 34 -37 36C-37 27 -27 24 -22 30C-19 22 -7 21 -3 28C1 20 13 20 17 27C22 22 33 25 34 33C43 30 50 40 46 50Z',
    leaves: 'M-34 43q3 -4 6 0M-20 38q3 -4 6 0M-4 42q3 -4 6 0M10 36q3 -4 6 0M25 42q3 -4 6 0M-12 47q2.500 -3 5 0M34 46q2.500 -3 5 0', arm: 'M0 0C6 -5 7 -12 7 -18M7 -18L3 -23.500M7 -18L8 -25M7 -18L13 -22',
  },
  roof: {
    hull: 'M-41 3C-34 -7 -16 -10 0 -10C16 -10 34 -7 41 3C35 12 17 16 0 16C-17 16 -35 12 -41 3Z', rim: 'M-41 3C-26 9 26 9 41 3', dome: 'M-19 -9C-19 -39 19 -39 19 -9', domeLine: 'M-19 -9C-8 -5.500 8 -5.500 19 -9',
    pilot: 'M-11 -7.500C-12 -24 -7 -28 0 -28C7 -28 12 -24 11 -7.500Q0 -5 -11 -7.500Z', leg: 'M16 14L21 27M15 28.500L27 26', dent: 'M-31 -5L-27 1L-23 -4L-19 2',
    cone: 'M-5 0L-1.200 -14H1.200L5 0ZM-8 0H8', coneBand: 'M-3.300 -5H3.300M-2.200 -9.500H2.200',
    roofs: 'M-46 50V22H-15V50ZM-15 50V41H4V50M4 50V31H46V50Z', tops: 'M-25 22V15H-19V22M36 31V20M31.500 23.500H40.500M33.500 20H38.500M10 31V27H17V31', arm: 'M0 0C4 -5 5 -9 5 -14M5 -14L1.500 -19M5 -14L6 -20.500M5 -14L10.500 -17.500',
  },
  farside: {
    head: 'M-1 34C-6 10 -8 -26 14 -26C37 -26 38 8 34 34Z', horns: 'M4 -23C2 -29 -1 -31 -4 -31M25 -23C27 -30 31 -32 34 -31',
    pole: 'M-25 26V-15', board: P.rect(-42, -45, 33, 30, 3), alien: 'M-34 -32.500C-35 -44 -16 -44 -17 -32.500C-17.500 -26 -21.500 -20 -25.500 -20C-29.500 -20 -33.500 -26 -34 -32.500Z', alienEyes: `${P.ellipse(-29.5, -31.5, 3, 1.8, 40)}${P.ellipse(-21.5, -31.5, 3, 1.8, -40)}`, slash: 'M-38 -19.500L-13 -40.500',
    moon: P.circle(-8, 27, 23), craters: `${P.circle(-16, 22, 5)}${P.circle(-1, 34, 4)}${P.circle(-14, 38, 2.600)}`, fingers: 'M2 8.500q-1 5 2 6.500M8 12q-2 4.500 1 6.500M12.500 17q-3 3.500 -1 6.500', grip: P.circle(-25, 8, 4.200), arm: 'M0 0C6 -5 7 -12 6 -18M6 -18L1.500 -23M6 -18L7 -25M6 -18L12 -22',
  },
  belt: {
    body: 'M-17 26C-23 6 -19 -16 -3 -17C13 -18 19 4 15 26Z', shell: 'M-8 -17C-11 -25 -8 -31 -3 -34', bobble: P.circle(-2, -37, 3.200), scarf: 'M-19 5C-9 11 5 11 16 4',
    jar: 'M-43 26V8Q-43 4 -40 3V0H-25V3Q-22 4 -22 8V26Z', lid: 'M-42 -1.500H-23',
    pole: 'M8 14L22 -17', hoop: P.ellipse(28, -30, 13, 6.500, -28), net: 'M16.700 -24C18 -13 28 -7 32 -11C37 -16 39 -27 39.400 -36M22 -24L31 -12M28 -24L23 -13.500M34.500 -27L26 -10M38 -30L35 -17',
    rock: 'M-47 31L-38 22L-22 24L-8 19L12 23L30 20L46 30L43 41L27 48L4 46L-18 50L-38 44Z', craters: 'M-30 32q6 -5 11 0M4 34q7 -6 13 0M-8 42q4 -3 8 0M28 37q4 -3 8 0', leg1: 'M-8 24C-9 31 -13 33 -16 32', leg2: 'M7 24C8 31 12 33 15 31',
  },
  proxima: {
    body: 'M-11 -13C-10 -30 26 -30 27 -13C28 2 34 24 31 47H-14C-17 24 -12 2 -11 -13Z', beard: 'M-10 2C-13 20 -4 34 8 46C20 34 29 20 26 2C20 7 15 5 8 2C1 5 -4 7 -10 2Z', strands: 'M0 12Q2 24 7 34M8 9V28M16 12Q14 24 10 32', brows: 'M-7 -15.500Q-2 -20 3 -16M13 -16Q18 -20 23 -15.500',
    mast: 'M9 -26V-34', dish: 'M-6 -46C-4 -33 14 -29 23 -37Z', feed: 'M9 -40L13 -47', feedDot: P.circle(13.500, -48, 2),
    star: P.circle(-23, 24, 17), rays: 'M-23 1V-4M-39 8L-43 4M-46 24H-50M-39 40L-43 44M-7 8L-3 4',
    letter: 'M17 9L42 4L46 23L21 28Z', flap: 'M17 9L32 18L42 4', heart: 'M31.500 23.500l-3.300 -2.200a2 2 0 0 1 2.600 -3a2 2 0 0 1 3.100 1.800z', arm: 'M0 0C6 -5 8 -11 7 -18M7 -18L3 -23.500M7 -18L8 -25M7 -18L13 -22',
  },
  between: {
    head: 'M-24 26C-31 -12 -21 -36 0 -36C21 -36 31 -12 24 26Z', cap: 'M-26 -14C-26 -50 26 -50 26 -14', cup1: P.rect(-33, -17, 11, 20, 5), cup2: P.rect(22, -17, 11, 20, 5),
    legs: 'M-20 40C-26 44 -18 47 -23 51M-7 42C-12 46 -4 48 -8 52M7 42C12 46 4 48 8 52M20 40C26 44 18 47 23 51',
    left: 'M0 14C-10 6 -27 5 -41 9V41C-27 37 -10 38 0 45Z', right: 'M0 14C10 6 27 5 41 9V41C27 37 10 38 0 45Z', spiral: P.spiral(-21, 24, 1.500, 9, 0, 420), spiral2: P.spiral(-21, 24, 1.500, 9, 180, 420), lines: 'M10 18Q21 13.500 33 15M10 25Q21 20.500 33 22M10 32Q18 29 25 28.500',
    mouth: P.circle(-0.5, 5.5, 2.600), shh: 'M3 17V-1.500M3 12Q9 11 9 17', arm: 'M0 0C5 -6 6 -12 5 -19M5 -19L1 -24M5 -19L6 -26M5 -19L11 -23',
  },
};
const made = {};
const shapes = (id) => made[id] ?? (made[id] = Object.fromEntries(Object.entries(D[id]).map(([k, d]) => [k, new Path2D(d)])));

// 지금 그리는 것의 상태. drawVisitor 가 채우고 아래 도우미들이 읽는다.
let c = null, W = 1, G = 1, T = 0, K = 0, SWING = 0, SHUT = false;
const tube = (path, pal, w = 1) => strokeTube(c, path, pal, 1, W * w, G);
const fill = (path, color) => { c.fillStyle = color; c.fill(path); };
const line = (path, color, w = 0.5) => { c.strokeStyle = color; c.lineWidth = W * w; c.stroke(path); };
const EYE = '#f5fbff', PUPIL = '#0a0d16';

// 눈 하나: 흰자 · 눈동자(dx, dy 는 -1 … 1) · lid 0 … 1 은 졸린 눈꺼풀. 웃으면(K) 눈이 활처럼 휜다.
function eye(x, y, r, dx, dy, lid = 0, skin = PUPIL) {
  c.beginPath();
  if (K > 0.35 || SHUT) {
    if (K > 0.35) c.arc(x, y + r * 0.35, r * 0.8, Math.PI * 1.1, Math.PI * 1.9); else { c.moveTo(x - r * 0.8, y); c.lineTo(x + r * 0.8, y); }
    c.strokeStyle = EYE; c.lineWidth = Math.max(W * 0.75, r * 0.3); c.stroke();
    return;
  }
  c.arc(x, y, r, 0, TAU); c.fillStyle = EYE; c.fill();
  c.beginPath(); c.arc(x + dx * r * 0.42, y + dy * r * 0.42, r * 0.5, 0, TAU); c.fillStyle = PUPIL; c.fill();
  c.beginPath(); c.arc(x + dx * r * 0.42 + r * 0.17, y + dy * r * 0.42 - r * 0.19, r * 0.15, 0, TAU); c.fillStyle = EYE; c.fill();
  if (lid > 0) {
    const a = Math.asin(clamp(1 - lid * 2, -1, 1));
    c.beginPath(); c.arc(x, y, r * 1.06, Math.PI + a, TAU - a); c.closePath(); c.fillStyle = skin; c.fill();
  }
}
const dot = (x, y, r, color) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = color; c.fill(); };
// 팔: 어깨 (x, y) 에서 위로 뻗은 경로를 돌린다. 쉴 때는 rest 만큼 내려와 있고, 흔들 때 올라와 좌우로 움직인다.
function arm(path, pal, x, y, rest, raised = 0.25, w = 1) {
  c.save(); c.translate(x, y); c.rotate(lerp(rest, raised, K) + SWING); tube(path, pal, w); c.restore();
}
// 두리번거리기: 대부분 이쪽(화면 밖의 사람)을 보고, 이따금 옆을 본다
const glance = (period, shift = 0) => { const t = ((T + shift) % period) / period; return smoothstep(0.62, 0.66, t) * (1 - smoothstep(0.8, 0.84, t)) - smoothstep(0.86, 0.9, t) * (1 - smoothstep(0.96, 1, t)) * 0.8; };

// 앞에 둔 것 뒤에서 나오는 몸. (dx, dy) 는 숨었을 때의 자리, small 은 그때의 크기, cut 이 있으면 그 높이 아래로는 그리지 않는다.
function hide(out, dx, dy, small, px, py, cut) {
  if (cut != null) { c.beginPath(); c.rect(-90, -110, 180, 110 + cut); c.clip(); }
  const k = 1 - out, s = lerp(1, small, k);
  c.translate(px + dx * k, py + dy * k); c.scale(s, s); c.translate(-px, -py);
}

const DRAW = {
  // 노트북 뒤의 독서가: 큰 안경을 쓰고, 긴 종이에 뽑은 프롬프트를 읽는다
  lamp(p, out, edge) {
    const read = ((T * 0.9) % 1) * 2 - 1, up = smoothstep(2.4, 2.6, T % 5.2) * (1 - smoothstep(4.4, 4.6, T % 5.2)), looking = T === 0 ? 1 : up;
    c.save();
    if (edge != null || out < 1) {
      const a = edge ?? 0, y = LAMP_CUT * 100, s = Math.sin(a) * 90, h = Math.cos(a) * 90;
      c.beginPath(); c.moveTo(-h, y - s); c.lineTo(h, y + s); c.lineTo(h + 60, y + s - 200); c.lineTo(-h - 60, y - s - 200); c.closePath(); c.clip();
    }
    c.translate(0, (1 - out) * 74);
    arm(p.arm, NEON.lime, 28, 14, 2.7, 0.45);
    fill(p.body, '#141c0b'); tube(p.curl, NEON.lime, 0.8); tube(p.body, NEON.lime);
    fill(p.glass1, '#06090c'); fill(p.glass2, '#06090c');
    eye(-12.5, -0.5, 6.2, lerp(read * 0.9, 0, looking), lerp(0.75, 0.05, looking)); eye(14.5, -0.5, 6.2, lerp(read * 0.9, 0, looking), lerp(0.75, 0.05, looking));
    tube(p.glass1, NEON.silver, 0.62); tube(p.glass2, NEON.silver, 0.62); tube(p.bridge, NEON.silver, 0.5);
    c.restore();
    // 종이는 모서리 앞으로 흘러내린다
    const down = smoothstep(0.55, 1, out);
    if (down > 0) {
      c.save(); c.translate(0, 17); c.scale(1, down); c.translate(0, -17);
      fill(p.paper, '#e8eef2'); line(p.text, '#55657a', 0.62); line(p.clip, '#ff7b9c', 0.6);
      c.restore();
      c.globalAlpha *= down; fill(p.hand, '#141c0b'); tube(p.hand, NEON.lime, 0.7);
    }
  },
  // 봄부터 길을 잃은 이: 두 눈이 서로 다른 쪽을 보고, 지도는 거꾸로다
  hedge(p, out) {
    c.save(); hide(out, 0, 78, 1, 0, 0, 42);
    arm(p.arm, NEON.pink, 13, 6, 2.5, 0.45);
    tube(p.stalk1, NEON.pink, 0.9); tube(p.stalk2, NEON.pink, 0.9);
    fill(p.body, '#260c1b'); tube(p.body, NEON.pink);
    fill(p.leaf, '#123018'); tube(p.leaf, NEON.green, 0.6);
    const g = glance(3.4);
    dot(-14, -36, 9.4, '#260c1b'); eye(-14, -36, 8, -0.75 + g, -0.3); dot(12, -29, 7.6, '#260c1b'); eye(12, -29, 6.2, 0.8 - g, 0.35);
    c.beginPath(); c.arc(-14, -36, 9.4, 0, TAU); tube(null, NEON.pink, 0.8); c.beginPath(); c.arc(12, -29, 7.6, 0, TAU); tube(null, NEON.pink, 0.8);
    fill(p.map, '#e9dfc8'); line(p.fold, '#b49f78', 0.45); c.setLineDash(DASH); line(p.route, '#2b7a8c', 0.75); c.setLineDash(NONE); line(p.cross, '#e0453a', 0.95);
    c.restore();
    fill(p.bush, '#0c2213'); tube(p.bush, NEON.green); line(p.leaves, '#5fbf7a', 0.55);
  },
  // 옥상 사이에 비스듬히 낀 접시: 비상등을 켜 두면 된다고 믿는다. 안테나 자리에는 주워 온 고깔
  roof(p, out) {
    const lamp = T === 0 || (T * 1.5) % 1 < 0.55;
    c.save(); hide(out, -16, 78, 1, 0, 0, 44);
    c.translate(0, -4); c.rotate(-0.24 + SWING * 0.12); c.translate(0, 1 + Math.sin(T * 2.1) * 0.5);
    tube(p.leg, NEON.cyan, 0.8);
    c.fillStyle = 'rgba(111,214,255,0.12)'; c.fill(p.dome);
    arm(p.arm, NEON.coral, 9, -20, 2.3, 0.6, 0.75);
    fill(p.pilot, '#2a100c'); tube(p.pilot, NEON.coral, 0.8); eye(0, -18, 6.4, glance(2.8) * 0.9, 0.15);
    tube(p.dome, NEON.cyan, 0.75);
    fill(p.hull, '#0a1b28'); tube(p.hull, NEON.cyan); line(p.rim, '#3f8fb8', 0.45); line(p.dent, '#bfeaff', 0.55);
    for (let i = 0; i < 5; i++) dot(-26 + i * 13, 6.5 + (i === 0 || i === 4 ? -0.6 : 1.4), 2.3, i === 0 || i === 4 ? (lamp ? '#ffc46b' : '#4a3214') : '#6fd6ff');
    if (lamp) { c.shadowColor = '#ff9a2f'; c.shadowBlur = G * 1.4; dot(-26, 5.9, 2.8, '#ffd08a'); dot(26, 5.9, 2.8, '#ffd08a'); c.shadowBlur = 0; }
    c.save(); c.translate(-3, -31.5); c.rotate(-0.3); fill(p.cone, '#3a1605'); tube(p.cone, NEON.orange, 0.7); line(p.coneBand, '#fff0dc', 0.7); c.restore();
    c.restore();
    fill(p.roofs, '#160f18'); tube(p.tops, NEON.pink, 0.6); tube(p.roofs, NEON.pink, 0.9);
    for (let i = 0; i < 6; i++) dot(i < 3 ? -39 + i * 8.5 : 14 + (i - 3) * 11, i < 3 ? 33 : 41, 1.9, i === 1 || i === 4 ? '#3b2a35' : '#ffcf8f');
  },
  // 달 뒤의 이: 여기에는 아무도 없다는 팻말을 직접 들고 있다
  farside(p, out) {
    c.save(); hide(out, -20, 24, 0.42, 14, 6);
    c.save(); c.translate(-25, 12); c.rotate(-0.1 + SWING * 0.3); c.translate(25, -12);
    tube(p.pole, NEON.silver, 0.8); fill(p.board, '#12141f'); tube(p.board, NEON.silver, 0.8); fill(p.alien, '#b9a6ff'); fill(p.alienEyes, '#12141f'); line(p.slash, '#12141f', 1.9); tube(p.slash, NEON.red, 1);
    c.restore();
    arm(p.arm, NEON.violet, 33, 8, 2.7, 0.3);
    tube(p.horns, NEON.violet, 0.8); fill(p.head, '#17122b'); tube(p.head, NEON.violet);
    const g = glance(2.6) || -0.15; // 세 눈이 나란히 눈치를 본다
    eye(3, -8, 4.6, g, 0.2); eye(14.5, -11, 5.6, g, 0.2); eye(26, -8, 4.6, g, 0.2);
    c.restore();
    fill(p.moon, '#23262f'); tube(p.moon, NEON.silver); line(p.craters, '#7f8ba3', 0.5);
    if (out > 0.8) { c.globalAlpha *= smoothstep(0.8, 1, out); tube(p.fingers, NEON.violet, 0.9); dot(-25, 8, 4.4, '#17122b'); tube(p.grip, NEON.violet, 0.7); }
  },
  // 소행성을 타고 다니며 잃어버린 쌍반점을 모으는 이
  belt(p, out) {
    c.save(); hide(out, 0, 62, 1, 0, 0, 34);
    const bob = Math.sin(T * 2.4) * 1.6;
    c.save(); c.translate(8, 14); c.rotate(SWING * 0.7 - K * 0.1); c.translate(-8, -14);
    tube(p.pole, NEON.sand, 0.8); line(p.net, 'rgba(233,246,255,0.62)', 0.35); tube(p.hoop, NEON.silver, 0.7);
    c.restore();
    tube(p.shell, NEON.orange, 0.8); fill(p.bobble, '#ffa24d');
    fill(p.body, '#2a1406'); tube(p.body, NEON.orange); tube(p.scarf, NEON.aqua, 0.8);
    eye(-8, -6, 5.4, 0.55, -0.4 - bob * 0.1); eye(6, -7, 5.4, 0.55, -0.4 - bob * 0.1, 0.42, '#2a1406');
    dot(8, 14, 3.4, '#ffa24d');
    c.restore();
    if (out > 0.7) { c.save(); c.globalAlpha *= smoothstep(0.7, 1, out); c.translate(-29, -27 + bob); c.rotate(-0.2); semicolon(0, 0, 1.6, '#bff3ff'); c.restore(); }
    c.save(); c.globalAlpha *= smoothstep(0.35, 0.7, out); fill(p.jar, 'rgba(12,30,40,0.82)'); semicolon(-37, 17, 0.95, '#bff3ff'); semicolon(-28.5, 18, 0.95, '#ffe2b8'); semicolon(-32.5, 10, 0.95, '#ff9be0'); tube(p.jar, NEON.aqua, 0.7); tube(p.lid, NEON.sand, 1.1); c.restore();
    fill(p.rock, '#211b16'); tube(p.rock, NEON.tan); line(p.craters, '#a98055', 0.55);
    if (out > 0.75) { c.globalAlpha *= smoothstep(0.75, 1, out); tube(p.leg1, NEON.orange, 0.9); tube(p.leg2, NEON.orange, 0.9); }
  },
  // 첫 메시지를 네 해 늦게 받은 이: 기다리는 동안 수염이 자랐다
  proxima(p, out) {
    c.save(); hide(out, -30, 14, 0.3, 8, 12);
    arm(p.arm, NEON.ice, -10, 4, -2.7, -0.5);
    tube(p.mast, NEON.ice, 0.8); fill(p.dish, '#0c1d26'); tube(p.dish, NEON.ice, 0.85); tube(p.feed, NEON.ice, 0.6); dot(13.5, -48, 2.2, T > 0 && (T * 0.8) % 1 < 0.2 ? '#ffffff' : '#ff8468');
    fill(p.body, '#0c1d26'); tube(p.body, NEON.ice);
    eye(-1, -8, 5.6, 0.55 - glance(3.8) * 0.5, 0.5, 0.3, '#0c1d26'); eye(17, -8, 5.6, 0.55 - glance(3.8) * 0.5, 0.5, 0.3, '#0c1d26');
    fill(p.beard, '#dbe5f3'); line(p.strands, '#8698b4', 0.5); line(p.brows, '#f1f6fd', 1.25);
    fill(p.letter, '#f4ecdc'); line(p.letter, '#8d7a58', 0.5); line(p.flap, '#8d7a58', 0.5); fill(p.heart, '#e0453a');
    c.restore();
    c.shadowColor = '#ff4a2a'; c.shadowBlur = G * 2.6; fill(p.star, '#ff7d5c'); c.shadowBlur = 0;
    dot(-23, 24, 12.5, '#ffb59d'); dot(-24, 23, 7, '#ffe0d2'); tube(p.rays, NEON.red, 0.7);
  },
  // 은하 사이에서 책을 읽는 이: 귀마개를 했고, 말을 걸면 손가락부터 든다
  between(p, out) {
    c.save(); c.translate(0, Math.sin(T * 1.4) * 1.4);
    if (out > 0.5) { c.save(); c.globalAlpha *= smoothstep(0.5, 0.9, out); tube(p.legs, NEON.magenta, 0.9); c.restore(); }
    c.save(); hide(out, 0, 56, 1, 0, 0, 34);
    fill(p.head, '#240f2b'); tube(p.head, NEON.magenta); tube(p.cap, NEON.teal, 0.8);
    fill(p.cup1, '#0b2a26'); tube(p.cup1, NEON.teal, 0.8); fill(p.cup2, '#0b2a26'); tube(p.cup2, NEON.teal, 0.8);
    const page = T > 0 ? smoothstep(2.6, 2.8, T % 4.6) * (1 - smoothstep(4.1, 4.3, T % 4.6)) : 0; // 잠깐 책으로 눈을 돌린다
    eye(-10, -9, 7.6, 0, lerp(0.1, 0.85, page), 0.44, '#240f2b'); eye(10, -9, 7.6, 0, lerp(0.1, 0.85, page), 0.44, '#240f2b'); if (K < 0.35) line(p.mouth, '#ff9be0', 0.6);
    c.restore();
    if (out > 0.75 && K < 0.5) { c.save(); c.globalAlpha *= smoothstep(0.75, 1, out); tube(p.shh, NEON.magenta, 1.15); c.restore(); }
    fill(p.left, '#121a3d'); fill(p.right, '#121a3d'); tube(p.left, NEON.blue); tube(p.right, NEON.blue);
    line(p.spiral, '#c9d6ff', 0.6); line(p.spiral2, '#c9d6ff', 0.6); line(p.lines, '#6f86d8', 0.55);
    if (K > 0.02) { c.globalAlpha *= Math.min(1, K * 3); arm(p.arm, NEON.magenta, 37, 10, 1.2, 0.25); }
    c.restore();
  },
};
const DASH = [3, 2.4], NONE = [];
// 쌍반점 하나 (글꼴을 쓰지 않는다)
function semicolon(x, y, k, color) {
  dot(x, y - 4 * k, 2 * k, color); dot(x, y + 2.6 * k, 2 * k, color);
  c.beginPath(); c.moveTo(x + 1.9 * k, y + 2.4 * k); c.quadraticCurveTo(x + 2 * k, y + 6.4 * k, x - 1.6 * k, y + 8 * k); c.quadraticCurveTo(x + 0.4 * k, y + 5.6 * k, x, y + 4 * k); c.closePath(); c.fillStyle = color; c.fill();
}

export function drawVisitor(ctx, id, { x, y, size, out = 1, wave = 0, time = 0, edge = null } = {}) {
  if (!ctx || !Object.hasOwn(DRAW, id) || !(size > 0) || !(out > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const unit = size / 100;
  c = ctx; W = tubeWidth(size) / unit; G = size * 0.07; T = time > 0 ? time : 0;
  K = smoothstep(0, 0.14, wave) * (1 - smoothstep(0.86, 1, wave)); SWING = K * Math.sin(wave * TAU * 3.5) * 0.34;
  SHUT = T > 0 && (T + 0.9) % 3.1 < 0.13;
  ctx.save();
  ctx.translate(x, y); ctx.scale(unit, unit);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (id === 'lamp') DRAW.lamp(shapes(id), Math.min(out, 1), edge);
  else {
    // 앞에 둔 것이 먼저 제자리에 서고(0 … 0.35), 그 뒤에서 몸이 나온다
    const prop = clamp(out / 0.35), k = out >= 1 ? 1 : outBack(prop);
    ctx.translate(0, 30); ctx.scale(k, k); ctx.translate(0, -30);
    DRAW[id](shapes(id), out >= 1 ? 1 : smoothstep(0.3, 1, out), null);
  }
  ctx.restore();
  c = null;
}
