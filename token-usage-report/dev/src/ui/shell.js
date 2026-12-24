// 화면 뼈대: 위쪽 막대(제목 · 모드 탭 · 배율 표시 · 이전/재생/다음 · 언어 · 공유/내보내기/설정), 패널 틀, 토스트, 낭독 영역.
// 웹 페이지(app.web)의 막대에는 그 페이지에 있는 모드의 탭만 있고(하나뿐이면 없음), 영상 대신 링크들과 이메일 단추가 있다 (web/page.js · web.css).
// app.ui 의 실제 구현을 끼운다(app.ui.attach): registerPanel · openPanel · closePanel · panelOpen · toast · announce.
//
// 패널 자리는 둘이다.
//   full: 모드 화면(여권·데이터·랭킹). id 는 반드시 그 모드 이름이고, "mode 가 X 이다 ⇔ full 자리에 X 패널이 있다" 가 언제나 성립한다.
//         그래서 full 패널을 여닫는 것은 곧 모드를 바꾸는 것이다. 3D 를 못 쓰는 기기에서는 닫을 수 없다(돌아갈 장면이 없다).
//   side: 옆 서랍(설정·공유·내보내기 …). full 패널 위에 겹쳐 열리고, 닫으면 아래 화면이 그대로 있다.
// 전역 상태는 <html> 의 속성으로 내보낸다(CSS 가 쓴다): data-mode, data-panel(맨 위 패널 id), data-webgl, data-rm, dir, lang.
import { FONT_STACK } from '../fonts.js';
import { LANGS } from '../i18n.js';
import { SCENE_MODES, PANEL_MODES } from '../app.js';
import { el, on, clear, icon, trapFocus, focusables } from '../util/dom.js';
import { pageLinks, pageMail, pageTitle } from '../web/page.js';

const BAR_HEIGHT = 56;
const LANG_SHORT = { 'zh-Hans': '简', 'zh-Hant': '繁' };
const SCALE_ANNOUNCE_MS = 600; // 배율이 이만큼 멈춰 있으면 낭독기에 한 번 알린다

export function init(app) {
  const root = app.dom.ui, html = document.documentElement;
  const panels = new Map();               // id → { id, title(), size, render(body, app) }
  const slots = { full: null, side: null }; // { def, node, body, heading, close, opener, cleanup, update }
  let untrap = null, started = false; // started: 첫 'mode' 이벤트를 받았는지
  let lastScene = SCENE_MODES.includes(app.settings.get('mode')) ? app.settings.get('mode') : 'story';
  const topSlot = () => slots.side ?? slots.full;
  const topId = () => topSlot()?.def.id ?? null;

  // ── 위쪽 막대
  const title = el('h1', { class: app.web ? 'shell__title web__title' : 'shell__title' });
  const tabs = el('nav', { class: app.web ? 'shell__tabs web__tabs' : 'shell__tabs', hidden: app.modes.length < 2 });
  const tabButtons = app.modes.map((mode) => {
    const b = el('button', { type: 'button', class: 'shell__tab', dataset: { mode }, onclick: () => pickMode(mode) });
    tabs.append(b);
    return b;
  });
  // 배율 표시는 프레임마다 바뀐다: 낭독기가 따라 읽지 않게 aria-live 를 끄고, 멈췄을 때만 announce 로 알린다.
  const scale = el('output', { class: 'shell__scale', 'aria-live': 'off' });
  const play = el('button', { type: 'button', class: 'icon-btn shell__play', onclick: () => app.director?.toggle() });
  const lang = el('select', { class: 'shell__lang', onchange: (e) => app.settings.set('lang', e.target.value) });
  for (const l of LANGS) lang.append(el('option', { value: l.code, lang: l.code, text: l.name }));
  // 좁은 화면에서는 언어 이름이 잘린다("Portugu"): 짧은 표시를 보이고 그 위에 투명한 고르개를 얹는다 (이름과 값은 고르개가 그대로 갖는다)
  const langShort = el('span', { class: 'shell__lang-short', 'aria-hidden': 'true' });
  const langBox = el('div', { class: 'shell__langbox' }, langShort, lang);
  // 스토리의 앞뒤 단추: 방향키 · 넘기기 · 휠을 쓸 수 없는 사람(음성 명령 · 스위치 · 낭독기)도 한 장씩 넘길 수 있다
  const step = (name, glyph) => el('button', { type: 'button', class: 'icon-btn shell__step', dataset: { step: name }, onclick: () => app.director?.[name]() }, icon(glyph));
  const prev = step('prev', 'M14.5 6l-6 6 6 6'), next = step('next', 'M9.5 6l6 6-6 6');
  const tool = (id, name, open = () => ui.openPanel(id)) => el('button', { type: 'button', class: 'icon-btn shell__tool', dataset: { panel: id }, onclick: () => (slots.side?.def.id === id ? ui.closePanel(id) : open()) }, icon(name));
  const share = tool('share', 'share', () => (app.share ? app.share.press() : ui.openPanel('share'))), video = tool('export', 'video'), settings = tool('settings', 'gear');
  video.hidden = Boolean(app.web);
  const mail = app.web ? el('a', { class: 'icon-btn shell__tool web__mail' }, icon('mail')) : null;
  const links = app.web ? el('nav', { class: app.modes.length > 1 ? 'web__links web__links--beside' : 'web__links' }) : null;
  const bar = el('header', { class: 'shell__bar' }, title, tabs, el('div', { class: 'shell__tools' }, scale, prev, play, next, langBox, links, share, mail, video, settings));
  const host = el('div', { class: 'tv-panels' });
  const toastNode = el('div', { class: 'shell__toast', role: 'status', hidden: true });
  const notice = el('p', { class: 'tv-note', hidden: true });
  root.append(bar, host, toastNode);
  app.dom.stage.append(notice);

  // ── 패널
  const safeTitle = (def) => { try { return String(def.title()); } catch (e) { console.error(`[panel ${def.id}] title`, e); return def.id; } };
  const runCleanup = (slot) => { const fn = slot.cleanup; slot.cleanup = null; slot.update = null; try { fn?.(); } catch (e) { console.error(`[panel ${slot.def.id}] cleanup`, e); } };
  // 패널 하나가 깨져도 뼈대는 선다: 오류를 알리고 패널 안에 짧은 안내를 보여 준다.
  function renderInto(slot) {
    clear(slot.body);
    try {
      const result = slot.def.render(slot.body, app);
      if (typeof result === 'function') slot.cleanup = result;
      else if (result && typeof result === 'object') {
        slot.cleanup = typeof result.cleanup === 'function' ? result.cleanup : null;
        slot.update = typeof result.update === 'function' ? result.update : null;
      }
    } catch (e) {
      console.error(`[panel ${slot.def.id}]`, e);
      clear(slot.body).append(el('p', { class: 'panel__error', role: 'alert', text: app.t('shell.panelError') }));
    }
  }
  function mount(def, opener) {
    const full = def.size === 'full';
    const closable = !full || Boolean(app.engine?.ok);
    const titleId = `panel-title-${def.id}`;
    const heading = el('h2', { class: 'panel__title', id: titleId, text: safeTitle(def) });
    const close = closable ? el('button', { type: 'button', class: 'icon-btn panel__close', 'aria-label': app.t('shell.close'), onclick: () => ui.closePanel(def.id) }, icon('close')) : null;
    const body = el('div', { class: 'panel__body' });
    // 모드 화면은 대화상자가 아니라 본문 영역이다: 포커스를 가두지 않으므로 위쪽 탭으로 언제든 나갈 수 있다.
    const node = el('section', { class: `panel panel--${def.size}${def.wide ? ' panel--wide' : ''}`, role: full ? 'region' : 'dialog', 'aria-modal': full ? null : 'false', 'aria-labelledby': titleId, tabindex: '-1', dataset: { panel: def.id } }, el('header', { class: 'panel__head' }, heading, close), body);
    host.append(node);
    const slot = { def, node, body, heading, close, opener, cleanup: null, update: null };
    slots[def.size] = slot;
    renderInto(slot);
    return slot;
  }
  function unmount(size) {
    const slot = slots[size];
    if (!slot) return;
    const hadFocus = slot.node.contains(document.activeElement);
    runCleanup(slot);
    slot.node.remove();
    slots[size] = null;
    // 포커스가 패널 안에 있었을 때만 연 곳으로 돌려준다 (사용자가 다른 탭을 눌러 닫힌 경우에는 그 탭에 둔다).
    if (hadFocus && slot.opener instanceof HTMLElement && slot.opener.isConnected) slot.opener.focus({ preventScroll: true });
  }
  const focusInto = (slot) => (focusables(slot.body)[0] ?? slot.close ?? slot.node).focus({ preventScroll: true });
  // 자리가 바뀐 뒤: 포커스 가두기·전역 속성·단추 상태를 맞추고 알린다.
  // 옆 서랍도 장면 라벨이 피해야 할 상자다: 서랍 밑으로 들어간 이름이 반만 보이지 않게
  const drawer = { x: 0, y: 0, w: 0, h: 0, on: false };
  function measureDrawer() {
    const engine = app.engine, r = slots.side?.node.getBoundingClientRect(), o = app.dom?.stage?.getBoundingClientRect();
    drawer.on = Boolean(r && o && r.width > 0);
    if (drawer.on) Object.assign(drawer, { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
    engine?.requestRender?.();
  }
  const drawerSize = typeof ResizeObserver === 'function' ? new ResizeObserver(measureDrawer) : null;
  let announcedTop;
  function afterChange() {
    untrap?.(); untrap = slots.side ? trapFocus(slots.side.node) : null;
    const id = topId();
    if (id) html.dataset.panel = id; else delete html.dataset.panel;
    for (const b of app.web ? [settings] : [share, video, settings]) b.setAttribute('aria-expanded', String(slots.side?.def.id === b.dataset.panel));
    drawerSize?.disconnect(); if (slots.side) drawerSize?.observe(slots.side.node); measureDrawer();
    app.engine?.setCovered(Boolean(slots.full)); // 모드 화면이 무대를 다 가린다 → 엔진은 그동안 그리지 않는다
    if (id !== announcedTop) { announcedTop = id; app.bus.emit('panel', { id }); }
  }
  // 등록이 빠진 모드 화면(그 모듈이 초기화에 실패한 경우) 대신 보여 줄 안내
  const missing = (mode) => ({ id: mode, size: 'full', title: () => app.t(`shell.mode.${mode}`), render: (body) => { body.append(el('p', { class: 'panel__error', role: 'alert', text: app.t('shell.panelError') })); } });
  // "mode ⇔ full 자리" 를 맞춘다.
  function settle({ focus = true } = {}) {
    const mode = app.settings.get('mode');
    const want = PANEL_MODES.includes(mode) ? mode : null;
    if (slots.full && slots.full.def.id !== want) unmount('full');
    if (want && !slots.full) {
      const slot = mount(panels.get(want) ?? missing(want), document.activeElement);
      if (focus && !slots.side) focusInto(slot);
    }
    afterChange();
  }
  function pickMode(mode) {
    if (app.settings.get('mode') !== mode) { app.settings.set('mode', mode); return; }
    // 이미 그 모드: 위에 겹친 서랍을 걷고 모드 화면을 다시 앞에 둔다.
    if (slots.side) { unmount('side'); afterChange(); }
    settle();
  }

  let toastTimer = 0, scaleText = '';
  const ui = {
    // 패널을 등록한다. { id, title: () => 글자, size: 'side'(옆 서랍, 기본) | 'full'(모드 화면), render(body, app) }
    //   size 'full' 의 id 는 모드 이름(passport · data · rank)이어야 한다. wide: true 면 옆 서랍을 조금 넓힌다(공유 카드).
    //   render 가 돌려줄 수 있는 것: 없음 | 정리 함수 | { cleanup?(), update?(reason) }
    //     update 가 있으면 언어·기간·랭킹이 바뀔 때 다시 그리지 않고 update('lang' | 'period' | 'rank') 를 부른다(패널이 제자리에서 고친다).
    //     없으면 뼈대가 body 를 비우고 render 를 다시 부른 뒤, 포커스(data-key → id → 순서)와 스크롤 위치를 되돌린다.
    registerPanel(def) {
      const full = def.size === 'full' && PANEL_MODES.includes(def.id);
      if (def.size === 'full' && !full) console.error(`[panel ${def.id}] size 'full' is only for the mode screens (${PANEL_MODES.join(', ')}); registered as a side drawer`);
      const next = { ...def, size: full ? 'full' : 'side' };
      panels.set(next.id, next);
      // 이미 열려 있는 자리(늦게 등록된 모드 화면 등)는 새 정의로 바꿔 끼운다.
      for (const size of ['full', 'side']) if (slots[size]?.def.id === next.id) { const opener = slots[size].opener; unmount(size); if (next.size === size) mount(next, opener); }
      if (started && app.settings.get('mode') === next.id) settle({ focus: false }); // 첫 'mode' 이벤트 전에는 열지 않는다: 그때 한꺼번에 맞춘다
    },
    // 맨 위에 열려 있는 패널의 id (없으면 null)
    panelOpen: topId,
    openPanel(id) {
      const def = panels.get(id);
      if (!def) return false;
      if (def.size === 'full') {
        if (app.settings.get('mode') !== id) app.settings.set('mode', id); else settle(); // 모드를 바꾸면 'mode' 구독이 연다
        return slots.full?.def.id === id;
      }
      if (slots.side?.def.id === id) return true;
      const opener = slots.side ? slots.side.opener : document.activeElement;
      if (slots.side) { slots.side.opener = null; unmount('side'); }
      focusInto(mount(def, opener));
      afterChange();
      return true;
    },
    // id 를 주지 않으면 맨 위 패널을 닫는다. 모드 화면을 닫으면 보던 3D 모드로 돌아간다 (3D 가 없으면 닫지 않는다).
    closePanel(id = null) {
      const size = id == null ? (slots.side ? 'side' : slots.full ? 'full' : null) : slots.side?.def.id === id ? 'side' : slots.full?.def.id === id ? 'full' : null;
      if (!size) return;
      if (size === 'side') { unmount('side'); afterChange(); return; }
      if (app.engine?.ok) app.settings.set('mode', lastScene);
    },
    toast(text, ms = 2600) {
      toastNode.textContent = text; toastNode.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastNode.hidden = true; }, ms);
    },
    // 화면 낭독기에 알린다 (aria-live). 같은 글자를 다시 알릴 수 있게 한 번 비운다.
    announce(text) { const live = app.dom.live; if (!live) return; live.textContent = ''; live.textContent = text; },
  };

  // 언어·기간·랭킹이 바뀌었다: 열린 패널을 새 내용으로. 쓰던 컨트롤의 포커스와 스크롤 위치는 지킨다.
  function refresh(reason) {
    for (const slot of [slots.full, slots.side]) {
      if (!slot) continue;
      slot.heading.textContent = safeTitle(slot.def);
      slot.close?.setAttribute('aria-label', app.t('shell.close'));
      if (slot.update) {
        try { slot.update(reason); continue; } catch (e) { console.error(`[panel ${slot.def.id}] update`, e); }
      }
      const active = document.activeElement, inside = slot.body.contains(active);
      const mark = inside ? { key: active.dataset?.key ?? null, id: active.id || null, index: focusables(slot.body).indexOf(active) } : null;
      const scroll = slot.node.scrollTop;
      runCleanup(slot);
      renderInto(slot);
      slot.node.scrollTop = scroll;
      if (mark) {
        const list = focusables(slot.body);
        const again = (mark.key != null && list.find((n) => n.dataset?.key === mark.key)) || (mark.id && list.find((n) => n.id === mark.id)) || list[Math.min(Math.max(mark.index, 0), list.length - 1)] || slot.close || slot.node;
        again.focus({ preventScroll: true });
      }
    }
  }
  app.ui.attach(ui);

  // ── 글자·상태 맞추기
  let scaleTimer = 0, scaleSpoken = '';
  let scaleLog = NaN;
  function syncScale() {
    // 두 자리까지만 적는 글자다: 배율이 0.2% 넘게 바뀌었을 때만 다시 만든다 (스토리가 천천히 움직이는 동안 프레임마다 문자열을 만들지 않게)
    const log = app.engine?.view.log ?? 0;
    if (scaleText && Math.abs(log - scaleLog) < 0.001) return;
    scaleLog = log;
    const text = app.fmt.distance(app.engine?.view.radius ?? 1, { digits: 2 });
    if (text === scaleText) return;
    scaleText = text; scale.textContent = text;
    clearTimeout(scaleTimer);
    scaleTimer = setTimeout(() => {
      if (app.settings.get('mode') !== 'explore' || scaleSpoken === scaleText) return;
      scaleSpoken = scaleText;
      ui.announce(app.t('shell.scaleNow', { distance: app.fmt.distance(app.engine.view.radius, { digits: 2, long: true }) }));
    }, SCALE_ANNOUNCE_MS);
  }
  function syncPlay() {
    const playing = Boolean(app.director?.playing);
    clear(play).append(icon(playing ? 'pause' : 'play'));
    play.setAttribute('aria-label', app.t(playing ? 'shell.pause' : 'shell.play'));
    play.setAttribute('aria-pressed', String(playing));
  }
  function syncMode() {
    const mode = app.settings.get('mode');
    html.dataset.mode = mode;
    for (const b of tabButtons) { const on2 = b.dataset.mode === mode; if (on2) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    for (const b of [prev, play, next]) b.hidden = mode !== 'story' || !app.engine?.ok;
    scale.hidden = !SCENE_MODES.includes(mode) || !app.engine?.ok;
  }
  function syncTexts() {
    const { t } = app;
    html.lang = app.lang.code; html.dir = app.lang.dir; html.style.setProperty('--font', FONT_STACK);
    title.textContent = document.title = pageTitle(app);
    if (links) { links.setAttribute('aria-label', t('shell.title')); links.replaceChildren(...pageLinks(app).map((l) => el('a', { class: l.main ? 'web__link web__link--main' : 'web__link', href: l.href, target: l.away ? '_blank' : null, rel: l.away ? 'noopener noreferrer' : null, dataset: { key: l.key }, text: l.text }))); }
    if (mail) { mail.href = pageMail(app); mail.setAttribute('aria-label', t('share.link.email')); mail.title = t('share.link.email'); }
    tabs.setAttribute('aria-label', t('shell.modes'));
    for (const b of tabButtons) b.textContent = t(`shell.mode.${b.dataset.mode}`);
    lang.value = app.lang.code; lang.setAttribute('aria-label', t('shell.language')); langShort.textContent = LANG_SHORT[app.lang.code] ?? app.lang.code.slice(0, 2).toUpperCase();
    prev.setAttribute('aria-label', t('shell.prev')); next.setAttribute('aria-label', t('shell.next'));
    scale.setAttribute('aria-label', t('shell.scale')); scale.title = t('shell.scale');
    share.setAttribute('aria-label', t('shell.share')); video.setAttribute('aria-label', t('shell.export')); settings.setAttribute('aria-label', t('shell.settings'));
    for (const b of [prev, next, share, video, settings]) b.title = b.getAttribute('aria-label');
    scaleText = ''; syncScale(); syncPlay();
    syncNotice();
  }
  // 무대 한가운데의 안내: 3D 를 처음부터 못 쓰거나, 쓰다가 잃었을 때(그래픽 장치가 다시 시작했거나 전화기가 메모리를 거둬 갔을 때)
  let lost = false, resume = false;
  function syncNotice() {
    const key = !app.engine?.ok ? 'shell.noWebgl' : lost ? 'shell.contextLost' : null;
    notice.hidden = !key; notice.textContent = key ? app.t(key) : '';
  }
  // 요약 장면(라벨 없음)의 세로 화면에서는 카드가 무대를 다 쓴다: 배율 숫자도 비킨다 (CSS)
  app.bus.on('story:slide', ({ slide }) => scale.classList.toggle('is-quiet', slide.labels === false));
  app.bus.on('mode', () => { resume = false; }); // 그사이 다른 화면을 봤으면 이어서 틀지 않는다
  app.bus.on('context', (e) => {
    if (e.lost === lost) return;
    lost = e.lost;
    html.dataset.webgl = lost ? 'lost' : '1'; // 캔버스를 감춘다: 멈춘 그림 위에 라벨만 떠 있지 않게
    if (lost) { resume = Boolean(app.director?.playing); app.director?.pause(); ui.announce(app.t('shell.contextLost')); }
    else if (resume && app.settings.get('mode') === 'story') app.director?.play();
    syncNotice();
  });

  // 3D 를 못 쓰면 스토리·탐색 탭을 막는다.
  if (!app.engine?.ok) for (const b of tabButtons) if (SCENE_MODES.includes(b.dataset.mode)) b.disabled = true;

  app.bus.on('lang', () => { syncTexts(); refresh('lang'); });
  app.bus.on('period', () => { refresh('period'); });
  app.bus.on('rank', () => { refresh('rank'); });
  app.bus.on('view', syncScale);
  app.bus.on('story:play', syncPlay);
  app.bus.on('mode', ({ mode }) => {
    if (SCENE_MODES.includes(mode)) lastScene = mode;
    started = true;
    settle();
    syncMode();
  });
  on(window, 'keydown', (e) => {
    if (e.key !== 'Escape' || !topSlot()) return;
    if (!slots.side && !app.engine?.ok) return; // 3D 없음: 모드 화면은 닫을 수 없다
    e.preventDefault(); ui.closePanel();
  });

  // 라벨이 막대·레일·아래 탭과 겹치지 않게 안전 영역을 알려 준다. 내보내기용 고정 크기에서는 그쪽이 준 값을 쓴다.
  const syncSafe = () => {
    const engine = app.engine;
    if (!engine) return;
    if (engine.fixedSize) { Object.assign(engine.labels.safe, engine.fixedSize.safe); return; }
    const narrow = window.innerWidth <= 720; // CSS 의 max-width: 720px 와 같은 경계
    const gutter = narrow ? 30 : 44, rtl = app.lang.dir === 'rtl'; // 레일은 글이 끝나는 쪽 가장자리에 있다
    // 탐색 모드에는 배율 읽기와 조작부가 있다: 넓은 화면은 아래 한 줄, 좁은 화면은 위의 세 줄과 아래 탭 위의 단추 줄.
    const explore = app.settings.get('mode') === 'explore';
    Object.assign(engine.labels.safe, { top: BAR_HEIGHT + (narrow && explore ? 70 : 0), right: rtl ? 4 : gutter, bottom: narrow ? (explore ? 116 : 64) : explore ? 44 : 8, left: rtl ? gutter : 4 });
  };
  app.bus.on('lang', syncSafe);
  app.bus.on('resize', syncSafe);
  app.bus.on('resize', measureDrawer);
  app.bus.on('lang', measureDrawer); // 글의 방향이 바뀌면 서랍이 반대쪽으로 간다
  app.engine?.labels?.addBlocker('drawer', (frame, overlay, out) => {
    if (!drawer.on || app.engine.fixedSize) return false;
    const k = overlay.dpr;
    out.x = drawer.x * k; out.y = drawer.y * k; out.w = drawer.w * k; out.h = drawer.h * k;
    return true;
  });
  app.bus.on('mode', syncSafe);
  syncSafe(); syncTexts(); syncMode(); afterChange();
}
