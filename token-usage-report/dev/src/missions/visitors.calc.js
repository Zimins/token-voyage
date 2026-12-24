// 손님을 부르는 몸짓의 셈 (MISSIONS.md). 화면도 시계도 모르는 순수한 계산이다: tools/visitors.test.mjs 가 적어 둔 움직임을 그대로 먹여 본다.
//   createDetector() → { feed(log, ms) → null | 손님 id | NOBODY, reset() }
//     log  지금 보는 배율 log10(m)      ms  엔진 프레임의 시각. 프레임마다 부르며 아무것도 새로 만들지 않는다
//     되돌림 = 한쪽으로 가다가 TURN 넘게 반대로 돌아선 것. 자리는 가장 멀리 갔던 끝점이다. 그보다 작은 떨림은 세지 않는다.
//     손님이 나오는 때: 움직인 시간으로 SPAN 안에, 되돌림 셋이
//       ① 저마다 그 손님의 자리(from … to) 안에 있거나   ② 잇달아 있고, 그 셋의 한가운데가 자리 안이며 폭이 WIDE 를 넘지 않는다
//       ② 는 트랙패드처럼 한 번에 멀리 가는 손을 위한 것이다: 자리를 가운데 두고 오가면 끝점이 조금 벗어나도 된다.
//     아무도 살지 않는 데서 셋을 채우면 NOBODY 를 준다 (조용한 귀띔).
//     움직이지 않은 시간은 REST 까지만 센다: 멈칫멈칫 오가는 사람도 부를 수 있다. 한참 쉬면 부르는 쪽이 reset() 한다.
//   createPatience() → { left(id, met, now), ready(id, now), reset() }   간 손님이 언제 또 나올 수 있는가
//   stepVisit(visit, dt, still, hold)   나온 손님의 한 걸음: 나오기 → 7초 동안 이쪽을 보기 → 숨기. 잡히면 손을 흔들고, 말풍선을 읽을 만큼 더 있다가 숨는다
export const PLACES = [
  { id: 'lamp', from: -0.5, to: 0.2 },        // 책상: 가장 가까운 쪽 끝이라 안쪽이 좁다. 스토리의 책상 장면(0 … 0.15)까지 든다
  { id: 'hedge', from: 0.75, to: 1.45 },
  { id: 'roof', from: 3.25, to: 3.95 },
  { id: 'farside', from: 8.35, to: 9.05 },
  { id: 'belt', from: 11.25, to: 11.95 },
  { id: 'proxima', from: 16.25, to: 16.95 },
  { id: 'between', from: 22.25, to: 22.95 },
];
const BY_ID = new Map(PLACES.map((p) => [p.id, p]));
export const placeOf = (id) => BY_ID.get(id) ?? null; // 프레임마다 불린다: 새로 만드는 것이 없게
export const NOBODY = 'nobody';
export const TURNS = 3, SPAN = 6000, TURN = 0.1, WIDE = 1.2, REST = 300;
const KEEP = 12; // 기억하는 되돌림의 수

export function createDetector(places = PLACES) {
  const at = new Float64Array(KEEP), when = new Float64Array(KEEP); // 되돌림의 자리와 그때의 "움직인 시간" (돌려 쓴다)
  let count = 0, moved = 0, last = NaN, lastMs = 0, end = 0, dir = 0;
  function reset() { count = 0; moved = 0; last = NaN; dir = 0; }

  function judge() {
    let recent = 0;
    while (recent < Math.min(count, KEEP) && moved - when[(count - 1 - recent) % KEEP] <= SPAN) recent++;
    if (recent < TURNS) return null;
    const newest = at[(count - 1) % KEEP];
    for (let p = 0; p < places.length; p++) {
      const { from, to } = places[p];
      if (newest < from || newest > to) continue;
      let n = 0;
      for (let i = 0; i < recent; i++) { const x = at[(count - 1 - i) % KEEP]; if (x >= from && x <= to) n++; }
      if (n >= TURNS) return places[p].id;
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < TURNS; i++) { const x = at[(count - 1 - i) % KEEP]; if (x < lo) lo = x; if (x > hi) hi = x; }
    if (hi - lo <= WIDE) for (let p = 0; p < places.length; p++) if ((lo + hi) / 2 >= places[p].from && (lo + hi) / 2 <= places[p].to) return places[p].id;
    return NOBODY;
  }
  return {
    reset,
    feed(log, ms) {
      if (!Number.isFinite(log) || !Number.isFinite(ms)) return null;
      if (Number.isNaN(last) || ms < lastMs) { reset(); last = end = log; lastMs = ms; return null; }
      if (log === last) return null;             // 멈춰 있는 동안은 시각도 옮기지 않는다: 다시 움직일 때 REST 까지만 센다
      moved += Math.min(ms - lastMs, REST); last = log; lastMs = ms;
      if (dir === 0) { if (Math.abs(log - end) >= TURN) { dir = Math.sign(log - end); end = log; } return null; }
      if ((log - end) * dir >= 0) { end = log; return null; }
      if (Math.abs(log - end) < TURN) return null;
      at[count % KEEP] = end; when[count % KEEP] = moved; count++;
      dir = -dir; end = log;
      const who = judge();
      if (who && who !== NOBODY) count = 0;      // 다시 부르려면 처음부터 오간다
      return who;
    },
  };
}

// 처음 놓친 손님은 곧바로 다시 부를 수 있다. 이미 인사했거나 두 번 모른 척한 손님은 AGAIN 동안 쉰다: 그 둘레를 오래 오가며 보는 사람을 가리지 않게
export const AGAIN = 45000;
export function createPatience() {
  const passed = new Map(), until = new Map();
  return {
    left(id, met, now) { const n = (passed.get(id) ?? 0) + 1; passed.set(id, n); if (met || n > 1) until.set(id, now + AGAIN); },
    ready: (id, now) => !(now < until.get(id)),
    reset() { passed.clear(); until.clear(); },
  };
}

export const ENTER = 700, STAY = 7000, LEAVE = 450, WAVE = 1900, TALK = 4300, HOLD_MAX = 30000;
export const newVisit = () => ({ id: null, age: 0, until: 0, caughtAt: -1, out: 0, wave: 0 });
export function startVisit(v, id) { v.id = id; v.age = 0; v.until = ENTER + STAY; v.caughtAt = -1; v.out = 0; v.wave = 0; return v; }
export function catchVisit(v) { if (!v.id || v.caughtAt >= 0) return false; v.caughtAt = v.age; v.until = v.age + TALK; return true; }
// 한 걸음. still = 움직임 줄이기(미끄러지지 않고 서 있다가 사라진다), hold = 키보드 초점이 손님에게 있다(기다려 준다). 끝났으면 false 를 돌려주고 비운다.
export function stepVisit(v, dt, still = false, hold = false) {
  if (!v.id) return false;
  v.age += dt;
  if (hold && v.caughtAt < 0 && v.age < HOLD_MAX) v.until = Math.max(v.until, v.age + 1500);
  const over = v.age - v.until;
  if (over >= (still ? 0 : LEAVE)) { v.id = null; v.out = 0; v.wave = 0; return false; }
  v.out = still ? 1 : Math.min(1, v.age / ENTER, over > 0 ? 1 - over / LEAVE : 1);
  const w = v.caughtAt < 0 ? 0 : (v.age - v.caughtAt) / WAVE;
  v.wave = w <= 0 || w >= 1 ? 0 : still ? 0.36 : w;
  return true;
}
