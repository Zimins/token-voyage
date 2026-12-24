// 탐색 모드가 보기 배율을 "사람 말"로 풀 때 쓰는 속도 (m/s). 어림값이라 화면에서도 "약"이라고 밝힌다.
// 모양은 data/facts.js 와 같다: PACES.<name> = { value, source }.
import { FACTS } from './facts.js';

export const PACES = {
  walk: { value: 1.4, source: 'typical adult walking speed, about 1.4 m/s (5 km/h); a round figure' },
  drive: { value: 100 / 3.6, source: 'a car at a steady 100 km/h with no stops; a round figure, not a measurement' },
  fly: { value: 900 / 3.6, source: 'typical jet airliner cruise speed, about 900 km/h; a round figure' },
  light: { value: FACTS.speedOfLight.value, source: FACTS.speedOfLight.source },
};
