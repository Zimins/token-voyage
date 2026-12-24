// 요약 카드와 공유 서랍.
//
// renderShareCard(app, { size: '4:5' | '9:16' }) → HTMLCanvasElement (1080×1350 · 1080×1920)
//   요약 카드를 그리는 단 하나의 함수다: 스토리의 마지막 장 · 영상의 마지막 프레임 · 여권 화면 · 이 서랍이 함께 쓴다.
//   app 상태(데이터 · 언어 · 거리 단위 · 기간 · app.rank.stats)만으로 정해지는 순수 함수이고, 한 번의 동기 호출로 다 그린다.
//   app 을 바꾸지 않고, 네트워크 · 웹 폰트 · 시계 · Math.random 을 쓰지 않는다. 부를 때마다 새 캔버스를 돌려준다(DOM 에 그대로 붙여도 된다).
//   카드에는 사람을 알아볼 정보가 없다: 이름 · 사는 도시 · 시간대 · 프로젝트 이름, 그리고 나라별 단계 이름도 뺀다 (share.card.js).
//   캔버스에는 점검용 정보가 붙는다: canvas.card = { size, alt(그림 설명 글), scale, clipped: [끝내 잘린 글자], overflow(px) }.
// shareCard(app, { size }) → 같은 그림을 상태가 바뀔 때만 다시 그려 돌려주는 캐시판. 프레임마다 부르는 쪽(스토리 요약 장 · 영상)은 이것을 쓴다.
//   돌려받은 캔버스는 여럿이 함께 쓰므로 drawImage 의 원본으로만 쓰고, 고치거나 DOM 에 붙이지 않는다.
//
// 서랍: 링크가 으뜸이다(share.link.js). 그림은 접힌 칸에 있다: 두 크기의 미리보기 → PNG 내려받기 · 클립보드에 이미지 복사 · Web Share(파일).
//   링크를 만들 수 없는 리포트(서버 주소가 없음 · 사용량이 없음)에는 그림만 있고, 링크를 말하지 않는다.
// app.share = { available, press(), showImage() }: 위 막대와 스토리 끝의 공유 단추 · 여권의 카드 단추가 부른다. 웹 페이지에서는 web/page.js 가 채운다.
import { createShareClient } from '../share/client.js';
import { el, icon } from '../util/dom.js';
import { buildCardModel, CARD_SIZES } from './share.card.js';
import { paintCard } from './share.draw.js';
import { createLinkPart } from './share.link.js';

export { CARD_SIZES };

export function renderShareCard(app, { size = '4:5' } = {}) {
  const card = buildCardModel(app, { size });
  const canvas = document.createElement('canvas');
  canvas.width = card.w; canvas.height = card.h;
  const ctx = canvas.getContext('2d');
  const report = ctx ? paintCard(ctx, card) : { scale: 0, clipped: [], overflow: 0 };
  canvas.card = { size: card.size, alt: card.alt, ...report };
  return canvas;
}

// 상태가 같으면 같은 캔버스. app.model · app.journey · app.rank.stats 는 바뀔 때 새 객체가 되므로 참조로 비교한다.
const cache = new Map();
export function shareCard(app, { size = '4:5' } = {}) {
  const key = CARD_SIZES[size] ? size : '4:5';
  const hit = cache.get(key), stats = app.rank?.stats ?? null;
  if (hit && hit.app === app && hit.model === app.model && hit.journey === app.journey && hit.lang === app.lang.code && hit.unit === app.fmt.distanceUnit && hit.stats === stats) return hit.canvas;
  const canvas = renderShareCard(app, { size: key });
  cache.set(key, { app, model: app.model, journey: app.journey, lang: app.lang.code, unit: app.fmt.distanceUnit, stats, canvas });
  return canvas;
}

// ── 서랍
const SIZES = [{ id: '4:5', name: 'share.size.post', file: '4x5' }, { id: '9:16', name: 'share.size.story', file: '9x16' }];
const ICON = {
  download: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  copy: 'M9 9.5A1.5 1.5 0 0110.5 8h8A1.5 1.5 0 0120 9.5v9a1.5 1.5 0 01-1.5 1.5h-8A1.5 1.5 0 019 18.5zM5.5 16A1.5 1.5 0 014 14.5v-9A1.5 1.5 0 015.5 4h8A1.5 1.5 0 0115 5.5',
};
const pngBlob = (canvas) => new Promise((resolve) => { try { canvas.toBlob((blob) => resolve(blob), 'image/png'); } catch { resolve(null); } });

// 이 브라우저가 할 수 있는 것. 이미지 복사는 ClipboardItem, 파일 공유는 navigator.canShare({ files }) 로 미리 안다.
export function shareSupport(nav = globalThis.navigator, scope = globalThis) {
  const copy = typeof scope.ClipboardItem === 'function' && typeof nav?.clipboard?.write === 'function';
  let send = false;
  try {
    if (typeof nav?.share === 'function' && typeof nav.canShare === 'function' && typeof scope.File === 'function') send = Boolean(nav.canShare({ files: [new scope.File([''], 'card.png', { type: 'image/png' })] }));
  } catch { send = false; }
  return { copy, send };
}

// 그림 도구: body 에 그리고 { cleanup } 을 돌려준다. chosen 은 서랍을 다시 열어도 고른 크기를 기억한다
let chosen = '4:5';
function pictures(app, body) {
  const { t, fmt } = app;
  const support = shareSupport();
  let alive = true;
  const made = new Map(); // 크기 → { canvas, blob(Promise) }
  const fileName = (size) => `token-voyage-${app.settings.get('period')}-${SIZES.find((s) => s.id === size).file}.png`;
  const cardFor = (size) => {
    if (!made.has(size)) { const canvas = renderShareCard(app, { size }); made.set(size, { canvas, blob: pngBlob(canvas) }); } // PNG 는 미리 만들어 둔다: 누른 그 순간에 넘겨야 하는 브라우저가 있다
    return made.get(size);
  };
  const say = (text) => { app.ui.toast(text, 3600); app.ui.announce(text); };

  const frame = el('div', { class: 'share__preview' });
  const buttons = SIZES.map((s) => {
    const { w, h } = CARD_SIZES[s.id];
    // 작은 그림: 큰 카드를 줄여 옮긴다
    const thumb = el('canvas', { class: 'share__thumb', 'aria-hidden': 'true' });
    thumb.width = 144; thumb.height = Math.round((144 * h) / w);
    thumb.getContext('2d')?.drawImage(cardFor(s.id).canvas, 0, 0, thumb.width, thumb.height);
    return el('button', { type: 'button', class: 'share__size', dataset: { key: `size-${s.file}`, size: s.id }, onclick: () => pick(s.id) },
      thumb,
      el('span', { class: 'share__size-text' },
        el('span', { class: 'share__size-name', text: t(s.name) }),
        el('span', { class: 'share__size-ratio', text: s.id }),
        el('span', { class: 'share__size-px', text: t('share.size.pixels', { w: String(w), h: String(h) }) })));
  });
  function pick(size) {
    chosen = size;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.size === size));
    const { canvas } = cardFor(size);
    canvas.className = 'share__card'; canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('share.preview.alt', { ratio: size, summary: canvas.card.alt }));
    frame.replaceChildren(canvas);
    frame.dataset.size = size;
  }

  async function download() {
    const { canvas, blob } = cardFor(chosen), name = fileName(chosen);
    const data = await blob;
    let href = '';
    try { href = data ? URL.createObjectURL(data) : canvas.toDataURL('image/png'); } catch { href = ''; }
    if (!href) { say(t('share.fail.render')); return; }
    const link = el('a', { href, download: name, hidden: true });
    body.append(link); link.click(); link.remove();
    if (data) setTimeout(() => URL.revokeObjectURL(href), 30000);
    if (alive) say(t('share.done.download', { file: name }));
  }
  async function copy() {
    try {
      // Promise 를 그대로 넘긴다: 사파리는 누른 그 자리에서 ClipboardItem 을 만들어야 한다
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardFor(chosen).blob.then((b) => b ?? Promise.reject(new Error('no image'))) })]);
      say(t('share.done.copy'));
    } catch { say(t('share.fail.copy')); }
  }
  async function send() {
    try {
      const data = await cardFor(chosen).blob;
      if (!data) { say(t('share.fail.render')); return; }
      await navigator.share({ files: [new File([data], fileName(chosen), { type: 'image/png' })], title: t('shell.title') });
    } catch (e) { if (e?.name !== 'AbortError') say(t('share.fail.send')); } // AbortError: 사용자가 공유 창을 닫았다
  }

  const action = (key, label, path, run, primary = false) => el('button', { type: 'button', class: primary ? 'btn share__action share__action--primary' : 'btn share__action', dataset: { key }, onclick: run }, icon(path), el('span', { class: 'share__action-label', text: label }));
  const ranked = buildCardModel(app, { size: chosen }).rank != null; // 순위가 카드에 실릴 때만 그렇다고 알린다
  const note = !support.copy && !support.send ? 'share.note.downloadOnly' : !support.copy ? 'share.note.noCopy' : !support.send ? 'share.note.noSend' : null;
  body.append(el('div', { class: 'share__pictures' },
    el('p', { class: 'panel__text share__about', text: t('share.about') }),
    ranked ? el('p', { class: 'panel__text share__about', text: t('share.aboutRank') }) : null,
    el('div', { class: 'share__sizes', role: 'group', 'aria-label': t('share.size.label') }, buttons),
    frame,
    el('div', { class: 'share__actions' },
      action('download', t('share.download'), ICON.download, download, true),
      support.copy ? action('copy', t('share.copy'), ICON.copy, copy) : null,
      support.send ? action('send', t('share.send'), 'share', send) : null),
    note ? el('p', { class: 'panel__note share__note', text: t(note) }) : null,
  ));
  pick(chosen);
  return () => { alive = false; made.clear(); };
}

export function init(app) {
  if (app.web) return; // 남의 여행을 보는 화면에는 만들 링크도 카드도 없다
  const client = createShareClient(app).start(), link = createLinkPart(app, client);
  let folded = true; // 그림 칸은 처음에 접혀 있고, 이 화면이 떠 있는 동안 편 대로 남는다
  app.share = {
    client,
    get available() { return client.available; },
    // 공유 단추: 올라간 숫자가 이 리포트의 것이면 누른 즉시 복사하고, 어느 때나 서랍을 연다
    press() {
      const ready = client.available && client.sync().current;
      app.ui.openPanel('share');
      if (ready) link.copy();
    },
    // 요약 카드를 고르러 온 단추: 그림 칸을 펴서 연다
    showImage() { folded = false; app.ui.closePanel('share'); app.ui.openPanel('share'); },
  };
  app.ui.registerPanel({
    id: 'share', size: 'side', wide: true, title: () => app.t('share.title'),
    render(body) {
      const { t } = app, linked = client.available;
      const root = el('div', { class: linked ? 'share' : 'share share--pictures' }), images = el('div', { class: 'share__images' });
      let drop = null;
      const paint = () => { drop?.(); images.replaceChildren(); drop = !linked || !folded ? pictures(app, images) : null; };
      body.append(root);
      if (!linked) { root.append(images); paint(); return () => drop?.(); }
      const place = el('div', { class: 'share__links' }), summary = el('summary', { class: 'share__summary share__summary--images', dataset: { key: 'images' } });
      const fold = el('details', { class: 'share__fold', open: !folded, ontoggle: () => { if (folded === fold.open) { folded = !fold.open; paint(); } } }, summary, images);
      const texts = () => { summary.textContent = t('share.image.title'); paint(); };
      root.append(place, fold);
      texts(); link.open(place);
      return { cleanup() { link.close(); drop?.(); }, update(reason) {
        const active = document.activeElement, key = images.contains(active) ? active.dataset.key : null;
        if (reason === 'lang') link.draw();
        texts();
        if (key) images.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
      } };
    },
  });
}
