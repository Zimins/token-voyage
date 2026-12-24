// 책상 레이어: 여정의 첫 장면. 밤의 책상, 켜진 노트북, 스탠드, 김이 오르는 잔.
// 단위: 1 = 1 m. 원점 = 내 컴퓨터(노트북 경첩의 한가운데). 책상 윗면이 y = 0, 토큰 줄은 원점에서 +X 로 나간다 (data/world.js 의 ①).
// 이 방은 본보기일 뿐 실제 사용자의 방이 아니다: 치수는 HUMAN 의 대표값이다.
// 움직임은 frame.time 만 따른다: 화면에 글이 찍히고, 글자 자리가 깜박이고, 김이 오른다. 움직임 줄이기에서는 멈춘 그림이다.
import { FACTS } from '../data/facts.js';
import { lineReaches } from './desk.build.js';
import { DESK, LAPTOP } from './desk.light.js';
import { createDeskObjects } from './desk.meshes.js';
import { CARET } from './desk.props.js';

const RANGE = [-0.5, -0.5, 0.5, 1.0];            // 사라지는 구간은 home 이 나타나는 구간과 같다 (둘의 투명도를 더하면 1)
const TYPE_RATE = 19, HOLD = 2.6, LEAD = 0.3;   // 초당 글자 수, 다 찍고 쉬는 시간(초), 시작할 때 이미 찍혀 있는 몫
const STEAM_PERIOD = 5.2, STEAM_RISE = 0.07;
const EDGE_Z = 0.16;
// 카메라: 가까이서는 화면과 자판, 1 m 에서는 책상 전체가 화면 위쪽 2/3 에 놓인다 (아래 1/3 은 스토리의 글 자리)
const POSES = [
  { log: -0.5, yaw: -0.5, pitch: 0.36, dist: 3.2, target: [0.22, 0.16, 0.1] },
  { log: 0.05, yaw: -0.56, pitch: 0.4, dist: 2.55, target: [0.13, -0.2, 0.05] },
];

export function createLayer(app) {
  const { group: object, info, solidFace, solidLine, glyphs, caret, steamA, steamB, lampHalo, originHalo } = createDeskObjects(app);

  const stream = info.stream, sinT = Math.sin(LAPTOP.tilt), cosT = Math.cos(LAPTOP.tilt);
  const typing = stream.chars / TYPE_RATE, cycle = typing + HOLD;
  function setTyped(c, caretOn) {
    glyphs.geometry.setDrawRange(0, (info.staticQuads + stream.quads[c]) * 6);
    const s = stream.s[c] - CARET.drop, lift = 0.0007;
    caret.position.set(stream.x[c], LAPTOP.t + s * cosT + lift * sinT, -s * sinT + lift * cosT);
    caret.visible = caretOn;
  }
  function setSteam(line, phase) {
    line.position.y = (phase - 0.5) * STEAM_RISE;
    line.material.userData.fadeBase = Math.sin(Math.PI * phase) ** 2 * 0.85;
  }

  const computer = { id: 'desk:computer', pos: [0, LAPTOP.t + (LAPTOP.sh + 0.012) * cosT, -(LAPTOP.sh + 0.012) * sinT], text: '', kind: 'place', priority: 80, anchor: 'top', fact: { key: 'desk.computerFact', vars: { length: '' }, source: '' } };
  const keys = { id: 'desk:keys', pos: [0, LAPTOP.t, 0.095], text: '', kind: 'place', priority: 30, anchor: 'bottom', fact: { key: 'desk.keysFact', vars: { characters: '', points: '', length: '' }, source: '' } };
  // 책상 끝의 표시는 줄이 지나는 곳에서 가장자리를 따라 앞쪽으로 조금 비켜 둔다 (글자가 줄을 덮지 않게)
  const edgeOfDesk = { id: 'desk:edge', pos: [DESK.x1, 0, EDGE_Z], text: '', kind: 'place', priority: 50, anchor: 'bottom', fact: { key: 'desk.edgeFact', vars: { distance: '', tokens: '' }, source: '' } };
  const labels = [computer, keys, edgeOfDesk];
  const refresh = () => {
    const { t, fmt } = app, perToken = FACTS.metresPerToken.value;
    computer.text = t('desk.computer'); computer.fact.vars.length = fmt.distance(perToken, { long: true }); computer.fact.source = t('desk.sourceLine');
    keys.text = t('desk.keys'); keys.fact.vars.characters = fmt.full(FACTS.charsPerToken.value); keys.fact.vars.points = fmt.full(12); keys.fact.vars.length = fmt.distance(perToken, { long: true }); keys.fact.source = t('desk.sourceToken');
    edgeOfDesk.text = t('desk.edge'); edgeOfDesk.fact.vars.distance = fmt.distance(DESK.x1); edgeOfDesk.fact.vars.tokens = fmt.full(Math.round(DESK.x1 / perToken)); edgeOfDesk.fact.source = t('desk.sourceTypical');
  };
  refresh();
  const off = app.bus.on('lang', refresh);

  return {
    id: 'desk', unitLog: 0, range: RANGE, object, poses: POSES,
    animated: () => !app.reducedMotion,
    update(frame) {
      // 스러지는 동안에는 깊이를 쓰지 않는다: 거의 투명한 물체가 이웃 레이어를 가리지 않게
      solidFace.depthWrite = solidLine.depthWrite = frame.opacity > 0.5;
      lampHalo.quaternion.copy(frame.camera.quaternion); originHalo.quaternion.copy(frame.camera.quaternion);
      if (app.reducedMotion) { setTyped(stream.chars, true); setSteam(steamA, 0.5); setSteam(steamB, 0); return; }
      const time = frame.time, at = (time + LEAD * typing) % cycle;
      if (at < typing) setTyped(Math.min(stream.chars, Math.floor(at * TYPE_RATE)), true);
      else setTyped(stream.chars, (at - typing) % 1.06 < 0.56);
      const p = (time / STEAM_PERIOD) % 1;
      setSteam(steamA, p); setSteam(steamB, (p + 0.5) % 1);
    },
    labels(frame) {
      // 스토리에서는 컴퓨터 하나만 가리킨다. 탐색에서는 눌러 볼 곳을 더 보여 준다 (책상 끝은 내 줄이 거기까지 닿았을 때만)
      // 멀어지면 책상이 화면에서 작아지므로 자잘한 이름은 먼저 거둔다
      const explore = frame.mode === 'explore' ? 1 : 0, log = frame.view.log, far = Math.min(1, Math.max(0, (0.4 - log) / 0.2));
      keys.opacity = explore * far; edgeOfDesk.opacity = explore * far * lineReaches(app, DESK.x1);
      return labels;
    },
    dispose() { off(); },
  };
}
