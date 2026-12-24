// 작은 DOM 도우미. 데이터는 언제나 textContent 로 넣는다 (innerHTML 금지, SPEC §3.4).
// el('button', { class: 'x', type: 'button', 'aria-label': '…', onclick: fn, dataset: { id: 1 } }, '글자', 자식 …)
export function el(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}
export function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}
export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

// 이벤트를 걸고, 떼는 함수를 돌려준다.
export function on(target, type, fn, options) {
  target.addEventListener(type, fn, options);
  return () => target.removeEventListener(type, fn, options);
}

const FOCUSABLE = 'a[href],summary,button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
// 접힌 <details> 의 내용은 Tab 이 닿지 않는다 (그 summary 는 닿는다)
function folded(node) {
  const d = (node.tagName === 'SUMMARY' ? node.parentElement?.parentElement : node.parentElement)?.closest('details:not([open])');
  return Boolean(d);
}
export const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((n) => n === document.activeElement || (n.offsetParent !== null && !folded(n)));

// Tab 이 container 안에서만 돌게 한다. 떼는 함수를 돌려준다.
export function trapFocus(container) {
  return on(container, 'keydown', (e) => {
    if (e.key !== 'Tab') return;
    const list = focusables(container);
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list.at(-1);
    if (e.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

// 글자를 입력하는 요소에 포커스가 있으면 true (전역 단축키가 가로채지 않게)
export function isTyping(target = document.activeElement) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
}

// 작은 선 아이콘(24×24). 장식이므로 aria-hidden: 버튼에는 따로 aria-label 을 붙인다.
const ICONS = {
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  close: 'M6 6l12 12M18 6L6 18',
  gear: 'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7',
  share: 'M12 15V3.5M7.5 8L12 3.5 16.5 8M5 12.5V19a1.5 1.5 0 001.5 1.5h11A1.5 1.5 0 0019 19v-6.5',
  video: 'M4 7.5A1.5 1.5 0 015.5 6h8A1.5 1.5 0 0115 7.5v9a1.5 1.5 0 01-1.5 1.5h-8A1.5 1.5 0 014 16.5zM15 10.5l5-3v9l-5-3',
  mail: 'M4.5 6.5h15v11h-15zM5 7l7 6 7-6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  target: 'M12 7a5 5 0 100 10 5 5 0 000-10zM12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5',
};
// name: 위 목록의 이름, 또는 자기 모듈만 쓰는 아이콘이면 SVG path 의 d 문자열('M…', 24×24 좌표) 그대로.
// fill: true 면 선이 아니라 채운 도형으로 그린다 (play · pause 는 원래 채운다).
export function icon(name, { fill = name === 'play' || name === 'pause' } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const known = Object.hasOwn(ICONS, name), custom = !known && /^[Mm][\s\d.-]/.test(String(name));
  if (!known && !custom) console.warn(`[icon] unknown icon "${name}"`);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.setAttribute('class', known ? `icon icon--${name}` : 'icon');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', known ? ICONS[name] : custom ? name : ''); path.setAttribute('fill', fill ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.7'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}
