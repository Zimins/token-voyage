// 토큰 수 → 거리(여정). 화면·3D와 무관한 순수 계산만 둔다. 상수는 모두 src/data/*.js 에서 온다.
//   reach(m) = tokens × metresPerToken,  log = log10(m)
import { LADDER } from './data/ladder.js';
import { STORIES } from './data/stories.js';
import { FACTS } from './data/facts.js';

export const VIEW_MIN = -0.5, VIEW_MAX = 26.7;
// 내 고리가 화면에 알맞게(보기 반경의 약 2/3) 들어오는 view.log
export const FRAME_MARGIN = 0.18;
export const frameLog = (log) => (log === Infinity ? VIEW_MAX : Math.min(VIEW_MAX, Math.max(VIEW_MIN, (Number.isFinite(log) ? log : VIEW_MIN) + FRAME_MARGIN)));

// 'ko-KR' → 'KR'. 지역이 없으면 그 언어의 가장 흔한 지역으로 채운다.
export function countryOf(locale) {
  try { const l = new Intl.Locale(locale); return (l.region ?? l.maximize().region ?? null); } catch { return null; }
}

export function makeJourney(model, { locale = 'en-US', country = null } = {}) {
  const metresPerToken = FACTS.metresPerToken.value;
  const total = model?.totals?.total ?? 0;
  const at = (tokens) => { const m = tokens * metresPerToken; return { m, log: m > 0 ? Math.log10(m) : -Infinity }; };
  // 그 거리에 닿는 데 필요한 토큰 수 (부동소수 오차로 1이 더 붙지 않게 한다)
  const tokensFor = (m) => { const raw = m / metresPerToken, near = Math.round(raw); return Math.abs(raw - near) < 1e-9 * Math.max(1, raw) ? near : Math.ceil(raw); };
  const cc = country ?? countryOf(locale);

  const reach = { tokens: total, ...at(total) };

  // 한 나라의 사다리: 거리순 단계와 지금 · 다음 단계. variants 가 있으면 그 나라의 도시 쌍이 일반 단계 자리에 선다.
  const ladderFor = (country) => {
    const stages = LADDER.map((entry) => {
      const variant = entry.variants?.[country] ?? null;
      const m = variant?.m ?? entry.m;
      const tokens = tokensFor(m);
      const reached = total >= tokens;
      return {
        id: entry.id, m, log: Math.log10(m), group: entry.group, tokens, reached,
        date: reached ? model.dateReached(tokens) : null,
        labelKey: variant ? `journey.stage.${entry.id}.${country}` : `journey.stage.${entry.id}`,
        variant: variant ? { country, from: variant.from, to: variant.to } : null,
        measure: (variant ?? entry).measure, estimate: variant ? false : Boolean(entry.estimate),
        source: (variant ?? entry).source,
        url: variant ? null : entry.url ?? null,
        digits: m >= 1e22 ? 2 : 3, // 화면에 적는 유효숫자: 먼 은하의 거리는 두 자리까지만 알려져 있다
      };
    }).sort((a, b) => a.m - b.m);
    let current = null, next = null;
    for (const s of stages) { if (s.reached) current = s; else { next = s; break; } }
    const floorLog = current ? current.log : Math.log10(metresPerToken); // 아직 첫 단계 전이면 토큰 한 개 길이에서 시작
    const progress = !next ? 1 : !(reach.m > 0) ? 0 : Math.min(1, Math.max(0, (reach.log - floorLog) / (next.log - floorLog)));
    return { stages, current, next, progress };
  };
  const local = ladderFor(cc);
  // 도시 이름이 없는 사다리: 남에게 보여 줄 것(공유 카드)은 이것을 쓴다. 이름만 바꾸면 거리가 틀리므로 통째로 다시 센다.
  const neutral = local.stages.some((s) => s.variant) ? ladderFor(null) : local;

  const rings = STORIES.map((s) => ({
    id: s.id, tokens: s.tokens, ...at(s.tokens), kind: s.kind, basis: s.basis, estimate: Boolean(s.estimate), period: s.period, asOf: s.asOf,
    exceeded: total >= s.tokens, labelKey: `journey.ring.${s.id}`, source: s.source, url: s.url ?? null,
  })).sort((a, b) => a.tokens - b.tokens);

  const words = total * FACTS.wordsPerToken.value;
  const books = {
    characters: total * FACTS.charsPerToken.value,
    words,
    pages: words / FACTS.wordsPerPage.value,
    novels: words / FACTS.wordsPerNovel.value,
    readingSeconds: (words / FACTS.readingWordsPerMinute.value) * 60,
  };

  return {
    metresPerToken, reach, viewLog: frameLog(reach.log),
    ...local, neutral,
    rings, at, tokensFor, books, country: cc,
    stage: (id) => local.stages.find((s) => s.id === id) ?? null,
  };
}
