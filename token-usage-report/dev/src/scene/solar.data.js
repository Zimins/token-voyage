// 태양계 레이어의 수치와 출처. 공용 수치(AU · 태양 · 지구 · 달)는 data/world.js 것을 쓰고, 여기에는 이 레이어만 쓰는 것을 둔다.
// 길이는 미터. 행성의 자리는 solar.ephemeris.js 가 계산한다.

const KM = 1000;
export const SRC_FACTS = 'NASA Planetary Fact Sheet (NSSDCA)';
export const SRC_ELEMENTS = 'JPL Solar System Dynamics, Approximate Positions of the Planets';
export const SRC_HORIZONS = 'NASA/JPL Horizons';
export const SRC_VOYAGER = 'NASA/JPL Voyager mission status; JPL Horizons';
export const SRC_BELTS = 'NASA Solar System Exploration';

// radius: 평균 반지름. minEarth: 지구와 가장 가까울 때의 거리(NASA 행성 자료표의 "Distance from Earth, Minimum") — 여정 사다리가 쓰는 수.
// size: 표지 점의 지름(CSS px). show: 이름표가 보이는 배율 구간(view.log 의 rangeFade 네 값).
export const BODIES = Object.freeze([
  { id: 'mercury', radius: 2439.7 * KM, minEarth: 77.3e9, color: '#b9b2a8', size: 13, priority: 50, show: [10.6, 10.9, 11.4, 11.6] },
  { id: 'venus', radius: 6051.8 * KM, minEarth: 38.2e9, color: '#ecdcae', size: 16, priority: 58, show: [10.4, 10.7, 11.55, 11.75] },
  { id: 'mars', radius: 3389.5 * KM, minEarth: 54.6e9, color: '#e8794c', size: 15, priority: 62, show: [10.6, 10.9, 11.8, 12.0] },
  { id: 'jupiter', radius: 69911 * KM, minEarth: 588.5e9, color: '#dcb88f', size: 24, priority: 76, show: [11.3, 11.6, 12.75, 13.0] },
  { id: 'saturn', radius: 58232 * KM, minEarth: 1205.5e9, color: '#e6d09b', size: 22, priority: 74, show: [11.6, 11.9, 12.95, 13.15] },
  { id: 'uranus', radius: 25362 * KM, minEarth: 2580.6e9, color: '#a6dcd4', size: 18, priority: 70, show: [11.9, 12.2, 13.05, 13.25] },
  { id: 'neptune', radius: 24622 * KM, minEarth: 4319.0e9, color: '#5f86ff', size: 18, priority: 72, show: [12.0, 12.3, 13.1, 13.3] },
  { id: 'pluto', radius: 1188.3 * KM, minEarth: 4284.7e9, color: '#cdb7a2', size: 12, priority: 48, show: [12.2, 12.5, 13.05, 13.25] },
]);
export const EARTH_MARK = Object.freeze({ color: '#6fa9ff', size: 17 });
export const SUN_MARK = Object.freeze({ core: '#fff7e6', halo: '#ffdfa6' });
// 태양계 레이어(13.3~13.6 에 꺼진다)와 별 레이어(13.2~13.5 에 켜진다)의 밝기가 같아지는(각 0.74) 배율. 같은 자리의 이름표(태양 · 태양권 계면 · 보이저)는
// 여기서 한 번에 넘긴다: 서서히 겹치면 같은 이름표가 둘로 보인다.
export const HANDOVER = 13.4;
// 태양권 계면 이름표의 자리(황경). 화면에서 먼 쪽 오른쪽 위: 아래쪽에는 여정의 고리 이름표가 오고, 세로 화면에서는 좌우 끝이 잘린다.
// 두 레이어가 같은 자리를 써야 넘길 때 움직이지 않는다.
export const HELIOPAUSE_LABEL_LON = 305;

// 소행성대: 주대의 안쪽·바깥 가장자리는 목성과의 4:1 · 2:1 공명(커크우드 틈) 2.06 AU · 3.27 AU. gaps = 그 사이의 3:1 · 5:2 · 7:3 틈.
export const ASTEROID_BELT = Object.freeze({ inner: 2.06, outer: 3.27, gaps: [2.50, 2.82, 2.95] });
// 카이퍼대: 해왕성 궤도(30 AU)에서 약 50 AU 까지 (NASA). 그 밖은 흩어진 원반.
export const KUIPER_BELT = Object.freeze({ inner: 30, outer: 50, scattered: 150 });

// 태양권: 말단 충격파와 태양권 계면. 보이저가 실제로 지나간 거리다(경계는 태양 활동에 따라 움직인다).
export const HELIOSPHERE = Object.freeze({
  terminationShock: 94,      // AU — 보이저 1호, 2004년 12월 (2호는 2007년 8월에 84 AU)
  heliopause: 121.6,         // AU — 보이저 1호, 2012-08-25 (NASA: "약 122 AU")
  heliopauseVoyager2: 119.0, // AU — 보이저 2호, 2018-11-05
  crossed1: '2012-08-25', crossed2: '2018-11-05',
});

// 보이저: 거리는 JPL Horizons 의 2026-12-23 00:00 UT 값(기하 거리). 방향(태양 중심 J2000 황경·황위)은 Horizons 거리 두 날의 차이에서
// 구한 값을 0.5° 로 반올림한 것으로, 알려진 진행 방향(1호: 뱀주인자리, 황위 약 +35° / 2호: 공작자리 쪽, 황위 약 -38°)과 맞는다.
export const SPACECRAFT_DATE = '2026-12-23';
export const VOYAGER_1 = Object.freeze({ fromEarth: 25956391804 * KM, fromSunAu: 172.726, lon: 257.5, lat: 35.3, pathFromAu: 9.6, launched: '1977-09-05', lightDay: '2026-11-18', lightHours: 24.05 });
export const VOYAGER_2 = Object.freeze({ fromEarth: 21771188972 * KM, fromSunAu: 144.807, lon: 291.0, lat: -38.4, pathFromAu: 30.1, launched: '1977-08-20', lightHours: 20.17 });
