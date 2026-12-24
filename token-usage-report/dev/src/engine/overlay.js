// 3D 위에 겹치는 2D 캔버스. 라벨과 자막을 DOM 이 아니라 여기에 그려, 화면과 영상이 같은 픽셀이 되게 한다.
// 캔버스는 기기 픽셀 크기다: CSS 픽셀 값에는 dpr 을 곱해서 쓴다 (overlay.px(n)).
import { FONT_STACK } from '../fonts.js';

export function createOverlay({ canvas }) {
  const ctx = canvas.getContext('2d');
  const passes = [];
  const overlay = {
    canvas, ctx,
    width: 1, height: 1, dpr: 1, // width/height 는 기기 픽셀
    px: (n) => n * overlay.dpr,
    // CSS 픽셀 크기의 글꼴 문자열. 프레임마다 부르지 말고 dpr 이 바뀔 때만 만들어 둔다.
    font: (sizePx, weight = 500) => `${weight} ${Math.round(sizePx * overlay.dpr * 100) / 100}px ${FONT_STACK}`,
    // pixelW · pixelH: 기기 픽셀. 엔진이 WebGL 캔버스의 실제 버퍼 크기를 그대로 넘긴다(두 캔버스가 1픽셀도 어긋나지 않게).
    resize(pixelW, pixelH, dpr) {
      overlay.dpr = dpr; overlay.width = Math.max(1, pixelW); overlay.height = Math.max(1, pixelH);
      if (canvas.width !== overlay.width) canvas.width = overlay.width;
      if (canvas.height !== overlay.height) canvas.height = overlay.height;
    },
    // 그리기 단계를 더한다. fn(ctx, frame, overlay). order 가 작을수록 먼저(아래에) 그린다. 같은 id 는 교체된다.
    //   0 라벨 · 5 내 고리 방향 표시 · 10 자막
    addPass(id, fn, order = 0) {
      overlay.removePass(id);
      passes.push({ id, fn, order, broken: false });
      passes.sort((a, b) => a.order - b.order);
    },
    removePass(id) { const i = passes.findIndex((p) => p.id === id); if (i !== -1) passes.splice(i, 1); },
    draw(frame) {
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      for (let i = 0; i < passes.length; i++) {
        const pass = passes[i];
        ctx.save();
        // 단계 하나가 깨져도 나머지는 그린다: 한 번만 알리고 그 단계를 끈다 (revive 때까지).
        try { if (!pass.broken) pass.fn(ctx, frame, overlay); } catch (e) { pass.broken = true; console.error(`[overlay ${pass.id}]`, e); }
        ctx.restore();
      }
    },
    revive() { for (const pass of passes) pass.broken = false; },
    clear() { if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, overlay.width, overlay.height); } },
  };
  return overlay;
}
