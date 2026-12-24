// 화질 자동 선택용 프레임 간격 감시 (순수 계산, 테스트 대상).
// 연달아 그린 프레임 사이의 간격(ms)을 받아 window 개씩 묶고, 묶음의 75번째 백분위가 slowMs 를 넘는 일이
// strikes 번 연속이면 'low' 를 돌려준다. 한 번의 멈칫(탭 전환, 셰이더 컴파일, GC)으로는 내려가지 않는다:
//   · 시작하고 처음 skip 개, 그리고 reset() 뒤의 skip 개는 버린다
//   · maxMs 보다 긴 간격은 멈칫으로 보고 버린다
// 세션 내내 돌기 때문에, 책상에서는 빠르고 은하에서는 느린 기기도 나중에 내려갈 수 있다. 올리지는 않는다.
export function createFrameMonitor({ window = 50, skip = 10, slowMs = 26, maxMs = 100, strikes = 2 } = {}) {
  const samples = new Float32Array(window), sorted = new Float32Array(window);
  let count = 0, skipped = 0, bad = 0;
  return {
    // 프레임 간격 하나를 넣는다. 화질을 낮춰야 하면 'low', 아니면 null.
    push(intervalMs) {
      if (!(intervalMs > 0) || intervalMs > maxMs) return null;
      if (skipped < skip) { skipped++; return null; }
      samples[count++] = intervalMs;
      if (count < window) return null;
      count = 0;
      sorted.set(samples); sorted.sort();
      const p75 = sorted[Math.floor(window * 0.75)];
      bad = p75 > slowMs ? bad + 1 : 0;
      if (bad < strikes) return null;
      bad = 0;
      return 'low';
    },
    // 탭이 가려졌다 돌아오거나 화면 크기가 바뀌면 부른다: 모으던 묶음을 버리고 다시 데운다. 연속 횟수는 유지한다.
    reset() { count = 0; skipped = 0; },
    get strikes() { return bad; },
  };
}
