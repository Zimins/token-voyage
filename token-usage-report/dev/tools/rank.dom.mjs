// tools/rank.test.mjs 가 쓰는 아주 작은 가짜 DOM: 랭킹 패널을 Node 에서 그려 보고 글자와 단추를 확인한다.
// util/dom.js 의 el · icon 이 쓰는 만큼만 있다 (createElement · append · 속성 · dataset · style · 이벤트 · 간단한 선택자).
class FakeNode {
  constructor() { this.childNodes = []; this.parentNode = null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === globalThis.document?.body; }
  contains(other) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }
  removeChild(child) { this.childNodes = this.childNodes.filter((c) => c !== child); child.parentNode = null; return child; }
  remove() { this.parentNode?.removeChild(this); }
}
class FakeText extends FakeNode {
  constructor(data) { super(); this.data = String(data); }
  get textContent() { return this.data; }
}
class FakeElement extends FakeNode {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.attributes = new Map(); this.dataset = {}; this.style = {}; this.listeners = {}; this.className = ''; this.id = ''; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === 'id') this.id = String(value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return this.attributes.has(name); }
  get hidden() { return this.attributes.has('hidden'); }
  set hidden(v) { if (v) this.attributes.set('hidden', ''); else this.attributes.delete('hidden'); }
  get open() { return this.attributes.has('open'); }
  set open(v) { if (v) this.attributes.set('open', ''); else this.attributes.delete('open'); this.dispatch('toggle'); }
  get disabled() { return this.attributes.has('disabled'); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatch(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this, preventDefault() {}, ...event }); }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { globalThis.document.activeElement = this; }
  append(...nodes) { for (const n of nodes) { const node = n instanceof FakeNode ? n : new FakeText(n); node.parentNode?.removeChild(node); node.parentNode = this; this.childNodes.push(node); } }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(value) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (value !== '') this.append(new FakeText(value)); }
  // 보이는 글자만 (hidden 인 가지와 닫힌 details 의 본문은 뺀다)
  get visibleText() {
    if (this.hidden) return '';
    const closed = this.tagName === 'DETAILS' && !this.open;
    return this.childNodes.filter((c) => !closed || c.tagName === 'SUMMARY').map((c) => (c instanceof FakeElement ? c.visibleText : c.textContent)).join(' ');
  }
  // 선택자: 'tag' · '.class' · '[attr]' · '[attr="v"]' · '[data-key="v"]' 와 그 조합 하나 (자손 결합자는 없다)
  matches(selector) {
    const m = /^([a-z0-9]*)((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/i.exec(selector);
    if (!m) throw new Error(`fake dom: unsupported selector ${selector}`);
    const [, tag, classes, attr, value] = m;
    if (tag && this.tagName !== tag.toUpperCase()) return false;
    for (const c of classes.split('.').filter(Boolean)) if (!this.className.split(/\s+/).includes(c)) return false;
    if (!attr) return true;
    const data = attr.startsWith('data-') ? this.dataset[attr.slice(5).replace(/-(\w)/g, (_, ch) => ch.toUpperCase())] : undefined;
    const have = data !== undefined ? String(data) : this.getAttribute(attr);
    return have != null && (value === undefined || have === value);
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => { for (const c of node.childNodes) if (c instanceof FakeElement) { if (c.matches(selector)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

// 전역 document · Node 를 가짜로 바꾼다. 되돌리는 함수를 돌려준다.
export function installFakeDom() {
  const before = { document: globalThis.document, Node: globalThis.Node };
  const body = new FakeElement('body');
  globalThis.Node = FakeNode;
  let active = null;
  globalThis.document = {
    body,
    // 브라우저처럼: 포커스를 가진 요소가 문서에서 빠지면 포커스는 body 로 돌아간다
    get activeElement() { return active && (active === body || active.isConnected) ? active : body; },
    set activeElement(node) { active = node; },
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };
  return () => { globalThis.document = before.document; globalThis.Node = before.Node; };
}
