// 캡처 캔버스의 프레임을 영상 파일로 만드는 두 길.
//   encodeFrames: WebCodecs VideoEncoder(H.264) + mp4-muxer → MP4. 한 장씩, 실제 재생 속도와 무관하게, moov 가 앞에 오도록(fast start).
//   recordFrames: canvas.captureStream() + MediaRecorder → MP4 또는 WebM. 실시간(스토리 길이만큼 걸린다). WebCodecs 나 H.264 인코더가 없을 때만.
// planEncoding 이 어느 길을 쓸지 정한다. isConfigSupported 만으로는 믿을 수 없어서(브라우저마다 거짓 양성이 있다) 두 장을 실제로 인코딩해 본다.
// 여기서는 시계를 읽지 않는다: 실시간 길의 시간은 requestAnimationFrame 이 주는 시각에서, 멈춤 감시는 타이머 횟수에서 얻는다.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { AVC_PROFILES, avcCodec, even, resolveColorSpace, scrubMp4Times, validateAvcOutput } from './mp4.js';

const MICRO = 1_000_000;
const MAX_QUEUE = 4;         // 인코더 안에서 기다리는 프레임이 이보다 많으면 그만 넣고 기다린다
const PROBE_TIMEOUT = 5000;  // 시험 인코딩 한 번의 한도 (ms)
const STALL_MS = 15000;      // 인코더가 이만큼 아무것도 내지 않으면 멈춘 것으로 본다
const KEYFRAME_SECONDS = 2;
const WEBKIT_BITRATE_BOOST = 1.5; // WebKit 의 H.264 인코더는 요청한 값의 0.62배쯤만 쓴다 (프로토타입에서 잰 값)
const MAX_BITRATE = 20_000_000;

// 공유하기 좋은 순서: MP4 먼저, 그다음 WebM
const RECORDER_TYPES = [
  ['video/mp4;codecs=avc1.640028', 'mp4'], ['video/mp4;codecs=avc1.42E01F', 'mp4'], ['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm'],
];

export const hasWebCodecs = () => typeof globalThis.VideoEncoder === 'function' && typeof globalThis.VideoFrame === 'function';
export const hasMediaRecorder = () => typeof globalThis.MediaRecorder === 'function' && typeof globalThis.HTMLCanvasElement === 'function' && typeof globalThis.HTMLCanvasElement.prototype.captureStream === 'function';
// 사파리와 iOS 의 모든 브라우저. H.264 프로파일을 시도하는 순서와 비트레이트 보정에만 쓴다.
const isWebKit = () => { const ua = globalThis.navigator?.userAgent ?? ''; return /AppleWebKit/.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua); };

export function abortError(signal) { return signal?.reason ?? new DOMException('Video export was cancelled.', 'AbortError'); }
export function throwIfAborted(signal) { if (signal?.aborted) throw abortError(signal); }
export const isAbort = (error) => error?.name === 'AbortError';

// 타이머 없이 다음 작업(task)으로 양보한다: 숨은 탭에서 타이머는 1초에 한 번으로 느려지지만 메시지는 그렇지 않다.
function createYielder() {
  if (typeof MessageChannel !== 'function') return { next: () => new Promise((r) => setTimeout(r, 0)), dispose() {} };
  const channel = new MessageChannel();
  let pending = null;
  channel.port1.onmessage = () => { const resolve = pending; pending = null; resolve?.(); };
  return {
    next: () => new Promise((resolve) => { pending = resolve; channel.port2.postMessage(0); }),
    dispose() { channel.port1.onmessage = null; channel.port1.close(); channel.port2.close(); },
  };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// H.264 설정 후보. WebKit 은 High 프로파일에서 인코더가 멈춘 적이 있어 Constrained Baseline 부터 본다.
function avcCandidates({ width, height, fps, bitrate }) {
  const profiles = isWebKit() ? ['constrainedBaseline', 'main', 'high'] : ['high', 'main', 'constrainedBaseline'];
  const out = [];
  for (const hardwareAcceleration of ['no-preference', 'prefer-software']) {
    for (const profile of profiles) {
      if (!AVC_PROFILES[profile]) continue;
      out.push({
        codec: avcCodec(profile, width, height, fps, bitrate), width, height, bitrate, framerate: fps, hardwareAcceleration,
        avc: { format: 'avc' },   // 길이 머리가 붙은 NAL + avcC: MP4 에 그대로 들어간다
        latencyMode: 'quality',   // 'realtime' 은 프레임을 버릴 수 있다
        bitrateMode: 'variable',
      });
    }
  }
  return out;
}

// 이 크기에서 인코더가 정말 도는지 두 장을 인코딩해 본다 → 문제를 적은 문장, 없으면 null.
async function probeEncoder(config) {
  const scratch = document.createElement('canvas');
  scratch.width = config.width; scratch.height = config.height;
  const ctx = scratch.getContext('2d');
  ctx.fillStyle = '#101018'; ctx.fillRect(0, 0, scratch.width, scratch.height);
  let first = null, failure = null, outputs = 0, timer = 0;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      outputs++;
      if (first) return;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      first = { bytes, type: chunk.type, description: meta?.decoderConfig?.description };
    },
    error(e) { failure = e; },
  });
  try {
    encoder.configure(config);
    const duration = Math.round(MICRO / config.framerate);
    for (let i = 0; i < 2; i++) {
      if (i === 1) { ctx.fillStyle = '#303048'; ctx.fillRect(0, 0, scratch.width / 2, scratch.height / 2); }
      const frame = new VideoFrame(scratch, { timestamp: i * duration, duration, alpha: 'discard' });
      try { encoder.encode(frame, { keyFrame: i === 0 }); } finally { frame.close(); }
    }
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('encoder probe timed out')), PROBE_TIMEOUT); });
    await Promise.race([encoder.flush(), timeout]);
    if (failure) throw failure;
    if (outputs !== 2 || !first) return `encoder produced ${outputs} of 2 probe frames`;
    if (first.type !== 'key') return 'first encoded frame is not a key frame';
    return validateAvcOutput(first.bytes, first.description);
  } catch (e) {
    return (failure ?? e)?.message || String(failure ?? e);
  } finally {
    clearTimeout(timer);
    if (encoder.state !== 'closed') encoder.close();
  }
}

async function pickAvcConfig(params, probe) {
  const reasons = [];
  for (const config of avcCandidates(params)) {
    const label = `${config.codec}/${config.hardwareAcceleration}`;
    let support = null;
    try { support = await VideoEncoder.isConfigSupported(config); } catch (e) { reasons.push(`${label}: ${e.message}`); continue; }
    if (!support?.supported) { reasons.push(`${label}: not supported`); continue; }
    if (probe) { const problem = await probeEncoder(config); if (problem) { reasons.push(`${label}: ${problem}`); continue; } }
    return { config, reasons };
  }
  return { config: null, reasons };
}

function pickRecorderType() {
  if (!hasMediaRecorder()) return null;
  for (const [mimeType, extension] of RECORDER_TYPES) {
    try { if (MediaRecorder.isTypeSupported(mimeType)) return { mimeType, extension }; } catch { /* 다음 후보 */ }
  }
  return null;
}

// 이 브라우저가 어느 길로 내보낼지 알아본다.
//   → { supported, path: 'webcodecs' | 'mediarecorder' | null, realtime, mimeType, extension, codec, config, bitrate, reason }
//   probe: 두 장을 실제로 인코딩해 본다(느리지만 확실하다). forcePath: 테스트용으로 한 길만 본다.
export async function planEncoding({ width, height, fps = 30, bitrate, probe = false, forcePath = null }) {
  const reasons = [];
  if (forcePath !== 'mediarecorder') {
    if (!hasWebCodecs()) reasons.push(globalThis.isSecureContext === false ? 'WebCodecs needs a secure context' : 'WebCodecs VideoEncoder is not available');
    else {
      const asked = isWebKit() ? Math.min(MAX_BITRATE, Math.round(bitrate * WEBKIT_BITRATE_BOOST)) : bitrate;
      const picked = await pickAvcConfig({ width: even(width), height: even(height), fps, bitrate: asked }, probe);
      if (picked.config) return { supported: true, path: 'webcodecs', realtime: false, mimeType: 'video/mp4', extension: 'mp4', codec: picked.config.codec, config: picked.config, bitrate, reason: picked.reasons.join('; ') };
      reasons.push(`no working H.264 encoder (${picked.reasons.join('; ') || 'none listed'})`);
    }
  }
  if (forcePath !== 'webcodecs') {
    const type = pickRecorderType();
    if (type) return { supported: true, path: 'mediarecorder', realtime: true, mimeType: type.mimeType, extension: type.extension, codec: null, config: null, bitrate, reason: reasons.join('; ') };
    reasons.push('MediaRecorder with canvas.captureStream() is not available');
  }
  return { supported: false, path: null, realtime: false, mimeType: null, extension: null, codec: null, config: null, bitrate, reason: reasons.join('; ') };
}

// ── 첫째 길: WebCodecs + mp4-muxer
// job = { canvas, width, height, fps, frames, draw(i) → 캔버스에 i번째 프레임을 그린다(Promise 여도 된다), progress(done, phase), signal }
// → { blob, mimeType, extension, path, codec, frames, warnings }
export async function encodeFrames(job, config) {
  const { canvas, width, height, fps, frames, draw, progress, signal } = job;
  const frameDuration = MICRO / fps, keyEvery = Math.max(1, Math.round(KEYFRAME_SECONDS * fps));
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target, video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',            // moov 를 mdat 앞에: 다 받기 전에도 재생이 시작된다
    firstTimestampBehavior: 'offset',  // 모든 시각을 일정하게 미는 인코더를 받아 준다
  });
  let failure = null, encoded = 0;
  let sourceColor = { primaries: 'bt709', transfer: 'iec61966-2-1' }; // HTML 캔버스는 따로 말하지 않으면 sRGB
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      try {
        let info = meta;
        if (meta?.decoderConfig) { // 컨테이너의 색 정보를 사실대로 고쳐서 넘긴다 (mp4.js resolveColorSpace)
          const { colorSpace: _reported, ...rest } = meta.decoderConfig;
          const colorSpace = resolveColorSpace(meta.decoderConfig, sourceColor);
          info = { ...meta, decoderConfig: colorSpace ? { ...rest, colorSpace } : rest };
        }
        muxer.addVideoChunk(chunk, info);
        encoded++;
      } catch (e) { failure ??= e; }
    },
    error(e) { failure ??= e; },
  });
  const stalled = () => new Error('The video encoder stopped responding.');
  // 'dequeue' 이벤트나 100ms 타이머 가운데 먼저 오는 것까지 기다린다 → 타이머였으면 true
  const pause = () => new Promise((resolve) => {
    const done = (timedOut) => { encoder.removeEventListener('dequeue', onDequeue); clearTimeout(timer); resolve(timedOut); };
    const onDequeue = () => done(false);
    const timer = setTimeout(() => done(true), 100);
    encoder.addEventListener('dequeue', onDequeue);
  });
  // 인코더에 자리가 날 때까지 기다린다. 오류 · 취소 · 멈춤이면 던진다.
  const waitForRoom = async () => {
    let seen = encoded, idle = 0;
    while (encoder.encodeQueueSize > MAX_QUEUE) {
      if (failure) throw failure;
      throwIfAborted(signal);
      const timedOut = await pause();
      if (encoded !== seen) { seen = encoded; idle = 0; } else if (timedOut && ++idle * 100 >= STALL_MS) throw stalled();
    }
  };
  // promise 를 기다리되 취소 · 인코더 오류 · 멈춤이면 바로 던진다 (flush 가 영영 끝나지 않는 인코더가 있다).
  const guarded = (promise) => new Promise((resolve, reject) => {
    let seen = encoded, idle = 0;
    const finish = (settle, value) => { clearInterval(timer); settle(value); };
    const timer = setInterval(() => {
      if (signal?.aborted) finish(reject, abortError(signal));
      else if (failure) finish(reject, failure);
      else if (encoded !== seen) { seen = encoded; idle = 0; } else if (++idle * 250 >= STALL_MS) finish(reject, stalled());
    }, 250);
    promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
  });

  const yielder = createYielder();
  try {
    encoder.configure(config);
    for (let i = 0; i < frames; i++) {
      if (failure) throw failure;
      throwIfAborted(signal);
      await draw(i);
      if (failure) throw failure;
      throwIfAborted(signal);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameDuration), duration: Math.round(frameDuration), alpha: 'discard' });
      try {
        if (i === 0 && frame.colorSpace?.primaries && frame.colorSpace?.transfer) sourceColor = { primaries: frame.colorSpace.primaries, transfer: frame.colorSpace.transfer };
        encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      } finally { frame.close(); } // 인코더가 제 몫을 따로 쥔다. 닫지 않으면 한 장에 8MB 씩 샌다
      progress(i + 1, 'render');
      await waitForRoom();
      await yielder.next(); // 인코더 출력 · 취소 신호 · 화면 그리기가 돌 틈
    }
    progress(frames, 'finish');
    await guarded(encoder.flush());
    if (failure) throw failure;
    throwIfAborted(signal);
    encoder.close();
    muxer.finalize();
  } finally {
    yielder.dispose();
    if (encoder.state !== 'closed') encoder.close();
  }
  const warnings = [];
  if (encoded !== frames) warnings.push(`encoder returned ${encoded} frames for ${frames} submitted`);
  const bytes = new Uint8Array(target.buffer);
  scrubMp4Times(bytes); // 만든 시각을 파일에 남기지 않는다
  return { blob: new Blob([bytes], { type: 'video/mp4' }), mimeType: 'video/mp4', extension: 'mp4', path: 'webcodecs', codec: config.codec, frames: encoded, warnings };
}

// ── 둘째 길: captureStream + MediaRecorder (실시간)
// 영상의 시간축이 실제 시간이므로, 그릴 프레임도 화면 갱신 시각(rAF)에서 정한다. 탭이 가려지면 녹화를 멈춰 두었다가 돌아오면 잇는다.
export async function recordFrames(job, plan) {
  const { canvas, fps, frames, draw, progress, signal } = job;
  const frameMs = 1000 / fps;
  const warnings = ['recorded in real time: frame timing depends on how fast this device renders'];
  await draw(0); // 녹화를 시작하기 전에 첫 장이 캔버스에 있어야 한다 (아니면 빈 장면으로 시작한다)
  throwIfAborted(signal);

  // captureStream(0) + requestFrame(): 다 그린 프레임만 정확히 보낸다. 없으면 캔버스가 바뀔 때마다 자동으로.
  let stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const push = typeof track?.requestFrame === 'function' ? () => track.requestFrame()
    : typeof stream.requestFrame === 'function' ? () => stream.requestFrame() // 파이어폭스는 스트림에 있다
      : null;
  if (!push) { for (const t of stream.getTracks()) t.stop(); stream = canvas.captureStream(fps); }

  const recorder = new MediaRecorder(stream, { mimeType: plan.mimeType, videoBitsPerSecond: plan.bitrate });
  const parts = [];
  let failure = null, hiddenOnce = false, raf = 0;
  recorder.ondataavailable = (e) => { if (e.data?.size > 0) parts.push(e.data); };
  recorder.onerror = (e) => { failure ??= e.error ?? new Error('MediaRecorder failed'); };
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
  const onVisibility = () => {
    if (document.hidden) { hiddenOnce = true; if (recorder.state === 'recording') recorder.pause(); }
    else if (recorder.state === 'paused') recorder.resume();
  };
  document.addEventListener('visibilitychange', onVisibility);
  // 다음 화면 갱신의 시각. 취소되면 던진다.
  const nextPaint = () => new Promise((resolve, reject) => {
    const onAbort = () => { cancelAnimationFrame(raf); reject(abortError(signal)); };
    raf = requestAnimationFrame((now) => { signal?.removeEventListener('abort', onAbort); resolve(now); });
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  let rendered = 1;
  try {
    recorder.start();
    push?.();
    progress(1, 'render');
    let elapsed = 0, last = null, index = 0;
    for (;;) {
      const now = await nextPaint();
      if (failure) throw failure;
      if (document.hidden || recorder.state !== 'recording') { last = null; continue; } // 가려진 동안의 시간은 세지 않는다
      if (last != null) elapsed += Math.min(100, Math.max(0, now - last)); // 엔진 시계와 같은 상한: 멈칫해도 장면을 건너뛰지 않는다
      last = now;
      const next = Math.floor(elapsed / frameMs + 1e-6);
      if (next >= frames) break;
      if (next <= index) continue;
      await draw(next);
      push?.();
      index = next; rendered++;
      progress(next + 1, 'render');
    }
    push?.(); // 마지막 장을 한 번 더 밀어 녹화기가 끝 시각을 보게 한다
    await wait(Math.min(100, frameMs * 2));
    throwIfAborted(signal);
    progress(frames, 'finish');
    recorder.stop();
    await stopped;
    if (failure) throw failure;
  } finally {
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVisibility);
    if (recorder.state !== 'inactive') recorder.stop();
    for (const t of stream.getTracks()) t.stop();
  }
  if (hiddenOnce) warnings.push('the tab was hidden while recording: recording was paused meanwhile');
  if (rendered < frames * 0.9) warnings.push(`rendered ${rendered} of ${frames} frames (the device was too slow for real time)`); // 한두 장은 화면 주사율과의 어긋남이다
  const mimeType = recorder.mimeType || plan.mimeType, extension = /mp4/i.test(mimeType) ? 'mp4' : 'webm';
  return { blob: new Blob(parts, { type: mimeType.split(';')[0] }), mimeType, extension, path: 'mediarecorder', codec: null, frames: rendered, warnings };
}
