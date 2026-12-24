// WebKit(사파리 엔진)은 데바나가리 · 태국 문자처럼 모양이 바뀌는 글자를 캔버스에 그릴 때 textAlign 을 무시하고 언제나 왼쪽 맞춤으로 그린다
// (폭을 재는 measureText 는 맞다). 힌디어 자막 · 스탬프 · 카드의 글이 반쯤 오른쪽으로 밀려 화면 밖으로 나간다.
// 실제로 그려 보고 그런 브라우저에서만 fillText · strokeText 를 감싸, 맞춤을 직접 계산해서 왼쪽 맞춤으로 그린다.
const SHAPED = /[\u0900-\u109f\u1780-\u17ff]/; // 데바나가리부터 미얀마 문자까지, 크메르 문자

export function ignoresAlign() {
  const canvas = document.createElement('canvas');
  canvas.width = 120; canvas.height = 40;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.font = '20px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('कहानी', 60, 28);
  const { data } = ctx.getImageData(62, 0, 58, 40); // 오른쪽 맞춤이면 기준선(60) 오른쪽은 비어 있어야 한다
  for (let i = 3; i < data.length; i += 4) if (data[i] > 40) return true;
  return false;
}

export function alignShift(align, direction, width) {
  const rtl = direction === 'rtl', side = align === 'start' ? (rtl ? 'right' : 'left') : align === 'end' ? (rtl ? 'left' : 'right') : align;
  return side === 'center' ? width / 2 : side === 'right' ? width : 0;
}

export function fixCanvasAlign(proto = globalThis.CanvasRenderingContext2D?.prototype) {
  if (!proto || !ignoresAlign()) return false;
  for (const name of ['fillText', 'strokeText']) {
    const draw = proto[name];
    proto[name] = function (text, x, y, ...rest) {
      const shift = SHAPED.test(text) ? alignShift(this.textAlign, this.direction, this.measureText(text).width) : 0;
      if (!shift) return draw.call(this, text, x, y, ...rest);
      const align = this.textAlign;
      this.textAlign = 'left';
      draw.call(this, text, x - shift, y, ...rest);
      this.textAlign = align;
    };
  }
  return true;
}
