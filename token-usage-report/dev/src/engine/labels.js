// 라벨 시스템. 보이는 레이어의 labels(frame) 을 모아 화면에 투영하고, 우선순위 순으로 자리를 잡아 겹치는 것은 숨긴 뒤
// 오버레이 캔버스에 테두리(halo) 있는 글자로 그린다.
// 라벨: { id, pos:[x,y,z](레이어 단위), text, kind:'place'|'stage'|'story'|'you'|'signal', priority, sub?, opacity?, anchor?, mark?, names?, fact? }
//   sub: 둘째 줄(작게)  ·  opacity: 0..1  ·  anchor: 'right'|'left'|'top'|'bottom'|'top-right'|'top-left' (먼저 시도할 자리. 모서리 자리는 이렇게 고를 때만 쓴다)
//   mark: false 면 기준점 표시(점)를 그리지 않는다: 천체 전체의 이름처럼 가리킬 점이 없는 라벨
//   names: 이 라벨이 이름을 대는 것(예: 'moon'). 같은 것을 부르는 라벨이 여럿이면(장면의 "달"과 사다리 고리의 "달까지의 거리", 엇갈리는 두 레이어의 같은 별)
//     하나만 보인다: 더 또렷한 쪽, 고리(stage)는 장면의 이름이 흐릴 때만. 이긴 라벨이 놓일 자리를 못 찾으면 다음 것이 나온다.
//   fact: 탐색 모드의 설명 카드. i18n 키 문자열이거나 { key, vars?, title?, source?, note?, kicker? } (labelFact 로 푼다)
//     note: 본문 뒤에 덧붙일 한계 문장의 i18n 키 · kicker: 카드 맨 위의 작은 글(없으면 종류 이름)
//     lines: 본문 아래에 한 줄씩 더 적을 글 · foot: 맨 아래의 작은 글(source 가 없을 때) · go: "여기로 가기" 단추의 i18n 키
// 라벨 객체는 매 프레임 같은 것을 돌려주고 값만 바꾼다(글자 폭을 객체에 캐시한다: _w, _ws, _key, _text, _sub).
// 한도: 레이어 하나가 한 프레임에 낼 수 있는 화면 안 라벨은 PER_LAYER 개(목록 순서대로, 넘치면 버린다), 실제로 놓는 것은 MAX_PLACED 개(우선순위 순).
import { Vector3 } from 'three';
import { THEME } from '../util/color.js';
import { FONT_STACK } from '../fonts.js';

export const LABEL_STYLES = {
  place: { size: 12, weight: 500, color: '#efe3cf', sub: '#b3a892', mark: 'dot', markColor: THEME.amber },      // 지형지물: 호박색 점
  stage: { size: 11, weight: 500, color: '#c3cfdf', sub: '#8b96a8', mark: 'tick', markColor: '#8b96a8' },        // 사다리 단계 고리: 작은 회색 점
  story: { size: 12, weight: 600, color: '#cdc4ff', sub: '#9a90d6', mark: 'tick', markColor: THEME.violet },     // 큰 이야기 고리: 보라
  you: { size: 14, weight: 700, color: '#f0fcff', sub: '#a5e9ff', mark: 'diamond', markColor: THEME.line },      // 내 도달 지점: 청백색 마름모
  signal: { size: 12, weight: 600, color: '#d6ffec', sub: '#86c9aa', mark: 'dot', markColor: THEME.signal },     // 다른 사람의 신호: 옅은 초록 (점은 scene/signals.js 가 그린다)
};
export const PER_LAYER = 64, MAX_PLACED = 160, MAX_BLOCKERS = 8;
const STAGE_CLAIM = 0.5; // 같은 것을 부를 때 사다리 고리의 라벨이 내세우는 또렷함의 비율
// 먼저 시도할 자리 → 시도하는 차례
const ANCHORS = {
  right: ['right', 'bottom', 'left', 'top'], left: ['left', 'top', 'bottom', 'right'], top: ['top', 'bottom', 'right', 'left'], bottom: ['bottom', 'right', 'left', 'top'],
  'top-right': ['top-right', 'top', 'right', 'top-left', 'left', 'bottom'], 'top-left': ['top-left', 'top', 'left', 'top-right', 'right', 'bottom'],
};
const byPriority = (a, b) => b.priority - a.priority || a.order - b.order;
const finite = Number.isFinite;
// 서서히 나타나고 사라지는 라벨: 읽을 수 없을 만큼 흐린 동안(0.3 아래)은 아예 비우고, 0.65 부터는 그대로 둔다. 고친 값이 0.4 를 넘어야 그린다: 멈춘 화면에 유령 같은 글자가 남지 않는다.
const legible = (a) => { const k = Math.min(1, Math.max(0, (a - 0.3) / 0.35)); return a * k * k * (3 - 2 * k); };

// 라벨의 fact 를 화면에 쓸 글자로 푼다 → { title, body, source, kicker? } | null. 탐색 모드의 설명 카드가 쓴다.
export function labelFact(label, t) {
  const fact = label?.fact;
  if (!fact) return null;
  const key = typeof fact === 'string' ? fact : fact.key;
  if (!key || !t.has(key)) return null;
  if (typeof fact === 'string') return { title: label.text, body: t(key), source: null };
  const body = t(key, fact.vars);
  return { title: fact.title || label.text, body: fact.note && t.has(fact.note) ? `${body}${/[。！？]$/.test(body) ? '' : ' '}${t(fact.note)}` : body, source: fact.source || null, ...(fact.kicker ? { kicker: fact.kicker } : null), ...(fact.lines ? { lines: fact.lines } : null), ...(fact.foot ? { foot: fact.foot } : null) };
}

export function createLabels({ app }) {
  const items = [];  // 재사용 풀: 필요한 만큼만 늘어난다
  const order = [];
  const rects = new Float32Array((MAX_PLACED + MAX_BLOCKERS) * 4);
  const blockers = []; // { id, fn, x, y, w, h, active, broken }
  const pickers = [];  // { id, fn, row }
  const v = new Vector3();
  let count = 0, placed = 0;
  let fontsDpr = 0, fontsSmall = null, fontsFor = '', fontsGen = 0; const fonts = {}, subFonts = {};
  let scale = 1; // 마지막 collect 의 dpr (pick 이 CSS 픽셀로 바꾸는 데 쓴다)

  // 글꼴 문자열은 (dpr, 좁은 화면 여부, 언어)가 바뀔 때만 다시 만든다. fontsGen 은 글자 폭 캐시의 세대 번호다.
  function prepareFonts(overlay, small) {
    if (fontsDpr === overlay.dpr && fontsSmall === small && fontsFor === FONT_STACK) return;
    fontsDpr = overlay.dpr; fontsSmall = small; fontsFor = FONT_STACK; fontsGen++;
    for (const [kind, s] of Object.entries(LABEL_STYLES)) {
      fonts[kind] = overlay.font(s.size - (small ? 1 : 0), s.weight);
      subFonts[kind] = overlay.font(s.size - (small ? 2 : 1), 400);
    }
  }
  const hits = (x, y, w, h, pad) => {
    for (let i = 0; i < placed; i++) {
      const j = i * 4;
      if (x < rects[j] + rects[j + 2] + pad && x + w + pad > rects[j] && y < rects[j + 1] + rects[j + 3] + pad && y + h + pad > rects[j + 1]) return true;
    }
    return false;
  };
  const makeItem = () => ({ label: null, layerId: '', x: 0, y: 0, alpha: 1, priority: 0, style: null, kind: 'place', w: 0, h: 0, rx: 0, ry: 0, shown: false, anchor: 'right', order: 0, rival: null });
  const claim = (it) => (it.kind === 'stage' ? it.alpha * STAGE_CLAIM : it.alpha);
  // 같은 것을 부르는 라벨끼리: 가장 또렷한 것만 자리를 잡고, 나머지는 그것이 자리를 못 잡았을 때만 나온다(rival). 이긴 것이 먼저 놓이게 우선순위를 맞춘다.
  function settleNames() {
    for (let i = 0; i < count; i++) {
      const a = items[i], name = a.label.names;
      if (!name) continue;
      for (let k = i + 1; k < count; k++) {
        const b = items[k];
        if (b.label.names !== name) continue;
        const [win, lose] = claim(b) > claim(a) ? [b, a] : [a, b];
        if (!lose.rival || claim(win) > claim(lose.rival)) lose.rival = win;
        if (win.priority <= lose.priority) win.priority = lose.priority + 0.001;
      }
    }
  }
  // 우선순위 높은 것부터 (같으면 먼저 모인 것). 보통은 수십 개라 제자리 삽입 정렬이 할당 없이 빠르다.
  function sortOrder() {
    order.length = count;
    for (let i = 0; i < count; i++) order[i] = items[i];
    if (count > 48) { order.sort(byPriority); return; }
    for (let i = 1; i < count; i++) {
      const it = order[i];
      let j = i - 1;
      while (j >= 0 && byPriority(order[j], it) > 0) { order[j + 1] = order[j]; j--; }
      order[j + 1] = it;
    }
  }
  const describe = (it) => ({
    label: it.label, layerId: it.layerId,
    rect: { x: it.rx / scale, y: it.ry / scale, w: it.w / scale, h: it.h / scale }, // 글자 상자 (무대 기준 CSS 픽셀)
    point: { x: it.x / scale, y: it.y / scale },                                    // 기준점
  });

  const labels = {
    safe: { top: 0, right: 0, bottom: 0, left: 0 }, // CSS 픽셀: 라벨을 놓지 않을 가장자리 (shell 이 채운다)
    blockers,
    filter: null, // (label, frame) => 보일지. 스토리가 좁은 무대에서 라벨을 가려 쓸 때 채운다 (story/captions.js)
    count: () => count,
    shown: () => { let n = 0; for (let i = 0; i < count; i++) if (items[i].shown) n++; return n; },
    // 라벨이 피해야 할 상자를 내는 함수를 등록한다(자막 등). 매 프레임 라벨을 모으기 전에 불린다.
    //   fn(frame, overlay, box) → 켜져 있으면 box.x · y · w · h (기기 픽셀)를 채우고 true. 같은 id 는 교체된다.
    //   around: 가리킬 점을 둘러싼 작은 표시(조준 표시 등)의 상자다. 그 안에 기준점이 있는 라벨은 빠지지 않고 상자 바깥에 붙는다.
    addBlocker(id, fn, { around = false } = {}) { labels.removeBlocker(id); blockers.push({ id, fn, around, x: 0, y: 0, w: 0, h: 0, active: false, broken: false }); },
    removeBlocker(id) { const i = blockers.findIndex((b) => b.id === id); if (i !== -1) blockers.splice(i, 1); },
    // 이름표 없이 서 있는 것(신호의 점, 숨겨 둔 것)도 누를 수 있게 한다. pick 이 글자를 맞히지 못했을 때 차례로 묻는다.
    //   fn(x, y, pad) → pick 과 같은 모양 { label, layerId, rect, point } | null  (CSS 픽셀). 돌려준 label 의 fact 가 설명 카드가 된다. 같은 id 는 교체된다.
    //   row() → 같은 모양 | null 을 주면 list() 에도 나온다 (맨 앞의 한 줄). 라벨보다 위에 그려진 것이므로 먼저 묻는다.
    addPicker(id, fn, row = null) { labels.removePicker(id); pickers[row ? 'unshift' : 'push']({ id, fn, row }); },
    removePicker(id) { const i = pickers.findIndex((p) => p.id === id); if (i !== -1) pickers.splice(i, 1); },
    revive() { for (const b of blockers) b.broken = false; },
    // 레이어들에서 라벨을 모아 투영하고 자리를 잡는다.
    collect(records, frame, camera, overlay) {
      const ctx = overlay.ctx;
      count = 0; placed = 0;
      if (!ctx) return;
      const W = overlay.width, H = overlay.height, dpr = overlay.dpr;
      const small = frame.size.w < 520;
      scale = dpr;
      prepareFonts(overlay, small);
      // 피해야 할 상자를 먼저 자리 목록에 넣는다.
      for (let i = 0; i < blockers.length && placed < MAX_BLOCKERS; i++) {
        const b = blockers[i];
        b.active = false;
        if (b.broken) continue;
        try { b.active = Boolean(b.fn(frame, overlay, b)); } catch (e) { b.broken = true; console.error(`[labels blocker ${b.id}]`, e); }
        if (!b.active) continue;
        const j = placed++ * 4;
        rects[j] = b.x; rects[j + 1] = b.y; rects[j + 2] = b.w; rects[j + 3] = b.h;
      }
      const reserved = placed;
      for (let r = 0; r < records.length; r++) {
        const rec = records[r];
        if (rec.opacity <= 0.02 || !rec.layer.labels || rec.labelsBroken) continue;
        frame.opacity = rec.opacity; // labels(frame) 안에서 frame.opacity 는 그 레이어 자신의 투명도다
        let list = null;
        try { list = rec.layer.labels(frame); } catch (e) { rec.labelsBroken = true; console.error(`[labels ${rec.layer.id}]`, e); } // 한 번만 알리고 그 레이어의 라벨을 끈다
        if (!list) continue;
        let taken = 0;
        for (let k = 0; k < list.length; k++) {
          const label = list[k], pos = label?.pos;
          // 모양이 틀린 라벨 하나가 프레임 전체를 멈추지 않게 건너뛴다 (레이어마다 한 번만 알린다).
          if (!label || typeof label.text !== 'string' || !pos || !finite(pos[0]) || !finite(pos[1]) || !finite(pos[2])) {
            if (!rec.badLabel) { rec.badLabel = true; console.error(`[labels ${rec.layer.id}] skipped label #${k}: needs text (string) and pos [x, y, z] (finite numbers)`, label); }
            continue;
          }
          const alpha = legible(rec.opacity * (label.opacity ?? 1));
          if (!(alpha > 0.4) || !label.text || (labels.filter && !labels.filter(label, frame))) continue;
          v.set(pos[0] * rec.scale, pos[1] * rec.scale, pos[2] * rec.scale).applyMatrix4(camera.matrixWorldInverse);
          if (v.z > -camera.near) continue; // 카메라 뒤
          v.applyMatrix4(camera.projectionMatrix);
          if (v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) continue;
          if (taken === PER_LAYER) {
            if (!rec.capWarned) { rec.capWarned = true; console.warn(`[labels ${rec.layer.id}] more than ${PER_LAYER} labels on screen in one frame: the rest are dropped (list order)`); }
            break;
          }
          taken++;
          const item = items[count] ?? (items[count] = makeItem());
          count++;
          item.rival = null; item.label = label; item.layerId = rec.layer.id; item.alpha = alpha; item.priority = finite(label.priority) ? label.priority : 0; item.order = count;
          item.x = (v.x * 0.5 + 0.5) * W; item.y = (1 - (v.y * 0.5 + 0.5)) * H;
          const kind = LABEL_STYLES[label.kind] ? label.kind : 'place';
          item.style = LABEL_STYLES[kind]; item.kind = kind;
          // 글자 폭: 글자·글꼴이 바뀔 때만 다시 잰다
          if (label._key !== fontsGen || label._text !== label.text || label._sub !== label.sub) {
            ctx.font = fonts[kind]; label._w = ctx.measureText(label.text).width;
            if (label.sub) { ctx.font = subFonts[kind]; label._ws = ctx.measureText(label.sub).width; } else label._ws = 0;
            label._key = fontsGen; label._text = label.text; label._sub = label.sub;
          }
          const size = (item.style.size - (small ? 1 : 0)) * dpr;
          item.w = Math.max(label._w, label._ws);
          item.h = size * 1.3 + (label.sub ? size * 1.15 : 0);
          item.shown = false;
        }
      }
      frame.opacity = 1;
      settleNames();
      sortOrder();
      const gap = 9 * dpr, pad = 5 * dpr;
      const dim = frame.story?.labels ?? 1; // 장면 라벨을 끄는 슬라이드(요약)에서는 0 으로 내려간다
      const x0 = (labels.safe.left + 6) * dpr, x1 = W - (labels.safe.right + 6) * dpr, y0 = (labels.safe.top + 4) * dpr, y1 = H - (labels.safe.bottom + 6) * dpr;
      for (let i = 0; i < count && placed - reserved < MAX_PLACED && dim > 0.02; i++) {
        const it = order[i];
        if (it.rival?.shown) continue;
        it.alpha *= dim;
        const tries = ANCHORS[it.label.anchor] ?? ANCHORS.right;
        let left = it.x, right = it.x, up = it.y, down = it.y; // 라벨을 붙일 둘레: 보통은 기준점 하나
        for (let b = 0; b < blockers.length; b++) {
          const box = blockers[b];
          if (!box.active || !box.around || it.x < box.x || it.x > box.x + box.w || it.y < box.y || it.y > box.y + box.h) continue;
          left = Math.min(left, box.x); right = Math.max(right, box.x + box.w); up = Math.min(up, box.y); down = Math.max(down, box.y + box.h);
        }
        for (let a = 0; a < tries.length; a++) {
          const anchor = tries[a];
          let rx, ry;
          if (anchor === 'right') { rx = right + gap; ry = it.y - it.h / 2; }
          else if (anchor === 'left') { rx = left - gap - it.w; ry = it.y - it.h / 2; }
          else if (anchor === 'top') { rx = it.x - it.w / 2; ry = up - gap - it.h; }
          else if (anchor === 'top-right') { rx = it.x + gap * 0.4; ry = up - gap - it.h; }
          else if (anchor === 'top-left') { rx = it.x - gap * 0.4 - it.w; ry = up - gap - it.h; }
          else { rx = it.x - it.w / 2; ry = down + gap; }
          if (rx < x0 || rx + it.w > x1 || ry < y0 || ry + it.h > y1) continue;
          if (hits(rx, ry, it.w, it.h, pad)) continue;
          it.rx = rx; it.ry = ry; it.shown = true; it.anchor = anchor;
          const j = placed++ * 4;
          rects[j] = rx; rects[j + 1] = ry; rects[j + 2] = it.w; rects[j + 3] = it.h;
          break;
        }
      }
    },
    // 무대 기준 CSS 픽셀 (x, y) 에 있는 라벨(마지막으로 그린 프레임 기준). 우선순위가 높은 것부터 본다.
    //   → { label, layerId, rect: { x, y, w, h }, point: { x, y } } | null   (rect = 글자 상자, point = 기준점; 모두 CSS 픽셀)
    pick(x, y, pad = 6) {
      const px = x * scale, py = y * scale, p = pad * scale, m = 9 * scale;
      let near = null;
      for (let i = 0; i < count && !near; i++) {
        const it = order[i];
        if (!it.shown) continue;
        const inText = px >= it.rx - p && px <= it.rx + it.w + p && py >= it.ry - p && py <= it.ry + it.h + p;
        if (inText) return describe(it);
        if (Math.abs(px - it.x) <= m && Math.abs(py - it.y) <= m) near = it;
      }
      for (let i = 0; i < pickers.length; i++) { const hit = pickers[i].fn(x, y, pad); if (hit) return hit; }
      return near ? describe(near) : null;
    },
    // 지금 보이는 라벨 전부 (우선순위 순). 키보드로 라벨을 옮겨 다니는 UI 가 쓴다. 부를 때마다 새 배열을 만든다: 프레임마다 부르지 말 것.
    list() { const out = []; for (const p of pickers) { const hit = p.row?.(); if (hit) out.push(hit); } for (let i = 0; i < count; i++) if (order[i].shown) out.push(describe(order[i])); return out; },
    draw(ctx, frame, overlay) {
      const dpr = overlay.dpr, small = frame.size.w < 520;
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
      ctx.direction = app.lang?.dir === 'rtl' ? 'rtl' : 'ltr';
      ctx.strokeStyle = THEME.halo;
      for (let i = 0; i < count; i++) {
        const it = items[i];
        if (!it.shown) continue;
        const s = it.style, label = it.label;
        const size = (s.size - (small ? 1 : 0)) * dpr;
        ctx.globalAlpha = Math.min(1, it.alpha);
        // 기준점 표시
        ctx.fillStyle = s.markColor; ctx.lineWidth = 1.2 * dpr;
        if (label.mark === false) { /* 표시 없음 */ }
        else if (s.mark === 'dot') { ctx.beginPath(); ctx.arc(it.x, it.y, 2.4 * dpr, 0, 6.2832); ctx.fill(); }
        else if (s.mark === 'diamond') { const d = 4.5 * dpr; ctx.beginPath(); ctx.moveTo(it.x, it.y - d); ctx.lineTo(it.x + d, it.y); ctx.lineTo(it.x, it.y + d); ctx.lineTo(it.x - d, it.y); ctx.closePath(); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(it.x, it.y, 1.6 * dpr, 0, 6.2832); ctx.fill(); }
        // k: 남는 폭 가운데 왼쪽에 둘 비율 (top/bottom 자리는 가운데, 왼쪽 자리는 오른쪽 맞춤)
        const k = it.anchor === 'top' || it.anchor === 'bottom' ? 0.5 : it.anchor === 'left' || it.anchor === 'top-left' ? 1 : 0;
        const tx = it.rx + (it.w - label._w) * k, ty = it.ry + size * 0.65;
        ctx.lineWidth = 6 * dpr; // 밝은 고리 위에 놓여도 글자 사이로 고리가 비치지 않을 만큼
        ctx.font = fonts[it.kind];
        ctx.strokeText(label.text, tx, ty);
        ctx.fillStyle = s.color; ctx.fillText(label.text, tx, ty);
        if (label.sub) {
          ctx.font = subFonts[it.kind];
          const sx = it.rx + (it.w - label._ws) * k, sy = it.ry + size * 1.3 + size * 0.5;
          ctx.strokeText(label.sub, sx, sy);
          ctx.fillStyle = s.sub; ctx.fillText(label.sub, sx, sy);
        }
      }
      ctx.globalAlpha = 1;
    },
  };
  return labels;
}
