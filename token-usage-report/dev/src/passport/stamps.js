// 여권 스탬프: 사다리 단계마다 하나. buildStamps 는 순수 계산, drawStamp 는 스탬프 하나의 그림(여권 패널 · 스토리 자막 · 공유 카드가 함께 쓴다).
//   state: 'reached'(닿음, date 있음) | 'next'(다음 단계: 이름과 남은 양을 보여 줌) | 'locked'(그 뒤: ??? 로 가림)
// 도안은 stamps.art.js (단계 id → 그림, 없으면 group → 그림), 네온 관 그리기는 stamps.neon.js.
import { FONT_STACK } from '../fonts.js';
import { NEON, LINE, PLAQUE, RIM, flicker, tubeWidth, strokeTube, fillDot, compile } from './stamps.neon.js';
import { STAMP_ART, artNameFor } from './stamps.art.js';

export function buildStamps(journey) {
  const total = journey.reach.tokens;
  return journey.stages.map((stage, index) => {
    const state = stage.reached ? 'reached' : stage === journey.next ? 'next' : 'locked';
    return {
      id: stage.id,
      stage,
      index,
      state,
      date: stage.date,
      missingTokens: stage.reached ? 0 : Math.max(0, stage.tokens - total),
      // 그 스탬프에 필요한 토큰 가운데 모은 몫(0..1). 닿은 단계는 1, 잠긴 단계는 0. "N 토큰 남음" 과 같은 눈금이다.
      progress: state === 'reached' ? 1 : state === 'next' && stage.tokens > 0 ? Math.min(1, total / stage.tokens) : 0,
      current: stage === journey.current, // 가장 멀리 닿은 단계
    };
  });
}

// 날짜를 그 언어의 표기로 (app.fmt). init 전(테스트)에는 날짜를 그리지 않는다. 언어가 바뀌면 캐시를 비운다.
let fmt = null, host = null;
const dayText = new Map(), yearText = new Map(), fonts = new Map(), compiled = new Map();
export function init(app) {
  fmt = app.fmt; host = app;
  app.bus.on('lang', () => { dayText.clear(); yearText.clear(); fonts.clear(); });
}
function cached(map, key, make) {
  let text = map.get(key);
  if (text === undefined) { if (map.size > 400) map.clear(); text = make(key); map.set(key, text); }
  return text;
}
const makeDay = (iso) => fmt.dateShort(iso);
const makeYear = (iso) => fmt.year(iso);
const makeFont = (px) => `600 ${px}px ${FONT_STACK}`;
const makeArt = (name) => compile(STAMP_ART[name]);
const DASH = [0.9, 2.6], SOLID = [];
const TAU = Math.PI * 2, TOP = -Math.PI / 2;
const DATE_MIN_CSS = 96; // 이보다 작게 보이는 스탬프에는 날짜를 넣지 않는다 (읽을 수 없다)

// 캔버스 픽셀과 화면(CSS) 픽셀의 비. 화면에 붙지 않은 캔버스(공유 카드)는 1 로 본다. 마지막으로 본 캔버스 하나만 기억한다.
let ratioCanvas = null, ratioWidth = 0, ratio = 1;
function pixelRatio(ctx) {
  const canvas = ctx.canvas;
  if (!canvas) return 1;
  // 3D 무대의 오버레이는 엔진이 정한 배율을 그대로 쓴다. 영상 내보내기(고정 크기) 때는 캔버스의 화면 크기가 창을 따라가므로,
  // 화면 크기로 재면 같은 프레임이 창 크기에 따라 달라진다.
  const overlay = host?.engine?.overlay;
  if (overlay && overlay.canvas === canvas) return overlay.dpr > 0 ? overlay.dpr : 1;
  if (canvas !== ratioCanvas || canvas.width !== ratioWidth) {
    ratioCanvas = canvas; ratioWidth = canvas.width;
    ratio = canvas.clientWidth > 0 && canvas.width > 0 ? canvas.width / canvas.clientWidth : 1;
  }
  return ratio;
}

// 스탬프 하나를 2D 캔버스에 그린다. 시그니처는 확정이다 (스토리 자막과 공유 카드가 부른다).
//   stamp: buildStamps 의 항목 · x, y: 중심(캔버스 픽셀) · size: 지름(캔버스 픽셀) · ignite: 0..1 (불이 들어오는 진행. 0 = 꺼진 관, 1 = 다 켜진 모습)
//   date(선택): 'auto'(기본: 화면에서 96 px 이상으로 보이면 닿은 날짜를 아래쪽에 두 줄로) | true(크기와 상관없이 넣는다) | false(넣지 않는다: 날짜를 글자로 따로 보여 주는 화면)
//   인자만으로 그림이 정해진다(시간·난수를 읽지 않는다): 같은 인자 → 같은 픽셀. 부를 때마다 새로 만드는 객체가 없다.
//   닿지 않은 단계(next · locked)는 ignite 와 상관없이 꺼진 관으로 그린다. next 는 바깥 고리에 온 만큼(progress) 불이 들어온다.
export function drawStamp(ctx, stamp, { x, y, size, ignite = 1, date = 'auto' } = {}) {
  if (!ctx || !(size > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const state = stamp?.state ?? 'locked';
  const reached = state === 'reached', locked = state === 'locked';
  const k = ignite > 1 ? 1 : ignite > 0 ? ignite : 0;
  const lit = reached ? flicker(k) : 0;
  const name = artNameFor(stamp?.id, stamp?.stage?.group, stamp?.stage?.variant);
  const art = cached(compiled, name, makeArt);
  const pal = NEON[STAMP_ART[name].p] ?? NEON.ice;
  const settle = 1 - k, pop = reached ? 1 + 0.14 * settle * settle * settle : 1; // 찍히는 순간 조금 크게, 내려앉으며 제 크기로
  const s = (size / 100) * pop;
  const w = tubeWidth(size) / (size / 100), glow = size * 0.11;
  const dim = locked ? 0.86 : 1;
  const showDate = date !== false && reached && fmt !== null && typeof stamp.date === 'string' && (date === true || size / pixelRatio(ctx) >= DATE_MIN_CSS);
  const base = ctx.globalAlpha;

  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // 판: 어두운 원판 위에 관이 놓인다. 불이 들어오면 안쪽이 그 색으로 은은하게 밝아진다.
  ctx.globalAlpha = base * (locked ? 0.78 : 0.94);
  ctx.fillStyle = PLAQUE; ctx.beginPath(); ctx.arc(0, 0, 48, 0, TAU); ctx.fill();
  if (lit > 0) {
    ctx.fillStyle = pal.glow;
    ctx.globalAlpha = base * lit * 0.07; ctx.beginPath(); ctx.arc(0, 0, 42, 0, TAU); ctx.fill();
    ctx.globalAlpha = base * lit * 0.07; ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = base * (locked ? 0.05 : 0.09);
  ctx.strokeStyle = RIM; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.arc(0, 0, 47.6, 0, TAU); ctx.stroke();
  ctx.globalAlpha = base;

  // 바깥 고리: 닿은 스탬프는 위에서부터 시계 방향으로 한 바퀴 켜진다.
  ctx.beginPath(); ctx.arc(0, 0, 42.6, 0, TAU);
  strokeTube(ctx, null, pal, 0, w, glow, dim);
  if (reached && k > 0) {
    const sweep = k >= 0.55 ? 1 : k / 0.55;
    ctx.beginPath(); ctx.arc(0, 0, 42.6, TOP, TOP + TAU * sweep);
    strokeTube(ctx, null, pal, Math.max(lit, 0.55), w, glow, 0);
  } else if (state === 'next' && stamp.progress > 0) {
    // 다음 스탬프: 내 줄이 다가온 만큼 고리에 불이 들어오고, 그 끝에 점이 있다.
    const end = TOP + TAU * Math.min(1, stamp.progress);
    ctx.beginPath(); ctx.arc(0, 0, 42.6, TOP, end);
    strokeTube(ctx, null, LINE, 0.9, w * 0.8, glow * 0.6, 0);
    ctx.beginPath(); ctx.arc(42.6 * Math.cos(end), 42.6 * Math.sin(end), w * 0.95, 0, TAU);
    fillDot(ctx, null, LINE.hot, 1, glow * 0.6, 0);
  }
  // 안쪽 점선 고리 (소인 느낌). 작은 크기에서는 뭉개지므로 뺀다.
  if (size >= 84) {
    ctx.globalAlpha = base * (lit > 0 ? 0.16 + 0.34 * lit : 0.3 * dim);
    ctx.strokeStyle = lit > 0 ? pal.tube : '#39415a'; ctx.lineWidth = 0.55; ctx.setLineDash(DASH);
    ctx.beginPath(); ctx.arc(0, 0, 37.2, 0, TAU); ctx.stroke();
    ctx.setLineDash(SOLID); ctx.globalAlpha = base;
  }

  // 그림: 날짜를 넣을 때는 조금 줄여 위로 올린다.
  const ps = showDate ? 0.9 : 1.1, py = showDate ? -8.5 : 0;
  const pictLit = reached ? flicker(k < 0.3 ? 0 : (k - 0.3) / 0.7) : 0; // 고리보다 조금 늦게 켜진다
  ctx.save();
  ctx.translate(0, py); ctx.scale(ps, ps);
  const pw = (w / ps) * 0.94;
  if (art.a) strokeTube(ctx, art.a, pal, pictLit, pw, glow, dim);
  if (art.g) fillDot(ctx, art.g, pal, pictLit, glow, dim);
  if (art.b) strokeTube(ctx, art.b, pal.hot, pictLit, pw * 0.82, glow * 0.7, dim);
  if (art.f) fillDot(ctx, art.f, pal.hot, pictLit, glow, dim);
  ctx.restore();

  // 닿은 날짜: 월·일 한 줄, 연도 한 줄 (둘 다 app.fmt 의 표기 그대로)
  if (showDate && pictLit > 0) {
    ctx.globalAlpha = base * pictLit;
    ctx.fillStyle = pal.core; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = pal.glow; ctx.shadowBlur = glow * 0.5;
    ctx.scale(1 / s, 1 / s); // 글자는 픽셀 좌표로: 글꼴 문자열을 크기마다 하나만 만든다
    const unit = size / 100;
    ctx.font = cached(fonts, Math.round(size * 0.088), makeFont);
    ctx.fillText(cached(dayText, stamp.date, makeDay), 0, 21.5 * unit * pop);
    ctx.globalAlpha = base * pictLit * 0.8;
    ctx.font = cached(fonts, Math.round(size * 0.072), makeFont);
    ctx.fillText(cached(yearText, stamp.date, makeYear), 0, 30.5 * unit * pop);
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}
