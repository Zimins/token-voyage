// 비밀 손님 일곱 (MISSIONS.md). 스크롤을 왔다갔다 한 사람에게만 잠깐 고개를 내민다. 언제 나오는지는 missions/visitors.js, 그림은 missions/visitors.art.js.
//   그리기   3D 가 아니라 오버레이 캔버스에 그린다: 자리는 장면의 점(노트북 뚜껑 · 울타리 · 도심 · 달 · 소행성대 · 프록시마)을 화면에 비춘 곳이다.
//   자리     SPOTS 의 앞에서부터, 화면 안에 다 들어오고 자막 · 카드 · 단추와 겹치지 않는 첫 곳. 그런 곳이 없으면 가장 덜 옮겨도 되는 곳에서 안으로 밀어 넣는다.
//            나와 있는 동안에는 고른 자리를 따라간다: 배율을 바꾸면 장면과 함께 움직인다. 라벨은 손님을 피한다(blocker).
//   고르기   engine.labels.addPicker. 이름표가 없고, 탐색 모드의 "보이는 것" 에는 한 줄로 나온다.
// 고정 화면(freeze) · 영상 · 패널이 열린 동안에는 app.visitors.visit 이 언제나 비어 있다.
import { Vector3 } from 'three';
import { drawVisitor, LAMP_CUT } from '../missions/visitors.art.js';
import { placeOf } from '../missions/visitors.calc.js';
import { screenPoint, LAPTOP } from './desk.light.js';
import { CITY } from './region.plan.js';
import { AU, EARTH, HUMAN, LIGHT_YEAR, MOON, equatorialToLocal, heliocentricToLocal } from '../data/world.js';
import { clamp, smoothstep } from '../util/ease.js';

const { yard: Y, floorY } = HUMAN, X0 = Y.cx - Y.w / 2, X1 = X0 + Y.w, Z0 = Y.cz - Y.d / 2, Z1 = Z0 + Y.d, KM = 1000, MLY = 1e6 * LIGHT_YEAR;
const deg = Math.PI / 180, around = (r, list) => list.map((a) => [Math.cos(a * deg) * r, 0, Math.sin(a * deg) * r]);
// 손님이 설 곳들(미터, 앞의 것부터)과, 그림 상자에서 그곳에 얹을 점(-50 … 50)
const SPOTS = {
  hedge: { on: [0, 42], at: [[X0, floorY, 6], [X0, floorY, 1], [-4, floorY, Z1], [X0, floorY, -6], [9, floorY, Z1], [13, floorY, Z0], [6, floorY, Z0], [X1, floorY, 8], [X1, floorY, -7]] },
  roof: { on: [0, 38], at: [[CITY.downtown[0] * KM, 0, CITY.downtown[1] * KM], [-1500, 0, -900], [-1900, 0, 1100], [1200, 0, -1500], [600, 0, 1600]] },
  farside: { on: [-8, 27], at: [[Math.cos(MOON.angle) * MOON.distance, -EARTH.radius, Math.sin(MOON.angle) * MOON.distance]] },
  belt: { on: [0, 35], at: [255, 285, 95, 60, 120, 310, 230, 30, 150, 200, 340, 180].map((lon) => heliocentricToLocal(lon, 0, 2.7 * AU)) },
  proxima: { on: [-23, 24], at: [equatorialToLocal(14 + 29.7 / 60, -(62 + 41 / 60), [0, 0, 0], 4.2465 * LIGHT_YEAR)] },
  between: { on: [0, 20], at: around(2.6 * MLY, [150, 60, 30, 200, 330]) },
};
const LID = [0.72, 0.3, 0.86, 0.14]; // 노트북 뚜껑 위 모서리에서의 자리 (왼쪽 끝 0 … 오른쪽 끝 1)
const LID_A = screenPoint(-LAPTOP.w / 2, LAPTOP.sh + 0.012), LID_B = screenPoint(LAPTOP.w / 2, LAPTOP.sh + 0.012);
const SIZE = 108, SMALL = 92, MARGIN = 6, NEAR = 1.0, FAR = 1.3; // NEAR … FAR: 자리에서 이만큼(로그 단위) 멀어지면 흐려져 사라진다

export function createLayer(app) {
  if (app.frozen) return null;
  const { engine } = app;
  const v = new Vector3(), a = { x: 0, y: 0, ok: false }, b = { x: 0, y: 0, ok: false };
  const box = { x: 0, y: 0, size: 0, edge: null, alpha: 0, on: false }; // 그림 상자의 가운데와 한 변 (CSS 픽셀)
  const rect = { x: 0, y: 0, w: 0, h: 0 }, area = { x0: 0, y0: 0, x1: 0, y1: 0 };
  const shade = { id: 'sheet', x: 0, y: 0, w: 0, h: 0, active: false }; // 라벨이 피하지 않는 시트(탐색 모드의 안내)의 상자, CSS 픽셀 (화질이 낮아지면 기기 픽셀의 수가 바뀐다)
  let who = null, spot = 0;

  function project(p, frame, out) {
    v.set(p[0] / frame.view.radius, p[1] / frame.view.radius, p[2] / frame.view.radius).applyMatrix4(frame.camera.matrixWorldInverse);
    out.ok = v.z < -frame.camera.near;
    v.applyMatrix4(frame.camera.projectionMatrix);
    out.x = (v.x * 0.5 + 0.5) * frame.size.w; out.y = (0.5 - v.y * 0.5) * frame.size.h;
    return out;
  }
  // i 번째 자리에 선 그림 상자. 자리가 없으면 false
  function stand(id, i, frame) {
    box.edge = null;
    if (id === 'lamp') {
      project(LID_A, frame, a); project(LID_B, frame, b);
      const flip = a.x > b.x, x0 = flip ? b.x : a.x, y0 = flip ? b.y : a.y, dx = Math.abs(b.x - a.x), dy = flip ? a.y - b.y : b.y - a.y;
      box.size = clamp(Math.hypot(dx, dy) * 0.52, 74, frame.size.w < 520 ? 84 : 96);
      box.edge = Math.atan2(dy, dx); box.x = x0 + dx * LID[i]; box.y = y0 + dy * LID[i] - LAMP_CUT * box.size;
      return a.ok && b.ok;
    }
    const s = SPOTS[id];
    box.size = frame.size.w < 520 ? SMALL : SIZE;
    project(s.at[i], frame, a);
    box.x = a.x - (s.on[0] / 100) * box.size; box.y = a.y - (s.on[1] / 100) * box.size;
    return a.ok;
  }
  const spots = (id) => (id === 'lamp' ? LID.length : SPOTS[id].at.length);
  // 라벨을 놓아도 되는 넓이 (막대 · 레일 · 아래 줄을 뺀 곳)
  function measure(frame) {
    const safe = engine.labels.safe;
    area.x0 = safe.left + MARGIN; area.y0 = safe.top + MARGIN; area.x1 = frame.size.w - safe.right - MARGIN; area.y1 = frame.size.h - safe.bottom - MARGIN;
  }
  // 다른 상자(자막 · 카드 · 단추 · 화살표)와 겹치는가. 이 프레임에 켜진 것만 본다: 손님의 상자는 맨 나중에 등록된다
  function blocked(x, y, dpr) {
    const list = engine.labels.blockers, h = box.size / 2;
    for (let i = -1; i < list.length; i++) {
      const o = i < 0 ? shade : list[i], k = i < 0 ? 1 : dpr;
      if (o.active && o.id !== 'visitors' && x + h > o.x / k && x - h < (o.x + o.w) / k && y + h > o.y / k && y - h < (o.y + o.h) / k) return o;
    }
    return null;
  }
  // 상자를 넓이 안으로 옮기고, 겹치는 것이 있으면 가장 가까운 쪽으로 비킨다. 옮긴 거리를 돌려준다.
  function settle(dpr) {
    const h = box.size / 2, x = box.x, y = box.y;
    box.x = clamp(x, area.x0 + h, Math.max(area.x0 + h, area.x1 - h)); box.y = clamp(y, area.y0 + h, Math.max(area.y0 + h, area.y1 - h));
    const o = blocked(box.x, box.y, dpr), k = o === shade ? 1 : dpr;
    if (o) {
      let best = Infinity, bx = box.x, by = box.y;
      for (let side = 0; side < 4; side++) {
        const nx = side === 0 ? o.x / k - h - 1 : side === 1 ? (o.x + o.w) / k + h + 1 : box.x, ny = side === 2 ? o.y / k - h - 1 : side === 3 ? (o.y + o.h) / k + h + 1 : box.y;
        const d = Math.abs(nx - box.x) + Math.abs(ny - box.y);
        if (d < best && nx - h >= area.x0 && nx + h <= area.x1 && ny - h >= area.y0 && ny + h <= area.y1 && !blocked(nx, ny, dpr)) { best = d; bx = nx; by = ny; }
      }
      box.x = bx; box.y = by;
    }
    return Math.hypot(box.x - x, box.y - y);
  }
  // 라벨을 놓기 전에 자리를 정하고, 라벨이 피할 상자를 낸다
  function block(frame, overlay, out) {
    const visit = app.visitors?.visit, id = visit?.id ?? null;
    box.on = false;
    if (!id || engine.fixedSize) { who = null; return false; }
    const place = placeOf(id), away = Math.max(place.from - frame.view.log, frame.view.log - place.to, 0);
    box.alpha = 1 - smoothstep(NEAR - 0.35, FAR - 0.35, away);
    if (!(box.alpha > 0)) { app.visitors.lost(); who = null; return false; }
    const dpr = overlay.dpr;
    measure(frame);
    if (who !== id) {
      who = id; spot = 0;
      let best = Infinity;
      for (let i = 0; i < spots(id) && best > 0.5; i++) {
        if (!stand(id, i, frame)) continue;
        const moved = settle(dpr);
        if (moved < best) { best = moved; spot = i; }
      }
    }
    if (!stand(id, spot, frame)) { box.x = frame.size.w / 2; box.y = frame.size.h / 2; }
    if (settle(dpr) > 2 && box.edge != null) box.edge = 0; // 모서리에서 떨어졌다: 제 발밑에서 나온다
    box.on = true;
    const h = box.size / 2;
    rect.x = box.x - h; rect.y = box.y - h; rect.w = box.size; rect.h = box.size;
    out.x = rect.x * dpr; out.y = rect.y * dpr; out.w = rect.w * dpr; out.h = rect.h * dpr;
    return true;
  }
  const look = { x: 0, y: 0, size: 0, out: 0, wave: 0, time: 0, edge: null };
  engine.overlay.addPass('visitors', (ctx, frame, overlay) => {
    if (!box.on) return;
    const visit = app.visitors.visit, k = overlay.dpr;
    if (!visit.id) return;
    look.x = box.x * k; look.y = box.y * k; look.size = box.size * k; look.edge = box.edge;
    look.out = visit.out; look.wave = visit.wave; look.time = app.reducedMotion ? 0 : visit.age / 1000;
    ctx.globalAlpha = box.alpha;
    drawVisitor(ctx, visit.id, look);
  }, 8);

  // 고르기: 그림 상자 전체(74픽셀보다 크다)가 누르는 자리다. 이미 잡힌 손님은 다시 고를 수 없다
  const label = { id: '', text: '', kind: 'place', choose: null };
  const hit = { label, layerId: 'visitors', rect, point: box };
  const here = () => {
    if (!box.on || !(app.visitors.visit.out > 0.2) || app.visitors.visit.caughtAt >= 0) return null;
    label.id = `visitor:${app.visitors.visit.id}`; label.text = app.t('missions.visitor.someone'); label.choose = app.visitors.greet;
    return hit;
  };
  const covers = (x, y, pad) => box.on && x >= rect.x - pad && x <= rect.x + rect.w + pad && y >= rect.y - pad && y <= rect.y + rect.h + pad;
  engine.labels.addPicker('visitors', (x, y, pad) => (covers(x, y, pad) ? here() : null), here);

  return {
    id: 'visitors', unitLog: null, range: null, object: null,
    box, block, covers,
    // 손님이 나오기 직전에: 피할 시트의 상자(무대 기준 CSS 픽셀)를 알린다. 없으면 null
    avoid(r) { shade.active = r !== null; if (r) { shade.x = r.x; shade.y = r.y; shade.w = r.width; shade.h = r.height; } },
    animated: () => app.visitors?.visit.id != null,
    update() {},
    dispose() { engine.overlay.removePass('visitors'); engine.labels.removePicker('visitors'); engine.labels.removeBlocker('visitors'); },
  };
}
