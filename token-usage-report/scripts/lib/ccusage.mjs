// ccusage 실행과 결과 변환. 버전을 고정해서 실행하고, 읽을 폴더는 환경 변수로, 시간대와 pi 저장소는 설정 파일로 정해 준다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sum, tokens, total } from './core.mjs';
import { findOnPath } from './paths.mjs';
import { run } from './proc.mjs';

export const CCUSAGE = 'ccusage@20.1.4';

// 명령줄은 항상 같다. 설정 파일은 실행 폴더(임시 폴더)에 ccusage.json으로 두고 상대 경로로 가리킨다.
// 그래서 Windows에서 셸로 실행해도 명령줄에 경로나 사용자 값이 들어가지 않는다.
const ARGS = ['daily', '--by-agent', '--json', '--config', 'ccusage.json'];
const RUNNERS = [
  ['npx', ['--yes', CCUSAGE]],
  ['pnpm', ['dlx', CCUSAGE]],
  ['bunx', [CCUSAGE]],
];

// ccusage가 에이전트별 폴더를 찾을 때 보는 환경 변수. 한 소스만 따로 셀 때 나머지를 빈 폴더로 돌린다.
const ROOT_VARS = [
  'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'OPENCODE_DATA_DIR', 'AMP_DATA_DIR', 'DROID_SESSIONS_DIR', 'CODEBUFF_DATA_DIR',
  'CLINE_DATA_DIR', 'HERMES_HOME', 'PI_AGENT_DIR', 'GOOSE_PATH_ROOT', 'OPENCLAW_DIR', 'KILO_DATA_DIR', 'KIMI_DATA_DIR',
  'QWEN_DATA_DIR', 'COPILOT_HOME', 'GEMINI_DATA_DIR', 'ANTIGRAVITY_DATA_DIR', 'GROK_HOME', 'ZCODE_HOME', 'DSH_HOME',
];

// 자식 프로세스 환경: 값이 null이면 변수를 지우고, 문자열이면 그 값으로 정한다.
export function childEnv(base, overrides = {}) {
  const env = { ...base, CCUSAGE_TELEMETRY_DISABLED: '1' };
  for (const [key, value] of Object.entries(overrides)) {
    if (value == null) delete env[key];
    else env[key] = value;
  }
  return env;
}

// 한 폴더 묶음만 읽게 하는 환경. emptyDir은 projects/만 들어 있는 빈 폴더다.
export function isolatedEnv(base, emptyDir, overrides) {
  mkdirSync(join(emptyDir, 'projects'), { recursive: true });
  const env = childEnv(base, Object.fromEntries(ROOT_VARS.map((k) => [k, emptyDir])));
  delete env.COPILOT_OTEL_FILE_EXPORTER_PATH;
  return Object.assign(env, overrides);
}

// 한 번 성공한 실행 방법(npx, pnpm, bunx)은 다음 호출에서도 쓰고, 한 번 실패하면 같은 실행에서는 다시 시도하지 않는다.
// (내려받기가 막힌 컴퓨터에서 소스마다, 실행 방법마다 시간 초과를 기다리지 않도록)
const state = { runner: 0, failure: null, launches: 0 };
export function resetCcusage() {
  Object.assign(state, { runner: 0, failure: null, launches: 0 });
}
export const ccusageLaunches = () => state.launches;

const tail = (text, n = 400) => String(text ?? '').trim().slice(-n);

// ccusage를 실행해 JSON을 돌려준다. { ok: true, data } 또는 { ok: false, reason, message }.
//   dir: 실행 폴더. 여기에 ccusage.json(config)을 쓴다. 사용자의 현재 폴더에서 실행하지 않는 것은,
//        그 폴더의 .npmrc 같은 프로젝트 설정이 ccusage 내려받기에 끼어들지 않게 하기 위해서다.
// 다음 실행 방법으로 넘어가는 것은 그 명령이 없을 때뿐이다. 실패, 시간 초과, 신호로 끝난 것은 거기서 멈춘다.
export async function runCcusage({ dir, config = {}, env, timeout = 180_000, platform = process.platform }) {
  if (state.failure) {
    return { ok: false, reason: 'ccusage-failed', message: `앞선 ccusage 실행이 실패해서 다시 시도하지 않았습니다 (${state.failure})` };
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'ccusage.json'), JSON.stringify(config));
  const win = platform === 'win32';
  const missing = [];
  const fail = (message, { remember = true } = {}) => {
    if (remember) state.failure = message.split('\n')[0].slice(0, 160);
    return { ok: false, reason: 'ccusage-failed', message: [...missing, message].join('\n') };
  };
  for (let i = state.runner; i < RUNNERS.length; i++) {
    const [cmd, head] = RUNNERS[i];
    if (!findOnPath(cmd, { env, platform })) {
      missing.push(`${cmd}: 설치되어 있지 않음`);
      continue;
    }
    const args = [...head, ...ARGS];
    state.launches++;
    // Windows의 npx.cmd는 셸을 거쳐야 실행된다. 인자가 모두 고정값이라 한 줄 명령으로 넘긴다.
    const r = win
      ? await run([cmd, ...args].join(' '), [], { shell: true, cwd: dir, env, timeout })
      : await run(cmd, args, { cwd: dir, env, timeout });
    if (r.error?.code === 'ENOENT') {
      missing.push(`${cmd}: 설치되어 있지 않음`);
      continue;
    }
    if (r.error) return fail(`${cmd}: ${r.error.message}`, { remember: false }); // 환경 변수가 너무 긴 경우 등, 이 호출만의 문제
    if (r.timedOut) return fail(`${cmd}: 시간 초과 (${Math.round(timeout / 1000)}초)`);
    if (r.signal) return fail(`${cmd}: 신호로 중단됨 (${r.signal})`);
    if (r.code !== 0) return fail(`${cmd}: ${tail(r.stderr) || `종료 코드 ${r.code}`}`);
    state.runner = i;
    const start = r.stdout.indexOf('{');
    if (start === -1) return { ok: true, data: {} }; // 기록이 하나도 없는 경우
    try {
      return { ok: true, data: JSON.parse(r.stdout.slice(start)) };
    } catch (e) {
      return fail(`${cmd}: 결과를 읽지 못했습니다 (${e.message})`, { remember: false });
    }
  }
  return fail('ccusage를 실행할 npx, pnpm, bunx가 없습니다');
}

const modelName = (name) => String(name).replace(/^\[[^\]]+\]\s*/, '');

// ccusage의 에이전트(또는 날짜) 항목 하나를 모델 행 목록으로 바꾼다.
// i 입력, o 출력, w 캐시 쓰기, r 캐시 읽기, c 비용, x 어느 쪽으로도 분류되지 않은 토큰(추론 토큰 등)
export function entryModels(a) {
  const models = (a.modelBreakdowns ?? []).map((m) => ({
    m: modelName(m.modelName),
    i: m.inputTokens ?? 0,
    o: m.outputTokens ?? 0,
    w: m.cacheCreationTokens ?? 0,
    r: m.cacheReadTokens ?? 0,
    c: m.cost ?? 0,
  }));
  // 모델별로 나뉘지 않은 토큰이나 비용이 있으면 합계가 어긋나지 않게 따로 남긴다.
  const rest = {
    m: '(모델 미상)',
    i: (a.inputTokens ?? 0) - sum(models, 'i'),
    o: (a.outputTokens ?? 0) - sum(models, 'o'),
    w: (a.cacheCreationTokens ?? 0) - sum(models, 'w'),
    r: (a.cacheReadTokens ?? 0) - sum(models, 'r'),
    c: 0,
  };
  rest.x = (a.totalTokens ?? 0) - total(models) - tokens({ ...rest, x: 0 });
  const restCost = (a.totalCost ?? sum(models, 'c')) - sum(models, 'c');
  if (restCost > 1e-9) rest.c = restCost; // 더할 때 생기는 소수 오차는 비용으로 치지 않는다
  if (tokens(rest) > 0 || rest.c > 0) models.push(rest);
  return models;
}

// `daily --by-agent --json` 결과를 { 'YYYY-MM-DD': { agent: [행] } }로 바꾼다.
// rename(agent)이 이름을 돌려주면 그 이름으로 넣고, null이면 그 에이전트를 뺀다.
export function toDays(rows, rename = (agent) => agent) {
  const days = {};
  for (const r of rows ?? []) {
    for (const a of r.agents ?? []) {
      const agent = rename(a.agent);
      const models = agent ? entryModels(a) : [];
      if (models.length) (days[r.period] ??= {})[agent] = models;
    }
  }
  return days;
}
