// 모델 id → 남에게 보여도 되는 이름. 스토리 · 영상 · 공유 카드처럼 컴퓨터를 떠날 수 있는 그림은 모두 이것을 거친다. 순수 함수.
// 두 번 거른다. 공유 링크의 이름과 같은 기준이다:
//   ① 호스팅 서비스의 id 앞부분에 있는 계정 번호 · 조직 · 프로젝트 이름과 파일 경로를 떼고 마지막 조각만 남긴다.
//      arn:aws:bedrock:<지역>:<계정>:inference-profile/<모델> · projects/<프로젝트>/…/models/<모델> · accounts/<조직>/models/<모델>
//      ft:<모델>:<조직>:<붙인 이름>:<id> (미세조정) 는 바탕 모델까지만 남긴다.
//   ② 남은 이름은 서버의 공개 모델 이름 목록(names.ts)으로 확인한다. 직접 지은 이름은 회사나 사람의 이름일 수 있어 'other' 가 되고,
//      아는 이름 뒤에 붙인 말은 잘린다 (gpt-6-acme-payments → gpt-6). 새 모델의 이름은 그 목록 한 곳에만 더한다.
// 데이터 화면과 CSV 는 본인이 보는 것이라 원래 이름을 쓴다.
import { OTHER, publicModelName as listedName } from '../../../../token-usage-ranking/src/names.ts';
import { cleanModel } from '../rank/payload.js';

const listed = (name) => listedName(cleanModel(name));

// 이름이 없으면 '', 알려지지 않은 이름이면 'other'
export function publicModelName(id) {
  let name = String(id ?? '').trim();
  const tuned = /^ft:([^:]+)/.exec(name);
  if (tuned) { const base = listed(tuned[1]); return base === OTHER ? OTHER : `ft:${base}`; }
  name = name.replace(/^arn:[^:]*:[^:]*:[^:]*:[^:]*:/, '');
  name = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).trim();
  return name && listed(name);
}
// 코드 단위 순서: 실행 환경의 로케일에 기대지 않는 정렬
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
// [{ model, total }] → [{ name, tokens }] 많이 쓴 것부터. 이름이 같아진 줄은 합친다. unknown: 이름이 남지 않은 id 에 쓸 글자
// 'other' 는 모델 하나가 아니라 모음이라 가장 많아도 맨 뒤에 놓는다. 화면에 적을 말은 부르는 쪽이 정한다 (rank.other.model).
export function publicModels(models, unknown = '') {
  const sums = new Map();
  for (const m of models ?? []) if (m.total > 0) { const name = publicModelName(m.model) || unknown; sums.set(name, (sums.get(name) ?? 0) + m.total); }
  return [...sums].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => (a.name === OTHER) - (b.name === OTHER) || b.tokens - a.tokens || byName(a, b));
}
