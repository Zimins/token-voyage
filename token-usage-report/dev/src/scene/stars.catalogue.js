// 가까운 별과 이름난 밝은 별의 작은 목록. three 를 쓰지 않는다(테스트가 그대로 읽는다).
// 출처
//   · 가까운 계(알타이르의 16.7광년 안): RECONS(Research Consortium On Nearby Stars) "The 100 Nearest Star Systems" 의 순서와 시차 거리.
//     그 목록 뒤에 시차가 다시 재어진 것(SCR 1845-6357 · DENIS 1048-3956 · UGPS 0722-0540 · DENIS 0255-4700)은 Gaia DR3 · 발견 논문의 값.
//     빠짐없는 목록은 아니다: 최근에 발견된 가장 어두운 갈색 왜성 몇은 들어 있지 않다. 화면에서 "가장 가까운 N개"라고 말하지 않는다.
//   · 밝은 별: Hipparcos 새 환산(van Leeuwen 2007)의 시차 거리. 분광형과 J2000 위치는 SIMBAD(CDS)
//   · 프록시마·TRAPPIST-1: Gaia DR3. 성단·성운: 히아데스 153광년 · 플레이아데스 444광년(Gaia), 오리온 대성운 약 1 344광년(VLBA 시차)
// 값은 표시용으로 반올림했다: 적경 0.1분, 적위 1′, 거리 유효숫자 3~4자리. 쌍성·다중성계는 한 점이다(주성의 분광형).
// 거리가 불확실한 것(베텔게우스 · 데네브 · 알닐람 · 북극성 · 오리온 대성운)은 uncertain 으로 표시해 설명에서 "약"이라고 말한다.
// 행: [id, 적경 시, 적경 분, 적위 도(부호 포함), 적위 분, 거리(광년), 분광형, 이름표 우선순위(0 = 이름표 없음)]
const ROWS = [
  // ── 가까운 계 (가까운 순)
  ['proxima', 14, 29.7, -62, 41, 4.2465, 'M5.5V', 78],
  ['alphaCentauri', 14, 39.6, -60, 50, 4.37, 'G2V', 92],
  ['barnard', 17, 57.8, 4, 42, 5.96, 'M4V', 74],
  ['luhman16', 10, 49.3, -53, 19, 6.50, 'L8', 52],
  ['wise0855', 8, 55.2, -7, 15, 7.43, 'Y4', 0],
  ['wolf359', 10, 56.5, 7, 1, 7.86, 'M6V', 56],
  ['lalande21185', 11, 3.3, 35, 58, 8.31, 'M2V', 0],
  ['sirius', 6, 45.1, -16, 43, 8.60, 'A1V', 90],
  ['luyten7268', 1, 39.0, -17, 57, 8.73, 'M5.5V', 0],
  ['ross154', 18, 49.8, -23, 50, 9.70, 'M3.5V', 0],
  ['ross248', 23, 41.9, 44, 10, 10.30, 'M5.5V', 0],
  ['epsilonEridani', 3, 32.9, -9, 27, 10.47, 'K2V', 64],
  ['lacaille9352', 23, 5.9, -35, 51, 10.72, 'M0.5V', 0],
  ['ross128', 11, 47.7, 0, 48, 11.01, 'M4V', 0],
  ['ezAquarii', 22, 38.6, -15, 18, 11.11, 'M5V', 0],
  ['cygni61', 21, 6.9, 38, 45, 11.40, 'K5V', 0],
  ['procyon', 7, 39.3, 5, 13, 11.46, 'F5IV', 76],
  ['struve2398', 18, 42.8, 59, 38, 11.49, 'M3V', 0],
  ['groombridge34', 0, 18.4, 44, 1, 11.62, 'M1.5V', 0],
  ['dxCancri', 8, 29.8, 26, 47, 11.68, 'M6.5V', 0],
  ['epsilonIndi', 22, 3.4, -56, 47, 11.87, 'K5V', 0],
  ['tauCeti', 1, 44.1, -15, 56, 11.91, 'G8.5V', 66],
  ['gliese1061', 3, 36.0, -44, 31, 11.98, 'M5.5V', 0],
  ['yzCeti', 1, 12.5, -17, 0, 12.11, 'M4.5V', 0],
  ['luytensStar', 7, 27.4, 5, 14, 12.35, 'M3.5V', 0],
  ['teegarden', 2, 53.0, 16, 53, 12.50, 'M7V', 0],
  ['kapteyn', 5, 11.7, -45, 1, 12.83, 'M1V', 0],
  ['lacaille8760', 21, 17.3, -38, 52, 12.95, 'M0V', 0],
  ['scr1845', 18, 45.1, -63, 58, 13.05, 'M8.5V', 0],
  ['kruger60', 22, 28.0, 57, 42, 13.07, 'M3V', 0],
  ['denis1048', 10, 48.2, -39, 56, 13.19, 'M8.5V', 0],
  ['ross614', 6, 29.4, -2, 49, 13.36, 'M4.5V', 0],
  ['ugps0722', 7, 22.5, -5, 41, 13.4, 'T9', 0],
  ['wolf1061', 16, 30.3, -12, 40, 14.05, 'M3V', 0],
  ['vanMaanen', 0, 49.2, 5, 23, 14.07, 'DZ7', 0],
  ['wolf424', 12, 33.3, 9, 1, 14.05, 'M5.5V', 0],
  ['gliese1', 0, 5.4, -37, 21, 14.17, 'M1.5V', 0],
  ['tzArietis', 2, 0.2, 13, 3, 14.58, 'M4.5V', 0],
  ['gj1245', 19, 53.9, 44, 25, 14.81, 'M5.5V', 0],
  ['gliese687', 17, 36.4, 68, 20, 14.84, 'M3V', 0],
  ['gliese674', 17, 28.7, -46, 54, 14.84, 'M2.5V', 0],
  ['lhs292', 10, 48.2, -11, 20, 14.90, 'M6.5V', 0],
  ['gliese440', 11, 45.7, -64, 50, 15.1, 'DQ6', 0],
  ['gliese876', 22, 53.3, -14, 16, 15.2, 'M3.5V', 0],
  ['gj1002', 0, 6.7, -7, 32, 15.8, 'M5.5V', 0],
  ['lhs288', 10, 44.4, -61, 13, 15.8, 'M5.5V', 0],
  ['gliese412', 11, 5.5, 43, 32, 15.8, 'M1V', 0],
  ['groombridge1618', 10, 11.4, 49, 27, 15.9, 'K7V', 0],
  ['denis0255', 2, 55.1, -47, 1, 15.9, 'L8', 0],
  ['adLeonis', 10, 19.6, 19, 52, 16.2, 'M3V', 0],
  ['gliese832', 21, 33.6, -49, 1, 16.2, 'M1.5V', 0],
  ['eridani40', 4, 15.3, -7, 39, 16.3, 'K0.5V', 0],
  ['gliese682', 17, 37.1, -44, 19, 16.3, 'M3.5V', 0],
  ['evLacertae', 22, 46.8, 44, 20, 16.5, 'M3.5V', 0],
  ['ophiuchi70', 18, 5.5, 2, 30, 16.6, 'K0V', 0],
  ['altair', 19, 50.8, 8, 52, 16.7, 'A7V', 72],
  // ── 이름난 밝은 별과 지형지물 (가까운 순)
  ['vega', 18, 36.9, 38, 47, 25.0, 'A0V', 84],
  ['fomalhaut', 22, 57.7, -29, 37, 25.1, 'A3V', 60],
  ['pollux', 7, 45.3, 28, 2, 33.8, 'K0III', 0],
  ['arcturus', 14, 15.7, 19, 11, 36.7, 'K1.5III', 76],
  ['trappist1', 23, 6.5, -5, 2, 40.7, 'M8V', 70],
  ['capella', 5, 16.7, 46, 0, 42.9, 'G3III', 68],
  ['castor', 7, 34.6, 31, 53, 51, 'A1V', 0],
  ['aldebaran', 4, 35.9, 16, 31, 65.3, 'K5III', 72],
  ['regulus', 10, 8.4, 11, 58, 79.3, 'B8IV', 0],
  ['achernar', 1, 37.7, -57, 14, 139, 'B6V', 0],
  ['hyades', 4, 27.0, 15, 52, 153, 'cluster', 66],
  ['spica', 13, 25.2, -11, 10, 250, 'B1V', 60],
  ['canopus', 6, 24.0, -52, 42, 310, 'A9II', 74],
  ['polaris', 2, 31.8, 89, 16, 433, 'F7Ib', 80, true],
  ['pleiades', 3, 47.4, 24, 7, 444, 'cluster', 78],
  ['antares', 16, 29.4, -26, 26, 550, 'M1.5Iab', 70],
  ['betelgeuse', 5, 55.2, 7, 24, 550, 'M1Ia', 86, true],
  ['rigel', 5, 14.5, -8, 12, 860, 'B8Ia', 76],
  ['orionNebula', 5, 35.3, -5, 23, 1344, 'nebula', 88, true],
  ['alnilam', 5, 36.2, -1, 12, 2000, 'B0Ia', 0, true],
  ['deneb', 20, 41.4, 45, 17, 2600, 'A2Ia', 82, true],
];

// 분광형 → 색(별빛의 색온도를 조금 과장)과 표지 크기(CSS px). 밝은 거성일수록 크게.
const TINT = { O: '#9db4ff', B: '#aac0ff', A: '#d3deff', F: '#f6f4ff', G: '#fff0d2', K: '#ffcf96', M: '#ffa878', L: '#d9785a', T: '#c06a6a', Y: '#a8606e', D: '#dfe8ff' };
export function starLook(type) {
  if (type === 'cluster') return { color: '#bfd0ff', size: 24 };
  if (type === 'nebula') return { color: '#ff9fb4', size: 26 };
  const cls = type[0], giant = /I/.test(type.slice(1)) && !/V/.test(type), supergiant = /I[ab]/.test(type);
  const dwarf = { O: 22, B: 21, A: 20, F: 18, G: 17, K: 15, M: 12.5, L: 9.5, T: 9, Y: 9, D: 9.5 }[cls] ?? 12;
  return { color: TINT[cls] ?? '#ffffff', size: supergiant ? 27 : giant ? 23 : dwarf };
}

export const STARS = Object.freeze(ROWS.map(([id, raH, raM, decD, decM, ly, type, priority, uncertain = false]) => Object.freeze({
  id, ra: raH + raM / 60, dec: (decD < 0 || Object.is(decD, -0) ? -1 : 1) * (Math.abs(decD) + decM / 60), ly, type, priority, uncertain,
})));
export const NEAREST_COUNT = ROWS.findIndex((r) => r[0] === 'vega'); // 그 앞이 가까운 계
export const SRC_NEAR = 'RECONS, The 100 Nearest Star Systems; SIMBAD (CDS)';
export const SRC_BRIGHT = 'Hipparcos, the New Reduction (van Leeuwen 2007); SIMBAD (CDS)';
export const SRC_GAIA = 'Gaia DR3 (ESA)';

// 오르트 구름: 안쪽 가장자리 2 000~5 000 AU, 바깥 가장자리 10 000~100 000 AU (NASA). 직접 관측된 적은 없고 모형이 추정한 범위다.
export const OORT = Object.freeze({ inner: 2000, innerEdgeOuter: 20000, outer: 100000 });
export const SRC_OORT = 'NASA Solar System Exploration, Oort Cloud';
// 세드나: 카이퍼대 바깥의 분리 천체. 무게중심 기준 궤도 요소(반올림): JPL Small-Body Database.
export const SEDNA = Object.freeze({ a: 506, e: 0.8496, i: 11.93, node: 144.25, peri: 311.35, M: 358.3, periodYears: 11400 });
export const SRC_SEDNA = 'JPL Small-Body Database, 90377 Sedna';
export const PARSEC = 3.0856775814913673e16; // m (IAU 2015: 648 000/π AU)
