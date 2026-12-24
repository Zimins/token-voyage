// 엔진: 시계 · 렌더러 · 레이어 · 카메라 리그 · 오버레이 · 라벨을 묶고, 한 프레임을 그리는 renderFrame(time) 을 준다.
// renderFrame 은 동기 함수이며 화면 루프와 도구(스크린샷·영상 내보내기)가 똑같이 부른다.
// 화면 루프는 "그릴 이유가 있을 때만" 그린다 (needsFrame 참고). 그래서 'frame' 이벤트도 실제로 그린 프레임에서만 난다.
import { createClock } from './clock.js';
import { createRenderer } from './renderer.js';
import { createLayerManager } from './layers.js';
import { createRig } from './rig.js';
import { createOverlay } from './overlay.js';
import { createLabels } from './labels.js';
import { createInput } from './input.js';
import { createFrameMonitor } from './quality.js';
import { clamp, damp, inOutCubic } from '../util/ease.js';
import { VIEW_MIN, VIEW_MAX } from '../journey.js';
import { SCENE_MODES } from '../app.js';

export function createEngine(app, dom) {
  const clock = createClock();
  const R = createRenderer({ canvas: dom.gl, quality: app.settings.get('quality'), frozen: app.frozen });
  const overlay = createOverlay({ canvas: dom.overlay });
  const rig = createRig(R.camera);
  const layers = createLayerManager({ scene: R.scene, app, rig });
  const labels = createLabels({ app });
  const view = { log: 0, radius: 1 };
  const frame = { time: 0, view, opacity: 1, story: null, quality: R.quality, dpr: 1, size: R.size, camera: R.camera, pose: rig.current, mode: 'story' };
  const offs = [];        // dispose 때 부를 해제 함수들

  let sceneMode = SCENE_MODES.includes(app.settings.get('mode')) ? app.settings.get('mode') : 'story';
  let target = null;      // 탐색 모드의 부드러운 줌 목표
  let flight = null;      // setView(animate) 로 시작한 이동 { from, to, t0, dur }
  let lastEmitted = NaN;
  let raf = 0, running = false, pending = 0;
  let fixed = null;       // 내보내기용 고정 크기 { w, h, dpr }
  let storyState = null;  // 이 엔진만 쓰는 스토리 상태 객체 (director.state 의 out)
  let dirty = true;       // 다음 루프에서 한 번 그려야 하는지
  let covered = false;    // 무대가 화면 전체 패널에 가려져 있는지 (shell 이 알린다)
  let contextLost = false, resizeLater = false, disposed = false, drawing = false;
  let lastDrawn = 0;      // 직전에 그린 프레임의 rAF 시각 (연달아 그린 프레임 사이의 간격만 잰다)
  let deviceDpr = 0;      // 마지막으로 크기를 잴 때의 devicePixelRatio
  let monitor = R.auto ? createFrameMonitor() : null; // 화질 자동 선택 (고정 화면·내보내기·수동 선택에서는 없다)

  function setLog(log) { view.log = clamp(log, VIEW_MIN, VIEW_MAX); view.radius = 10 ** view.log; }

  // 캔버스 크기를 무대(또는 고정 크기)에 맞춘다. 버퍼 크기가 바뀌면 두 캔버스가 지워진다.
  function measure() {
    const rect = dom.stage.getBoundingClientRect();
    const w = fixed?.w ?? Math.max(1, rect.width), h = fixed?.h ?? Math.max(1, rect.height);
    deviceDpr = globalThis.devicePixelRatio || 1;
    R.resize(w, h, fixed?.dpr ?? deviceDpr);
    overlay.resize(R.pixel.w, R.pixel.h, R.dpr); // WebGL 버퍼와 똑같은 픽셀 크기 (1픽셀도 어긋나지 않게)
    frame.dpr = R.dpr;
    monitor?.reset();
    app.bus.emit('resize', { w: R.size.w, h: R.size.h, dpr: R.dpr });
  }
  // 크기를 다시 재고 그 자리에서 바로 그린다: ResizeObserver 는 그 프레임의 rAF 뒤에 불리므로, 미루면 빈 캔버스가 한 번 보인다.
  function resize() {
    if (disposed) return;
    if (contextLost) { resizeLater = true; return; } // 잃은 컨텍스트의 캔버스는 크기를 바꾸면 하얗게 지워진다: 돌아온 뒤에 잰다
    measure();
    if (R.ok) renderFrame(); else engine.requestRender();
  }

  // 화면 루프가 이번 화면 갱신에 그려야 하는가.
  function needsFrame() {
    if (dirty || flight || target != null) return true;
    if (sceneMode === 'story') return Boolean(app.director?.playing); // 멈춘 스토리는 멈춘 그림이다 (시계도 흐르지 않는다)
    return layers.animated; // 탐색: 보이는 레이어 가운데 시간에 따라 움직이는 것이 있다 (예: 토큰 줄의 흐름)
  }

  // 한 프레임을 통째로 그린다: 보기 상태 결정 → 카메라 → 레이어 → WebGL → 오버레이(라벨·자막).
  function renderFrame(time) {
    if (disposed || drawing) return; // 구독 함수가 그리는 도중에 다시 부르면 무시한다
    drawing = true;
    if (pending) { cancelAnimationFrame(pending); pending = 0; } // 예약해 둔 그리기는 이번 것으로 대신한다
    dirty = false;
    try {
      if (typeof time === 'number') clock.time = time;
      frame.time = clock.time;
      frame.mode = sceneMode;
      frame.quality = R.quality;
      let story = null;
      if (sceneMode === 'story' && app.director) {
        storyState ??= app.director.createState?.() ?? null;
        story = app.director.state(app.director.time, storyState ?? undefined);
        if (story?.camera) setLog(story.camera.log);
        flight = null; target = null;
      } else if (flight) {
        const k = clamp((clock.time - flight.t0) / flight.dur);
        setLog(flight.from + (flight.to - flight.from) * inOutCubic(k));
        if (k >= 1) flight = null;
      } else if (target != null) {
        const next = app.frozen ? target : damp(view.log, target, 14, clock.dt || 1 / 60);
        if (Math.abs(next - target) < 0.0015) { setLog(target); target = null; } else setLog(next);
      }
      frame.story = story; // 스토리 모드가 아니면 null
      if (!R.ok || contextLost) return; // 3D 가 없거나 컨텍스트를 잃은 동안에는 그리지 않고 'frame' 도 내지 않는다
      rig.apply(view.log, R.size.w / R.size.h, story?.camera?.poseOverride ?? null, sceneMode === 'explore');
      layers.update(frame);
      R.render();
      // 라벨·오버레이가 깨져도 프레임은 끝까지 간다 ('frame' 이벤트는 반드시 난다).
      try { labels.collect(layers.records, frame, R.camera, overlay); } catch (e) { reportOnce('labels', e); }
      try { overlay.draw(frame); } catch (e) { reportOnce('overlay', e); }
      if (view.log !== lastEmitted) { lastEmitted = view.log; app.bus.emit('view', view); }
      app.bus.emit('frame', frame);
    } finally { drawing = false; }
  }
  const reported = new Set();
  function reportOnce(what, e) { if (!reported.has(what)) { reported.add(what); console.error(`[engine ${what}]`, e); } }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    // 기기 배율만 바뀐 경우(다른 모니터로 옮김, 브라우저 확대): ResizeObserver 는 모르고, 미디어 쿼리 이벤트는 오지 않는 환경이 있다. 값을 직접 본다.
    if (!fixed && (globalThis.devicePixelRatio || 1) !== deviceDpr) resize();
    // 그릴 이유가 없거나 보이지 않으면 건너뛴다. 그동안 시계는 흐르지 않는다.
    if (contextLost || covered || document.hidden || !needsFrame()) { clock.idle(now); lastDrawn = 0; return; }
    const dt = clock.tick(now);
    app.director?.update?.(dt);
    renderFrame();
    // 화질 자동 선택: 연달아 그린 프레임 사이의 간격을 세션 내내 본다 (engine/quality.js).
    if (monitor) {
      if (lastDrawn && monitor.push(now - lastDrawn) === 'low' && R.quality !== 'low') {
        monitor = null;
        R.setQuality('low'); resize(); app.bus.emit('quality', 'low');
      }
      lastDrawn = now;
    }
  }

  const engine = {
    ok: R.ok, reason: R.reason, gpu: R.gpu,
    clock, view, frame, rig, layers, labels, overlay,
    renderer: R.gl, scene: R.scene, camera: R.camera,
    get quality() { return R.quality; },
    get size() { return R.size; },     // CSS 픽셀 { w, h }
    get pixel() { return R.pixel; },   // 두 캔버스의 버퍼 크기 { w, h } (기기 픽셀)
    get dpr() { return R.dpr; },
    get sceneMode() { return sceneMode; },
    get running() { return running; },
    get covered() { return covered; },
    get contextLost() { return contextLost; },
    get disposed() { return disposed; },
    get fixedSize() { return fixed; },
    // 탐색 모드가 "처음으로" 돌아갈 배율 (0 키 · 아래 줄의 첫 단추): 내 줄의 끝, /signals 에서는 신호가 많은 곳
    get startLog() { return app.signals?.startLog ?? app.journey.viewLog; },
    renderFrame,
    // 보기 배율을 정한다. animate 면 시계 시간에 따라 부드럽게 이동한다(움직임 줄이기·고정 화면에서는 바로).
    setView(log, { animate = false, duration = null } = {}) {
      const to = clamp(log, VIEW_MIN, VIEW_MAX);
      target = null;
      if (animate && !app.frozen && !app.reducedMotion && running) {
        flight = { from: view.log, to, t0: clock.time, dur: duration ?? clamp(0.5 + Math.abs(to - view.log) * 0.28, 0.5, 4) };
      } else { flight = null; setLog(to); }
      engine.requestRender();
    },
    // 탐색 모드의 줌: 로그 단위로 delta 만큼 (양수 = 멀어짐). 움직임 줄이기에서는 미끄러지지 않고 바로 간다.
    zoomBy(delta, { immediate = false } = {}) {
      flight = null;
      const base = target ?? view.log;
      const to = clamp(base + delta, VIEW_MIN, VIEW_MAX);
      if (immediate || app.frozen || app.reducedMotion || !running) { target = null; setLog(to); } else target = to;
      engine.requestRender();
    },
    start() { if (running || !R.ok || disposed) return; running = true; dirty = true; lastDrawn = 0; clock.setStepped(false); raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    // 화면을 다시 그리게 한다. 루프가 돌면 다음 화면 갱신에, 돌지 않으면(고정 화면) 다음 rAF 에 한 번 그린다.
    // 그림에 영향을 주는 상태를 바꿨으면 반드시 부른다: 루프는 이유 없이는 그리지 않는다.
    requestRender() {
      if (disposed || !R.ok) return;
      dirty = true;
      if (running || pending) return;
      pending = requestAnimationFrame(() => { pending = 0; renderFrame(); });
    },
    resize,
    // 무대가 화면 전체 패널에 완전히 가려졌는지 알린다 (shell). 가려진 동안 루프는 그리지 않는다.
    setCovered(value) { covered = Boolean(value); if (!covered) engine.requestRender(); },
    // 영상·이미지 내보내기용: 창 크기와 무관한 고정 크기로 그린다. null 이면 창 크기로 돌아간다.
    //   size = { w, h, dpr?, safe? }  (w · h 는 CSS 픽셀, safe 는 라벨을 놓지 않을 가장자리; 기본은 모두 0)
    //   부르면 'resize' 이벤트가 나고(shell 이 창 기준 safe 를 다시 넣는다) 그 뒤에 safe 를 덮어쓴 다음 한 프레임을 그린다.
    setFixedSize(size) {
      if (disposed) return;
      fixed = size ? { w: size.w, h: size.h, dpr: size.dpr ?? 1, safe: { top: 0, right: 0, bottom: 0, left: 0, ...(size.safe ?? {}) } } : null;
      measure();
      if (fixed) Object.assign(labels.safe, fixed.safe);
      if (R.ok) renderFrame();
    },
    dispose() {
      if (disposed) return;
      engine.stop();
      if (pending) { cancelAnimationFrame(pending); pending = 0; }
      disposed = true;
      for (const off of offs.splice(0)) off();
      input?.dispose();
      layers.dispose();
      R.dispose();
    },
  };

  overlay.addPass('labels', (ctx, f, o) => labels.draw(ctx, f, o), 0);
  const input = R.ok ? createInput({ app, engine, element: dom.stage }) : null;

  // 깨져서 꺼 둔 레이어·라벨·오버레이 단계는 상태가 바뀌면 다시 시도한다.
  const revive = () => { layers.revive(); labels.revive(); overlay.revive(); reported.clear(); };
  offs.push(app.bus.on('mode', ({ mode }) => {
    if (SCENE_MODES.includes(mode)) sceneMode = mode;
    revive(); engine.requestRender();
  }));
  offs.push(app.bus.on('settings', ({ key, value }) => {
    if (key === 'quality') {
      R.setQuality(value === 'low' ? 'low' : 'high');
      monitor = value === 'auto' && !app.frozen ? createFrameMonitor() : null;
      resize();
    }
    engine.requestRender();
  }));
  offs.push(app.bus.on('lang', () => { revive(); engine.requestRender(); }));
  offs.push(app.bus.on('period', () => { revive(); engine.requestRender(); }));

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => resize());
    observer.observe(dom.stage);
    offs.push(() => observer.disconnect());
  }
  // 루프가 멈춰 있을 때(고정 화면, engine.stop() 뒤)의 기기 배율 변화는 해상도 미디어 쿼리로 듣는다. 바뀔 때마다 다시 건다.
  if (typeof matchMedia === 'function') {
    let query = null;
    const onChange = () => { watch(); resize(); };
    const watch = () => {
      query?.removeEventListener?.('change', onChange);
      query = matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`);
      query.addEventListener?.('change', onChange);
    };
    watch();
    offs.push(() => query?.removeEventListener?.('change', onChange));
  }
  // 탭이 가려졌다 돌아오면 멈칫한 간격을 버리고 한 번 그린다.
  const onVisibility = () => { monitor?.reset(); lastDrawn = 0; if (!document.hidden) engine.requestRender(); };
  document.addEventListener('visibilitychange', onVisibility);
  offs.push(() => document.removeEventListener('visibilitychange', onVisibility));
  // WebGL 컨텍스트를 잃으면 그동안 그린 것은 검은 화면이다: 알리고, 돌아오면 다시 그린다 (three 가 자원을 다시 올린다).
  if (R.ok) {
    const onLost = (e) => { e.preventDefault(); contextLost = true; app.bus.emit('context', { lost: true }); };
    const onRestored = () => { contextLost = false; if (resizeLater) { resizeLater = false; measure(); } app.bus.emit('context', { lost: false }); engine.requestRender(); };
    dom.gl.addEventListener('webglcontextlost', onLost);
    dom.gl.addEventListener('webglcontextrestored', onRestored);
    offs.push(() => { dom.gl.removeEventListener('webglcontextlost', onLost); dom.gl.removeEventListener('webglcontextrestored', onRestored); });
  }
  measure(); // 처음 크기만 잡는다. 첫 프레임은 레이어와 모듈이 다 붙은 뒤 main.js 가 그린다.
  return engine;
}
