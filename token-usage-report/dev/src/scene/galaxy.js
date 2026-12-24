// 은하 레이어: 우리은하. 여정의 지평선이다 — 누구의 고리도 여기에 닿지 않는다.
// 단위: 1 = 10^20 m (약 10 570 광년). 태양(= 이 배율의 원점)은 중심에서 GALAXY.centreDistance 떨어져 있고, 원반의 방향은 실제 그대로다(data/world.js).
// 그리는 것: 별의 점(막대·팽대부, 네 나선팔과 국부 팔, 고른 원반, 구상 성단) · 팔 안쪽의 먼지 띠 · 원반의 부드러운 빛 면 ·
//   태양 둘레의 별 세 겹(18.9 부터 원점 둘레를 채운다) · 태양의 궤도와 중심까지의 선 · 두 마젤란 은하(우주 레이어와 같은 모형·같은 씨앗).
// 모형은 galaxy.model.js, 수치와 출처는 galaxy.data.js, 재질은 galaxy.points.js.
// 라벨의 차례: 성운(18.6~20.1) → 나선팔(19.3~21) → 은하 중심(20.3~21) → 우리은하 · 마젤란 은하(21~).
//   원점의 '현재 위치'는 은하 전체가 화면에 들어오면(21 쯤) 물러난다: 작아진 은하를 글자가 덮지 않게.
import { Group } from 'three';
import { GALAXY, equatorialToLocal, galacticToLocal } from '../data/world.js';
import { rangeFade, smoothstep } from '../util/ease.js';
import { lineMaterial, segments } from './kit.js';
import { createCloud } from './galaxy.cloud.js';
import { ARMS, BAR, DISC_SOURCE, KPC, LANDMARKS, LOCAL_ARM, R0_SOURCE, SGR_A, STAR_COUNT } from './galaxy.data.js';
import { createCrew } from './galaxy.crew.js';
import { DISC_RADIUS, MILKY_WAY_GLOW, PITCH_TAN, armRadius, buildMilkyWay, buildNeighbourhood, galaxyFrame, localArmRadius, onSpiral, toLayer } from './galaxy.model.js';
import { cloudPoints, glowDisc, spriteMaterial, updateSprites } from './galaxy.points.js';
import { LOCAL_GROUP } from './cosmos.data.js';
import { buildGalaxy, tiltedFrame } from './cosmos.web.js';

const U = 1e20, LOW = 0.5;        // LOW: 낮은 화질에서 그리는 점의 몫
const TWINKLE = 0.2;
const arm = (id) => ARMS.list.find((a) => a.id === id);
// 은하 중심의 라벨을 세우는 자리: 중심에서 원반 면을 따라 조금 떨어진, 팽대부와 첫 팔 사이의 어두운 틈(막대의 짧은 축 쪽).
// 밝은 팽대부 위에서는 글자가 읽히지 않아서, 라벨은 여기 두고 중심까지 가는 선으로 잇는다.
const CENTRE_TAG = { r: 0.4, theta: (-112 * Math.PI) / 180 };
// 카메라가 보는 곳: 태양(원점)에서 은하 중심 쪽으로 share 만큼 간 자리 (보기 단위: 배율 log 에서의 값)
const toward = (log, share) => GALAXY.centreDir.map((v) => (v * share * GALAXY.centreDistance) / 10 ** log);

export function createLayer(app) {
  const object = new Group(), frame = galaxyFrame(U), q = [0, 0];
  const centre = frame.origin;

  // ── 점: 은하 전체 · 먼지 · 태양 둘레 · 태양 · 마젤란 은하
  const stars = createCloud(54000), dustCloud = createCloud(5000), nearCloud = createCloud(14500), sunCloud = createCloud(1), companionCloud = createCloud(512);
  buildMilkyWay(stars, frame, { dust: dustCloud });
  buildNeighbourhood(nearCloud, frame);
  sunCloud.add(0, 0, 0, 1.0, 0.93, 0.76, 1, 3, -99, 99, 0.37);
  // 마젤란 은하: 우리은하 곁의 두 작은 은하. 우주 레이어와 같은 자리 · 같은 씨앗이라 두 레이어가 겹치는 구간에서 어긋나지 않는다.
  const north = equatorialToLocal(0, 90), companions = new Map();
  for (const g of LOCAL_GROUP.galaxies) {
    if (g.kind !== 'irregular') continue;
    const pos = equatorialToLocal(g.ra, g.dec, [0, 0, 0], g.m / U);
    buildGalaxy(companionCloud, tiltedFrame(pos, north, g.m / U, g.radius / U, g.incl, g.pa), { seed: `galaxy:${g.id}`, kind: g.kind, count: g.count, from: 20.9 });
    companions.set(g.id, { ...g, pos });
  }
  const starMat = spriteMaterial(app, { min: 1.4, max: 5.5, soft: 2.4 });
  const dustMat = spriteMaterial(app, { min: 2, max: 20, soft: 1.7, additive: false, farPower: 0 });
  const sunMat = spriteMaterial(app, { min: 5, max: 6, soft: 3.2, farPower: 0 });
  const companionMat = spriteMaterial(app, { min: 1.6, max: 6, soft: 2.4, farPower: 0 });
  const glow = glowDisc(app, frame, DISC_RADIUS * 1.12, MILKY_WAY_GLOW);
  const disc = cloudPoints(stars, starMat, 'galaxy-disc'), near = cloudPoints(nearCloud, starMat, 'galaxy-near');
  const dust = cloudPoints(dustCloud, dustMat, 'galaxy-dust'), sun = cloudPoints(sunCloud, sunMat), companion = cloudPoints(companionCloud, companionMat);
  glow.renderOrder = 0; disc.renderOrder = 1; near.renderOrder = 1; companion.renderOrder = 1; dust.renderOrder = 2; sun.renderOrder = 3;

  // ── 선: 태양에서 중심까지, 태양이 중심을 도는 길(점선), 은하 중심에서 그 라벨까지
  const toCentre = segments([0, 0, 0, centre[0], centre[1], centre[2]], lineMaterial(app, '#ffd9a0', 0.2));
  const orbit = [], p = [0, 0, 0];
  for (let i = 0; i < 240; i += 2) {
    toLayer(frame, Math.cos((i / 240) * Math.PI * 2), Math.sin((i / 240) * Math.PI * 2), 0, p); orbit.push(p[0], p[1], p[2]);
    toLayer(frame, Math.cos(((i + 1) / 240) * Math.PI * 2), Math.sin(((i + 1) / 240) * Math.PI * 2), 0, p); orbit.push(p[0], p[1], p[2]);
  }
  const sunOrbit = segments(orbit, lineMaterial(app, '#ffe9c8', 0.16));
  const tagPos = toLayer(frame, CENTRE_TAG.r * Math.cos(CENTRE_TAG.theta), CENTRE_TAG.r * Math.sin(CENTRE_TAG.theta), 0);
  const tagFrom = toLayer(frame, 0.04 * Math.cos(CENTRE_TAG.theta), 0.04 * Math.sin(CENTRE_TAG.theta), 0); // 가장 밝은 핵은 비워 둔다
  const tagLine = segments([tagFrom[0], tagFrom[1], tagFrom[2], tagPos[0], tagPos[1], tagPos[2]], lineMaterial(app, '#ffcf8a', 0.6));
  toCentre.renderOrder = 3; sunOrbit.renderOrder = 3; tagLine.renderOrder = 4;
  object.add(glow, disc, near, companion, dust, toCentre, sunOrbit, tagLine, sun);

  // ── 라벨. range = 보이는 배율 구간 [나타나기 시작, 완전, 완전, 사라짐]
  const R0 = GALAXY.centreDistance;
  const onArm = (id, theta) => { const a = arm(id), r = armRadius(a, theta); onSpiral(r, theta, PITCH_TAN, 0, 0, q); return toLayer(frame, q[0], q[1], 0); };
  onSpiral(localArmRadius(-0.09), -0.09, Math.tan(LOCAL_ARM.pitchDeg * (Math.PI / 180)), 0, 0, q);
  const lmc = companions.get('lmc'), smc = companions.get('smc');
  const centreLabel = { id: 'galaxy:centre', key: 'galaxy.centre', subKey: 'galaxy.centreSub', pos: tagPos, range: [20.2, 20.4, 20.95, 21.15], priority: 72, anchor: 'top', mass: SGR_A.solarMasses,
    fact: { key: 'galaxy.fact.centre', source: SGR_A.source } };
  const labels = [
    { id: 'galaxy:here', key: 'galaxy.here', subKey: 'galaxy.hereSub', pos: [0, 0, 0], range: [-99, -99, 21.35, 21.6], priority: 82, anchor: 'bottom', m: R0,
      fact: { key: 'galaxy.fact.here', source: R0_SOURCE } },
    centreLabel,
    { id: 'galaxy:milkyWay', key: 'galaxy.milkyWay', pos: toLayer(frame, -DISC_RADIUS * 0.76, DISC_RADIUS * 0.76, 0), range: [20.8, 21.0, 21.45, 21.6], priority: 66, anchor: 'bottom', m: GALAXY.discRadius * 2,
      fact: { key: 'galaxy.fact.milkyWay', source: `${DISC_SOURCE}; ${STAR_COUNT.source}` } },
    { id: 'galaxy:orionArm', key: 'galaxy.arm.orion', pos: toLayer(frame, q[0], q[1], 0), range: [19.2, 19.4, 20.7, 20.9], priority: 64, anchor: 'right', m: LOCAL_ARM.widthM,
      fact: { key: 'galaxy.fact.orionArm', source: LOCAL_ARM.source } },
    { id: 'galaxy:perseusArm', key: 'galaxy.arm.perseus', pos: onArm('perseus', -0.12), range: [19.75, 19.95, 21.0, 21.2], priority: 58, anchor: 'right', m: (armRadius(arm('perseus'), 0) - 1) * R0,
      fact: { key: 'galaxy.fact.perseusArm', source: ARMS.source } },
    { id: 'galaxy:sagittariusArm', key: 'galaxy.arm.sagittarius', pos: onArm('sagittarius', 0.14), range: [19.75, 19.95, 21.0, 21.2], priority: 57, anchor: 'left', m: (1 - armRadius(arm('sagittarius'), 0)) * R0,
      fact: { key: 'galaxy.fact.sagittariusArm', source: ARMS.source } },
    { id: 'galaxy:scutumArm', key: 'galaxy.arm.scutum', pos: onArm('scutum', 0.3), range: [20.05, 20.25, 21.0, 21.2], priority: 55, anchor: 'left', m: 2 * BAR.halfLengthKpc * KPC,
      fact: { key: 'galaxy.fact.scutumArm', source: `${ARMS.source}; ${BAR.source}` } },
    { id: 'galaxy:lmc', key: 'galaxy.lmc', pos: lmc.pos, range: [21.1, 21.3, 99, 99], priority: 60, anchor: 'right', m: lmc.m, distanceSub: true,
      fact: { key: 'galaxy.fact.lmc', source: lmc.source } },
    { id: 'galaxy:smc', key: 'galaxy.smc', pos: smc.pos, range: [21.1, 21.3, 99, 99], priority: 56, anchor: 'left', m: smc.m, distanceSub: true,
      fact: { key: 'galaxy.fact.smc', source: smc.source } },
  ];
  // 성운의 라벨은 팔의 이름이 다 나오기 전에 물러난다: 태양 둘레에 글자가 몰리지 않게.
  const landmarkRange = { orionNebula: [18.55, 18.8, 19.7, 19.9], crab: [19.45, 19.65, 20.0, 20.2], eagle: [19.45, 19.65, 20.0, 20.2] };
  for (const mark of LANDMARKS) {
    labels.push({ id: `galaxy:${mark.id}`, key: `galaxy.landmark.${mark.id}`, pos: galacticToLocal(mark.l, mark.b, [0, 0, 0], mark.m / U), range: landmarkRange[mark.id], priority: 50, anchor: 'right', m: mark.m, distanceSub: true,
      fact: { key: `galaxy.fact.${mark.id}`, source: mark.source } });
  }
  for (const l of labels) { l.names = l.id.slice('galaxy:'.length); l.text = ''; l.kind = 'place'; l.opacity = 1; }
  // 글자는 언어·단위가 바뀔 때만 다시 만든다
  const refresh = () => {
    const { t, fmt } = app;
    for (const l of labels) {
      const distance = l.m != null ? fmt.distance(l.m, { long: true, digits: 2 }) : '';
      l.text = t(l.key);
      l.sub = l.distanceSub ? fmt.distance(l.m, { digits: 2 }) : l.subKey ? t(l.subKey, { distance: fmt.distance(l.m ?? 0, { digits: 2 }) }) : undefined;
      l.fact.vars = { distance, mass: fmt.compactLong(l.mass ?? 0), low: fmt.compactLong(STAR_COUNT.low), high: fmt.compactLong(STAR_COUNT.high), year: fmt.year('1054') };
    }
    crew.refresh();
  };
  // 함께 만든 사람들의 별자리: 탐색 모드에서만 보인다. 라벨은 스스로 켜고 끈다
  const crew = createCrew(app), all = [...labels, ...crew.labels];
  object.add(crew.object);
  refresh();
  const off = app.bus.on('lang', refresh);

  let low = null;
  return {
    id: 'galaxy', unitLog: 20, range: [18.5, 18.9, 21.6, 22], object,
    // 안에서는 팔을 따라 비스듬히, 물러나면서 원반을 내려다보는 쪽으로 돌고, 보는 곳을 은하 중심 쪽으로 옮겨 은하 전체가 화면 가운데에 오게 한다
    poses: [{ log: 19.3, yaw: 0.5, pitch: 0.55 }, { log: 20.5, yaw: 1.14, pitch: 0.48, dist: 3.5, target: toward(20.5, 0.45) }, { log: 20.85, yaw: 1.2, pitch: 0.47, dist: 3.5, target: toward(20.85, 0.62) }],
    animated: (frame) => !app.reducedMotion && frame.quality !== 'low', // 별의 반짝임 (낮은 화질에서는 멈춘다)
    update(frame) {
      const log = frame.view.log, scale = object.scale.x, twinkle = app.reducedMotion || frame.quality === 'low' ? 0 : TWINKLE;
      if ((frame.quality === 'low') !== low) {
        low = frame.quality === 'low';
        disc.geometry.setDrawRange(0, Math.round(disc.userData.count * (low ? LOW : 1)));
        near.geometry.setDrawRange(0, Math.round(near.userData.count * (low ? LOW : 1)));
        dust.geometry.setDrawRange(0, Math.round(dust.userData.count * (low ? LOW : 1)));
      }
      near.visible = log < 20.8;
      dust.visible = log > 19.6;
      companion.visible = log > 20.6;
      // 빛 면은 은하를 바깥에서 볼 때만: 원반 안에서는 면이 카메라를 가로질러 띠로 보인다. 낮은 화질에서는 그리지 않는다.
      const glowLevel = low ? 0 : smoothstep(19.85, 20.6, log);
      glow.visible = glowLevel > 0.004;
      const away = smoothstep(20.7, 21.6, log);       // 멀어지면 별빛이 한 점으로 모인다: 그만큼 밝혀서 은하가 꺼지지 않게 한다
      glow.material.userData.fadeBase = glowLevel * (0.62 + 0.33 * away);
      updateSprites(starMat, frame, scale, twinkle, (low ? 1.45 : 1) * (1 + 1.6 * away));
      updateSprites(dustMat, frame, scale, 0, low ? 1.3 : 1);
      updateSprites(sunMat, frame, scale, twinkle * 0.6, 1);
      updateSprites(companionMat, frame, scale, twinkle, 1);
      toCentre.material.userData.fadeBase = 0.22 * smoothstep(19.6, 20.2, log);
      sunOrbit.material.userData.fadeBase = 0.17 * smoothstep(20.1, 20.6, log);
      for (let i = 0; i < labels.length; i++) labels[i].opacity = rangeFade(labels[i].range, log);
      tagLine.material.userData.fadeBase = 0.6 * centreLabel.opacity;
      tagLine.visible = centreLabel.opacity > 0.01;
      crew.update(frame);
    },
    labels: () => all,
    crew: crew.find, // 이름 → 그 별의 라벨 (여권의 "내 별 보러 가기")
    dispose() { off(); },
  };
}
