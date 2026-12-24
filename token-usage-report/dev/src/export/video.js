// 스토리 영상 내보내기 (16:9 1920×1080 · 9:16 1080×1920, 30fps, 소리 없음). 시계를 한 프레임씩 밟아 가며 그리고 인코딩한다.
//   exportVideo(app, options) → Promise<Blob>          recordStory(app, options) → Promise<{ blob, … }> (패널이 쓰는 자세한 결과)
//   isSupported({ size })     → 어느 길로 내보낼지      exportPlan(app, { size }) → 길이 · 프레임 수 · 예상 크기
// 프레임을 만드는 순서 (SPEC A.8 "내보내기 루프", tools/contract.mjs 의 exporter-loop 가 확인한다):
//   director.pause(); engine.stop(); engine.setFixedSize({ w, h, dpr, safe });
//   프레임마다: director.seek(t) → engine.renderFrame(t) → (컨텍스트를 잃었으면 되찾을 때까지 기다렸다가 다시) →
//             같은 작업(task) 안에서 두 캔버스를 캡처 캔버스로 복사 → 인코더로 (encode.js)
//   끝나면(오류 · 취소 때도) 크기 · 모드 · 슬라이드 · 재생 상태 · 시계를 그대로 되돌린다.
// 영상의 끝: 스토리가 끝나면 요약 카드(ui/share.js 의 renderShareCard)로 넘어가 2초 머문다. 카드가 비어 있으면 마지막 장면이 그만큼 머문다.
// 글자 크기: 영상의 픽셀 수는 같아도 "CSS 픽셀 크기 × 배율"을 고를 수 있다. 1080×1920 을 배율 1 로 그리면 자막 · 라벨이
// 휴대폰에서 읽을 수 없게 작아지므로, 실제 기기에 가까운 크기(세로 540×960 @2, 가로 1280×720 @1.5)로 그린다 (LAYOUTS).
import { renderShareCard } from '../ui/share.js';
import { THEME, rgba } from '../util/color.js';
import { smoothstep } from '../util/ease.js';
import { abortError, encodeFrames, hasMediaRecorder, hasWebCodecs, isAbort, planEncoding, recordFrames, throwIfAborted } from './encode.js';

export const VIDEO_SIZES = { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 } };
export const VIDEO_FPS = 30;
export const VIDEO_BITRATE = 14_000_000; // 8Mbit/s 에서는 촘촘한 점 위의 작은 글자가 뭉개진다 (12~16 이 알맞다)
export const END_DISSOLVE = 0.6;         // 요약 카드로 넘어가는 시간(초)
export const END_HOLD = 2;               // 요약 카드가 머무는 시간(초)
const CONTEXT_TIMEOUT = 10000;           // 잃은 WebGL 컨텍스트를 기다리는 한도 (ms)
const CARD_DIM = 0.72;                   // 가로 영상에서 카드 뒤 장면을 어둡게 하는 정도

// 그릴 크기 후보(CSS 픽셀 × 배율 = 영상 픽셀). 엔진이 배율을 화질에 따라 깎으므로(high 2, low 1.5) 앞에서부터 되는 것을 쓴다.
const LAYOUTS = {
  '16:9': [{ w: 1280, h: 720, dpr: 1.5 }, { w: 1920, h: 1080, dpr: 1 }],
  '9:16': [{ w: 540, h: 960, dpr: 2 }, { w: 720, h: 1280, dpr: 1.5 }, { w: 1080, h: 1920, dpr: 1 }],
};
// 장면 라벨을 놓지 않을 가장자리(CSS 픽셀). 세로 영상은 앱들이 위아래에 단추를 덮으므로 더 넉넉히:
// 릴스 · 쇼츠 · 틱톡은 아래 20% 남짓을 설명과 단추로 가린다. (자막의 자리는 story/captions.js 가 정한다.)
export function safeArea(layout) {
  const { w, h } = layout, r = Math.round;
  return h > w ? { top: r(h * 0.08), right: r(w * 0.06), bottom: r(h * 0.22), left: r(w * 0.06) } : { top: r(h * 0.06), right: r(w * 0.045), bottom: r(h * 0.06), left: r(w * 0.045) };
}

// 오류에 패널이 문장을 고를 수 있는 code 를 붙인다: size · no-webgl · no-story · busy · unsupported · layout · context · changed
function fail(code, message) { const error = new Error(`export: ${message}`); error.code = code; return error; }

export function canExportVideo() { return hasWebCodecs() || hasMediaRecorder(); }

// 이 브라우저가 어느 길로 내보낼지 → { supported, path: 'webcodecs' | 'mediarecorder' | null, realtime, mimeType, extension, codec, reason }
// 같은 물음은 한 번만 알아본다(시험 인코딩 포함).
const supportCache = new Map();
export function isSupported({ size = '16:9', fps = VIDEO_FPS, bitrate = VIDEO_BITRATE, probe = true, forcePath = null } = {}) {
  const dims = VIDEO_SIZES[size];
  if (!dims) return Promise.reject(fail('size', `unknown size ${size}`));
  const key = `${size}|${fps}|${bitrate}|${probe}|${forcePath}`;
  if (!supportCache.has(key)) {
    supportCache.set(key, planEncoding({ width: dims.w, height: dims.h, fps, bitrate, probe, forcePath }).then(({ config: _config, ...plan }) => plan));
  }
  return supportCache.get(key);
}

// 영상의 길이와 크기 어림. 스토리 길이 + 요약 카드로 넘어가는 시간 + 머무는 시간.
// bytes 는 비트레이트 × 길이다. 비트레이트는 인코더에게 바람일 뿐이라 화면에는 "최대 약"으로 적는다
// (이 Mac 의 Chrome 에서 잰 것: 어림의 87~93%, 움직임 줄이기에서는 47%. 다른 인코더는 조금 넘을 수 있다).
export function exportPlan(app, { size = '16:9', fps = VIDEO_FPS, bitrate = VIDEO_BITRATE } = {}) {
  const dims = VIDEO_SIZES[size];
  if (!dims) throw fail('size', `unknown size ${size}`);
  const story = app.director?.duration ?? 0;
  const storyFrames = Math.max(1, Math.round(story * fps)), dissolveFrames = Math.round(END_DISSOLVE * fps), holdFrames = Math.round(END_HOLD * fps);
  const frames = storyFrames + dissolveFrames + holdFrames;
  return { size, width: dims.w, height: dims.h, fps, storyFrames, dissolveFrames, holdFrames, frames, duration: frames / fps, bitrate, bytes: Math.round((bitrate * frames) / fps / 8) };
}

// 캔버스에 그려진 것이 하나도 없는가 (요약 카드가 아직 자리 표시일 때)
function isBlank(canvas) {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 24;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 24, 24);
  const data = ctx.getImageData(0, 0, 24, 24).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) return false;
  return true;
}

// 요약 카드를 영상 크기의 판에 미리 앉혀 둔다 → 캔버스, 카드가 없으면 null.
// 세로 영상은 9:16 카드가 화면을 채우고, 가로 영상은 4:5 카드를 가운데에 세운다.
function buildEndPlate(app, size, W, H, render) {
  let card = null;
  try { card = render(app, { size: size === '9:16' ? '9:16' : '4:5' }); } catch (e) { console.error('[export card]', e); return null; }
  if (!card?.width || !card?.height || isBlank(card)) return null;
  const plate = document.createElement('canvas');
  plate.width = W; plate.height = H;
  const ctx = plate.getContext('2d');
  const full = size === '9:16';
  const scale = full ? Math.min(W / card.width, H / card.height) : Math.min((H * 0.86) / card.height, (W * 0.5) / card.width);
  const w = Math.round(card.width * scale), h = Math.round(card.height * scale), x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
  if (full) { ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, W, H); ctx.drawImage(card, x, y, w, h); return plate; }
  const radius = Math.round(h * 0.03);
  ctx.save();
  ctx.shadowColor = rgba(THEME.lineGlow, 0.28); ctx.shadowBlur = Math.round(H * 0.07);
  ctx.fillStyle = THEME.bg;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(card, x, y, w, h);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x + 1, y + 1, w - 2, h - 2, radius); ctx.stroke();
  return plate;
}

// 잃은 WebGL 컨텍스트가 돌아올 때까지 기다린다 (bus 'context' { lost: false }). 취소 · 시간 초과면 던진다.
function contextRestored(app, signal) {
  return new Promise((resolve, reject) => {
    const done = (settle, value) => { off(); clearTimeout(timer); signal?.removeEventListener('abort', onAbort); settle(value); };
    const onAbort = () => done(reject, abortError(signal));
    const off = app.bus.on('context', ({ lost }) => { if (!lost) done(resolve); });
    const timer = setTimeout(() => done(reject, fail('context', 'the graphics context was lost and did not come back')), CONTEXT_TIMEOUT);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// 화면을 내보내기 상태로 바꾸고, 되돌리는 close() 를 준다. 되돌리기의 각 단계는 따로 감싼다: 하나가 깨져도 나머지는 되돌린다.
function openSession(app, size) {
  const { engine, director, settings } = app, dims = VIDEO_SIZES[size], soft = { persist: false };
  const live = app.dom?.live ?? null;
  const saved = {
    running: engine.running, playing: director.playing, time: director.time, clock: engine.clock.time,
    mode: settings.get('mode'), scene: engine.sceneMode, log: engine.view.log, live: live?.getAttribute('aria-live') ?? null,
  };
  const step = (name, fn) => { try { fn(); } catch (e) { console.error(`[export restore ${name}]`, e); } };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    step('time', () => director.seek(saved.time));
    step('clock', () => engine.clock.set(saved.clock));
    step('mode', () => {
      // 보던 3D 모드를 거쳐서 돌아간다: 엔진과 뼈대가 기억하는 "마지막 3D 모드"도 예전 그대로가 된다
      if (saved.scene !== 'story' && settings.get('mode') !== saved.scene) { settings.set('mode', saved.scene, soft); engine.setView(saved.log); }
      if (settings.get('mode') !== saved.mode) settings.set('mode', saved.mode, soft);
    });
    step('size', () => engine.setFixedSize(null)); // 창 크기로 돌아가 그 자리에서 한 장 그린다
    step('loop', () => { if (saved.running) engine.start(); else engine.stop(); });
    step('play', () => { if (saved.playing) director.play(); else director.pause(); });
    step('live', () => { if (live) { if (saved.live == null) live.removeAttribute('aria-live'); else live.setAttribute('aria-live', saved.live); } });
  };
  try {
    // 프레임을 밟는 동안 슬라이드가 바뀔 때마다 자막이 낭독 영역에 들어간다: 그동안은 읽지 않게 한다
    live?.setAttribute('aria-live', 'off');
    director.pause(); engine.stop();
    if (saved.mode !== 'story') settings.set('mode', 'story', soft);
    let layout = null;
    for (const candidate of LAYOUTS[size]) {
      engine.setFixedSize({ w: candidate.w, h: candidate.h, dpr: candidate.dpr, safe: safeArea(candidate) });
      if (engine.pixel.w === dims.w && engine.pixel.h === dims.h) { layout = candidate; break; }
    }
    if (!layout) throw fail('layout', `the stage could not be set to ${dims.w}x${dims.h}`);
    return { layout, close };
  } catch (e) { close(); throw e; }
}

let busy = false;

// 스토리를 영상으로 만든다 → { blob, mimeType, extension, path, codec, width, height, fps, frames, duration, card, layout, warnings }
//   size: '16:9' | '9:16' · onProgress(0..1, { frame, frames, phase: 'prepare' | 'render' | 'finish' }) (info 는 같은 객체를 다시 쓴다)
//   signal: AbortSignal (취소하면 AbortError 로 거절) · canvas: 캡처에 쓸 2D 캔버스(패널이 미리보기로 보여 준다)
//   forcePath · card: 테스트용 (한 길만 쓰기, 요약 카드 그리는 함수 바꾸기)
export async function recordStory(app, { size = '16:9', fps = VIDEO_FPS, bitrate = VIDEO_BITRATE, onProgress = null, signal = null, canvas = null, forcePath = null, card = renderShareCard } = {}) {
  const dims = VIDEO_SIZES[size];
  if (!dims) throw fail('size', `unknown size ${size}`);
  const { engine, director } = app;
  if (!engine?.ok) throw fail('no-webgl', 'the 3D stage is not available');
  if (!director?.timeline?.slides.length) throw fail('no-story', 'there is no story to record');
  if (busy) throw fail('busy', 'another export is running');
  throwIfAborted(signal);
  busy = true;
  let session = null;
  try {
    const info = { frame: 0, frames: 0, phase: 'prepare' };
    onProgress?.(0, info);
    const plan = await planEncoding({ width: dims.w, height: dims.h, fps, bitrate, probe: true, forcePath });
    throwIfAborted(signal);
    if (!plan.supported) throw fail('unsupported', plan.reason);

    session = openSession(app, size); // 여기서부터 화면 상태를 건드린다
    const W = dims.w, H = dims.h, gl = app.dom.gl, overlay = app.dom.overlay, context = engine.renderer.getContext();
    const timeline = director.timeline, story = director.duration;
    const { storyFrames, dissolveFrames, frames } = exportPlan(app, { size, fps, bitrate });
    const capture = canvas ?? document.createElement('canvas');
    capture.width = W; capture.height = H;
    const ctx = capture.getContext('2d');
    if (!ctx) throw fail('layout', 'no 2D context for the capture canvas');
    const plate = buildEndPlate(app, size, W, H, card);
    info.frames = frames;

    // i번째 프레임을 캡처 캔버스에 그린다. 스토리가 끝난 뒤에는 마지막 장면에 시계만 흐른다(줄은 계속 흐른다).
    const draw = async (i) => {
      const t = i / fps;
      for (;;) {
        // 도중에 언어 · 기간이 바뀌었거나(타임라인을 새로 만든다) 다른 모드로 넘어갔으면 그만둔다
        if (director.timeline !== timeline || engine.sceneMode !== 'story') throw fail('changed', 'the story changed while it was being recorded');
        director.seek(Math.min(t, story));
        engine.renderFrame(t);
        if (!engine.contextLost && !context.isContextLost()) break;
        await contextRestored(app, signal); // 이 장은 그려지지 않았다: 되찾은 뒤 다시 그린다
      }
      // 여기까지 await 없이 왔다: WebGL 캔버스는 그린 바로 그 작업 안에서만 읽을 수 있다
      ctx.globalAlpha = 1;
      ctx.drawImage(gl, 0, 0, W, H);
      const k = plate && i >= storyFrames ? smoothstep(0, dissolveFrames, i - storyFrames + 1) : 0;
      if (k < 1) { ctx.globalAlpha = 1 - k; ctx.drawImage(overlay, 0, 0, W, H); }
      if (k > 0) {
        ctx.globalAlpha = k * CARD_DIM; ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = k; ctx.drawImage(plate, 0, 0);
        ctx.globalAlpha = 1;
      }
    };
    const progress = (done, phase) => { info.frame = done; info.phase = phase; onProgress?.(phase === 'finish' ? 0.99 : (done / frames) * 0.98, info); };
    const job = { canvas: capture, width: W, height: H, fps, frames, draw, progress, signal };
    const result = plan.path === 'webcodecs' ? await encodeFrames(job, plan.config) : await recordFrames(job, plan);
    if (plan.path !== 'webcodecs' && plan.reason) result.warnings.unshift(`fallback used: ${plan.reason}`);
    info.frame = frames; info.phase = 'finish';
    onProgress?.(1, info);
    return { ...result, width: W, height: H, fps, duration: frames / fps, card: Boolean(plate), layout: session.layout };
  } finally {
    session?.close();
    busy = false;
  }
}

// → Promise<Blob> (video/mp4, WebCodecs 가 없는 브라우저에서는 video/webm 일 수 있다). 옵션은 recordStory 와 같다.
export async function exportVideo(app, options = {}) {
  return (await recordStory(app, options)).blob;
}

export { isAbort };

// 도구(tools/export.e2e.mjs)와 다른 모듈이 번들 밖에서도 부를 수 있게 app 에 창구를 둔다.
export function init(app) {
  app.exporter = { sizes: VIDEO_SIZES, exportVideo: (options) => exportVideo(app, options), recordStory: (options) => recordStory(app, options), isSupported, exportPlan: (options) => exportPlan(app, options) };
}
