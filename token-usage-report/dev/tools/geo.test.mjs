// 지구 자료의 검사: 육지 마스크(data/landmask.js)와 시간대 → 집 도시 표(data/geo.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANDMASK, isLand, landCells } from '../src/data/landmask.js';
import { ZONES, ZONE_ALIASES, LANG_DEFAULT_ZONE, homeFor } from '../src/data/geo.js';

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));

test('육지 마스크: 크기, 육지 비율, 알려진 곳', () => {
  const cells = landCells(), { width: W, height: H } = LANDMASK;
  assert.equal(cells.length, W * H);
  assert.equal(landCells(), cells, '한 번만 푼다');
  assert.ok(cells.every((v) => v === 0 || v === 1));
  assert.match(LANDMASK.source, /Natural Earth .*public domain/);
  // 넓이 기준 육지 비율: 실제 지구는 약 29 %
  let land = 0, all = 0;
  for (let r = 0; r < H; r++) { const w = Math.cos(((90 - ((r + 0.5) / H) * 180) * Math.PI) / 180); for (let c = 0; c < W; c++) { all += w; land += w * cells[r * W + c]; } }
  assert.ok(land / all > 0.27 && land / all < 0.31, `land fraction ${land / all}`);
  const LAND = { Seoul: [37.55, 126.97], Denver: [39.74, -104.99], Moscow: [55.75, 37.62], Nairobi: [-1.29, 36.82], Brasilia: [-15.8, -47.9], 'Alice Springs': [-23.7, 133.9], Delhi: [28.61, 77.21], 'South Pole': [-89.5, 0], Greenland: [72, -40], Madrid: [40.42, -3.7] };
  const SEA = { 'mid Atlantic': [0, -30], 'mid Pacific': [0, -150], Mediterranean: [35, 18], 'North Atlantic': [55, -30], 'Indian Ocean': [-40, 80], 'North Pole': [89.5, 0], 'East Sea': [38, 133], 'Gulf of Mexico': [25, -90], 'Bay of Bengal': [15, 90] };
  for (const [name, [lat, lon]] of Object.entries(LAND)) assert.equal(isLand(lat, lon), true, `${name} is land`);
  for (const [name, [lat, lon]] of Object.entries(SEA)) assert.equal(isLand(lat, lon), false, `${name} is sea`);
});

test('육지 마스크: 경도는 돌고 위도는 잘린다', () => {
  for (const [lat, lon] of [[37.55, 126.97], [0, -30], [-23.7, 133.9], [64, -19]]) {
    assert.equal(isLand(lat, lon + 360), isLand(lat, lon)); assert.equal(isLand(lat, lon - 720), isLand(lat, lon));
  }
  assert.equal(isLand(10, 180), isLand(10, -180));
  assert.equal(isLand(90, 0), false); assert.equal(isLand(123, 0), false);
  assert.equal(isLand(-90, 0), true); assert.equal(isLand(-123, 77), true);
});

test('육지 마스크: 저장소의 파일은 도구를 그대로 돌린 결과이고 작다', () => {
  const file = path('../src/data/landmask.js');
  assert.ok(statSync(file).size < 40 * 1024, '수십 KB 이하');
  const made = execFileSync(process.execPath, [path('./landmask.mjs'), '--stdout'], { encoding: 'utf8', maxBuffer: 1 << 22 });
  assert.equal(made, readFileSync(file, 'utf8'), 'node tools/landmask.mjs 를 다시 돌려 저장소에 넣는다');
});

test('시간대 표: 모양과 크기', () => {
  const zones = Object.entries(ZONES);
  assert.ok(zones.length >= 400, `zones ${zones.length}`);
  for (const [name, z] of zones) {
    assert.match(name, /^[A-Za-z_]+\/[A-Za-z_/]+$/);
    assert.ok(z.city && !z.city.includes('_') && !z.city.includes('/'), `${name}: city "${z.city}"`);
    assert.ok(Math.abs(z.lat) <= 90 && Math.abs(z.lon) <= 180 && /^[A-Z]{2}$/.test(z.countryCode) && z.source, name);
  }
  assert.ok(statSync(path('../src/data/geo.js')).size < 24 * 1024, '표는 작게');
  for (const [from, to] of Object.entries(ZONE_ALIASES)) { assert.ok(ZONES[to], `${from} → ${to}`); assert.equal(ZONES[from], undefined, `${from} is only an alias`); }
  for (const [lang, zone] of Object.entries(LANG_DEFAULT_ZONE)) assert.ok(ZONES[zone], `${lang} → ${zone}`);
});

test('시간대 표: 이 런타임이 아는 시간대는 모두 제 도시가 나온다', () => {
  const all = Intl.supportedValuesOf('timeZone');
  assert.ok(all.length > 300);
  const missing = all.filter((zone) => homeFor(zone, 'en').guessed);
  assert.deepEqual(missing, []);
  for (const zone of all) {
    const home = homeFor(zone, 'ko');
    assert.ok(Math.abs(home.lat) <= 90 && Math.abs(home.lon) <= 180 && /^[A-Z]{2}$/.test(home.countryCode) && home.city && home.source, zone);
  }
});

test('시간대 표: 흔한 시간대와 옛 이름', () => {
  const pick = (zone) => { const h = homeFor(zone, 'en'); return [h.city, h.countryCode, h.guessed]; };
  assert.deepEqual(pick('Asia/Seoul'), ['Seoul', 'KR', false]);
  assert.deepEqual(pick('America/New_York'), ['New York', 'US', false]);
  assert.deepEqual(pick('America/Los_Angeles'), ['Los Angeles', 'US', false]);
  assert.deepEqual(pick('Europe/London'), ['London', 'GB', false]);
  assert.deepEqual(pick('America/Sao_Paulo'), ['São Paulo', 'BR', false]);
  assert.deepEqual(pick('America/Argentina/Buenos_Aires'), ['Buenos Aires', 'AR', false]);
  assert.deepEqual(pick('America/Port-au-Prince'), ['Port-au-Prince', 'HT', false]);
  assert.deepEqual(pick('Australia/Sydney'), ['Sydney', 'AU', false]);
  // 옛 이름 (브라우저가 지금도 돌려주는 것들)
  assert.deepEqual(pick('Asia/Calcutta'), ['Delhi', 'IN', false]);
  assert.deepEqual(pick('Asia/Kolkata'), ['Delhi', 'IN', false]);
  assert.deepEqual(pick('Asia/Saigon'), ['Ho Chi Minh City', 'VN', false]);
  assert.deepEqual(pick('Asia/Katmandu'), ['Kathmandu', 'NP', false]);
  assert.deepEqual(pick('Asia/Rangoon'), ['Yangon', 'MM', false]);
  assert.deepEqual(pick('Europe/Kiev'), ['Kyiv', 'UA', false]);
  assert.deepEqual(pick('America/Buenos_Aires'), ['Buenos Aires', 'AR', false]);
  assert.deepEqual(pick('America/Indianapolis'), ['Indianapolis', 'US', false]);
  assert.deepEqual(pick('US/Pacific'), ['Los Angeles', 'US', false]);
  assert.deepEqual(pick('Japan'), ['Tokyo', 'JP', false]);
  assert.deepEqual(pick('ROK'), ['Seoul', 'KR', false]);
  // 병합된 시간대의 옛 이름은 제 나라에 남는다
  assert.equal(homeFor('Africa/Asmera', 'en').countryCode, 'ER');
  assert.equal(homeFor('Iceland', 'en').countryCode, 'IS');
  assert.equal(homeFor('Atlantic/Faeroe', 'en').countryCode, 'FO');
  assert.equal(homeFor('Asia/Seoul', 'en').zone, 'Asia/Seoul');
  assert.equal(homeFor('Asia/Saigon', 'en').zone, 'Asia/Ho_Chi_Minh');
});

test('시간대 표: 모르는 시간대는 언어의 기본 도시 (어림)', () => {
  const guess = (zone, lang) => { const h = homeFor(zone, lang); return [h.city, h.guessed]; };
  assert.deepEqual(guess('UTC', 'ko'), ['Seoul', true]);
  assert.deepEqual(guess('Etc/GMT+9', 'ja'), ['Tokyo', true]);
  assert.deepEqual(guess('Mars/Olympus', 'de'), ['Berlin', true]);
  assert.deepEqual(guess(null, 'pt-BR'), ['São Paulo', true]);
  assert.deepEqual(guess(undefined, 'hi'), ['Delhi', true]);
  assert.deepEqual(guess('', 'xx'), ['New York', true]);
  assert.deepEqual(guess(42, 'en'), ['New York', true]);
  assert.deepEqual(homeFor(null).city, 'New York');
  // 객체의 기본 속성 이름이 시간대로 통하지 않는다
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) { assert.equal(homeFor(name, 'ko').guessed, true, name); assert.equal(homeFor('Asia/Seoul', name).city, 'Seoul'); assert.equal(homeFor(null, name).city, 'New York', name); }
  for (const lang of Object.keys(LANG_DEFAULT_ZONE)) { const h = homeFor(null, lang); assert.equal(h.zone, LANG_DEFAULT_ZONE[lang]); assert.equal(h.guessed, true); }
  assert.deepEqual(Object.keys(homeFor('Asia/Seoul', 'ko')).sort(), ['city', 'countryCode', 'guessed', 'lat', 'lon', 'source', 'zone']);
});

test('시간대 표: 도시는 마스크의 육지 위나 그 바로 곁에 있다', () => {
  // 대표 도시가 해안이나 마스크보다 작은 섬에 있는 일이 많다: 둘레 1° 안에 육지가 있는지 본다
  const near = (lat, lon, d) => { for (let a = -d; a <= d; a += 0.25) for (let b = -d; b <= d; b += 0.25) if (isLand(lat + a, lon + b)) return true; return false; };
  const zones = Object.entries(ZONES), onLand = zones.filter(([, z]) => near(z.lat, z.lon, 1));
  assert.ok(onLand.length / zones.length > 0.8, `${onLand.length} / ${zones.length}`);
  for (const zone of Object.values(LANG_DEFAULT_ZONE)) assert.ok(near(ZONES[zone].lat, ZONES[zone].lon, 0.5), zone);
  // 큰 대륙의 시간대는 마스크에서도 육지다
  for (const zone of ['Asia/Seoul', 'Europe/Paris', 'Europe/Moscow', 'America/Denver', 'Africa/Nairobi', 'America/Sao_Paulo', 'Asia/Kolkata', 'Australia/Sydney', 'America/Mexico_City']) assert.ok(near(ZONES[zone].lat, ZONES[zone].lon, 0.25), zone);
});
