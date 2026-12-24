// 랭킹 화면이 쓰는 순수 계산: 통계(app.rank.stats · standing)를 화면에 내도 되는 숫자로 다듬는다. DOM 과 번역은 ui/panels/rank.js 가 맡는다.
// 규칙 (SPEC A.10. 서버는 유효숫자 두 자리로 0.01 % … 100 % 를 준다):
//   · 순위는 언제나 띠와 함께 내고, 1 % … 99 % 로 가둔다. "상위 100 %" 나 가정만으로 낸 "상위 0.01 %" 는 적지 않는다.
//   · basis 가 'prior' · 'blend' 인 동안은 정수 퍼센트. 'empirical' 이고 서버가 소수까지 준 때만 소수 한 자리.

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// stats → { top, lo, hi (0..1, fmt.percent 에 그대로 넘긴다), digits, estimate, edge } 또는 null(숫자가 아니거나 띠가 없음).
//   estimate: "추정" 이라고 밝혀야 하는가 · edge: 띠가 눈금의 끝(1 % · 99 %)에 붙어 한 점이 됐다
export function percentView(stats) {
  if (!stats || ![stats.top, stats.lo, stats.hi].every((x) => Number.isFinite(x) && x >= 0)) return null; // 띠가 없는 순위는 내지 않는다
  const estimate = stats.basis !== 'empirical';
  const raw = [stats.top, stats.lo, stats.hi];
  const fine = !estimate && raw.some((x) => Math.abs(x * 100 - Math.round(x * 100)) > 1e-6);
  const unit = fine ? 1000 : 100;
  const [top, lo, hi] = raw.map((x) => clamp(Math.round(x * unit) / unit, 0.01, 0.99));
  const low = Math.min(lo, hi, top), high = Math.max(lo, hi, top); // 양 끝이 뒤바뀌어 와도 띠는 띠다
  const whole = [top, low, high].every((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6); // 가둔 뒤에 소수가 남지 않으면 정수로 적는다
  return { top, lo: low, hi: high, digits: fine && !whole ? 1 : 0, estimate, edge: low === high && (low <= 0.01 || high >= 0.99) };
}

// 위의 숫자를 글자로: { top, lo, hi } ("3.4%"). 랭킹 화면 · 스토리 · 공유 카드 · 순위 배지가 같은 숫자를 보여 준다.
export function percentTexts(fmt, view) {
  const text = (x) => fmt.percent(x, view.digits);
  return { top: text(view.top), lo: text(view.lo), hi: text(view.hi) };
}

// 참여 설치 수: 서버는 5 단위(100부터는 유효숫자 두 자리)로 내림해서 준다. 0 은 "아무도 없음" 이 아니라 "5개 미만" 이다.
export function participantsView(stats, minGroup = 5) {
  const n = Number.isFinite(stats?.participants) ? Math.max(0, Math.floor(stats.participants)) : 0;
  return n > 0 ? { few: false, n } : { few: true, n: stats?.minGroup > 0 ? stats.minGroup : minGroup };
}

// 비율 목록(큰 것부터, 'other' 는 맨 뒤)을 화면용으로: 앞의 limit 줄과 나머지. mine 에 있는 이름에는 mine: true.
export function shareRows(list, key, { limit = 8, mine = [] } = {}) {
  const own = new Set(mine.map((r) => r[key]));
  const rows = (Array.isArray(list) ? list : []).filter((r) => r && typeof r[key] === 'string' && r.share > 0)
    .map((r) => ({ id: r[key], share: Math.min(1, r.share), other: r[key] === 'other', mine: r[key] !== 'other' && own.has(r[key]) }))
    .sort((a, b) => a.other - b.other || b.share - a.share);
  return { head: rows.slice(0, limit), rest: rows.slice(limit) };
}

// 비율을 화면 숫자로: 10 % 미만은 소수 한 자리, 그 위는 정수 (서버의 비율은 유효숫자 둘이다).
export const shareDigits = (share) => (share < 0.0995 ? 1 : 0);
