// 여정의 단계: 화면 앞 50 cm 부터 관측 가능한 우주의 끝까지. 조사하고 다시 검증한 값이다 (표는 SOURCES.md).
// 모양: { id, m, group, measure, source, url?, asOf?, estimate?, variants? }
//   m        미터. 토큰 수 = m × 100 (토큰 하나 = 1 cm).
//   group    그 거리를 화면에 채웠을 때 보이는 장면 레이어 id.
//   measure  이 숫자가 무엇인지: 'size'(무엇의 크기) · 'distance'(여기서 거기까지) · 'height'(땅에서 위로).
//            화면 이름(i18n journey.stage.<id>)도 같은 뜻으로 쓴다: "~을 가로질러" · "~까지" · "~ 높이".
//   estimate 재서 얻은 값이 아니라 어림한 대표값이면 true.
//   variants[국가코드] = 그 나라에서는 이 단계 자리에 대신 서는 도시 쌍 { m, measure: 'distance', from, to, fromAt, toAt, source }.
//            id 는 자리의 것 그대로이고 이름 키만 journey.stage.<id>.<국가코드> 로 바뀐다 (journey.js 의 stage.variant 로 구분).
//            그러니 id 에 뜻을 거는 코드(그림 · 아이콘)는 stage.variant 가 있으면 "도시 쌍"으로 다뤄야 한다.
// 간격 규칙 (tools/worlddata.test.mjs 가 나라마다 확인한다): 이웃 단계는 1.5배 이상 떨어지고,
//   달까지는 5배, 그 너머는 10배보다 벌어지지 않는다. 도시 쌍이 나라마다 300 km 에서 7,400 km 까지 달라서
//   한 자리에 다 넣을 수 없다. 그래서 가까운 일반 단계(iss · country · leo · continent) 자리를 대신하게 했다.
// 행성은 "보통 가장 가까울 때" 값이다 (NASA: 충 · 내합 때의 평균 거리). 최솟값이 아니다.
// 해왕성 너머는 태양에서 잰 거리다 (지구에서 잰 값과 1 au 안쪽으로 같다).
// 사용자가 말한 순서(컴퓨터 · 집 · 동네 · 마을 · 도시 · 나라 · 지구 · 태양계 · 은하)는 저마다 제 이름을 가진 단계다:
//   screen · home · neighbourhood · village · city · country · earth-diameter · solar-system · milky-way.

export const RETRIEVED = '2026-12-23'; // 출처를 마지막으로 열어 본 날. asOf 가 따로 없으면 이 날 기준이다.

const AU = 1.495978707e11;
const NSSDC = (body) => `https://nssdc.gsfc.nasa.gov/planetary/factsheet/${body}fact.html`;
const TYPICAL = 'Typical size, a round figure with no published measurement';
const GC = 'great-circle distance between the two centres (Wikipedia coordinates, mean Earth radius 6,371.0088 km)';
// 도시 쌍: 좌표는 [위도, 경도] (북 · 동이 +), 거리는 대권 거리(미터)
const pair = (from, fromAt, to, toAt, m, note = '') => ({
  m, measure: 'distance', from, to, fromAt, toAt,
  source: `${from} to ${to}: ${m / 1000} km, ${GC}${note ? `. ${note}` : ''}`,
});
// 나라 코드 → 도시 쌍. 프로토타입이 없는 객체라 variants['constructor'] 같은 조회에 걸리는 것이 없다.
const byCountry = (map) => Object.freeze(Object.assign(Object.create(null), map));

export const LADDER = [
  // ── 사람 크기: 대부분 어림한 대표값
  { id: 'screen', m: 0.5, group: 'desk', measure: 'distance', estimate: true, source: 'OSHA Computer Workstations eTool: preferred viewing distance 50–100 cm; the near end', url: 'https://www.osha.gov/etools/computer-workstations/components/monitors' },
  { id: 'desk', m: 1.5, group: 'desk', measure: 'size', estimate: true, source: `${TYPICAL}: the width of a desk` },
  { id: 'room', m: 4, group: 'home', measure: 'size', estimate: true, source: `${TYPICAL}: a room, wall to wall` },
  { id: 'home', m: 10, group: 'home', measure: 'size', estimate: true, source: `${TYPICAL}: a home of about 100 m², end to end` },
  { id: 'building', m: 30, group: 'home', measure: 'height', estimate: true, source: 'Convention of about 3 m per storey × 10 storeys (Wikipedia, Storey); real buildings vary', url: 'https://en.wikipedia.org/wiki/Storey' },
  { id: 'street', m: 100, group: 'street', measure: 'size', estimate: true, source: `${TYPICAL}: one street block, end to end` },
  { id: 'neighbourhood', m: 500, group: 'street', measure: 'size', estimate: true, source: `${TYPICAL}: a neighbourhood, about a six-minute walk across` },
  { id: 'village', m: 2e3, group: 'city', measure: 'size', estimate: true, source: `${TYPICAL}: a village or small town` },
  { id: 'town', m: 5e3, group: 'city', measure: 'size', estimate: true, source: `${TYPICAL}: a town, or one district of a city` },
  { id: 'city', m: 2e4, group: 'city', measure: 'size', estimate: true, source: 'Typical size, a round figure: 13 computed crossings of large cities run 10–31 km, median about 20 km (great circle, Wikipedia coordinates)' },
  { id: 'metro', m: 5e4, group: 'region', measure: 'size', estimate: true, source: 'Typical size, a round figure: airport to airport is 45 km in Shanghai, 60 km in Tokyo, 65 km in Beijing, 70 km in Moscow (great circle, Wikipedia coordinates)' },
  { id: 'karman', m: 1e5, group: 'region', measure: 'height', source: 'FAI definition of where space begins (the Kármán line): 100 km above mean sea level, as quoted by Wikipedia; the United States uses 50 miles', url: 'https://en.wikipedia.org/wiki/K%C3%A1rm%C3%A1n_line' },
  {
    id: 'iss', m: 4e5, group: 'region', measure: 'height', asOf: '2026-12', estimate: true,
    source: 'NASA: the International Space Station orbits at an average altitude of approximately 250 miles (about 400 km); a round figure, it was 412–421 km up in December 2026',
    url: 'https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-the-international-space-station/',
    variants: byCountry({
      KR: pair('Seoul', [37.56, 126.99], 'Busan', [35.18, 129.075], 323800),
      TW: pair('Taipei', [25.0375, 121.5625], 'Kaohsiung', [22.615, 120.2975], 298500),
    }),
  },
  {
    id: 'country', m: 1e6, group: 'earth', measure: 'size', estimate: true,
    source: 'A round figure for a mid-sized country. For scale, by great circle: Dunkirk to Perpignan 928 km, Hallasan to Mount Paektu 969 km, Barcelona to Cádiz 909 km',
    variants: byCountry({
      ES: pair('Barcelona', [41.3828, 2.1769], 'Seville', [37.3886, -5.995], 830400),
      FR: pair('Lille', [50.6278, 3.0583], 'Marseille', [43.2964, 5.37], 833800),
      DE: pair('Flensburg', [54.7819, 9.4367], 'Garmisch-Partenkirchen', [47.5, 11.0833], 817800),
      VN: pair('Hanoi', [21, 105.85], 'Ho Chi Minh City', [10.7756, 106.7019], 1140500),
      EG: pair('Cairo', [30.0444, 31.2358], 'Aswan', [24.0889, 32.8997], 682400),
      IN: pair('Delhi', [28.61, 77.23], 'Mumbai', [19.0761, 72.8775], 1148500),
    }),
  },
  {
    id: 'leo', m: 2e6, group: 'earth', measure: 'height',
    source: 'ESA, Types of orbits: low Earth orbit "is considered to be under altitudes of 2000 km"',
    url: 'https://www.esa.int/Enabling_Support/Space_Transportation/Types_of_orbits',
    variants: byCountry({
      JP: pair('Sapporo', [43.0619, 141.3544], 'Naha', [26.2122, 127.6792], 2246300),
    }),
  },
  {
    id: 'continent', m: 4e6, group: 'earth', measure: 'size', estimate: true,
    source: 'A round figure for crossing a continent. For scale, by great circle: New York to Los Angeles 3,936 km, Lisbon to Moscow 3,906 km',
    variants: byCountry({
      CN: pair('Harbin', [45.7576, 126.6409], 'Sanya', [18.2533, 109.5036], 3442200),
      US: pair('New York', [40.7128, -74.0061], 'Los Angeles', [34.05, -118.25], 3936400),
      BR: pair('Oiapoque', [3.8428, -51.835], 'Chuí', [-33.6911, -53.4567], 4177100, 'On the WGS84 ellipsoid it is 4,158 km'),
      ID: pair('Sabang', [5.8942, 95.3192], 'Merauke', [-8.4667, 140.3333], 5240000),
      RU: pair('Kaliningrad', [54.7003, 20.4531], 'Vladivostok', [43.115, 131.8853], 7360300),
    }),
  },
  // ── 지구와 달
  { id: 'earth-diameter', m: 1.2742e7, group: 'earth', measure: 'size', source: 'NASA Earth Fact Sheet: volumetric mean radius 6,371.0 km × 2', url: NSSDC('earth') },
  { id: 'earth-circumference', m: 4.0075017e7, group: 'earth', measure: 'size', source: 'Around the equator: 2π × equatorial radius 6,378.137 km (NASA Earth Fact Sheet)', url: NSSDC('earth') },
  { id: 'jupiter-width', m: 1.42984e8, group: 'moon', measure: 'size', source: 'NASA Jupiter Fact Sheet: equatorial radius 71,492 km × 2. A size for comparison, not a place on the way', url: NSSDC('jupiter') },
  { id: 'moon', m: 3.844e8, group: 'moon', measure: 'distance', source: 'NASA Moon Fact Sheet: mean distance (semi-major axis) 384,400 km, centre to centre; it ranges from about 357,000 to 407,000 km', url: NSSDC('moon') },
  { id: 'l2', m: 1.5e9, group: 'moon', measure: 'distance', source: 'NASA: the James Webb Space Telescope orbits the Sun–Earth L2 point, 1.5 million km from Earth', url: 'https://science.nasa.gov/mission/webb/orbit/' },
  // ── 태양계
  { id: 'sun-circumference', m: 4.371212e9, group: 'solar', measure: 'size', source: 'Around the Sun itself: 2π × mean radius 695,700 km (NASA Sun Fact Sheet). A size for comparison, not a place on the way', url: NSSDC('sun') },
  { id: 'light-minute', m: 1.798754748e10, group: 'solar', measure: 'distance', source: 'Exact: 60 s × 299,792,458 m/s (SI definition of the metre)', url: 'https://en.wikipedia.org/wiki/Speed_of_light' },
  { id: 'venus', m: 4.139e10, group: 'solar', measure: 'distance', source: 'NASA Venus Fact Sheet: mean distance from Earth at inferior conjunction, 41.39 million km (it ranges from 38.2 to 261.0)', url: NSSDC('venus') },
  { id: 'mars', m: 7.834e10, group: 'solar', measure: 'distance', source: 'NASA Mars Fact Sheet: mean distance from Earth at opposition, 78.34 million km (it ranges from 54.6 to 401.4)', url: NSSDC('mars') },
  { id: 'sun', m: AU, group: 'solar', measure: 'distance', source: 'IAU 2012 definition of the astronomical unit, the mean Earth–Sun distance: 149,597,870.7 km (it ranges from 147.1 to 152.1 million)', url: 'https://en.wikipedia.org/wiki/Astronomical_unit' },
  { id: 'jupiter', m: 6.2881e11, group: 'solar', measure: 'distance', source: 'NASA Jupiter Fact Sheet: mean distance from Earth at opposition, 628.81 million km (it ranges from 588.5 to 968.5)', url: NSSDC('jupiter') },
  { id: 'saturn', m: 1.27713e12, group: 'solar', measure: 'distance', source: 'NASA Saturn Fact Sheet: mean distance from Earth at opposition, 1,277.13 million km (it ranges from 1,205.5 to 1,658.6)', url: NSSDC('saturn') },
  { id: 'uranus', m: 2.72137e12, group: 'solar', measure: 'distance', source: 'NASA Uranus Fact Sheet: mean distance from Earth at opposition, 2,721.37 million km (it ranges from 2,580.6 to 3,153.5)', url: NSSDC('uranus') },
  { id: 'neptune', m: 4.34866e12, group: 'solar', measure: 'distance', source: 'NASA Neptune Fact Sheet: mean distance from Earth at opposition, 4,348.66 million km (it ranges from 4,319.0 to 4,711.0)', url: NSSDC('neptune') },
  { id: 'solar-system', m: 9.03e12, group: 'solar', measure: 'size', source: "NASA Neptune Fact Sheet: semi-major axis 4,514.953 million km × 2, the width of the outermost planet's orbit (about 60 au). The planets only: the Kuiper Belt and the Oort Cloud lie farther out", url: NSSDC('neptune') },
  { id: 'light-day', m: 2.59020683712e13, group: 'solar', measure: 'distance', asOf: '2026-11-18', source: 'Exact: 86,400 s × 299,792,458 m/s. Voyager 1 reached this distance from Earth on 18 Nov 2026 (NASA JPL, 19 Nov 2026) and moves about 3.6 au farther each year', url: 'https://www.jpl.nasa.gov/news/nasas-voyager-1-makes-history-reaching-one-light-day-from-earth/' },
  // ── 태양계의 바깥과 가까운 별
  { id: 'scattered-disc', m: 1000 * AU, group: 'stars', measure: 'distance', estimate: true, source: 'NASA: the scattered disc "continues outward to nearly 1,000 AU" from the Sun; a round figure', url: 'https://science.nasa.gov/solar-system/kuiper-belt/facts/' },
  { id: 'oort', m: 2000 * AU, group: 'stars', measure: 'distance', estimate: true, source: 'NASA: the inner edge of the Oort Cloud is thought to lie between 2,000 and 5,000 au from the Sun; the low end. A model, never observed', url: 'https://science.nasa.gov/solar-system/oort-cloud/facts/' },
  { id: 'oort-deep', m: 10000 * AU, group: 'stars', measure: 'distance', estimate: true, source: 'NASA: the outer edge of the Oort Cloud is somewhere between 10,000 and 100,000 au from the Sun; the low end, used as a waypoint. A model, never observed', url: 'https://science.nasa.gov/solar-system/oort-cloud/facts/' },
  { id: 'light-year', m: 9.4607304725808e15, group: 'stars', measure: 'distance', source: 'Exact (IAU): a Julian year × 299,792,458 m/s = 9,460,730,472,580.8 km', url: 'https://en.wikipedia.org/wiki/Light-year' },
  { id: 'proxima', m: 4.0175e16, group: 'stars', measure: 'distance', asOf: '2026', source: 'Proxima Centauri, the nearest star to the Sun: 4.2465 light-years (Gaia parallax, as given by Wikipedia)', url: 'https://en.wikipedia.org/wiki/Proxima_Centauri' },
  { id: 'sirius', m: 8.1362e16, group: 'stars', measure: 'distance', source: 'Sirius, the brightest star of the night sky: 8.60 light-years (parallax 378.9 mas, as given by Wikipedia)', url: 'https://en.wikipedia.org/wiki/Sirius' },
  { id: 'trappist-1', m: 3.784e17, group: 'stars', measure: 'distance', source: 'NASA: TRAPPIST-1 and its seven planets are "about 40 light-years" away', url: 'https://science.nasa.gov/exoplanets/trappist1/' },
  { id: 'hyades', m: 1.4475e18, group: 'stars', measure: 'distance', source: 'The Hyades, the nearest open star cluster: about 153 light-years (47 pc), as given by Wikipedia', url: 'https://en.wikipedia.org/wiki/Hyades_(star_cluster)' },
  // ── 우리은하
  { id: 'orion-nebula', m: 1.23e19, group: 'galaxy', measure: 'distance', estimate: true, source: 'About 1,300 light-years, rounded: sources disagree (Wikipedia 1,267 ± 5 light-years, NASA a rounded 1,500)', url: 'https://en.wikipedia.org/wiki/Orion_Nebula' },
  { id: 'crab-nebula', m: 6.1495e19, group: 'galaxy', measure: 'distance', source: 'NASA Hubble Messier catalog, M1: 6,500 light-years', url: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-1/' },
  { id: 'galactic-centre', m: 2.5235e20, group: 'galaxy', measure: 'distance', source: 'GRAVITY Collaboration 2019 (A&A 625, L10): 8,178 pc, about 26,670 light-years, to Sagittarius A*', url: 'https://en.wikipedia.org/wiki/Galactic_Center' },
  { id: 'milky-way', m: 9.4607e20, group: 'galaxy', measure: 'size', estimate: true, source: 'NASA Imagine the Universe: the disc is "about 100,000 light years" across; a round figure (Wikipedia gives 87,400)', url: 'https://imagine.gsfc.nasa.gov/features/cosmic/milkyway_info.html' },
  // ── 은하 너머
  { id: 'leo-i', m: 7.758e21, group: 'cosmos', measure: 'distance', source: 'Leo I, an outlying dwarf companion of the Milky Way: about 820,000 light-years (± 70,000), as given by Wikipedia', url: 'https://en.wikipedia.org/wiki/Leo_I_(dwarf_galaxy)' },
  { id: 'andromeda', m: 2.3652e22, group: 'cosmos', measure: 'distance', source: 'NASA Hubble Messier catalog, M31: 2.5 million light-years (Wikipedia gives 752 kpc, 2.45 million)', url: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-31/' },
  { id: 'local-group', m: 9.4607e22, group: 'cosmos', measure: 'size', estimate: true, source: 'NASA Imagine the Universe: the Local Group is "nearly 10 million light years" across; definitions differ (Wikipedia gives 5.11 Mpc, 16.7 million)', url: 'https://imagine.gsfc.nasa.gov/features/cosmic/local_group_info.html' },
  { id: 'virgo', m: 5.09e23, group: 'cosmos', measure: 'distance', source: 'Mei et al. 2007 (ApJ 655), as given by Wikipedia: 16.5 Mpc, 53.8 million light-years, to the centre of the Virgo Cluster', url: 'https://en.wikipedia.org/wiki/Virgo_Cluster' },
  { id: 'laniakea', m: 3.784e24, group: 'cosmos', measure: 'size', estimate: true, source: 'About 400 million light-years (124 Mpc) along its long axis, as given by Wikipedia (Dupuy & Courtois 2023); the boundary depends on the definition', url: 'https://en.wikipedia.org/wiki/Laniakea_Supercluster' },
  { id: 'quasar-3c273', m: 2.3112e25, group: 'cosmos', measure: 'distance', source: 'Luminosity distance 749 Mpc, 2.44 billion light-years (redshift 0.158), as given by Wikipedia; at this range the figure depends on the cosmological convention', url: 'https://en.wikipedia.org/wiki/3C_273' },
  { id: 'light-horizon', m: 1.3044e26, group: 'cosmos', measure: 'distance', source: 'Age of the universe, 13.787 billion years, × the speed of light (Wikipedia, Observable universe). A light-travel distance, not a distance at any one moment', url: 'https://en.wikipedia.org/wiki/Observable_universe' },
  { id: 'universe', m: 4.4e26, group: 'cosmos', measure: 'distance', source: 'Comoving radius of the observable universe today: about 46.5 billion light-years, 14.26 Gpc (Wikipedia, Observable universe)', url: 'https://en.wikipedia.org/wiki/Observable_universe' },
];
