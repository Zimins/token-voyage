// 숫자가 굴러 올라가는 효과의 순수 계산. 그리기는 story/captions.js 가 한다.
//   countAt        디렉터가 쓰는 "지금까지 센 값"(낭독·다른 모듈용 글자).
//   digitCells     다 찍힌 글자(app.fmt.full 의 결과)를 칸으로 나눈다: 자릿수 칸과 구분 기호 칸. 로케일의 묶음 규칙(인도식 12,34,567)과
//                  숫자 글자(아랍·데바나가리 숫자)를 그대로 따른다: 칸의 자리와 글자를 포맷 결과에서 읽기 때문이다.
//   rollAt         자릿수 칸 하나가 진행률 p 에서 어디까지 굴렀는지(슬롯머신식: 왼쪽 칸부터 차례로 멈춘다).
import { clamp, lerp, outCubic, outExpo } from '../util/ease.js';

// 진행률 0..1 에서 보여 줄 값(정수). 끝으로 갈수록 느려지고, 1 에서 정확히 target 이 된다.
export function countAt(target, progress, easing = outExpo) {
  const p = clamp(progress);
  return p >= 1 ? target : Math.floor(target * easing(p));
}

// 로케일의 숫자 글자 열 개를 포매터에서 얻는다: ['0', … '9'] 또는 ['٠', … '٩'].
export function digitGlyphs(full) {
  const out = [];
  for (let d = 0; d < 10; d++) out.push(full(d));
  return out;
}

// 다 찍힌 글자를 칸으로 나눈다 → { cells: [{ ch, digit(0..9, 구분 기호는 -1), index(왼쪽부터 센 자릿수 칸 번호, 구분 기호는 -1) }], digits(자릿수 칸 수) }
// 구분 기호 칸의 lead 는 그 왼쪽에 있는 자릿수 칸의 번호다(그 칸이 나타날 때 함께 나타난다).
export function digitCells(text, glyphs) {
  const cells = [];
  let index = 0;
  for (const ch of text) {
    const digit = glyphs.indexOf(ch);
    cells.push({ ch, digit, index: digit >= 0 ? index++ : -1, lead: Math.max(0, index - 1) });
  }
  return { cells, digits: index };
}

export const LOCK_FIRST = 0.42; // 맨 왼쪽 칸이 멈추는 시점(전체 길이에 대한 비율). 맨 오른쪽 칸은 1 에서 멈춘다.

// 자릿수 칸의 바퀴 위치. 정수 부분을 10 으로 나눈 나머지가 지금 보이는 숫자, 소수 부분이 다음 숫자로 넘어가는 정도다.
//   digit: 마지막에 설 숫자 · index: 왼쪽부터 센 칸 번호 · count: 자릿수 칸 수 · progress: 0..1
//   멈춘 뒤에는 정확히 digit 이다. 오른쪽 칸일수록 더 오래, 더 많이 돈다.
export function rollAt(digit, index, count, progress) {
  const lock = count > 1 ? lerp(LOCK_FIRST, 1, index / (count - 1)) : 1;
  const p = clamp(progress / lock);
  if (p >= 1) return digit;
  const steps = 9 + Math.min(index, 12) * 2.5;
  return digit - steps * (1 - outCubic(p));
}

// 바퀴 위치 → 보이는 숫자 0..9
export const wheelDigit = (position) => ((Math.floor(position) % 10) + 10) % 10;
