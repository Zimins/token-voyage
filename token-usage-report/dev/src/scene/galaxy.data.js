// 우리은하 모형에 쓰는 수치와 출처. three 를 쓰지 않는 순수 자료다 (tools/galaxy.test.mjs 가 그대로 읽는다).
// 태양–은하 중심 거리(R0)와 원반 반경은 data/world.js 의 GALAXY 를 쓰고, 여기 값은 모두 R0 에 대한 비로 바꿔 쓴다:
// 사다리 값이 바뀌어도 태양은 언제나 모형의 같은 자리(국부 팔의 안쪽 가장자리)에 있다.
// 주의: 아래 출처는 문헌 표기다. 이 작업 중에는 네트워크를 쓰지 않았으므로 원문을 다시 열어 확인하지는 못했다.
import { LIGHT_YEAR } from '../data/world.js';

export const KPC = 3.0856775814913673e19;  // m (IAU 2015: 648000/π au)
export const R0_KPC = 8.178;               // 모형의 kpc 값을 R0 비로 바꾸는 기준. source: GRAVITY Collaboration 2019, A&A 625, L10 (8178 ± 13 ± 22 pc)

// 나선팔: 로그 나선 r = r0 · exp(tan(pitch) · θ). θ 는 은하 중심에서 본 방위(태양 = 0, 은하 북극에서 보아 반시계 방향이 +).
// 은하는 북극에서 보아 시계 방향으로 돌고 팔은 끌려가는(trailing) 모양이라 θ 가 늘수록 반경이 커진다.
//   r0Kpc = θ = 0(태양 방위)에서의 반경 · startKpc = 팔이 시작하는 반경 · weight = 별의 몫
export const ARMS = {
  pitchDeg: 12.5,
  source: 'four-arm logarithmic spiral, pitch about 12–13°: Vallée 2008, AJ 135, 1301; arm radii near the Sun after Reid et al. 2019, ApJ 885, 131 (Scutum–Centaurus about 5 kpc, Sagittarius–Carina about 7, Perseus about 10, Outer about 13–14 kpc)',
  list: [
    { id: 'scutum', r0Kpc: 5.05, startKpc: 4.55, weight: 1.0, major: true },     // 방패–센타우루스 팔: 막대의 가까운 쪽 끝에서 시작
    { id: 'sagittarius', r0Kpc: 6.9, startKpc: 3.4, weight: 0.62, major: false },  // 궁수–용골 팔 (Reid 2019 의 팔 맞춤에서 태양 방위의 반경 6.87 kpc)
    { id: 'perseus', r0Kpc: 10.14, startKpc: 4.55, weight: 1.0, major: true },   // 페르세우스 팔: 막대의 먼 쪽 끝에서 시작
    { id: 'outer', r0Kpc: 3.57, startKpc: 3.3, weight: 0.55, major: false },     // 직각자 팔 → 한 바퀴 돌아 바깥 팔 (태양 방위에서 3.6 과 14.4 kpc)
  ],
};
// 국부 팔(오리온 팔): 태양이 그 안쪽 가장자리에 있는 짧은 팔. betaDeg 는 Reid 의 방위(은하 회전 방향이 +) = −θ.
export const LOCAL_ARM = {
  rKinkKpc: 8.26, betaKinkDeg: 9, pitchDeg: 11.4, betaRangeDeg: [-8, 34], widthKpc: 0.31,
  widthM: 3500 * LIGHT_YEAR, lengthM: 20000 * LIGHT_YEAR,
  source: 'Reid et al. 2019, ApJ 885, 131 (Local arm: R = 8.26 kpc at azimuth 9°, pitch 11.4°, azimuth −8° to 34°); width about 3,500 light-years and length about 20,000 light-years as summarised at en.wikipedia.org/wiki/Orion_Arm (Xu et al. 2013, 2016)',
};
// 막대와 팽대부
export const BAR = {
  halfLengthKpc: 5.0, angleDeg: 28, sigmaShortKpc: 0.62, sigmaZKpc: 0.4, bulgeSigmaKpc: 0.85,
  source: 'Wegg, Gerhard & Portail 2015, MNRAS 450, 4050: long bar half-length 5.0 ± 0.2 kpc, 28–33° from the Sun–centre line, near end at positive longitude',
};
// 원반의 크기 (kpc)
export const DISC = {
  scaleLengthKpc: 2.6, armScaleLengthKpc: 4.4, thinHeightKpc: 0.3, youngHeightKpc: 0.1, armWidthKpc: 0.34, armWidthSlope: 0.042, warpStartKpc: 10,
  source: 'Bland-Hawthorn & Gerhard 2016, ARA&A 54, 529 (thin-disc scale length 2.6 ± 0.5 kpc, scale height 300 pc); arm width 0.34 kpc near the Sun growing about 42 pc per kpc: Reid et al. 2019. The flatter profile of the arm stars (4.4 kpc) is an artistic choice so that the outer arms stay visible',
};
export const SGR_A = {
  solarMasses: 4.3e6,
  source: 'GRAVITY Collaboration 2022, A&A 657, L12: Sagittarius A* 4.297 × 10^6 solar masses',
};
export const R0_SOURCE = 'GRAVITY Collaboration 2019, A&A 625, L10: distance to the galactic centre 8178 ± 13 (stat) ± 22 (sys) pc, about 26,700 light-years';
export const DISC_SOURCE = 'NASA Imagine the Universe: the Milky Way is about 100,000 light-years across';
export const STAR_COUNT = { low: 1e11, high: 4e11, source: 'NASA Imagine the Universe (about 100 billion); en.wikipedia.org/wiki/Milky_Way (100–400 billion)' };

// 팔을 짚어 주는 이름난 성운: 은경·은위(도)와 거리. 위치는 data/world.js 의 galacticToLocal 로 구한다.
export const LANDMARKS = [
  { id: 'orionNebula', l: 209.01, b: -19.38, m: 1344 * LIGHT_YEAR, source: 'en.wikipedia.org/wiki/Orion_Nebula: 1,344 ± 20 light-years (Menten et al. 2007: 414 ± 7 pc)' },
  { id: 'crab', l: 184.56, b: -5.78, m: 6500 * LIGHT_YEAR, source: 'en.wikipedia.org/wiki/Crab_Nebula: 6,500 ± 1,600 light-years' },
  { id: 'eagle', l: 16.95, b: 0.79, m: 5700 * LIGHT_YEAR, source: 'en.wikipedia.org/wiki/Eagle_Nebula: 5,700 ± 400 light-years (Kuhn et al. 2019)' },
];
