// 스토리의 슬라이드 목록을 모델에서 만든다 (데이터가 없는 슬라이드는 뺀다). 순수 함수: 같은 app 상태면 같은 결과.
// 순서: intro · total · zoom · here · books · model · agents · records · rank · beyond · summary (SPEC §6)
// 슬라이드: { id, start, duration, settle, camera: { fromLog, toLog, ease(이름 또는 함수), poseOverride? }, lines: [줄], events: [이벤트], reachTokens?, labels?, align?, exhibit?, actions?, aria }
//   줄: { style: 'context'|'hero'|'note'|'gold', text, at(슬라이드 안에서 나타나는 시각, 초), until?(사라지는 시각), swap?, count?: { value, duration } }
//     swap: true 인 줄은 바로 앞 줄(until 이 있는 줄)이 사라진 그 자리에 나온다.
//     길이는 읽는 시간에서 정한다: 어느 줄이든 다 나타난 뒤 readTime 만큼은 머문다(lasting). 번역이 길면 슬라이드도 길어진다.
//   settle: 멈춰 있을 때 보여 줄 "다 나온" 시점(슬라이드 안의 초). 건너뛰기·고정 화면이 쓴다.
//   poseOverride: { yaw?, pitch?, dist?, target?, fadeIn?, fadeOut? } — 그 슬라이드 동안 카메라 자세를 덮어쓴다(들고 나는 시간은 초, 기본 0.6).
//   reachTokens: (progress, local) => 토큰 수 — 주면 줄이 그만큼만 뻗는다(줄이 자라는 장면). 없으면 전체 도달 거리.
//     줄은 intro(책상 위에서 천천히)와 total(숫자가 구르는 동안 끝까지)에서 자란다. zoom 은 다 뻗은 줄의 끝까지 물러난다.
//   labels: false — 그 슬라이드에서는 장면의 라벨을 끈다(요약: 카드와 문장만 남긴다).
//   웹 페이지의 공유된 여행(model.undated)에는 날짜도 에이전트도 없다: 그것을 말하는 슬라이드 · 칩 · 줄을 빼고, 요약 카드 대신 짧은 목록을 놓는다.
//   랭킹 슬라이드는 app.rank?.stats 가 있을 때만 넣는다(동의했거나 #rank=mock). 'rank' 이벤트가 오면 디렉터가 타임라인을 다시 만든다.
//
// 이벤트: { at(슬라이드 안의 초), type: 'stamp'|'tag'|'ring', id, duration(초), data }
//   at 은 "불이 켜지는 순간", duration 은 켜지는 연출의 길이다. 디렉터는 그 동안만 state.events 로 내보낸다(레일 같은 다른 모듈용).
//   한번 켜진 것은 슬라이드가 끝날 때까지 남는다: story/captions.js 는 slide.events 와 state.local 로 "이미 켜진 것"까지 그린다.
//   'stamp'  id = 사다리 단계 id.  data = { name: 단계 이름, date: 닿은 날(로케일 표기, 기록이 빠졌을 수 있으면 "늦어도 …", 없으면 '') }
//            카메라가 그 단계의 고리를 지날 때 난다. captions 가 passport/stamps.js 의 drawStamp 로 큰 스탬프와 이름·날짜를 그리고, 먼저 찍힌 것은 작게 줄지어 남긴다.
//            zoom 슬라이드의 첫 스탬프(events 에서 맨 앞)는 지금 단계(journey.current)이고, 그 연출 동안 다른 이벤트는 없다.
//   'tag'    id = 그 슬라이드 안에서의 이름('days' · 'stop' · 'best').  data = { text, tone: 'line'|'gold'|'violet'|'muted' }
//            숫자가 자리를 잡은 뒤 문장 아래에 켜지는 작은 네온 칩. gold 는 업적(기록)에만 쓴다.
//   'ring'   id = 큰 이야기 고리 id(journey.rings[].id), 내 줄은 'you'.
//            data = { name, amount(토큰 수), value(내 줄의 몇 배), tone: 'violet'|'gold'|'line', lit }
//            beyond 슬라이드에서 카메라가 그 고리 앞에서 느려질 때 난다. events 안의 순서가 비교 목록의 줄 순서(작은 것부터)다.
//            captions 는 목록에서 그 줄을 켠다(켜지기 전에는 어둡다). lit: true 는 처음부터 켜져 있는 줄(내 줄)이다.
//            이미 지난 고리(journey.rings[].exceeded)는 tone 'gold', 아직 먼 고리는 'violet' 이다. 켜지는 간격은 같다: 많이 쓴 사람의 장면이 더 짧아지지 않는다.
//            고리가 RING_ROWS 개보다 많으면 pickRings 가 고른 것만 이벤트가 된다(나머지 고리는 장면에만 있다).
//
// exhibit (문장 옆에 놓는 그림, captions 가 그린다): { type, at?(나타나는 시각, 기본 0.6) … }
//   'stamps' (stamp 이벤트) · 'rings' { title, note? } (ring 이벤트) · 'list' { title, note?, rows: [{ name, value, share?(0..1 막대), color?, tone? }] }
//     note: 목록 아래의 작은 글 (한계를 밝히는 문장)
//   'gauge' { title, name, progress(0..1), note } · 'card' { size, fallback: list } (ui/share.js 의 요약 카드, 못 그리면 fallback)
// actions: { at } — 그 슬라이드에서 at 초부터 문장 아래에 단추 줄(카드 저장 · 둘러보기 · 다시 보기)을 보인다. 화면에만 있는 DOM 이고 영상에는 없다.
// aria: 화면 낭독기에 알릴 문장(줄 + 그림의 내용).
// 이름(단계·고리·모델·에이전트)은 문장 안에 끼우지 않고 쌍점 뒤나 제 줄에 둔다 (SPEC A.11).
// 모델 이름은 모두 publicModels 를 거친다: 영상으로 내보내는 그림이라 파일 경로 · 조직 · 계정 번호 · 직접 지은 이름이 들어가면 안 된다.
// 환산한 값(책·읽는 시간·몇 배)은 유효숫자 두 자리로 적는다: 환산 비율이 어림이라 더 자세히 적으면 없는 정밀도를 말하게 된다.
import { clamp, ease as easeOf, inOutSine, smoothstep } from '../util/ease.js';
import { THEME } from '../util/color.js';
import { FRAME_MARGIN, VIEW_MAX, VIEW_MIN } from '../journey.js';
import { percentTexts, percentView } from '../rank/view.js';
import { historyIncomplete, dateAbout } from '../passport/stamps.text.js';
import { publicModelName, publicModels } from '../util/names.js';
import { pageTitle } from '../web/page.js';

const DESK = 0, WIDE = 0.15;      // 책상 장면의 배율: 시작과 total 의 끝
const QUIET = 1.2;                // zoom 의 처음 이만큼은 이벤트가 없다
const HOLD = 1.5;                 // zoom 의 끝: 도착한 뒤 지금 단계의 스탬프가 켜지는 동안 머문다
const STAMP_GAP = 0.85, STAMP_LEN = 0.8, RING_LEN = 1.2, TAG_LEN = 1.2;
const RING_ROWS = 3;              // beyond 의 비교 목록에 넣는 고리 수 (내 줄은 따로: 모두 네 줄까지)
const RING_FIRST = 1.3, RING_STEP = 1.6; // 첫 고리가 켜지는 때와 그 다음 고리까지의 사이
const APPEAR = 0.3, VANISH = 0.25; // 줄이 거의 다 나타나는 데, 그리고 슬라이드 끝에서 흐려지는 데 걸리는 시간
const SPANS = [31557600, 86400, 3600, 60]; // fmt.duration 이 고르는 단위(년·일·시간·분)의 초

// 읽는 데 걸리는 시간(초): 자막의 관례대로 한글·한자·가나는 1초에 12자, 그 밖의 글자는 20자.
const WIDE_CHAR = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
export function readTime(text) { let s = 0; for (const ch of text) s += WIDE_CHAR.test(ch) ? 1 / 12 : 1 / 20; return s; }
// 슬라이드의 길이: 적어도 least 초, 그리고 어느 줄도 다 읽기 전에 사라지지 않을 만큼
const lasting = (least, lines) => lines.reduce((d, l) => Math.max(d, l.at + APPEAR + readTime(l.text) + VANISH), least);

// 어림값: 유효숫자 두 자리
const rough = (x) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(2)) : x);
// 초 단위 시간을, 화면에 쓰일 단위에서 유효숫자 두 자리가 되게
function roughSeconds(seconds) {
  for (const span of SPANS) if (seconds >= span) return rough(seconds / span) * span;
  return Math.round(seconds);
}

export function periodLabel(app) {
  const { model, fmt, t } = app;
  const period = app.settings.get('period');
  if (/^\d{4}$/.test(period)) return fmt.year(period);
  if (!model.firstDate) return t('story.period.all');
  const from = model.firstDate.slice(0, 7), to = model.lastDate.slice(0, 7);
  return from === to ? fmt.monthTitle(from) : t('story.period.range', { from: fmt.monthTitle(from), to: fmt.month(to) }); // 이 이름은 언제나 줄의 첫머리나 가운뎃점 뒤에 온다
}

// 단조 증가 이징의 역함수: fn(p) = k 인 p
function invert(fn, k) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fn(mid) < k) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
// 카메라가 log 에 이르는 시각(슬라이드 안의 초). 시작 전이면 0, 끝난 뒤면 duration.
export function arrival(camera, duration, log) {
  const span = camera.toLog - camera.fromLog;
  if (!(Math.abs(span) > 1e-9)) return 0;
  const k = (log - camera.fromLog) / span;
  return k <= 0 ? 0 : k >= 1 ? duration : invert(easeOf(camera.ease), k) * duration;
}

// 정해진 때(times)에 정해진 배율(logs)을 지나는 카메라의 이징(0..1 → 0..1). 되돌아가지 않고(단조), 중간의 점에서는 느려진다.
//   점 사이는 3차 에르미트 곡선이고, 중간 점의 기울기는 양옆 구간의 작은 쪽의 SLOW 배다. 처음과 끝은 멈춰 있다.
const SLOW = 0.3;
export function glide(times, logs) {
  const n = times.length, end = times[n - 1], from = logs[0], span = logs[n - 1] - from || 1;
  const x = times.map((t) => t / end), y = logs.map((l) => (l - from) / span);
  const slope = (i) => (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  const m = x.map((_, i) => (i === 0 || i === n - 1 ? 0 : SLOW * Math.min(slope(i - 1), slope(i))));
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let i = 0;
    while (i < n - 2 && p >= x[i + 1]) i++;
    const h = x[i + 1] - x[i], u = (p - x[i]) / h, u2 = u * u, u3 = u2 * u;
    return y[i] * (2 * u3 - 3 * u2 + 1) + h * m[i] * (u3 - 2 * u2 + u) + y[i + 1] * (3 * u2 - 2 * u3) + h * m[i + 1] * (u3 - u2);
  };
}

// 정렬된 목록에서 n 개를 고른다: 처음과 끝, 그 사이는 log 거리로 고르게
function spread(list, n) {
  if (n >= list.length) return list;
  if (n <= 1) return n === 1 ? [list[0]] : [];
  const out = [list[0]], lo = list[0].log, hi = list[list.length - 1].log;
  let from = 1;
  for (let k = 1; k < n - 1; k++) {
    const target = lo + ((hi - lo) * k) / (n - 1), last = list.length - n + k; // 뒤에 뽑을 자리는 남긴다
    let best = from;
    for (let i = from + 1; i <= last; i++) if (Math.abs(list[i].log - target) < Math.abs(list[best].log - target)) best = i;
    out.push(list[best]); from = best + 1;
  }
  out.push(list[list.length - 1]);
  return out;
}
// 비교 목록에 넣을 고리 (작은 것부터의 순서는 그대로). 많으면: 이미 지난 것은 가장 큰 것부터, 아직 먼 것은 바로 다음 것과 가장 큰 것을 꼭 넣는다.
export function pickRings(rings, limit = RING_ROWS) {
  if (rings.length <= limit) return rings;
  const passed = rings.filter((r) => r.exceeded), ahead = rings.filter((r) => !r.exceeded);
  const keep = ahead.length ? Math.min(passed.length, Math.max(1, limit - ahead.length)) : limit;
  return [...(keep > 0 ? passed.slice(-keep) : []), ...spread(ahead, limit - Math.min(keep, passed.length))];
}

export function buildTimeline(app) {
  const { model, journey, fmt, t } = app;
  const slides = [];
  let cursor = 0;
  const add = (slide) => {
    slide.start = cursor;
    if (slide.camera) { slide.camera.fromLog = clamp(slide.camera.fromLog, VIEW_MIN, VIEW_MAX); slide.camera.toLog = clamp(slide.camera.toLog, VIEW_MIN, VIEW_MAX); } // 화면이 설 수 있는 범위 안에서만
    slide.settle = slide.settle ?? Math.max(0, Math.min(slide.duration * 0.8, slide.duration - 0.6));
    slide.events = slide.events ?? [];
    slide.aria = slide.aria ?? spoken(slide);
    cursor += slide.duration;
    slides.push(slide);
  };
  // 낭독기용 문장: 줄들 다음에 그림의 내용
  const spoken = (slide) => {
    const parts = slide.lines.map((l) => l.text);
    const ex = slide.exhibit?.type === 'card' ? slide.exhibit.fallback : slide.exhibit;
    const rows = ex?.type === 'list' ? ex.rows : ex?.type === 'rings' ? slide.events.filter((e) => e.type === 'ring').map((e) => e.data) : null;
    if (rows?.length) parts.push(t('story.spoken.list', { title: ex.title, items: fmt.list(rows.map((r) => (r.amount ? t('story.spoken.ring', { name: r.name, amount: r.amount, value: r.value }) : t('story.spoken.row', { name: r.name, value: r.value })))) }));
    if (ex?.type === 'gauge') parts.push(t('story.spoken.row', { name: ex.title, value: ex.name }), ex.note);
    else if (ex?.note) parts.push(ex.note);
    for (const e of slide.events ?? []) if (e.type === 'tag') parts.push(e.data.text);
    return parts.filter(Boolean).join(' — ');
  };
  const period = periodLabel(app);
  const total = model.totals.total;
  const stageName = (s) => (t.has(s.labelKey) ? t(s.labelKey) : t(`journey.stage.${s.id}`));
  const share = (x) => fmt.percent(x, x < 0.0995 ? 1 : 0);
  const years = model.firstDate && model.lastDate && model.firstDate.slice(0, 4) !== model.lastDate.slice(0, 4);
  const day = (iso) => (years ? fmt.date(iso) : fmt.dateShort(iso)); // 짧은 날짜: 여러 해에 걸친 기록이면 해까지 적는다
  const approx = historyIncomplete(model); // 지워진 기록이 있을 수 있으면 날짜는 "늦어도 그날"이다 (여권과 같은 기준)
  const models = publicModels(model.models, t('share.card.unknownModel'));
  const modelLabel = (name) => (name === 'other' ? t('rank.other.model') : name || t('share.card.unknownModel'));
  // 알려지지 않은 이름은 맨 뒤의 한 줄('other')로 모여 있다 (publicModels). 그것뿐이면 말할 모델이 없다.
  if (models.at(-1)?.name === 'other') { const other = models.pop(); if (models.length) models.push({ ...other, name: modelLabel(other.name) }); }
  const tag = (at, id, text, tone = 'line') => ({ at, type: 'tag', id, duration: TAG_LEN, data: { text, tone } });

  if (!(total > 0)) {
    add({ id: 'intro', duration: 5, align: 'center', camera: { fromLog: DESK, toLog: DESK, ease: 'linear' }, lines: [
      { style: 'context', text: t('story.intro.kicker', { period }), at: 0.2 },
      { style: 'hero', text: t('story.empty.title'), at: 0.6 },
      { style: 'note', text: t('story.empty.note'), at: 1.2 },
    ] });
    return { slides, duration: cursor };
  }

  // 카메라가 옆으로 도는 자세. 레이어가 정한 기본 자세에서 조금만 돈다(엔진이 없으면 덮어쓰지 않는다).
  const rig = app.engine?.rig, basePose = { log: 0, yaw: 0, pitch: 0, dist: 0, target: [0, 0, 0] };
  const swing = (log, yaw, pitch = 0) => {
    if (!rig?.pose) return undefined;
    const p = rig.pose(log, basePose);
    return { yaw: p.yaw + yaw, pitch: clamp(p.pitch + pitch, 0.12, 1.4), fadeIn: 1.1, fadeOut: 1.1 };
  };

  // ── intro: 책상. 줄이 키보드에서 나와 책상 위로 조금 자란다.
  const seed = Math.min(total, journey.tokensFor(0.5 * 10 ** DESK)); // 책상 장면의 보기 반경 절반까지
  const introLines = [ // 토큰 하나가 1cm 라는 문장이 뒤의 모든 숫자를 풀이한다: 3초는 다 보인다
    { style: 'context', text: app.web ? pageTitle(app) : t('story.intro.kicker', { period }), at: 0.2 },
    { style: 'hero', text: t('story.intro.title'), at: 0.5 },
    { style: 'note', text: t('story.intro.note'), at: 1.2 },
  ], introLen = lasting(5, introLines);
  add({ id: 'intro', duration: introLen, align: 'center', camera: { fromLog: DESK, toLog: DESK, ease: 'linear' }, lines: introLines, reachTokens: (progress, local) => (app.reducedMotion ? seed : seed * smoothstep(1.0, introLen - 0.3, local)) });

  // ── total: 숫자가 굴러 올라가는 동안 줄이 책상을 벗어나 끝까지 뻗는다(로그로 자란다).
  const countAt = 0.5, countLen = 2.4, grow = Math.log(total / seed);
  // 오래된 기록이 지워졌을 수 있거나 세지 못한 도구가 있으면 합계는 하한이다: "적어도"라고 말한다.
  // 지워진 기록을 통계로 채웠으면 "약"이라고 말하고 그 까닭을 한 줄 덧붙인다.
  const totalContext = t(model.approximate ? 'story.total.contextApprox' : model.lowerBound ? 'story.total.contextAtLeast' : 'story.total.context', { period });
  // 공유받은 링크에서는 채운 값이 있었는지 알 수 없다(이름·모델·토큰만 저장한다): 늘 부정확할 수 있다고 적는다.
  const statsNote = model.approximate ? t('story.note.stats') : app.web?.kind === 'shared' ? t('story.note.shared') : null;
  const totalLines = [
    { style: 'context', text: totalContext, at: 0.2 },
    { style: 'hero', text: fmt.full(total), at: countAt, count: { value: total, duration: countLen } },
    { style: 'note', text: total >= 10000 ? t('story.total.note', { count: fmt.count(total), compact: fmt.compactLong(total) }) : t('story.total.unit', { count: total }), at: 1.2 },
    ...(statsNote ? [{ style: 'note', text: statsNote, at: 1.8 }] : []),
  ];
  const activeDays = model.undated ? null : t('story.total.days', { count: model.activeDays, n: fmt.full(model.activeDays) });
  add({ id: 'total', duration: lasting(4.6, totalLines), align: 'center', camera: { fromLog: DESK, toLog: WIDE, ease: 'inOutSine' }, lines: totalLines, events: activeDays ? [tag(countAt + countLen + 0.1, 'days', activeDays)] : [],
  reachTokens: (progress, local) => (app.reducedMotion || local >= countAt + countLen ? total : Math.min(total, seed * Math.exp(grow * smoothstep(countAt, countAt + countLen, local)))),
  aria: [totalContext, fmt.full(total), t('story.total.unit', { count: total }), activeDays, statsNote].filter(Boolean).join(' ') });

  // ── zoom (주인공 장면): 책상에서 내 도달 거리까지 한 번에 물러난다. 거리가 멀수록 조금 더 오래.
  const view = journey.viewLog, margin = FRAME_MARGIN; // 고리가 화면에 알맞게 들어오는 여유 (화면이 더 좁아질 수 없는 아주 짧은 줄에서도 같다)
  const here = journey.current, next = journey.next;
  {
    const duration = clamp(4.6 + Math.abs(view - WIDE) * 0.45, 5.6, 9.6);
    const land = duration / (duration - HOLD); // 끝나기 HOLD 초 전에 도착한다
    const camera = { fromLog: WIDE, toLog: view, ease: (p) => inOutSine(Math.min(1, p * land)) };
    const events = [];
    if (here) {
      const stamp = (s, at, len) => ({ at, type: 'stamp', id: s.id, duration: len, data: { name: stageName(s), date: s.date ? (dateAbout(model, s.date) ? t('passport.reachedAbout', { date: fmt.date(s.date) }) : approx ? t('passport.reachedBy', { date: fmt.date(s.date) }) : fmt.date(s.date)) : '' } });
      // 지금 단계: 고리가 들어올 때 켜져 슬라이드가 끝날 때까지 이어진다.
      const last = clamp(arrival(camera, duration, here.log + margin), QUIET, duration - 2);
      events.push(stamp(here, last, duration - 0.35 - last));
      // 지나온 단계: 먼 것부터 거꾸로, 서로 겹치지 않을 만큼 떨어진 것만.
      const passed = [];
      let limit = last - STAMP_GAP;
      for (let i = journey.stages.length - 1; i >= 0; i--) {
        const s = journey.stages[i];
        if (!s.reached || s === here) continue;
        const at = arrival(camera, duration, s.log + margin);
        if (at < QUIET) break;
        if (at > limit) continue;
        passed.push(stamp(s, at, STAMP_LEN)); limit = at - STAMP_GAP;
      }
      events.push(...passed.reverse());
    }
    const heroAt = clamp(duration * 0.3, 1.2, 3);
    add({ id: 'zoom', duration, settle: duration - 0.6, camera, exhibit: here ? { type: 'stamps', at: QUIET } : null, lines: [
      { style: 'context', text: t('story.zoom.context'), at: 0.3 },
      { style: 'hero', text: fmt.distance(journey.reach.m, { long: true }), at: heroAt },
      { style: 'note', text: t('story.zoom.note', { count: fmt.count(total), tokens: fmt.compactLong(total) }), at: heroAt + 0.7 },
    ], events,
    aria: [t('story.zoom.context'), fmt.distance(journey.reach.m, { long: true }), t('story.zoom.note', { count: fmt.count(total), tokens: fmt.compactLong(total) })].join(' ') });
  }

  // 여기부터는 내 도달 거리 근처에 머문다. 슬라이드마다 조금씩 다른 거리와 각도에서 본다.
  let log = view;
  const stay = (to, yaw, pitch) => { const camera = { fromLog: log, toLog: to, ease: 'inOutSine', poseOverride: swing(to, yaw, pitch) }; log = to; return camera; };

  // ── here: 줄이 끝나는 곳. 마지막으로 지난 단계와 다음 단계까지 남은 길.
  if (here || next) {
    const progress = next ? clamp(total / next.tokens) : 1; // 책상에서 다음 단계까지의 길 가운데 온 몫 (로그가 아니다). 여권의 스탬프 고리와 같은 눈금이다
    const missing = next ? Math.max(0, next.tokens - total) : 0;
    const gauge = next ? { type: 'gauge', at: 0.9, title: t('story.here.next'), name: stageName(next), progress, note: t('story.here.toGo', { count: fmt.count(missing), percent: fmt.percent(progress, 0), tokens: fmt.compact(missing) }) } : null;
    // 다음 단계의 고리가 가까우면 그것까지 보이게 조금 더 물러난다.
    const to = next && next.log - view < 0.42 ? clamp(next.log + 0.1, view, Math.min(VIEW_MAX, view + 0.5)) : Math.min(VIEW_MAX, view + 0.1);
    const reachedCount = journey.stages.filter((s) => s.reached).length;
    const lines = (here ? [
      { style: 'context', text: t('story.here.context'), at: 0.2 },
      { style: 'hero', text: stageName(here), at: 0.5 },
      { style: 'note', text: next ? (here.date ? t(dateAbout(model, here.date) ? 'story.here.dateAbout' : approx ? 'story.here.dateBy' : 'story.here.date', { date: fmt.date(here.date) }) : '') : t('story.here.end'), at: 1.0 },
    ] : [
      { style: 'context', text: t('story.here.first.context'), at: 0.2 },
      { style: 'hero', text: stageName(next), at: 0.5 },
      { style: 'note', text: t('story.here.first.note', { count: fmt.count(missing), tokens: fmt.compact(missing) }), at: 1.1 },
    ]).filter((l) => l.text);
    add({ id: 'here', duration: lasting(4.6, lines), camera: stay(to, 0.26, 0.04), exhibit: gauge, lines,
      events: here ? [tag(1.5, 'stop', t('story.here.count', { n: fmt.full(reachedCount), total: fmt.full(journey.stages.length) }))] : [] });
  }

  // ── books: 같은 토큰을 글로 치면. 가정을 먼저 밝힌다.
  {
    const b = journey.books;
    const big = (n) => (n >= 1e6 ? fmt.compactLong(n) : fmt.full(n));
    const unit = b.novels >= 1 ? 'novels' : b.pages >= 1 ? 'pages' : 'words';
    const amount = Math.max(1, Math.round(rough(b[unit])));
    const rows = ['novels', 'pages', 'words', 'characters'].filter((k) => k !== unit && b[k] >= 1)
      .map((k) => { const v = Math.round(rough(b[k])); return { name: t(`story.books.row.${k}`), value: v >= 10000 ? fmt.compact(v) : fmt.full(v) }; });
    // 토큰의 절반 넘게가 캐시 읽기면, 새로 쓴 글의 양이 아니라는 것도 함께 밝힌다.
    const note = model.totals.r > total / 2 ? t('journey.note.cache') : null;
    const lines = [
      { style: 'context', text: t('story.books.context'), at: 0.2 },
      { style: 'hero', text: t(`story.books.${unit}`, { count: amount >= 1e6 ? fmt.count(amount) : amount, n: big(amount) }), at: 0.5 },
      { style: 'note', text: t('story.books.note', { time: fmt.duration(Math.max(1, roughSeconds(b.readingSeconds))) }), at: 1.1 },
    ];
    add({ id: 'books', duration: lasting(note ? 5.4 : 4.6, lines), camera: stay(Math.max(view - 0.12, journey.reach.log + 0.06), -0.3, -0.03), exhibit: rows.length ? { type: 'list', title: t('story.books.list'), rows, note } : null, lines });
  }

  // ── model: 가장 많이 쓴 모델과 비중, 상위 다섯.
  if (models.length) {
    const top = models[0];
    const rows = models.slice(0, 5).map((m, i) => ({ name: m.name, value: share(m.tokens / total), share: m.tokens / total, color: i === 0 ? THEME.line : '#7f93ad' }));
    const lines = [
      { style: 'context', text: t('story.model.context'), at: 0.2 },
      { style: 'hero', text: top.name, at: 0.5 },
      { style: 'note', text: models.length > 1 ? t('story.model.share', { share: share(top.tokens / total) }) : t('story.model.only'), at: 1.1 },
    ];
    add({ id: 'model', duration: lasting(4.2, lines), camera: stay(Math.min(VIEW_MAX, view + 0.06), 0.3, 0.06), exhibit: models.length > 1 ? { type: 'list', title: t('story.model.list'), rows } : null, lines });
  }

  // ── agents: 도구가 둘 이상일 때만. 다른 앱을 거쳐 쓴 것(multica-codex)은 그 도구로 합친다.
  const tools = app.series.tools(model.agents);
  if (tools.length >= 2) {
    const top = tools[0];
    const rows = tools.slice(0, 5).map((a) => ({ name: a.name, value: share(a.total / total), share: a.total / total, color: a.color }));
    const lines = [
      { style: 'context', text: t('story.agents.context', { count: tools.length, n: fmt.full(tools.length) }), at: 0.2 },
      { style: 'hero', text: top.name, at: 0.5 },
      { style: 'note', text: t('story.model.share', { share: share(top.total / total) }), at: 1.1 },
    ];
    add({ id: 'agents', duration: lasting(3.8, lines), camera: stay(Math.max(view - 0.05, journey.reach.log + 0.06), -0.24, 0.02), exhibit: { type: 'list', title: t('story.agents.list'), rows }, lines });
  }

  // ── records: 가장 바빴던 날과 가장 긴 연속 기록.
  const busiest = model.undated ? null : model.records.busiestDay;
  if (busiest) {
    const many = model.activeDays > 1, streak = model.records.longestStreak, month = model.records.busiestMonth;
    const days = (n) => t('story.records.days', { count: n, n: fmt.full(n) });
    const rows = [];
    if (many && month && model.months.length > 1) rows.push({ name: t('story.records.row.month'), value: fmt.monthTitle(month.key) });
    if (many) rows.push({ name: t('story.records.row.active'), value: days(model.activeDays) });
    const lines = [
      { style: 'context', text: t(many ? 'story.records.context' : 'story.records.onlyDay', { date: fmt.date(busiest.date) }), at: 0.2 },
      { style: 'hero', text: t('story.records.hero', { count: busiest.total >= 10000 ? fmt.count(busiest.total) : busiest.total, tokens: busiest.total >= 10000 ? fmt.compactLong(busiest.total) : fmt.full(busiest.total) }), at: 0.5 },
      { style: 'note', text: streak?.days > 1 ? t('story.records.streak', { count: streak.days, n: fmt.full(streak.days), from: day(streak.start), to: day(streak.end) }) : '', at: 1.1 },
    ].filter((l) => l.text);
    add({ id: 'records', duration: lasting(4.6, lines), camera: stay(Math.min(VIEW_MAX, view + 0.1), 0.16, -0.05), exhibit: rows.length ? { type: 'list', title: t('story.records.list'), rows } : null, lines, events: many ? [tag(1.5, 'best', app.payload?.year ? t('story.records.bestOf', { period }) : t('story.records.best'), 'gold')] : [] });
  }

  // ── rank: 순위 통계가 있을 때만. 구간과 근거를 언제나 함께 보여 준다.
  const stats = app.rank?.stats, place = percentView(stats);
  if (place) {
    const pct = percentTexts(fmt, place);
    const rows = (stats.models ?? []).slice(0, 5).map((m, i) => ({ name: modelLabel(publicModelName(m.model)), value: share(m.share), share: m.share, color: i === 0 ? THEME.violet : '#7f93ad' }));
    const basis = `rank.basis.${stats.basis}`;
    const lines = [
      { style: 'context', text: t('story.rank.context'), at: 0.2 },
      { style: 'hero', text: t('rank.top', { percent: pct.top }), at: 0.5 },
      { style: 'note', text: place.edge ? t('rank.edge', pct) : t('story.rank.band', pct), at: 1.1 },
      { style: 'note', text: t.has(basis) ? t(basis) : '', at: 1.5 },
    ].filter((l) => l.text);
    add({ id: 'rank', duration: lasting(4.8, lines), camera: stay(view, -0.18, 0.05), exhibit: rows.length > 1 ? { type: 'list', title: t('story.rank.list'), rows } : null, lines });
  }

  // ── beyond: 계속 물러난다. 큰 이야기의 고리 앞에서 하나씩 느려지며 누가 얼마나 썼는지 보여 주고, 그 뒤에 어느 줄도 닿지 못한 지평선(은하)까지.
  let horizon = null;
  for (const s of journey.stages) if (!s.reached && s.group === 'galaxy') horizon = s; // 은하 장면의 가장 먼 단계
  if (!horizon) for (const s of journey.stages) if (!s.reached) horizon = s;
  if (horizon) { // 지도 끝까지 지난 줄에는 더 물러날 곳이 없다: 이 슬라이드를 뺀다
    const to = Math.min(VIEW_MAX, Math.max(log + 0.5, horizon.log + margin));
    const picked = pickRings(journey.rings), ahead = picked.some((r) => !r.exceeded);
    const ring = (at, id, name, amount, value, tone) => ({ at, type: 'ring', id, duration: RING_LEN, data: { name, amount, value, tone, lit: id === 'you' } });
    const tokens = (n, estimate = false) => t(estimate ? 'story.beyond.tokensAbout' : 'story.beyond.tokens', { count: fmt.count(n), tokens: fmt.compactLong(n) });
    const events = [], times = [0], logs = [log]; // 카메라가 지나는 점: (때, 배율)
    picked.forEach((r, i) => {
      const at = RING_FIRST + i * RING_STEP;
      if (r.exceeded) { events.push(ring(at, r.id, t(r.labelKey), tokens(r.tokens, r.estimate), t('story.beyond.passed'), 'gold')); return; } // 내 줄 안쪽의 고리: 카메라는 그대로 간다
      events.push(ring(at, r.id, t(r.labelKey), tokens(r.tokens, r.estimate), t(r.estimate ? 'story.beyond.timesAbout' : 'story.beyond.times', { n: fmt.approx(rough(r.tokens / total), 2) }), 'violet'));
      times.push(at); logs.push(clamp(r.log + margin, logs.at(-1), to));
    });
    const mine = picked.filter((r) => r.exceeded).length;
    events.splice(mine, 0, ring(0.5, 'you', t('story.beyond.you'), tokens(total), t('story.beyond.times', { n: fmt.full(1) }), 'line'));
    // 목록이 다 켜지고 숨을 돌린 뒤에 지평선으로: 다른 줄 이야기를 하던 문장은 물러나고, 그 자리에 숫자의 문장이 온다.
    const lastRing = picked.length ? RING_FIRST + (picked.length - 1) * RING_STEP : 0.6, turn = lastRing + 1.4;
    const lines = [
      { style: 'context', text: t(ahead ? 'story.beyond.context' : picked.length ? 'story.beyond.contextPassed' : 'story.beyond.contextPlain'), at: 0.3, until: turn },
      { style: 'context', text: t('story.beyond.horizon'), at: turn, swap: true },
      { style: 'hero', text: fmt.distance(horizon.m, { long: true }), at: turn + 0.3 },
      { style: 'note', text: stageName(horizon), at: turn + 0.8 },
    ];
    const duration = lasting(turn + 3.6, lines);
    times.push(duration - 0.9, duration); logs.push(to, to);
    add({ id: 'beyond', duration, settle: duration - 0.6, camera: { fromLog: log, toLog: to, ease: glide(times, logs) }, exhibit: events.length > 1 ? { type: 'rings', at: 0.4, title: t('story.beyond.list'), note: t('journey.note.rings') } : null, lines, events });
    log = to;
  }

  // ── summary: 요약 카드로 넘긴다. 카드는 ui/share.js 가 그린다(아직 없으면 요약 목록). 그 뒤에서 카메라는 은하를 떠나 관측 가능한 우주의 끝까지 물러난다.
  {
    const reachedCount = journey.stages.filter((s) => s.reached).length;
    const rows = [{ name: t('story.summary.row.stops'), value: t('story.summary.stops', { n: fmt.full(reachedCount), total: fmt.full(journey.stages.length) }) }];
    if (models.length) rows.push({ name: t('story.summary.row.model'), value: models[0].name });
    if (busiest) rows.push({ name: t('story.summary.row.busiest'), value: day(busiest.date) });
    if (activeDays) rows.push({ name: t('story.summary.row.active'), value: t('story.records.days', { count: model.activeDays, n: fmt.full(model.activeDays) }) });
    const lines = [
      { style: 'gold', text: app.web ? pageTitle(app) : t('story.summary.title', { period }), at: 0.2 },
      { style: 'hero', text: t(model.approximate ? 'story.summary.heroApprox' : model.lowerBound ? 'story.summary.heroAtLeast' : 'story.summary.hero', { count: fmt.count(total), tokens: fmt.compact(total), distance: fmt.distance(journey.reach.m) }), at: 0.6 },
      { style: 'note', text: next ? t('story.summary.next', { count: fmt.count(Math.max(0, next.tokens - total)), stage: stageName(next), tokens: fmt.compact(Math.max(0, next.tokens - total)) }) : t('story.summary.end'), at: 1.3 },
    ];
    const duration = lasting(5.6, lines), settle = duration - 1, list = { type: 'list', title: t('story.summary.list'), rows };
    add({ id: 'summary', duration, settle, labels: false, camera: { fromLog: log, toLog: VIEW_MAX, ease: (p) => inOutSine(Math.min(1, (p * duration) / settle)) },
      exhibit: model.undated ? { ...list, at: 0.8 } : { type: 'card', at: 0.8, size: '4:5', fallback: list }, actions: { at: 2 }, lines });
  }

  return { slides, duration: cursor };
}
