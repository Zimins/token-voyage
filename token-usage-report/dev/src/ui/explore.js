// 탐색 모드에서 사람이 필요한 것들. 휠 · 핀치 · 끌기 · 키 입력 자체는 engine/input.js 에 있고, 여기서는 그 둘레의 화면을 만든다.
//   아래 줄    왼쪽: 지금 배율을 사람 말로(가까운 단계 · 걸어서/차로/비행기로/빛으로 얼마 · 내 줄의 몇 배).
//              오른쪽: "내 줄 끝" · "어디로 갈까"(단계와 고리를 이름으로) · "화면에 보이는 것"(보이는 라벨 목록) · 축소/확대 · 도움말.
//   설명 카드  라벨을 누르면(탭하면) 고정된다. 마우스를 올리면 라벨 옆에 작은 미리보기가 뜬다. Esc 나 빈 곳을 누르면 닫힌다.
//              키보드 · 낭독기 사용자는 "화면에 보이는 것" 목록에서 같은 카드를 연다 (engine.labels.list()).
//   안내       처음 한 번, 입력 장치에 맞는 문장(마우스: 휠 · 끌기 · 누르기 / 터치: 두 손가락 · 한 손가락 · 탭)을 보여 주고 사라진다.
// 프레임마다 불리는 것은 onView 하나이고 아무것도 새로 만들지 않는다: 글자는 움직임이 잦아든 뒤(tick)에 고친다.
// 다른 모듈이 끼울 자리 (신호 목록이 쓴다: web/signals.js):
//   app.explore.addMenu(…)   아래 줄에 펼침 목록 하나를 더한다
//   app.explore.goTo(…)      라벨이 있는 곳으로 날아가 설명 카드를 연다
//   버스 'explore:focus'     { chosen, hover }: 고른(가는 중이거나 카드가 열린) 라벨의 id 와 마우스 아래 라벨의 id. 없으면 null (객체는 다시 쓴다)
//   이름표가 없는 것을 누르게 하려면 engine.labels.addPicker (engine/labels.js)
import { el, icon, on, clear } from '../util/dom.js';
import { labelFact } from '../engine/labels.js';
import { frameLog } from '../journey.js';
import { safeStorage } from '../app.js';
import { PACES } from '../data/paces.js';
import { createMenu } from './explore.menu.js';
import { paceFor, ratioFor, stageRelation, aboutDuration, viewLogFor, jumpRows } from './explore.scale.js';

const SEEN_KEY = 'token-voyage:explore:v1'; // 안내를 이미 봤는지 (이 브라우저에만 남는다)
const TICK_MS = 120, WATCH_MS = 350, HERE = 0.05, REPIN_FRAMES = 8;
const HINT_MAX_MS = 12000, HINT_USED_MS = 3500, HINT_ARM_MS = 1500, HINT_MANUAL_MS = 20000, HINT_FADE_MS = 600;
// 이 모듈만 쓰는 아이콘 (24×24 path)
const ICON = {
  you: 'M12 4.5l7.5 7.5-7.5 7.5L4.5 12z',
  pin: 'M12 21s-6.5-5.600-6.500-10.500a6.500 6.500 0 0113 0C18.500 15.400 12 21 12 21zM12 8a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
  tag: 'M4 11.6V5.2A1.2 1.2 0 015.2 4h6.4l8.4 8.4-7.6 7.6zM8.3 8.3h.01',
  help: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.6 9.4a2.5 2.5 0 114 2c-.9.6-1.6 1.2-1.6 2.3M12 17h.01',
  scroll: 'M12 3a5 5 0 00-5 5v8a5 5 0 0010 0V8a5 5 0 00-5-5zM12 7v3.5',
  drag: 'M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5',
  pinch: 'M10 14l-6 6M4 15.5V20h4.5M14 10l6-6M20 8.500V4h-4.5',
  tap: 'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM12 3.5a8.5 8.5 0 100 17 8.500 8.500 0 000-17z',
  click: 'M6 3.5l4.6 16 2.6-6.300 6.300-2.600z',
  keys: 'M3.5 7h17v10h-17zM7 10.500h.01M10.3 10.500h.01M13.7 10.500h.01M17 10.500h.01M8 13.800h8',
};
const PACE_KEY = { arm: 'explore.pace.arm', steps: 'explore.pace.steps', walk: 'explore.pace.walk', drive: 'explore.pace.drive', fly: 'explore.pace.fly', light: 'explore.pace.light' };
const RATIO_KEY = { past: 'explore.ratio.past', edge: 'explore.ratio.edge', here: 'explore.ratio.here', times: 'explore.ratio.times', speck: 'explore.ratio.speck' };
const NEAR_KEY = { about: 'explore.near', past: 'explore.nearPast', short: 'explore.nearShort' };

export function init(app) {
  if (!app.engine?.ok) return;
  const { t, fmt, engine } = app;
  const stage = app.dom.stage, labels = engine.labels;
  const narrow = matchMedia('(max-width: 720px)'), coarse = matchMedia('(pointer: coarse)');
  const stageName = (s) => (t.has(s.labelKey) ? t(s.labelKey) : t(`journey.stage.${s.id}`));
  const kindName = (label) => (t.has(`explore.kind.${label.kind}`) ? t(`explore.kind.${label.kind}`) : '');
  const signals = app.web?.kind === 'signals'; // 다른 사람들의 신호만 있는 페이지: "내 줄" 이 없다
  let active = false;

  // ── 아래 줄: 배율 읽기 + 조작부
  const roNear = el('span', { class: 'explore__ro explore__ro--near' });
  const roPace = el('span', { class: 'explore__ro explore__ro--pace' });
  const roRatio = el('span', { class: 'explore__ro explore__ro--ratio' });
  const readout = el('div', { class: 'explore__readout', role: 'group' }, roNear, roPace, roRatio);

  const textButton = (cls, glyph, fill = false) => {
    const text = el('span', { class: 'explore__btn-text' });
    return [el('button', { type: 'button', class: `explore__btn ${cls}` }, icon(glyph, { fill }), text), text];
  };
  const iconButton = (cls, glyph) => el('button', { type: 'button', class: `explore__btn explore__btn--icon ${cls}` }, icon(glyph));
  const [home, homeText] = signals ? textButton('explore__home explore__home--signals', 'target') : textButton('explore__home', ICON.you, true);
  const [jumpButton, jumpText] = textButton('explore__jump', ICON.pin);
  const [viewButton, viewText] = textButton('explore__inview', ICON.tag);
  const zoomOut = iconButton('explore__zoom-out', 'minus'), zoomIn = iconButton('explore__zoom-in', 'plus');
  const help = iconButton('explore__help', ICON.help);
  help.setAttribute('aria-pressed', 'false');

  const menus = []; // 한 번에 하나만 열린다
  const opening = (menu) => { for (const m of menus) if (m !== menu) m.close(false); hintAside(); syncSheet(true); };
  const jumpMenu = createMenu({ button: jumpButton, build: buildJump, onOpen: () => opening(jumpMenu), onClose: () => syncSheet() });
  const viewMenu = createMenu({ button: viewButton, build: buildInview, onOpen: () => opening(viewMenu), onFocus: (item) => { focusId = item.dataset.id; syncMark(); syncWatch(); }, onClose: () => { focusId = null; inview = []; syncMark(); syncWatch(); syncSheet(); } });
  menus.push(jumpMenu, viewMenu);
  const sep = () => el('span', { class: 'explore__sep', 'aria-hidden': 'true' });
  const dock = el('div', { class: 'explore', role: 'group' }, home,
    el('span', { class: 'explore__pop' }, jumpButton, jumpMenu.node), el('span', { class: 'explore__pop' }, viewButton, viewMenu.node),
    sep(), zoomOut, zoomIn, sep(), help);
  const bar = el('div', { class: 'explore__bar', hidden: true }, readout, dock);

  // ── 설명 카드(고정) · 미리보기(마우스) · 라벨 둘레의 표시
  const factKind = el('p', { class: 'explore__fact-kind' });
  const factTitle = el('h2', { class: 'explore__fact-title', id: 'explore-fact-title' });
  const factBody = el('p', { class: 'explore__fact-body' }), factLines = el('div', { class: 'explore__fact-lines' }), factSource = el('p', { class: 'explore__fact-source' });
  const factGo = el('button', { type: 'button', class: 'btn explore__fact-go' });
  const factClose = el('button', { type: 'button', class: 'icon-btn explore__fact-close' }, icon('close'));
  const fact = el('aside', { class: 'explore__fact', hidden: true, tabindex: '-1', 'aria-labelledby': 'explore-fact-title' }, factClose, factKind, factTitle, factBody, factLines, factSource, factGo);
  const peekKind = el('p', { class: 'explore__fact-kind' }), peekTitle = el('p', { class: 'explore__peek-title' }), peekBody = el('p', { class: 'explore__peek-body' });
  const peek = el('div', { class: 'explore__peek', hidden: true, 'aria-hidden': 'true' }, peekKind, peekTitle, peekBody);
  const mark = el('div', { class: 'explore__mark', hidden: true, 'aria-hidden': 'true' });

  // ── 안내
  const hintItem = (cls) => { const text = el('span'); return [el('li', { class: `explore__hint-item ${cls}` }, text), text]; };
  const [hintZoom, hintZoomText] = hintItem('explore__hint-item--zoom'), [hintTurn, hintTurnText] = hintItem('explore__hint-item--turn');
  const [hintPick, hintPickText] = hintItem('explore__hint-item--pick'), [hintKeys, hintKeysText] = hintItem('explore__hint-item--keys');
  const hint = el('ul', { class: 'explore__hint', hidden: true }, hintZoom, hintTurn, hintPick, hintKeys);

  app.dom.ui.append(bar, fact, peek, mark, hint);

  // ── 배율을 사람 말로. 값이 바뀐 줄만 고친다.
  const pace = { kind: '', seconds: 0 }, ratio = { kind: '', n: 0 }, rel = { kind: '', index: -1 }, span = { unit: '', value: 0 };
  const duration = (seconds) => { aboutDuration(seconds, span); return fmt.unit(span.value, span.unit, { long: true, digits: span.value >= 100 ? 0 : 1 }); };
  let nearText = null, paceText = null, ratioText = null, paceKind = null; // null = 아직 쓰지 않았다 (빈 문장도 한 번은 써서 칸을 감춘다)
  function flushReadout() {
    const view = engine.view, j = app.journey;
    stageRelation(j.stages, view.log, rel);
    const near = rel.kind === 'none' ? '' : t(NEAR_KEY[rel.kind], { stage: stageName(j.stages[rel.index]) });
    if (near !== nearText) { nearText = near; roNear.textContent = near; roNear.hidden = !near; }
    paceFor(view.radius, pace);
    const p = pace.seconds > 0 ? t(PACE_KEY[pace.kind], { duration: duration(pace.seconds) }) : t(PACE_KEY[pace.kind]);
    if (p !== paceText) { paceText = p; roPace.textContent = p; }
    if (pace.kind !== paceKind) {
      paceKind = pace.kind;
      // 어떤 속도로 셈했는지는 풍선말에 밝힌다
      const speed = PACES[pace.kind]?.value ?? 0, miles = fmt.distanceUnit === 'mi';
      roPace.title = pace.kind === 'light' ? t('explore.pace.assumeLight') : speed ? t('explore.pace.assume', { speed: fmt.unit(speed * 3.6 / (miles ? 1.609344 : 1), miles ? 'mile-per-hour' : 'kilometer-per-hour', { digits: 0 }) }) : '';
    }
    ratioFor(view.radius, j.reach.m, ratio);
    const r = app.signals ? app.signals.readout(view.log) : ratio.kind === 'none' ? '' : ratio.kind === 'past' || ratio.kind === 'times' ? t(RATIO_KEY[ratio.kind], { n: fmt.approx(ratio.n, 2) }) : t(RATIO_KEY[ratio.kind]);
    if (r !== ratioText) { ratioText = r; roRatio.textContent = r; roRatio.hidden = !r; }
  }

  // ── 라벨이 피해야 할 상자. 넓은 화면의 아래 줄은 shell 이 이미 비워 두므로 좁은 화면의 것과 고정된 카드만 알린다.
  const boxes = { fact: { x: 0, y: 0, w: 0, h: 0, on: false }, top: { x: 0, y: 0, w: 0, h: 0, on: false }, dock: { x: 0, y: 0, w: 0, h: 0, on: false } };
  function measure(box, node, wanted, origin, up = 0) {
    const r = wanted ? node.getBoundingClientRect() : null;
    const show = Boolean(r && r.width > 0 && r.height > 0);
    const x = show ? r.left - origin.left : 0, y = show ? r.top - origin.top - up : 0, w = show ? r.width : 0, h = show ? r.height + up : 0;
    if (box.on === show && box.x === x && box.y === y && box.w === w && box.h === h) return false;
    box.on = show; box.x = x; box.y = y; box.w = w; box.h = h;
    return true;
  }
  function measureBoxes() {
    const origin = stage.getBoundingClientRect(), small = active && narrow.matches;
    const a = measure(boxes.fact, fact, active && pinned !== null, origin);
    const b = measure(boxes.top, readout, small, origin, 24); // 위로 24px: shell 의 배율 숫자 줄까지 덮는다
    const c = measure(boxes.dock, dock, small, origin);
    if (a || b || c) engine.requestRender();
  }
  const blocker = (box) => (frame, overlay, out) => {
    if (!box.on || engine.fixedSize) return false;
    const k = overlay.dpr;
    out.x = box.x * k; out.y = box.y * k; out.w = box.w * k; out.h = box.h * k;
    return true;
  };
  labels.addBlocker('explore:fact', blocker(boxes.fact));
  labels.addBlocker('explore:readout', blocker(boxes.top));
  labels.addBlocker('explore:dock', blocker(boxes.dock));

  // ── 라벨 둘레의 표시: 목록에서 포커스가 있는 것 > 마우스가 올라간 것 > 카드가 고정된 것
  let pinned = null;   // { label, layerId, opener }
  let hover = null;    // 마우스 아래의 라벨
  let focusId = null;  // "화면에 보이는 것" 목록에서 포커스가 있는 라벨의 id
  let inview = [];     // 그 목록을 만들 때의 labels.list()
  let inviewKey = '';
  let goLog = null;    // 카드의 "여기로 가기" 가 갈 view.log
  let watchTimer = 0, markOff = true, drawn = false;
  const focus = { chosen: null, hover: null };
  function syncFocus() {
    const chosen = pending?.id ?? pinned?.label.id ?? null, over = hover?.id ?? null;
    if (chosen === focus.chosen && over === focus.hover) return;
    focus.chosen = chosen; focus.hover = over;
    app.bus.emit('explore:focus', focus);
  }
  function placeMark(rect) {
    if (!rect) { if (!markOff) { markOff = true; mark.hidden = true; } return; }
    const o = stage.getBoundingClientRect(), s = mark.style;
    s.left = `${o.left + rect.x - 6}px`; s.top = `${o.top + rect.y - 4}px`; s.width = `${rect.w + 12}px`; s.height = `${rect.h + 8}px`;
    markOff = false; mark.hidden = false;
  }
  function syncMark(list = null) {
    const byId = focusId != null, target = byId ? null : hover ?? pinned?.label ?? null;
    if (!active || (!byId && !target)) { placeMark(null); return; }
    const shown = list ?? labels.list();
    const hit = shown.find((d) => (byId ? String(d.label.id) === focusId : d.label === target));
    placeMark(hit ? hit.rect : null);
  }
  const keyOf = (list) => list.map((d) => d.label.id).join('\n');
  // 목록이 열려 있거나 카드가 고정된 동안만 돈다: 라벨이 움직이면 표시가 따라가고, 보이는 라벨이 바뀌면 목록을 다시 만든다.
  // 그 사이에 새로 그린 프레임이 없으면 라벨도 그대로다: 아무것도 하지 않는다.
  function watch() {
    if (!drawn) return;
    drawn = false;
    const list = labels.list();
    if (viewMenu.isOpen() && keyOf(list) !== inviewKey) viewMenu.rebuild();
    syncMark(list);
  }
  function syncWatch() {
    const want = active && (pinned !== null || viewMenu.isOpen());
    if (want && !watchTimer) watchTimer = setInterval(watch, WATCH_MS);
    else if (!want && watchTimer) { clearInterval(watchTimer); watchTimer = 0; }
  }

  // ── 설명 카드
  const unitOf = (layerId) => { const rec = engine.layers.records.find((r) => r.layer?.id === layerId); return rec ? rec.layer.unitLog ?? engine.view.log : null; };
  // 설명(fact)이 없는 라벨: 내 줄 끝이면 한 문장으로, 그 밖에는 라벨의 둘째 줄
  const ownBody = (label) => {
    const reach = app.journey.reach;
    return label.id === 'reach:you' && reach.m > 0 ? t('explore.fact.you', { count: fmt.count(reach.tokens), tokens: fmt.compact(reach.tokens), distance: fmt.distance(reach.m) }) : label.sub ?? '';
  };
  const syncGo = () => { factGo.hidden = goLog == null || Math.abs(goLog - engine.view.log) < HERE; };
  function pin(label, layerId, { focus = false, speak = true, opener = null } = {}) {
    if (label.choose) { label.choose(); setHover(null); opener?.focus({ preventScroll: true }); return; } // 설명 카드가 없는 것: 스스로 답한다 (비밀 손님)
    const data = labelFact(label, t);
    const title = data?.title ?? label.text, body = data?.body ?? ownBody(label);
    pinned = { label, layerId, opener };
    fact.dataset.kind = label.kind ?? 'place';
    factKind.textContent = data?.kicker ?? kindName(label);
    factTitle.textContent = title;
    factBody.textContent = body; factBody.hidden = !body;
    clear(factLines).append(...(data?.lines ?? []).map((text) => el('p', { text }))); factLines.hidden = !data?.lines?.length;
    factSource.textContent = data?.source ? t('explore.source', { source: data.source }) : data?.foot ?? ''; factSource.hidden = !factSource.textContent;
    factGo.textContent = t(label.fact?.go ?? 'explore.fact.go');
    goLog = viewLogFor(label, unitOf(layerId), app.journey);
    syncGo();
    fact.hidden = false;
    hidePeek();
    if (focus) fact.focus({ preventScroll: true });
    if (speak) app.ui.announce(body ? t('explore.factSpoken', { title, body: [body, ...(data?.lines ?? [])].join(' ') }) : title);
    measureBoxes(); syncMark(); syncWatch(); syncFocus();
  }
  function unpin(refocus = false) {
    if (!pinned) return;
    const opener = pinned.opener, inside = fact.contains(document.activeElement);
    pinned = null; goLog = null;
    fact.hidden = true;
    if (refocus && inside && opener?.isConnected) opener.focus({ preventScroll: true });
    measureBoxes(); syncMark(); syncWatch(); syncFocus();
  }
  on(factClose, 'click', () => unpin(true));
  on(factGo, 'click', () => { if (goLog != null) { fact.focus({ preventScroll: true }); engine.setView(goLog, { animate: true }); } });

  // ── 미리보기: 마우스를 올린 라벨 옆에. 이름 말고 더 알려 줄 것이 있을 때만 뜬다.
  let peekOff = true;
  function hidePeek() { if (!peekOff) { peekOff = true; peek.hidden = true; } }
  function showPeek(hit) {
    const label = hit.label, data = labelFact(label, t);
    const body = data?.body ?? ownBody(label);
    if (!body || narrow.matches) { hidePeek(); return; }
    peek.dataset.kind = label.kind ?? 'place';
    peekKind.textContent = data?.kicker ?? kindName(label);
    peekTitle.textContent = data?.title ?? label.text;
    peekBody.textContent = body;
    peekOff = false; peek.hidden = false;
    // 라벨 위(자리가 없으면 아래)에, 화면과 레일 띠를 벗어나지 않게
    const o = stage.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight, safe = labels.safe;
    const x = Math.min(Math.max(hit.rect.x + hit.rect.w / 2 - w / 2, safe.left + 8), o.width - safe.right - w - 4);
    const above = hit.rect.y - h - 10;
    peek.style.left = `${o.left + x}px`;
    peek.style.top = `${o.top + (above >= safe.top + 4 ? above : hit.rect.y + hit.rect.h + 10)}px`;
  }
  function setHover(hit) {
    hover = hit?.label ?? null;
    stage.classList.toggle('explore-over', hover !== null);
    if (hit && pinned?.label !== hover) showPeek(hit); else hidePeek();
    if (hit) placeMark(hit.rect); else syncMark();
    syncFocus();
  }

  // ── 무대 위의 포인터: 끌지 않고 누른 것만 라벨을 고른다
  let down = null, touchy = coarse.matches;
  const pickAt = (e, pad) => { const o = stage.getBoundingClientRect(); return labels.pick(e.clientX - o.left, e.clientY - o.top, pad); };
  on(stage, 'pointerdown', (e) => {
    down = active && !(e.pointerType === 'mouse' && e.button !== 0) ? { x: e.clientX, y: e.clientY } : null; // 왼쪽 단추만 고른다
    if (e.pointerType === 'touch' && !touchy) { touchy = true; if (hintOn) fillHint(); }
    hintUsed();
  });
  on(stage, 'pointerup', (e) => {
    const from = down; down = null;
    if (!from || !active || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;
    const hit = pickAt(e, e.pointerType === 'touch' ? 12 : 6);
    if (hit) pin(hit.label, hit.layerId); else unpin();
  });
  on(stage, 'pointercancel', () => { down = null; });
  on(stage, 'pointermove', (e) => {
    if (!active || e.pointerType !== 'mouse') return;
    if (e.buttons) { if (hover && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) setHover(null); return; }
    const hit = pickAt(e, 6);
    if ((hit?.label ?? null) !== hover) setHover(hit);
  });
  on(stage, 'pointerleave', () => { if (hover) setHover(null); });
  on(stage, 'wheel', () => hintUsed(), { passive: true });

  // ── 내 줄 끝으로 · 확대/축소
  let away = false;
  const goHome = () => { engine.rig.resetOrbit(); engine.setView(engine.startLog, { animate: true }); hintUsed(); };
  on(home, 'click', goHome);
  on(zoomOut, 'click', () => { engine.zoomBy(0.5); hintUsed(); });
  on(zoomIn, 'click', () => { engine.zoomBy(-0.5); hintUsed(); });

  // ── 어디로 갈까: 사다리 단계 · 큰 이야기 고리 · 내 줄 끝을 가까운 것부터
  let pending = null, pendingAt = 0; // 도착하면 그곳의 설명 카드를 띄운다: { id, label?, layerId?, speak? } (label 이 없으면 보이는 라벨 가운데 그 id 를 찾는다)
  function buildJump(list) {
    const j = app.journey, rows = jumpRows(j), items = [], view = engine.view.log;
    let group = null, box = null, start = 0, gap = Infinity;
    for (const row of rows) {
      if (row.group !== group) {
        group = row.group;
        const name = t.has(`explore.group.${group}`) ? t(`explore.group.${group}`) : '';
        box = el('div', { class: 'explore__menu-group', role: 'group', 'aria-label': name }, el('p', { class: 'explore__menu-head', 'aria-hidden': 'true', text: name }));
        list.append(box);
      }
      const ref = row.ref, you = row.kind === 'you';
      const name = you ? t('explore.jump.you') : row.kind === 'ring' ? t(ref.labelKey) : stageName(ref);
      const at = you ? j.viewLog : frameLog(ref.log);
      const passed = you || (row.kind === 'ring' ? ref.exceeded : ref.reached);
      const digits = you ? 3 : 2; // 내 줄 끝은 무대의 라벨과 같은 자릿수로
      const distance = fmt.distance(row.m, { digits });
      const item = el('button', { type: 'button', class: `explore__item explore__item--${row.kind}${passed ? ' is-reached' : ''}`, dataset: { id: `${row.kind}:${you ? '' : ref.id}`, name },
        'aria-label': t(you || signals ? 'explore.jump.itemYou' : passed ? 'explore.jump.itemReached' : 'explore.jump.itemAhead', { name, distance: fmt.distance(row.m, { digits, long: true }) }),
        onclick: () => jumpTo(you ? 'reach:you' : `reach:${row.kind}:${ref.id}`, name, at, you) },
      el('span', { class: 'explore__item-mark' }),
      el('span', { class: 'explore__item-name', text: name }),
      el('span', { class: 'explore__item-sub', text: distance }));
      const d = Math.abs(at - view);
      if (d < gap) { gap = d; start = items.length; }
      items.push(item); box.append(item);
    }
    if (gap < 0.3) items[start]?.setAttribute('aria-current', 'true');
    return { items, start };
  }
  function jumpTo(labelId, name, at, reset) {
    jumpMenu.close();
    if (reset) engine.rig.resetOrbit();
    fly({ id: labelId }, name, at);
  }
  function fly(to, name, at) {
    pending = to; pendingAt = at;
    engine.setView(at, { animate: true });
    app.ui.announce(t('explore.jump.going', { name }));
    hintUsed(); touch(); syncFocus();
  }

  // ── 화면에 보이는 것: 지금 보이는 라벨을 목록으로 (우선순위 순). 고르면 설명 카드가 열리고 포커스가 카드로 간다.
  function buildInview(list) {
    inview = labels.list(); inviewKey = keyOf(inview);
    viewMenu.title.textContent = t('explore.inview.title', { count: inview.length, n: fmt.full(inview.length) });
    if (!inview.length) { list.append(el('p', { class: 'explore__menu-empty', text: t('explore.inview.empty') })); return { items: [], start: 0 }; }
    // 닿았는지는 도달 레이어의 라벨이 들고 있다 (label.stage · label.ring)
    const passed = (label) => (label.stage ? label.stage.reached : label.ring ? label.ring.exceeded : true);
    const items = inview.map((d) => el('button', { type: 'button', class: `explore__item explore__item--stack explore__item--${d.label.kind ?? 'place'}${passed(d.label) ? ' is-reached' : ''}`, dataset: { id: String(d.label.id), name: d.label.text },
      'aria-label': d.label.sub ? t('explore.inview.item', { name: d.label.text, sub: d.label.sub }) : d.label.text,
      onclick: () => { viewMenu.close(false); pin(d.label, d.layerId, { focus: true, speak: true, opener: viewButton }); } },
    el('span', { class: 'explore__item-mark' }),
    el('span', { class: 'explore__item-name', text: d.label.text }),
    d.label.sub ? el('span', { class: 'explore__item-sub', text: d.label.sub }) : null));
    list.append(...items);
    return { items, start: 0 };
  }

  // ── 안내: 처음 한 번 보여 주고, 써 보면 곧 사라진다. 도움말 단추로 다시 볼 수 있다.
  const store = app.settings.persistent && !app.frozen ? safeStorage() : null;
  let seen = false;
  try { seen = store?.getItem(SEEN_KEY) === '1'; } catch { seen = false; }
  let hintOn = false, hintManual = false, hintSoon = false, hintArmed = false, hintTimer = 0, hintGone = 0, hintArm = 0;
  const armHint = () => { hintArmed = true; };
  const setIcon = (item, glyph) => { if (item.firstChild instanceof SVGElement) item.firstChild.replaceWith(icon(glyph)); else item.prepend(icon(glyph)); };
  function fillHint() {
    const touchLike = touchy || narrow.matches;
    setIcon(hintZoom, touchLike ? ICON.pinch : ICON.scroll); hintZoomText.textContent = t(touchLike ? 'explore.hint.pinch' : 'explore.hint.scroll');
    setIcon(hintTurn, ICON.drag); hintTurnText.textContent = t(!touchLike ? 'explore.hint.drag' : signals ? 'signals.hint.swipe' : 'explore.hint.dragTouch');
    setIcon(hintPick, touchLike ? ICON.tap : ICON.click); hintPickText.textContent = t(touchLike ? 'explore.hint.tap' : 'explore.hint.click');
    setIcon(hintKeys, ICON.keys); hintKeysText.textContent = t(signals ? 'signals.hint.keys' : 'explore.hint.keys');
    hintKeys.hidden = touchLike;
  }
  function showHint(manual) {
    clearTimeout(hintTimer); clearTimeout(hintGone); clearTimeout(hintArm);
    fillHint();
    hintOn = true; hintManual = manual; hintSoon = false; hintArmed = false;
    hint.classList.remove('is-leaving'); hint.hidden = false;
    help.setAttribute('aria-pressed', 'true');
    syncSheet();
    if (app.frozen) return;
    hintTimer = setTimeout(hideHint, manual ? HINT_MANUAL_MS : HINT_MAX_MS);
    hintArm = setTimeout(armHint, HINT_ARM_MS); // 모드에 들어오며 카메라가 움직이는 것은 "써 봤다" 로 치지 않는다
  }
  function hideHint(now = false) {
    if (!hintOn) return;
    hintOn = false; hintArmed = false;
    clearTimeout(hintTimer); clearTimeout(hintArm);
    help.setAttribute('aria-pressed', 'false');
    syncSheet();
    if (!hintManual && !seen) { seen = true; try { store?.setItem(SEEN_KEY, '1'); } catch { /* 저장 못 해도 이번 화면에서는 다시 띄우지 않는다 */ } }
    if (now || app.reducedMotion || app.frozen) { hint.hidden = true; return; }
    hint.classList.add('is-leaving');
    hintGone = setTimeout(() => { hint.hidden = true; hint.classList.remove('is-leaving'); }, HINT_FADE_MS);
  }
  // 써 봤다: 조금 뒤에 사라진다
  function hintUsed() {
    if (!hintOn || hintManual || hintSoon || app.frozen) return;
    hintSoon = true;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(hideHint, HINT_USED_MS);
  }
  // 목록이 열리면 그 자리를 비운다: 처음 안내는 접고, 좁은 화면에서는 같은 자리에 뜨는 설명 카드도 닫는다
  // 목록이나 안내가 떠 있는 동안 <html data-sheet>: 낮은 창에서는 CSS 가 배율 숫자와 읽기 줄을 비킨다
  function syncSheet(menu = menus.some((m) => m.isOpen())) { document.documentElement.toggleAttribute('data-sheet', Boolean(menu || hintOn)); }
  function hintAside() { if (hintOn && !hintManual) hideHint(true); if (narrow.matches) unpin(); }
  on(help, 'click', () => { if (hintOn) hideHint(); else showHint(true); });

  // ── 움직임이 잦아들 때까지 TICK_MS 마다 글자를 고치고, 멈추면 한 번 마무리한다
  let moved = false, timer = 0;
  function tick() {
    timer = 0;
    if (!active) return;
    if (moved) { moved = false; flushReadout(); timer = setTimeout(tick, TICK_MS); return; }
    flushReadout(); syncGo();
    if (pending) {
      const to = pending; pending = null;
      if (Math.abs(engine.view.log - pendingAt) < 0.02) { const hit = to.label ? to : labels.list().find((d) => d.label.id === to.id); if (hit) pin(hit.label, hit.layerId, { speak: Boolean(to.speak) }); }
      syncFocus();
    }
    if (narrow.matches) measureBoxes();
    syncMark();
  }
  const touch = () => { moved = true; if (!timer) timer = setTimeout(tick, TICK_MS); };
  function onView(view) {
    if (!active) return;
    const far = Math.abs(view.log - engine.startLog) > HERE;
    if (far !== away) { away = far; home.classList.toggle('is-away', far && !home.disabled); }
    if (hover !== null) { hover = null; stage.classList.remove('explore-over'); hidePeek(); syncFocus(); } // 라벨이 마우스 아래에서 빠져나간다
    if (!markOff) { markOff = true; mark.hidden = true; }                                      // 표시는 멈춘 뒤에 다시 놓는다
    if (hintArmed) hintUsed();                                                                 // 키보드 · 레일로 움직인 것도 써 본 것이다
    // 움직이기 시작할 때 한 번 바로 고치고, 그 뒤로는 TICK_MS 에 한 번
    if (timer) { moved = true; return; }
    flushReadout();
    timer = setTimeout(tick, TICK_MS);
  }

  on(window, 'keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !active || app.ui.panelOpen()) return;
    if (pinned) unpin(true); else if (hintOn) hideHint(true);
  });

  function syncTexts() {
    dock.setAttribute('aria-label', t('explore.controls'));
    readout.setAttribute('aria-label', t('explore.readout'));
    homeText.textContent = t(signals ? 'signals.home' : 'explore.toReach'); home.title = t(signals ? 'signals.homeTitle' : 'explore.toReachTitle');
    jumpText.textContent = t('explore.jump'); jumpButton.title = t('explore.jump.title'); jumpMenu.title.textContent = t('explore.jump.title');
    viewText.textContent = t('explore.inview'); viewButton.title = t('explore.inview.about');
    for (const [node, key] of [[zoomOut, 'explore.zoomOut'], [zoomIn, 'explore.zoomIn'], [help, 'explore.help']]) { node.setAttribute('aria-label', t(key)); node.title = t(key); }
    factClose.setAttribute('aria-label', t('explore.fact.close')); factClose.title = t('explore.fact.close');
    if (hintOn) fillHint();
    nearText = null; paceText = null; ratioText = null; paceKind = null;
  }
  function reset() { for (const m of menus) m.close(false); pending = null; unpin(); if (hover) setHover(null); syncFocus(); }
  // 언어 · 단위 · 기간이 바뀌면 라벨 객체가 새로 만들어진다: 카드는 닫았다가, 같은 id 의 라벨이 다시 그려지면 새 글자로 다시 연다.
  let repin = null, repinTries = 0;
  function rebuilt() {
    const keep = active && pinned ? { id: pinned.label.id, opener: pinned.opener } : repin; // 연달아 바뀌면 처음에 잡아 둔 것을 이어 간다
    reset();
    repin = keep; repinTries = keep ? REPIN_FRAMES : 0;
    if (keep) engine.requestRender();
  }
  function tryRepin() {
    const want = repin, hit = active ? labels.list().find((d) => d.label.id === want.id) : null;
    if (hit) { repin = null; pin(hit.label, hit.layerId, { speak: false, opener: want.opener }); }
    else if (--repinTries <= 0 || !active) repin = null;
  }
  function syncMode() {
    const was = active;
    active = app.settings.get('mode') === 'explore';
    bar.hidden = !active;
    if (!active) { reset(); repin = null; hideHint(true); stage.classList.remove('explore-over'); clearTimeout(timer); timer = 0; }
    else {
      const j = app.journey;
      home.disabled = signals ? !app.signals?.list.length : !(j.reach.m > 0);
      away = Math.abs(engine.view.log - engine.startLog) > HERE; home.classList.toggle('is-away', away && !home.disabled);
      flushReadout();
      if (!was && !seen && !app.frozen && !signals) showHint(false); // 신호 페이지의 안내는 web/signals.js 의 글이 맡는다
    }
    measureBoxes(); syncMark(); syncWatch();
  }

  app.explore = {
    // 아래 줄에 목록 하나를 더한다. build(list) 는 explore.menu.js 의 것과 같다. first 면 "어디로 갈까" 앞에 선다.
    //   → { button, menu, label(글자, 풍선말) }
    addMenu({ glyph, build, first = false }) {
      const [button, text] = textButton('explore__added', glyph);
      const menu = createMenu({ button, build, onOpen: () => opening(menu), onClose: () => syncSheet() });
      menus.push(menu);
      const pop = el('span', { class: 'explore__pop' }, button, menu.node);
      if (first) jumpButton.parentNode.before(pop); else viewButton.parentNode.after(pop);
      return { button, menu, label(name, about) { text.textContent = name; button.title = about; menu.title.textContent = about; } };
    },
    goTo(label, layerId, at) { unpin(); fly({ id: label.id, label, layerId, speak: true }, label.text, at); },
    refresh: syncMode, // 바깥에서 바뀐 것(신호가 도착했다)에 단추와 글을 맞춘다
  };
  app.bus.on('view', onView);
  app.bus.on('frame', () => { drawn = true; if (repin !== null) tryRepin(); });
  app.bus.on('lang', () => { rebuilt(); syncTexts(); syncMode(); });
  app.bus.on('period', () => { rebuilt(); syncMode(); });
  app.bus.on('mode', syncMode);
  app.bus.on('resize', () => { if (hover) setHover(null); if (hintOn) fillHint(); measureBoxes(); syncMark(); });
  syncTexts(); syncMode();
}
