// 모델 id → 남에게 보여도 되는 이름. 스토리 · 영상 · 공유 카드처럼 컴퓨터를 떠날 수 있는 그림은 모두 이것을 거친다. 순수 함수.
// 호스팅 서비스의 id 는 앞부분에 계정 번호 · 조직 · 프로젝트 이름을 담는다:
//   arn:aws:bedrock:<지역>:<계정>:inference-profile/<모델> · projects/<프로젝트>/…/models/<모델> · accounts/<조직>/models/<모델>
//   ft:<모델>:<조직>:<붙인 이름>:<id> (미세조정) · 내 컴퓨터의 파일 경로.  마지막 조각(모델 이름)만 남긴다.
export function publicModelName(id) {
  let name = String(id ?? '').trim();
  const tuned = /^ft:([^:]+)/.exec(name);
  if (tuned) return `ft:${tuned[1]}`;
  name = name.replace(/^arn:[^:]*:[^:]*:[^:]*:[^:]*:/, '');
  return name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).trim();
}
// 코드 단위 순서: 실행 환경의 로케일에 기대지 않는 정렬
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
// [{ model, total }] → [{ name, tokens }] 많이 쓴 것부터. 이름이 같아진 줄은 합친다. unknown: 이름이 남지 않은 id 에 쓸 글자
export function publicModels(models, unknown = '') {
  const sums = new Map();
  for (const m of models ?? []) if (m.total > 0) { const name = publicModelName(m.model) || unknown; sums.set(name, (sums.get(name) ?? 0) + m.total); }
  return [...sums].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens || byName(a, b));
}
