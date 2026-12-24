// 다른 사람들의 신호를 받아 오고 보여 준다 (SHARE.md §6). /signals 페이지에서만 동작한다.
//   받아 오기  GET /v1/signals (같은 주소). 페이지가 보내는 요청은 이것뿐이고, 열 때 한 번 · "다시 시도" 를 누를 때만 보낸다.
//   처음 화면  책상에서 시작해, 신호가 도착하면 가장 많이 모인 곳까지 한 번에 물러난다. 그사이 스스로 움직였거나 주소에 배율이 있으면 그대로 둔다.
//   글         몇 개를 찾았는지 · 어떻게 다니는지(다니기 시작하면 사라진다). 넓은 화면은 왼쪽 위, 좁은 화면은 조작부 바로 위. 페이지의 제목은 위쪽 막대에 있다.
//   목록       아래 줄의 "신호 목록": 그리는 점과 같은 것을 키보드와 낭독기로 하나씩 연다.
// app.signals = { status: 'loading' | 'ready' | 'empty' | 'error', list, startLog, load(), readout(viewLog) }, 바뀌면 버스 'signals'.
import { el, on } from '../util/dom.js';
import { frameLog } from '../journey.js';
import { readSignals, startLogOf, whereAre } from './signals.calc.js';

const URL_PATH = '/v1/signals', TIMEOUT_MS = 15000;
const FLIGHT_S = 4, TRAVELED = 1.2, FADE_MS = 600; // 이만큼(로그 단위) 다녀 보면 안내를 거둔다
const ICON_LIST = 'M12 10.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM8.5 15.5a5 5 0 010-7M15.5 8.5a5 5 0 010 7M5.7 18.3a9 9 0 010-12.6M18.3 5.7a9 9 0 010 12.6'; // 퍼져 나가는 신호

export function init(app) {
  if (app.web?.kind !== 'signals' || !app.engine.ok) return; // 3D 를 못 쓰면 보일 곳이 없다: 서버가 글로 써 둔 화면(#plain)이 남는다
  const { t, fmt, engine } = app, html = document.documentElement;
  const where = { kind: '', n: 0 };
  const WHERE_KEY = { here: 'signals.view.here', beyond: 'signals.view.beyond', within: 'signals.view.within', none: 'signals.view.none' };
  const state = app.signals = {
    status: 'loading', list: [], startLog: null,
    load,
    // 지금 배율에서 신호가 어디 있는지 한마디 (탐색 모드의 배율 읽기에 붙는다)
    readout(viewLog) {
      if (state.status !== 'ready') return '';
      whereAre(state.list, viewLog, where);
      return t(WHERE_KEY[where.kind], { count: where.n, n: fmt.full(where.n) });
    },
  };

  // ── 받아 오기
  async function load() {
    set('loading', []);
    let list = null;
    try {
      const res = await fetch(URL_PATH, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) list = readSignals(await res.json());
    } catch { list = null; } // 끊김 · 시간 초과 · JSON 이 아닌 답
    set(!list ? 'error' : list.length ? 'ready' : 'empty', list ?? []);
    if (state.status === 'ready' && app.params.log == null && Math.abs(engine.view.log - app.journey.viewLog) < 0.01) { // 아직 책상 앞이다
      flying = true; engine.setView(state.startLog, { animate: true, duration: FLIGHT_S });
    }
    app.ui.announce(statusText());
  }
  function set(status, list) {
    state.status = status; state.list = list; state.startLog = startLogOf(list);
    html.dataset.signals = status;
    sync();
    app.bus.emit('signals', state);
    app.explore?.refresh();
  }

  // ── 글
  const status = el('h2', { class: 'signals__status' }), guide = el('p', { class: 'signals__guide' });
  const retry = el('button', { type: 'button', class: 'btn signals__retry', onclick: () => { panel.focus({ preventScroll: true }); load(); } });
  const panel = el('section', { class: 'signals', tabindex: '-1' }, status, guide, retry);
  app.dom.ui.append(panel);
  const coarse = matchMedia('(pointer: coarse)');
  let used = false, from = 0, guided = false, flying = false; // flying: 처음의 이동은 스스로 다닌 거리로 치지 않는다
  const statusText = () => (state.status === 'ready' ? t('signals.count', { count: state.list.length, n: fmt.full(state.list.length) }) : t({ loading: 'signals.loading', empty: 'signals.empty', error: 'signals.error' }[state.status]));
  function sync() {
    panel.setAttribute('aria-label', t('signals.title'));
    status.textContent = statusText();
    guide.textContent = t(coarse.matches ? 'signals.guideTouch' : 'signals.guide');
    guide.hidden = guided || state.status !== 'ready';
    retry.textContent = t('signals.retry'); retry.hidden = state.status !== 'error';
    panel.dataset.status = state.status;
    menu?.button.toggleAttribute('disabled', state.status !== 'ready');
    menu?.label(t('signals.list'), state.status === 'ready' ? statusText() : t('signals.list'));
  }
  // 손을 댄 뒤로 웬만큼 다녔으면 다니는 법은 안 것이다
  const touched = () => { if (!used) { used = true; from = flying ? state.startLog : engine.view.log; } };
  for (const type of ['wheel', 'pointerdown', 'keydown']) on(window, type, touched, { passive: true, capture: true });
  app.bus.on('view', (view) => {
    if (flying && Math.abs(view.log - state.startLog) < 0.01) flying = false;
    if (flying) return;
    if (!used || guided || state.status !== 'ready' || Math.abs(view.log - from) < TRAVELED) return;
    guided = true; guide.classList.add('is-leaving');
    setTimeout(sync, app.reducedMotion ? 0 : FADE_MS);
  });
  // 좁은 화면에서는 설명 카드가 같은 자리에 뜬다
  app.bus.on('explore:focus', ({ chosen }) => panel.classList.toggle('is-aside', chosen !== null));

  // 장면의 이름표가 이 글을 피하게 한다
  const box = { x: 0, y: 0, w: 0, h: 0 };
  function measure() {
    const r = panel.getBoundingClientRect(), o = app.dom.stage.getBoundingClientRect(), shown = getComputedStyle(panel).visibility !== 'hidden';
    box.x = r.left - o.left; box.y = r.top - o.top; box.w = shown ? r.width : 0; box.h = r.height;
    engine.requestRender();
  }
  new ResizeObserver(measure).observe(panel);
  app.bus.on('resize', measure);
  engine.labels.addBlocker('signals', (frame, overlay, out) => {
    if (!box.w || panel.classList.contains('is-aside')) return false;
    const k = overlay.dpr;
    out.x = box.x * k; out.y = box.y * k; out.w = box.w * k; out.h = box.h * k;
    return true;
  });

  // ── 목록: 가까운 것부터, 사다리의 묶음(도시 · 지구 · 달 …)으로 나눈다
  const menu = app.explore?.addMenu({ glyph: ICON_LIST, build, first: true }) ?? null;
  function build(root) {
    const stages = app.journey.stages, items = [], view = engine.view.log;
    let group = null, box2 = null, start = 0, gap = Infinity;
    for (const s of state.list) {
      const g = (stages.findLast((x) => x.m <= s.m) ?? stages[0]).group;
      if (g !== group) {
        group = g;
        const name = t(`explore.group.${g}`);
        box2 = el('div', { class: 'explore__menu-group', role: 'group', 'aria-label': name }, el('p', { class: 'explore__menu-head', 'aria-hidden': 'true', text: name }));
        root.append(box2);
      }
      const label = engine.layers.get('signals')?.labelOf(s.id), at = frameLog(s.log);
      if (!label) continue;
      const item = el('button', { type: 'button', class: 'explore__item explore__item--signal', dataset: { id: s.id, name: label.text },
        'aria-label': t('explore.jump.itemYou', { name: label.text, distance: fmt.distance(s.m, { digits: 2, long: true }) }),
        onclick: () => { menu.menu.close(); app.explore.goTo(label, 'signals', at); } },
      el('span', { class: 'explore__item-mark' }), el('span', { class: 'explore__item-name', text: label.text }), el('span', { class: 'explore__item-sub', text: label.sub }));
      if (Math.abs(at - view) < gap) { gap = Math.abs(at - view); start = items.length; }
      items.push(item); box2.append(item);
    }
    return { items, start };
  }

  app.bus.on('lang', sync);
  load();
}
