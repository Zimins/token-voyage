// 데이터 패널의 차트 부품(DOM): 누적 세로 막대 · 표 · 툴팁.
// 가로 배치는 CSS 흐름(flex)에 맡긴다: 폭이 바뀌어도 다시 그리지 않고, RTL 에서는 저절로 뒤집힌다. 세로는 고정 높이의 px 로 계산한다.
// 표시 규칙: 막대 굵기 24px 이하 · 끝만 둥글게 · 조각 사이 2px 틈 · 눈금선은 가는 실선 · 글자는 글자색(계열 색은 표식에만).
import { el } from '../../util/dom.js';

const CAP = 22;       // 막대 위 숫자 자리(px)
const GAP = 2;        // 누적 조각 사이 틈(px)
const NAME_MIN = 15;  // 이 높이(px)보다 얇은 조각에는 이름표를 붙이지 않는다
const NAME_MAX = 4;   // 이름표는 많아야 넷

// 툴팁 하나를 돌려 쓴다. 값이 앞, 이름이 뒤. 보는 것일 뿐이라 낭독기에는 숨긴다(같은 값이 막대의 이름과 표에 있다).
export function createTip() {
  const node = el('div', { class: 'data__tip', 'aria-hidden': 'true', hidden: true });
  const row = (r) => el('div', { class: 'data__tip-row' }, el('i', { class: 'data__tip-key', style: { background: r.color ?? 'transparent' } }), el('b', { class: 'data__tip-value', text: r.value }), el('span', { class: 'data__tip-label', text: r.label }));
  return {
    node,
    // content: { title, rows: [{ color?, value, label }], note? } · at: { x, y }(가리키는 점) 또는 { rect }(키보드로 고른 막대)
    show(content, at) {
      node.replaceChildren(el('div', { class: 'data__tip-title', text: content.title }), ...content.rows.map(row), content.note ? el('div', { class: 'data__tip-note', text: content.note }) : '');
      node.hidden = false;
      this.move(at);
    },
    // 내용은 그대로 두고 자리만 옮긴다 (화면이 밀릴 때)
    move({ x, y, rect }) {
      const box = node.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      let left, top;
      if (rect) {
        // 막대를 가리지 않게 옆에 둔다: 자리가 없으면 반대쪽
        left = rect.right + 8 + box.width <= vw - 8 ? rect.right + 8 : rect.left - 8 - box.width;
        top = rect.top + CAP;
      } else {
        left = x + 14;
        top = y - box.height - 12 < 8 ? y + 18 : y - box.height - 12;
      }
      node.style.left = `${Math.max(8, Math.min(left, vw - box.width - 8))}px`;
      node.style.top = `${Math.max(8, Math.min(top, vh - box.height - 8))}px`;
    },
    hide() { node.hidden = true; },
  };
}

// 누적 세로 막대.
//   cols: [{ id, key, label, sub?, group?, aria, cap, total, parts: [{ color, value, name }], marked?, tip: () => content }]
//     sub 는 둘째 줄(연도)이다: group 이 같은 막대들 가운데 이름이 보이는 첫 막대에만 나온다.
//   scale: { max, ticks } · tickText(v) · height(px) · selected(id) · onSelect(id)? · names(끝 막대 옆 이름표) · labelWidth(px) · pickLabel(i, every) · capsFrom(px)
//   minBand(px): 막대 한 칸의 가장 좁은 폭. 칸 수 × minBand 가 자리를 넘으면 차트 안에서 가로로 민다.
// 돌려주는 것: { node, relayout(), reveal(), retip() } — relayout 은 폭이 바뀔 때 부른다(가로축 글자 솎기 · 막대 위 숫자 · 이름표 자리).
export function columns({ label, cols, scale, tickText, height, selected = null, onSelect = null, tip, names = false, labelWidth = 34, pickLabel, capsFrom = Infinity, minBand = 6 }) {
  const peak = cols.reduce((best, c) => (c.total > (best?.total ?? 0) ? c : best), null);
  const nodes = [];
  let touchTip = false;

  const column = (col, index) => {
    const barH = scale.max > 0 ? (col.total / scale.max) * height : 0;
    const parts = col.parts.filter((p) => p.value > 0);
    const segs = [];
    if (barH > 0 && barH < GAP) {
      // 너무 작아도 0 이 아니면 보이게: 가장 큰 조각의 색으로 2px
      const top = parts.reduce((a, b) => (b.value > a.value ? b : a));
      segs.push(el('span', { class: 'data-chart__seg is-top', style: { height: `${GAP}px`, background: top.color } }));
    } else {
      parts.forEach((p, n) => {
        const h = (p.value / scale.max) * height, last = n === parts.length - 1;
        if (h < 0.5) return;
        const gap = last || h < GAP * 2 ? 0 : GAP;
        segs.push(el('span', { class: last ? 'data-chart__seg is-top' : 'data-chart__seg', style: { height: `${h - gap}px`, marginTop: `${gap}px`, background: p.color } }));
      });
    }
    const on = col.id === selected;
    const node = el(onSelect ? 'button' : 'div', {
      class: `data-chart__col${on ? ' is-selected' : ''}${col === peak ? ' is-peak' : ''}`,
      type: onSelect ? 'button' : null, role: onSelect ? null : 'img', 'aria-label': col.aria, 'aria-pressed': onSelect ? String(on) : null,
      tabindex: (selected != null ? on : index === 0) ? '0' : '-1', dataset: { key: col.key },
    },
    el('span', { class: 'data-chart__bars', style: { height: `${height + CAP}px` } },
      col.total > 0 ? el('span', { class: 'data-chart__cap', style: { bottom: `${Math.max(barH, GAP) + 4}px` }, text: col.cap }) : null,
      el('span', { class: 'data-chart__stack', style: { height: `${Math.max(barH, segs.length ? GAP : 0)}px` } }, segs)),
    el('span', { class: 'data-chart__x' }, el('span', { class: 'data-chart__x-main', text: col.label }), col.sub ? el('span', { class: 'data-chart__x-sub', text: col.sub }) : null));
    return node;
  };
  cols.forEach((c, i) => nodes.push(column(c, i)));
  // 고른 막대가 없으면(다른 기간의 달) 첫 막대에 탭이 멈춘다
  if (!nodes.some((n) => n.tabIndex === 0) && nodes[0]) nodes[0].tabIndex = 0;

  const grid = el('span', { class: 'data-chart__grid', style: { top: `${CAP}px`, height: `${height}px` } },
    scale.ticks.map((v) => el('i', { class: v ? 'data-chart__line' : 'data-chart__line data-chart__line--base', style: { bottom: `${(v / scale.max) * 100}%` } })));
  // 표시한 막대들(marked) 아래의 점선: 이어진 구간마다 선 하나 (칸마다 따로 그으면 이음매가 보인다)
  const marks = [];
  cols.forEach((c, i) => { if (!c.marked) return; const run = marks.at(-1); if (run && run.from + run.count === i) run.count++; else marks.push({ from: i, count: 1 }); });
  const colsNode = el('div', { class: 'data-chart__cols', style: `--n:${nodes.length};--band:${minBand}px` }, grid, nodes,
    marks.map((m) => el('i', { class: 'data-chart__mark', style: `--from:${m.from};--count:${m.count}` })));

  // 끝 막대 옆 이름표: 조각이 충분히 두꺼울 때만, 많아야 넷. 나머지는 범례와 툴팁이 맡는다.
  let namesNode = null;
  const lastCol = cols.at(-1);
  if (names && lastCol && scale.max > 0) {
    let acc = 0;
    const tags = lastCol.parts.filter((p) => p.value > 0).map((p) => { const h = (p.value / scale.max) * height; const mid = acc + h / 2; acc += h; return { p, h, mid }; })
      .filter((m) => m.h >= NAME_MIN).sort((a, b) => b.h - a.h).slice(0, NAME_MAX);
    if (tags.length >= 2) namesNode = el('div', { class: 'data-chart__names', 'aria-hidden': 'true', style: { height: `${height + CAP}px` } }, tags.map((m) => el('span', { class: 'data-chart__name', style: { marginBottom: `${m.mid - 8}px` }, text: m.p.name })));
  }

  const axis = el('div', { class: 'data-chart__axis', 'aria-hidden': 'true', style: { marginTop: `${CAP}px`, height: `${height}px` } }, scale.ticks.map((v) => el('span', { class: 'data-chart__tick', text: tickText(v) })));
  const scroll = el('div', { class: 'data-chart__scroll' }, el('div', { class: 'data-chart__plot' }, colsNode, namesNode));
  const node = el('div', { class: 'data-chart', role: 'group', 'aria-label': label }, axis, scroll);

  // 화살표로 막대 사이를 옮긴다(탭은 차트에 한 번만 멈춘다). RTL 에서는 보이는 방향을 따른다.
  const focusAt = (i) => { const to = nodes[Math.max(0, Math.min(nodes.length - 1, i))]; if (!to) return; for (const n of nodes) n.tabIndex = -1; to.tabIndex = 0; to.scrollIntoView({ block: 'nearest', inline: 'nearest' }); to.focus(); }; // 흐린 가장자리에 멈추지 않게 (scroll-padding)
  colsNode.addEventListener('keydown', (e) => {
    const i = nodes.indexOf(e.target.closest('.data-chart__col'));
    if (i === -1) return;
    const rtl = getComputedStyle(colsNode).direction === 'rtl';
    const move = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    if (move) { e.preventDefault(); focusAt(i + move); }
    else if (e.key === 'Home') { e.preventDefault(); focusAt(0); }
    else if (e.key === 'End') { e.preventDefault(); focusAt(nodes.length - 1); }
    else if (e.key === 'Escape' && !tip.node.hidden) { e.stopPropagation(); tip.hide(); }
  });
  const colOf = (target) => { const n = target instanceof Element ? target.closest('.data-chart__col') : null; const i = n ? nodes.indexOf(n) : -1; return i === -1 ? null : { n, col: cols[i] }; };
  colsNode.addEventListener('pointermove', (e) => { const hit = colOf(e.target); if (hit) { touchTip = e.pointerType === 'touch'; tip.show(hit.col.tip(), { x: e.clientX, y: e.clientY }); } else if (!touchTip) tip.hide(); });
  colsNode.addEventListener('pointerdown', (e) => { const hit = colOf(e.target); if (hit && e.pointerType === 'touch') { touchTip = true; tip.show(hit.col.tip(), { x: e.clientX, y: e.clientY }); } });
  colsNode.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') tip.hide(); });
  colsNode.addEventListener('focusin', (e) => { const hit = colOf(e.target); if (hit && hit.n.matches(':focus-visible')) tip.show(hit.col.tip(), { rect: hit.n.getBoundingClientRect() }); });
  colsNode.addEventListener('focusout', () => { tip.hide(); });
  if (onSelect) colsNode.addEventListener('click', (e) => { const hit = colOf(e.target); if (hit) onSelect(hit.col.id); });

  // 가로로 더 밀 수 있는 쪽의 가장자리를 흐린다: 잘린 막대와 이름이 끝이 아니라 이어지는 자리로 보이게
  const edges = () => fadeEdges(scroll, nodes[0], nodes.at(-1));
  scroll.addEventListener('scroll', edges, { passive: true });
  return {
    node,
    relayout() {
      const style = getComputedStyle(colsNode);
      const inner = colsNode.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (!(inner > 0) || !nodes.length) return;
      const band = inner / nodes.length;
      // 이름의 실제 폭으로 솎는다: 달 이름이 긴 언어(vi "Tháng 12")에서 옆 이름과 겹치지 않게
      const widest = nodes.reduce((w, n) => Math.max(w, n.querySelector('.data-chart__x-main').offsetWidth), 0);
      const every = Math.max(1, Math.ceil(Math.max(labelWidth, widest + 8) / band));
      node.classList.toggle('is-dense', band < 16);
      node.classList.toggle('has-caps', band >= capsFrom);
      // 고른 막대의 이름은 늘 보인다: 겹치지 않게 그 곁의 이름을 숨긴다
      const sel = nodes.findIndex((n) => n.classList.contains('is-selected'));
      let group = null;
      nodes.forEach((n, i) => {
        const show = i === sel || ((sel === -1 || Math.abs(i - sel) >= every) && (pickLabel ? pickLabel(i, every) : i % every === 0));
        const lead = show && cols[i].sub != null && cols[i].group !== group;
        if (lead) group = cols[i].group;
        n.classList.toggle('is-quiet', !show);
        n.classList.toggle('has-sub', lead);
      });
      // 이름표를 끝 막대 가까이로 당긴다 (막대는 칸 가운데에 있다)
      // 끝 막대의 이름이 칸보다 넓으면 끝에 맞춘다: 글자가 칸 밖으로 나가 가로로 넘치지 않게
      const endX = nodes.at(-1).querySelector('.data-chart__x');
      endX.style.alignItems = endX.firstChild.offsetWidth > band ? 'flex-end' : '';
      // 끝에 맞춘 이름은 안쪽으로 더 들어온다: 그 자리에 있던 옆 이름은 숨긴다
      if (endX.style.alignItems && !nodes.at(-1).classList.contains('is-quiet')) {
        const e = endX.firstChild.getBoundingClientRect(), near = nodes.slice(0, -1).findLast((n) => !n.classList.contains('is-quiet')), r = near?.querySelector('.data-chart__x-main').getBoundingClientRect();
        if (r && Math.min(e.right, r.right) - Math.max(e.left, r.left) > -4) near.classList.add('is-quiet');
      }
      edges();
      if (namesNode) namesNode.style.marginInlineStart = `${-Math.max(0, (band - Math.min(24, band * 0.62)) / 2 - 8)}px`;
    },
    // 화면이 밀렸을 때: 키보드로 보고 있는 막대의 툴팁은 따라가게 한다. 따라간 것이 있으면 true.
    retip() {
      const n = nodes.includes(document.activeElement) ? document.activeElement : null;
      if (!n || tip.node.hidden || !n.matches(':focus-visible')) return false;
      tip.move({ rect: n.getBoundingClientRect() });
      return true;
    },
    // 고른 막대가 가로로 넘쳐 안 보이면 보이는 곳으로 (세로 스크롤은 건드리지 않는다)
    reveal() {
      const target = nodes.find((n) => n.classList.contains('is-selected'));
      if (!target || scroll.scrollWidth <= scroll.clientWidth) return;
      const a = target.getBoundingClientRect(), b = scroll.getBoundingClientRect();
      if (a.left < b.left) scroll.scrollLeft += a.left - b.left - 24;
      else if (a.right > b.right) scroll.scrollLeft += a.right - b.right + 24;
    },
  };
}

// 상자가 가로로 넘칠 때 아직 안 보이는 것이 있는 쪽에 표시를 단다 (data-more="start" | "end" | "both"). 흐리는 일은 CSS 가 한다.
//   first · last: 처음과 마지막 칸. 주면 그 칸이 정말로 상자 밖에 있을 때만 단다 (숨은 글자 때문에 넘치는 몇 픽셀은 세지 않는다).
export function fadeEdges(box, first = null, last = null) {
  const room = box.scrollWidth - box.clientWidth, at = Math.abs(box.scrollLeft); // RTL 에서는 scrollLeft 가 음수다
  let before = room > 2 && at > 2, after = room > 2 && at < room - 2;
  if (first && last && (before || after)) {
    const b = box.getBoundingClientRect(), outside = (n) => { const r = n.getBoundingClientRect(); return r.left < b.left - 2 || r.right > b.right + 2; };
    before = before && outside(first); after = after && outside(last);
  }
  box.style.setProperty('--fade', `${Math.min(36, Math.max(0, room - at))}px`); // 표: 가려진 폭보다 넓게 흐리지 않는다
  if (before || after) box.dataset.more = before && after ? 'both' : before ? 'start' : 'end'; else delete box.dataset.more;
}

// 표. head: [{ text, num? }] · rows: [{ cells: [글자 | Node | 배열], sum? }] — 첫 칸은 줄의 이름(th scope=row).
export function tableView({ caption, head, rows, foot = null, className = '' }) {
  const cell = (tag, content, i, props = {}) => el(tag, { ...props, class: head[i]?.num ? 'num' : null }, content);
  const line = (r, tag0 = 'th') => el('tr', { class: r.sum ? 'data__sum' : null }, r.cells.map((c, i) => (i === 0 ? cell(tag0, c, i, tag0 === 'th' ? { scope: 'row' } : {}) : cell('td', c, i))));
  const table = el('table', { class: `table data__table ${className}`.trim() },
    el('caption', { class: 'sr-only', text: caption }),
    el('thead', null, el('tr', null, head.map((h, i) => cell('th', h.text, i, { scope: 'col' })))),
    el('tbody', null, rows.map((r) => line(r))),
    foot ? el('tfoot', null, line(foot)) : null);
  return scrollRegion(table, caption);
}

// 넓은 내용을 가로로 미는 상자. 넘치면 먼저 숫자를 줄여 쓰고(.is-tight), 그래도 넘칠 때만 탭이 멈추는 영역이 된다(키보드로 밀 수 있게).
export function scrollRegion(child, label) {
  const node = el('div', { class: 'data__scroll' }, child);
  const over = () => node.scrollWidth > node.clientWidth + 1;
  node.addEventListener('scroll', () => fadeEdges(node), { passive: true });
  return {
    node,
    relayout() {
      node.classList.remove('is-tight');
      if (over()) node.classList.add('is-tight');
      const wide = over();
      if (wide) { node.tabIndex = 0; node.setAttribute('role', 'region'); node.setAttribute('aria-label', label); }
      else { node.removeAttribute('tabindex'); node.removeAttribute('role'); node.removeAttribute('aria-label'); }
      fadeEdges(node);
    },
  };
}
