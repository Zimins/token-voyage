// 영상 내보내기 서랍: 모양(세로 9:16 · 가로 16:9) 고르기 → 진행률과 취소 → 결과(미리 보기 · 내려받기 · 공유).
// 실제로 만드는 일은 export/video.js 의 recordStory 가 한다. 이 파일은 상태 하나(state)를 화면으로 옮길 뿐이다.
//   · 만드는 동안에는 화면 전체를 막(.export__curtain)으로 덮는다: 무대는 영상 크기로 그려지고 있어 그대로 보이면 찌그러지고,
//     모드 · 언어 · 기간을 바꾸면 영상이 깨진다. 막에는 지금 그리는 프레임이 미리보기로 보인다(움직임 줄이기에서는 숨긴다).
//   · 서랍을 닫으면(Esc · 닫기 단추) 만들던 것은 취소된다. 다 만든 영상은 서랍을 닫았다 열어도 남아 있다.
//   · 내보낼 수 없는 브라우저 · 기기 · 빈 기간에서는 까닭과 대신 쓸 방법을 한 문단으로 알린다.
//   · 다 만든 뒤에 언어 · 기간 · 단위가 바뀌면, 남아 있는 영상이 예전 스토리라는 것을 알린다.
import { append, clear, el, icon } from '../util/dom.js';
import { VIDEO_FPS, canExportVideo, exportPlan, isAbort, isSupported, recordStory } from '../export/video.js';

const SIZES = ['9:16', '16:9'];
const KIND = { '9:16': 'portrait', '16:9': 'landscape' };
const FILE = { '9:16': 'token-voyage-9x16', '16:9': 'token-voyage-16x9' };
const ERRORS = { context: 'export.error.context', changed: 'export.error.changed', unsupported: 'export.unsupported', 'no-webgl': 'export.noWebgl' };
const ICON_DOWNLOAD = 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14';
const ICON_LOCK = 'M7.5 11V8a4.5 4.5 0 019 0v3M6 11h12v9H6z';

export function init(app) {
  if (app.web) return; // 남의 여행을 보는 화면에서는 영상을 만들지 않는다
  const { t, fmt } = app;
  const state = {
    size: null,        // 고른 모양. 처음 열 때 화면 방향에서 정한다
    phase: 'form',     // 'form' | 'working' | 'done'
    support: {},       // 모양 → isSupported() 의 답 (알아보는 중이면 없다)
    step: 'prepare', fraction: 0, frame: 0, frames: 0, realtime: false,
    result: null,      // { url, file, name, kind, extension, width, height, duration, bytes, story, poster, video }
    error: null,       // 보여 줄 오류 문장의 키
  };
  let view = null;       // 열려 있는 서랍의 { root, work }
  let controller = null; // 만드는 중이면 그 AbortController
  let curtain = null;    // 만드는 중이면 화면을 덮은 막
  let shownPercent = -1;
  const asked = new Set(); // 지원 여부를 이미 물어본 모양

  const lengthText = (seconds) => (seconds < 90 ? fmt.unit(Math.round(seconds), 'second', { long: true }) : fmt.duration(seconds));
  const bytesText = (bytes) => { const mb = bytes / 1e6; return fmt.unit(mb, 'megabyte', { digits: mb < 10 ? 1 : 0 }); };
  const note = (key) => el('p', { class: 'panel__note export__note', text: t(key) });
  const privacy = () => el('p', { class: 'panel__note export__note export__privacy' }, icon(ICON_LOCK), el('span', { text: t('export.privacy') }));
  const focusKey = (key) => view?.root.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  // 재생기가 읽던 것을 먼저 끊고 주소를 버린다 (읽는 도중에 버리면 요청 실패가 콘솔에 남는다)
  function dropResult() {
    const r = state.result;
    if (!r) return;
    if (r.video) { r.video.pause(); r.video.removeAttribute('src'); r.video.load(); }
    URL.revokeObjectURL(r.url);
    state.result = null;
  }

  // 스토리가 말하는 내용의 지문(자막 글자 전부). 다 만든 영상이 지금 스토리와 같은지 견준다.
  const storyKey = () => (app.director?.timeline?.slides ?? []).map((slide) => (slide.lines ?? []).map((line) => line.text).join('\n')).join('\n\n');
  // 좁은 화면에서는 미리보기가 서랍 아래에 놓인다: 서랍이 끝나는 높이를 막에 알려 준다 (안내 문장이 길면 서랍도 길다)
  const panelOf = () => view?.root.closest('.panel') ?? null;
  function placeCurtain() {
    const panel = panelOf();
    if (!curtain || !panel) return;
    curtain.style.setProperty('--export-top', `${Math.round(panel.getBoundingClientRect().bottom - curtain.getBoundingClientRect().top)}px`);
  }
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(placeCurtain) : null;

  // 내보낼 수 없는 까닭(문장의 키). 모양과 상관없는 것이 먼저다. 가장 넓은 기간인데도 비었으면 다른 기간을 권하지 않는다.
  const noData = () => (app.hasData ? null : app.settings.get('period') === app.periods[0] ? 'export.noData.all' : 'export.noData');
  const blockedAll = () => (!app.engine?.ok ? 'export.noWebgl' : !canExportVideo() ? 'export.unsupported' : noData());
  const blocked = () => blockedAll() ?? (state.support[state.size]?.supported === false ? 'export.unsupported' : null);

  // 어느 길로 내보낼지 미리 알아본다(시험 인코딩 포함, 모양마다 한 번). 답이 오면 안내 문장을 고친다.
  function learnSupport() {
    if (blockedAll()) return;
    for (const size of SIZES) {
      if (asked.has(size)) continue;
      asked.add(size);
      isSupported({ size }).then((answer) => { state.support[size] = answer; if (state.phase === 'form') paint(); }, (e) => { asked.delete(size); console.error('[export support]', e); });
    }
  }

  // ── 고르는 화면
  function sizeCard(size) {
    const kind = KIND[size];
    const input = el('input', { type: 'radio', name: 'export-size', value: size, class: 'sr-only export__radio', dataset: { key: `size-${kind}` }, onchange: () => { state.size = size; state.error = null; paint(); } });
    input.checked = state.size === size;
    return el('label', { class: 'export__size' }, input,
      el('span', { class: 'export__card' },
        el('span', { class: 'export__shape-box', 'aria-hidden': 'true' }, el('span', { class: `export__shape export__shape--${kind}` })),
        el('span', { class: 'export__size-name', text: t(`export.size.${kind}`) }),
        el('span', { class: 'export__size-use', text: t(`export.size.${kind}.use`) }),
        el('span', { class: 'export__size-pixels', text: t(`export.size.${kind}.pixels`) })));
  }
  const fact = (label, value) => el('div', { class: 'export__fact' }, el('dt', { class: 'export__fact-label', text: label }), el('dd', { class: 'export__fact-value', text: value }));
  function paintForm(root) {
    root.append(el('p', { class: 'panel__text export__lead', text: t('export.about') }));
    const all = blockedAll();
    if (all) { root.append(el('p', { class: 'export__blocked', role: 'note', text: t(all) })); return; }
    learnSupport(); // 기간을 바꿔 막힌 것이 풀린 뒤에 처음 그릴 때도 묻는다
    const support = state.support[state.size], why = blocked(), plan = exportPlan(app, { size: state.size });
    const webm = support?.extension === 'webm';
    append(root, [
      el('fieldset', { class: 'export__sizes' }, el('legend', { class: 'export__legend', text: t('export.shape') }), SIZES.map(sizeCard)),
      el('dl', { class: 'export__facts' },
        fact(t('export.fact.length'), lengthText(plan.duration)),
        fact(t('export.fact.size'), t('export.fact.sizeValue', { size: bytesText(plan.bytes) })),
        fact(t('export.fact.format'), t(webm ? 'export.format.webm' : 'export.format.mp4', { fps: fmt.full(VIDEO_FPS) }))),
      state.error && el('p', { class: 'panel__error export__error', role: 'alert', text: t(state.error) }),
      why && el('p', { class: 'export__blocked', role: 'note', text: t(why) }),
      el('button', { type: 'button', class: 'btn export__primary', disabled: Boolean(why), dataset: { key: 'start' }, onclick: start }, icon('video'), el('span', { text: t('export.start') })),
      !why && support?.realtime && note('export.realtime'),
      !why && webm && note('export.webm'),
      !why && app.reducedMotion && note('export.motion'),
      privacy(),
    ]);
  }

  // ── 만드는 화면
  function paintWorking(root) {
    const status = el('p', { class: 'export__status', role: 'status' });
    const fill = el('span', { class: 'export__bar-fill' });
    const bar = el('div', { class: 'export__bar', role: 'progressbar', 'aria-label': t('export.progress'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
    const percent = el('span', { class: 'export__percent' }), frames = el('span', { class: 'export__frames' });
    view.work = { status, fill, bar, percent, frames };
    append(root, [
      el('div', { class: 'export__work' }, status, bar, el('p', { class: 'export__count' }, percent, frames)),
      el('button', { type: 'button', class: 'btn export__cancel', dataset: { key: 'cancel' }, onclick: () => controller?.abort(), text: t('export.cancel') }),
      state.realtime && note('export.realtime'),
    ]);
    syncStatus(); syncProgress();
  }
  function syncStatus() {
    const work = view?.work;
    if (work) work.status.textContent = t(state.step === 'finish' ? 'export.working.finish' : state.step === 'prepare' ? 'export.working.prepare' : state.realtime ? 'export.working.record' : 'export.working.render');
  }
  function syncProgress() {
    const work = view?.work;
    if (!work) return;
    const text = fmt.percent(state.fraction, 0);
    work.fill.style.transform = `scaleX(${state.fraction.toFixed(4)})`;
    work.bar.setAttribute('aria-valuenow', String(Math.round(state.fraction * 100)));
    work.bar.setAttribute('aria-valuetext', text);
    work.percent.textContent = text;
    work.frames.textContent = state.frames ? t('export.frames', { frame: fmt.full(state.frame), frames: fmt.full(state.frames) }) : '';
  }
  // 프레임마다 불린다: 글자는 백분율이 바뀔 때만 고친다
  function onProgress(fraction, info) {
    state.fraction = fraction; state.frame = info.frame; state.frames = info.frames || state.frames;
    if (info.phase !== state.step) { state.step = info.phase; syncStatus(); }
    const percent = Math.floor(fraction * 100);
    if (percent !== shownPercent) { shownPercent = percent; syncProgress(); }
  }

  // ── 결과 화면
  function paintDone(root) {
    const r = state.result;
    // 재생기는 한 번만 만든다: 언어가 바뀌어 다시 그려도 보던 자리가 남는다
    r.video ??= el('video', { class: `export__video export__video--${r.kind}`, src: r.url, poster: r.poster, controls: true, playsinline: true, preload: 'metadata', width: String(r.width), height: String(r.height) });
    r.video.muted = true;
    r.video.setAttribute('aria-label', t('export.player'));
    const canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [r.file] });
    append(root, [
      el('div', { class: 'export__screen' }, r.video),
      el('p', { class: 'export__done', text: t('export.done') }),
      // 항목마다 글자 방향을 따로 잡는다: 오른쪽에서 쓰는 언어에서도 "1080 × 1920" 의 순서와 가운뎃점의 자리가 지켜진다
      el('ul', { class: 'export__meta' }, [t(`export.meta.${r.extension}`), t(`export.size.${r.kind}.pixels`), lengthText(r.duration), bytesText(r.bytes)].map((text) => el('li', { class: 'export__meta-item' }, el('bdi', { text })))),
      r.story !== storyKey() && el('p', { class: 'export__blocked export__stale', role: 'note', text: t('export.stale') }),
      el('div', { class: 'export__actions' },
        el('a', { class: 'btn export__primary', href: r.url, download: r.name, dataset: { key: 'download' } }, icon(ICON_DOWNLOAD), el('span', { text: t('export.download') })),
        canShare && el('button', { type: 'button', class: 'btn export__secondary', dataset: { key: 'share' }, onclick: share }, icon('share'), el('span', { text: t('export.share') }))),
      el('button', { type: 'button', class: 'btn export__again', dataset: { key: 'again' }, onclick: () => { dropResult(); state.phase = 'form'; paint(); focusKey('start'); }, text: t('export.again') }),
      privacy(),
    ]);
  }
  async function share() {
    const r = state.result;
    if (!r) return;
    try { await navigator.share({ files: [r.file], title: t('export.share.title') }); } catch (e) { if (!isAbort(e)) app.ui.toast(t('export.share.failed')); }
  }

  function paint() {
    if (!view) return;
    const root = view.root, active = document.activeElement, key = root.contains(active) ? active.dataset?.key ?? null : null;
    view.work = null;
    clear(root);
    root.dataset.phase = state.phase;
    if (state.phase === 'working') paintWorking(root); else if (state.phase === 'done' && state.result) paintDone(root); else paintForm(root);
    if (key) focusKey(key);
  }

  async function start() {
    if (controller || blocked()) return;
    const size = state.size, kind = KIND[size], plan = exportPlan(app, { size });
    controller = new AbortController();
    dropResult();
    Object.assign(state, { phase: 'working', step: 'prepare', fraction: 0, frame: 0, frames: plan.frames, error: null, realtime: Boolean(state.support[size]?.realtime) });
    shownPercent = -1;
    // 캡처 캔버스를 막에 올려 미리보기로 쓴다
    const canvas = el('canvas', { class: 'export__preview' });
    canvas.width = plan.width; canvas.height = plan.height;
    curtain = el('div', { class: `export__curtain export__curtain--${kind}`, 'aria-hidden': 'true' }, canvas);
    app.dom.ui.append(curtain);
    paint(); focusKey('cancel');
    const panel = panelOf();
    placeCurtain();
    if (panel) watcher?.observe(panel);
    try {
      const story = storyKey(); // 도중에 스토리가 바뀌면 recordStory 가 거절하므로, 끝났다면 이 스토리가 담긴 것이다
      const out = await recordStory(app, { size, canvas, signal: controller.signal, onProgress });
      const name = `${FILE[size]}.${out.extension}`;
      // 재생기의 첫 그림: 영상의 첫 장은 어두운 책상이라, 캡처 캔버스에 남아 있는 마지막 장(요약)을 보여 준다
      let poster = null;
      try { poster = canvas.toDataURL('image/jpeg', 0.84); } catch (e) { console.warn('[export poster]', e); }
      state.result = { url: URL.createObjectURL(out.blob), file: new File([out.blob], name, { type: out.blob.type }), name, kind, extension: out.extension, width: out.width, height: out.height, duration: out.duration, bytes: out.blob.size, story, poster, video: null };
      state.phase = 'done';
    } catch (e) {
      state.phase = 'form';
      if (!isAbort(e)) { console.error('[export]', e); state.error = ERRORS[e?.code] ?? 'export.error.generic'; }
    } finally {
      controller = null;
      watcher?.disconnect();
      curtain.remove(); curtain = null;
    }
    paint();
    if (state.phase === 'done') { focusKey('download'); app.ui.announce(t('export.done')); } else { focusKey('start'); if (!state.error) app.ui.announce(t('export.cancelled')); }
  }

  app.ui.registerPanel({
    id: 'export', size: 'side', title: () => t('export.title'),
    render(body) {
      state.size ??= (app.engine?.ok ? app.engine.size.h > app.engine.size.w : window.innerHeight > window.innerWidth) ? '9:16' : '16:9';
      view = { root: el('div', { class: 'export' }), work: null };
      body.append(view.root);
      paint();
      // 뼈대는 서랍의 첫 조작 요소에 포커스를 준다. 라디오 묶음에서는 고른 쪽이 받아야 한다(Tab 으로 들어올 때와 같게).
      queueMicrotask(() => { const active = document.activeElement; if (view?.root.contains(active) && active.type === 'radio' && !active.checked) focusKey(`size-${KIND[state.size]}`); });
      return {
        update: () => paint(),                                  // 언어 · 기간 · 랭킹이 바뀌면 제자리에서 다시 그린다 (만들던 것을 끊지 않는다)
        cleanup: () => { view = null; controller?.abort(); },   // 서랍을 닫으면 만들던 것은 취소한다
      };
    },
  });
}
