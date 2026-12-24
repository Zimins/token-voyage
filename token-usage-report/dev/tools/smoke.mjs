// 움직이는 화면(고정 아님)을 실제로 조작해 보는 점검: 자동 재생, 탭, 휠·키보드 확대, 끌어서 둘러보기, 언어·단위·기간 바꾸기,
// 패널 열고 닫기와 포커스, 해시 바꾸기, 설정 저장. 하나라도 틀리면 종료 코드 1.
// 사용법: node tools/smoke.mjs [out/medium.html] [out/huge.html]   (먼저 fixture 로 빌드해 둔다)
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { GPU_ARGS, watch } from './browser.mjs';

const [medium = 'out/medium.html', huge = 'out/huge.html'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? ` (${detail})` : ''}`); };
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

async function open(context, file, hash = '') {
  const page = await context.newPage();
  const problems = watch(page);
  await page.goto(`file://${resolve(file)}${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  return { page, problems };
}
const state = (page) => page.evaluate(() => {
  const { app } = window.__voyage;
  return { mode: app.settings.get('mode'), log: app.engine.view.log, playing: app.director.playing, time: app.director.time, lang: app.lang.code, dir: document.documentElement.dir,
    total: app.model.totals.total, reach: app.journey.reach.m, yaw: app.engine.rig.user.yaw, pitch: app.engine.rig.user.pitch, posePitch: app.engine.rig.current.pitch, panel: app.ui.panelOpen(), running: app.engine.running,
    scale: document.querySelector('.shell__scale').textContent, tab: document.querySelector('.shell__tab[aria-current]')?.textContent, viewLog: app.journey.viewLog, slide: app.director.timeline.slides[app.director.index]?.id,
    slideTo: app.director.timeline.slides[app.director.index]?.camera.toLog, live: document.getElementById('live').textContent, focus: document.activeElement?.className ?? '', periods: app.periods };
});

// ── 1. medium: 스토리 → 탐색 → 조작
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const { page, problems } = await open(context, medium);
  let s = await state(page);
  check('부팅: 스토리 모드로 자동 재생', s.mode === 'story' && s.playing && s.running, `mode=${s.mode} playing=${s.playing}`);
  await page.waitForTimeout(1500);
  const s2 = await state(page);
  check('재생: 스토리 시간이 흐른다', s2.time > s.time + 1, `${s.time.toFixed(2)} → ${s2.time.toFixed(2)}`);
  check('자막이 낭독 영역에 들어간다', s2.live.length > 0, s2.live.slice(0, 40));
  await page.click('.shell__play');
  s = await state(page);
  check('일시정지 단추', !s.playing && (await page.getAttribute('.shell__play', 'aria-pressed')) === 'false');
  await page.keyboard.press('ArrowRight');
  check('→ 키: 다음 슬라이드', (await state(page)).slide === 'total', (await state(page)).slide);
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  const story = await state(page);
  check('End 키: 마지막 슬라이드', story.slide === 'summary' && near(story.log, story.slideTo, 0.01), `log=${story.log.toFixed(3)}`);

  await page.click('.shell__tab[data-mode="explore"]');
  await page.waitForTimeout(400);
  s = await state(page);
  check('탐색 탭: 스토리에서 보던 배율을 그대로 이어받는다', s.mode === 'explore' && near(s.log, story.log, 0.01), `log=${s.log.toFixed(3)}`);
  await page.mouse.move(640, 420);
  // 요약 장면은 가장 먼 보기에서 끝난다: 먼저 다가갔다가 물러난다
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -900);
  await page.waitForTimeout(700);
  const closer = await state(page);
  check('휠 위로: 가까워진다', closer.log < s.log - 0.2 && closer.scale !== s.scale, `${s.log.toFixed(2)} → ${closer.log.toFixed(2)} · ${closer.scale}`);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(700);
  const out = await state(page);
  check('휠 아래로: 멀어진다(배율이 커진다)', out.log > closer.log + 0.2 && out.scale !== closer.scale, `${closer.log.toFixed(2)} → ${out.log.toFixed(2)} · ${out.scale}`);
  await page.keyboard.press('-');
  await page.waitForTimeout(600);
  const minus = await state(page);
  await page.keyboard.press('+');
  await page.waitForTimeout(600);
  const plus = await state(page);
  check('키보드 - 와 +', minus.log > out.log + 0.05 && plus.log < minus.log - 0.05, `${out.log.toFixed(2)} → ${minus.log.toFixed(2)} → ${plus.log.toFixed(2)}`);
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(900);
  const max = await state(page);
  for (let i = 0; i < 160; i++) await page.mouse.wheel(0, -4000);
  await page.waitForTimeout(900);
  const min = await state(page);
  check('확대·축소 한계', near(max.log, 26.7, 0.001) && near(min.log, -0.5, 0.001), `${min.log} … ${max.log}`);
  await page.mouse.move(500, 400); await page.mouse.down(); await page.mouse.move(650, 340, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const drag = await state(page);
  check('끌기: 둘러본다(한계 안에서)', drag.yaw !== 0 && drag.pitch !== 0 && Math.abs(drag.yaw) <= 1.6 && drag.posePitch >= 0.06 && drag.posePitch <= 1.48, `yaw=${drag.yaw.toFixed(2)} pitch=${drag.posePitch.toFixed(2)}`);
  await page.click('.explore__home');
  // 멀리서 돌아올 때는 최대 4초까지 난다 (여기서는 약 2.8초). GPU 가 없는 CI 는 프레임이 적어 더 걸리므로, 정한 시간이 아니라 도착을 기다린다.
  await page.waitForFunction(() => { const { app } = window.__voyage; return Math.abs(app.engine.view.log - app.journey.viewLog) < 0.001; }, null, { timeout: 30000 }).catch(() => {});
  const home = await state(page);
  check('제자리 단추: 내 도달 거리로 돌아온다', near(home.log, home.viewLog, 0.01) && home.yaw === 0, `log=${home.log.toFixed(3)}`);

  // 언어 · 단위
  const before = await state(page);
  await page.selectOption('.shell__lang', 'en');
  let en = await state(page);
  check('언어 바꾸기(새로 고침 없이)', en.lang === 'en' && en.tab === 'Explore' && en.tab !== before.tab && (await page.title()) === 'Token Voyage', `${before.tab} → ${en.tab}`);
  await page.selectOption('.shell__lang', 'ar');
  const ar = await state(page);
  check('아랍어: 오른쪽에서 왼쪽', ar.dir === 'rtl' && ar.lang === 'ar');
  await page.selectOption('.shell__lang', 'en');
  await page.click('.shell__tool[data-panel="settings"]');
  let p = await state(page);
  const focusInPanel = await page.evaluate(() => Boolean(document.activeElement?.closest('.panel')));
  check('설정 패널: 열리고 포커스가 안으로', p.panel === 'settings' && focusInPanel);
  await page.focus('.panel select[data-key="distance"]');
  await page.selectOption('.panel select[data-key="distance"]', 'mi');
  const mi = await state(page);
  const kept = await page.evaluate(() => document.activeElement?.dataset?.key ?? null);
  check('단위 바꾸기: km → mi (패널을 다시 그려도 쓰던 컨트롤에 포커스가 남는다)', / mi$/.test(mi.scale) && / km$/.test(en.scale) && kept === 'distance', `${en.scale} → ${mi.scale} · focus=${kept}`);
  await page.keyboard.press('Escape');
  p = await state(page);
  const back = await page.evaluate(() => document.activeElement?.dataset?.panel ?? null);
  check('Esc: 패널이 닫히고 포커스가 연 단추로', p.panel === null && back === 'settings', `focus=${back}`);
  await page.click('.shell__tab[data-mode="data"]');
  p = await state(page);
  check('데이터 탭: 패널이 열린다', p.mode === 'data' && p.panel === 'data');
  await page.click('.shell__tool[data-panel="settings"]');
  p = await state(page);
  const both = await page.evaluate(() => [document.querySelectorAll('.panel--full[data-panel="data"]').length, document.querySelectorAll('.panel--side[data-panel="settings"]').length].join('+'));
  await page.keyboard.press('Escape');
  const under = await state(page);
  check('모드 화면 위에 서랍: 서랍을 닫아도 모드 화면이 남는다', p.panel === 'settings' && both === '1+1' && under.panel === 'data' && under.mode === 'data', `${p.panel} (${both}) → ${under.panel}`);
  await page.click('.panel--full .panel__close');
  p = await state(page);
  check('데이터 패널 닫기: 보던 3D 모드로', p.mode === 'explore' && p.panel === null, p.mode);

  // 해시 · 저장
  await page.evaluate(() => { location.hash = 'mode=explore&log=3.5'; });
  await page.waitForTimeout(1500);
  p = await state(page);
  check('해시 바꾸기: log=3.5', near(p.log, 3.5, 0.01), p.log.toFixed(3));
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  const again = await state(page);
  check('설정 저장: 언어·단위가 남는다', again.lang === 'en' && / mi$/.test(again.scale), `${again.lang} ${again.scale}`);
  check('medium: 콘솔 오류·네트워크 요청 없음', problems.length === 0, problems.join(' | '));
  await context.close();
}

// ── 2. huge: 기간 바꾸기 · 움직임 줄이기
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', timezoneId: 'America/New_York', reducedMotion: 'reduce' });
  const { page, problems } = await open(context, huge);
  let s = await state(page);
  check('움직임 줄이기: 자동 재생 안 함, 첫 자막은 보인다', !s.playing && s.slide === 'intro' && s.live.length > 0, `time=${s.time.toFixed(2)}`);
  check('미국 로케일: 기본 단위 mi', / (mi|ft|in)$/.test(s.scale), s.scale);
  const year = s.periods.find((x) => x !== 'all');
  await page.evaluate((y) => window.__voyage.app.settings.set('period', y), year);
  const y = await state(page);
  check(`기간 바꾸기(all → ${year}): 모델과 여정을 다시 만든다`, y.total > 0 && y.total < s.total && y.reach < s.reach && y.slide === 'intro' && near(y.time, s.time, 0.01), `${s.total} → ${y.total} · 첫 장면의 글이 다 나온 채로 (time=${y.time.toFixed(2)})`);
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  const end = await state(page);
  check('움직임 줄이기: 날지 않고 바로 도착', near(end.log, end.slideTo, 0.01) && end.slide === 'summary', `log=${end.log.toFixed(3)} 도착=${end.slideTo.toFixed(3)}`);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  const cut = await state(page);
  check('움직임 줄이기: 슬라이드 처음부터 도착 지점(컷)', cut.slide === 'zoom' && near(cut.log, cut.slideTo, 0.01), `log=${cut.log.toFixed(3)} 도착=${cut.slideTo.toFixed(3)}`);
  check('huge: 콘솔 오류·네트워크 요청 없음', problems.length === 0, problems.join(' | '));
  await context.close();
}

await browser.close();
const failed = results.filter((ok) => !ok).length;
console.log(`${results.length}개 가운데 ${results.length - failed}개 통과`);
if (failed) process.exitCode = 1;
