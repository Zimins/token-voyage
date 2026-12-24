// 탐색 모드 입력: 휠·핀치로 로그 줌(언제나 원점 중심), 끌어서 궤도 회전(한계 안에서), 키보드 + / - 와 화살표.
// /signals 에서는 손가락 하나로 위아래로 밀면 휠을 굴린 것과 같다: 전화기에서도 "스크롤해서 우주로" 가 통하게. 옆으로 밀면 그대로 돌아본다.
import { on, isTyping } from '../util/dom.js';
import { clamp } from '../util/ease.js';

export function createInput({ app, engine, element }) {
  const active = () => app.settings.get('mode') === 'explore' && engine.ok;
  const pointers = new Map();
  let pinch = 0;
  const offs = [];

  offs.push(on(element, 'wheel', (e) => {
    if (!active()) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const delta = clamp(e.deltaY * unit, -240, 240);
    engine.zoomBy(delta * (e.ctrlKey ? 0.012 : 0.0018)); // ctrl+휠 = 트랙패드 핀치
  }, { passive: false }));

  offs.push(on(element, 'pointerdown', (e) => {
    if (!active() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    element.setPointerCapture?.(e.pointerId);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    element.classList.add('is-dragging');
  }));
  offs.push(on(element, 'pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || !active()) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1 && e.pointerType === 'touch' && app.web?.kind === 'signals') {
      engine.rig.orbit(-dx * 0.005, 0);
      engine.zoomBy(-dy * 0.006);
      engine.requestRender();
    } else if (pointers.size === 1) {
      engine.rig.orbit(-dx * 0.005, dy * 0.004);
      engine.requestRender();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && dist > 0) engine.zoomBy(Math.log10(pinch / dist), { immediate: true });
      pinch = dist;
    }
  }));
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (!pointers.size) element.classList.remove('is-dragging');
  };
  offs.push(on(element, 'pointerup', release), on(element, 'pointercancel', release));
  offs.push(on(element, 'dblclick', () => { if (active()) { engine.rig.resetOrbit(); engine.requestRender(); } }));

  offs.push(on(window, 'keydown', (e) => {
    if (!active() || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || app.ui.panelOpen()) return;
    const step = e.shiftKey ? 1 : 0.25;
    if (e.key === '+' || e.key === '=') engine.zoomBy(-step);
    else if (e.key === '-' || e.key === '_') engine.zoomBy(step);
    else if (e.key === 'ArrowLeft') engine.rig.orbit(-0.08, 0);
    else if (e.key === 'ArrowRight') engine.rig.orbit(0.08, 0);
    else if (e.key === 'ArrowUp') engine.rig.orbit(0, 0.06);
    else if (e.key === 'ArrowDown') engine.rig.orbit(0, -0.06);
    else if (e.key === '0') { engine.rig.resetOrbit(); engine.setView(engine.startLog, { animate: true }); }
    else return;
    e.preventDefault();
    engine.requestRender();
  }));
  return { dispose() { for (const off of offs) off(); } };
}
