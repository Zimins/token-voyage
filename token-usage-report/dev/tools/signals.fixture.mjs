// 지어낸 신호와, 그것을 주는 작은 서버(이 컴퓨터 안에서만). tools/signals.test.mjs · signals.e2e.mjs · signals.shots 가 함께 쓴다.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { rng } from '../src/util/rng.js';

export const PAYLOAD = { year: '2026', web: { kind: 'signals' }, generatedAt: null, today: null, days: {}, ranking: { url: '' } };
const MODELS = ['claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5', 'gpt-5.5', 'gpt-5.5-codex', 'gemini-3-pro', 'gemini-3-flash', 'grok-4.5', 'kimi-k3', 'qwen3-coder', 'deepseek-v4', 'other'];
const round2 = (n) => Number(n.toPrecision(2));

// n 개의 신호: 10^5 … 10^12 토큰에 걸치고 대부분은 10^8 … 10^11 이다. same 을 주면 모두 그 언저리(±3%)다.
export function makeSignals(n, { seed = 7, same = null } = {}) {
  const next = rng(seed), signals = [];
  for (let i = 0; i < n; i++) {
    const log = same ? Math.log10(same) + next.range(-0.013, 0.013) : Math.min(12, Math.max(5, 9.5 + next.normal() * 0.95));
    const models = [];
    for (let k = next.int(3) + 1; k > 0; k--) { const m = next.pick(MODELS); if (!models.includes(m)) models.push(m); }
    signals.push({ tokens: round2(10 ** log), models });
  }
  return signals.sort((a, b) => b.tokens - a.tokens);
}

// 약속한 답(SHARE.md §3)을 주는 서버. state.mode: 'ok' | 'error'(500) | 'broken'(JSON 이 아님) | 'hang'(답하지 않음). state.log 에 받은 요청이 쌓인다.
export async function serveSignals(htmlFile, state) {
  const html = readFileSync(htmlFile);
  state.log = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    state.log.push(`${req.method} ${path}`);
    if (path === '/signals') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
    if (path === '/v1/signals') {
      if (state.mode === 'hang') return;
      if (state.mode === 'error') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":{"code":"internal"}}'); return; }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(state.mode === 'broken' ? '<html>' : JSON.stringify({ signals: state.signals }));
      return;
    }
    res.writeHead(path === '/favicon.ico' ? 204 : 404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections?.(); return new Promise((r) => server.close(r)); } };
}
