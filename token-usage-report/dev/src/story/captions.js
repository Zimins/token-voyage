// 자막: 디렉터가 준 줄과 슬라이드의 그림(exhibit)·이벤트를 오버레이 캔버스에 그린다(화면과 영상이 같은 픽셀). 같은 내용을 aria-live 영역에도 알린다.
// 배치 ("문장 + 그림"): 주인공(화면 가운데의 줄·고리·천체)은 언제나 비워 둔다.
//   가로 화면(16:9)  문장은 아래 시작 쪽(RTL 이면 오른쪽), 그림은 아래 끝 쪽. align: 'center' 인 슬라이드는 아래 가운데.
//   세로 화면(9:16)  문장은 아래 가운데, 그림은 위(막대 아래) 가운데. 요약 카드는 문장이 물러난 뒤 무대를 다 쓴다(cardPlan 의 whole).
//   낮은 화면(LOW_STAGE 보다 낮음: 크게 확대한 창)  그림과 칩을 뺀다. 그래도 막대에 닿으면 큰 문장만 남긴다.
//   가장자리: 좌우 6%, 아래 8%(세로 12%) 와 engine.labels.safe 가운데 큰 쪽. 내보내기는 setFixedSize 의 safe 로 넓힌다.
// 그리는 것: 줄(문장) · 오도미터(count 가 있는 hero 줄) · 칩('tag') · 스탬프('stamp') · 비교 목록('ring') · 순위 목록 · 진행 막대 · 요약 카드.
// 캔버스 밖의 것은 하나뿐이다: 이야기가 끝났을 때 문장 아래에 놓는 단추 줄(slide.actions). 진짜 단추(DOM)이고 영상에는 없다.
// 약속 (SPEC A.8):
//   · 자막 상자를 engine.labels.addBlocker 로 알려 장면 라벨이 자막 밑에 놓이지 않게 한다: 'captions'(문장), 'captions:exhibit'(그림).
//   · 좁은 화면에서는 장면 라벨을 꼭 필요한 것만 남긴다: engine.labels.filter = storyLabel.
//   · 프레임마다 문자열·객체·클로저를 만들지 않는다: 배치는 (슬라이드, 화면 크기, 안전 영역)마다 한 번 계산해 슬라이드에 묶어 둔다.
//   · 움직임 줄이기: 오도미터·스탬프·칩·막대는 다 된 모습으로 바로 나온다(줄의 페이드는 디렉터가 준다).
import { FONT_STACK } from '../fonts.js';
import { keepTogether, unitAfterNumber } from '../util/wordbreak.js';
import { THEME } from '../util/color.js';
import { clamp, smoothstep } from '../util/ease.js';
import { el } from '../util/dom.js';
import { buildStamps, drawStamp } from '../passport/stamps.js';
import { CARD_SIZES, shareCard } from '../ui/share.js';
import { makePath } from '../web/meta.js';
import { digitCells, digitGlyphs, rollAt, wheelDigit } from './countup.js';

// 글자 크기는 hero 크기(u)에 대한 비율이다. min · max 는 CSS 픽셀.
export const CAPTION_STYLES = {
  context: { scale: 0.34, weight: 500, color: '#aab4c4', min: 14, max: 28, leading: 1.32, gap: 0.14 },
  hero: { scale: 1, weight: 700, color: '#ffffff', min: 20, max: 92, leading: 1.12, gap: 0.1 },
  note: { scale: 0.29, weight: 400, color: '#9aa5b6', min: 13, max: 24, leading: 1.36, gap: 0.16 },
  gold: { scale: 0.34, weight: 700, color: THEME.gold, min: 14, max: 28, leading: 1.32, gap: 0.14 },
};
const TONES = { line: THEME.line, gold: THEME.gold, violet: '#b8adff', muted: '#9aa5b6' };
const HERO_SCALES = [1, 0.86, 0.74, 0.64, 0.55, 0.47, 0.4, 0.34];
const BLOCK_PAD = 10;   // 자막 상자 둘레의 여유 (CSS 픽셀)
const IGNITE = 0.7;     // 스탬프가 찍히는 데 걸리는 시간(초)
const LOW_STAGE = 320;  // 이보다 낮은 무대(CSS 픽셀)에는 문장만 놓는다 (그림과 칩은 뺀다)
const WHOLE_WAIT = 1.8; // 세로 화면의 요약: 문장을 먼저 보여 주고 이만큼 뒤에 카드가 무대를 덮는다
const LIST_ROWS = 6;    // 목록에 놓는 줄 수의 한도
const PANEL = 'rgba(8,11,18,0.66)', PANEL_EDGE = 'rgba(255,255,255,0.1)', NAME = '#e6edf5', AMOUNT = '#a9b5c6', DATE = '#a5e9ff';

// ── 줄바꿈 ────────────────────────────────────────────────────────────────────────────────────────
const NO_SPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u; // 띄어 쓰지 않는 글자
const OPENER = /^[([{（「『《〈【“‘¿¡]+$/u;
const BREAK_AFTER = /[-‐/]$/u; // 긴 이름(모델 이름)은 붙임표·빗금 뒤에서 끊을 수 있다
const LETTER = /[\p{L}\p{N}]/u;
const SPACE = /^[^\S\u00a0\u202f]+$/u; // 끊을 수 있는 빈칸 (줄바꿈 없는 빈칸은 글자처럼 앞뒤를 붙들어 둔다)
const RTL_TEXT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const segmenters = new Map();
function segmenter(locale, granularity) {
  const key = `${locale}|${granularity}`;
  if (!segmenters.has(key)) {
    let seg = null;
    try { seg = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(locale, { granularity }) : null; } catch { seg = null; }
    segmenters.set(key, seg);
  }
  return segmenters.get(key);
}

// 글을 끊을 수 없는 덩이들로 나눈다(Intl.Segmenter). 덩이 사이에서만 줄을 바꾼다.
//   띄어 쓰는 글(한국어·영어·아랍어 …)은 빈칸에서만, 띄어 쓰지 않는 글(중국어·일본어·태국어 …)은 낱말 사이에서 끊는다.
//   닫는 문장부호·단위 기호는 앞 덩이에, 여는 괄호는 뒤 덩이에 붙는다.
const CLAUSE_END = /[、。，；！？]$/;
export function breakAtoms(text, locale = 'en') {
  const seg = segmenter(locale, 'word');
  if (!seg) return text.split(/(?<=\s)(?=\S)/u);
  const out = [];
  let cur = '', prev = '', prevWord = false;
  for (const s of seg.segment(text)) {
    const piece = s.segment, word = Boolean(s.isWordLike);
    if (SPACE.test(piece)) {
      if (cur) { out.push(cur + piece); cur = ''; } else if (out.length) out[out.length - 1] += piece;
      prev = ''; prevWord = false;
      continue;
    }
    if (cur) {
      const cjk = prevWord && (NO_SPACE.test(prev) || (word && NO_SPACE.test(piece))) && !OPENER.test(prev);
      const clause = CLAUSE_END.test(prev) && (word || OPENER.test(piece)); // 、。，； 뒤는 가장 자연스러운 쉴 자리다
      const split = clause || (cjk && (word || OPENER.test(piece))) || (word && piece.length > 1 && cur.length >= 6 && BREAK_AFTER.test(prev));
      if (split && !keepTogether(cur, prev, piece, locale)) { out.push(cur); cur = piece; } else cur += piece;
    } else cur = out.length && unitAfterNumber(out[out.length - 1], piece) ? out.pop() + piece : piece;
    prev = piece; prevWord = word;
  }
  if (cur) out.push(cur);
  // 문장부호만 있는 덩이(· – × …)는 줄 머리에 오지 않게 앞 덩이에 붙이고, 여는 괄호만 있는 덩이는 뒤 덩이에 붙인다.
  const merged = [];
  let lead = '';
  for (const atom of out) {
    const body = atom.trim();
    if (OPENER.test(body)) { lead += atom; continue; }
    if (merged.length && !lead && !LETTER.test(body)) { merged[merged.length - 1] += atom; continue; }
    merged.push(lead + atom); lead = '';
  }
  if (lead) { if (merged.length) merged[merged.length - 1] += lead; else merged.push(lead); }
  return merged;
}

// 줄이 바뀌는 자리에 걸린 가운뎃점은 뺀다: 줄바꿈이 이미 둘을 나눈다 ("2.77B tokens · / 17,200 miles")
const hangingDots = (rows) => rows.map((row, i) => (i < rows.length - 1 ? row.replace(/\s*[·・]\s*$/u, '') : row));

// 폭을 넘는 덩이 하나를 글자(자소 묶음) 단위로 자를 자리
function splitPoint(ctx, text, maxWidth, locale) {
  const seg = segmenter(locale, 'grapheme');
  let end = 0;
  for (const g of seg ? seg.segment(text) : Array.from(text, (segment, index) => ({ segment, index }))) {
    const next = (seg ? g.index : end) + g.segment.length;
    if (end > 0 && ctx.measureText(text.slice(0, next)).width > maxWidth) break;
    end = next;
  }
  return end;
}
function fillRows(ctx, list, maxWidth, locale) {
  const rows = [];
  let cur = '';
  for (const atom of list) {
    if (cur && ctx.measureText((cur + atom).trimEnd()).width > maxWidth) { rows.push(cur.trimEnd()); cur = atom; } else cur += atom;
    while (ctx.measureText(cur.trimEnd()).width > maxWidth) {
      const cut = splitPoint(ctx, cur, maxWidth, locale);
      if (cut <= 0 || cut >= cur.length) break;
      rows.push(cur.slice(0, cut)); cur = cur.slice(cut);
    }
  }
  if (cur.trim()) rows.push(cur.trimEnd());
  return rows;
}

const wrapCache = new Map();
// 지금 ctx.font 로 maxWidth 안에 들어가게 줄을 나눈다 → 줄 목록. 결과는 캐시한다.
export function wrapText(ctx, text, maxWidth, locale = 'en') {
  const key = `${ctx.font}|${Math.round(maxWidth)}|${locale}|${text}`;
  const hit = wrapCache.get(key);
  if (hit) return hit;
  const rows = fillRows(ctx, breakAtoms(text, locale), maxWidth, locale);
  if (wrapCache.size > 400) wrapCache.clear();
  wrapCache.set(key, rows);
  return rows;
}
// 같은 줄 수를 지키는 가장 좁은 폭으로 다시 나눈다: 마지막 줄에 낱말 하나만 남지 않게.
const dotPair = (text) => { const m = text.match(/^([^·・]+?)\s*[·・]\s*([^·・]+)$/u); return m ? [m[1], m[2]] : null; }; // [점 앞, 점 뒤]: 줄이 바뀌면 점은 필요 없다
export function balanceText(ctx, text, maxWidth, locale = 'en') {
  const rows = wrapText(ctx, text, maxWidth, locale);
  if (rows.length < 2 || rows.length > 3) return rows;
  const pair = dotPair(text); // "2.8B tokens · 17,200 mi" 는 가운뎃점에서 나눈다: 숫자와 그 이름이 갈라지지 않는다
  if (pair && ctx.measureText(pair[0]).width <= maxWidth && ctx.measureText(pair[1]).width <= maxWidth) return pair;
  const list = breakAtoms(text, locale);
  let best = rows, lo = maxWidth / rows.length, hi = maxWidth;
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2, tried = fillRows(ctx, list, mid, locale);
    if (tried.length <= rows.length) { best = tried; hi = mid; } else lo = mid;
  }
  return best;
}
// 한 줄에 넣어야 하는 글(목록의 이름)이 넘치면 끝을 줄임표로 바꾼다.
export function fitText(ctx, text, maxWidth, locale = 'en') {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const seg = segmenter(locale, 'grapheme');
  const parts = seg ? Array.from(seg.segment(text), (g) => g.segment) : Array.from(text);
  let lo = 0, hi = parts.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(`${parts.slice(0, mid).join('').trimEnd()}…`).width <= maxWidth) lo = mid; else hi = mid - 1; }
  return `${parts.slice(0, lo).join('').trimEnd()}…`;
}
// 두 줄까지만 쓰는 글: 넘치면 둘째 줄 끝을 줄임표로 바꾼다. 줄은 원문의 앞부분이므로 나머지는 원문에서 잘라 낸다(빈칸을 잃지 않게).
export function twoRows(ctx, text, maxWidth, locale = 'en') {
  const rows = balanceText(ctx, text, maxWidth, locale);
  if (rows.length <= 2) return rows;
  const first = wrapText(ctx, text, maxWidth, locale)[0];
  return [first, fitText(ctx, text.slice(first.length).trimStart(), maxWidth, locale)];
}

// 글꼴 문자열은 (굵기, 크기)마다 한 번만 만든다.
const fontCache = new Map();
let fontCacheFor = '';
function fontFor(weight, size) {
  if (fontCacheFor !== FONT_STACK) { fontCacheFor = FONT_STACK; fontCache.clear(); } // 언어가 바뀌었다
  const key = weight * 100000 + Math.round(size * 100);
  let font = fontCache.get(key);
  if (!font) { if (fontCache.size > 300) fontCache.clear(); font = `${weight} ${Math.round(size * 100) / 100}px ${FONT_STACK}`; fontCache.set(key, font); }
  return font;
}
// 글의 방향: RTL 화면에서도 첫 글자가 라틴 문자인 글(번역이 아직 없는 문장, 모델 이름)은 왼쪽에서 오른쪽으로 쓴다. 놓는 자리(맞춤)는 화면 방향을 따른다.
const FIRST_LETTER = /\p{L}/u;
function dirOf(text, rtl) {
  if (!rtl) return 'ltr';
  const first = FIRST_LETTER.exec(text);
  return first && RTL_TEXT.test(first[0]) ? 'rtl' : 'ltr';
}

export function createCaptions(app) {
  const NO_SAFE = { top: 0, right: 0, bottom: 0, left: 0 };
  const layouts = new WeakMap(); // 슬라이드 → 배치
  const painted = new WeakMap(); // 요약 카드 캔버스 → 그림이 들어 있는가
  const stampOpts = { x: 0, y: 0, size: 0, ignite: 1 };
  let stamps = null, stampsFor = null, probe = null;
  let actions = null; // 단추 줄: { row, w, h(CSS 픽셀), shown, step, lay }

  // ── 요약 카드: ui/share.js 가 그린다. 던지거나 빈 캔버스를 주면 쓰지 않는다(요약 목록으로 대신한다).
  //   shareCard 는 자료·언어·단위·순위가 그대로면 같은 캔버스를 돌려준다: 배치를 다시 잡아도 카드를 다시 그리지 않는다.
  function cardOf(size) {
    let made = null;
    try { made = shareCard(app, { size }); } catch { return null; }
    if (!(made?.width > 0 && made.height > 0) || typeof document === 'undefined') return null;
    if (!painted.has(made)) {
      let ink = false;
      try {
        probe ??= document.createElement('canvas');
        probe.width = 16; probe.height = 20;
        const c = probe.getContext('2d', { willReadFrequently: true });
        c.clearRect(0, 0, 16, 20); c.drawImage(made, 0, 0, 16, 20);
        const data = c.getImageData(0, 0, 16, 20).data;
        for (let i = 3; i < data.length && !ink; i += 4) ink = data[i] > 8;
      } catch { ink = false; }
      painted.set(made, ink);
    }
    return painted.get(made) ? made : null;
  }
  // 카드를 놓는 방법. 세로 화면에서는 문장이 물러난 뒤 카드가 무대를 다 쓴다(영상의 끝과 같다). 카드의 비율은 글자가 더 크게 나오는 쪽을 고른다.
  // 영상(고정 크기)에는 따로 끝 장면이 있으므로 문장 옆의 자리에 작게 놓는다.
  function cardPlan(slide, W, H, dpr, safe, tall) {
    const size = slide.exhibit.size ?? '4:5';
    if (!tall || app.engine?.fixedSize) return { size, whole: null };
    const row = slide.actions && actions ? (Math.max(actions.h, 40) + 12) * dpr : 0;
    const x = 8 * dpr, y = (safe.top + 6) * dpr, w = W - x * 2, h = H - y - (safe.bottom + 6) * dpr - row;
    const scale = (id) => Math.min(w / CARD_SIZES[id].w, h / CARD_SIZES[id].h);
    const best = scale('9:16') >= scale('4:5') * 0.94 ? '9:16' : '4:5', k = Math.max(0.05, scale(best));
    return { size: best, whole: { x: (W - CARD_SIZES[best].w * k) / 2, y: y + Math.max(0, h - CARD_SIZES[best].h * k) / 2, w: CARD_SIZES[best].w * k, h: CARD_SIZES[best].h * k } };
  }
  const isTall = (w, h) => w / h < 1.2;
  // 요약 장에 들어설 때 한꺼번에 그리느라 멈칫하지 않게, 조금 앞 슬라이드에서 카드를 미리 그려 둔다.
  function prepareCard() {
    const slide = app.director?.timeline.slides.at(-1), overlay = app.engine?.overlay;
    if (slide?.exhibit?.type !== 'card' || !overlay?.ctx) return;
    cardOf(cardPlan(slide, overlay.width, overlay.height, overlay.dpr, app.engine.labels.safe, isTall(overlay.width, overlay.height)).size);
  }

  // ── 배치 계산 (슬라이드·화면이 바뀔 때만) ─────────────────────────────────────────────────────────
  function layoutOf(slide, overlay) {
    const safe = app.engine?.labels?.safe ?? NO_SAFE;
    const W = overlay.width, H = overlay.height, dpr = overlay.dpr;
    const lay = layouts.get(slide);
    if (lay && lay.W === W && lay.H === H && lay.dpr === dpr && lay.st === safe.top && lay.sr === safe.right && lay.sb === safe.bottom && lay.sl === safe.left) return lay;
    const made = build(slide, overlay, safe);
    layouts.set(slide, made);
    return made;
  }

  function build(slide, overlay, safe) {
    const ctx = overlay.ctx, W = overlay.width, H = overlay.height, dpr = overlay.dpr;
    const cw = W / dpr, ch = H / dpr;
    const tall = isTall(cw, ch), rtl = app.lang.dir === 'rtl', locale = app.lang.intl ?? app.lang.code;
    // hero 글자 크기(u). 그 밖의 크기는 u 에 대한 비율이고, CSS 픽셀로 적은 한도는 화면이 클수록 함께 커진다(s):
    //   세로는 폭 390, 가로는 높이 900 의 화면을 기준으로 잡았다. 1080×1920 영상에서도 전화기에서 보는 것과 같은 비율이 된다.
    const base = tall ? clamp(Math.min(cw * 0.085, ch * 0.08), 28, 400) : clamp(ch * 0.074, 30, 400);
    const s = Math.max(1, base / (tall ? 33 : 66.6)), q = dpr * s, u = base * dpr;
    const padL = Math.max(cw * 0.06, safe.left + 14) * dpr, padR = Math.max(cw * 0.06, safe.right + 14) * dpr;
    const bottom = H - Math.max(ch * (tall ? 0.12 : 0.08), safe.bottom + 14) * dpr;
    const topEdge = (safe.top + (tall ? 30 : 18)) * dpr;
    const sizeOf = (style, k = 1) => clamp(u * style.scale * k, style.min * q, style.max * q);

    // 그림의 종류를 정한다: 카드는 그릴 수 있을 때만, 아니면 대신할 목록.
    // 무대가 아주 낮으면(브라우저 확대 300% 이상) 그림과 칩을 빼고, 그래도 위쪽 막대에 닿으면 큰 문장 하나만 남긴다(bare): 나머지는 낭독기 문장에 있다.
    const low = ch < LOW_STAGE && !app.engine?.fixedSize;
    let def = low ? null : slide.exhibit ?? null, card = null, whole = null;
    if (def?.type === 'card') { const plan = cardPlan(slide, W, H, dpr, safe, tall); card = cardOf(plan.size); whole = card && plan.whole; if (!card) def = def.fallback ? { ...def.fallback, at: def.at } : null; }
    const align = tall || slide.align === 'center' ? 'center' : 'start';
    const maxW = tall ? W - padL - padR : align === 'center' ? Math.min(W * 0.72, W - padL - padR) : W * (def ? 0.44 : 0.56);
    const maxH = H * (tall ? 0.25 : 0.4);
    const anchor = align === 'center' ? (tall ? (padL + W - padR) / 2 : W / 2) : rtl ? W - padR : padL;
    const textAlign = align === 'center' ? 'center' : rtl ? 'right' : 'left';

    // 칩
    const tagSize = clamp(u * 0.25, 12 * q, 19 * q), tagFont = fontFor(600, tagSize), tagH = tagSize * 1.9, tagGap = tagSize * 0.6;
    const tags = [];
    ctx.font = tagFont;
    for (const e of slide.events) if (!low && e.type === 'tag' && e.data?.text) tags.push({ at: e.at, text: e.data.text, color: TONES[e.data.tone] ?? TONES.line, w: ctx.measureText(e.data.text).width + tagSize * 1.5, dir: dirOf(e.data.text, rtl), x: 0 });
    let tagsW = 0;
    for (const tag of tags) { tag.x = tagsW; tagsW += tag.w + tagGap; }
    tagsW = Math.max(0, tagsW - tagGap);

    // 줄: hero 는 두 줄 안에 들어올 때까지, 그리고 덩어리가 높이 한도를 넘지 않을 때까지 줄인다.
    //   조금만 줄여 한 줄이 되면(0.74 배까지) 한 줄을 고르고, 안 되면 0.86 배부터 두 줄로 놓는다.
    const glyphs = digitGlyphs(app.fmt.full);
    const heroStyle = CAPTION_STYLES.hero;
    const oneRow = (k) => slide.lines.every((src) => { if (src.style !== 'hero' || src.count) return true; ctx.font = fontFor(heroStyle.weight, sizeOf(heroStyle, k)); return wrapText(ctx, src.text, maxW, locale).length <= 1; });
    const single = [0, 1, 2].find((i) => oneRow(HERO_SCALES[i]));
    let lines = [], height = 0, width = 0, tagsY = 0, actY = 0, by = 0;
    for (let bare = false; ; bare = true) {
    for (let attempt = single ?? 1; attempt < HERO_SCALES.length; attempt++) {
      const k = HERO_SCALES[attempt], lastTry = attempt === HERO_SCALES.length - 1;
      lines = []; height = 0; width = 0;
      let fits = true;
      for (let i = 0; i < slide.lines.length; i++) {
        const src = slide.lines[i], style = CAPTION_STYLES[src.style] ?? CAPTION_STYLES.note, hero = src.style === 'hero';
        let size = sizeOf(style, hero ? k : 1), font = fontFor(style.weight, size);
        if (bare && !hero) { lines.push({ rows: [], y: height, rowH: 0 }); continue; }
        const line = { size, font, color: style.color, rows: null, widths: null, y: 0, rowH: 0, dir: dirOf(src.text, rtl), count: null };
        ctx.font = font;
        if (src.count) {
          // 오도미터: 자릿수 칸은 모두 같은 폭(가장 넓은 숫자), 구분 기호는 제 폭. 숫자는 언제나 왼쪽에서 오른쪽으로 놓는다.
          const { cells, digits } = digitCells(src.text, glyphs);
          const measure = () => { let digitW = 0; for (const g of glyphs) digitW = Math.max(digitW, ctx.measureText(g).width); const w = cells.map((c) => (c.digit >= 0 ? digitW : ctx.measureText(c.ch).width)); return { w, total: w.reduce((a, b) => a + b, 0) }; };
          let m = measure();
          if (m.total > maxW) { size *= (maxW / m.total) * 0.995; font = fontFor(style.weight, size); ctx.font = font; m = measure(); line.size = size; line.font = font; }
          const x = []; let at = 0;
          for (const w of m.w) { x.push(at); at += w; }
          line.count = { cells, digits, glyphs, x, w: m.w, width: m.total, at: src.at ?? 0, duration: src.count.duration, band: undefined };
          line.rows = [src.text]; line.widths = [m.total];
        } else {
          line.rows = hangingDots(hero ? balanceText(ctx, src.text, maxW, locale) : balanceText(ctx, src.text, maxW, locale).slice(0, 3));
          if (hero && line.rows.length > 2 && !lastTry) { fits = false; break; }
          if (hero && line.rows.length === 2 && dotPair(src.text) && /[·・]/.test(line.rows[1]) && attempt < 5) { fits = false; break; } // 조금 더 줄이면 가운뎃점에서 나눌 수 있다
          if (hero && line.rows.length > 2) line.rows = twoRows(ctx, src.text, maxW, locale); // 끝내 안 들어가는 이름: 두 줄에서 줄임표
          line.widths = line.rows.map((row) => ctx.measureText(row).width);
        }
        line.rowH = line.size * style.leading;
        if (src.swap && lines.length) { // 앞 줄이 사라진 자리에 나오는 줄: 둘 중 큰 쪽의 높이를 비워 두고 아래를 맞춘다
          const before = lines[i - 1], own = line.rowH * line.rows.length, old = before.rowH * before.rows.length;
          height = before.y + Math.max(own, old);
          line.y = height - own; before.y = height - old;
        } else {
          if (height > 0) height += u * style.gap;
          line.y = height;
          height += line.rowH * line.rows.length;
        }
        for (const w of line.widths) width = Math.max(width, w);
        lines.push(line);
      }
      if (!fits) continue;
      if (tags.length) { height += u * 0.24; }
      if (height + (tags.length ? tagH : 0) <= maxH || lastTry) break;
    }
    tagsY = height; // 덩어리 꼭대기에서 칩 줄까지
    if (tags.length) height += tagH;
    width = Math.max(width, tagsW);
    // 단추 줄(DOM)의 자리를 문장 아래에 비워 둔다. 내보내기(고정 크기)에는 단추가 없다.
    actY = 0;
    if (slide.actions && actions?.h > 0 && !whole && !app.engine?.fixedSize) { height += u * 0.3; actY = height; height += actions.h * dpr; width = Math.max(width, Math.min(maxW, actions.w * dpr)); }
    by = bottom - height;
    if (!low || bare || by >= safe.top * dpr) break;
    }
    const bx = textAlign === 'center' ? anchor - width / 2 : textAlign === 'right' ? anchor - width : anchor;

    // 그림
    let ex = null;
    if (def) {
      const at = def.at ?? 0.6;
      const ew = tall ? Math.min(W - padL - padR, 440 * q) : clamp(W * 0.27, 250 * q, 400 * q);
      const pad = clamp(u * 0.2, 10 * q, 16 * q);
      const titleSize = clamp(u * 0.2, 11 * q, 14 * q), rowSize = clamp(u * 0.25, 12.5 * q, 17 * q);
      const inner = ew - pad * 2;
      const place = (w, h) => ({ x: tall ? (padL + W - padR) / 2 - w / 2 : rtl ? padL : W - padR - w, y: tall ? topEdge : bottom - h, w, h });
      if (def.type === 'card') {
        // 가로: 문장 옆의 빈자리를 높이까지 다 쓴다. 문장의 칸과는 겹치지 않는다.
        const ratio = card.width / card.height;
        const room = tall ? by - 18 * q - topEdge : bottom - topEdge;
        const h = Math.max(40 * q, Math.min(room, (tall ? W - padL - padR : W - padL - padR - maxW - 24 * q) / ratio)), w = h * ratio;
        ex = whole ? { type: 'card', at: at + WHOLE_WAIT, panel: false, card, whole: true, ...whole } : { type: 'card', at, panel: false, card, x: tall ? (padL + W - padR) / 2 - w / 2 : rtl ? padL : W - padR - w, y: tall ? topEdge + Math.max(0, room - h) / 2 : bottom - h, w, h };
      } else if (def.type === 'list' || def.type === 'rings') {
        const rings = def.type === 'rings';
        const every = rings ? slide.events.filter((e) => e.type === 'ring').map((e) => ({ ...e.data, at: e.at })) : def.rows;
        const source = every.length > LIST_ROWS ? every.slice(0, LIST_ROWS) : every;
        // 세로 화면이 낮으면(작은 전화기) 줄 사이를 좁혀 그림이 화면 가운데까지 내려오지 않게 한다.
        const count = source.length, titleH = titleSize * 2.1, mark = rings ? rowSize * 1.25 : 0;
        const nameFont = fontFor(500, rowSize), valueFont = fontFor(600, rowSize);
        // 폭은 내용에 맞춘다(너무 좁거나 넓지 않게). 그래도 넘치는 이름은 줄임표로 줄인다.
        const widest = tall ? W - padL - padR : W * 0.36, between = rowSize * 1.4;
        let need = 0;
        for (const r of source) {
          ctx.font = valueFont; const vw = ctx.measureText(String(r.value ?? '')).width;
          ctx.font = nameFont; need = Math.max(need, mark + ctx.measureText(String(r.name ?? '')).width + between + vw, r.amount ? mark + ctx.measureText(r.amount).width : 0);
        }
        ctx.font = fontFor(600, titleSize); need = Math.max(need, ctx.measureText(def.title ?? '').width);
        if (def.note) need = Math.max(need, 300 * q);
        const lw = clamp(need + pad * 2 + 2 * q, Math.min(widest, 230 * q), Math.min(widest, 480 * q)), room = lw - pad * 2; // + 2: 더하고 빼는 사이의 오차로 이름이 잘리지 않게
        // 고리의 이름은 "누구의, 언제의, 어떤 값인가"까지가 한 문장이다: 한 줄에 안 들어가면 두 줄로 놓는다. 그 밖의 목록은 줄임표로 줄인다.
        //   그림이 화면 가운데(주인공)까지 닿지 않는 만큼만 쓴다: 세로는 위에서 42%, 가로는 아래 절반. 모자라면 줄 사이 → note → 이름 순서로 양보한다.
        const more = rowSize * 1.22, high = (tall ? H * 0.42 - topEdge : bottom - H * 0.5) - pad * 1.5 - titleH;
        const fitted = source.map((r) => {
          ctx.font = valueFont;
          const value = fitText(ctx, String(r.value ?? ''), room * 0.6, locale), nameW = room - mark - ctx.measureText(value).width - between;
          ctx.font = nameFont;
          const text = String(r.name ?? '');
          return { value, text, nameW, two: rings && ctx.measureText(text).width > nameW };
        });
        const subs = source.filter((r) => r.amount).length * more; // 고리 줄의 둘째 글: 그 고리의 토큰 수
        const seconds = fitted.filter((f) => f.two).length * more + subs;
        // 목록 아래의 작은 글(note). 낮은 세로 화면에서 줄들을 다 놓고 자리가 남지 않으면 뺀다 (낭독기 문장에는 언제나 있다).
        const noteFont = fontFor(400, titleSize), noteLine = titleSize * 1.36;
        ctx.font = noteFont;
        let notes = def.note ? balanceText(ctx, def.note, room, locale).slice(0, 4) : [];
        let given = 0; // 낮은 가로 화면(눕힌 전화기)에서 note 가 이름에 내준 높이: 상자는 note 가 있을 때보다 커지지 않는다
        if ((tall || seconds) && notes.length && high - count * rowSize * 1.55 - seconds < notes.length * noteLine + pad * 0.5) {
          if (!tall) given = notes.length * noteLine + pad * 0.5;
          notes = [];
        }
        const noteH = notes.length ? notes.length * noteLine + pad * 0.5 : 0;
        const least = rowSize * (subs ? 1.35 : 1.55); // 둘째 글이 있는 줄은 그만큼 숨 쉴 자리가 이미 있다
        const rowH = tall || seconds ? clamp((high - noteH - seconds) / Math.max(1, count), least, rowSize * 1.95) : rowSize * 1.95;
        let listH = 0, spare = Math.max(high - count * rowH - noteH - subs, given) + 0.01; // + 0.01: 꼭 맞을 때 더하고 빼는 사이의 오차
        ctx.font = nameFont;
        const rows = source.map((r, i) => {
          const { value, text, nameW, two } = fitted[i];
          const names = two && spare >= more ? twoRows(ctx, text, nameW, locale) : null;
          const name = names ? names[0] ?? '' : fitText(ctx, text, nameW, locale), name2 = names?.[1] ?? '';
          if (name2) spare -= more;
          const amount = r.amount ? fitText(ctx, String(r.amount), room - mark, locale) : '';
          const y = listH, h = rowH + (name2 ? more : 0) + (amount ? more : 0);
          listH += h;
          return { name, name2, amount, amountDir: dirOf(amount, rtl), value, y, h, nameDir: dirOf(text, rtl), valueDir: dirOf(value, rtl), share: Number.isFinite(r.share) ? clamp(r.share) : null,
            color: r.color ?? TONES[r.tone] ?? TONES.line, valueColor: rings ? TONES[r.tone] ?? TONES.violet : NAME, tone: r.tone ?? null,
            at: rings ? r.at : at + 0.15 + i * 0.09, dim: rings && !r.lit };
        });
        ex = { type: 'list', at, panel: true, rings, title: def.title ?? '', titleFont: fontFor(600, titleSize), titleSize, titleH, titleDir: dirOf(def.title ?? '', rtl), rows, rowH, more, rowSize, mark, nameFont, valueFont, pad, notes, noteFont, noteLine, noteY: pad + titleH + listH + pad * 0.5, noteDir: dirOf(def.note ?? '', rtl), ...place(lw, pad + titleH + listH + noteH + pad * 0.5) };
      } else if (def.type === 'gauge') {
        const nameSize = clamp(u * 0.3, 14 * q, 21 * q), nameFont = fontFor(600, nameSize), noteFont = fontFor(400, rowSize);
        ctx.font = nameFont;
        const nameRows = balanceText(ctx, def.name ?? '', inner, locale).slice(0, 2);
        ctx.font = noteFont;
        const noteRows = balanceText(ctx, def.note ?? '', inner, locale).slice(0, 2);
        const titleH = titleSize * 2.1, nameH = nameSize * 1.25, noteH = rowSize * 1.4, barH = 6 * q, gap = rowSize * 0.85;
        ex = { type: 'gauge', at, panel: true, title: def.title ?? '', titleFont: fontFor(600, titleSize), titleSize, titleH, titleDir: dirOf(def.title ?? '', rtl), nameRows, nameFont, nameSize, nameH, nameDir: dirOf(def.name ?? '', rtl),
          noteRows, noteFont, noteH, noteDir: dirOf(def.note ?? '', rtl), barH, gap, pad, progress: clamp(def.progress ?? 0),
          ...place(ew, pad + titleH + nameRows.length * nameH + gap + barH + gap * 0.9 + noteRows.length * noteH + pad * 0.7) };
      } else if (def.type === 'stamps') {
        if (stampsFor !== app.journey) { stampsFor = app.journey; stamps = buildStamps(app.journey); }
        const big = clamp(u * 1.35, 56 * q, 112 * q), mini = clamp(u * 0.36, 16 * q, 24 * q), gap = 14 * q;
        const nameSize = clamp(u * 0.3, 14 * q, 21 * q), dateSize = clamp(u * 0.24, 12 * q, 16 * q), nameFont = fontFor(600, nameSize), dateFont = fontFor(400, dateSize);
        const col = ew - big - gap;
        const items = slide.events.filter((e) => e.type === 'stamp').sort((a, b) => a.at - b.at).map((e) => {
          ctx.font = nameFont;
          const rows = balanceText(ctx, e.data?.name ?? '', col, locale).slice(0, 2), date = e.data?.date ?? '';
          let tw = 0;
          for (const row of rows) tw = Math.max(tw, ctx.measureText(row).width);
          ctx.font = dateFont;
          const dates = date ? balanceText(ctx, date, col, locale).slice(0, 2) : []; // 긴 문구("Atteint au plus tard le …")가 칸을 넘어 레일로 뻗지 않게
          for (const row of dates) tw = Math.max(tw, ctx.measureText(row).width);
          return { at: e.at, stamp: stamps.find((s) => s.id === e.id) ?? null, rows, dir: dirOf(e.data?.name ?? '', rtl), dates, dateDir: dirOf(date, rtl), w: big + gap + Math.min(col, tw) };
        });
        if (items.length) ex = { type: 'stamps', at, panel: false, items, big, mini, gap, nameFont, nameSize, dateFont, dateSize, spread: tall ? 0.5 : 1, trail: Math.max(1, Math.min(8, Math.floor((ew + mini * 0.3) / (mini * 1.3)))), ...place(ew, big + mini + 12 * q) };
      }
    }

    // 글자 뒤의 옅은 어둠 (자리가 바뀔 때만 다시 만든다)
    const scrimY = Math.min(by, ex && !tall ? ex.y : by) - 80 * q;
    const scrim = ctx.createLinearGradient(0, scrimY, 0, H);
    scrim.addColorStop(0, 'rgba(3,5,10,0)'); scrim.addColorStop(0.45, 'rgba(3,5,10,0.5)'); scrim.addColorStop(1, 'rgba(3,5,10,0.74)');
    let top = null, topH = 0;
    if (ex && tall && ex.type !== 'card') {
      topH = ex.y + ex.h + 60 * q;
      top = ctx.createLinearGradient(0, 0, 0, topH);
      top.addColorStop(0, 'rgba(3,5,10,0.7)'); top.addColorStop(0.6, 'rgba(3,5,10,0.42)'); top.addColorStop(1, 'rgba(3,5,10,0)');
    }
    return { W, H, dpr, q, st: safe.top, sr: safe.right, sb: safe.bottom, sl: safe.left, tall, rtl, u, anchor, textAlign, lines, tags, tagFont, tagSize, tagH, tagsY, tagsW,
      bx, by, bw: width, bh: height, actY: whole ? whole.y + whole.h + 10 * dpr : by + actY, actAt: whole ? ex.at : 0, ex, scrim, scrimY, top, topH };
  }

  // ── 프레임마다 ─────────────────────────────────────────────────────────────────────────────────────
  // 슬라이드가 끝날 때 함께 사라지는 정도(디렉터의 줄과 같은 식). 마지막 슬라이드는 남는다.
  function fadeOut(story) {
    const count = app.director?.timeline?.slides.length ?? 0;
    if (story.index === count - 1) return 1;
    const d = story.slide.duration;
    return story.local <= d - 0.45 ? 1 : 1 - smoothstep(d - 0.45, d - 0.05, story.local);
  }
  // (다 나타난 뒤에는 계산을 건너뛴다: 프레임마다 새로 잡는 것을 줄인다. 아래의 age 비교들도 같은 까닭이다.)
  function exhibitAlpha(lay, story) {
    const ex = lay.ex;
    if (!ex || story.local <= ex.at) return 0;
    return story.local >= ex.at + 0.5 ? fadeOut(story) : smoothstep(ex.at, ex.at + 0.5, story.local) * fadeOut(story);
  }
  function textAlpha(story) {
    let a = 0;
    for (let i = 0; i < story.lines.length; i++) if (story.lines[i].alpha > a) a = story.lines[i].alpha;
    return a;
  }

  // 라벨이 피해야 할 상자 (기기 픽셀). 줄이 하나라도 보이면 덩어리 전체를 막는다: 줄이 하나씩 나타날 때 라벨이 깜박이지 않게.
  function blocker(frame, overlay, box) {
    const story = frame.story;
    if (!story?.slide || !overlay.ctx || !story.lines.length) return false;
    if (textAlpha(story) <= 0.05) return false;
    const lay = layoutOf(story.slide, overlay), pad = BLOCK_PAD * overlay.dpr;
    box.x = lay.bx - pad; box.y = lay.by - pad; box.w = lay.bw + pad * 2; box.h = lay.bh + pad * 2;
    return true;
  }
  function exhibitBlocker(frame, overlay, box) {
    const story = frame.story;
    if (!story?.slide || !overlay.ctx) return false;
    const lay = layoutOf(story.slide, overlay), ex = lay.ex;
    if (!ex || exhibitAlpha(lay, story) <= 0.05) return false;
    const pad = BLOCK_PAD * overlay.dpr;
    box.x = ex.x - pad; box.y = ex.y - pad; box.w = ex.w + pad * 2; box.h = ex.h + pad * 2;
    return true;
  }
  // 테두리(halo) 있는 글자
  function put(ctx, text, x, y, size, dpr) {
    ctx.lineWidth = Math.max(2.5 * dpr, size * 0.09);
    ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  }
  function panel(ctx, ex, dpr) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(ex.x, ex.y, ex.w, ex.h, 12 * dpr); else ctx.rect(ex.x, ex.y, ex.w, ex.h);
    ctx.fillStyle = PANEL; ctx.fill();
    ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = dpr; ctx.stroke();
  }

  // 오도미터: 자릿수마다 바퀴가 위로 구르다 왼쪽부터 멈춘다.
  // 구르는 동안에는 따로 둔 작은 캔버스에 그린 뒤 위아래를 부드럽게 지워(잘린 글자가 보이지 않게) 옮겨 붙인다. 캔버스는 줄마다 한 번 만든다.
  function bandFor(line, dpr) {
    const c = line.count;
    if (c.band !== undefined) return c.band;
    c.band = null;
    if (typeof document === 'undefined') return null;
    const padX = Math.ceil(8 * dpr), w = Math.ceil(c.width + padX * 2), h = Math.ceil(line.size * 1.3);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const b = canvas.getContext('2d');
    if (!b) return null;
    const mask = b.createLinearGradient(0, 0, 0, h);
    mask.addColorStop(0, 'rgba(0,0,0,0)'); mask.addColorStop(0.2, '#000'); mask.addColorStop(0.8, '#000'); mask.addColorStop(1, 'rgba(0,0,0,0)'); // 가운데(글자 높이)는 그대로, 위아래 끝은 사라진다
    c.band = { canvas, ctx: b, mask, w, h, padX };
    return c.band;
  }
  function drawCells(ctx, line, x0, cy, p, rolling, dpr) {
    const c = line.count, step = line.size * 1.08;
    for (let i = 0; i < c.cells.length; i++) {
      const cell = c.cells[i], cx = x0 + c.x[i] + c.w[i] / 2;
      const pos = rolling && cell.digit >= 0 ? rollAt(cell.digit, cell.index, c.digits, p) : cell.digit;
      if (!rolling || cell.digit < 0 || pos === cell.digit) { put(ctx, cell.ch, cx, cy, line.size, dpr); continue; }
      const f = pos - Math.floor(pos), d = wheelDigit(pos);
      put(ctx, c.glyphs[d], cx, cy - f * step, line.size, dpr);
      put(ctx, c.glyphs[(d + 1) % 10], cx, cy + (1 - f) * step, line.size, dpr);
    }
  }
  function drawCount(ctx, line, x0, cy, p, dpr) {
    const rolling = !app.reducedMotion && p < 1;
    ctx.direction = 'ltr'; ctx.textAlign = 'center';
    if (!rolling) { drawCells(ctx, line, x0, cy, 1, false, dpr); return; }
    const t = p > 0 ? p : 0, band = bandFor(line, dpr);
    if (!band) { // 캔버스를 따로 만들 수 없으면 잘라서 그린다
      ctx.save(); ctx.beginPath(); ctx.rect(x0 - 6 * dpr, cy - line.size * 0.6, line.count.width + 12 * dpr, line.size * 1.2); ctx.clip();
      drawCells(ctx, line, x0, cy, t, true, dpr);
      ctx.restore();
      return;
    }
    // 붙일 자리를 정수 픽셀에 맞춘다: 다 구른 뒤 바로 그리는 글자와 같은 자리에 온다.
    const b = band.ctx, bx = Math.round(x0 - band.padX), by = Math.round(cy - band.h / 2);
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, band.w, band.h);
    b.font = line.font; b.fillStyle = line.color; b.strokeStyle = THEME.halo; b.lineJoin = 'round'; b.textBaseline = 'middle'; b.textAlign = 'center'; b.direction = 'ltr';
    drawCells(b, line, x0 - bx, cy - by, t, true, dpr);
    b.globalCompositeOperation = 'destination-in'; b.fillStyle = band.mask; b.fillRect(0, 0, band.w, band.h);
    ctx.drawImage(band.canvas, bx, by);
  }

  function drawLines(ctx, lay, story, keep, dpr) {
    ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.strokeStyle = THEME.halo;
    for (let i = 0; i < lay.lines.length; i++) {
      const line = lay.lines[i], live = story.lines[i];
      if (!live || live.alpha * keep <= 0.01 || !line.rows.length) continue;
      ctx.globalAlpha = live.alpha * keep;
      ctx.font = line.font; ctx.fillStyle = line.color;
      const lift = live.rise * 12 * dpr;
      if (line.count) {
        const x0 = lay.textAlign === 'center' ? lay.anchor - line.count.width / 2 : lay.textAlign === 'right' ? lay.anchor - line.count.width : lay.anchor;
        drawCount(ctx, line, x0, lay.by + line.y + line.rowH / 2 + lift, (story.local - line.count.at) / line.count.duration, dpr);
        continue;
      }
      ctx.direction = line.dir; ctx.textAlign = lay.textAlign;
      for (let r = 0; r < line.rows.length; r++) put(ctx, line.rows[r], lay.anchor, lay.by + line.y + line.rowH * (r + 0.5) + lift, line.size, dpr);
    }
  }

  // 칩: 제 시각에 켜진다(잠깐 밝게 빛난 뒤 가라앉는다).
  function drawTags(ctx, lay, story, out, dpr) {
    if (!lay.tags.length) return;
    const y = lay.by + lay.tagsY, h = lay.tagH, rm = app.reducedMotion;
    const start = lay.textAlign === 'center' ? lay.anchor - lay.tagsW / 2 : lay.textAlign === 'right' ? lay.anchor - lay.tagsW : lay.anchor;
    ctx.font = lay.tagFont; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    for (let i = 0; i < lay.tags.length; i++) {
      const tag = lay.tags[i], age = story.local - tag.at;
      if (age < 0) continue;
      const glow = rm || age >= 0.6 ? 0 : 1 - age / 0.6, alpha = rm || age >= 0.16 ? out : (age / 0.16) * out;
      if (alpha <= 0.01) continue;
      const x = lay.rtl && lay.textAlign !== 'center' ? start + lay.tagsW - tag.x - tag.w : start + tag.x;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, tag.w, h, h / 2); else ctx.rect(x, y, tag.w, h);
      ctx.globalAlpha = alpha * 0.78; ctx.fillStyle = PANEL; ctx.fill();
      ctx.globalAlpha = alpha * (0.12 + 0.4 * glow); ctx.fillStyle = tag.color; ctx.fill();
      ctx.globalAlpha = alpha; ctx.strokeStyle = tag.color; ctx.lineWidth = 1.25 * dpr;
      ctx.shadowColor = tag.color; ctx.shadowBlur = (5 + 20 * glow) * dpr;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.direction = tag.dir; ctx.fillStyle = tag.color;
      ctx.fillText(tag.text, x + tag.w / 2, y + h / 2 + dpr * 0.5);
    }
    ctx.globalAlpha = 1;
  }

  function drawTitle(ctx, ex, alpha, startX, alignStart) {
    if (!ex.title) return;
    ctx.globalAlpha = alpha; ctx.font = ex.titleFont; ctx.fillStyle = '#8b95a7'; ctx.textAlign = alignStart; ctx.direction = ex.titleDir;
    ctx.fillText(ex.title, startX, ex.y + ex.pad + ex.titleSize * 0.75);
  }

  function drawList(ctx, ex, story, alpha, rtl, dpr) {
    const rm = app.reducedMotion, local = story.local;
    const startX = rtl ? ex.x + ex.w - ex.pad : ex.x + ex.pad, endX = rtl ? ex.x + ex.pad : ex.x + ex.w - ex.pad;
    const alignStart = rtl ? 'right' : 'left', alignEnd = rtl ? 'left' : 'right', sign = rtl ? -1 : 1;
    ctx.textBaseline = 'middle';
    drawTitle(ctx, ex, alpha, startX, alignStart);
    for (let i = 0; i < ex.rows.length; i++) {
      const row = ex.rows[i], top = ex.y + ex.pad + ex.titleH + row.y, cy = top + ex.rowH * 0.46, age = local - row.at;
      let a = alpha, glow = 0;
      if (ex.rings) { if (row.dim) { const on = age < 0 ? 0 : rm || age >= 0.25 ? 1 : age / 0.25; a *= 0.3 + 0.7 * on; glow = rm || age < 0 || age >= 0.9 ? 0 : 1 - age / 0.9; } }
      else if (!rm && age < 0.4) a *= smoothstep(0, 0.4, age);
      if (a <= 0.01) continue;
      if (glow > 0.01) { ctx.globalAlpha = alpha * 0.22 * glow; ctx.fillStyle = row.valueColor; ctx.fillRect(ex.x + 3 * dpr, top, ex.w - 6 * dpr, row.h - 2 * dpr); }
      ctx.globalAlpha = a;
      if (ex.mark) { // 고리 목록의 표시: 내 줄은 마름모, 지난 고리는 찬 점, 아직 먼 고리는 빈 고리
        const mx = startX + sign * ex.rowSize * 0.42, s = ex.rowSize * 0.34;
        ctx.strokeStyle = row.valueColor; ctx.fillStyle = row.valueColor; ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        if (row.tone === 'line') { ctx.moveTo(mx, cy - s); ctx.lineTo(mx + s, cy); ctx.lineTo(mx, cy + s); ctx.lineTo(mx - s, cy); ctx.closePath(); ctx.fill(); }
        else { ctx.arc(mx, cy, s * 0.92, 0, 6.2832); if (row.tone === 'gold') ctx.fill(); else ctx.stroke(); }
      }
      ctx.font = ex.nameFont; ctx.fillStyle = NAME; ctx.textAlign = alignStart; ctx.direction = row.nameDir;
      ctx.fillText(row.name, startX + sign * ex.mark, cy);
      if (row.name2) ctx.fillText(row.name2, startX + sign * ex.mark, cy + ex.more);
      if (row.amount) { ctx.fillStyle = AMOUNT; ctx.direction = row.amountDir; ctx.fillText(row.amount, startX + sign * ex.mark, cy + ex.more * (row.name2 ? 2 : 1)); }
      ctx.font = ex.valueFont; ctx.fillStyle = row.valueColor; ctx.textAlign = alignEnd; ctx.direction = row.valueDir;
      ctx.fillText(row.value, endX, cy);
      if (row.share != null) { // 비중 막대
        const bw = ex.w - ex.pad * 2, by = top + row.h - 4 * dpr, k = rm || age >= 0.8 ? 1 : smoothstep(0.1, 0.8, age), len = Math.max(2 * dpr, bw * row.share * k);
        ctx.globalAlpha = a * 0.16; ctx.fillStyle = '#ffffff'; ctx.fillRect(ex.x + ex.pad, by, bw, 2 * dpr);
        ctx.globalAlpha = a; ctx.fillStyle = row.color; ctx.fillRect(rtl ? endX + bw - len : startX, by, len, 2 * dpr);
      }
    }
    if (ex.notes.length) {
      ctx.globalAlpha = alpha; ctx.font = ex.noteFont; ctx.fillStyle = '#8b95a7'; ctx.textAlign = alignStart; ctx.direction = ex.noteDir;
      for (let i = 0; i < ex.notes.length; i++) ctx.fillText(ex.notes[i], startX, ex.y + ex.noteY + ex.noteLine * (i + 0.5));
    }
  }

  function drawGauge(ctx, ex, story, alpha, rtl, dpr) {
    const startX = rtl ? ex.x + ex.w - ex.pad : ex.x + ex.pad, alignStart = rtl ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    drawTitle(ctx, ex, alpha, startX, alignStart);
    let y = ex.y + ex.pad + ex.titleH;
    ctx.globalAlpha = alpha; ctx.textAlign = alignStart;
    ctx.font = ex.nameFont; ctx.fillStyle = '#ffffff'; ctx.direction = ex.nameDir;
    for (let i = 0; i < ex.nameRows.length; i++) { ctx.fillText(ex.nameRows[i], startX, y + ex.nameH * 0.5); y += ex.nameH; }
    y += ex.gap;
    // 막대: 지나온 만큼은 줄의 색, 남은 길은 옅게. 끝에 내 자리(마름모).
    const bw = ex.w - ex.pad * 2 - ex.barH * 2, x0 = ex.x + ex.pad + (rtl ? ex.barH * 2 : 0), k = app.reducedMotion || story.local >= ex.at + 1.3 ? 1 : smoothstep(ex.at + 0.2, ex.at + 1.3, story.local), len = bw * ex.progress * k;
    ctx.globalAlpha = alpha * 0.18; ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, y, bw, ex.barH);
    ctx.globalAlpha = alpha; ctx.fillStyle = THEME.line; ctx.fillRect(rtl ? x0 + bw - len : x0, y, len, ex.barH);
    const mx = rtl ? x0 + bw - len : x0 + len, my = y + ex.barH / 2, s = ex.barH * 1.25;
    ctx.shadowColor = THEME.lineGlow; ctx.shadowBlur = 10 * dpr;
    ctx.beginPath(); ctx.moveTo(mx, my - s); ctx.lineTo(mx + s, my); ctx.lineTo(mx, my + s); ctx.lineTo(mx - s, my); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alpha * 0.55; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * dpr; // 다음 단계: 막대 끝의 빈 고리
    ctx.beginPath(); ctx.arc(rtl ? x0 : x0 + bw, my, ex.barH * 0.95, 0, 6.2832); ctx.stroke();
    y += ex.barH + ex.gap * 0.9;
    ctx.globalAlpha = alpha; ctx.font = ex.noteFont; ctx.fillStyle = '#9aa5b6'; ctx.direction = ex.noteDir;
    for (let i = 0; i < ex.noteRows.length; i++) { ctx.fillText(ex.noteRows[i], startX, y + ex.noteH * 0.5); y += ex.noteH; }
  }

  // 스탬프: 가장 최근에 켜진 것을 크게(이름·날짜와 함께), 먼저 찍힌 것은 아래에 작게 줄지어.
  // 먼저 찍힌 작은 스탬프는 더 변하지 않는다: 번짐이 있는 관을 프레임마다 다시 긋지 않고 한 번 그려 둔 것을 붙인다. 캔버스를 만들 수 없으면 null
  function miniOf(ex, item) {
    if (item.mini !== undefined) return item.mini;
    item.mini = null;
    const side = Math.ceil(ex.mini * 1.6), canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
    if (!canvas) return null;
    canvas.width = side; canvas.height = side;
    const c = canvas.getContext('2d');
    if (!c) return null;
    drawStamp(c, item.stamp, { x: side / 2, y: side / 2, size: ex.mini, ignite: 1, date: false });
    return (item.mini = canvas);
  }
  function drawStamps(ctx, ex, story, alpha, rtl, dpr) {
    const rm = app.reducedMotion, local = story.local, items = ex.items;
    let cur = -1;
    for (let i = 0; i < items.length; i++) if (items[i].at <= local) cur = i;
    if (cur < 0) return;
    // 가로 화면에서는 끝 쪽 가장자리에 붙이고, 세로 화면에서는 가운데에 둔다.
    const it = items[cur], age = local - it.at, sign = rtl ? -1 : 1, shift = (ex.w - it.w) * ex.spread;
    const sx = rtl ? ex.x + ex.w - shift - ex.big / 2 : ex.x + shift + ex.big / 2, sy = ex.y + ex.big / 2;
    const a = rm || age >= 0.18 ? alpha : alpha * (age / 0.18);
    if (it.stamp) {
      ctx.globalAlpha = a;
      stampOpts.x = sx; stampOpts.y = sy; stampOpts.size = ex.big; stampOpts.ignite = rm || age >= IGNITE ? 1 : age / IGNITE;
      drawStamp(ctx, it.stamp, stampOpts);
    }
    ctx.globalAlpha = a; ctx.textBaseline = 'middle'; ctx.textAlign = rtl ? 'right' : 'left'; ctx.lineJoin = 'round'; ctx.strokeStyle = THEME.halo;
    const tx = sx + sign * (ex.big / 2 + ex.gap), block = it.rows.length * ex.nameSize * 1.22 + (it.dates.length ? ex.dateSize * (1.5 + (it.dates.length - 1) * 1.25) : 0);
    let y = sy - block / 2;
    ctx.font = ex.nameFont; ctx.fillStyle = '#ffffff'; ctx.direction = it.dir;
    for (let i = 0; i < it.rows.length; i++) { put(ctx, it.rows[i], tx, y + ex.nameSize * 0.61, ex.nameSize, dpr); y += ex.nameSize * 1.22; }
    if (it.dates.length) { ctx.font = ex.dateFont; ctx.fillStyle = DATE; ctx.direction = it.dateDir; for (let i = 0; i < it.dates.length; i++) put(ctx, it.dates[i], tx, y + ex.dateSize * (0.8 + i * 1.25), ex.dateSize, dpr); }
    // 먼저 찍힌 것들
    const first = Math.max(0, cur - ex.trail), my = ex.y + ex.big + 12 * dpr + ex.mini / 2;
    stampOpts.size = ex.mini; stampOpts.ignite = 1; stampOpts.y = my;
    ctx.globalAlpha = alpha * 0.8;
    for (let i = first; i < cur; i++) {
      if (!items[i].stamp) continue;
      const offset = shift + ex.mini / 2 + (i - first) * ex.mini * 1.3;
      const x = rtl ? ex.x + ex.w - offset : ex.x + offset, mini = miniOf(ex, items[i]);
      if (mini) { ctx.drawImage(mini, Math.round(x - mini.width / 2), Math.round(my - mini.height / 2)); continue; }
      stampOpts.x = x;
      drawStamp(ctx, items[i].stamp, stampOpts);
    }
  }

  function drawCard(ctx, ex, alpha, dpr) {
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 30 * dpr;
    ctx.drawImage(ex.card, ex.x, ex.y, ex.w, ex.h);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = dpr; ctx.strokeRect(ex.x, ex.y, ex.w, ex.h);
  }

  // ── 단추 줄 ───────────────────────────────────────────────────────────────────────────────────────
  // 보이는 정도와 자리는 스토리 시간과 배치에서만 정한다(CSS 전환을 쓰지 않는다): 같은 시각이면 같은 화면.
  function attachActions(row) { actions = { row, w: 0, h: 0, shown: false, step: -1, lay: null }; }
  function hideActions() {
    if (!actions?.shown) return;
    actions.shown = false; actions.row.hidden = true; actions.step = -1; actions.lay = null;
  }
  function syncActions(story, overlay) {
    const a = actions, def = story.slide.actions;
    if (!def || app.engine?.fixedSize) { hideActions(); return; }
    if (!a.shown) { // 처음 보일 때 크기를 잰다(줄이 바뀌면 높이가 달라진다). 달라졌으면 그 슬라이드의 배치를 다시 잡는다.
      a.shown = true; a.row.hidden = false; a.row.style.opacity = '0'; a.row.classList.remove('is-on');
      const pre = layoutOf(story.slide, overlay); // 단추의 글자도 자막과 같은 배율로 키운다
      a.row.style.fontSize = `${Math.round((14 * pre.q) / pre.dpr * 10) / 10}px`;
      const w = a.row.offsetWidth, h = a.row.offsetHeight;
      if (w !== a.w || h !== a.h) { a.w = w; a.h = h; layouts.delete(story.slide); }
    }
    const lay = layoutOf(story.slide, overlay);
    if (a.lay !== lay) {
      a.lay = lay;
      const stage = app.dom.stage.getBoundingClientRect(), ui = app.dom.ui.getBoundingClientRect(), k = stage.width / overlay.width, style = a.row.style;
      style.top = `${Math.round(stage.top - ui.top + lay.actY * k)}px`;
      a.row.classList.toggle('is-center', lay.textAlign === 'center');
      if (lay.textAlign === 'right') { style.left = 'auto'; style.right = `${Math.round(ui.right - stage.left - lay.anchor * k)}px`; }
      else { style.right = 'auto'; style.left = `${Math.round(stage.left - ui.left + (lay.ex?.whole ? lay.W / 2 : lay.anchor) * k)}px`; }
    }
    const at = Math.max(def.at, lay.actAt), step = story.local < at ? 0 : app.reducedMotion || story.local >= at + 0.5 ? 10 : Math.round(smoothstep(at, at + 0.5, story.local) * 10);
    if (step !== a.step) { a.step = step; a.row.style.opacity = String(step / 10); a.row.classList.toggle('is-on', step > 0); }
  }

  function draw(ctx, frame, overlay) {
    const story = frame.story;
    if (!story?.slide) { if (actions) hideActions(); return; }
    if (actions) syncActions(story, overlay);
    const lay = layoutOf(story.slide, overlay), dpr = lay.q, W = overlay.width, H = overlay.height; // dpr = 기기 배율 × 화면 크기 배율
    const ea = exhibitAlpha(lay, story), ex = lay.ex, keep = ex?.whole ? 1 - ea : 1; // 카드가 무대를 덮으면 문장은 물러난다
    const out = fadeOut(story) * keep, ta = textAlpha(story) * keep;
    const low = Math.max(ta, ex && !lay.tall ? ea : 0);
    if (low > 0.01) { ctx.globalAlpha = low; ctx.fillStyle = lay.scrim; ctx.fillRect(0, lay.scrimY, W, H - lay.scrimY); }
    if (lay.top && ea > 0.01) { ctx.globalAlpha = ea; ctx.fillStyle = lay.top; ctx.fillRect(0, 0, W, lay.topH); }
    if (ex && ea > 0.01) {
      if (ex.panel) { ctx.globalAlpha = ea; panel(ctx, ex, dpr); }
      if (ex.type === 'list') drawList(ctx, ex, story, ea, lay.rtl, dpr);
      else if (ex.type === 'gauge') drawGauge(ctx, ex, story, ea, lay.rtl, dpr);
      else if (ex.type === 'stamps') drawStamps(ctx, ex, story, ea, lay.rtl, dpr);
      else if (ex.type === 'card') {
        if (ex.whole) { ctx.globalAlpha = ea * 0.6; ctx.fillStyle = '#03050a'; ctx.fillRect(0, 0, W, H); }
        drawCard(ctx, ex, ea, dpr);
      }
    }
    if (ta > 0.01) drawLines(ctx, lay, story, keep, dpr);
    drawTags(ctx, lay, story, out, dpr);
    ctx.globalAlpha = 1;
  }
  return { layoutOf, blocker, exhibitBlocker, draw, attachActions, hideActions, prepareCard };
}

// 좁은 무대(전화기 · 9:16 영상)의 스토리에서는 작은 글자가 주인공(지구 · 내 줄 · 은하의 핵)을 덮는다:
// 내 줄의 끝과 다음 목적지, 멀리 물러났을 때의 "여기"만 남긴다. 나머지 이름(방금 지난 곳도)은 자막과 그 그림에 있다.
const NARROW_STAGE = 560;
export function storyLabel(label, frame, journey) {
  if (frame.mode !== 'story') return true;
  if (frame.size.w >= NARROW_STAGE) return !(frame.size.w < frame.size.h && label.stage != null && label.stage === journey.current); // 세로 태블릿: 지난 곳의 이름은 지구 위에 놓인다
  if (label.kind === 'you' || label.names === 'here') return true;
  return label.stage != null && label.stage === journey.next;
}

export function init(app) {
  if (!app.engine) return;
  const captions = createCaptions(app);
  app.engine.labels.addBlocker('captions', captions.blocker);
  app.engine.labels.addBlocker('captions:exhibit', captions.exhibitBlocker);
  app.engine.labels.filter = (label, frame) => storyLabel(label, frame, app.journey);
  app.engine.overlay.addPass('captions', captions.draw, 10);
  // 이야기가 끝난 뒤의 단추 줄. 자리는 captions 가 문장 아래에 잡는다. 글·창 크기·모드가 바뀌면 숨겼다가 다음 프레임에 다시 재어 놓는다.
  if (app.dom?.ui && app.dom?.stage) {
    const { t } = app;
    const button = (key, main, onclick) => el('button', { type: 'button', class: main ? 'btn story__action story__action--main' : 'btn story__action', dataset: { key }, onclick });
    // 으뜸 단추: 링크를 만들 수 있으면 링크 공유, 없으면 카드 저장, 남의 여행을 보고 있으면 내 여행 만들기
    const first = app.web ? el('a', { class: 'btn story__action story__action--main', dataset: { key: 'make' } }) : button('share', true, () => { app.share?.press(); });
    const explore = button('explore', false, () => { app.settings.set('mode', 'explore'); app.engine.setView(app.journey.viewLog, { animate: true }); });
    const replay = button('replay', false, () => { app.director.seek(0); app.director.play(); });
    const row = el('div', { class: 'story__actions', role: 'group', hidden: true }, first, explore, replay);
    const texts = () => { row.setAttribute('aria-label', t('story.actions.label')); first.textContent = t(app.web ? 'web.make' : app.share?.available ? 'story.actions.link' : 'story.actions.share'); if (app.web) first.href = makePath(app.lang.code); explore.textContent = t('story.actions.explore'); replay.textContent = t('story.actions.replay'); };
    texts();
    app.dom.ui.append(row);
    captions.attachActions(row);
    app.bus.on('lang', () => { texts(); captions.hideActions(); });
    app.bus.on('resize', captions.hideActions);
    app.bus.on('mode', () => { texts(); captions.hideActions(); }); // 첫 'mode' 는 모든 모듈이 뜬 뒤에 온다: 링크를 만들 수 있는지 그때 안다
  }
  // 화면 낭독기용: 슬라이드가 바뀌면 그 슬라이드의 문장(과 그림의 내용)을 알린다.
  // 요약 카드를 그리는 데 0.1초쯤 걸린다: 두 장 앞의 글이 다 나오고 카메라가 멈춘 뒤(settle), 브라우저가 한가한 틈에 미리 그린다.
  const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 0));
  let early = 0;
  app.bus.on('story:slide', ({ index, count, slide }) => {
    clearTimeout(early);
    if (app.director.playing && index === count - 3) early = setTimeout(() => idle(() => captions.prepareCard(), { timeout: 400 }), slide.settle * 1000);
  });
  app.bus.on('story:slide', ({ slide }) => { if (app.settings.get('mode') === 'story') app.ui.announce(slide.aria ?? slide.lines.map((l) => l.text).join(' — ')); });
}
