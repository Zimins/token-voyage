// 부팅: 데이터 → 모델 → 언어 → 앱 → 모듈 (순서 고정).
// 모든 모듈 파일을 여기서 정적으로 가져오므로, 모듈 담당자는 자기 파일만 고치면 된다 (이 파일은 동결: 건드리지 않는다).
//   장면 모듈: createLayer(app) 를 내보낸다 → 아래 순서대로 레이어로 등록된다.
//   스토리·UI·그 밖의 모듈: init(app) 을 내보내면 아래 순서대로 불린다 (없으면 건너뛴다).
// 모듈 하나가 깨져도 나머지는 뜬다: createLayer · init · 해시 적용의 각 단계 · 첫 프레임을 따로 감싸고, 오류에는 모듈 이름을 붙인다.
import { FONT_STACK } from './fonts.js';
import { fixCanvasAlign } from './util/canvastext.js';
import { createApp, parseParams, safeStorage, context, PANEL_MODES } from './app.js';
import { createEngine } from './engine/engine.js';

import * as backdrop from './scene/backdrop.js';
import * as desk from './scene/desk.js';
import * as home from './scene/home.js';
import * as street from './scene/street.js';
import * as city from './scene/city.js';
import * as region from './scene/region.js';
import * as earth from './scene/earth.js';
import * as moon from './scene/moon.js';
import * as solar from './scene/solar.js';
import * as stars from './scene/stars.js';
import * as galaxy from './scene/galaxy.js';
import * as cosmos from './scene/cosmos.js';
import * as signalsLayer from './scene/signals.js';
import * as visitorsLayer from './scene/visitors.js';
import * as reach from './scene/reach.js';

import * as director from './story/director.js';
import * as timeline from './story/timeline.js';
import * as countup from './story/countup.js';
import * as captions from './story/captions.js';

import * as shell from './ui/shell.js';
import * as rail from './ui/rail.js';
import * as explore from './ui/explore.js';
import * as settings from './ui/settings.js';
import * as exportPanel from './ui/export.js';
import * as share from './ui/share.js';
import * as webPage from './web/page.js';
import * as webSignals from './web/signals.js';
import * as dataPanel from './ui/panels/data.js';
import * as passportPanel from './ui/panels/passport.js';
import * as rankPanel from './ui/panels/rank.js';

import * as stamps from './passport/stamps.js';
import * as badges from './passport/badges.js';
import * as rankClient from './rank/client.js';
import * as rankPayload from './rank/payload.js';
import * as video from './export/video.js';

import * as missionStore from './missions/store.js';
import * as visitors from './missions/visitors.js';
import * as missions from './missions/missions.js';

// 등록 순서. 그리는 순서는 renderOrder 와 카메라 거리로 정해진다(engine/layers.js): 배경은 맨 뒤, 도달(줄과 고리)은 맨 앞.
const SCENE = { backdrop, desk, home, street, city, region, earth, moon, solar, stars, galaxy, cosmos, signals: signalsLayer, visitors: visitorsLayer, reach };
// init 순서: 랭킹 클라이언트 → 디렉터 → 뼈대(app.ui 구현) → 자막 → 나머지 UI → 패널들.
// 뼈대보다 먼저 초기화되는 모듈이 app.ui.registerPanel 을 불러도 된다(뼈대가 뜰 때 등록된다). toast · announce · openPanel 은 뼈대가 뜬 뒤에만 동작한다.
const MODULES = {
  'missions/store': missionStore, 'rank/client': rankClient, 'rank/payload': rankPayload, 'passport/stamps': stamps, 'passport/badges': badges, 'export/video': video,
  'story/director': director, 'story/timeline': timeline, 'story/countup': countup, 'ui/shell': shell, 'story/captions': captions,
  'ui/rail': rail, 'ui/explore': explore, 'ui/settings': settings, 'ui/export': exportPanel, 'ui/share': share,
  'web/page': webPage, 'web/signals': webSignals, 'missions/visitors': visitors, 'missions/missions': missions,
  'ui/panels/data': dataPanel, 'ui/panels/passport': passportPanel, 'ui/panels/rank': rankPanel,
};

function readPayload() {
  if (window.__REPORT__ && typeof window.__REPORT__ === 'object') return window.__REPORT__;
  try {
    const data = JSON.parse(document.getElementById('data').textContent);
    if (data && typeof data === 'object' && data.days) return data;
  } catch { /* 데이터가 아직 채워지지 않은 틀(template.html)을 그대로 연 경우 */ }
  return { generatedAt: null, today: null, days: {} };
}

function boot() {
  const root = document.documentElement;
  const payload = readPayload();
  window.__REPORT__ = payload;
  const params = parseParams(location.hash);
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let timeZone = null;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timeZone = null; } // 화면 안에서만 쓴다 (SPEC §3.5)
  const app = createApp({ payload, params, env: { storage: safeStorage(), languages: navigator.languages ?? [navigator.language], timeZone, systemReducedMotion: () => Boolean(media?.matches) } });
  app.dom = { stage: document.getElementById('stage'), gl: document.getElementById('gl'), overlay: document.getElementById('overlay'), ui: document.getElementById('ui'), live: document.getElementById('live') };
  fixCanvasAlign(); // 사파리 엔진의 힌디어 맞춤 오류 (멀쩡한 브라우저에서는 아무것도 바꾸지 않는다)
  root.lang = app.lang.code; root.dir = app.lang.dir; root.style.setProperty('--font', FONT_STACK);
  if (params.size) app.dom.stage.dataset.size = params.size;

  const engine = createEngine(app, app.dom);
  app.engine = engine;
  root.dataset.webgl = engine.ok ? '1' : '0';
  // 움직임 줄이기(설정이 자동이면 시스템 값)를 CSS 가 볼 수 있게 내보낸다.
  const syncMotion = () => { root.dataset.rm = app.reducedMotion ? '1' : '0'; };
  syncMotion();
  app.bus.on('settings', ({ key }) => { if (key === 'reducedMotion') syncMotion(); });

  // 한 모듈이 깨져도 나머지는 뜬다. 그동안 건 버스·설정 구독에는 모듈 이름이 붙는다(나중에 깨졌을 때 오류에 적힌다).
  const guard = (kind, name, fn) => { context.owner = name; try { fn(); } catch (e) { console.error(`[${kind} ${name}]`, e); } finally { context.owner = null; } };
  if (engine.ok) for (const [name, mod] of Object.entries(SCENE)) guard('layer', `scene/${name}`, () => engine.layers.register(mod.createLayer));
  for (const [name, mod] of Object.entries(MODULES)) if (typeof mod.init === 'function') guard('init', name, () => mod.init(app));

  // 도구용 창구: 스토리 시간 time 의 한 프레임을 그대로 그린다. 부팅의 나머지가 깨져도 언제나 있다.
  window.__voyage = {
    app,
    renderFrame(time) {
      if (typeof time === 'number' && engine.sceneMode === 'story') app.director?.seek(time);
      engine.renderFrame(time);
    },
    get storyDuration() { return app.director?.duration ?? 0; },
  };

  // URL 해시의 상태를 적용한다 (SPEC §9). 처음 한 번과 해시가 바뀔 때. 단계마다 따로 감싼다: 하나가 깨져도 다음 단계는 간다.
  const step = (name, fn) => { try { fn(); } catch (e) { console.error(`[boot ${name}]`, e); } };
  function applyParams(p, first) {
    const d = app.director;
    if (!first) step('settings', () => {
      const soft = { persist: false };
      if (p.lang) app.settings.set('lang', p.lang, soft);
      if (p.period && app.periods.includes(p.period)) app.settings.set('period', p.period, soft);
      if (p.rm != null) app.settings.set('reducedMotion', p.rm, soft);
      if (p.q) app.settings.set('quality', p.q, soft);
    });
    step('mode', () => {
      // 3D 를 못 쓰면 데이터 모드로(이미 패널 모드면 그대로). mode 없이 slide 만 있으면 스토리로 본다.
      const asked = p.mode ?? (p.slide ? 'story' : first ? app.settings.get('mode') : null);
      const mode = engine.ok ? asked : (PANEL_MODES.includes(asked) ? asked : first || asked ? 'data' : null);
      if (!mode || !app.modes.includes(mode)) return; // 웹 페이지에는 없는 모드가 있다. 3D 를 못 쓰면 web/page.js 가 글로 된 화면을 남겨 둔다
      if (app.settings.get('mode') !== mode) app.settings.set('mode', mode, { persist: false });
      else if (first) app.bus.emit('mode', { mode, from: null });
    });
    step('view', () => {
      if (app.settings.get('mode') === 'explore') engine.setView(p.log ?? (first ? app.journey.viewLog : engine.view.log));
      else if (p.log != null) engine.setView(p.log);
    });
    step('story', () => {
      if (!d) return;
      // slide 만: 그 슬라이드의 자막이 다 나온 시점 · st 만: 스토리 전체 시간 · 둘 다: 그 슬라이드 안에서 st 초
      if (p.slide && p.st != null) d.goto(p.slide, p.st);
      else if (p.slide) d.goto(p.slide, d.timeline.slides.find((s) => s.id === p.slide)?.settle ?? 0);
      else if (p.st != null) d.seek(p.st);
    });
    step('panel', () => { if (p.panel) app.ui.openPanel(p.panel); });
    // 고정 화면의 시계: 스토리에서는 스토리 전체 시간, 그 밖에는 st (없으면 0). __voyage.renderFrame(time) 과 같은 그림이 나온다.
    step('clock', () => { if (app.frozen) engine.clock.set(app.settings.get('mode') === 'story' && d ? d.time : (p.st ?? 0)); });
  }
  applyParams(params, true);
  window.addEventListener('hashchange', () => { const p = parseParams(location.hash); app.params = p; applyParams(p, false); engine.requestRender(); });
  media?.addEventListener?.('change', () => { app.bus.emit('settings', { key: 'reducedMotion', value: app.settings.get('reducedMotion') }); });

  step('start', () => {
    if (app.frozen || !engine.ok) {
      engine.renderFrame(engine.clock.time); // 고정 화면: 루프 없이 딱 그 상태만
    } else {
      engine.start();
      if (app.settings.get('mode') === 'story' && params.st == null && !params.slide) {
        // 자동 재생을 껐거나 움직임 줄이기면 첫 슬라이드의 자막이 다 나온 상태로 멈춰 둔다 (SPEC §3.7)
        if (app.settings.get('autoplay') && !app.reducedMotion) { app.director?.seek(0); app.director?.play(); } else app.director?.goto(0);
      }
    }
  });
  root.dataset.ready = '1'; // 도구가 기다리는 표시. 앞 단계가 깨져도 반드시 붙는다.
}

boot();
