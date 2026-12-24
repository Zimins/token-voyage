// 도구들이 함께 쓰는 헤드리스 Chrome 설정과 문제 수집.
// 문제 = 콘솔 오류 · 콘솔 경고 · 페이지 오류 · 실패한 요청 · file:/data:/blob: 이 아닌 요청. 하나라도 있으면 도구는 실패로 끝낸다.
// (경고도 실패다: three.js 의 잘못된 인자, 빠진 번역 키, 모르는 이징·아이콘 이름이 모두 console.warn 으로 나온다.)
// Linux 의 CI 에는 GPU 가 없다: 맥의 옵션을 주면 GPU 프로세스가 한 번 죽고 3D 화면이 끊긴다. 처음부터 소프트웨어로 그린다.
const ANGLE = { darwin: 'metal', win32: 'd3d11' }[process.platform] ?? 'swiftshader';
export const GPU_ARGS = [`--use-angle=${ANGLE}`, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
export const NO_WEBGL_ARGS = ['--disable-gpu', '--disable-3d-apis'];

// page 에서 나는 문제를 problems 배열에 모은다. all: 모든 콘솔 출력을 모은다(--log).
export function watch(page, problems = [], { all = false } = {}) {
  // 드라이버가 알려 주는 속도 이야기는 앱의 잘못이 아니다 (소프트웨어로 그릴 때 나온다)
  const slow = (text) => /GL Driver Message \(OpenGL, Performance/.test(text);
  page.on('console', (m) => { const type = m.type(); if (slow(m.text()) && !all) return; if (all || type === 'error' || type === 'warning') problems.push(`[${type}] ${m.text().slice(0, 600)}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()}`));
  page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) problems.push(`[network] ${r.url()}`); });
  return problems;
}

// 고정 화면이 준비될 때까지 기다린다: html[data-ready="1"] + 두 번의 화면 갱신.
export async function ready(page, problems = null) {
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 15000 }).catch(() => problems?.push('[timeout] data-ready 표시가 나타나지 않았습니다.'));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
