// 카메라 리그. 배율마다 정해 둔 자세(키프레임)를 view.log 로 부드럽게 잇는다.
// 자세: 원점 근처 target 을 dist 만큼 떨어져서 본다. yaw 0 = +Z 쪽에서 -Z 를 봄(+X 가 화면 오른쪽), pitch = 지면에서 올려 잡은 각.
// 단위는 보기 단위(보기 반경 = 1).
// 기본 키프레임(POSE_KEYS)에는 주인 레이어(owner)가 적혀 있다. 레이어가 poses 를 내면 그 레이어 몫의 기본 키프레임을 대신한다:
//   createLayer(app) → { …, poses: [{ log, yaw, pitch, dist?, target? }] }   (log 는 그 레이어의 range 안이어야 한다)
// 그래서 장면 담당자는 이 파일을 고치지 않고 자기 배율의 카메라를 다듬는다.
import { Vector3 } from 'three';
import { clamp, lerp, smootherstep } from '../util/ease.js';

export const FOV = 36;
export const POSE_KEYS = [
  { owner: 'desk', log: -0.5, yaw: -0.55, pitch: 0.40, dist: 3.2, target: [0.25, 0.12, 0] }, // 책상: 가까운 3/4 시점
  { owner: 'desk', log: 0.4, yaw: -0.55, pitch: 0.42, dist: 3.3, target: [0.2, 0.1, 0] },
  { owner: 'home', log: 1.2, yaw: -0.65, pitch: 0.55, dist: 3.4, target: [0.15, 0.05, 0] },  // 집
  { owner: 'street', log: 2.3, yaw: -0.5, pitch: 0.70, dist: 3.4, target: [0.1, 0, 0] },     // 거리
  { owner: 'city', log: 3.8, yaw: -0.35, pitch: 0.86, dist: 3.4, target: [0.05, 0, 0] },     // 도시: 높은 사선
  { owner: 'region', log: 5.2, yaw: -0.25, pitch: 0.95, dist: 3.4, target: [0, 0, 0] },      // 지방
  { owner: 'earth', log: 6.9, yaw: -0.3, pitch: 0.38, dist: 3.5, target: [0.15, -0.25, 0] }, // 지구: 곡률이 보이는 지평선
  { owner: 'moon', log: 8.6, yaw: -0.2, pitch: 0.62, dist: 3.5, target: [0, 0, 0] },         // 달
  { owner: 'solar', log: 11.3, yaw: -0.12, pitch: 0.98, dist: 3.5, target: [0, 0, 0] },      // 태양계: 기울인 위에서 보기
  { owner: 'stars', log: 16, yaw: 0.25, pitch: 0.5, dist: 3.5, target: [0, 0, 0] },          // 별
  { owner: 'galaxy', log: 20.3, yaw: 0.45, pitch: 0.58, dist: 3.5, target: [0, 0, 0] },      // 은하: 기울어진 원반
  { owner: 'cosmos', log: 24.5, yaw: 0.2, pitch: 0.42, dist: 3.6, target: [0, 0, 0] },       // 우주
];
export const PITCH_MIN = 0.06, PITCH_MAX = 1.48, YAW_LIMIT = 1.6;
const num = Number.isFinite;

export function createRig(camera) {
  const pose = { log: 0, yaw: 0, pitch: 0, dist: 3.4, target: [0, 0, 0] };
  const user = { yaw: 0, pitch: 0 }; // 탐색 모드에서 사용자가 돌린 양
  const target = new Vector3();
  const custom = new Map();          // 레이어 id → 그 레이어가 낸 키프레임
  let keys = POSE_KEYS;
  let basePitch = POSE_KEYS[0].pitch; // 사용자 회전을 더하기 전의 pitch (회전 한계의 기준)

  function rebuild() {
    keys = POSE_KEYS.filter((k) => !custom.has(k.owner));
    for (const list of custom.values()) keys = keys.concat(list);
    keys.sort((a, b) => a.log - b.log || (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0)); // 합치는 순서와 무관하게 같은 결과
  }

  // view.log 의 자세를 out 에 채워 돌려준다 (순수 함수).
  function poseAt(log, out = pose) {
    let i = 0;
    while (i < keys.length - 2 && log > keys[i + 1].log) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
    const t = smootherstep(a.log, b.log, log);
    out.log = log;
    out.yaw = lerp(a.yaw, b.yaw, t); out.pitch = lerp(a.pitch, b.pitch, t); out.dist = lerp(a.dist, b.dist, t);
    out.target[0] = lerp(a.target[0], b.target[0], t); out.target[1] = lerp(a.target[1], b.target[1], t); out.target[2] = lerp(a.target[2], b.target[2], t);
    return out;
  }

  const rig = {
    pose: poseAt,
    current: pose,
    user,
    get keys() { return keys; },
    // 레이어 owner 의 키프레임을 바꿔 끼운다. range = 그 레이어의 [a, b, c, d] (있으면 log 가 a … d 안인지 본다). poses 가 비면 기본값으로 돌아간다.
    setPoses(owner, poses, range = null) {
      const list = [];
      for (const p of Array.isArray(poses) ? poses : []) {
        const inRange = !range || (p?.log >= range[0] && p?.log <= range[3]);
        if (!p || !num(p.log) || !num(p.yaw) || !num(p.pitch) || !inRange) { console.error(`[rig] ${owner}: ignored a pose (needs finite log, yaw, pitch, and log inside the layer's range)`, p); continue; }
        const t = Array.isArray(p.target) && p.target.length === 3 && p.target.every(num) ? p.target : [0, 0, 0];
        list.push({ owner, log: p.log, yaw: p.yaw, pitch: clamp(p.pitch, PITCH_MIN, PITCH_MAX), dist: num(p.dist) ? p.dist : 3.4, target: [t[0], t[1], t[2]] });
      }
      if (list.length) custom.set(owner, list); else custom.delete(owner);
      rebuild();
    },
    // 카메라에 적용한다. override = { yaw?, pitch?, dist?, target?, mix? } (디렉터), orbit = 사용자 회전을 더할지
    apply(log, aspect, override = null, orbit = false) {
      poseAt(log, pose);
      if (override) {
        const k = override.mix ?? 1;
        if (override.yaw != null) pose.yaw = lerp(pose.yaw, override.yaw, k);
        if (override.pitch != null) pose.pitch = lerp(pose.pitch, override.pitch, k);
        if (override.dist != null) pose.dist = lerp(pose.dist, override.dist, k);
        if (override.target) for (let i = 0; i < 3; i++) pose.target[i] = lerp(pose.target[i], override.target[i], k);
      }
      basePitch = pose.pitch;
      if (orbit) {
        // 배율이 바뀌어 기준 pitch 가 달라지면 사용자 몫을 다시 한계 안으로 넣는다: 한계에 닿은 뒤 "숨은 여분"이 쌓이지 않는다.
        user.pitch = clamp(user.pitch, PITCH_MIN - basePitch, PITCH_MAX - basePitch);
        pose.yaw += user.yaw; pose.pitch += user.pitch;
      }
      // 세로 화면에서도 반경 1 의 고리가 가로로 들어오도록 물러난다.
      const dist = pose.dist * Math.max(1, 1.07 / aspect);
      const cp = Math.cos(pose.pitch);
      target.set(pose.target[0], pose.target[1], pose.target[2]);
      camera.position.set(target.x + dist * cp * Math.sin(pose.yaw), target.y + dist * Math.sin(pose.pitch), target.z + dist * cp * Math.cos(pose.yaw));
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      if (camera.fov !== FOV || camera.aspect !== aspect) { camera.fov = FOV; camera.aspect = aspect; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld(true);
      return pose;
    },
    // 사용자 회전. pitch 몫은 "기준 pitch + 사용자 몫" 이 [PITCH_MIN, PITCH_MAX] 를 벗어나지 않게 그 자리에서 자른다.
    orbit(dyaw, dpitch) {
      user.yaw = clamp(user.yaw + dyaw, -YAW_LIMIT, YAW_LIMIT);
      user.pitch = clamp(user.pitch + dpitch, PITCH_MIN - basePitch, PITCH_MAX - basePitch);
    },
    resetOrbit() { user.yaw = 0; user.pitch = 0; },
  };
  return rig;
}
