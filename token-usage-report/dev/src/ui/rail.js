// 진행 레일 = 고도 사다리. 화면 끝의 가는 세로 막대 하나가 스토리의 진행이자 탐색의 배율 조절이다.
//   눈금   사다리 단계(로그 눈금). 닿은 단계는 켜지고 다음 단계들은 어둡다. 큰 이야기 고리는 작은 보라 동그라미.
//   표시   마름모 = 내 줄의 끝, 동그란 손잡이 = 지금 보는 배율, 빛나는 줄 = 원점에서 내 줄 끝까지.
//   위치   눈금은 "그것이 화면에 알맞게 들어오는 배율"(frameLog)에 둔다: 그 단계로 가면 손잡이가 눈금 위에 정확히 얹힌다.
// 탐색 모드: 슬라이더다. 끌면 배율이 따라오고, 눈금을 누르면 그 단계로 날아간다. 마우스를 올리면 그 눈금의 이름이 뜬다.
//   키: ↑ ↓ = 0.25 (Shift 와 함께 1), PageUp · PageDown = 1, Home · End = 양 끝. 값은 view.log 이고 위쪽이 큰 값이다 (SPEC A.9).
// 스토리 모드: 조작하지 않는다(탭 순서에서 빠지고 aria-disabled). 카메라가 지나간 만큼 눈금이 켜지고,
//   스탬프가 찍히는 순간(frame.story.events 의 'stamp')에는 그 눈금이 터지듯 밝아진다. 이름과 날짜는 자막 쪽의 큰 스탬프가 보여 주므로 여기서는 이름표를 띄우지 않는다.
// 프레임마다 불리는 것(onView · onFrame)은 아무것도 새로 만들지 않는다: 위치 글자는 미리 만든 표에서 고르고,
//   낭독용 글자와 이름표는 움직임이 잦아든 뒤에 한 번 고친다(flush).
import { el, on, clear } from '../util/dom.js';
import { VIEW_MIN, VIEW_MAX, frameLog } from '../journey.js';
import { clamp } from '../util/ease.js';
import { historyIncomplete, dateAbout } from '../passport/stamps.text.js';
import { stageRelation } from './explore.scale.js';
import { hexToRgb, THEME } from '../util/color.js';
import { railGlow } from '../web/signals.calc.js';

export const RAIL_STEPS = 2000; // 레일을 나누는 칸 수 (칸 하나 = 0.05%)
const SPAN = VIEW_MAX - VIEW_MIN;
const FLUSH_MS = 90, PASS_MS = 1500;
// view.log → 0(맨 위 = 가장 멀리) … RAIL_STEPS(맨 아래 = 가장 가까이)
export const railIndex = (log) => Math.round((1 - clamp((log - VIEW_MIN) / SPAN)) * RAIL_STEPS);
// 레일 위의 자리(0 = 맨 위, 1 = 맨 아래) → view.log
export const railLog = (fraction) => VIEW_MAX - clamp(fraction) * SPAN;

// 레일에 찍을 표시들: 사다리 단계와 큰 이야기 고리. 가까운 것부터. at = 그것이 화면에 알맞게 들어오는 view.log
export function buildMarks(journey) {
  const marks = [];
  for (const s of journey.stages) marks.push({ kind: 'stage', id: s.id, at: frameLog(s.log), index: 0, ref: s, node: null });
  for (const r of journey.rings) marks.push({ kind: 'ring', id: r.id, at: frameLog(r.log), index: 0, ref: r, node: null });
  for (const m of marks) m.index = railIndex(m.at);
  return marks.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === 'stage' ? -1 : 1));
}
// log 에서 tolerance(로그 단위) 안에 있는 가장 가까운 표시 (없으면 null)
export function nearestMark(marks, log, tolerance) {
  let best = null, gap = tolerance;
  for (let i = 0; i < marks.length; i++) { const d = Math.abs(marks[i].at - log); if (d <= gap) { gap = d; best = marks[i]; } }
  return best;
}
// 거리순 표시 가운데 at 이 log 이하인 것의 수. from 에서 시작해 앞뒤로만 움직인다(프레임마다 불러도 거의 일이 없다).
export function countPassed(marks, log, from = 0) {
  let n = Math.min(Math.max(from, 0), marks.length);
  while (n < marks.length && marks[n].at <= log + 1e-6) n++;
  while (n > 0 && marks[n - 1].at > log + 1e-6) n--;
  return n;
}

// 손잡이 옆 이름표와 낭독용 문장: 보기 반경을 사다리 단계의 거리와 견준 말 (explore.scale.js 의 stageRelation, 아래 줄의 읽기와 같은 답)
const NEAR_KEY = { about: 'rail.near.about', past: 'rail.near.past', short: 'rail.near.short' };
const VALUE_KEY = { about: 'rail.value.about', past: 'rail.value.past', short: 'rail.value.short' };
const PCT = []; // 칸 번호 → '12.35%'. 한 번 만들어 두고 고르기만 한다.
const NOW = []; // view.log 를 0.01 단위로 → aria-valuenow 에 넣을 글자

export function init(app) {
  if (!app.engine?.ok) return;
  const { t, fmt, engine } = app;
  if (!PCT.length) for (let i = 0; i <= RAIL_STEPS; i++) PCT.push(`${(i * 100) / RAIL_STEPS}%`);
  if (!NOW.length) for (let i = 0; i <= Math.round(SPAN * 100); i++) NOW.push((VIEW_MIN + i / 100).toFixed(2));

  const fill = el('div', { class: 'rail__fill' });
  const ticks = el('div', { class: 'rail__ticks' });
  const you = el('div', { class: 'rail__you' });
  const signals = app.web?.kind === 'signals'; // 다른 사람들의 신호만 있는 페이지: 닿은 단계도 다음 단계도 없다
  const glow = el('div', { class: 'rail__glow', hidden: true }); // 신호가 모인 높이의 빛
  const thumb = el('div', { class: 'rail__thumb' });
  const tipName = el('span', { class: 'rail__tip-name' }), tipSub = el('span', { class: 'rail__tip-sub' });
  const tip = el('div', { class: 'rail__tip' }, tipName, tipSub);
  const track = el('div', { class: 'rail__track', 'aria-hidden': 'true' }, glow, fill, ticks, thumb, you, tip);
  const rail = el('div', { class: `rail${app.frozen ? ' is-frozen' : ''}`, role: 'slider', tabindex: '-1', 'aria-orientation': 'vertical', 'aria-valuemin': String(VIEW_MIN), 'aria-valuemax': String(VIEW_MAX) }, track);
  app.dom.ui.append(rail);
  const thumbStyle = thumb.style, fillStyle = fill.style, tipStyle = tip.style;

  let marks = [], stages = [];      // 모든 표시 · 그 가운데 단계만 (둘 다 가까운 것부터)
  let reached = 0;                  // 닿은 단계 수 (stages 의 앞쪽 reached 개)
  let lit = 0, passed = 0;          // 지금 켜진 눈금 수 · 카메라가 지나친 단계 수
  let youIndex = RAIL_STEPS, hasReach = false;
  let thumbIndex = -1, fillIndex = -1, nowIndex = -1;
  let mode = app.settings.get('mode');
  let beside = false;               // 지금 슬라이드에 비교 목록이 있는가
  let tipMode = null;               // null · 'hover'(눈금 위의 마우스) · 'thumb'(끄는 중·키보드) · 'pass'(스토리에서 지나친 눈금)
  let igniting = null, ignitingNode = null;
  let drag = null, hoverMark = null;
  let dirty = false, flushTimer = 0, passTimer = 0, flushedLog = NaN;
  let quiet = false;                // 라벨을 끈 슬라이드에 있다
  const rel = { kind: '', index: -1 };

  const stageName = (s) => (t.has(s.labelKey) ? t(s.labelKey) : t(`journey.stage.${s.id}`));
  const explore = () => mode === 'explore';

  // ── 이름표
  function describe(mark) {
    const ref = mark.ref, distance = fmt.distance(ref.m, { digits: ref.digits ?? 2 });
    if (mark.kind === 'ring') {
      tipName.textContent = t(ref.labelKey);
      tipSub.textContent = t(ref.estimate ? 'rail.ringEstimate' : 'rail.ring', { count: fmt.count(ref.tokens), tokens: fmt.compact(ref.tokens), distance });
      return;
    }
    tipName.textContent = stageName(ref);
    if (signals) tipSub.textContent = distance;
    else if (ref.reached) tipSub.textContent = ref.date ? t(dateAbout(app.model, ref.date) ? 'rail.stageReachedAbout' : historyIncomplete(app.model) ? 'rail.stageReachedBy' : 'rail.stageReached', { distance, date: fmt.date(ref.date) }) : distance;
    else if (ref === app.journey.next) tipSub.textContent = t('rail.stageNext', { distance, count: fmt.count(Math.max(0, ref.tokens - app.journey.reach.tokens)), tokens: fmt.compact(Math.max(0, ref.tokens - app.journey.reach.tokens)) });
    else tipSub.textContent = t('rail.stageAhead', { distance });
  }
  function showTip(kind, index) {
    tipMode = kind;
    tipStyle.top = PCT[index];
    rail.classList.toggle('is-low', kind === 'pass' && (beside || parseFloat(PCT[index]) > 60)); // 좁은 화면의 아래쪽은 자막 자리이고, 비교 목록은 화면 옆까지 온다 (rail.css)
    rail.classList.add('is-tip');
  }
  function hideTip() {
    if (!tipMode) return;
    tipMode = null;
    rail.classList.remove('is-tip');
  }
  // 손잡이 옆(또는 눈금 사이의 마우스 옆) 이름표: 그 높이의 보기 반경과, 그 거리를 단계와 견준 말
  function describeAt(log, radius) {
    const list = app.journey.stages;
    stageRelation(list, log, rel);
    tipName.textContent = fmt.distance(radius, { digits: 2 });
    tipSub.textContent = rel.kind === 'none' ? '' : t(NEAR_KEY[rel.kind], { stage: stageName(list[rel.index]) });
  }
  function describeThumb() { describeAt(engine.view.log, engine.view.radius); }
  function showThumbTip() { describeThumb(); showTip('thumb', Math.max(thumbIndex, 0)); }

  // ── 낭독용 문장(aria-valuetext)과 손잡이 이름표: 움직이기 시작할 때 한 번, 그 뒤로는 FLUSH_MS 에 한 번만 고친다.
  //    숫자(aria-valuenow)는 onView 가 미리 만든 글자로 바로 넣는다.
  function flush() {
    const view = engine.view;
    if (view.log === flushedLog) return;
    flushedLog = view.log;
    const list = app.journey.stages, distance = fmt.distance(view.radius, { digits: 2, long: true });
    stageRelation(list, view.log, rel);
    rail.setAttribute('aria-valuetext', rel.kind === 'none' ? distance : t(VALUE_KEY[rel.kind], { distance, stage: stageName(list[rel.index]) }));
    if (tipMode === 'thumb') describeThumb();
  }
  function later() { flushTimer = 0; if (dirty) { dirty = false; flush(); flushTimer = setTimeout(later, FLUSH_MS); } }
  function touch() { if (flushTimer) { dirty = true; return; } flush(); flushTimer = setTimeout(later, FLUSH_MS); }

  // ── 켜진 눈금과 빛나는 줄. 탐색: 닿은 단계 모두, 줄은 내 줄 끝까지. 스토리: 카메라가 지나온 데까지.
  function syncProgress(moving) {
    const log = engine.view.log, story = mode === 'story';
    const was = passed;
    passed = countPassed(stages, log, passed);
    const n = story ? Math.min(passed, reached) : reached;
    if (n !== lit) {
      for (let i = Math.min(n, lit); i < Math.max(n, lit); i++) stages[i].node.classList.toggle('is-lit', i < n);
      lit = n;
    }
    const f = !hasReach ? -1 : story ? Math.max(railIndex(log), youIndex) : youIndex;
    if (f !== fillIndex) { fillIndex = f; fill.hidden = f < 0; if (f >= 0) fillStyle.top = PCT[f]; }
    // 스토리에서 카메라가 눈금을 지나칠 때 그 이름을 잠깐 띄운다 (고정 화면에서는 띄우지 않는다: 시간에 따라 사라지는 것이라서)
    // 라벨을 끈 슬라이드(요약: 카드가 무대를 쓴다)에서는 이름표도 띄우지 않는다.
    if (moving && story && passed > was && !app.frozen && igniting == null && !quiet) {
      const mark = stages[passed - 1];
      describe(mark); showTip('pass', mark.index);
      clearTimeout(passTimer);
      passTimer = setTimeout(() => { if (tipMode === 'pass') hideTip(); }, PASS_MS);
    }
  }

  // ── 스탬프: 그 단계의 눈금이 밝아진다
  function ignite(id) {
    ignitingNode?.classList.remove('is-igniting');
    igniting = id; ignitingNode = null;
    const mark = id == null ? null : stages.find((m) => m.id === id);
    if (!mark) return;
    ignitingNode = mark.node;
    mark.node.classList.add('is-igniting');
    if (tipMode === 'pass') hideTip(); // 같은 이름이 화면에 두 번 나오지 않게
  }

  function build() {
    const j = app.journey;
    marks = buildMarks(j);
    stages = marks.filter((m) => m.kind === 'stage');
    clear(ticks);
    for (const m of marks) {
      const cls = m.kind === 'ring' ? `rail__ring${m.ref.exceeded ? ' is-exceeded' : ''}` : `rail__tick${m.ref.reached ? ' is-reached' : ''}${m.ref === j.next && !signals ? ' is-next' : ''}`;
      m.node = el('i', { class: cls, style: { top: PCT[m.index] } });
      ticks.append(m.node);
    }
    reached = stages.filter((m) => m.ref.reached).length;
    hasReach = j.reach.m > 0;
    youIndex = railIndex(j.viewLog);
    you.hidden = !hasReach; you.style.top = PCT[youIndex];
    lit = 0; passed = 0; fillIndex = -2; igniting = null; ignitingNode = null; hoverMark = null;
    hideTip();
    rail.setAttribute('aria-label', t('rail.label'));
    syncProgress(false);
    flushedLog = NaN; flush();
  }

  function syncMode() {
    mode = app.settings.get('mode');
    const active = explore();
    rail.tabIndex = active ? 0 : -1;
    rail.setAttribute('aria-disabled', String(!active));
    rail.classList.toggle('is-quiet', quiet && mode === 'story');
    if (!active) { drag = null; hoverMark = null; rail.classList.remove('is-dragging', 'is-over'); hideTip(); }
    if (mode !== 'story') { clearTimeout(passTimer); ignite(null); if (tipMode === 'pass') hideTip(); }
    syncProgress(false);
    flushedLog = NaN; flush();
  }

  // ── 프레임마다 (할당 없음)
  function onView(view) {
    const i = railIndex(view.log);
    if (i !== thumbIndex) { thumbIndex = i; thumbStyle.top = PCT[i]; if (tipMode === 'thumb') tipStyle.top = PCT[i]; }
    const n = Math.min(NOW.length - 1, Math.max(0, Math.round((view.log - VIEW_MIN) * 100)));
    if (n !== nowIndex) { nowIndex = n; rail.setAttribute('aria-valuenow', NOW[n]); }
    if (mode === 'story') syncProgress(true);
    touch();
  }
  // 요약 슬라이드: 카드가 무대를 쓰므로 이름표를 띄우지 않고, 세로 화면에서는 레일도 비켜 준다 (rail.css)
  function onSlide({ slide }) {
    quiet = slide.labels === false;
    beside = slide.exhibit?.type === 'rings';
    rail.classList.toggle('is-quiet', quiet && mode === 'story');
    if (quiet && tipMode === 'pass') hideTip();
  }
  function onFrame(frame) {
    const story = frame.story, list = story ? story.events : null;
    let id = null;
    if (list) for (let k = 0; k < list.length; k++) if (list[k].type === 'stamp') { id = list[k].id; break; }
    if (id !== igniting) ignite(id);
  }

  // ── 포인터: 누르면 그 배율로, 끌면 따라오고, 눈금 가까이를 누르면 그 단계로 날아간다
  const fractionAt = (e, rect) => (e.clientY - rect.top) / rect.height;
  const markAt = (e, rect) => nearestMark(marks, railLog(fractionAt(e, rect)), ((e.pointerType === 'touch' ? 12 : 7) / rect.height) * SPAN);
  on(rail, 'pointerdown', (e) => {
    if (!explore() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { y: e.clientY, moved: false };
    rail.setPointerCapture?.(e.pointerId);
  });
  on(rail, 'pointermove', (e) => {
    if (!explore()) return;
    if (drag) {
      if (!drag.moved && Math.abs(e.clientY - drag.y) > 4) { drag.moved = true; rail.classList.add('is-dragging'); showThumbTip(); }
      if (drag.moved) engine.setView(railLog(fractionAt(e, track.getBoundingClientRect())));
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const rect = track.getBoundingClientRect(), mark = markAt(e, rect);
    if (mark) { if (mark !== hoverMark) { describe(mark); showTip('hover', mark.index); } }
    else {
      // 눈금 사이: 그 높이를 누르면 될 보기 반경
      const log = railLog(fractionAt(e, rect));
      describeAt(log, 10 ** log);
      showTip('hover', railIndex(log));
    }
    if (mark !== hoverMark) { hoverMark = mark; rail.classList.toggle('is-over', Boolean(mark)); }
  });
  const release = (e, cancelled) => {
    const d = drag; drag = null;
    rail.classList.remove('is-dragging');
    if (!d) return;
    if (d.moved) { if (rail.matches(':focus-visible')) showThumbTip(); else if (tipMode === 'thumb') hideTip(); return; }
    if (cancelled || !explore()) return;
    const rect = track.getBoundingClientRect(), mark = markAt(e, rect);
    engine.setView(mark ? mark.at : railLog(fractionAt(e, rect)), { animate: true });
  };
  on(rail, 'pointerup', (e) => release(e, false));
  on(rail, 'pointercancel', (e) => release(e, true));
  on(rail, 'pointerleave', () => { hoverMark = null; rail.classList.remove('is-over'); if (tipMode === 'hover') hideTip(); });
  on(rail, 'wheel', (e) => {
    if (!explore()) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    engine.zoomBy(clamp(e.deltaY * unit, -240, 240) * (e.ctrlKey ? 0.012 : 0.0018)); // 무대 위의 휠과 같은 감도 (engine/input.js)
  }, { passive: false });

  on(rail, 'keydown', (e) => {
    if (!explore()) return;
    const step = e.shiftKey ? 1 : 0.25;
    if (e.key === 'ArrowUp') engine.zoomBy(step); else if (e.key === 'ArrowDown') engine.zoomBy(-step);
    else if (e.key === 'PageUp') engine.zoomBy(1); else if (e.key === 'PageDown') engine.zoomBy(-1);
    else if (e.key === 'Home') engine.setView(VIEW_MIN); else if (e.key === 'End') engine.setView(VIEW_MAX);
    else return;
    e.preventDefault(); e.stopPropagation();
    flush(); showThumbTip(); // 키로 옮겼으면 낭독용 문장도 바로 맞춘다
  });
  on(rail, 'focus', () => { if (explore() && rail.matches(':focus-visible')) showThumbTip(); });
  on(rail, 'blur', () => { if (tipMode === 'thumb' && !drag) hideTip(); });

  if (signals) app.bus.on('signals', () => { glow.style.background = railGlow(app.signals.list, hexToRgb(THEME.signal).map((c) => Math.round(c * 255)).join(', ')); glow.hidden = !app.signals.list.length; });
  app.bus.on('view', onView);
  app.bus.on('frame', onFrame);
  app.bus.on('story:slide', onSlide);
  app.bus.on('lang', build);
  app.bus.on('period', build);
  app.bus.on('mode', syncMode);
  build(); syncMode();
  onView(engine.view);
}
