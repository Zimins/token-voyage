// 공유 링크로 올릴 자료를 만든다 (SHARE.md §3 · §7). 순수 함수: 네트워크 · 시계 · 저장소를 건드리지 않는다.
// 올리는 것은 세 항목뿐이다: { name, listed, models: [{ model, tokens }] }. 날짜 · 에이전트 · 비용 · 토큰 종류는 없다.
// 랭킹(rank/payload.js)과 달리 리포트에 보이는 한 해 합계 그대로다(app.modelAll): 링크를 연 사람이 보는 숫자가 내가 보는 숫자와 같아야 한다.
import { cleanModel } from '../rank/payload.js';

export const SHARE_LIMITS = { entries: 50, tokens: 1e15, name: 20 }; // 서버의 한도
const NAME = /^[\p{L}\p{M}\p{N} _'’&·-]+$/u, SPOKEN = /[\p{L}\p{N}]/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u; // 눈에 보이지 않는 글자(한글 채움 문자 등)
const DISGUISE = /[\u02D0\u02D1\u2CC6\u3033-\u3035\uA4F8-\uA4FD]| \p{M}/u; // 점 · 빗금 · 쌍점처럼 보이는 글자, 빈칸에 얹은 부호
const bySize = (a, b) => b.tokens - a.tokens || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0);

// 사용자가 적은 이름 → { name, ok }. 비어 있으면 이름 없음(null)이고 그것도 괜찮다. 규칙은 서버와 같다.
export function readName(raw) {
  const name = String(raw ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (name === '') return { name: null, ok: true };
  return { name, ok: [...name].length <= SHARE_LIMITS.name && NAME.test(name) && !INVISIBLE.test(name) && !DISGUISE.test(name) && SPOKEN.test(name) };
}

// 모델별 토큰. 이름은 여기서 손질하고(사람이 지은 이름은 'other'), 50줄이 넘으면 작은 것부터 'other' 로 모은다. 합계는 그대로다.
export function shareModels(model) {
  const sums = new Map();
  const put = (name, tokens) => { if (tokens > 0) sums.set(name, (sums.get(name) ?? 0) + tokens); };
  for (const m of model?.models ?? []) put(cleanModel(m.model), Math.round(m.total));
  const named = [...sums].filter(([name]) => name !== 'other').map(([name, tokens]) => ({ model: name, tokens })).sort(bySize);
  const room = SHARE_LIMITS.entries - (sums.has('other') || named.length > SHARE_LIMITS.entries ? 1 : 0);
  for (const m of named.splice(room)) put('other', m.tokens);
  if (sums.has('other')) named.push({ model: 'other', tokens: sums.get('other') });
  return named.sort(bySize);
}
export const totalOf = (models) => models.reduce((n, m) => n + m.tokens, 0);
