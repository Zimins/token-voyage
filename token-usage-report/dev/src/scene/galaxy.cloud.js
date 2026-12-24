// 점 묶음: 은하·우주 레이어의 모형이 점을 쌓아 두는 그릇. three 를 쓰지 않는다(모형과 함께 node 에서 그대로 시험한다).
// 점 하나 = 위치(레이어 단위) · 색과 밝기 · 지름(레이어 단위) · 보이는 배율 구간 [from, to] (view.log) · 씨앗(0..1, 반짝임의 박자).
// 지름을 길이로 갖고 있어서 재질(galaxy.points.js)이 배율에 맞는 픽셀 크기와 밝기를 계산한다.
import { rng } from '../util/rng.js';

export function createCloud(capacity = 1024) {
  const cloud = {
    pos: new Float32Array(capacity * 3), color: new Float32Array(capacity * 4), data: new Float32Array(capacity * 4), count: 0,
    add(x, y, z, r, g, b, a, diameter, from = -99, to = 99, seed = 0) {
      if (cloud.count * 3 === cloud.pos.length) grow();
      const i = cloud.count++, p = i * 3, c = i * 4;
      cloud.pos[p] = x; cloud.pos[p + 1] = y; cloud.pos[p + 2] = z;
      cloud.color[c] = r; cloud.color[c + 1] = g; cloud.color[c + 2] = b; cloud.color[c + 3] = a;
      cloud.data[c] = diameter; cloud.data[c + 1] = from; cloud.data[c + 2] = to; cloud.data[c + 3] = seed;
    },
  };
  function grow() {
    const n = Math.max(1024, cloud.count * 2);
    for (const [key, width] of [['pos', 3], ['color', 4], ['data', 4]]) { const next = new Float32Array(n * width); next.set(cloud[key]); cloud[key] = next; }
  }
  return cloud;
}

// 점의 순서를 씨앗으로 섞고 길이에 맞게 자른 배열을 돌려준다. 섞어 두면 앞에서부터 일부만 그려도(낮은 화질) 전체가 고르게 성기어진다.
export function packCloud(cloud, seed = null) {
  const n = cloud.count;
  const pos = new Float32Array(n * 3), color = new Float32Array(n * 4), data = new Float32Array(n * 4);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  if (seed != null) {
    const rand = rng(seed);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
  }
  for (let i = 0; i < n; i++) {
    const s = order[i];
    pos.set(cloud.pos.subarray(s * 3, s * 3 + 3), i * 3);
    color.set(cloud.color.subarray(s * 4, s * 4 + 4), i * 4);
    data.set(cloud.data.subarray(s * 4, s * 4 + 4), i * 4);
  }
  return { pos, color, data, count: n };
}
