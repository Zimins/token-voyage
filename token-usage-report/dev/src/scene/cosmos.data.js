// 우주 레이어의 수치와 출처 (순수 상수). 거리의 단위는 m, 방향은 적도좌표(J2000: 적경 시, 적위 도).
// 주의: 출처는 문헌 표기다. 이 값들은 네트워크 없이 적었으므로 원문을 다시 열어 대조하지 못했다(보고서에 적어 둔다).
// 사다리(data/ladder.js)에 있는 거리(안드로메다 · 처녀자리 은하단 · 관측 가능한 우주)는 레이어가 사다리 값을 먼저 쓴다: 고리와 같은 자리에 놓이게.
// 화면의 거리는 유효숫자 두 자리로 줄여 쓴다(cosmos.js 의 sig): 은하와 은하단까지의 거리는 그 이상 정밀하게 알려져 있지 않고, 사다리 값과 문헌 값의 차이도 그 안에 든다.
import { LIGHT_YEAR } from '../data/world.js';

export const MLY = 1e6 * LIGHT_YEAR;
// 거리를 유효숫자 digits 자리로 줄인다(광년으로 센 값을 반올림): 은하까지의 거리를 아는 만큼만 적는다
export const sig = (m, digits = 2) => {
  const ly = m / LIGHT_YEAR;
  if (!(ly > 0)) return m;
  const p = 10 ** (Math.floor(Math.log10(ly)) - digits + 1);
  return Math.round(ly / p) * p * LIGHT_YEAR;
};

// 국부 은하군의 큰 은하들. incl = 시선과 원반 법선 사이의 각, pa = 장축의 방위각(북에서 동으로), radius = 그리는 반경.
export const LOCAL_GROUP = {
  diameter: 1e7 * LIGHT_YEAR,
  source: 'NASA: the Local Group is about 10 million light-years across',
  galaxies: [
    { id: 'andromeda', ladder: 'andromeda', ra: 0.71231, dec: 41.2692, m: 2.5 * MLY, radius: 76000 * LIGHT_YEAR, incl: 77, pa: 38, kind: 'spiral', count: 760,
      source: 'NASA Hubble Messier catalog, M31: about 2.5 million light-years; Riess et al. 2012, ApJ 745, 156 (752 ± 27 kpc); inclination and position angle: de Vaucouleurs et al. 1991 (RC3)' },
    { id: 'triangulum', ra: 1.56414, dec: 30.6602, m: 2.73 * MLY, radius: 30000 * LIGHT_YEAR, incl: 54, pa: 23, kind: 'spiral', count: 340,
      source: 'Bonanos et al. 2006, ApJ 652, 313 (M33 at about 840 kpc; published values range from 2.4 to 3.1 million light-years)' },
    { id: 'lmc', ra: 5.3929, dec: -69.7561, m: 163000 * LIGHT_YEAR, radius: 7000 * LIGHT_YEAR, incl: 35, pa: 122, kind: 'irregular', count: 300,
      source: 'Pietrzyński et al. 2013, Nature 495, 76 (49.97 kpc)' },
    { id: 'smc', ra: 0.8791, dec: -72.8286, m: 203000 * LIGHT_YEAR, radius: 3500 * LIGHT_YEAR, incl: 60, pa: 45, kind: 'irregular', count: 150,
      source: 'Graczyk et al. 2014, ApJ 780, 59 (62.1 kpc)' },
  ],
};

// 가까운 은하단과 초은하단의 중심. size = 그리는 무리의 반경, weight = 밝기·점 수의 몫.
export const CLUSTERS = [
  { id: 'virgo', ladder: 'virgo', ra: 12.5137, dec: 12.391, m: 53.8 * MLY, size: 7 * MLY, weight: 1.0, source: 'Mei et al. 2007, ApJ 655, 144 (16.5 ± 0.1 ± 1.1 Mpc, about 54 million light-years)' },
  { id: 'fornax', ra: 3.6417, dec: -35.45, m: 62 * MLY, size: 4 * MLY, weight: 0.5, source: 'Blakeslee et al. 2009, ApJ 694, 556 (20.0 Mpc)' },
  { id: 'centaurus', ra: 12.8133, dec: -41.31, m: 170 * MLY, size: 9 * MLY, weight: 0.8, source: 'Abell 3526, redshift 0.0114 (NED)' },
  { id: 'hydra', ra: 10.6117, dec: -27.53, m: 190 * MLY, size: 9 * MLY, weight: 0.7, source: 'Abell 1060, redshift 0.0126 (NED)' },
  { id: 'norma', ra: 16.2567, dec: -60.87, m: 220 * MLY, size: 12 * MLY, weight: 1.2, source: 'Abell 3627, redshift 0.0157 (Woudt et al. 2008, MNRAS 383, 445); the centre of the Great Attractor region' },
  { id: 'perseus', ra: 3.3301, dec: 41.512, m: 240 * MLY, size: 11 * MLY, weight: 1.0, source: 'Abell 426, redshift 0.0179 (NED)' },
  { id: 'leo', ra: 11.7408, dec: 19.833, m: 300 * MLY, size: 9 * MLY, weight: 0.7, source: 'Abell 1367, redshift 0.022 (NED)' },
  { id: 'coma', ra: 12.9933, dec: 27.981, m: 321 * MLY, size: 12 * MLY, weight: 1.3, source: 'Abell 1656, redshift 0.0231; about 99 Mpc (NED)' },
  { id: 'hercules', ra: 16.08, dec: 17.73, m: 500 * MLY, size: 12 * MLY, weight: 0.9, source: 'Abell 2151, redshift 0.0366 (NED)' },
  { id: 'shapley', ra: 13.4633, dec: -31.5, m: 650 * MLY, size: 22 * MLY, weight: 1.6, source: 'Abell 3558, redshift 0.048: the core of the Shapley Supercluster (Proust et al. 2006, A&A 447, 133)' },
];
// 빈 곳과 벽
export const BOOTES_VOID = { ra: 14.83, dec: 46, m: 700 * MLY, radius: 165 * MLY, source: 'Kirshner et al. 1981, ApJ 248, L57; about 330 million light-years across' };
export const LOCAL_VOID = { l: 18, b: 18, m: 75 * MLY, radius: 60 * MLY, source: 'Tully et al. 2008, ApJ 676, 184' };
export const SLOAN_WALL = { ra: [9.0, 14.0], dec: 3, m: 1040 * MLY, length: 1370 * MLY, source: 'Gott et al. 2005, ApJ 624, 463 (1.37 billion light-years long, about 1 billion light-years away)' };
// 초은하면의 북극 (은하좌표). 가까운 은하들은 이 면을 따라 납작하게 모여 있다.
export const SUPERGALACTIC_POLE = { l: 47.37, b: 6.32, source: 'de Vaucouleurs et al. 1991 (RC3)' };
export const LANIAKEA = { galaxies: 1e5, source: 'Tully et al. 2014, Nature 513, 71' };
export const CMB = { years: 380000, m: 46.5e9 * LIGHT_YEAR,
  source: 'Planck Collaboration 2020, A&A 641, A6 (recombination about 380,000 years after the Big Bang); Gott et al. 2005, ApJ 624, 463 (comoving radius of the observable universe 14.26 Gpc, 46.5 billion light-years)' };

// 거대 구조의 다섯 겹. radius = 채우는 반경, cell = 그물눈의 크기, from · to = 보이는 배율, threadFrom = 실이 나타나는 배율,
//   dot = 점이 2 px 남짓으로 보이는 배율, beads = 그물눈 하나 길이의 필라멘트에 놓는 은하 무리의 수,
//   taper = 가장자리가 흐려지기 시작하는 반경의 몫, rim = (가장 먼 겹) 가장 먼 빛의 색으로 물들기 시작하는 반경의 몫.
// 'local' 만 실제 은하단을 마디로 삼은 실제 크기의 그림이고(그물눈의 크기는 관측된 거시공동의 크기에 맞춘 어림이다),
// 더 큰 겹은 점 예산 안에서 무늬가 보이도록 그물눈을 키워 그렸다: 실제 크기로 관측 가능한 우주를 채우려면 필라멘트가 수백만 개 필요하다.
// 그래서 큰 겹은 '모양은 맞고 눈의 크기는 과장된' 그림이고, 화면의 라벨이 그렇게 적는다(cosmos.webSub).
// 겹마다 그물눈이 WEB_STEP 배 커지고, 안쪽 겹은 그 가장자리가 화면에 들어올 즈음 흐려지며 사라진다:
// 촘촘한 공이 성긴 그물 안에 든 것처럼 보이지 않고, 물러나는 동안 그물의 촘촘함이 크게 출렁이지 않는다.
export const WEB_STEP = 2.36;
const WEB_IDS = ['local', 'near', 'mid', 'wide', 'far'];
export const WEB_LEVELS = WEB_IDS.map((id, i) => {
  const k = WEB_STEP ** i, last = i === WEB_IDS.length - 1, to = 24.95 + i * Math.log10(WEB_STEP);
  const from = i === 0 ? 23.45 : to - Math.log10(WEB_STEP) - 0.55;
  return {
    id, radius: last ? 46500 * MLY : 1500 * MLY * k, cell: 250 * MLY * k, from, to: last ? 99 : to, threadFrom: i === 0 ? 24.2 : from + 0.12,
    dot: i === 0 ? 24.45 : last ? 26.6 : to - 0.35, beads: last ? 16 : 22, taper: last ? 1 : 0.62, rim: last ? 0.7 : 1, exact: i === 0,
  };
});
