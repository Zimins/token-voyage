// 영상 내보내기를 실제 브라우저에서 끝까지 해 보는 점검. 오래 걸리고 ffmpeg 이 있어야 해서 pnpm check 에는 넣지 않는다: 손으로 돌린다.
// 사용법: node tools/export.e2e.mjs [--dir out] [--save out/export] [--only ui,card,cancel,restore,context,fallback,blocked,fixtures,ko,edges] [--ffmpeg /opt/homebrew/bin]
//   먼저 fixture 를 빌드해 둔다 (pnpm fixtures). 만든 영상 · 뽑은 프레임 · 화면 사진 · report.json 은 --save 폴더에 남는다.
//   영상은 ffprobe 로 확인한다(코덱 · 크기 · 프레임 수 · 길이 · fast start · 빈 프레임 없음). 뽑은 프레임(*-f*.png)은 사람이 열어 본다.
// 항목: ui(서랍을 눌러 두 모양을 만들고 내려받기) · card(요약 카드가 있을 때의 끝 장면) · cancel(절반에서 취소 → 다시 만들기)
//       restore(탐색 · 데이터 · 재생 중 · 고정 화면에서 시작해도 그대로 돌아오는지) · context(도중에 WebGL 컨텍스트를 잃었다 되찾기)
//       fallback(MediaRecorder 실시간 길) · blocked(인코더가 없을 때 · WebGL 이 없을 때의 안내) · fixtures(tiny · huge) · ko(한국어, 휴대폰 화면)
//       edges(빈 데이터 · 빈 기간의 안내, 만든 뒤 스토리가 바뀌었을 때의 안내, 320px · 가로로 누운 휴대폰 · 오른쪽에서 쓰는 언어의 배치)
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPU_ARGS, NO_WEBGL_ARGS, watch } from './browser.mjs';
import { mp4Layout } from '../src/export/mp4.js';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dir = opt('--dir', 'out'), save = resolve(opt('--save', 'out/export')), bin = opt('--ffmpeg', '/opt/homebrew/bin');
const only = opt('--only')?.split(',') ?? null;
const want = (name) => !only || only.includes(name);
mkdirSync(save, { recursive: true });
const html = (name) => `file://${resolve(join(dir, `${name}.html`))}`;
const FPS = 30, SIZES = { '9:16': [1080, 1920], '16:9': [1920, 1080] }, KIND = { '9:16': 'portrait', '16:9': 'landscape' };
const tag = (size) => size.replace(':', 'x');

const results = [], report = { runs: {}, checks: [] };
const check = (name, ok, detail = '') => { results.push(ok); report.checks.push({ name, ok, detail: String(detail) }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? ` — ${detail}` : ''}`); };

let gpu = null, soft = null;
const browserFor = async (noWebgl) => (noWebgl ? (soft ??= await chromium.launch({ channel: 'chrome', headless: true, args: NO_WEBGL_ARGS })) : (gpu ??= await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS })));
async function open(name, hash = '', { size = [1440, 900], dpr = 1, locale = 'en-US', noWebgl = false, init = null, reducedMotion = 'no-preference' } = {}) {
  const browser = await browserFor(noWebgl);
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: dpr, locale, timezoneId: 'Asia/Seoul', reducedMotion, acceptDownloads: true });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const problems = watch(page);
  await page.goto(`${html(name)}#${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
  return { page, context, problems };
}
const shot = (page, name) => page.screenshot({ path: join(save, `${name}.png`) });

// 화면 상태: 내보내기 앞뒤로 같아야 하는 것들
const snapshot = (page) => page.evaluate(() => {
  const { app } = window.__voyage, e = app.engine, [gl, overlay] = document.querySelectorAll('#stage canvas');
  return { mode: app.settings.get('mode'), attr: document.documentElement.dataset.mode, scene: e.sceneMode, log: +e.view.log.toFixed(4), time: +app.director.time.toFixed(3), slide: app.director.timeline.slides[app.director.index]?.id,
    playing: app.director.playing, running: e.running, canvas: [gl.width, gl.height, overlay.width, overlay.height].join('x'), fixed: Boolean(e.fixedSize), panel: app.ui.panelOpen(),
    live: document.getElementById('live').getAttribute('aria-live'), curtain: document.querySelectorAll('.export__curtain').length, yaw: +e.rig.user.yaw.toFixed(3), safeTop: e.labels.safe.top };
});
const same = (a, b, keys) => keys.filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]} → ${b[k]}`);
const STABLE = ['mode', 'attr', 'scene', 'log', 'slide', 'playing', 'running', 'canvas', 'fixed', 'panel', 'live', 'curtain', 'yaw', 'safeTop'];

// 페이지에서 내보내기를 돌리고(app.exporter), 결과를 진짜 내려받기로 받아 파일로 남긴다.
async function exportViaApi(page, name, options, { before = '', during = '' } = {}) {
  const started = Date.now();
  const [download, meta] = await Promise.all([
    page.waitForEvent('download', { timeout: 240000 }),
    page.evaluate(async ({ options, before, during, name }) => {
      const { app } = window.__voyage;
      const extra = before ? new Function('app', before)(app) ?? {} : {};
      const hook = during ? new Function('app', 'fraction', 'info', during) : null;
      const out = await app.exporter.recordStory({ ...options, ...extra, onProgress: (f, info) => hook?.(app, f, info) });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out.blob); a.download = `${name}.${out.extension}`;
      document.body.append(a); a.click(); a.remove();
      const { blob, layout, ...rest } = out;
      return { ...rest, layout: `${layout.w}x${layout.h}@${layout.dpr}`, bytes: blob.size, type: blob.type };
    }, { options, before, during, name }),
  ]);
  const file = join(save, `${name}.${meta.extension}`);
  await download.saveAs(file);
  return { ...meta, file, wallMs: Date.now() - started };
}

// ── ffprobe · ffmpeg
const ff = (tool, argv) => execFileSync(join(bin, tool), argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
function probe(file) {
  const p = JSON.parse(ff('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries',
    'stream=codec_name,profile,level,width,height,pix_fmt,avg_frame_rate,nb_read_frames,duration,bit_rate,has_b_frames,color_range,color_space,color_transfer,color_primaries:stream_tags=creation_time:format=format_name,duration,size,bit_rate:format_tags=creation_time', '-show_streams', '-of', 'json', file]));
  const s = p.streams[0], audio = JSON.parse(ff('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'json', file])).streams.length;
  const pts = ff('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time,key_frame', '-of', 'csv=p=0', file]).trim().split('\n').map((l) => l.split(','));
  const times = pts.map((r) => parseFloat(r[1])), deltas = times.slice(1).map((t, i) => t - times[i]);
  const out = { codec: s.codec_name, profile: s.profile, level: s.level, width: s.width, height: s.height, pixFmt: s.pix_fmt, rate: s.avg_frame_rate, frames: Number(s.nb_read_frames),
    duration: Number(p.format.duration), streamDuration: Number(s.duration), bytes: Number(p.format.size), mbit: +(Number(p.format.bit_rate) / 1e6).toFixed(2), bFrames: s.has_b_frames, audioTracks: audio,
    color: [s.color_range, s.color_space, s.color_transfer, s.color_primaries].join('/'), container: p.format.format_name, creationTime: p.format.tags?.creation_time ?? s.tags?.creation_time ?? null,
    firstPts: times[0], deltaMin: +Math.min(...deltas).toFixed(5), deltaMax: +Math.max(...deltas).toFixed(5), keyFrames: pts.filter((r) => r[0] === '1').length };
  if (/mp4|mov/.test(out.container)) Object.assign(out, mp4Layout(new Uint8Array(readFileSync(file))));
  return out;
}
// 프레임마다 가장 밝은 값(YMAX)과 평균(YAVG): 빈 프레임(검은 화면)은 YMAX 가 16 근처다.
function brightness(file) {
  const rows = ff('ffprobe', ['-v', 'error', '-f', 'lavfi', '-i', `movie='${file.replace(/[\\':]/g, '\\$&')}',signalstats`, '-show_entries', 'frame_tags=lavfi.signalstats.YMAX,lavfi.signalstats.YAVG', '-of', 'csv=p=0']).trim().split('\n').map((l) => l.split(',').map(Number));
  const maxes = rows.map((r) => Math.max(r[0], r[1])), dark = maxes.map((v, i) => (v < 100 ? i : -1)).filter((i) => i >= 0);
  return { frames: rows.length, darkest: Math.min(...maxes), dark };
}
// 서로 다른 프레임의 수: 프레임마다 장면이 실제로 새로 그려졌는지 본다 (같은 그림이 되풀이되면 줄어든다).
function distinct(file) {
  const sums = ff('ffmpeg', ['-v', 'error', '-i', file, '-f', 'framemd5', '-']).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
  return new Set(sums).size;
}
function grab(file, index, name) {
  const out = join(save, `${name}-f${String(index).padStart(4, '0')}.png`);
  ff('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', `select=eq(n\\,${index})`, '-frames:v', '1', out]);
  return out;
}
// 만든 파일 하나를 확인한다: 첫 · 가운데 · 끝 프레임도 뽑아 둔다.
function verify(name, run, size, { mp4 = true, frames = null, exact = true } = {}) {
  const [w, h] = SIZES[size], p = probe(run.file), expect = frames ?? run.frames;
  const light = brightness(run.file), unique = distinct(run.file);
  const stills = [0, Math.floor(p.frames * 0.55), p.frames - 1].map((i) => grab(run.file, i, name));
  report.runs[name] = { ...run, probe: p, brightness: light, distinctFrames: unique, stills };
  const line = `${p.codec}${p.profile ? ` ${p.profile}` : ''} ${p.width}x${p.height} ${p.pixFmt} · ${p.frames} frames · ${p.duration.toFixed(3)} s · ${(p.bytes / 1e6).toFixed(1)} MB · ${p.mbit} Mbit/s · ${p.container.split(',')[0]} · ${run.path} · drawn at ${run.layout} · ${(run.wallMs / 1000).toFixed(1)} s to make`;
  check(`${name}: size and codec`, p.width === w && p.height === h && (mp4 ? p.codec === 'h264' && (exact ? p.pixFmt === 'yuv420p' : /^yuvj?420p$/.test(p.pixFmt)) : true), line);
  if (exact) {
    check(`${name}: frame count and duration`, p.frames === expect && Math.abs(p.duration - expect / FPS) < 0.002 && p.rate === '30/1', `${p.frames}/${expect} frames · ${p.duration} s (want ${(expect / FPS).toFixed(3)}) · ${p.rate} fps`);
    check(`${name}: constant frame spacing, no B-frames`, Math.abs(p.deltaMin - 1 / FPS) < 0.0005 && Math.abs(p.deltaMax - 1 / FPS) < 0.0005 && p.bFrames === 0 && p.firstPts === 0, `Δ ${p.deltaMin}…${p.deltaMax} s · first pts ${p.firstPts} · key frames ${p.keyFrames}`);
    check(`${name}: fast start, no audio, no creation time`, p.fastStart && !p.fragmented && p.audioTracks === 0 && !p.creationTime, `${p.order?.join(' ')} · audio tracks ${p.audioTracks} · creation_time ${p.creationTime ?? 'none'}`);
  } else {
    check(`${name}: about the right length`, Math.abs(p.duration - expect / FPS) < 0.6 && p.frames > expect * 0.8, `${p.frames} frames (story has ${expect}) · ${p.duration.toFixed(2)} s (want about ${(expect / FPS).toFixed(2)}) · Δ ${p.deltaMin}…${p.deltaMax}`);
  }
  check(`${name}: no blank frame`, light.dark.length === 0, light.dark.length ? `dark frames: ${light.dark.slice(0, 12).join(',')}` : `darkest frame still has a pixel at luma ${light.darkest}`);
  // 요약 카드가 화면을 다 덮는 끝부분(머무는 2초)은 같은 그림이어도 된다
  check(`${name}: every frame was drawn anew`, unique >= p.frames - 62, `${unique} distinct pictures in ${p.frames} frames`);
  return p;
}
// blob: 요청의 "실패"는 봐준다: 내려받기(탐색이 중단된 것으로 보고된다)와 재생기를 치울 때 끊긴 읽기다. 네트워크가 아니다.
// 만든 영상이 재생기에서 정말 열리는지는 viaUi 가 따로 확인한다.
const clean = (name, problems, allow = []) => {
  const rest = problems.filter((p) => !allow.some((re) => re.test(p)) && !/^\[requestfailed\] blob:/.test(p));
  check(`${name}: console clean, no network`, rest.length === 0, rest.slice(0, 3).join(' | '));
};

// 시험용 요약 카드: 실제 카드(ui/share.js)가 아직 자리 표시일 때 끝 장면을 보려고 쓴다.
const FAKE_CARD = `return { card: (app, { size }) => {
  const c = document.createElement('canvas'); c.width = 1080; c.height = size === '9:16' ? 1920 : 1350;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, '#0b1220'); g.addColorStop(1, '#05060a'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = '#35c9ff'; x.lineWidth = 6; x.strokeRect(40, 40, c.width - 80, c.height - 80);
  x.textAlign = 'center'; x.fillStyle = '#ffd36a'; x.font = '700 54px system-ui'; x.fillText('TEST SUMMARY CARD ' + size, 540, 200);
  x.fillStyle = '#fff'; x.font = '700 150px system-ui'; x.fillText(app.fmt.compact(app.model.totals.total), 540, c.height / 2);
  x.fillStyle = '#aab4c4'; x.font = '500 44px system-ui'; x.fillText(app.fmt.distance(app.journey.reach.m, { long: true }), 540, c.height / 2 + 110);
  x.font = '400 30px system-ui'; x.fillText('small text 30px · 가나다라마바사 · 0123456789', 540, c.height - 140);
  return c;
} };`;

// ── ui: 서랍을 눌러 가며 만든다
async function viaUi(page, size, name, { shots = true } = {}) {
  const kind = KIND[size];
  const fresh = !(await page.$('.panel[data-panel="export"]'));
  if (fresh) await page.click('.shell__tool[data-panel="export"]');
  await page.waitForSelector(`.export [data-key="size-${kind}"]`);
  if (fresh) check(`${name}: portrait is chosen when the drawer first opens`, await page.$eval('.export [data-key="size-portrait"]', (n) => n.checked));
  await page.click(`.export__size:has([data-key="size-${kind}"])`);
  await page.waitForTimeout(400); // 어느 길로 내보낼지 알아본 답이 온 뒤의 화면
  if (shots) await shot(page, `${name}-1-form`);
  const frames = await page.evaluate((size) => window.__voyage.app.exporter.exportPlan({ size }).frames, size);
  const started = Date.now();
  await page.click('.export [data-key="start"]');
  if (shots) {
    await page.waitForFunction(() => Number(document.querySelector('.export__bar')?.getAttribute('aria-valuenow') ?? 0) >= 45 || document.querySelector('.export [data-key="download"]'), null, { timeout: 240000 });
    await shot(page, `${name}-2-working`);
  }
  await page.waitForSelector('.export [data-key="download"]', { timeout: 240000 });
  const wallMs = Date.now() - started;
  const restored = await snapshot(page);
  // 결과 화면의 재생기가 만든 영상을 실제로 연다
  const player = await page.evaluate(async () => {
    const v = document.querySelector('.export__video');
    for (let i = 0; i < 50 && v.readyState < 1; i++) await new Promise((r) => setTimeout(r, 100));
    return { ready: v.readyState, width: v.videoWidth, height: v.videoHeight, duration: v.duration, error: v.error?.message ?? null };
  });
  await page.waitForTimeout(1200);
  if (shots) await shot(page, `${name}-3-done`);
  const focus = await page.evaluate(() => document.activeElement?.dataset?.key ?? null);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('.export [data-key="download"]')]);
  const file = join(save, `${name}.${download.suggestedFilename().split('.').pop()}`);
  await download.saveAs(file);
  const meta = await page.evaluate(() => [...document.querySelectorAll('.export__meta-item')].map((n) => n.textContent).join(' · '));
  return { file, wallMs, frames, restored, player, suggested: download.suggestedFilename(), focus, meta, path: 'webcodecs', layout: size === '9:16' ? '540x960@2' : '1280x720@1.5' };
}

if (want('ui')) {
  for (const size of ['9:16', '16:9']) {
    const name = `e2e-ui-${tag(size)}`;
    const { page, context, problems } = await open('medium');
    await page.waitForTimeout(1200); // 스토리가 재생 중인 상태에서 시작한다
    const expected = await page.evaluate((size) => window.__voyage.app.exporter.exportPlan({ size }), size);
    const before = await snapshot(page);
    const run = await viaUi(page, size, name);
    const after = run.restored; // 다 만든 바로 그때의 화면 (스토리는 그 뒤로 다시 흐른다)
    const p = verify(name, run, size, { frames: expected.frames });
    const diff = same(before, { ...after, panel: before.panel }, STABLE);
    check(`${name}: page restored (drawer still open, story playing again)`, diff.length === 0 && after.panel === 'export' && after.time >= before.time && after.time - before.time < 2.5, diff.join(' · ') || `${after.canvas} · ${after.mode}/${after.slide} · playing=${after.playing} · time ${before.time} → ${after.time}`);
    const [w, h] = SIZES[size];
    check(`${name}: the result plays in the drawer's video element`, run.player.ready >= 1 && run.player.width === w && run.player.height === h && Math.abs(run.player.duration - expected.duration) < 0.05 && !run.player.error, JSON.stringify(run.player));
    check(`${name}: download name, focus, facts line`, run.suggested === `token-voyage-${tag(size)}.mp4` && run.focus === 'download', `${run.suggested} · focus=${run.focus} · "${run.meta}"`);
    // 화면에는 "최대 약 …"으로 적는다: 어림보다 조금 넘는 것까지는 그 말 안이다
    check(`${name}: the real size stays within the "up to about" estimate`, p.bytes <= expected.bytes * 1.05, `estimate ${(expected.bytes / 1e6).toFixed(1)} MB · real ${(p.bytes / 1e6).toFixed(1)} MB`);
    clean(name, problems);
    await context.close();
  }
}

if (want('card')) {
  for (const size of ['9:16', '16:9']) {
    const name = `e2e-card-${tag(size)}`;
    const { page, context, problems } = await open('medium', 'mode=story');
    const run = await exportViaApi(page, name, { size }, { before: FAKE_CARD });
    const p = verify(name, run, size);
    grab(run.file, p.frames - 70, `${name}-dissolve`); // 카드로 넘어가는 중간
    check(`${name}: ends on the card`, run.card === true, `card=${run.card}`);
    clean(name, problems);
    await context.close();
  }
}

if (want('cancel')) {
  const name = 'e2e-after-cancel-16x9';
  const { page, context, problems } = await open('medium', 'mode=story&slide=total');
  const before = await snapshot(page);
  await page.click('.shell__tool[data-panel="export"]');
  await page.click('.export__size:has([data-key="size-landscape"])');
  await page.click('.export [data-key="start"]');
  await page.waitForFunction(() => Number(document.querySelector('.export__bar')?.getAttribute('aria-valuenow') ?? 0) >= 50, null, { timeout: 120000 });
  const mid = await snapshot(page);
  await page.click('.export [data-key="cancel"]');
  await page.waitForSelector('.export [data-key="start"]', { timeout: 15000 });
  await page.waitForTimeout(300);
  const after = await snapshot(page);
  const ui = await page.evaluate(() => ({ focus: document.activeElement?.dataset?.key ?? null, live: document.getElementById('live').textContent, error: Boolean(document.querySelector('.export__error')) }));
  const diff = same(before, { ...after, panel: before.panel }, [...STABLE, 'time']);
  check('cancel half-way: export stops, page restored', diff.length === 0 && mid.fixed && mid.canvas === '1920x1080x1920x1080' && mid.curtain === 1 && mid.live === 'off', diff.join(' · ') || `while exporting: canvas ${mid.canvas}, aria-live ${mid.live} → after: canvas ${after.canvas}, slide ${after.slide}, time ${after.time}`);
  check('cancel half-way: said so, no error shown, focus back on the start button', ui.focus === 'start' && !ui.error && ui.live.length > 0, `focus=${ui.focus} · live="${ui.live}"`);
  const run = await viaUi(page, '16:9', name, { shots: false });
  verify(name, run, '16:9');
  // Esc 로 서랍을 닫아도 취소된다
  await page.click('.export [data-key="again"]');
  await page.click('.export [data-key="start"]');
  await page.waitForFunction(() => Number(document.querySelector('.export__bar')?.getAttribute('aria-valuenow') ?? 0) >= 20, null, { timeout: 120000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const closed = await snapshot(page);
  const diff2 = same(before, closed, [...STABLE, 'time']);
  check('closing the drawer with Escape cancels and restores', diff2.length === 0, diff2.join(' · ') || `panel=${closed.panel} canvas ${closed.canvas}`);
  clean('cancel', problems);
  await context.close();
}

if (want('restore')) {
  // 시작 상태를 여러 가지로: 각각 30프레임쯤에서 취소한다(되돌리는 코드는 끝까지 간 경우와 같다)
  const cases = {
    'explore with an orbit': { hash: 'mode=explore&log=7.3', prepare: 'app.engine.rig.orbit(0.4, 0.1); app.engine.renderFrame();' },
    'data panel over explore': { hash: 'mode=explore&log=5.1', prepare: "app.settings.set('mode', 'data');" },
    'passport panel over story': { hash: 'mode=story&slide=zoom', prepare: "app.settings.set('mode', 'passport');" },
    'story playing': { hash: 'mode=story', prepare: '' },
    'frozen page': { hash: 'mode=story&slide=zoom&freeze=1', prepare: '' },
  };
  for (const [label, c] of Object.entries(cases)) {
    const { page, context, problems } = await open('medium', c.hash);
    await page.waitForTimeout(600);
    if (c.prepare) await page.evaluate((code) => new Function('app', code)(window.__voyage.app), c.prepare);
    await page.waitForTimeout(300);
    const before = await snapshot(page);
    const r = await page.evaluate(async () => {
      const { app } = window.__voyage, control = new AbortController(), seen = {};
      try {
        await app.exporter.recordStory({ size: '9:16', signal: control.signal, onProgress: (f, info) => { if (info.frame === 20) Object.assign(seen, { mode: app.settings.get('mode'), scene: app.engine.sceneMode, canvas: `${app.dom.gl.width}x${app.dom.gl.height}`, slide: app.engine.frame.story?.id }); if (info.frame >= 30) control.abort(); } });
        return { seen, error: null };
      } catch (e) { return { seen, error: e.name }; }
    });
    await page.waitForTimeout(300);
    const after = await snapshot(page);
    const keys = label === 'story playing' ? STABLE : [...STABLE, 'time'];
    const diff = same(before, after, keys);
    const moved = label === 'story playing' ? after.time >= before.time && after.time - before.time < 1.5 : true;
    check(`restore from "${label}"`, r.error === 'AbortError' && r.seen.mode === 'story' && r.seen.scene === 'story' && r.seen.canvas === '1080x1920' && diff.length === 0 && moved, diff.join(' · ') || `during: ${r.seen.mode}/${r.seen.slide} ${r.seen.canvas} → after: ${after.mode} (scene ${after.scene}) log ${after.log} time ${after.time} playing=${after.playing} running=${after.running} canvas ${after.canvas}`);
    if (label === 'data panel over explore') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      const closed = await snapshot(page);
      check('restore: closing the data panel still returns to explore', closed.mode === 'explore' && closed.log === before.log, `mode=${closed.mode} log=${closed.log}`);
    }
    clean(`restore "${label}"`, problems);
    await context.close();
  }
  // 한 번에 하나만
  const { page, context } = await open('medium', 'mode=story');
  const busy = await page.evaluate(async () => {
    const { app } = window.__voyage, control = new AbortController();
    const first = app.exporter.recordStory({ size: '16:9', signal: control.signal, onProgress: (f, info) => { if (info.frame >= 40) control.abort(); } }).catch((e) => e.name);
    const second = await app.exporter.recordStory({ size: '16:9' }).catch((e) => e.code);
    return { second, first: await first };
  });
  check('a second export while one runs is refused', busy.second === 'busy' && busy.first === 'AbortError', JSON.stringify(busy));
  await context.close();
  // 도중에 모드나 언어가 바뀌면 그만둔다 (화면 크기 · 루프는 되돌린다)
  for (const [label, change] of [['mode', "app.settings.set('mode', 'explore', { persist: false })"], ['language', "app.settings.set('lang', 'ko', { persist: false })"]]) {
    const page2 = await open('medium', 'mode=story&slide=total');
    const r = await page2.page.evaluate(async (change) => {
      const { app } = window.__voyage; let done = false;
      const code = await app.exporter.recordStory({ size: '16:9', onProgress: (f, info) => { if (info.frame >= 30 && !done) { done = true; new Function('app', change)(app); } } }).then(() => 'finished', (e) => e.code ?? e.name);
      await new Promise((r) => setTimeout(r, 200));
      return { code, mode: app.settings.get('mode'), lang: app.lang.code, canvas: `${app.dom.gl.width}x${app.dom.gl.height}`, fixed: Boolean(app.engine.fixedSize), running: app.engine.running };
    }, change);
    check(`changing the ${label} mid-export stops it with a clear error`, r.code === 'changed' && r.canvas === '1440x900' && !r.fixed && r.running, JSON.stringify(r));
    await page2.context.close();
  }
}

if (want('context')) {
  const name = 'e2e-context-loss-16x9';
  const { page, context, problems } = await open('medium', 'mode=story');
  const run = await exportViaApi(page, name, { size: '16:9' }, {
    before: 'window.__loss = { at: null, back: null, events: [] }; app.bus.on("context", (x) => window.__loss.events.push(x.lost ? "lost" : "restored"));',
    during: 'if (info.frame === 200 && window.__loss.at == null) { window.__loss.at = info.frame; const ext = app.engine.renderer.getContext().getExtension("WEBGL_lose_context"); ext.loseContext(); setTimeout(() => ext.restoreContext(), 600); }',
  });
  const loss = await page.evaluate(() => window.__loss);
  check('context lost at frame 200 and restored during the export', loss.events.join() === 'lost,restored', loss.events.join('→'));
  verify(name, run, '16:9');
  for (const i of [199, 200, 201, 230]) grab(run.file, i, name);
  clean(name, problems, [/WebGL: CONTEXT_LOST|THREE\.WebGLRenderer: Context (Lost|Restored)/]);
  await context.close();
}

if (want('fallback')) {
  const name = 'e2e-fallback-16x9';
  const { page, context, problems } = await open('medium', 'mode=story');
  const plan = await page.evaluate(() => window.__voyage.app.exporter.exportPlan({ size: '16:9' }));
  const run = await exportViaApi(page, name, { size: '16:9', forcePath: 'mediarecorder' });
  verify(name, run, '16:9', { mp4: /mp4/.test(run.mimeType), frames: plan.frames, exact: false });
  check(`${name}: real-time path was used`, run.path === 'mediarecorder' && Math.abs(run.wallMs / 1000 - plan.duration) < 6, `${run.mimeType} · took ${(run.wallMs / 1000).toFixed(1)} s for a ${plan.duration.toFixed(1)} s video · rendered ${run.frames}/${plan.frames} · ${run.warnings.join(' | ')}`);
  clean(name, problems);
  await context.close();
  // WebCodecs 가 없는 브라우저: 서랍이 실시간 녹화라고 알린다
  const auto = await open('medium', 'mode=story&slide=zoom&freeze=1&panel=export', { init: 'delete window.VideoEncoder;' });
  await auto.page.waitForSelector('.export__note:not(.export__privacy)', { timeout: 10000 }).catch(() => {});
  const support = await auto.page.evaluate(() => window.__voyage.app.exporter.isSupported({ size: '16:9' }));
  await shot(auto.page, 'e2e-form-realtime');
  const notes = await auto.page.evaluate(() => [...document.querySelectorAll('.export__note:not(.export__privacy)')].map((n) => n.textContent));
  check('no WebCodecs: falls back to MediaRecorder and says so', support.supported && support.path === 'mediarecorder' && support.realtime && notes.length >= 1, `${support.mimeType} · ${support.reason} · notes: ${notes.length}`);
  clean('fallback form', auto.problems);
  await auto.context.close();
}

if (want('blocked')) {
  const none = await open('medium', 'mode=story&slide=zoom&freeze=1&panel=export', { init: 'delete window.VideoEncoder; delete window.MediaRecorder;' });
  await none.page.waitForTimeout(300);
  await shot(none.page, 'e2e-blocked-no-encoder');
  const a = await none.page.evaluate(async () => ({ text: document.querySelector('.export__blocked')?.textContent ?? '', start: Boolean(document.querySelector('.export [data-key="start"]')), error: await window.__voyage.app.exporter.recordStory({ size: '16:9' }).catch((e) => e.code) }));
  check('no encoder at all: plain message, no start button, export rejects', a.text.length > 40 && !a.start && a.error === 'unsupported', `"${a.text.slice(0, 70)}…" · reject code ${a.error}`);
  clean('blocked (no encoder)', none.problems);
  await none.context.close();
  const flat = await open('medium', 'panel=export', { noWebgl: true });
  await flat.page.waitForTimeout(300);
  await shot(flat.page, 'e2e-blocked-no-webgl');
  const b = await flat.page.evaluate(async () => ({ text: document.querySelector('.export__blocked')?.textContent ?? '', start: Boolean(document.querySelector('.export [data-key="start"]')), error: await window.__voyage.app.exporter.recordStory({ size: '16:9' }).catch((e) => e.code) }));
  check('no WebGL: plain message, export rejects', b.text.length > 40 && !b.start && b.error === 'no-webgl', `"${b.text.slice(0, 70)}…" · reject code ${b.error}`);
  clean('blocked (no WebGL)', flat.problems);
  await flat.context.close();
}

if (want('fixtures')) {
  for (const fixture of ['tiny', 'huge']) {
    for (const size of ['9:16', '16:9']) {
      const name = `e2e-${fixture}-${tag(size)}`;
      const { page, context, problems } = await open(fixture, 'mode=story');
      const run = await exportViaApi(page, name, { size });
      verify(name, run, size);
      clean(name, problems);
      await context.close();
    }
  }
}

if (want('ko')) {
  // 한국어 · 휴대폰 화면에서 서랍으로 세로 영상을 만든다
  const name = 'e2e-ko-phone-9x16';
  const { page, context, problems } = await open('medium', 'lang=ko', { size: [390, 844], dpr: 2, locale: 'ko-KR' });
  await page.waitForTimeout(800);
  const run = await viaUi(page, '9:16', name);
  verify(name, run, '9:16');
  clean(name, problems);
  await context.close();
  // 움직임 줄이기: 미리보기를 숨기고, 영상은 컷으로 넘어간다
  const rm = await open('medium', 'lang=ko&mode=story', { size: [1440, 900], locale: 'ko-KR', reducedMotion: 'reduce' });
  await rm.page.click('.shell__tool[data-panel="export"]');
  await rm.page.waitForTimeout(500);
  await shot(rm.page, 'e2e-ko-reduced-motion-form');
  const hidden = await rm.page.evaluate(async () => {
    document.querySelector('.export [data-key="start"]').click();
    await new Promise((r) => setTimeout(r, 700));
    const canvas = document.querySelector('.export__preview');
    const out = { preview: canvas ? getComputedStyle(canvas).visibility : 'missing', note: [...document.querySelectorAll('.export__note')].length };
    document.querySelector('.export [data-key="cancel"]')?.click();
    return out;
  });
  check('reduced motion: the live preview is hidden', hidden.preview === 'hidden', `preview visibility: ${hidden.preview}`);
  clean('reduced motion', rm.problems);
  await rm.context.close();
}

if (want('edges')) {
  // 서랍을 열어 영상을 하나 만든다. midway 는 만드는 도중(60% 쯤)에 페이지에서 재 볼 것.
  const make = async (page, midway = null) => {
    await page.click('.shell__tool[data-panel="export"]');
    await page.waitForSelector('.export [data-key="start"]');
    await page.click('.export [data-key="start"]');
    let mid = null;
    if (midway) {
      await page.waitForFunction(() => Number(document.querySelector('.export__bar')?.getAttribute('aria-valuenow') ?? 0) >= 60 || document.querySelector('.export [data-key="download"]'), null, { timeout: 240000 });
      mid = await page.evaluate(midway);
    }
    await page.waitForSelector('.export [data-key="download"]', { timeout: 240000 });
    await page.waitForTimeout(400);
    return mid;
  };
  // 미리보기와 서랍이 차지한 자리
  const rects = () => {
    const box = (n) => { const r = n?.getBoundingClientRect(); return r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null; };
    return { preview: box(document.querySelector('.export__preview')), panel: box(document.querySelector('.panel[data-panel="export"]')) };
  };
  const apart = (m) => Boolean(m?.preview && m.panel) && (m.preview.right <= m.panel.x || m.preview.x >= m.panel.right || m.preview.y >= m.panel.bottom);

  // 빈 데이터 · 빈 기간: 합성 payload 를 --save 폴더에 만들어 빌드한다 (프로젝트 안에는 아무것도 두지 않는다)
  const row = (i) => [{ m: 'test-model', i, o: 0, w: 0, r: 0, c: 0 }];
  const payloads = { 'e2e-empty': { today: '2026-12-23', days: {} }, 'e2e-empty-year': { today: '2026-12-23', days: { '2025-03-01': { 'test-agent': row(0) }, '2026-12-22': { 'test-agent': row(1200) } } } };
  for (const [name, payload] of Object.entries(payloads)) {
    writeFileSync(join(save, `${name}.json`), JSON.stringify(payload));
    execFileSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url)), '--quiet', '--data', join(save, `${name}.json`), '--out', join(save, `${name}.html`)], { stdio: 'inherit' });
  }
  const openSaved = async (name, hash) => {
    const context = await (await browserFor(false)).newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', timezoneId: 'Asia/Seoul' });
    const page = await context.newPage(), problems = watch(page);
    await page.goto(`file://${join(save, `${name}.html`)}#${hash}`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 });
    await page.waitForTimeout(300);
    return { page, context, problems };
  };
  const drawer = () => ({ text: document.querySelector('.export__blocked')?.textContent ?? '', start: Boolean(document.querySelector('.export [data-key="start"]')), sizes: document.querySelectorAll('.export__size').length });
  const empty = await openSaved('e2e-empty', 'panel=export');
  await shot(empty.page, 'e2e-edges-empty');
  const e1 = await empty.page.evaluate(drawer), allText = await empty.page.evaluate(() => window.__voyage.app.t('export.noData.all'));
  check('empty report: says there is no usage at all, offers no other period and no start button', e1.text === allText && !/Settings/.test(e1.text) && !e1.start && e1.sizes === 0, `"${e1.text}"`);
  clean('edges (empty report)', empty.problems);
  await empty.context.close();
  const year = await openSaved('e2e-empty-year', 'panel=export&period=2025');
  const e2 = await year.page.evaluate(drawer), yearText = await year.page.evaluate(() => window.__voyage.app.t('export.noData'));
  await year.page.evaluate(() => window.__voyage.app.settings.set('period', '2026'));
  await year.page.waitForTimeout(600);
  const e3 = await year.page.evaluate(() => ({ start: document.querySelector('.export [data-key="start"]')?.disabled === false, blocked: document.querySelectorAll('.export__blocked').length }));
  check('empty period: says to choose another period; choosing one brings the form back', e2.text === yearText && /Settings/.test(e2.text) && !e2.start && e3.start && e3.blocked === 0, `"${e2.text}" → start enabled: ${e3.start}`);
  clean('edges (empty period)', year.problems);
  await year.context.close();

  // 만든 뒤에 스토리가 바뀌면(단위 · 언어 · 기간) 남아 있는 영상이 예전 것임을 알린다. 되돌리면 안내도 사라진다.
  const stale = await open('medium', 'mode=story');
  await make(stale.page);
  const noteCount = () => document.querySelectorAll('.export__stale').length;
  const s0 = await stale.page.evaluate(noteCount);
  const unit = await stale.page.evaluate(() => { const s = window.__voyage.app.settings, was = s.get('distance'); s.set('distance', was === 'km' ? 'mi' : 'km'); return was; });
  await stale.page.waitForTimeout(300);
  const s1 = await stale.page.evaluate(noteCount);
  await shot(stale.page, 'e2e-edges-stale');
  await stale.page.evaluate((was) => window.__voyage.app.settings.set('distance', was), unit);
  await stale.page.waitForTimeout(300);
  const s2 = await stale.page.evaluate(noteCount);
  await stale.page.evaluate(() => window.__voyage.app.settings.set('lang', 'ko'));
  await stale.page.waitForTimeout(300);
  const s3 = await stale.page.evaluate(() => ({ notes: document.querySelectorAll('.export__stale').length, video: document.querySelectorAll('.export__video').length }));
  check('result after the story changed: a note says the video shows the earlier story', s0 === 0 && s1 === 1 && s2 === 0 && s3.notes === 1 && s3.video === 1, `fresh ${s0} · unit changed ${s1} · changed back ${s2} · language changed ${s3.notes}`);
  clean('edges (stale result)', stale.problems);
  await stale.context.close();

  // 320px: 단추의 낱말이 쪼개지지 않고, 결과 줄이 한 줄에 들어간다
  const small = await open('medium', 'mode=story', { size: [320, 568], dpr: 2 });
  const smallMid = await make(small.page, rects);
  await shot(small.page, 'e2e-edges-320-done');
  const sm = await small.page.evaluate(() => {
    const h = (sel) => Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? 0), line = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).lineHeight);
    return { download: h('.export [data-key="download"] span'), downloadLine: line('.export [data-key="download"] span'), meta: h('.export__meta'), metaLine: line('.export__meta'), overflow: document.querySelector('.export').scrollWidth > document.querySelector('.export').clientWidth };
  });
  check('320 px wide: button labels stay on one line, facts on one row, preview clear of the drawer', sm.download <= sm.downloadLine * 1.5 && sm.meta <= sm.metaLine * 1.5 && !sm.overflow && apart(smallMid), `download label ${sm.download}px tall · facts ${sm.meta}px tall · preview ${JSON.stringify(smallMid?.preview)}`);
  clean('edges (320 px)', small.problems);
  await small.context.close();

  // 가로로 누운 휴대폰: 미리보기가 서랍 옆에서 알아볼 만한 크기로 보인다
  const wide = await open('medium', 'mode=story', { size: [844, 390], dpr: 2 });
  const wideMid = await make(wide.page, rects);
  check('phone in landscape: the preview sits beside the drawer at a useful size', apart(wideMid) && wideMid.preview.w >= 240 && wideMid.preview.h >= 130, JSON.stringify(wideMid));
  clean('edges (landscape phone)', wide.problems);
  await wide.context.close();

  // 오른쪽에서 쓰는 언어: 결과 줄의 순서와 가운뎃점의 자리, 픽셀 수의 순서(가로 × 세로)
  const rtl = await open('medium', 'mode=story&lang=ar', { size: [390, 844], dpr: 2, locale: 'ar-EG' });
  const rtlMid = await make(rtl.page, rects);
  await shot(rtl.page, 'e2e-edges-rtl-done');
  const meta = await rtl.page.evaluate(() => [...document.querySelectorAll('.export__meta-item bdi')].map((n) => { const r = n.getBoundingClientRect(); return { text: n.textContent, left: Math.round(r.left), right: Math.round(r.right), dir: getComputedStyle(n).direction }; }));
  const ordered = meta.length === 4 && meta.every((m, i) => i === 0 || m.right <= meta[i - 1].left - 8);
  check('right-to-left: facts run right to left with a dot between each, pixels stay width × height', ordered && meta[1].text === '1080 × 1920' && meta[1].dir === 'ltr' && apart(rtlMid), meta.map((m) => `${m.text} [${m.left}–${m.right}]`).join(' · '));
  clean('edges (right-to-left)', rtl.problems);
  await rtl.context.close();
}

writeFileSync(join(save, 'report.json'), JSON.stringify(report, null, 2));
console.log(`${results.length}개 가운데 ${results.filter(Boolean).length}개 통과 · ${join(save, 'report.json')}`);
await Promise.race([Promise.all([gpu?.close(), soft?.close()]), new Promise((r) => setTimeout(r, 3000))]);
process.exit(results.every(Boolean) ? 0 : 1);
