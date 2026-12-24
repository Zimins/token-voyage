// 단추 하나에 붙는 펼침 목록 (WAI-ARIA 의 menu button). 탐색 모드의 "어디로 갈까" · "화면에 보이는 것" 이 쓴다.
//   키: ↑ ↓ 이동(끝에서 돈다) · Home · End · PageUp · PageDown · 글자(그 글자로 시작하는 줄) · Enter/Space 고르기 · Esc 닫고 단추로 · Tab 닫고 다음으로.
//   처리한 키는 stopPropagation 한다: 엔진이 window 에서 받는 방향키(시점 돌리기)와 +/- 가 함께 움직이지 않게.
// build(list) 가 줄을 채우고 { items: [menuitem 단추 …], start: 처음 포커스할 번호 } 를 돌려준다. 열 때마다 새로 부른다.
import { el, on, clear } from '../util/dom.js';

let serial = 0;
const PAGE = 6;

export function createMenu({ button, build, onOpen = null, onFocus = null, onClose = null }) {
  const id = `explore-menu-${++serial}`;
  const title = el('p', { class: 'explore__menu-title' });
  const list = el('div', { class: 'explore__menu-list', role: 'menu', id });
  const node = el('div', { class: 'explore__menu', hidden: true }, title, list);
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', id);
  let items = [], opened = false, offOutside = null;

  const indexOf = (target) => items.indexOf(target instanceof Element ? target.closest('[role="menuitem"]') : null);
  function focusItem(i, center = false) {
    const item = items[(i + items.length) % items.length];
    if (!item) { list.focus({ preventScroll: true }); return; }
    item.focus({ preventScroll: true });
    // 목록 안에서만 굴린다 (scrollIntoView 는 화면 전체를 밀 수 있다)
    const top = item.offsetTop, bottom = top + item.offsetHeight;
    if (center) list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2;
    else if (top < list.scrollTop + 28) list.scrollTop = top - 28;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }
  function fill(keep = null) {
    clear(list);
    const built = build(list) ?? {};
    items = built.items ?? [];
    for (const item of items) { item.setAttribute('role', 'menuitem'); item.tabIndex = -1; }
    list.tabIndex = items.length ? -1 : 0;
    if (keep == null) return built.start ?? 0;
    const again = items.findIndex((n) => n.dataset.id === keep);
    return again === -1 ? 0 : again;
  }

  const menu = {
    node, title, list,
    isOpen: () => opened,
    items: () => items,
    open({ last = false } = {}) {
      if (opened) return;
      onOpen?.();
      opened = true;
      const start = fill();
      node.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      focusItem(last ? items.length - 1 : start, true);
      // 바깥을 누르면 닫는다 (단추 자신은 click 에서 여닫는다)
      offOutside = on(document, 'pointerdown', (e) => { if (!node.contains(e.target) && !button.contains(e.target)) menu.close(false); }, true);
    },
    // refocus: 포커스를 단추로 돌려준다 (Esc · 고르기). 바깥을 눌렀거나 Tab 으로 나갈 때는 돌려주지 않는다.
    close(refocus = true) {
      if (!opened) return;
      opened = false;
      offOutside?.(); offOutside = null;
      const inside = node.contains(document.activeElement);
      node.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      clear(list); items = [];
      if (refocus && inside) button.focus({ preventScroll: true });
      onClose?.();
    },
    // 내용이 바뀌었다: 포커스가 있던 줄(data-id)을 지키며 다시 채운다
    rebuild() {
      if (!opened) return;
      const active = document.activeElement, inside = list.contains(active);
      const at = fill(inside ? active.dataset?.id ?? '' : '');
      if (inside) focusItem(at);
    },
  };

  on(button, 'click', () => { if (opened) menu.close(); else menu.open(); });
  on(button, 'keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault(); e.stopPropagation();
    if (!opened) menu.open({ last: e.key === 'ArrowUp' }); else focusItem(e.key === 'ArrowUp' ? items.length - 1 : 0);
  });
  on(node, 'keydown', (e) => {
    const i = indexOf(e.target);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menu.close(); return; }
    if (e.key === 'Tab') { menu.close(false); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; } // 단추의 click 이 고른다
    let to = -1;
    if (e.key === 'ArrowDown') to = i + 1;
    else if (e.key === 'ArrowUp') to = i - 1;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = items.length - 1;
    else if (e.key === 'PageDown') to = Math.min(items.length - 1, i + PAGE);
    else if (e.key === 'PageUp') to = Math.max(0, i - PAGE);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // 그 글자로 시작하는 다음 줄
      e.stopPropagation();
      const ch = e.key.toLocaleLowerCase();
      for (let k = 1; k <= items.length; k++) {
        const n = (Math.max(i, 0) + k) % items.length;
        if ((items[n].dataset.name ?? items[n].textContent).trimStart().toLocaleLowerCase().startsWith(ch)) { focusItem(n); break; }
      }
      return;
    } else return;
    e.preventDefault(); e.stopPropagation();
    if (items.length) focusItem(to);
  });
  on(node, 'focusin', (e) => { const i = indexOf(e.target); if (i !== -1) onFocus?.(items[i], i); });
  // 포커스가 목록 밖의 다른 요소로 갔다 (Tab 이 아닌 경로)
  on(node, 'focusout', (e) => { const next = e.relatedTarget; if (opened && next instanceof Node && !node.contains(next) && next !== button) menu.close(false); });
  return menu;
}
