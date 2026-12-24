// 요약 카드를 2D 캔버스에 그린다. 입력은 share.card.js 의 내용 객체 하나뿐이다: 시계 · 난수(Math.random) · 네트워크 · 웹 폰트를 쓰지 않는다.
// 글자는 모두 재서 맞춘다: 한 줄은 줄어들다가 끝내 말줄임, 여러 줄은 Intl.Segmenter 로 나눠 줄 수를 지킨다.
// 좌표는 왼쪽→오른쪽 기준으로 계산하고, 그릴 때 한 번에 뒤집는다(RTL). 글줄 안의 방향은 글자에서 정한다(번역이 빠져 영어로 나온 문장도 문장 부호가 제자리에 온다).
// 세로 배치: 블록의 높이를 재서 쌓고, 넘치면 전체 배율을 줄이고 남으면 키운다. 그래서 토큰이 거의 없는 카드도 아주 많은 카드도 한 장을 채운다.
import { FONT_STACK } from '../fonts.js';
import { keepTogether, unitAfterNumber } from '../util/wordbreak.js';
import { THEME, rgba } from '../util/color.js';
import { rng } from '../util/rng.js';
import { drawStamp } from '../passport/stamps.js';

const INK = { fg: '#f4f7fb', soft: '#c5cedb', muted: '#8f99ab', hair: 'rgba(255,255,255,0.10)', panel: 'rgba(255,255,255,0.04)', panelEdge: 'rgba(255,255,255,0.09)' };
const SIDE = 64; // 좌우 여백

// ── 글자 도우미 (ctx.measureText 만 쓴다: Node 테스트에서는 가짜 ctx 로 돌린다)
const segmenters = new Map();
function segmenter(locale, granularity) {
  const key = `${locale}|${granularity}`;
  if (!segmenters.has(key)) {
    let s = null;
    try { s = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(locale, { granularity }) : null; } catch { s = null; }
    segmenters.set(key, s);
  }
  return segmenters.get(key);
}
export function graphemes(text, locale = 'en') {
  const s = segmenter(locale, 'grapheme');
  return s ? Array.from(s.segment(text), (x) => x.segment) : Array.from(text);
}
// 줄을 나눌 수 있는 조각들. 공백과 문장 부호는 앞 조각에, 여는 괄호는 뒤 조각에 붙인다(줄 머리에 부호가 오지 않게).
export function breakPieces(text, locale = 'en') {
  const s = segmenter(locale, 'word');
  const raw = s ? Array.from(s.segment(text), (x) => x.segment) : text.split(/(\s+)/).filter(Boolean);
  const out = [];
  let glue = false, prev = '';
  for (const piece of raw) {
    const space = /^\s+$/u.test(piece), hard = /^[\u00a0\u202f]+$/u.test(piece), // hard: 줄바꿈 없는 빈칸은 앞뒤를 붙들어 둔다
      opener = /^[([{«“‘「『（【〈《]+$/u.test(piece);
    const mark = !space && !opener && /^[\p{P}\p{S}]+$/u.test(piece) && !/^[–—]+$/u.test(piece); // 줄표는 혼자 설 수 있다
    if (out.length && (space || mark || glue || keepTogether(out[out.length - 1], prev, piece, locale) || unitAfterNumber(out[out.length - 1], piece))) out[out.length - 1] += piece; else out.push(piece);
    glue = opener || hard; prev = space ? '' : piece;
  }
  return out;
}
export function wrapLines(ctx, text, max, locale = 'en') {
  const lines = [];
  let current = '';
  for (const piece of breakPieces(text, locale)) {
    if (current && ctx.measureText((current + piece).trimEnd()).width > max) { lines.push(current.trimEnd()); current = piece.trimStart(); } else current += piece;
    // 조각 하나가 줄보다 길면 글자 단위로 자른다
    while (ctx.measureText(current.trimEnd()).width > max) {
      const g = graphemes(current, locale);
      if (g.length <= 1) break;
      let k = g.length - 1;
      while (k > 1 && ctx.measureText(g.slice(0, k).join('')).width > max) k--;
      lines.push(g.slice(0, k).join('')); current = g.slice(k).join('');
    }
  }
  if (current.trim()) lines.push(current.trimEnd());
  return lines;
}
export function ellipsize(ctx, text, max, locale = 'en') {
  const g = graphemes(text, locale);
  let lo = 0, hi = g.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${g.slice(0, mid).join('').trimEnd()}…`).width <= max) lo = mid; else hi = mid - 1;
  }
  return `${g.slice(0, lo).join('').trimEnd()}…`;
}
// 글줄의 방향: 처음 나오는 글자가 히브리 · 아랍 문자면 rtl, 다른 글자면 ltr, 글자가 없으면(숫자뿐) 카드 방향
export function textDirection(text, fallback = 'ltr') {
  const m = /\p{L}/u.exec(text);
  if (!m) return fallback;
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(m[0]) ? 'rtl' : 'ltr';
}
const fontOf = (weight, size) => `${weight} ${Math.round(size * 100) / 100}px ${FONT_STACK}`;

// 재고 맞추는 도구 한 벌. report.clipped 에는 끝내 잘린 글자의 이름이 쌓인다(테스트와 점검이 본다).
export function createType(ctx, { locale = 'en', report = { clipped: [] } } = {}) {
  // 한 줄: 넘치면 min 까지 줄이고, 그래도 넘치면 말줄임표
  function line(text, { size, weight = 500, max = Infinity, min = size * 0.62, id = '' }) {
    let px = size;
    ctx.font = fontOf(weight, px);
    let width = ctx.measureText(text).width;
    // 시스템 글꼴은 작아질수록 자간이 넓어져 폭이 크기에 비례하지 않는다: 들어갈 때까지 몇 번 더 줄인다
    for (let i = 0; i < 5 && width > max + 0.5 && px > min; i++) { px = Math.max(min, Math.floor((px * max / width) * 50) / 50); ctx.font = fontOf(weight, px); width = ctx.measureText(text).width; }
    let out = text;
    if (width > max + 0.5) { out = ellipsize(ctx, text, max, locale); width = ctx.measureText(out).width; report.clipped.push(id || text); }
    return { text: out, size: px, width, font: fontOf(weight, px) };
  }
  // 여러 줄: 줄 수가 넘치면 글자를 줄이고, 최소 크기에서도 넘치면 마지막 줄을 말줄임. 줄 길이는 고르게 맞춘다.
  function block(text, { size, weight = 500, max, lines = 2, min = size * 0.74, leading = 1.24, id = '' }) {
    let px = size, rows = [];
    const pieces = breakPieces(text, locale).map((piece) => piece.trimEnd());
    for (;;) {
      ctx.font = fontOf(weight, px);
      rows = wrapLines(ctx, text, max, locale);
      // 줄 수가 넘치거나, 낱말 하나가 줄보다 길어 글자 사이에서 끊길 판이면 글자를 줄인다
      const split = pieces.some((piece) => ctx.measureText(piece).width > max);
      if ((rows.length <= lines && !split) || px <= min) break;
      px = Math.max(min, px * 0.95);
    }
    if (rows.length > lines) {
      rows = [...rows.slice(0, lines - 1), ellipsize(ctx, rows.slice(lines - 1).join(' '), max, locale)];
      report.clipped.push(id || text);
    } else if (rows.length > 1) {
      // 줄 길이를 고르게: 같은 줄 수를 지키는 가장 좁은 폭을 찾는다. 낱말이 쪼개지지 않게 가장 긴 조각보다는 좁히지 않는다.
      const widest = Math.max(...pieces.map((piece) => ctx.measureText(piece).width));
      let lo = Math.min(max, Math.max(max * 0.5, widest)), hi = max;
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (wrapLines(ctx, text, mid, locale).length <= rows.length) hi = mid; else lo = mid; }
      rows = wrapLines(ctx, text, hi, locale);
    }
    const font = fontOf(weight, px);
    return { rows, size: px, font, step: px * leading, height: rows.length * px * leading, width: Math.max(0, ...rows.map((r) => ctx.measureText(r).width)) };
  }
  return { line, block };
}

// 사다리 그림 안의 세로 치수: 위의 이름표 줄, 아래의 지점 이름 줄, 그 사이 호의 반높이
const ladderBox = (h, s) => { const tagH = 34 * s, nameH = 30 * s; return { tagH, nameH, half: Math.max(16 * s, (h - tagH - nameH) / 2), padL: 14 * s, padR: 10 * s }; };
let stampFailed = false; // drawStamp 오류는 한 번만 알린다

// ── 그리기
function roundRect(ctx, x, y, w, h, r) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y); ctx.arcTo(x + w, y, x + w, y + h, k); ctx.arcTo(x + w, y + h, x, y + h, k); ctx.arcTo(x, y + h, x, y, k); ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

// card: buildCardModel 의 결과. 돌려주는 값: { scale, clipped: [잘린 글자 이름], overflow: 넘친 높이(px, 0 이 정상) }
export function paintCard(ctx, card) {
  const W = card.w, H = card.h, rtl = card.dir === 'rtl', tall = card.tall;
  const report = { scale: 1, clipped: [], overflow: 0 };
  const type = createType(ctx, { locale: card.locale, report });
  const CW = W - SIDE * 2;
  const mx = (x) => (rtl ? W - x : x);                 // 논리 x → 캔버스 x
  const rx = (x, w) => (rtl ? W - x - w : x);          // 논리 상자의 왼쪽 → 캔버스의 왼쪽
  const edge = (align) => (align === 'center' ? 'center' : (align === 'start') !== rtl ? 'left' : 'right');
  // 글자 한 줄. x 는 논리 좌표, y 는 기준선.
  function put(text, font, x, y, color, align = 'start') {
    ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = 'alphabetic';
    ctx.direction = textDirection(text, card.dir); ctx.textAlign = edge(align);
    ctx.fillText(text, mx(x), y);
  }
  const panel = (x, y, w, h, r, fill = INK.panel, stroke = INK.panelEdge) => {
    roundRect(ctx, rx(x, w), y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = stroke; ctx.stroke();
  };

  // 블록 목록을 만든다. s = 전체 배율, grow = 사다리 그림에 더 줄 높이.
  function compose(s, grow = 0) {
    const u = (n) => n * s;
    const blocks = [];

    // ① 머리: 무엇의 · 언제의 숫자인가, 그리고 합계
    {
      const gapK = u(18);
      const kicker = type.line(card.kicker, { size: u(24), weight: 600, max: CW * 0.64, id: 'kicker' });
      const period = type.line(card.period, { size: u(24), weight: 600, max: Math.max(CW * 0.3, CW - kicker.width - gapK), id: 'period' });
      const hero = type.line(card.total, { size: u(tall ? 190 : 176), weight: 800, max: CW, min: u(56), id: 'total' });
      ctx.font = hero.font;
      const metrics = ctx.measureText(hero.text);
      const ascent = metrics.actualBoundingBoxAscent > 0 ? metrics.actualBoundingBoxAscent : hero.size * 0.73;
      const descent = metrics.actualBoundingBoxDescent > 0 ? metrics.actualBoundingBoxDescent : hero.size * 0.14; // 쉼표의 꼬리
      const caption = type.line(card.totalCaption, { size: u(31), weight: 500, max: CW, id: 'totalCaption' });
      const least = card.atLeast ? type.line(card.atLeast, { size: u(31), weight: 600, max: CW, id: 'atLeast' }) : null; // 숫자 바로 위에: "적어도 10,279,040,945,437"
      const rowK = u(30), gap1 = u(tall ? 34 : 26), rowL = least ? u(tall ? 44 : 40) : 0, gap2 = descent + u(12), rowC = u(36);
      blocks.push({ h: rowK + gap1 + rowL + ascent + gap2 + rowC, draw(y) {
        put(kicker.text, kicker.font, SIDE, y + rowK * 0.8, INK.soft);
        put(period.text, period.font, SIDE + CW, y + rowK * 0.8, THEME.line, 'end');
        if (least) put(least.text, least.font, SIDE, y + rowK + gap1 + rowL * 0.5, INK.soft);
        const base = y + rowK + gap1 + rowL + ascent;
        ctx.save();
        ctx.shadowColor = rgba(THEME.lineGlow, 0.38); ctx.shadowBlur = u(38);
        const ink = ctx.createLinearGradient(0, base - ascent, 0, base);
        ink.addColorStop(0.35, '#ffffff'); ink.addColorStop(1, '#cfefff');
        put(hero.text, hero.font, SIDE, base, ink);
        ctx.restore();
        put(caption.text, caption.font, SIDE, base + gap2 + rowC * 0.74, INK.soft);
      } });
    }

    // ② 여정: 줄의 길이, 그 길이를 말로, 사다리 위의 내 자리, 다음 목적지
    {
      const padX = u(34), padT = u(28), padB = u(26), inner = CW - padX * 2;
      const label = type.line(card.reachLabel, { size: u(22), weight: 500, max: inner, id: 'reachLabel' });
      const distance = card.distance ? type.line(card.distance, { size: u(tall ? 92 : 80), weight: 800, max: inner, min: u(40), id: 'distance' }) : null;
      const sentence = type.block(card.sentence, { size: u(tall ? 37 : 33), weight: 600, max: inner, lines: tall ? 3 : 2, id: 'sentence' });
      const next = card.next ? type.block(card.next, { size: u(22), weight: 500, max: inner, lines: 2, id: 'next' }) : null;
      const rowL = u(28), gapL = distance ? u(card.locale?.startsWith('hi') ? 26 : 14) : 0, rowD = distance ? distance.size * 0.74 : 0, gapD = distance ? u(20) : u(6), gapS = u(18), picture = u(tall ? 200 : 150) + grow, gapN = next ? u(10) : 0;
      const h = padT + rowL + gapL + rowD + gapD + sentence.height + gapS + picture + gapN + (next ? next.height : 0) + padB;
      const box = ladderBox(picture, s), pictureTop = padT + rowL + gapL + rowD + gapD + sentence.height + gapS;
      // 사다리의 출발점(캔버스 좌표): 배경의 빛이 여기서 번진다
      const origin = (y) => ({ x: mx(SIDE + padX + box.padL), y: y + pictureTop + box.tagH + box.half });
      blocks.push({ h, origin, draw(y) {
        // 판: 옅은 청백색 물이 든 유리
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, rgba(THEME.lineGlow, 0.10)); g.addColorStop(1, rgba(THEME.lineGlow, 0.025));
        panel(SIDE, y, CW, h, u(30), g, rgba(THEME.line, 0.2));
        const x = SIDE + padX;
        let cy = y + padT;
        put(label.text, label.font, x, cy + rowL * 0.74, INK.muted); cy += rowL + gapL;
        if (distance) {
          ctx.save();
          ctx.shadowColor = rgba(THEME.lineGlow, 0.7); ctx.shadowBlur = u(26);
          put(distance.text, distance.font, x, cy + rowD, THEME.line);
          ctx.restore();
          cy += rowD;
        }
        cy += gapD;
        for (let i = 0; i < sentence.rows.length; i++) put(sentence.rows[i], sentence.font, x, cy + sentence.step * (i + 0.76), INK.fg);
        cy += sentence.height + gapS;
        drawLadder(x, cy, inner, picture, s);
        cy += picture + gapN;
        if (next) for (let i = 0; i < next.rows.length; i++) put(next.rows[i], next.font, x, cy + next.step * (i + 0.76), INK.muted);
      } });
    }

    // ③ 모델과 도구 순위 (나란히 두 칸)
    const lists = [card.models, card.tools].filter((group) => group.rows.length);
    if (lists.length) {
      const gap = u(20), colW = (CW - gap * (lists.length - 1)) / lists.length, padX = u(26), padT = u(22), padB = u(16), inner = colW - padX * 2;
      const rowT = u(28), gapT = u(10), rowH = u(tall ? 56 : 48), rankW = u(34);
      const prepared = lists.map((group, k) => {
        const count = group.count ? type.line(group.count, { size: u(19), weight: 500, max: inner * 0.4, id: `list${k}.count` }) : null;
        const title = type.line(group.title, { size: u(21), weight: 700, max: inner - (count ? count.width + u(12) : 0), id: `list${k}.title` });
        const rows = group.rows.map((row, i) => {
          const share = type.line(row.share, { size: u(24), weight: 700, max: inner * 0.34, id: `list${k}.share${i}` });
          const rank = type.line(row.rank, { size: u(21), weight: 600, max: rankW, id: `list${k}.rank${i}` });
          const name = type.line(row.name, { size: u(26), weight: 600, max: inner - rankW - share.width - u(14), min: u(17), id: `list${k}.name${i}` });
          return { rank, name, share, value: row.value, color: row.color };
        });
        return { title, count, rows };
      });
      const most = Math.max(...prepared.map((p) => p.rows.length));
      const h = padT + rowT + gapT + most * rowH + padB;
      blocks.push({ h, draw(y) {
        prepared.forEach((p, k) => {
          const x0 = SIDE + k * (colW + gap), x = x0 + padX;
          panel(x0, y, colW, h, u(24));
          put(p.title.text, p.title.font, x, y + padT + rowT * 0.72, INK.muted);
          if (p.count) put(p.count.text, p.count.font, x + inner, y + padT + rowT * 0.72, INK.muted, 'end');
          p.rows.forEach((row, i) => {
            const top = y + padT + rowT + gapT + i * rowH, base = top + rowH * 0.56; // 줄이 적은 쪽도 위에서부터: 두 칸의 1위가 나란히 선다
            put(row.rank.text, row.rank.font, x, base, INK.muted);
            put(row.name.text, row.name.font, x + rankW, base, INK.fg);
            put(row.share.text, row.share.font, x + inner, base, INK.soft, 'end');
            // 전체 토큰에 대한 비율 막대
            const barY = top + rowH * 0.76, barH = Math.max(3, u(4)), barW = inner - rankW;
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            roundRect(ctx, rx(x + rankW, barW), barY, barW, barH, barH / 2); ctx.fill();
            const fill = Math.max(barH, barW * Math.min(1, Math.max(0, row.value)));
            ctx.fillStyle = row.color ?? THEME.line;
            roundRect(ctx, rx(x + rankW, fill), barY, fill, barH, barH / 2); ctx.fill();
          });
        });
      } });
    }

    // ④ 기록: 큰 숫자 + 한 줄 설명
    if (card.tiles.length) {
      const n = card.tiles.length, gap = u(16), colW = (CW - gap * (n - 1)) / n, padX = u(24), padT = u(20), padB = u(18), inner = colW - padX * 2;
      const rowL = u(26), gapL = u(8), rowV = u(46), gapV = u(4), rowC = u(26);
      const prepared = card.tiles.map((tile, k) => ({
        label: type.line(tile.label, { size: u(20), weight: 600, max: inner, id: `tile${k}.label` }),
        value: type.line(tile.value, { size: u(42), weight: 800, max: inner, min: u(24), id: `tile${k}.value` }),
        caption: type.line(tile.caption, { size: u(20), weight: 500, max: inner, id: `tile${k}.caption` }),
      }));
      const h = padT + rowL + gapL + rowV + gapV + rowC + padB;
      blocks.push({ h, draw(y) {
        prepared.forEach((p, k) => {
          const x0 = SIDE + k * (colW + gap), x = x0 + padX;
          panel(x0, y, colW, h, u(24));
          put(p.label.text, p.label.font, x, y + padT + rowL * 0.74, INK.muted);
          put(p.value.text, p.value.font, x, y + padT + rowL + gapL + rowV * 0.8, INK.fg);
          put(p.caption.text, p.caption.font, x, y + padT + rowL + gapL + rowV + gapV + rowC * 0.74, INK.muted);
        });
      } });
    }

    // ⑤ 순위 (동의한 사람에게만 있다): 숫자, 무엇의 순위인지, 구간과 근거
    if (card.rank) {
      const padX = u(28), padT = u(18), padB = u(18), inner = CW - padX * 2, star = u(34);
      const color = card.rank.gold ? THEME.gold : INK.fg;
      const top = type.line(card.rank.top, { size: u(46), weight: 800, max: inner * 0.42, min: u(26), id: 'rank.top' });
      const side = Math.max(u(160), inner - star - u(14) - top.width - u(28));
      const label = type.block(card.rank.label, { size: u(21), weight: 600, max: side, lines: 2, id: 'rank.label' });
      // 구간과 근거는 따로 선 두 글귀다: 한 줄에 들어가면 가운뎃점으로 나란히, 아니면 두 줄로
      ctx.font = fontOf(500, u(20));
      const joined = card.rank.basis ? `${card.rank.range}  ·  ${card.rank.basis}` : card.rank.range;
      const oneRow = ctx.measureText(joined).width <= side * 1.12;
      const range = type.line(oneRow ? joined : card.rank.range, { size: u(20), weight: 500, max: side, id: 'rank.range' });
      const basis = card.rank.basis && !oneRow ? type.line(card.rank.basis, { size: u(20), weight: 500, max: side, id: 'rank.basis' }) : null;
      const rowR = u(27);
      const textH = label.height + rowR * (basis ? 2 : 1);
      const h = padT + Math.max(textH, u(52)) + padB;
      blocks.push({ h, draw(y) {
        panel(SIDE, y, CW, h, u(24), card.rank.gold ? rgba(THEME.gold, 0.06) : INK.panel, card.rank.gold ? rgba(THEME.gold, 0.45) : INK.panelEdge);
        const x = SIDE + padX, mid = y + h / 2;
        drawStar(mx(x + star / 2), mid, star / 2, color);
        put(top.text, top.font, x + star + u(14), mid + top.size * 0.35, color);
        const tx = x + star + u(14) + top.width + u(28);
        let cy = mid - textH / 2;
        for (let i = 0; i < label.rows.length; i++) put(label.rows[i], label.font, tx, cy + label.step * (i + 0.76), INK.soft);
        cy += label.height;
        put(range.text, range.font, tx, cy + rowR * 0.74, INK.muted); cy += rowR;
        if (basis) put(basis.text, basis.font, tx, cy + rowR * 0.74, INK.muted);
      } });
    }

    // ⑥ 스탬프: 최근에 받은 것들과 다음 것
    if (card.stamps.items.length) {
      const items = card.stamps.items, n = items.length;
      const padX = u(20), padT = u(18), padB = u(16), inner = CW - padX * 2, cellW = inner / Math.max(n, 4);
      const rowT = u(28), gapT = u(10), size = u(tall ? 100 : 78), gapS = u(8), rowN = u(26);
      const count = card.stamps.count ? type.line(card.stamps.count, { size: u(19), weight: 500, max: inner * 0.5, id: 'stamps.count' }) : null;
      const title = type.line(card.stamps.title, { size: u(21), weight: 700, max: inner - (count ? count.width + u(12) : 0) - u(12), id: 'stamps.title' });
      // 이름은 모두 같은 크기로: 가장 많이 줄어든 것에 맞춘다
      // 두 줄에 맞추되, 가장 작은 글자로도 두 줄을 넘는 긴 이름(독일어 등)은 자르지 않고 세 줄까지 쓴다
      const labelOf = (item, k, size, sink) => {
        const opts = { size, weight: 600, max: cellW - u(22), lines: 2, min: Math.min(size, u(18)), leading: 1.18, id: sink ?? `stamp${k}.label` };
        const before = report.clipped.length, two = type.block(item.label, opts);
        if (report.clipped.length === before) return two;
        report.clipped.length = before;
        return type.block(item.label, { ...opts, lines: 3 });
      };
      const marks = report.clipped.length;
      const common = Math.min(u(21), ...items.filter((item) => item.label).map((item, k) => labelOf(item, k, u(21)).size));
      report.clipped.length = marks; // 크기를 재려고 한 번 더 잰 것이라 기록은 되돌린다
      const prepared = items.map((item, k) => ({
        item,
        label: item.label ? labelOf(item, k, common) : null,
        note: item.note ? type.line(item.note, { size: u(20), weight: 500, max: cellW - u(18), min: u(15), id: `stamp${k}.note` }) : null, // 날짜는 한 줄: 옆 칸의 날짜와 이어져 보이지 않을 만큼은 띄운다
      }));
      const labelH = Math.max(0, ...prepared.map((p) => p.label?.height ?? 0));
      const h = padT + rowT + gapT + size + gapS + labelH + rowN + padB;
      blocks.push({ h, draw(y) {
        panel(SIDE, y, CW, h, u(24));
        const x = SIDE + padX;
        put(title.text, title.font, x + u(6), y + padT + rowT * 0.72, INK.muted);
        if (count) put(count.text, count.font, x + inner - u(6), y + padT + rowT * 0.72, INK.muted, 'end');
        const top = y + padT + rowT + gapT, left = x + (inner - cellW * n) / 2;
        prepared.forEach((p, k) => {
          const cx = left + cellW * (k + 0.5);
          ctx.save();
          if (!p.item.reached) ctx.globalAlpha = 0.6;
          stamp(p.item.stamp, mx(cx), top + size / 2, size);
          ctx.restore();
          const ink = p.item.reached ? INK.soft : INK.muted;
          let cy = top + size + gapS;
          if (p.label) for (let i = 0; i < p.label.rows.length; i++) put(p.label.rows[i], p.label.font, cx, cy + p.label.step * (i + 0.78), ink, 'center');
          cy += labelH;
          if (p.note) put(p.note.text, p.note.font, cx, cy + rowN * 0.76, INK.muted, 'center');
        });
      } });
    }

    // ⑦ 발: 제품 이름과 한 줄 약속 (맨 아래에 붙는다)
    const product = type.line(card.product, { size: u(23), weight: 700, max: CW * 0.5, id: 'product' });
    const tagline = type.line(card.tagline, { size: u(20), weight: 500, max: CW - product.width - u(60), id: 'tagline' });
    const foot = { h: u(46), draw(y) {
      ctx.fillStyle = INK.hair; ctx.fillRect(SIDE, y, CW, 1.5);
      const base = y + u(40), d = u(8);
      diamond(mx(SIDE + d), base - product.size * 0.34, d, THEME.line);
      put(product.text, product.font, SIDE + d * 2 + u(12), base, INK.fg);
      put(tagline.text, tagline.font, SIDE + CW, base, INK.muted, 'end');
    } };
    return { blocks, foot };
  }

  // 사다리 그림: 왼쪽 끝이 내 컴퓨터, 오른쪽 끝이 관측 가능한 우주. 가로축은 거리의 로그.
  function drawLadder(x, y, w, h, s) {
    const L = card.ladder, u = (n) => n * s;
    const { tagH, nameH, half, padL, padR } = ladderBox(h, s);
    const x0 = x + padL, x1 = x + w - padR, span = x1 - x0;
    const at = (log) => x0 + span * Math.min(1, Math.max(0, (log - L.min) / (L.max - L.min)));
    const axis = y + tagH + half;
    const you = L.you == null ? null : at(L.you);

    // 단계마다 출발점을 중심으로 한 호(물결). 멀어질수록 곧은 눈금이 된다.
    const fade = (color, a) => { const g = ctx.createLinearGradient(0, axis - half, 0, axis + half); g.addColorStop(0, rgba(color, 0)); g.addColorStop(0.5, rgba(color, a)); g.addColorStop(1, rgba(color, 0)); return g; };
    const arc = (px, style, width) => {
      const r = px - x0;
      if (r < 1) return;
      const a = Math.asin(Math.min(1, half / r));
      ctx.beginPath();
      if (rtl) ctx.arc(mx(x0), axis, r, Math.PI - a, Math.PI + a); else ctx.arc(x0, axis, r, -a, a);
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = 'round';
    const lit = fade(THEME.line, 0.5), dark = fade('#ffffff', 0.16);
    for (const tick of L.ticks) arc(at(tick.log), tick.reached ? lit : dark, u(1.6));

    // 축: 지나온 길은 빛나는 줄, 남은 길은 흐린 점선
    const end = you ?? x0;
    ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = u(1.6); ctx.setLineDash([u(2), u(7)]);
    ctx.beginPath(); ctx.moveTo(mx(end), axis); ctx.lineTo(mx(x1), axis); ctx.stroke();
    ctx.setLineDash([]);
    if (you != null) {
      ctx.shadowColor = THEME.lineGlow; ctx.shadowBlur = u(16);
      ctx.strokeStyle = rgba(THEME.lineGlow, 0.55); ctx.lineWidth = u(9);
      ctx.beginPath(); ctx.moveTo(mx(x0), axis); ctx.lineTo(mx(you), axis); ctx.stroke();
      arc(you, fade(THEME.line, 1), u(3.2)); // 내 고리
      ctx.shadowBlur = 0;
      // 줄은 인쇄한 글자다: 낱말처럼 끊어지는 작은 글자 표식을 줄 위에 찍는다 (씨앗이 고정된 난수)
      const mark = rng('token-voyage:line'), gw = u(3), step = u(5.4), from = x0 + u(12), to = you - u(16);
      ctx.fillStyle = '#ffffff';
      for (let gx = from; gx < to; gx += u(5)) {
        for (let k = 2 + Math.floor(mark() * 6); k > 0 && gx < to; k--, gx += step) {
          const gh = u(4.5 + mark() * 5.5);
          ctx.fillRect(rx(gx, gw), axis - gh / 2, gw, gh);
        }
      }
    }
    // 출발점: 내 컴퓨터
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = THEME.lineGlow; ctx.shadowBlur = u(14);
    ctx.beginPath(); ctx.arc(mx(x0), axis, u(5), 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 이름을 적는 지점: 아래쪽 한 줄. 겹치면 건너뛴다(가까운 곳부터 놓되 양 끝이 먼저).
    const placed = [];
    const order = [...new Set([0, L.waypoints.length - 1, ...L.waypoints.keys()])].filter((i) => i >= 0);
    for (const i of order) {
      const p = L.waypoints[i], px = at(p.log);
      const label = type.line(p.text, { size: u(20), weight: 600, max: span * 0.3, min: u(17), id: `axis${i}` });
      const cx = Math.min(x + w - label.width / 2, Math.max(x + label.width / 2, px));
      const box = { a: cx - label.width / 2 - u(9), b: cx + label.width / 2 + u(9) };
      if (placed.some((q) => box.a < q.b && q.a < box.b)) continue;
      placed.push(box);
      ctx.fillStyle = p.reached ? THEME.line : 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.arc(mx(px), axis, u(3.2), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = p.reached ? rgba(THEME.line, 0.4) : 'rgba(255,255,255,0.16)'; ctx.lineWidth = u(1.2);
      ctx.beginPath(); ctx.moveTo(mx(px), axis + u(7)); ctx.lineTo(mx(px), axis + half - u(2)); ctx.stroke();
      put(label.text, label.font, cx, axis + half + nameH * 0.72, p.reached ? INK.soft : INK.muted, 'center');
    }

    // 내 자리: 마름모와 이름표
    let tagBox = null;
    if (you != null) {
      ctx.save();
      ctx.shadowColor = THEME.lineGlow; ctx.shadowBlur = u(18);
      diamond(mx(you), axis, u(10), '#ffffff');
      ctx.restore();
      const tag = type.line(L.youText, { size: u(19), weight: 700, max: w * 0.6, id: 'you' });
      const padX = u(12), bw = tag.width + padX * 2, bx = Math.min(x + w - bw, Math.max(x, you - bw / 2));
      ctx.strokeStyle = rgba(THEME.line, 0.6); ctx.lineWidth = u(1.4);
      ctx.beginPath(); ctx.moveTo(mx(you), y + tagH - u(2)); ctx.lineTo(mx(you), axis - u(14)); ctx.stroke();
      roundRect(ctx, rx(bx, bw), y, bw, tagH - u(4), (tagH - u(4)) / 2);
      ctx.fillStyle = rgba(THEME.lineGlow, 0.2); ctx.fill(); ctx.stroke();
      put(tag.text, tag.font, bx + bw / 2, y + (tagH - u(4)) * 0.7, THEME.line, 'center');
      tagBox = { a: bx, b: bx + bw };
    }
    // 축이 로그라는 표시: 이름표 줄의 끝쪽에 작게 적는다. 내 이름표가 거기 있으면 반대쪽에, 양쪽 다 막히면 뺀다.
    if (L.scaleText) {
      const note = type.line(L.scaleText, { size: u(19), weight: 500, max: w * 0.4, min: u(16), id: 'scale' });
      const room = note.width + u(14);
      const atEnd = !tagBox || tagBox.b < x + w - room;
      if (atEnd || tagBox.a > x + room) put(note.text, note.font, atEnd ? x + w : x, y + (tagH - u(4)) * 0.7, INK.muted, atEnd ? 'end' : 'start');
    }
  }

  function diamond(cx, cy, r, color) {
    ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
  }
  function drawStar(cx, cy, r, color) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? r * 0.42 : r; ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * k, cy + Math.sin(a) * k); }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  // 스탬프 그림은 여권 모듈의 것이다. 그쪽이 깨져도 카드는 나온다: 고리 하나로 대신한다.
  function stamp(item, cx, cy, size) {
    ctx.save();
    let ok = false;
    try { if (typeof drawStamp === 'function') { drawStamp(ctx, item, { x: cx, y: cy, size, ignite: 1, date: false }); ok = true; } } catch (e) { if (!stampFailed) { stampFailed = true; console.error('[share] drawStamp', e); } }
    ctx.restore();
    if (ok) return;
    ctx.save();
    ctx.strokeStyle = item?.state === 'reached' ? THEME.line : INK.muted; ctx.lineWidth = Math.max(1.5, size * 0.045);
    ctx.beginPath(); ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // 배경: 거의 검은 무대, 출발점에서 번지는 빛, 고정된 씨앗의 별
  function backdrop(origin) {
    ctx.fillStyle = THEME.bg; ctx.fillRect(0, 0, W, H);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, 'rgba(22,34,64,0.62)'); sky.addColorStop(0.42, 'rgba(10,14,28,0.2)'); sky.addColorStop(1, 'rgba(5,6,10,0)');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, W * 0.95);
    glow.addColorStop(0, rgba(THEME.lineGlow, 0.17)); glow.addColorStop(0.45, rgba(THEME.lineGlow, 0.05)); glow.addColorStop(1, rgba(THEME.lineGlow, 0));
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    const next = rng('token-voyage:card');
    for (let i = 0; i < 170; i++) {
      const x = next() * W, y = next() * H, r = 0.5 + next() * next() * 1.7, a = 0.1 + next() * 0.5;
      ctx.fillStyle = `rgba(214,232,255,${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    roundRect(ctx, 16, 16, W - 32, H - 32, 44);
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.stroke();
  }

  // ── 세로 배치: 들어가는 가장 큰 배율을 고르고, 남는 높이는 사다리 그림과 블록 사이에 나눈다
  const padTop = tall ? 200 : 54, padBottom = tall ? 184 : 40; // 세로 카드는 위아래를 비운다: 스토리 화면의 계정 줄과 답장 칸이 덮는 자리
  const minGap = (s) => 14 * s, maxGap = (s) => (tall ? 40 : 30) * s;
  const natural = (layout, s) => layout.blocks.reduce((sum, b) => sum + b.h, 0) + layout.foot.h + minGap(s) * layout.blocks.length;
  const avail = H - padTop - padBottom;
  let s = tall ? 1.3 : 1.12, layout = null;
  for (; ; s -= 0.02) {
    report.clipped.length = 0;
    layout = compose(s);
    if (natural(layout, s) <= avail || s <= 0.72) break;
  }
  let spare = avail - natural(layout, s);
  if (spare > 0) {
    const grow = Math.min(spare * 0.6, (tall ? 150 : 50) * s);
    report.clipped.length = 0;
    layout = compose(s, grow);
    spare = avail - natural(layout, s);
  }
  const gap = minGap(s) + Math.min(Math.max(0, spare) / layout.blocks.length, maxGap(s) - minGap(s));
  report.scale = Math.round(s * 100) / 100;
  report.overflow = Math.max(0, Math.round(-spare));

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0; ctx.setLineDash([]);
  // 블록 자리를 먼저 정한다(배경의 빛이 사다리의 출발점에서 나오므로 그 높이를 알아야 한다)
  const used = layout.blocks.reduce((sum, b) => sum + b.h, 0) + gap * layout.blocks.length + layout.foot.h;
  let y = padTop + Math.max(0, (avail - used) / 2);
  const tops = layout.blocks.map((b) => { const top = y; y += b.h + gap; return top; });
  const footTop = Math.max(y, H - padBottom - layout.foot.h - Math.max(0, (avail - used) / 2));
  const journeyAt = layout.blocks.findIndex((b) => b.origin);
  backdrop(journeyAt === -1 ? { x: mx(SIDE), y: H * 0.4 } : layout.blocks[journeyAt].origin(tops[journeyAt]));
  layout.blocks.forEach((b, i) => { ctx.save(); b.draw(tops[i]); ctx.restore(); });
  ctx.save(); layout.foot.draw(footTop); ctx.restore();
  ctx.restore();
  return report;
}
