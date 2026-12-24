// 토큰 줄 위에 눕혀 보는 "자" 들: 그 거리에 무엇이 있는지 알려 주는 이름난 길이. 도시 · 지방 레이어가 줄 위의 눈금과 라벨로 그린다.
// 값과 출처는 data/facts.js 의 것이다. digits = 설명에서 보여 줄 유효숫자. 사다리(app.journey.stages)에 같은 거리가 이미 있으면 레이어가 건너뛴다.
import { FACTS } from '../data/facts.js';

const mark = (id, layer, fact, digits) => ({ id, layer, m: FACTS[fact].value, digits, source: FACTS[fact].source });
export const MARKS = Object.freeze([
  mark('burj', 'city', 'burjKhalifaHeight', 4),
  mark('everest', 'city', 'everestHeight', 6),
  mark('marathon', 'region', 'marathonLength', 5),
].map(Object.freeze));

// 사다리에 거의 같은 거리(로그로 0.04 이내)의 단계가 있으면 겹치는 것으로 본다
export function clashes(m, stages) {
  const log = Math.log10(m);
  for (let i = 0; i < stages.length; i++) if (Math.abs(stages[i].log - log) < 0.04) return true;
  return false;
}
// 곧게 뻗은 줄이 거리 d 에서 지면보다 얼마나 높은가 (지구 중심 쪽으로 잰 높이). 단위는 d · radius 와 같다.
export const heightAbove = (d, radius) => Math.sqrt(radius * radius + d * d) - radius;
