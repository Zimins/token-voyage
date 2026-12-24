// 앱 객체: 데이터·언어·설정·이벤트 버스를 한곳에 모은다. DOM 을 직접 만지지 않는다(환경은 env 로 받는다) → Node 에서 테스트 가능.
import { LANGS, pickLang, makeT } from './i18n.js';
import { makeFormat } from './format.js';
import { setFontLang } from './fonts.js';
import { buildModel } from './model.js';
import { makeJourney } from './journey.js';
import { homeFor } from './data/geo.js';
import { agentSeries } from './util/color.js';

export const VERSION = '0.1.0';
export const STORE_KEY = 'token-voyage:settings:v1';
export const MODES = ['story', 'explore', 'passport', 'data', 'rank'];
// 웹 페이지(payload.web)에서 쓸 수 있는 모드. 'shared' = 남이 공유한 여행(/s/<id>), 'signals' = 다른 사람들의 신호(/signals). 없으면 내 컴퓨터의 리포트다.
export const WEB_MODES = { shared: ['story', 'explore'], signals: ['explore'] };
export const webOf = (payload) => (Object.hasOwn(WEB_MODES, payload?.web?.kind ?? '') ? payload.web : null);
export const SCENE_MODES = ['story', 'explore']; // 3D 가 주인공인 모드
export const PANEL_MODES = ['passport', 'data', 'rank']; // 같은 id 의 'full' 패널이 화면을 차지하는 모드
export const SETTING_DEFAULTS = { lang: null, period: 'all', distance: null, mode: 'story', autoplay: true, quality: 'auto', reducedMotion: null };
// 다음에 열어도 남는 설정. mode 와 period 는 그 화면에서만 쓴다(리포트마다 데이터가 다르다).
export const PERSISTED = ['lang', 'distance', 'autoplay', 'quality', 'reducedMotion'];

// 지금 초기화 중인 모듈 이름. main.js 가 createLayer / init 을 부르는 동안 채운다.
// 그동안 건 버스·설정 구독은 이 이름을 기억해, 나중에 깨졌을 때 누구 것인지 오류에 적는다.
export const context = { owner: null };

// 구독 함수 하나가 던져도 나머지는 계속 불린다. 같은 함수의 오류는 한 번만 알린다.
function makeCaller(kind) {
  const owners = new WeakMap(), failed = new WeakSet();
  return {
    remember(fn) { if (context.owner && !owners.has(fn)) owners.set(fn, context.owner); },
    call(fn, name, a, b, c) {
      try { fn(a, b, c); } catch (e) {
        if (failed.has(fn)) return;
        failed.add(fn);
        console.error(`[${kind} ${name}${owners.has(fn) ? ` · ${owners.get(fn)}` : ''}]`, e);
      }
    },
  };
}

// 이벤트 버스. on() 은 떼는 함수를 돌려준다. emit 은 프레임마다 불려도 할당하지 않는다.
// 구독 목록은 바뀔 때마다 새 배열이 되므로, emit 도중에 구독을 걸거나 떼도 안전하다.
export function createBus() {
  const map = new Map();
  const caller = makeCaller('bus');
  return {
    on(event, fn) {
      caller.remember(fn);
      map.set(event, [...(map.get(event) ?? []), fn]);
      return () => map.set(event, (map.get(event) ?? []).filter((f) => f !== fn));
    },
    emit(event, data) {
      const list = map.get(event);
      if (!list) return;
      for (let i = 0; i < list.length; i++) caller.call(list[i], event, data);
    },
  };
}

// localStorage 를 쓸 수 없으면(사파리 file://, 차단 등) null → 메모리에만 둔다.
export function safeStorage(candidate) {
  try {
    const s = candidate ?? globalThis.localStorage;
    if (!s) return null;
    const probe = '__tv_probe__';
    s.setItem(probe, '1'); s.removeItem(probe);
    return s;
  } catch { return null; }
}

// 설정 저장소: get / set / subscribe. set(key, value, { persist: false }) 는 저장하지 않고 이번 화면에만 적용한다(URL 해시용).
export function createSettings(storage = null, defaults = SETTING_DEFAULTS, persisted = PERSISTED) {
  let saved = {};
  try { const raw = storage?.getItem(STORE_KEY); const parsed = raw ? JSON.parse(raw) : null; if (parsed && typeof parsed === 'object') saved = parsed; } catch { saved = {}; }
  const values = { ...defaults };
  for (const key of persisted) if (key in saved) values[key] = saved[key];
  const subs = new Map();
  const caller = makeCaller('settings');
  const write = () => { try { storage?.setItem(STORE_KEY, JSON.stringify(saved)); } catch { /* 저장 실패는 무시: 메모리 값은 살아 있다 */ } };
  return {
    get: (key) => values[key],
    set(key, value, { persist = true } = {}) {
      if (persist && persisted.includes(key) && !Object.is(saved[key], value)) { saved[key] = value; write(); }
      if (Object.is(values[key], value)) return;
      const old = values[key];
      values[key] = value;
      // 구독 함수 하나가 던져도 나머지 구독과 호출한 쪽은 멈추지 않는다.
      for (const fn of subs.get(key) ?? []) caller.call(fn, key, value, old, key);
      for (const fn of subs.get('*') ?? []) caller.call(fn, key, value, old, key);
    },
    // key 가 '*' 이면 모든 변경을 받는다. 떼는 함수를 돌려준다.
    subscribe(key, fn) {
      caller.remember(fn);
      subs.set(key, [...(subs.get(key) ?? []), fn]);
      return () => subs.set(key, (subs.get(key) ?? []).filter((f) => f !== fn));
    },
    all: () => ({ ...values }),
    persistent: Boolean(storage),
  };
}

// '#lang=ko&mode=explore&log=7.2&freeze=1' → { lang: 'ko', mode: 'explore', log: 7.2, freeze: true, … }  (SPEC §9)
export function parseParams(hash = '') {
  const raw = {};
  // 잘린 % 이스케이프(공유 링크가 중간에 끊긴 경우)는 그대로 둔다: 모르는 값은 어차피 기본값이 된다.
  const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };
  for (const part of String(hash).replace(/^#/, '').split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    raw[decode(i === -1 ? part : part.slice(0, i))] = i === -1 ? '1' : decode(part.slice(i + 1));
  }
  const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const flag = (v) => v != null && v !== '0' && v !== 'false';
  return {
    raw,
    lang: raw.lang ?? null,
    mode: MODES.includes(raw.mode) ? raw.mode : null,
    log: num(raw.log),
    slide: raw.slide ?? null,
    st: num(raw.st),
    freeze: flag(raw.freeze),
    period: raw.period ?? null,
    panel: raw.panel ?? null,
    rm: raw.rm == null ? null : flag(raw.rm),
    q: raw.q === 'low' || raw.q === 'high' ? raw.q : null,
    rank: raw.rank ?? null,
    size: raw.size === 'portrait' || raw.size === 'landscape' ? raw.size : null,
  };
}

// 고를 수 있는 기간. 맨 앞이 가장 넓은 기간이자 기본값이다.
//   payload.year 가 있으면 그 해만 담은 리포트다: 기간은 그 해 하나이고 고를 것이 없다. 없으면 'all' + 연도(최근 순).
export function periodsOf(payload) {
  if (/^\d{4}$/.test(payload?.year ?? '')) return [String(payload.year)];
  const years = new Set(Object.keys(payload?.days ?? {}).map((d) => d.slice(0, 4)));
  return ['all', ...[...years].sort().reverse()];
}
export const periodRange = (period) => (/^\d{4}$/.test(period) ? { from: `${period}-01-01`, to: `${period}-12-31` } : {});

// app.ui 의 창구. shell.js 가 attach() 로 실제 구현을 끼운다. 함수 자체는 바뀌지 않으므로 init 때 잡아 둔 참조도 계속 쓸 수 있다.
// shell 보다 먼저 초기화되는 모듈이 registerPanel 을 불러도 잃지 않는다(모아 두었다가 attach 때 등록).
export function createUiPort() {
  let impl = null;
  const queued = [];
  const early = (name) => console.warn(`[ui] ${name}() was called before the shell was ready; nothing was shown`);
  return {
    registerPanel(def) { if (impl) impl.registerPanel(def); else queued.push(def); },
    openPanel(id) { if (impl) return impl.openPanel(id); early('openPanel'); return false; },
    closePanel(id) { if (impl) impl.closePanel(id); },
    panelOpen() { return impl ? impl.panelOpen() : null; },
    toast(text, ms) { if (impl) impl.toast(text, ms); else early('toast'); },
    announce(text) { if (impl) impl.announce(text); else early('announce'); },
    attach(next) { impl = next; for (const def of queued.splice(0)) impl.registerPanel(def); },
    get ready() { return Boolean(impl); },
  };
}

// env: { storage, languages: ['ko-KR', …], timeZone, systemReducedMotion: () => bool, region }
export function createApp({ payload, params = parseParams(''), env = {} }) {
  const bus = createBus();
  const settings = createSettings(env.storage ?? null);
  const periods = periodsOf(payload);
  const web = webOf(payload), modes = web ? WEB_MODES[web.kind] : MODES;

  // URL 해시는 저장하지 않고 이번 화면에만 적용한다.
  const soft = { persist: false };
  if (params.lang && LANGS.some((l) => l.code === params.lang)) settings.set('lang', params.lang, soft);
  if (params.period && periods.includes(params.period)) settings.set('period', params.period, soft);
  if (modes.includes(params.mode)) settings.set('mode', params.mode, soft);
  if (!modes.includes(settings.get('mode'))) settings.set('mode', modes[0], soft);
  if (params.rm != null) settings.set('reducedMotion', params.rm, soft);
  if (params.q) settings.set('quality', params.q, soft);
  if (!periods.includes(settings.get('period'))) settings.set('period', periods[0], soft);
  if (settings.get('distance') !== 'km' && settings.get('distance') !== 'mi') {
    const region = env.region ?? String(env.languages?.[0] ?? '').split('-')[1] ?? '';
    settings.set('distance', ['US', 'GB', 'LR', 'MM'].includes(region.toUpperCase()) ? 'mi' : 'km', soft);
  }

  const app = {
    version: VERSION,
    payload, params, periods,
    web, modes,                       // web: 웹 페이지로 열렸으면 { kind, … }, 아니면 null · modes: 이 화면에서 쓸 수 있는 모드
    model: null, journey: null,
    lang: null, t: null, fmt: null,
    home: null,                       // { zone, city, lat, lon, countryCode, guessed } — 지구본에서의 "우리 집"
    settings, bus,
    engine: null, director: null,
    ui: createUiPort(),               // shell.js 가 attach() 로 채운다
    rank: null,                       // rank/client.js 가 채운다
    share: null,                      // 공유 단추가 하는 일 { available, press() }: ui/share.js 가, 웹 페이지에서는 web/page.js 가 채운다
    signals: null,                    // web/signals.js 가 채운다 (/signals 에서만): { status, list, startLog, load() }
    frozen: Boolean(params.freeze),
    hasData: false,
    // 움직임 줄이기: 설정(true/false)이 있으면 그것, 없으면 시스템 설정
    get reducedMotion() { const v = settings.get('reducedMotion'); return v == null ? Boolean(env.systemReducedMotion?.()) : Boolean(v); },
  };

  // 가장 넓은 기간의 모델과, 그것으로 정한 도구별 색 계열. payload 는 바뀌지 않으므로 한 번만 만든다.
  let modelAll = null, series = null;
  Object.defineProperties(app, {
    modelAll: { enumerable: true, get: () => (modelAll ??= settings.get('period') === periods[0] && app.model ? app.model : buildModel(payload, periodRange(periods[0]))) },
    series: { enumerable: true, get: () => (series ??= agentSeries(app.modelAll.agents, payload?.agentInfo ?? null)) },
  });

  // app.t 와 app.fmt 는 언어가 바뀌어도 같은 객체다: init 에서 `const { t, fmt } = app` 로 잡아 두어도 새 언어를 따른다.
  //   t 는 현재 표로 넘기는 함수, fmt 는 현재 포매터를 프로토타입으로 둔 빈 객체. (fmt 의 메서드를 따로 떼어 잡아 두지는 말 것)
  //   웹 페이지에서는 보는 사람이 주인이 아니다: 주인에게 말하는 글("내 줄의 끝")은 web.own.<키> 에 있는 글이 대신한다 (SHARE.md §5).
  //   신호 페이지에는 줄이 없다: 줄을 말하는 글은 signals.own.<키> 가 먼저 대신한다
  let translate = null;
  const swaps = !web ? [] : web.kind === 'signals' ? ['signals.own.', 'web.own.'] : ['web.own.'];
  const textKey = (key) => { for (const p of swaps) if (translate.has(p + key)) return p + key; return key; };
  const t = (key, vars) => translate(textKey(key), vars);
  t.has = (key) => translate.has(key);
  t.own = (key) => translate.own(textKey(key));
  const fmt = {};
  app.t = t; app.fmt = fmt;
  function applyLang() {
    app.lang = pickLang(settings.get('lang'), env.languages ?? []);
    translate = makeT(app.lang);
    setFontLang(app.lang.code);
    Object.setPrototypeOf(fmt, makeFormat(app.lang.intl, { distance: settings.get('distance'), t }));
    app.home = homeFor(env.timeZone ?? null, app.lang.code);
  }
  function applyData() {
    app.model = buildModel(payload, periodRange(settings.get('period')));
    app.hasData = app.model.totals.total > 0;
    // 지역 사다리는 "우리 집" 나라를 따른다(시간대를 모르면 언어 기본값). 웹 페이지에서는 도시 이름이 없는 사다리: 주인이 사는 나라를 모른다.
    app.journey = makeJourney(app.model, { locale: app.lang.intl, country: web ? '' : app.home?.countryCode ?? null });
    if (web?.kind === 'signals') app.journey.rings = []; // 신호 사이에 회사들의 고리가 섞이면 무엇이 신호인지 흐려진다: 고리 · 레일 · 목록 어디에도 내지 않는다
  }
  applyLang();
  applyData();

  settings.subscribe('lang', () => { applyLang(); applyData(); bus.emit('lang', app.lang); });
  settings.subscribe('distance', () => { applyLang(); bus.emit('lang', app.lang); }); // 단위가 바뀌면 글자를 모두 다시 그린다
  settings.subscribe('period', (value) => { applyData(); bus.emit('period', value); });
  settings.subscribe('mode', (value, old) => bus.emit('mode', { mode: value, from: old }));
  settings.subscribe('*', (value, old, key) => bus.emit('settings', { key, value, old }));
  return app;
}
