// 우주 레이어: 여정의 끝. 우리은하가 점이 되고, 국부 은하군 → 은하들의 판과 은하단 → 거대 구조의 그물 → 관측 가능한 우주의 가장자리까지.
// 단위: 1 = 10^24 m (약 1억 600만 광년). 방향과 거리는 실제 값이다(cosmos.data.js, 사다리에 있는 거리는 data/ladder.js 의 값).
// 그물은 절차적으로 만든다(cosmos.web.js): 가까운 겹은 실제 은하단을 마디로 삼은 실제 크기, 더 큰 겹은 그물눈을 키워 그린 그림이다(WEB_LEVELS 의 설명).
//   키워 그린 겹이 보이는 동안에는 '무늬를 키워 그림'이라고 적은 라벨이 화면에 있다(WEB_TAGS).
// 원점의 라벨은 배율에 따라 '우주 주소'로 바뀐다: (우리은하는 은하의 가장자리에) → 국부 은하군 → 라니아케아 초은하단 → 현재 위치.
import { Group } from 'three';
import { GALAXY, equatorialToLocal, galacticToLocal } from '../data/world.js';
import { rangeFade, smoothstep } from '../util/ease.js';
import { createCloud } from './galaxy.cloud.js';
import { DISC_SOURCE } from './galaxy.data.js';
import { DISC_RADIUS, MILKY_WAY_GLOW, buildMilkyWay, galaxyFrame, toLayer } from './galaxy.model.js';
import { cloudLines, cloudPoints, glowDisc, spriteMaterial, threadMaterial, updateSprites } from './galaxy.points.js';
import { BOOTES_VOID, CLUSTERS, CMB, LANIAKEA, LOCAL_GROUP, LOCAL_VOID, MLY, SLOAN_WALL, SUPERGALACTIC_POLE, WEB_LEVELS, sig } from './cosmos.data.js';
import { buildCluster, buildDwarfs, buildGalaxy, buildSheet, buildShell, buildWall, buildWeb, tiltedFrame } from './cosmos.web.js';

const U = 1e24, LOW = 0.5;
// 배율 log 에서 화면의 px 픽셀이 되는 지름(레이어 단위). 높이 900 px, 카메라 거리 dist 기준.
const dotAt = (log, px = 2.3, dist = 3.5) => ((px * dist) / 1385) * 10 ** (log - 24);
const SPIRAL_GLOW = { root: 0.13, tan: Math.tan((16 * Math.PI) / 180), phase: 0, h: 0.3, edge: 1, bulge: 0.09, bar: [0.1, 0.08, 0], arms: [0.7, 0.3, 0.2], core: [1.0, 0.8, 0.56], arm: [0.5, 0.62, 1.0] };
// '무늬를 키워 그림' 라벨: 키워 그린 겹이 보이는 동안(24.3 부터 끝까지) 화면 안에 하나는 있도록 일곱 개를 차례로 띄운다.
// 원점 아래쪽(황도 남쪽)에 둔다: 좁은 세로 화면에서도 원점의 글자들과 겹치지 않는 자리다. r = 원점에서의 거리(m): 나타날 때 화면에서 0.9 단위.
const WEB_TAG_DIR = [0.24, -0.95, 0.2];
const WEB_TAGS = Array.from({ length: 7 }, (_, k) => { const a = 24.3 + 0.36 * k, last = k === 6; return { r: 0.9 * 10 ** a, range: [a - 0.05, a + 0.08, last ? 99 : a + 0.31, last ? 99 : a + 0.44] }; });

export function createLayer(app) {
  const object = new Group();
  const stage = (id) => (id ? app.journey.stage(id) : null);
  const north = equatorialToLocal(0, 90);
  const at = (o) => equatorialToLocal(o.ra, o.dec, [0, 0, 0], (stage(o.ladder)?.m ?? o.m) / U);

  // ── 국부 은하군: 작은 우리은하(은하 레이어와 같은 모형) · 안드로메다 · 삼각형자리 · 마젤란 은하 · 왜소은하
  const group = createCloud(9000), mw = galaxyFrame(U), glows = [];
  buildMilkyWay(group, mw, { seed: 'milky-way-far', fraction: 0.09, size: 2.6, alpha: 1.0, to: 22.8 });
  group.add(mw.origin[0], mw.origin[1], mw.origin[2], 1.0, 0.92, 0.82, 0.9, (GALAXY.discRadius / U) * 0.9, 22.2, 99, 0.5);
  glows.push({ mesh: glowDisc(app, mw, DISC_RADIUS * 1.12, MILKY_WAY_GLOW), until: 23.0, level: 0.8 });
  // 큰 은하를 감싼 별 헤일로: 아주 옅고 넓은 빛
  const halos = createCloud(4);
  halos.add(mw.origin[0], mw.origin[1], mw.origin[2], 0.8, 0.78, 1.0, 0.13, (GALAXY.discRadius / U) * 7, -99, 23.3, 1);
  const galaxies = new Map();
  for (const g of LOCAL_GROUP.galaxies) {
    const pos = at(g), dist = Math.hypot(pos[0], pos[1], pos[2]);
    const frame = tiltedFrame(pos, north, dist, g.radius / U, g.incl, g.pa);
    buildGalaxy(group, frame, { seed: `galaxy:${g.id}`, kind: g.kind, count: g.count });
    if (g.kind === 'spiral') {
      glows.push({ mesh: glowDisc(app, frame, 1.1, SPIRAL_GLOW), until: 23.5, level: 0.7 });
      halos.add(pos[0], pos[1], pos[2], 0.8, 0.78, 1.0, 0.12, (g.radius / U) * 7, -99, 23.6, 1);
    }
    galaxies.set(g.id, { ...g, pos, m: dist * U });
  }
  buildDwarfs(group, [mw.origin, galaxies.get('andromeda').pos, mw.origin, galaxies.get('andromeda').pos, [0.012, 0.004, -0.006]], { seed: 'dwarfs', count: 120, spread: 0.0042, size: dotAt(22.7, 1.6), to: 23.5 });

  // ── 은하들의 판과 은하단, 거대 구조의 그물
  const web = createCloud(30000), knots = createCloud(3000), clusters = new Map();
  for (const c of CLUSTERS) clusters.set(c.id, { ...c, pos: at(c), m: stage(c.ladder)?.m ?? c.m });
  const virgo = clusters.get('virgo'), fornax = clusters.get('fornax');
  const pole = galacticToLocal(SUPERGALACTIC_POLE.l, SUPERGALACTIC_POLE.b);
  const localVoid = { pos: galacticToLocal(LOCAL_VOID.l, LOCAL_VOID.b, [0, 0, 0], LOCAL_VOID.m / U), radius: LOCAL_VOID.radius / U };
  const bootes = { pos: equatorialToLocal(BOOTES_VOID.ra, BOOTES_VOID.dec, [0, 0, 0], BOOTES_VOID.m / U), radius: BOOTES_VOID.radius / U };
  buildSheet(web, { seed: 'sheet-near', pole, toward: virgo.pos, radius: (19 * MLY) / U, groups: 14, count: 700, hole: (4.6 * MLY) / U, dot: dotAt(23.0, 2.1), pull: 0.12, from: 22.3, to: 23.9, knots });
  buildSheet(web, { seed: 'sheet', pole, toward: virgo.pos, radius: (78 * MLY) / U, groups: 50, count: 1900, hole: (17 * MLY) / U, dot: dotAt(23.6, 2.2), pull: 0.55, from: 22.75, to: 24.5, avoid: localVoid, knots });
  buildCluster(web, virgo.pos, virgo.size / U, { seed: 'virgo', count: 240, dot: dotAt(23.6, 2.3), from: 22.75, to: 24.6, knots });
  buildCluster(web, fornax.pos, fornax.size / U, { seed: 'fornax', count: 90, dot: dotAt(23.6, 2.3), from: 22.75, to: 24.6, knots });
  const wallA = equatorialToLocal(SLOAN_WALL.ra[0], SLOAN_WALL.dec, [0, 0, 0], SLOAN_WALL.m / U), wallB = equatorialToLocal(SLOAN_WALL.ra[1], SLOAN_WALL.dec, [0, 0, 0], SLOAN_WALL.m / U);
  const wallMid = equatorialToLocal((SLOAN_WALL.ra[0] + SLOAN_WALL.ra[1]) / 2, SLOAN_WALL.dec, [0, 0, 0], SLOAN_WALL.m / U);
  // 장성은 첫 겹의 그물이 사라진 뒤에도 보인다: 점 묶음을 따로 두어, 그동안 첫 겹 전체를 그리지 않아도 되게 한다
  const wallCloud = createCloud(600);
  buildWall(wallCloud, wallA, wallB, { seed: 'sloan-wall', count: 560, thickness: (30 * MLY) / U, dot: dotAt(24.8), from: 24.0, to: 25.6 });
  const fixed = [...clusters.values()].map((c) => ({ pos: c.pos, weight: c.weight * 1.6 }));
  const edgeRadius = (stage('universe')?.m ?? CMB.m) / U;
  // 겹마다 점과 실을 따로 둔다: 보이지 않는 겹은 그리지 않는다. 가장 먼 겹은 관측 가능한 우주의 가장자리까지 채운다.
  const webMat = spriteMaterial(app, { min: 1.8, max: 6.5, soft: 2.4, farPower: 1 });
  const threadMat = threadMaterial(app, { farPower: 1.6 });
  const tiers = WEB_LEVELS.map((level, i) => {
    const last = i === WEB_LEVELS.length - 1, cloud = i === 0 ? web : createCloud(24000), threads = createCloud(16000);
    buildWeb(cloud, {
      seed: `web-${level.id}`, radius: last ? edgeRadius : level.radius / U, cell: level.cell / U, dot: last ? dotAt(level.dot, 2.3, 4.4) : dotAt(level.dot),
      from: level.from, to: level.to, threadFrom: level.threadFrom, taper: level.taper, rim: level.rim, beads: level.beads,
      fixed: i === 0 ? fixed : [], voids: i === 0 ? [localVoid, bootes] : [], inner: i === 0 ? (95 * MLY) / U : (WEB_LEVELS[i - 1].radius * 0.5) / U, threads, knots,
    });
    const points = i === 0 ? null : cloudPoints(cloud, webMat, `cosmic-web-${level.id}`), lines = cloudLines(threads, threadMat);
    // 첫 겹의 점 묶음에는 은하들의 판과 은하단도 들어 있다: 22 부터 그린다
    return { points, lines, from: i === 0 ? 22.0 : level.from - 0.22, to: level.to + 0.3, threadFrom: level.threadFrom - 0.22, threadTo: level.to + 0.3 };
  });
  // ── 가장자리: 가장 먼 빛(우주배경복사)의 껍질
  const shellCloud = createCloud(12100);
  buildShell(shellCloud, edgeRadius, { seed: 'last-light', count: 12000, dot: dotAt(26.6, 1.7, 4.4), from: 26.2 });

  const groupMat = spriteMaterial(app, { min: 1.6, max: 6, soft: 2.4, farPower: 1 });
  const shellMat = spriteMaterial(app, { min: 1.4, max: 4.5, soft: 2.0, farPower: 0 });
  const haloMat = spriteMaterial(app, { min: 2, max: 170, soft: 3.6, farPower: 0 });
  const knotMat = spriteMaterial(app, { min: 4, max: 22, soft: 3.2, farPower: 1.4 });
  const haloPoints = cloudPoints(halos, haloMat), knotPoints = cloudPoints(knots, knotMat);
  const groupPoints = cloudPoints(group, groupMat), webPoints = cloudPoints(web, webMat, 'cosmic-web'), shell = cloudPoints(shellCloud, shellMat, 'last-light');
  const wall = cloudPoints(wallCloud, webMat);
  tiers[0].points = webPoints;
  for (const g of glows) { g.mesh.renderOrder = 0; object.add(g.mesh); }
  shell.renderOrder = 1; knotPoints.renderOrder = 2; haloPoints.renderOrder = 2; groupPoints.renderOrder = 3;
  object.add(shell);
  for (const tier of tiers) { tier.lines.renderOrder = 1; object.add(tier.lines); }
  object.add(knotPoints);
  for (const tier of tiers) { tier.points.renderOrder = 2; object.add(tier.points); }
  wall.renderOrder = 2;
  object.add(wall, haloPoints, groupPoints);

  // ── 라벨. range = 보이는 배율 구간. 원점의 세 라벨은 차례로 바뀌는 '우주 주소'다.
  const m31 = galaxies.get('andromeda'), m33 = galaxies.get('triangulum');
  const norma = clusters.get('norma'), coma = clusters.get('coma'), shapley = clusters.get('shapley');
  const edgePos = [0, edgeRadius, 0];
  const labels = [
    // 우리은하의 이름은 은하 레이어와 같은 자리(원반의 가장자리)에 둔다: 작아진 은하를 글자가 덮지 않고, 두 레이어가 바뀔 때 자리가 이어진다
    { key: 'cosmos.milkyWay', pos: toLayer(mw, -DISC_RADIUS * 0.76, DISC_RADIUS * 0.76, 0), range: [21.55, 21.75, 22.7, 22.95], priority: 80, anchor: 'bottom', m: GALAXY.discRadius * 2, fact: { key: 'cosmos.fact.milkyWay', source: DISC_SOURCE } },
    { key: 'cosmos.localGroup', pos: [0, 0, 0], range: [22.85, 23.1, 23.9, 24.15], priority: 80, anchor: 'bottom', m: LOCAL_GROUP.diameter, fact: { key: 'cosmos.fact.localGroup', source: LOCAL_GROUP.source } },
    { key: 'cosmos.laniakea', pos: [0, 0, 0], range: [24.05, 24.3, 25.3, 25.55], priority: 80, anchor: 'bottom', count: LANIAKEA.galaxies, fact: { key: 'cosmos.fact.laniakea', source: LANIAKEA.source } },
    { key: 'cosmos.here', pos: [0, 0, 0], range: [25.45, 25.7, 99, 99], priority: 80, anchor: 'bottom', m: edgeRadius * U, digits: 3, fact: { key: 'cosmos.fact.here', source: CMB.source } },
    { key: 'cosmos.andromeda', pos: m31.pos, range: [22.0, 22.3, 23.4, 23.7], priority: 70, anchor: 'right', m: m31.m, distanceSub: true, fact: { key: 'cosmos.fact.andromeda', source: m31.source } },
    { key: 'cosmos.triangulum', pos: m33.pos, range: [22.1, 22.4, 23.0, 23.25], priority: 58, anchor: 'right', m: m33.m, distanceSub: true, fact: { key: 'cosmos.fact.triangulum', source: m33.source } },
    { key: 'cosmos.virgo', pos: virgo.pos, range: [22.95, 23.3, 24.5, 24.75], priority: 70, anchor: 'right', m: virgo.m, distanceSub: true, fact: { key: 'cosmos.fact.virgo', source: virgo.source } },
    { key: 'cosmos.attractor', pos: norma.pos, range: [23.8, 24.1, 24.9, 25.1], priority: 62, anchor: 'left', m: norma.m, distanceSub: true, fact: { key: 'cosmos.fact.attractor', source: norma.source } },
    { key: 'cosmos.coma', pos: coma.pos, range: [23.9, 24.2, 24.9, 25.1], priority: 60, anchor: 'right', m: coma.m, distanceSub: true, fact: { key: 'cosmos.fact.coma', source: coma.source } },
    { key: 'cosmos.shapley', pos: shapley.pos, range: [24.25, 24.5, 25.2, 25.4], priority: 58, anchor: 'left', m: shapley.m, distanceSub: true, fact: { key: 'cosmos.fact.shapley', source: shapley.source } },
    { key: 'cosmos.bootes', pos: bootes.pos, range: [24.25, 24.5, 25.25, 25.45], priority: 57, anchor: 'right', m: BOOTES_VOID.radius * 2, fact: { key: 'cosmos.fact.bootes', source: BOOTES_VOID.source } },
    { key: 'cosmos.wall', pos: wallMid, range: [24.55, 24.8, 25.55, 25.8], priority: 59, anchor: 'right', m: SLOAN_WALL.length, fact: { key: 'cosmos.fact.wall', source: SLOAN_WALL.source } },
    ...WEB_TAGS.map((tag, i) => ({ key: 'cosmos.web', id: `cosmos:web:${i}`, subKey: 'cosmos.webSub', pos: WEB_TAG_DIR.map((v) => (v * tag.r) / U), range: tag.range, priority: 61, anchor: 'right', fact: { key: 'cosmos.fact.web', source: 'Springel, Frenk & White 2006, Nature 440, 1137 (the large-scale structure of the Universe)' } })),
    { key: 'cosmos.edge', subKey: 'cosmos.edgeSub', pos: edgePos, range: [25.95, 26.2, 99, 99], priority: 68, anchor: 'top', m: edgeRadius * U, digits: 3, years: CMB.years, fact: { key: 'cosmos.fact.edge', source: CMB.source } },
  ];
  for (const l of labels) { l.id = l.id ?? l.key.replace('.', ':'); l.names = l.key.slice('cosmos.'.length); l.text = ''; l.kind = 'place'; l.opacity = 1; }
  const refresh = () => {
    const { t, fmt } = app;
    for (const l of labels) {
      const m = sig(l.m ?? 0, l.digits ?? 2);
      l.text = t(l.key);
      l.sub = l.distanceSub ? fmt.distance(m, { digits: 2 }) : l.subKey ? t(l.subKey) : undefined;
      l.fact.vars = { distance: fmt.distance(m, { long: true, digits: l.digits ?? 2 }), count: fmt.full(l.count ?? 0), years: fmt.unit(l.years ?? 0, 'year', { long: true, compact: false }) };
    }
  };
  refresh();
  const off = app.bus.on('lang', refresh);

  let low = null;
  return {
    id: 'cosmos', unitLog: 24, range: [21.5, 22, 26.7, 26.7], object,
    poses: [{ log: 22.5, yaw: 1.0, pitch: 0.42 }, { log: 24.5, yaw: 0.55, pitch: 0.4, dist: 3.6 }, { log: 26.6, yaw: 0.3, pitch: 0.32, dist: 4.4 }],
    animated: (frame) => !app.reducedMotion && frame.quality !== 'low', // 은하들의 옅은 반짝임 (낮은 화질에서는 멈춘다)
    update(frame) {
      const log = frame.view.log, scale = object.scale.x, twinkle = app.reducedMotion || frame.quality === 'low' ? 0 : 0.14;
      if ((frame.quality === 'low') !== low) {
        low = frame.quality === 'low';
        for (let i = 0; i < tiers.length; i++) tiers[i].points.geometry.setDrawRange(0, Math.round(tiers[i].points.userData.count * (low ? LOW : 1)));
        shell.geometry.setDrawRange(0, Math.round(shell.userData.count * (low ? LOW : 1)));
      }
      groupPoints.visible = log < 24.6;
      haloPoints.visible = !low && log < 23.9;
      for (let i = 0; i < tiers.length; i++) {
        const tier = tiers[i];
        tier.points.visible = log > tier.from && log < tier.to;
        tier.lines.visible = log > tier.threadFrom && log < tier.threadTo;
      }
      wall.visible = log > 23.7 && log < 25.95;
      knotPoints.visible = !low && log > 22.4;
      shell.visible = log > 25.9;
      for (let i = 0; i < glows.length; i++) {
        const g = glows[i], level = low ? 0 : g.level * (1 - smoothstep(g.until - 0.5, g.until, log));
        g.mesh.visible = level > 0.004;
        g.mesh.material.userData.fadeBase = level;
      }
      updateSprites(groupMat, frame, scale, twinkle, 1);
      // 마지막 공은 그물 전체가 화면 한가운데에 모인다: 점이 겹쳐 하얗게 타지 않게 밝기를 줄인다. 세로 화면에서는 공이 더 작아서 더 줄인다.
      const narrow = Math.min(1, Math.max(0, 1.07 / frame.camera.aspect - 1) / 1.3), packed = smoothstep(26.0, 26.6, log) * (0.17 + 0.38 * narrow);
      updateSprites(webMat, frame, scale, twinkle, (low ? 1.7 : 1.2) * (1 - packed));
      updateSprites(shellMat, frame, scale, twinkle * 0.5, low ? 1.4 : 1);
      updateSprites(haloMat, frame, scale, 0, 1);
      updateSprites(threadMat, frame, scale, 0, 1);
      updateSprites(knotMat, frame, scale, 0, 1 - packed);
      for (let i = 0; i < labels.length; i++) labels[i].opacity = rangeFade(labels[i].range, log);
    },
    labels: () => labels,
    dispose() { off(); },
  };
}
