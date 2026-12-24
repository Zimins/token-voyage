// 책상의 지오메트리(desk.props.js)를 재질과 함께 장면 객체로 만든다. desk 레이어는 전부를, home 레이어는 간추린 것(lite)을 쓴다.
// 그리는 순서와 깊이는 desk.props.js 의 머리말대로: 단단한 물체만 깊이를 쓰고, 줄(y = 0)과 겹치는 납작한 면은 쓰지 않는다.
import { Group, LineSegments } from 'three';
import { faceMaterial, lineMat } from './desk.build.js';
import { createGlyphAtlas } from './desk.glyphs.js';
import { LAMP, LAPTOP } from './desk.light.js';
import { buildDesk } from './desk.props.js';

export function createDeskObjects(app, { lite = false } = {}) {
  const group = new Group();
  const { sets: S, info } = buildDesk({ lite });
  const solidFace = faceMaterial(app, { depth: true }), solidLine = lineMat(app, { depth: true });
  const add = (o) => { group.add(o); return o; };
  add(S.floorFill.mesh(faceMaterial(app, { additive: true }), -70));
  if (!lite) add(S.floorLines.object(lineMat(app), -60));
  add(S.solidFaces.mesh(solidFace, -50));
  add(S.solidLines.object(solidLine, -45));
  add(S.flatFaces.mesh(faceMaterial(app), -40));
  add(S.flatLines.object(lineMat(app), -38));
  add(S.screenFaces.mesh(faceMaterial(app), -30));
  add(S.screenLines.object(lineMat(app), -28));
  add(S.glow.mesh(faceMaterial(app, { additive: true }), -10));
  const lampHalo = add(S.lampHalo.mesh(faceMaterial(app, { additive: true }), -6));
  const originHalo = add(S.originHalo.mesh(faceMaterial(app, { additive: true }), -5));
  lampHalo.position.set(LAMP.bulb[0], LAMP.bulb[1], LAMP.bulb[2]); lampHalo.scale.setScalar(0.1);
  originHalo.position.set(0, LAPTOP.t, 0.001); originHalo.scale.setScalar(0.034);
  const out = { group, info, solidFace, solidLine, lampHalo, originHalo, glyphs: null, caret: null, steamA: null, steamB: null };
  if (lite) return out;
  out.glyphs = add(S.glyphs.mesh(faceMaterial(app, { additive: true, map: createGlyphAtlas() }), -25));
  out.caret = add(S.caret.mesh(faceMaterial(app, { additive: true }), -22));
  // 김 두 벌: 같은 모양이 반 박자 어긋나 오른다
  out.steamA = add(S.steam.object(lineMat(app, { additive: true }), -8));
  out.steamB = add(new LineSegments(out.steamA.geometry, lineMat(app, { additive: true })));
  out.steamB.frustumCulled = false; out.steamB.renderOrder = -8;
  return out;
}
