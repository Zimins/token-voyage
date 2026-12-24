// 비밀 임무를 지켜보는 곳 (MISSIONS.md). 규칙은 rules.js, 기록은 store.js, 보여 주는 곳은 여권 끝의 ui/panels/missions.js 다.
//   듣는 것   버스 'missions'(손님을 찾았다 · 이름을 적었다) · 'explore:focus'(무엇을 골랐나) · 'view'(배율의 움직임) · 'lang' · 공유 서랍의 복사 · 이메일 · 공유 단추
//   하는 일   마친 임무를 기록하고 토스트 하나로 알린다. 여럿이 한꺼번에 끝나도 한 줄이고, 다른 알림(손님의 말풍선 · "복사했습니다")이 떠 있으면 그것이 끝난 뒤에 나온다.
//   app.missions.list()   여권이 그릴 목록 (rules.js 의 evaluate)
//   app.missions.shimmer  모두 마친 보상: 줄이 무지개색으로 반짝인다. 이 화면이 떠 있는 동안만 기억한다 (그리는 곳은 scene/reach.js)
// 고정 화면(freeze)에서는 아무것도 듣지 않는다. 시각은 입력 이벤트가 들고 온 것만 쓴다: 시계를 읽지 않는다.
import { Vector3 } from 'three';
import CREW from '../data/crew.json' with { type: 'json' };
import { EARTH } from '../data/world.js';
import { CREW_LOG } from '../scene/galaxy.crew.js';
import { DOT_LABELS, DOT_LOG, LAST, SIGNAL_GAP_MS, createTrip, due, evaluate, missionOf } from './rules.js';

const SETTLE_MS = 700, WAIT_MS = 400, TOAST_MS = 5200;
const DOT_FAR = 18.5; // 이보다 멀면 태양계는 한 점도 아니다: 그때는 '현재 위치' 라벨이 그 자리다
const DOT_PICK = 9;   // 점을 고를 수 있는 반경 (CSS 픽셀, 손가락이면 pad 가 더해진다)
const PALE_BLUE_DOT = { metres: 6e12, date: '1990-02-14', source: 'NASA Science: Pale Blue Dot, taken by Voyager 1 on 14 February 1990, about 6 billion km from the Sun' };
const ZOOM_KEYS = new Set(['+', '=', '-', '_']), RAIL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']), RAIL_JUMPS = new Set(['Home', 'End']);
const RIDES = '.explore__home, .explore__item, .explore__fact-go', ZOOMS = '.explore__zoom-in, .explore__zoom-out';

// 이 화면에서 할 수 있는 임무: 링크를 만들 수 없는 리포트에는 "신호 보내기" 가, 웹 페이지에는 공유 서랍과 여권이 없다
function possible(app) {
  if (app.web) return ['guests', 'dot', 'trip', 'polyglot'];
  const scene = app.engine?.ok ? ['guests', 'dot', 'trip'] : [];
  return [...scene, ...(app.share?.client?.available || app.missions.count('signal') ? ['signal'] : []), 'polyglot', 'crew', ...(scene.length ? [LAST] : [])]; // 3D 를 못 쓰는 기기에는 반짝일 줄이 없다
}

export function init(app) {
  const { missions, bus, engine, t, fmt } = app;
  missions.shimmer = false;
  missions.list = () => evaluate(missions.state, { crew: CREW, only: possible(app) });
  if (app.frozen) return;

  // ── 알림: 모아서 한 번
  const news = [];
  let timer = 0;
  const later = (ms) => { if (!timer) timer = setTimeout(flush, ms); };
  function flush() {
    timer = 0;
    if (!news.length) return;
    // 떠 있는 알림이나 손님의 말풍선을 덮지 않고, 영상을 만드는 동안에는 기다린다
    if (engine?.fixedSize || app.dom.ui.querySelector('.shell__toast:not([hidden]), .visitors__card:not([hidden])')) { later(WAIT_MS); return; }
    const list = missions.list(), ids = [...new Set(news.map(missionOf))], first = !app.web && missions.state.done.length === news.length;
    news.length = 0;
    const m = list.find((x) => x.id === ids[0]), name = t(`missions.m.${ids[0]}.name`);
    const text = ids.includes(LAST) ? t('missions.toast.all')
      : ids.length > 1 ? t('missions.toast.many', { count: ids.length, n: fmt.full(ids.length) })
        : m.tier > 1 ? t('missions.toast.tier', { name, tier: fmt.full(m.tier), total: fmt.full(m.goals.length) })
          : t(first ? 'missions.toast.first' : 'missions.toast.one', { name });
    app.ui.toast(text, TOAST_MS); app.ui.announce(text);
  }
  function settle() {
    for (let keys = due(missions.list(), missions.state); keys.length; keys = due(missions.list(), missions.state)) {
      for (const key of keys) if (missions.finish(key)) news.push(key);
      if (keys.includes(LAST)) missions.shimmer = true;
    }
    if (news.length) later(SETTLE_MS);
  }
  bus.on('missions', ({ type }) => { if (type === 'reset') { news.length = 0; missions.shimmer = false; engine?.requestRender(); } else if (type !== 'done' && type !== 'sync') settle(); }); // sync: 고친 탭이 이미 알렸다
  const finish = (id) => { if (missions.finish(id)) { news.push(id); settle(); } };

  // ── 신호 보내기: 공유 서랍에서 링크를 건넨 것만. 그림을 복사하거나 링크를 만드는 것은 아니다
  let sent = -Infinity;
  const link = (target) => target.closest?.('.share__links')?.contains(target.closest('[data-key="copy"], [data-key="mail"], [data-key="send"]'));
  function onSend(e) {
    if (e.timeStamp - sent < SIGNAL_GAP_MS || !link(e.target) || !app.share?.client?.url()) return;
    sent = e.timeStamp;
    missions.bump('signal');
  }

  // ── 열네 개의 인사: 말을 바꾸면 보던 말과 새 말을 함께 적는다. 바꾸기 전에는 아무것도 적지 않는다
  let lang = app.lang.code;
  bus.on('lang', () => {
    const from = lang, langs = missions.state.notes.langs;
    lang = app.lang.code;
    if (from !== lang && !(langs.includes(from) && langs.includes(lang))) missions.remember('langs', [...new Set([...langs, from, lang])]);
  });

  if (engine?.ok) {
    // ── 승무원의 별 앞으로 데려간다 (여권의 단추)
    missions.star = (who) => {
      const label = engine.layers.get('galaxy')?.crew(who.github);
      if (!label) return;
      app.settings.set('mode', 'explore'); engine.rig.resetOrbit(); app.explore.goTo(label, 'galaxy', CREW_LOG);
    };

    bus.on('panel', () => engine.requestRender()); // 서랍이 열려 있는 동안에는 별자리와 무지개가 없다

    // ── 창백한 푸른 점: 아주 멀리서는 지구에 이름표가 없다. 그 자리를 누르면 카드가 열린다 (키보드로는 '태양계 전체' 의 이름표가 같은 일을 한다)
    const dot = { id: DOT_LABELS[0], pos: [EARTH.radius / 1e6, 0, 0], text: '', kind: 'place', fact: { key: 'missions.dot.fact', vars: {}, title: '', kicker: '', source: PALE_BLUE_DOT.source, go: 'missions.dot.go' } }; // pos 는 지구 레이어의 단위(10^6 m)로: 카드의 "집으로" 가 갈 곳
    const texts = () => { dot.text = dot.fact.title = t('missions.m.dot.name'); dot.fact.kicker = t('missions.dot.kicker'); dot.fact.vars = { date: fmt.date(PALE_BLUE_DOT.date), distance: fmt.distance(PALE_BLUE_DOT.metres, { long: true, digits: 1 }) }; };
    texts(); bus.on('lang', texts);
    const v = new Vector3();
    engine.labels.addPicker(dot.id, (x, y, pad) => {
      if (engine.view.log < DOT_LOG || engine.view.log > DOT_FAR) return null;
      v.set(0, 0, 0).project(engine.camera);
      const px = (v.x * 0.5 + 0.5) * engine.size.w, py = (0.5 - v.y * 0.5) * engine.size.h;
      return v.z < 1 && Math.hypot(px - x, py - y) <= DOT_PICK + pad ? { label: dot, layerId: 'earth', rect: { x: px - 9, y: py - 9, w: 18, h: 18 }, point: { x: px, y: py } } : null;
    });
    bus.on('explore:focus', ({ chosen }) => { if (chosen !== null && engine.view.log >= DOT_LOG && DOT_LABELS.includes(chosen)) finish('dot'); });

    // ── 왕복 여행: 배율을 움직이는 손짓만 고른다 (engine/input.js · ui/rail.js 와 같은 조건). 한 손가락으로 돌아보는 것은 배율을 바꾸지 않는다
    const trip = createTrip(), stage = app.dom.stage, slides = app.web?.kind === 'signals'; // /signals 에서는 한 손가락으로 밀어도 배율이 바뀐다
    let railFrom = null; // 레일을 누른 높이. 끌지 않고 뗐으면 눈금까지 데려다 준다
    const onRail = (e) => Boolean(e.target.closest?.('.rail')), pinches = (e) => e.pointerType === 'touch' && (slides || !e.isPrimary) && stage.contains(e.target);
    const hear = (type, fn) => window.addEventListener(type, fn, { capture: true, passive: true });
    hear('wheel', (e) => { if (stage.contains(e.target)) trip.hand(e.timeStamp); });
    hear('keydown', (e) => {
      const rail = onRail(e);
      if (e.key === '0' || (rail && RAIL_JUMPS.has(e.key))) trip.ride(); else if (ZOOM_KEYS.has(e.key) || (rail && RAIL_KEYS.has(e.key))) trip.hand(e.timeStamp);
    });
    hear('pointerdown', (e) => { if (onRail(e)) railFrom = e.clientY; else if (pinches(e)) trip.hand(e.timeStamp); });
    hear('pointermove', (e) => { if (railFrom !== null ? Math.abs(e.clientY - railFrom) > 4 : pinches(e)) { if (railFrom !== null) railFrom = Infinity; trip.hand(e.timeStamp); } });
    const lift = () => { if (railFrom !== null && railFrom !== Infinity) trip.ride(); railFrom = null; };
    hear('pointerup', lift); hear('pointercancel', lift);
    hear('click', (e) => { if (e.target.closest?.(RIDES)) trip.ride(); else if (e.target.closest?.(ZOOMS)) trip.hand(e.timeStamp); });
    bus.on('mode', ({ mode }) => { if (mode !== 'explore') trip.ride(); });
    bus.on('view', (view) => { if (engine.sceneMode === 'explore' && trip.view(view.log) > 0) finish('trip'); });
  }
  if (!app.web) app.dom.ui.addEventListener('click', onSend, { capture: true });
  settle(); // 새 판의 승무원 명단에 적어 둔 이름이 실렸을 수 있다
}
