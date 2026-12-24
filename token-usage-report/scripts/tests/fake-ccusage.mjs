// 시험용 가짜 ccusage. 가짜 npx·pnpm·bunx가 이 파일을 실행한다. 네트워크를 쓰지 않는다.
//   FAKE_CCUSAGE_JSON=파일   그 파일 내용을 그대로 내보낸다.
//   (없으면)                 CLAUDE_CONFIG_DIR / CODEX_HOME 아래의 시험용 줄을 실제로 읽어 센다.
//                            줄 형식: {"id":"…","day":"YYYY-MM-DD","tokens":100} 또는 {"id":"…","ts":"ISO 시각","tokens":100}
//                            ts는 --config 파일의 defaults.timezone으로 날짜를 나눈다. 같은 id는 한 번만 센다 (진짜 ccusage처럼).
//   FAKE_CCUSAGE_FAIL=exit   실패로 끝난다 (내려받기가 막힌 경우).   =hang  끝나지 않는다.
//   FAKE_CCUSAGE_LOG=파일    부를 때마다 한 줄씩 남긴다 (실행 방법, 실행 폴더, 인자, 환경 변수, 설정 파일 내용).
//   FAKE_CCUSAGE_PID=파일    이 프로세스의 pid를 적는다 (신호 시험에서 끝났는지 확인하는 용도).
import fs from 'node:fs';
import path from 'node:path';

const env = process.env;
const args = process.argv.slice(2);
const list = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const ls = (d) => {
  try {
    return fs.readdirSync(d);
  } catch {
    return [];
  }
};
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

let config = null;
const at = args.indexOf('--config');
if (at !== -1) {
  try {
    config = JSON.parse(fs.readFileSync(args[at + 1], 'utf8'));
  } catch {} // 설정 파일이 없으면 기본값
}
if (env.FAKE_CCUSAGE_LOG) {
  const entry = {
    runner: env.FAKE_RUNNER ?? null, cwd: process.cwd(), args, config,
    CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR ?? null, CODEX_HOME: env.CODEX_HOME ?? null, XDG_CACHE_HOME: env.XDG_CACHE_HOME ?? null, PI_AGENT_DIR: env.PI_AGENT_DIR ?? null,
  };
  fs.appendFileSync(env.FAKE_CCUSAGE_LOG, `${JSON.stringify(entry)}\n`);
}

if (env.FAKE_CCUSAGE_PID) fs.writeFileSync(env.FAKE_CCUSAGE_PID, String(process.pid));

if (env.FAKE_CCUSAGE_FAIL === 'exit') {
  console.error('npm error code ENOTFOUND (fake: registry unreachable)');
  process.exit(1);
} else if (env.FAKE_CCUSAGE_FAIL === 'hang') {
  setInterval(() => {}, 1000);
} else if (env.FAKE_CCUSAGE_JSON) {
  if (fs.existsSync(env.FAKE_CCUSAGE_JSON)) process.stdout.write(fs.readFileSync(env.FAKE_CCUSAGE_JSON, 'utf8'));
} else {
  const zone = config?.defaults?.timezone;
  const dayOf = (o) => {
    if (o.day) return o.day;
    const parts = {};
    const options = { year: 'numeric', month: '2-digit', day: '2-digit', ...(zone && zone !== 'local' ? { timeZone: zone } : {}) };
    for (const p of new Intl.DateTimeFormat('en-US', options).formatToParts(new Date(o.ts))) parts[p.type] = p.value;
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const seen = new Set();
  const byAgent = {}; // 에이전트 → 날짜 → 토큰
  const eat = (agent, file) => {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return;
    }
    for (const line of text.split('\n')) {
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      if (!o?.tokens || !(o.day || o.ts)) continue;
      const key = `${agent}|${o.id ?? file + line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const day = dayOf(o);
      (byAgent[agent] ??= {})[day] = (byAgent[agent][day] ?? 0) + o.tokens;
    }
  };
  for (const dir of list(env.CLAUDE_CONFIG_DIR)) {
    for (const project of ls(path.join(dir, 'projects'))) {
      for (const f of ls(path.join(dir, 'projects', project))) if (f.endsWith('.jsonl')) eat('claude', path.join(dir, 'projects', project, f));
    }
  }
  const walk = (dir, depth = 0) => {
    if (depth > 10) return;
    for (const name of ls(dir)) {
      const p = path.join(dir, name);
      if (isDir(p)) walk(p, depth + 1);
      else if (/^rollout-.*\.jsonl$/.test(name)) eat('codex', p);
    }
  };
  for (const home of list(env.CODEX_HOME)) for (const sub of ['sessions', 'archived_sessions']) walk(path.join(home, sub));
  const days = [...new Set(Object.values(byAgent).flatMap((d) => Object.keys(d)))].sort();
  const daily = days.map((period) => ({
    period,
    agents: Object.entries(byAgent)
      .filter(([, d]) => d[period])
      .map(([agent, d]) => ({
        agent, inputTokens: d[period], outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, totalTokens: d[period], totalCost: 1,
        modelBreakdowns: [{ modelName: 'model-a', inputTokens: d[period], outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, cost: 1 }],
      })),
  }));
  if (daily.length) process.stdout.write(JSON.stringify({ daily }));
}
