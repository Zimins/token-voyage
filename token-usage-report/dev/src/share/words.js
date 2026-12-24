// 컴퓨터를 떠나는 말(공유 카드 · 링크 미리보기)이 함께 쓰는 문장 조각. DOM 이 없는 순수 함수다: 서버도 web/meta.js 를 거쳐 이것을 쓴다.

// 오른쪽에서 왼쪽으로 쓰는 글자가 든 값(아랍어 날짜 · 단위)은 문장에 끼울 때 방향 격리 문자(FSI … PDI)로 감싼다.
// 번역이 아직 없어 영어 틀에 끼워져도 "6 مارس 2026" 같은 값이 한 덩어리로 제 순서를 지킨다.
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
// 문장의 방향(dir)과 다른 방향의 글자가 든 값만 감싼다
export const isolate = (value, dir = 'ltr') => (typeof value === 'string' && RTL_CHAR.test(value) !== (dir === 'rtl') ? `\u2068${value}\u2069` : value);

// 도달 거리를 손에 잡히는 말로: 지나온 단계 가운데 문장이 있는 가장 먼 것의 몇 배인가 ("지구를 2.5바퀴 도는 거리"). 그런 단계가 없으면 null
export function farText(t, fmt, { reach, stages }) {
  for (let i = stages.length - 1; i >= 0; i--) {
    const s = stages[i], key = `share.far.${s.id}`;
    if (!s.reached || !t.has(key)) continue;
    const times = reach.m / s.m;
    const n = times < 9.95 ? Math.round(times * 10) / 10 : Math.round(times);
    return t(key, { count: n < 1e6 ? n : fmt.count(n), n: n < 10 ? fmt.decimal(n, 1) : n < 1e6 ? fmt.full(n) : fmt.compactLong(n) });
  }
  return null;
}

// 0..1 의 몫 → "23%" · "3.4%" · "0.1% 미만"
export const percentText = (t, fmt, x) => (x > 0 && x < 0.0005 ? t('share.card.under', { value: fmt.percent(0.001, 1) }) : fmt.percent(x, x < 0.0995 ? 1 : 0));
