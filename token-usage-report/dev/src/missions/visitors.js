// 비밀 손님 (MISSIONS.md): 배율을 왔다 갔다 하는 사람에게 누군가 고개를 내민다. 셈은 visitors.calc.js, 그림은 visitors.art.js, 서 있을 자리는 scene/visitors.js.
//   듣는 것   엔진의 'view'(배율이 바뀔 때마다). 휠 · 핀치 · 레일 · 글쇠 · 스토리의 장면 넘기기가 모두 배율을 움직이므로 손짓을 따로 구별하지 않는다.
//   나오면    7초 동안 이쪽을 보다가 숨는다. 틀어 둔 스토리는 그동안 세워 두었다가 이어 튼다. 인사한 손님은 한동안 쉰다(createPatience).
//   고르기    그림을 누르거나(탐색은 라벨처럼 ui/explore.js 가, 스토리는 여기서) · "보이는 것" 의 한 줄 · Tab 으로 닿는 단추 · Enter. 초점이 와 있으면 기다려 준다.
//   잡으면    손을 흔들고, 곁의 말풍선이 이름을 말하고, 기록(app.missions)에 남는다. 기록은 여권이 보여 준다.
//   app.visitors = { visit, greet(), lost(), show(id) }   visit 은 지금 나온 손님(visitors.calc.js), show 는 시험과 점검용이다
// 고정 화면(freeze) · 영상 · 패널이 열린 동안에는 아무도 나오지 않는다. 시각은 엔진의 시계만 쓴다.
import { NOBODY, PLACES, catchVisit, createDetector, createPatience, newVisit, startVisit, stepVisit } from './visitors.calc.js';
import { el, icon, isTyping, on } from '../util/dom.js';

const CARD_MS = 5200, HINT_MS = 3600, QUIET_MS = 1500;
const ANTENNA = 'M7 20a5 5 0 0 1 10 0M12 15V8M9.500 5.500a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0 -5 0M5 8.500a7.500 7.500 0 0 1 0 -6M19 8.500a7.500 7.500 0 0 0 0 -6';

export function init(app) {
  const { engine, missions, bus, t, fmt } = app;
  const layer = engine?.layers?.get('visitors') ?? null;
  if (app.frozen || !engine?.ok || !layer) return;
  const visit = newVisit(), detector = createDetector(), patience = createPatience();
  const stage = app.dom.stage, ui = app.dom.ui;

  // ── 화면의 것: 초점이 닿는 단추 · 말풍선 · 낭독기에 알리는 줄 · 아래 줄의 작은 셈
  const button = el('button', { type: 'button', class: 'visitors__catch', hidden: true });
  const kicker = el('p', { class: 'visitors__card-kicker' }), name = el('p', { class: 'visitors__card-name' }), line = el('p', { class: 'visitors__card-line' });
  const card = el('div', { class: 'visitors__card', hidden: true, 'aria-hidden': 'true' }, kicker, name, line);
  const live = el('p', { class: 'sr-only', role: 'status' });
  const tally = el('span', { 'aria-hidden': 'true' }), counter = el('span', { class: 'visitors__count', role: 'img', hidden: true }, icon(ANTENNA), tally);
  ui.prepend(button);
  ui.append(card, live);
  ui.querySelector('.explore')?.append(counter);
  // 손님의 단추나 목록의 그 줄에 초점이 있으면 기다린다
  const awaited = () => { const f = document.activeElement; return f === button || Boolean(f?.dataset?.id?.startsWith('visitor:')); };
  const say = (text) => { live.textContent = ''; live.textContent = text; };

  const found = () => PLACES.reduce((n, p) => n + (missions.has(p.id) ? 1 : 0), 0);
  function syncTexts() {
    const n = fmt.full(found()), total = fmt.full(PLACES.length);
    button.setAttribute('aria-label', t('missions.visitor.greet'));
    counter.hidden = !found(); tally.textContent = t('missions.counter.short', { n, total });
    counter.setAttribute('aria-label', t('missions.counter.label', { n, total })); counter.title = t('missions.counter.label', { n, total });
  }

  // ── 나오고 들어가기
  let cardTimer = 0, held = false, mine = false, back = null, px = NaN, py = NaN, guest = null, last = 0; // last: 마지막 프레임의 시각(ms)
  const hideCard = () => { clearTimeout(cardTimer); card.hidden = true; };
  function show(id) {
    if (visit.id || engine.fixedSize || app.ui.panelOpen()) return false;
    const sheet = ui.querySelector('.explore__hint:not([hidden])')?.getBoundingClientRect(), o = sheet?.width > 0 ? stage.getBoundingClientRect() : null;
    layer.avoid(o ? { x: sheet.left - o.left, y: sheet.top - o.top, width: sheet.width, height: sheet.height } : null);
    startVisit(visit, id); guest = id;
    hideCard();
    if (engine.sceneMode === 'story' && app.director?.playing) { held = true; app.director.pause(); held = false; mine = true; }
    say(t('missions.visitor.appeared'));
    engine.requestRender();
    return true;
  }
  // 단추를 거둔다. 초점이 와 있었으면 있던 곳으로 돌려보낸다
  function dropButton() {
    const had = document.activeElement === button;
    button.hidden = true;
    if (had) (back?.isConnected ? back : ui.querySelector('.shell__tab[aria-current="page"]'))?.focus({ preventScroll: true });
  }
  // 떠났다: 세워 둔 스토리는 이어서 튼다 (서랍은 스토리를 세우지 않으므로 서랍이 열려 떠났을 때에도)
  function gone(resume = true) {
    visit.id = null; visit.out = 0; visit.wave = 0; px = NaN;
    if (!button.hidden) dropButton();
    if (mine && resume && app.settings.get('mode') === 'story' && !app.director.playing) app.director.play();
    mine = false;
    patience.left(guest, missions.has(guest), last);
    stage.classList.remove('visitors-over');
    engine.requestRender();
  }
  const dismiss = (resume) => { hideCard(); detector.reset(); if (visit.id) gone(resume); };
  function greet() {
    const id = visit.id;
    if (!catchVisit(visit)) return false;
    const fresh = missions.caught(id), who = t(`missions.visitor.${id}.name`), about = t(`missions.visitor.${id}.line`);
    kicker.textContent = t(fresh ? 'missions.visitor.new' : 'missions.visitor.again'); name.textContent = who; line.textContent = about;
    card.hidden = false; placeCard();
    clearTimeout(cardTimer); cardTimer = setTimeout(hideCard, CARD_MS);
    say(`${t('missions.visitor.met', { name: who })} ${about}`);
    engine.requestRender();
    return true;
  }
  // 말풍선은 손님의 머리 위, 자리가 없으면 발밑에
  function placeCard() {
    const { x, y, size } = layer.box, o = stage.getBoundingClientRect(), safe = engine.labels.safe, w = card.offsetWidth, h = card.offsetHeight, half = size / 2 + 8;
    const above = y - half - h >= safe.top + 4, left = Math.min(Math.max(x - w / 2, safe.left + 8), o.width - safe.right - w - 8);
    card.classList.toggle('is-below', !above);
    card.style.left = `${o.left + left}px`; card.style.top = `${o.top + (above ? y - half - h : y + half)}px`;
    card.style.setProperty('--visitors-tip', `${Math.min(Math.max(x - left, 18), w - 18)}px`);
  }
  app.visitors = { visit, greet, show, lost: () => { if (visit.id) { visit.until = Math.min(visit.until, visit.age); hideCard(); } } };

  // ── 움직임을 듣는다
  let stir = false, timer = 0, hinted = false;
  // 한동안 아무 움직임이 없으면 처음부터 다시 센다. 엔진의 시계는 쉬는 동안 가지 않으므로 타이머로 본다.
  function settle() { timer = 0; if (stir) { stir = false; timer = setTimeout(settle, QUIET_MS); } else detector.reset(); }
  bus.on('view', (view) => {
    if (engine.fixedSize || visit.id || app.ui.panelOpen()) { detector.reset(); return; }
    stir = true; if (!timer) timer = setTimeout(settle, QUIET_MS);
    const who = detector.feed(view.log, engine.clock.time * 1000);
    if (who === null) return;
    if (who !== NOBODY) { if (patience.ready(who, last)) show(who); }
    else if (!hinted && found() < PLACES.length && !ui.querySelector('.shell__toast:not([hidden])')) { hinted = true; app.ui.toast(t('missions.hint.moved'), HINT_MS); }
  });
  bus.on('frame', (frame) => {
    const now = frame.time * 1000, dt = Math.min(100, Math.max(0, now - last));
    last = now;
    if (!visit.id) return;
    if (engine.fixedSize) { dismiss(false); return; }
    const box = layer.box;
    if (!stepVisit(visit, dt, app.reducedMotion, awaited())) { gone(); return; }
    const open = visit.caughtAt < 0 && box.on;
    if (button.hidden === open) { if (open) button.hidden = false; else dropButton(); }
    if (Math.abs(box.x - px) + Math.abs(box.y - py) > 3 || Number.isNaN(px)) {
      px = box.x; py = box.y;
      const o = stage.getBoundingClientRect(), s = button.style;
      s.left = `${o.left + px - box.size / 2}px`; s.top = `${o.top + py - box.size / 2}px`; s.width = s.height = `${box.size}px`;
      if (!card.hidden) placeCard();
    }
    engine.requestRender(); // 멈춘 스토리에서도 손님은 움직인다
  });
  bus.on('panel', () => dismiss(true));
  bus.on('mode', () => dismiss(false));
  bus.on('story:play', () => { if (!held) mine = false; }); // 그 사이에 사람이 재생을 만졌으면 그 뜻을 따른다
  bus.on('missions', ({ type }) => { if (type === 'reset') patience.reset(); syncTexts(); });
  bus.on('lang', () => { hideCard(); syncTexts(); });

  // ── 고르기
  on(button, 'click', greet);
  on(button, 'focus', (e) => { back = e.relatedTarget; });
  on(window, 'keydown', (e) => {
    if (e.key !== 'Enter' || !visit.id || e.defaultPrevented || isTyping(e.target) || app.ui.panelOpen()) return;
    // 단추 위의 Enter 는 그 단추의 것이다. 다만 확대 · 축소 단추로 손님을 부른 사람과, 이미 고른 모드 탭에 초점이 남은 사람(글쇠로 막 들어온 때)에게는 알린 대로 인사가 된다
    if (e.target.closest?.('button, a, summary, [role="menu"], [role="listbox"], dialog') && !e.target.closest('.explore__zoom-in, .explore__zoom-out, .shell__tab[aria-current="page"]')) return;
    if (greet()) e.preventDefault();
  });
  // 스토리에서 누른 것은 장면을 넘긴다. 손님 위에서 누른 것이면 디렉터보다 먼저 받아 넘기지 않게 한다.
  const story = () => engine.sceneMode === 'story' && !app.ui.panelOpen();
  const over = (e, pad) => { if (!visit.id || !story()) return false; const o = stage.getBoundingClientRect(); return layer.covers(e.clientX - o.left, e.clientY - o.top, pad); };
  let down = null;
  on(stage, 'pointerdown', (e) => {
    down = e.button === 0 && e.isPrimary && over(e, e.pointerType === 'touch' ? 10 : 2) ? { x: e.clientX, y: e.clientY } : null;
    if (down) e.stopPropagation();
  }, { capture: true });
  on(stage, 'pointerup', (e) => {
    if (!down) return;
    const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10;
    down = null; e.stopPropagation();
    if (tap) greet();
  }, { capture: true });
  on(stage, 'pointermove', (e) => { if (e.pointerType === 'mouse') stage.classList.toggle('visitors-over', over(e, 2)); }, { passive: true });

  engine.labels.addBlocker('visitors', layer.block); // 맨 나중에: 다른 상자들이 어디 있는지 알고 자리를 고른다
  syncTexts();
}
