// 영상 내보내기의 단위 테스트: H.264 코덱 문자열 · avcC 검사 · 색 정보 · MP4 상자 · 길이와 크기 어림 · 내보낼 수 없을 때의 거절 · 문구.
// 실제 인코딩과 화면은 브라우저가 있어야 한다: tools/export.e2e.mjs 를 손으로 돌린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { avcCodec, avcLevelHex, even, mp4Boxes, mp4Layout, readAvcColorInfo, resolveColorSpace, scrubMp4Times, validateAvcOutput } from '../src/export/mp4.js';
import { abortError, hasMediaRecorder, hasWebCodecs, isAbort, planEncoding, throwIfAborted } from '../src/export/encode.js';
import { END_DISSOLVE, END_HOLD, VIDEO_BITRATE, VIDEO_FPS, VIDEO_SIZES, canExportVideo, exportPlan, exportVideo, isSupported, recordStory, safeArea, init } from '../src/export/video.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── 비트 단위로 SPS 를 만든다 (High 프로파일, VUI 의 색 정보 포함)
function bits() {
  const out = [];
  const w = { u(n, v) { for (let i = n - 1; i >= 0; i--) out.push(Math.floor(v / 2 ** i) % 2); return w; }, ue(v) { const k = v + 1, n = Math.floor(Math.log2(k)); w.u(n, 0); return w.u(n + 1, k); } };
  w.bytes = () => { const padded = [...out, 1]; while (padded.length % 8) padded.push(0); return padded.join('').match(/.{8}/g).map((b) => parseInt(b, 2)); };
  return w;
}
function sps({ profile = 100, level = 40, vui = null } = {}) {
  const w = bits();
  w.u(8, profile).u(8, 0).u(8, level).ue(0);
  if (profile === 100) w.ue(1).ue(0).ue(0).u(1, 0).u(1, 0);  // 4:2:0, 8비트, 스케일링 행렬 없음
  w.ue(0).ue(2);                                            // log2_max_frame_num, pic_order_cnt_type 2
  w.ue(1).u(1, 0).ue(119).ue(67).u(1, 1).u(1, 1).u(1, 0);   // 참조 프레임, 1920×1088, 프레임 MB, 8×8 추론, 잘라내기 없음
  if (!vui) w.u(1, 0);
  else {
    w.u(1, 1).u(1, 0).u(1, 0);                              // VUI 있음, 화면 비율 없음, 오버스캔 없음
    if (vui.signal === false) w.u(1, 0);
    else { w.u(1, 1).u(3, 5).u(1, vui.fullRange ? 1 : 0).u(1, 1).u(8, vui.primaries).u(8, vui.transfer).u(8, vui.matrix); }
  }
  return [0x67, ...w.bytes()];
}
function avcC(spsBytes, pps = [0x68, 0xee, 0x3c, 0x80]) {
  return new Uint8Array([1, spsBytes[1], spsBytes[2], spsBytes[3], 0xff, 0xe1, spsBytes.length >> 8, spsBytes.length & 255, ...spsBytes, 1, pps.length >> 8, pps.length & 255, ...pps]);
}
const chunk = (payload = [0x65, 1, 2, 3, 4, 5]) => new Uint8Array([0, 0, 0, payload.length, ...payload]);

test('코덱 문자열: 1080p30 14Mbit/s 는 레벨 4.0', () => {
  assert.equal(avcCodec('high', 1920, 1080, 30, 14e6), 'avc1.640028');
  assert.equal(avcCodec('high', 1080, 1920, 30, 14e6), 'avc1.640028');
  assert.equal(avcCodec('main', 1920, 1080, 30, 14e6), 'avc1.4d0028');
  assert.equal(avcCodec('constrainedBaseline', 1920, 1080, 30, 14e6), 'avc1.42e028');
  // WebKit 에서 올린 비트레이트: Main/Baseline 은 20Mbit/s 를 넘으면 4.1 이 필요하다. High 는 25 까지 4.0.
  assert.equal(avcCodec('main', 1920, 1080, 30, 20e6), 'avc1.4d0028');
  assert.equal(avcCodec('main', 1920, 1080, 30, 21e6), 'avc1.4d0029');
  assert.equal(avcCodec('high', 1920, 1080, 30, 21e6), 'avc1.640028');
});

test('레벨: 크기 · 프레임률 · 한 변의 길이에 맞는 가장 낮은 레벨', () => {
  assert.equal(avcLevelHex(1280, 720, 30, 5e6), '1f');
  assert.equal(avcLevelHex(1920, 1080, 60, 14e6), '2a');
  assert.equal(avcLevelHex(3840, 2160, 30, 40e6), '33');
  assert.equal(avcLevelHex(640, 360, 30, 2e6), '1e');
  assert.equal(avcLevelHex(99999, 99999, 240, 1e12), '34', '표를 넘으면 가장 높은 레벨');
  assert.equal(even(1081), 1080); assert.equal(even(1080), 1080); assert.equal(even(1), 0);
});

test('avcC 검사: 멀쩡한 출력은 통과하고, 깨진 출력은 까닭을 말한다', () => {
  const good = avcC(sps());
  assert.equal(validateAvcOutput(chunk(), good), null);
  assert.equal(validateAvcOutput(chunk(), good.buffer), null, 'ArrayBuffer 도 받는다');
  assert.match(validateAvcOutput(chunk(), null), /no decoderConfig/);
  assert.match(validateAvcOutput(chunk(), new Uint8Array([0, 1, 2])), /malformed/);
  const noSps = good.slice(); noSps[5] = 0xe0;
  assert.match(validateAvcOutput(chunk(), noSps), /no SPS/);
  const wrongNal = good.slice(); wrongNal[8] = 0x65;
  assert.match(validateAvcOutput(chunk(), wrongNal), /wrong NAL type/);
  const mismatch = good.slice(); mismatch[1] = 66;
  assert.match(validateAvcOutput(chunk(), mismatch), /does not match/);
  assert.match(validateAvcOutput(chunk(), good.slice(0, good.length - 6)), /no PPS/);
  const badPps = good.slice(); badPps[badPps.length - 4] = 0x67;
  assert.match(validateAvcOutput(chunk(), badPps), /PPS has the wrong NAL type/);
  assert.match(validateAvcOutput(new Uint8Array([0, 0, 0, 1, 0x65, 1, 2]), good), /Annex B/);
  assert.match(validateAvcOutput(new Uint8Array([0, 0, 1, 0, 0x65]), good), /Annex B/, 'NAL 길이가 조각보다 길다');
  assert.match(validateAvcOutput(new Uint8Array(2), good), /empty/);
});

test('색 정보: SPS VUI 를 읽고, 없거나 깨졌으면 null', () => {
  assert.deepEqual(readAvcColorInfo(avcC(sps({ vui: { fullRange: false, primaries: 1, transfer: 1, matrix: 1 } }))), { fullRange: false, primaries: 'bt709', transfer: 'bt709', matrix: 'bt709' });
  assert.deepEqual(readAvcColorInfo(avcC(sps({ vui: { fullRange: true, primaries: 1, transfer: 13, matrix: 6 } }))), { fullRange: true, primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'smpte170m' });
  assert.deepEqual(readAvcColorInfo(avcC(sps({ profile: 66, vui: { fullRange: false, primaries: 6, transfer: 6, matrix: 6 } }))), { fullRange: false, primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m' }, 'Baseline 프로파일(크로마 항목 없음)');
  assert.equal(readAvcColorInfo(avcC(sps({ vui: { fullRange: false, primaries: 1, transfer: 1, matrix: 0 } }))).matrix, null, '행렬 0(RGB)은 쓰지 않는다');
  assert.equal(readAvcColorInfo(avcC(sps())), null, 'VUI 없음');
  assert.equal(readAvcColorInfo(avcC(sps({ vui: { signal: false } }))), null, 'video_signal_type 없음');
  assert.equal(readAvcColorInfo(new Uint8Array([1, 100, 0, 40, 0xff, 0xe1, 0, 9, 0x67, 100, 0, 40])), null, '잘린 SPS 는 던지지 않는다');
  assert.equal(readAvcColorInfo(new Uint8Array(0)), null);
  // 에뮬레이션 방지 바이트(00 00 03)가 끼어 있어도 같은 값을 읽는다
  const raw = sps({ vui: { fullRange: false, primaries: 1, transfer: 1, matrix: 1 } });
  const escaped = [];
  for (const b of raw) { const n = escaped.length; if (n >= 2 && escaped[n - 1] === 0 && escaped[n - 2] === 0 && b <= 3) escaped.push(3); escaped.push(b); }
  assert.deepEqual(readAvcColorInfo(avcC(escaped)), readAvcColorInfo(avcC(raw)));
});

test('colr 에 적을 색 공간: 원색 · 전달은 캔버스에서, 행렬 · 범위는 비트스트림에서', () => {
  const description = avcC(sps({ vui: { fullRange: false, primaries: 6, transfer: 6, matrix: 6 } }));
  // Chromium 소프트웨어 인코더: sRGB 픽셀에 SMPTE 170M 이라고 적는다
  assert.deepEqual(resolveColorSpace({ description, colorSpace: { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: false } }, { primaries: 'bt709', transfer: 'iec61966-2-1' }),
    { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'smpte170m', fullRange: false });
  // WebKit: 제한 범위로 인코딩하면서 fullRange: true 라고 알린다 → 비트스트림을 믿는다
  assert.equal(resolveColorSpace({ description, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: true } }, null).fullRange, false);
  // VUI 가 없으면 알려 준 값을 쓴다
  assert.deepEqual(resolveColorSpace({ description: avcC(sps()), colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: true } }, null), { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: true });
  // 하나라도 모르면 colr 를 쓰지 않는다
  assert.equal(resolveColorSpace({ description: avcC(sps()), colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'rgb' } }, null), undefined);
  assert.equal(resolveColorSpace({}, { primaries: 'display-p3', transfer: 'weird' }), undefined);
});

// mp4-muxer 로 작은 파일을 만든다 (브라우저 없이: 이미 인코딩된 조각을 그대로 넣는다)
function tinyMp4(fastStart) {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: 1920, height: 1080, frameRate: 30 }, fastStart, firstTimestampBehavior: 'offset' });
  const description = avcC(sps());
  for (let i = 0; i < 6; i++) muxer.addVideoChunkRaw(chunk([i === 0 ? 0x65 : 0x41, i, 2, 3, 4, 5]), i === 0 ? 'key' : 'delta', (i * 1e6) / 30, 1e6 / 30, i === 0 ? { decoderConfig: { codec: 'avc1.640028', description } } : undefined);
  muxer.finalize();
  return new Uint8Array(target.buffer);
}
const find = (bytes, path) => path.reduce((scope, type) => { const box = mp4Boxes(bytes, scope.start, scope.end).find((b) => b.type === type); assert.ok(box, `${type} 상자`); return { start: box.offset + box.header, end: box.offset + box.size }; }, { start: 0, end: bytes.length });
const u32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);

test('MP4 얼개: fast start(moov 가 mdat 앞)를 알아본다', () => {
  const fast = tinyMp4('in-memory');
  assert.deepEqual(mp4Layout(fast), { order: ['ftyp', 'moov', 'mdat'], fastStart: true, fragmented: false });
  const slow = mp4Layout(tinyMp4(false));
  assert.equal(slow.fastStart, false);
  assert.ok(slow.order.indexOf('mdat') < slow.order.indexOf('moov'));
  assert.equal(mp4Layout(tinyMp4('fragmented')).fragmented, true);
  assert.deepEqual(mp4Layout(new Uint8Array(0)), { order: [], fastStart: false, fragmented: false });
  assert.deepEqual(mp4Boxes(new Uint8Array([0, 0, 0, 99, 0x6d, 0x6f, 0x6f, 0x76])), [], '파일보다 긴 상자는 버린다');
  assert.deepEqual(mp4Boxes(new Uint8Array([0, 0, 0, 4, 0x6d, 0x6f, 0x6f, 0x76])), [], '머리보다 짧은 상자에서 멈춘다(무한 반복 없음)');
});

test('MP4 시각 지우기: mvhd · tkhd · mdhd 의 만든 시각과 고친 시각만 0 이 된다', () => {
  const bytes = tinyMp4('in-memory'), before = bytes.slice();
  const spots = [['moov', 'mvhd'], ['moov', 'trak', 'tkhd'], ['moov', 'trak', 'mdia', 'mdhd']].map((path) => find(bytes, path).start + 4);
  for (const at of spots) assert.ok(u32(bytes, at) > 0 && u32(bytes, at + 4) > 0, 'mp4-muxer 는 지금 시각을 적는다');
  assert.equal(scrubMp4Times(bytes), 3);
  for (const at of spots) { assert.equal(u32(bytes, at), 0); assert.equal(u32(bytes, at + 4), 0); }
  const changed = [];
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== before[i]) changed.push(i);
  assert.ok(changed.length > 0 && changed.every((i) => spots.some((at) => i >= at && i < at + 8)), '다른 바이트는 그대로다');
  assert.equal(u32(bytes, find(bytes, ['moov', 'mvhd']).start + 12), 1000, 'timescale 은 그대로');
  assert.deepEqual(mp4Layout(bytes), mp4Layout(before));
  assert.equal(scrubMp4Times(bytes), 3, '두 번 해도 같다');
  // 두 번 만든 파일은 시각을 지우면 바이트가 같다 (같은 입력 → 같은 파일)
  const again = tinyMp4('in-memory'); scrubMp4Times(again);
  assert.deepEqual(again, bytes);
  assert.equal(scrubMp4Times(new Uint8Array(16)), 0);
});

// ── video.js: 브라우저 없이 확인할 수 있는 것
const fakeApp = (duration, extra = {}) => ({ director: { duration, timeline: { slides: duration > 0 ? [{ id: 'intro' }] : [] } }, engine: { ok: true }, ...extra });

test('내보내기 계획: 스토리 길이 + 넘어가는 0.6초 + 머무는 2초, 크기 어림은 비트레이트 × 길이', () => {
  assert.deepEqual(VIDEO_SIZES, { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 } });
  assert.equal(VIDEO_FPS, 30);
  assert.ok(VIDEO_BITRATE >= 12e6 && VIDEO_BITRATE <= 16e6);
  assert.equal(END_HOLD, 2);
  const plan = exportPlan(fakeApp(24.2333), { size: '9:16' });
  assert.deepEqual(plan, { size: '9:16', width: 1080, height: 1920, fps: 30, storyFrames: 727, dissolveFrames: 18, holdFrames: 60, frames: 805, duration: 805 / 30, bitrate: VIDEO_BITRATE, bytes: Math.round((VIDEO_BITRATE * 805) / 30 / 8) });
  assert.equal(plan.dissolveFrames, Math.round(END_DISSOLVE * 30));
  assert.equal(exportPlan(fakeApp(10)).size, '16:9');
  assert.equal(exportPlan(fakeApp(10)).width, 1920);
  assert.equal(exportPlan(fakeApp(0)).storyFrames, 1, '빈 스토리도 한 장은 있다');
  assert.equal(exportPlan({}).frames, 1 + 18 + 60, '디렉터가 없어도 던지지 않는다');
  assert.throws(() => exportPlan(fakeApp(10), { size: '4:3' }), (e) => e.code === 'size');
  for (const size of Object.keys(VIDEO_SIZES)) { const p = exportPlan(fakeApp(31.7), { size }); assert.equal(p.width % 2, 0); assert.equal(p.height % 2, 0); assert.equal(p.frames, p.storyFrames + p.dissolveFrames + p.holdFrames); }
});

test('안전 영역: 세로 영상은 위아래를 더 넉넉히 비운다', () => {
  assert.deepEqual(safeArea({ w: 540, h: 960 }), { top: 77, right: 32, bottom: 211, left: 32 }); // 아래 22%: 릴스 · 쇼츠 · 틱톡이 가리는 띠
  assert.deepEqual(safeArea({ w: 1280, h: 720 }), { top: 43, right: 58, bottom: 43, left: 58 });
  const portrait = safeArea({ w: 1080, h: 1920 }), landscape = safeArea({ w: 1920, h: 1080 });
  assert.ok(portrait.bottom / 1920 > landscape.bottom / 1080 && portrait.bottom > portrait.top);
});

test('인코더가 없는 곳(Node)에서는 내보낼 수 없다고 답하고, 화면을 건드리기 전에 거절한다', async () => {
  assert.equal(hasWebCodecs(), false); assert.equal(hasMediaRecorder(), false); assert.equal(canExportVideo(), false);
  const plan = await planEncoding({ width: 1920, height: 1080, fps: 30, bitrate: 14e6, probe: true });
  assert.equal(plan.supported, false); assert.equal(plan.path, null);
  assert.match(plan.reason, /WebCodecs VideoEncoder is not available; MediaRecorder with canvas\.captureStream\(\) is not available/);
  const answer = await isSupported({ size: '9:16' });
  assert.deepEqual(answer, { supported: false, path: null, realtime: false, mimeType: null, extension: null, codec: null, bitrate: VIDEO_BITRATE, reason: plan.reason });
  assert.ok(!('config' in answer), '인코더 설정은 내보이지 않는다');
  assert.equal(isSupported({ size: '9:16' }), isSupported({ size: '9:16' }), '같은 물음은 한 번만 알아본다');
  await assert.rejects(isSupported({ size: '1:1' }), (e) => e.code === 'size');

  // 건드리면 던지는 가짜 앱: 거절은 그 전에 일어나야 한다
  const touched = [];
  const trap = (name) => new Proxy({}, { get: (_, key) => { if (key === 'ok') return true; if (key === 'timeline') return { slides: [{ id: 'intro' }] }; if (key === 'duration') return 12; touched.push(`${name}.${String(key)}`); return () => {}; } });
  const app = { engine: trap('engine'), director: trap('director'), settings: trap('settings'), dom: {} };
  const calls = [];
  await assert.rejects(recordStory(app, { size: '16:9', onProgress: (f, info) => calls.push([f, info.phase]) }), (e) => e.code === 'unsupported' && /export:/.test(e.message));
  assert.deepEqual(touched, []);
  assert.deepEqual(calls, [[0, 'prepare']]);
  await assert.rejects(exportVideo(app, { size: '9:16' }), (e) => e.code === 'unsupported');
  await assert.rejects(recordStory(app, { size: '2:1' }), (e) => e.code === 'size');
  await assert.rejects(recordStory({ engine: { ok: false }, director: app.director }), (e) => e.code === 'no-webgl');
  await assert.rejects(recordStory({ director: app.director }), (e) => e.code === 'no-webgl');
  await assert.rejects(recordStory({ engine: { ok: true }, director: { timeline: { slides: [] } } }), (e) => e.code === 'no-story');
  await assert.rejects(recordStory({ engine: { ok: true } }), (e) => e.code === 'no-story');
  // 거절 뒤에도 다음 내보내기를 막지 않는다 (busy 가 풀린다)
  await assert.rejects(recordStory(app), (e) => e.code === 'unsupported');
});

test('취소: 이미 취소된 신호면 AbortError 로 거절한다', async () => {
  const control = new AbortController();
  control.abort();
  const app = { engine: { ok: true }, director: { timeline: { slides: [{}] }, duration: 5 } };
  await assert.rejects(recordStory(app, { signal: control.signal }), (e) => isAbort(e) && e.name === 'AbortError');
  assert.throws(() => throwIfAborted(control.signal), isAbort);
  assert.doesNotThrow(() => throwIfAborted(null));
  assert.doesNotThrow(() => throwIfAborted(new AbortController().signal));
  assert.equal(abortError(null).name, 'AbortError');
  const reason = new Error('custom');
  assert.equal(abortError({ reason }), reason);
  assert.equal(isAbort(new Error('x')), false); assert.equal(isAbort(null), false);
});

test('app.exporter: 도구와 다른 모듈이 쓰는 창구', () => {
  const app = fakeApp(10);
  init(app);
  assert.deepEqual(Object.keys(app.exporter).sort(), ['exportPlan', 'exportVideo', 'isSupported', 'recordStory', 'sizes']);
  assert.equal(app.exporter.sizes, VIDEO_SIZES);
  assert.equal(app.exporter.exportPlan({ size: '9:16' }).frames, 300 + 18 + 60);
});

test('문구: en · ko 가 같은 키와 같은 자리를 갖고, 패널이 쓰는 키가 모두 있다', () => {
  const en = JSON.parse(readFileSync(join(root, 'src/i18n/en/export.json'), 'utf8')), ko = JSON.parse(readFileSync(join(root, 'src/i18n/ko/export.json'), 'utf8'));
  assert.deepEqual(Object.keys(ko), Object.keys(en));
  const slots = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(en)) {
    assert.ok(key.startsWith('export.'), key);
    assert.ok(en[key].trim() && ko[key].trim(), key);
    assert.deepEqual(slots(ko[key]), slots(en[key]), key);
  }
  const source = readFileSync(join(root, 'src/ui/export.js'), 'utf8');
  const used = new Set([...source.matchAll(/'(export\.[A-Za-z0-9.]+)'/g)].map((m) => m[1]));
  for (const kind of ['portrait', 'landscape']) for (const tail of ['', '.use', '.pixels']) used.add(`export.size.${kind}${tail}`);
  for (const ext of ['mp4', 'webm']) used.add(`export.meta.${ext}`);
  const missing = [...used].filter((key) => !(key in en)), unused = Object.keys(en).filter((key) => !used.has(key));
  assert.deepEqual(missing, [], '패널이 쓰는데 없는 키');
  assert.deepEqual(unused, [], '아무도 쓰지 않는 키');
  // 화면에 적는 픽셀 수는 실제 영상 크기와 같아야 한다
  assert.equal(en['export.size.portrait.pixels'], `${VIDEO_SIZES['9:16'].w} × ${VIDEO_SIZES['9:16'].h}`);
  assert.equal(en['export.size.landscape.pixels'], `${VIDEO_SIZES['16:9'].w} × ${VIDEO_SIZES['16:9'].h}`);
  assert.equal(ko['export.size.portrait.pixels'], en['export.size.portrait.pixels']);
  assert.equal(ko['export.size.landscape.pixels'], en['export.size.landscape.pixels']);
});

test('고지: THIRD_PARTY_NOTICES.txt 가 번들에 들어가는 것들의 라이선스 전문을 담는다', () => {
  const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
  const version = (name) => JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
  const flat = (s) => s.replace(/\s+/g, ' ').trim();
  for (const name of ['three', 'mp4-muxer']) {
    assert.ok(notices.includes(`${name} ${version(name)}`), `${name} 의 설치된 판(${version(name)})이 적혀 있다`);
    assert.ok(flat(notices).includes(flat(readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8'))), `${name} 의 LICENSE 전문`);
  }
  assert.match(notices, /Natural Earth/);
  assert.match(notices, /public domain/i);
  assert.ok(!/[^\x00-\x7f]/.test(notices.replace(/©/g, '')), 'ASCII 로만 쓴다 (© 제외): 어디서 열어도 깨지지 않는다');
  // 빌드가 이 글을 HTML 주석으로 싣는다: 주석을 끝내는 문자열과 주소(https://…)가 없어야 한다
  assert.ok(!/--|<!|https?:\/\//.test(notices));
});

test('고지: 번들에 들어가는 바깥 것은 고지에 적힌 것뿐이다 (다른 패키지나 글꼴이 들어오면 고지를 먼저 고친다)', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const files = walk(join(root, 'src'));
  // 소스가 불러오는 바깥 패키지: 줄 끝의 from '…' 과 import('…') 가운데 상대 경로가 아닌 것 (생성 파일은 문구가 들어 있어 뺀다)
  const packages = new Set();
  for (const file of files.filter((f) => f.endsWith('.js') && !f.endsWith('.gen.js'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:\bfrom\s*['"]([^'"]+)['"];?\s*$|\bimport\s*\(?\s*['"]([^'"]+)['"])/gm)) {
      const name = m[1] ?? m[2];
      if (!name.startsWith('.') && !name.startsWith('/')) packages.add(name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/'));
    }
  }
  assert.deepEqual([...packages].sort(), ['mp4-muxer', 'three'], 'THIRD_PARTY_NOTICES.txt 에 없는 패키지가 번들에 들어간다');
  // 글꼴 파일을 싣지 않는다 ("no fonts" 라고 적었다)
  for (const file of files.filter((f) => f.endsWith('.css'))) assert.ok(!/@font-face/i.test(readFileSync(file, 'utf8')), `${file}: 글꼴을 싣는다`);
});
