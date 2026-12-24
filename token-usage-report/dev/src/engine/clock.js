// 시계. 화면에서는 실시간(tick), 영상 내보내기에서는 한 프레임씩(step) 간다.
// 레이어와 디렉터는 시간을 직접 재지 않고 여기서 받은 time 만 쓴다 (SPEC §3.2).
export function createClock() {
  let last = null;
  const clock = {
    time: 0,        // 초
    dt: 0,          // 직전 프레임과의 간격(초)
    stepped: false, // true 면 tick 이 시간을 움직이지 않는다
    // 실시간: requestAnimationFrame 이 준 시각(ms)으로 전진. 탭이 쉬다 돌아와도 0.1초 넘게 뛰지 않는다.
    tick(nowMs) {
      const dt = last == null || clock.stepped ? 0 : Math.min(0.1, Math.max(0, (nowMs - last) / 1000));
      last = nowMs;
      clock.dt = dt; clock.time += dt;
      return dt;
    },
    // 그리지 않고 건너뛴 화면 갱신: 시간은 그대로 두고 기준 시각만 옮긴다 (다음 tick 이 건너뛴 만큼 뛰지 않게).
    idle(nowMs) { last = nowMs; clock.dt = 0; },
    step(dt) { clock.dt = dt; clock.time += dt; return dt; },
    set(time) { clock.dt = 0; clock.time = time; },
    setStepped(on) { clock.stepped = Boolean(on); last = null; },
  };
  return clock;
}
