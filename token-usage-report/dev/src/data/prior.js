// 랭킹의 출발 가정(사전 분포)과, 참여자 자료가 모이기 전에 보여 줄 공개 리더보드의 모델 비율.
// 쓰는 곳: rank/client.js 만 (#rank=mock 의 통계, 서버가 아직 이름을 공개하지 못할 때의 목록).
//
// 누구의 분포인가: 자기 코딩 에이전트 사용량을 "스스로 공유한" 사람들이다. 모든 개발자가 아니다 (화면 문구도 그렇게 쓴다).
// 값은 랭킹 서버(token-usage-ranking/src/prior.ts)와 같아야 한다: 서버는 참여자가 20명 미만이면 이 분포만으로 답한다.
//   PRIOR = { asOf, window, population, mu, sigma, weight, muShift, priorBelow, blendBelow, source, quantiles: [{ p, tokens }], spreadLog10 }
//   p = 지난 30일 토큰 수가 tokens 이하인 참여자 비율.

// 표준정규분포의 꼬리. 급수(작은 값)와 연분수(큰 값)를 나눠 써서 꼬리 끝에서도 상대 오차가 작다 (서버의 erfc 와 같은 식).
const SQRT_PI = Math.sqrt(Math.PI);
export function erfc(x) {
  if (Number.isNaN(x)) return NaN;
  if (x < 0) return 2 - erfc(-x);
  if (x === Infinity) return 0;
  if (x < 2.5) {
    let term = x, sum = x;
    for (let n = 1; n < 500; n++) { term *= (2 * x * x) / (2 * n + 1); sum += term; if (term < sum * 1e-17) break; }
    return 1 - (2 / SQRT_PI) * Math.exp(-x * x) * sum;
  }
  let f = x;
  for (let k = 80; k >= 1; k--) f = x + k / 2 / f;
  return Math.exp(-x * x) / (SQRT_PI * f);
}
const normalSf = (z) => 0.5 * erfc(z / Math.SQRT2);   // P(Z > z)
const normalCdf = (z) => 0.5 * erfc(-z / Math.SQRT2); // P(Z <= z)

const MU = 9.7, SIGMA = 0.8;
// 분위수 표: p 와 그 z 값 (표준정규분포의 역함수, 10자리)
const Z = [[0.10, -1.2815515655], [0.25, -0.6744897502], [0.50, 0], [0.75, 0.6744897502], [0.90, 1.2815515655], [0.95, 1.6448536270], [0.99, 2.3263478740], [0.999, 3.0902323062]];

export const PRIOR = {
  asOf: '2026-12',
  window: 'last30d',
  population: 'people who opt in to share their coding-agent usage; not all developers',
  mu: MU,          // log10(30일 토큰 수)의 평균: 중앙값 10^9.7 ≈ 50억
  sigma: SIGMA,    // 표준편차(자릿수 단위)
  weight: 30,      // 가짜 참여자 30명의 무게: 실제 참여자 n 명일 때 실측의 비중은 n / (n + 30)
  muShift: 0.5,    // 불확실성 띠: 평균을 ±0.5 자릿수 옮겼을 때의 범위
  priorBelow: 20,  // 집계된 참여자가 이보다 적으면 사전 분포만 쓴다 (basis 'prior')
  blendBelow: 500, // 이보다 적으면 섞는다 ('blend'), 그 위는 실측 ('empirical')
  source: 'Log-normal on log10(tokens per 30 days): median 10^9.7 (5.0 billion), sigma 0.8, weight 30 pseudo-participants. '
    + 'Centred between two public opt-in leaderboards of November 2026 (Tokscale, 1,235 accounts, median 8.3 billion; Viberank, median about 12 billion, derived from dollars) '
    + 'and an older pooled Viberank figure (about 3 billion). Reviewed 2026-12-23; the median is known only to about 0.3 decades, and the public figures move, so re-centre each quarter. '
    + 'Same constants as the ranking service (token-usage-ranking/src/prior.ts).',
  quantiles: Z.map(([p, z]) => ({ p, tokens: 10 ** (MU + z * SIGMA) })),
  spreadLog10: 0.5,
};

// 이 토큰 수보다 많이 쓰는 참여자의 비율 (0..1). 토큰이 없으면 1.
export function priorSf(tokens, mu = PRIOR.mu, sigma = PRIOR.sigma) {
  if (!(tokens > 0)) return 1;
  return normalSf((Math.log10(tokens) - mu) / sigma);
}

// 지난 30일 토큰 수 → 서버가 참여자 20명 미만일 때 주는 것과 같은 어림: { top, lo, hi } (0..1, top = 상위 비율, lo..hi 그 띠).
// 서버처럼 퍼센트의 유효숫자 두 자리로 반올림하고 0.01 % 아래로는 내려가지 않는다 (위 끝은 100 % 다).
export function priorEstimate(tokens, prior = PRIOR) {
  const share = (mu) => Math.max(0.01, Number((100 * priorSf(tokens, mu, prior.sigma)).toPrecision(2))) / 100;
  // 실제 평균이 더 낮으면 내 순위는 더 높다(top 이 작다)
  return { top: share(prior.mu), lo: share(prior.mu - prior.muShift), hi: share(prior.mu + prior.muShift) };
}

// 지난 30일 토큰 수 → { p, lo, hi } (0..1, 이 값 이하인 참여자 비율과 그 불확실성 범위). priorEstimate 의 반대쪽 꼬리다.
export function priorPercentile(tokens, prior = PRIOR) {
  const at = (mu) => (tokens > 0 ? normalCdf((Math.log10(tokens) - mu) / prior.sigma) : 0);
  return { p: at(prior.mu), lo: at(prior.mu + prior.muShift), hi: at(prior.mu - prior.muShift) };
}

// 공개 리더보드에서 본 모델별 토큰 비율 (0..1, 합 1). 사용량을 공개한 사람들의 값이지 참여자의 값이 아니다.
// 랭킹 서버가 아직 이름을 공개하지 못할 때(이름마다 설치 5개가 필요하다) 이 목록을 "공개 리더보드 기준"이라고 밝히고 보여 준다.
export const PUBLIC_SHARES = {
  asOf: '2026-12-23',
  population: 'accounts on public usage leaderboards (people who publish their usage); token-weighted, so a few very heavy accounts dominate',
  modelsSource: '0.9 x Tokscale model leaderboard, 30-day token shares (1,094 accounts, 2026-11-24 to 2026-12-23, https://tokscale.ai/leaderboard?view=models) '
    + '+ 0.1 x OpenRouter software-task token shares (30 days to 2026-12-22, https://openrouter.ai/rankings; top 10 models per task only)',
  modelsSourceShort: 'Tokscale, OpenRouter', // 화면에 적는 출처 이름 (고유 명사라 번역하지 않는다)
  models: [
    { model: 'claude-opus-5-5', share: 0.408, source: 'Tokscale 45.0% (842 accounts), OpenRouter software 2.5%' },
    { model: 'gpt-6.2-sol', share: 0.111, source: 'Tokscale 12.2% (697 accounts), OpenRouter software 1.4%' },
    { model: 'deepseek-v4.1-flash', share: 0.086, source: 'Tokscale 3.9% across variants, OpenRouter software 51.0% across three snapshots' },
    { model: 'gpt-6.3-astra', share: 0.08, source: 'Tokscale 8.8% (595 accounts; released about two weeks earlier)' },
    { model: 'gemini-4-neon', share: 0.042, source: 'Tokscale 4.5%, OpenRouter software 1.2%' },
    { model: 'claude-fable-5-2', share: 0.037, source: 'Tokscale 4.1%' },
    { model: 'gpt-6.2-astra', share: 0.037, source: 'Tokscale 4.1% (581 accounts)' },
    { model: 'claude-sonnet-5-5', share: 0.031, source: 'Tokscale 3.4% (651 accounts), OpenRouter software 0.3%' },
    { model: 'claude-opus-5-6', share: 0.018, source: 'Tokscale 2.0% (new in the window)' },
    { model: 'gpt-6.1-sol', share: 0.017, source: 'Tokscale 1.9%, OpenRouter software 0.2%' },
    { model: 'gpt-6-luna', share: 0.013, source: 'Tokscale 1.4%, OpenRouter software 0.6%' },
    { model: 'gpt-6.1-terra', share: 0.008, source: 'Tokscale 0.9%' },
    { model: 'glm-5.3-flash', share: 0.007, source: 'Tokscale 0.4%, OpenRouter software 3.6%' },
    { model: 'hy4-flash', share: 0.007, source: 'OpenRouter software 6.7% x 0.1; absent from the Tokscale top 50' },
    { model: 'claude-haiku-5-5', share: 0.0065, source: 'Tokscale 0.7% of tokens though used by 61% of accounts' },
    { model: 'gemini-4-hydrogen', share: 0.005, source: 'Tokscale 0.6%' },
    { model: 'gpt-6-astra', share: 0.0046, source: 'Tokscale 0.5%' },
    { model: 'glm-5.4', share: 0.0036, source: 'Tokscale 0.4%, OpenRouter software 0.2%' },
    { model: 'claude-sonnet-5-6', share: 0.0033, source: 'Tokscale 0.4% (new)' },
    { model: 'codex-auto-review', share: 0.003, source: 'Tokscale 0.3%' },
    { model: 'gemini-4-carbon', share: 0.0027, source: 'Tokscale 0.3%' },
    { model: 'claude-mythos-5-2', share: 0.0026, source: 'Tokscale 0.3% (50 accounts)' },
    { model: 'kimi-k3.1-pro', share: 0.0025, source: 'OpenRouter software 2.5% x 0.1; absent from the Tokscale top 50' },
    { model: 'glm-5.3', share: 0.0023, source: 'Tokscale 0.2%, OpenRouter software 0.8%' },
    // 나머지 전부. 계정 2개에서만 나온 한 모델(0.8%)도 여기에 넣었다(한두 사람의 값을 이름으로 내세우지 않는다).
    { model: 'other', share: 0.0619, source: 'Remainder: Tokscale long tail, the OpenRouter software tokens outside its top-10 lists, and one model reported by only 2 accounts' },
  ],
};
