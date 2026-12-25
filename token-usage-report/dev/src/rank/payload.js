// 랭킹 서버에 보낼 자료를 만든다 (SPEC §8 · A.10, 서버의 token-usage-ranking/CLIENT.md "POST /v1/submissions").
// 순수 함수: 네트워크·시계·저장소를 건드리지 않는다.
// 보내는 것은 두 항목뿐이다: { installId, models: [{ model, tokens }] } — 리포트 날짜까지 30일 동안의 모델 이름과 모델별 토큰 수(입력 + 출력 + 캐시 쓰기 + 캐시 읽기).
// 보내지 않는 것: 도구 이름, 비용, 날짜, 토큰 종류, 버전 등 그 밖의 모든 것. est(추정) 표시가 있는 행과 분류되지 않은 토큰(x)도 뺀다.
//   Claude Code 통계로 채운 값(에이전트 claude-stats)도 보내지 않는다.
//   모델 이름은 보내기 전에 여기서 손질한다. 경로·주소·이메일·배포 이름처럼 "사람이 지은 이름"으로 보이면 'other' 가 된다: 그런 글자는 컴퓨터 밖으로 나가지 않는다.
//   널리 알려진 이름의 목록은 서버에만 있다. 그래서 평범해 보이는 자작 이름은 여기서 가려내지 못한다(동의 화면이 그렇게 밝힌다).
// 기간 설정과 무관하게 원본 payload 전체에서 만든다: app.model 은 est 표시를 지니지 않고, 보는 기간에 따라 달라진다.
import { daysBetween } from '../model.js';

export const LIMITS = { bodyBytes: 16384, entries: 50, tokens: 1e15, modelLength: 80, days: 30 }; // 서버의 한도
// 화면의 미리보기에 넣는 자리 표시 ID. 보내는 순간 무작위 ID 로 바뀐다 (길이가 같아 본문 크기는 그대로다).
export const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = (n) => { const v = Math.round(Number(n)); return Number.isFinite(v) && v > 0 ? Math.min(v, LIMITS.tokens) : 0; };
const bytesOf = (body) => new TextEncoder().encode(formatSubmission(body)).length;
const bySize = (a, b) => b.tokens - a.tokens || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0);

// ── 모델 이름 손질
const PROVIDERS = 'anthropic|amazon|meta|mistral|cohere|ai21|deepseek|openai|google|xai|qwen|writer|nvidia|moonshot|minimax|zai';
const DOTTED_PROVIDER = new RegExp(`^(?:(?:us|eu|apac|au|jp|ca|global|us-gov)\\.)?(?:${PROVIDERS})\\.`); // us.anthropic.claude-x
// '/' 앞에 와도 되는 말: 모델을 만든 곳과 중개 서비스. 이 밖의 말(projects · azure · 회사 이름)이 앞에 있으면 뒤의 이름은 사용자가 지은 것일 수 있다.
const PREFIXES = new Set([...PROVIDERS.split('|'), 'openrouter', 'bedrock', 'vertex', 'vertex_ai', 'groq', 'together', 'together_ai', 'fireworks', 'fireworks_ai', 'cerebras', 'perplexity', 'deepinfra', 'novita', 'copilot', 'github_copilot', 'github-copilot',
  'ollama', 'opencode', 'models', 'x-ai', 'z-ai', 'zai-org', 'meta-llama', 'mistralai', 'deepseek-ai', 'moonshotai', 'minimaxai', 'tencent', 'amazon-bedrock', 'google-vertex', 'gemini', 'free']);
const REVISION = /-v\d{1,2}:\d{1,3}$/;
const DATE_STAMP = /[-@](?:19|20)\d{2}(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/;
const FILE_EXTENSION = /\.(?:gguf|ggml|bin|safetensors|pt|pth|ckpt|onnx|mlmodel|json|ya?ml|toml|txt|md|py|sh|zip|tar|gz)$/;
const IPV4 = /(?:^|[^0-9])(?:\d{1,3}\.){3}\d{1,3}(?:[^0-9]|$)/;
const PORT = /:\d{2,5}$/;
const HOST = /(?:^|[^a-z0-9])localhost(?:[^a-z0-9]|$)|\.(?:com|net|org|edu|gov|io|dev|ai|app|cloud|co|me|sh|so|xyz|tech|internal|intranet|local|localdomain|lan|corp|home|private|test|example|invalid|kr|jp|cn|de|uk|fr|us|eu|in|ca|au)(?:[.:/]|$)/;
// 공개된 모델의 이름에는 나오지 않는 말: 자작 모델 · 배포 · 이 컴퓨터의 이름
const HOMEMADE = /(?:^|[-_.:])(?:private|internal|secret|confidential|fine-?tuned?|finetuning|ft|lora|deployments?|macbook|imac|laptop|desktop|staging|prod|production|my)(?:[-_.:]|$)/;
const MODEL_NAME = /^[a-z0-9][a-z0-9._:+-]{0,79}$/;

// 도구가 적은 모델 이름 → 보낼 이름. 사람이 지은 것으로 보이거나 이름이 없으면 'other'.
// 'anthropic/claude-opus-5-5-20260115' · '[pi] Claude-Opus-5-5' · 'claude-opus-5-5[1m]' 은 모두 'claude-opus-5-5' 가 된다.
export function cleanModel(raw) {
  let s = String(raw ?? '').trim().toLowerCase();
  s = s.replace(/^\[[^\][]{0,32}\]\s*/, '').replace(/\[[a-z0-9]{1,8}\]$/, '').trim();
  if (s === '' || /\s|\\|\.\.|:\/\//.test(s) || /^(?:[/~.]|www\.|ft:|arn:)/.test(s)) return 'other';
  if (IPV4.test(s) || PORT.test(s) || HOST.test(s)) return 'other';
  s = s.replace(DATE_STAMP, '');
  if (s.includes('@')) return 'other';
  const parts = s.split('/');
  s = parts.pop();
  if (!parts.every((part) => PREFIXES.has(part))) return 'other';
  s = s.replace(DOTTED_PROVIDER, '').replace(REVISION, '').replace(DATE_STAMP, '');
  if (!MODEL_NAME.test(s) || HOMEMADE.test(s) || FILE_EXTENSION.test(s) || /\d{9,}/.test(s) || s.split(':').length > 2) return 'other';
  return s;
}

// 보낼 것이 없는 까닭이 "통계로 채운 값뿐이라서"인가: 그 30일에 claude-stats 행이 있다. 랭킹 화면의 말이 달라진다.
export function onlyFilled(payload) {
  const end = periodEnd(payload);
  return Boolean(end) && Object.entries(payload?.days ?? {}).some(([date, agents]) => {
    if (!DAY.test(date) || !agents?.['claude-stats']?.length) return false;
    const age = daysBetween(date, end);
    return age >= 0 && age < LIMITS.days;
  });
}

// 보낼 본문. installId 를 주지 않으면 자리 표시 ID 가 들어간다(미리보기). 사용량이 없으면 models 가 비고, 그런 본문은 보내지 않는다.
export function buildSubmission(payload, { installId = PLACEHOLDER_ID, limits = LIMITS } = {}) {
  const days = payload?.days && typeof payload.days === 'object' ? payload.days : {};
  const end = periodEnd(payload), sums = new Map();
  for (const [date, agents] of Object.entries(days)) {
    if (!end || !DAY.test(date)) continue;
    const age = daysBetween(date, end);
    if (age < 0 || age >= limits.days) continue; // 리포트 날짜보다 뒤의 기록도 보내지 않는다
    for (const [agent, rows] of Object.entries(agents ?? {})) {
      // 통계로 채운 값(claude-stats)은 실제보다 클 수 있어 순위에 넣지 않는다. 해가 지난 뒤나 보관 기간이 짧으면 30일 안에 들 수 있다.
      if (agent === 'claude-stats' || !Array.isArray(rows)) continue;
      for (const row of rows) {
        if (!row || row.est) continue;
        const tokens = count(row.i) + count(row.o) + count(row.w) + count(row.r);
        if (tokens > 0) { const model = cleanModel(row.m); sums.set(model, Math.min(LIMITS.tokens, (sums.get(model) ?? 0) + tokens)); }
      }
    }
  }
  let models = [...sums].map(([model, tokens]) => ({ model, tokens })).sort(bySize);
  if (models.length > limits.entries) { // 작은 것들은 'other' 한 줄로 모은다
    const named = models.filter((m) => m.model !== 'other'), keep = named.slice(0, limits.entries - 1);
    const rest = named.slice(limits.entries - 1).reduce((n, m) => n + m.tokens, sums.get('other') ?? 0);
    models = [...keep, { model: 'other', tokens: Math.min(LIMITS.tokens, rest) }].sort(bySize);
  }
  return { installId, models };
}
// 30일이 끝나는 날: 리포트의 날짜 (없으면 마지막 기록의 날짜). 한 해만 담은 리포트를 그 해가 지난 뒤에 만들었으면 그 해의 마지막 날이다.
export function periodEnd(payload) {
  const last = /^\d{4}$/.test(payload?.year ?? '') ? `${payload.year}-12-31` : null;
  if (DAY.test(payload?.today ?? '')) return last && payload.today > last ? last : payload.today;
  return Object.keys(payload?.days ?? {}).filter((d) => DAY.test(d)).sort().at(-1) ?? null;
}
export const totalOf = (body) => body.models.reduce((n, m) => n + m.tokens, 0);

// 화면에 적을 크기 { bytes, total, models }
export const describeSubmission = (body) => ({ bytes: bytesOf(body), total: totalOf(body), models: body.models.length });

// 서버의 규칙(CLIENT.md)에 맞는지 보낸 쪽에서 미리 본다 → 어긴 규칙 목록 [{ path, issue }]. 비어 있으면 통과.
export function checkSubmission(body, limits = LIMITS) {
  const issues = [];
  const bad = (path, issue) => issues.push({ path, issue });
  const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
  if (!exact(body, ['installId', 'models'])) { bad('$', 'must have exactly: installId, models'); return issues; }
  if (typeof body.installId !== 'string' || !UUID_V4.test(body.installId)) bad('installId', 'must be a UUID version 4');
  if (!Array.isArray(body.models) || body.models.length < 1 || body.models.length > limits.entries) { bad('models', `must have 1 to ${limits.entries} entries`); return issues; }
  body.models.forEach((m, i) => {
    if (!exact(m, ['model', 'tokens'])) { bad(`models[${i}]`, 'must have exactly: model, tokens'); return; }
    if (typeof m.model !== 'string' || m.model.length < 1 || m.model.length > limits.modelLength) bad(`models[${i}].model`, `must be a string of 1 to ${limits.modelLength} characters`);
    if (!Number.isInteger(m.tokens) || m.tokens < 1 || m.tokens > limits.tokens) bad(`models[${i}].tokens`, 'must be an integer from 1 to 1e15');
  });
  if (bytesOf(body) > limits.bodyBytes) bad('$', `must not be larger than ${limits.bodyBytes} bytes`);
  return issues;
}

// 보내는 글자 그대로 (모델 하나에 한 줄). 화면에 보여 준 것과 나가는 것이 글자 하나까지 같도록, client.js 도 이것을 보낸다.
export function formatSubmission(body) {
  const rows = body.models.map((m) => `    { "model": ${JSON.stringify(m.model)}, "tokens": ${m.tokens} }`);
  return `{\n  "installId": ${JSON.stringify(body.installId)},\n  "models": [${rows.length ? `\n${rows.join(',\n')}\n  ` : ''}]\n}`;
}

// 내 자료의 모델별 비율 (0..1, 큰 것부터): 화면에서 참여자들의 비율 옆에 놓는다.
export function ownShares(body) {
  const total = totalOf(body);
  return { total, models: body.models.map((m) => ({ model: m.model, share: total > 0 ? m.tokens / total : 0 })) };
}
