// 공유 서랍의 링크 부분 (SHARE.md §7). 상태마다 한 화면이다:
//   아직 없음(올라가는 것 · 이름 · 신호 표시 · 단추 하나) · 만드는 중 · 있음(주소와 복사가 으뜸) · 있지만 숫자가 다름 · 이름이나 표시를 고침 · 오류 · 지움
// 요청은 share/client.js 가, 복사는 share/copy.js 가 한다. 여기서는 누른 단추를 그 둘에 잇고 결과를 화면과 낭독기에 알린다.
import { copyLink } from '../share/copy.js';
import { mailLink } from '../share/mail.js';
import { readName } from '../share/payload.js';
import { el, icon } from '../util/dom.js';
import { shareMeta } from '../web/meta.js';

const ICON = {
  link: 'M10 14a4.2 4.2 0 006 0l3.2-3.2a4.24 4.24 0 00-6-6L12 6M14 10a4.2 4.2 0 00-6 0l-3.2 3.2a4.24 4.24 0 006 6L12 18',
  open: 'M13.5 4.5h6v6M19.5 4.5l-8 8M17.5 14v4a1.5 1.5 0 01-1.5 1.5H6A1.5 1.5 0 014.5 18V8A1.5 1.5 0 016 6.5h4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
};

export function createLinkPart(app, client) {
  const { t, fmt } = app;
  let box = null;        // 열린 서랍 안의 자리 (닫혀 있으면 null)
  let draft = null;      // 고치는 중인 { name, listed }. 다시 그려도 적던 글자가 남는다
  let said = null;       // 방금 끝난 일의 안내: 'copied' · 'copyFail' · 'saved' · 'nameBad'
  let asking = false;    // 지우기를 한 번 더 묻는 중
  let leaving = false;   // 지우는 중: 답이 올 때까지 화면을 그대로 둔다
  const form = () => (draft ??= { name: client.link?.name ?? '', listed: client.link?.listed ?? false });
  const edited = () => { const { name, ok } = readName(form().name); return !ok || name !== client.link.name || form().listed !== client.link.listed; };

  const text = (cls, value, props = null) => el('p', { class: cls, text: value, ...props });
  const button = (key, label, run, { glyph = null, primary = false, busy = false } = {}) =>
    el('button', { type: 'button', class: primary ? 'btn share__action share__action--primary' : 'btn share__action', dataset: { key }, 'aria-disabled': busy ? 'true' : null, onclick: () => { if (!client.busy) run(); } },
      glyph ? icon(glyph) : null, el('span', { class: 'share__action-label', text: label }));
  const failure = (during) => (client.error?.during === during ? text('share__status share__status--bad', t(`share.link.error.${client.error.code}`)) : null);
  const done = (...kinds) => (kinds.includes(said) ? el('p', { class: `share__status${said === 'copyFail' ? ' share__status--bad' : ''}`, tabindex: said === 'saved' ? '-1' : null, dataset: { key: said } }, said === 'copyFail' ? null : icon(ICON.check), el('span', { text: t(`share.link.${said}`) })) : null);

  // ── 누르는 일
  function draw(focus = null) {
    if (!box) return;
    const active = document.activeElement, inside = box.contains(active), key = focus ?? (inside ? active.dataset.key : null);
    box.replaceChildren(...(client.made ? existing() : fresh()).filter(Boolean));
    if (key) (box.querySelector(`[data-key="${key}"]`) ?? box.querySelector('[data-key="lead"]') ?? box.querySelector('[data-key="copy"]'))?.focus({ preventScroll: focus == null });
  }
  // 낭독기에 알린다. 기다리는 동안 서랍을 닫았으면 눈으로도 보이게 토스트로 알린다.
  function speak(key) { app.ui.announce(t(key)); if (!box) app.ui.toast(t(key), 3600); }
  function tell(kind, focus = null) {
    said = kind;
    draw(kind === 'copyFail' ? 'address' : focus); // 주소 칸은 포커스를 받으면 스스로 골라진다
    speak(`share.link.${kind}`);
  }
  const fail = (focus) => { draw(focus); speak(`share.link.error.${client.error?.code ?? 'server'}`); };
  function copy() {
    client.sync(); client.clear();
    const url = client.url();
    if (!url) { said = null; draft = null; draw('lead'); return; } // 다른 탭에서 지웠다
    copyLink(url).then((ok) => tell(ok ? 'copied' : 'copyFail'));
  }
  // 만들기 · 숫자 바꾸기 · 이름과 표시 저장은 모두 같은 요청이다. 앞의 둘은 주소까지 복사한다.
  async function save(from, { copies }) {
    const { name, ok } = readName(form().name);
    if (!ok) { tell('nameBad', 'name'); return; }
    said = null; asking = false;
    const saving = client.save({ name, listed: form().listed }), copying = copies ? copyLink(saving) : null; // 누른 그 자리에서 복사를 시작한다
    app.ui.announce(t('share.link.making'));
    if (!(await saving)) { fail(from); return; }
    draft = null;
    if (copies) tell((await copying) ? 'copied' : 'copyFail', 'copy'); else tell('saved', 'saved');
  }
  async function remove() {
    asking = false; said = null; leaving = true; draw('remove');
    const gone = await client.remove();
    leaving = false;
    if (!gone) { fail('remove'); return; }
    draft = null; draw('lead'); speak('share.link.removed');
  }
  // 이메일로 보내기: 내 메일 프로그램이 받는 사람 없이 열린다. 글은 링크의 미리보기와 같다 (SHARE.md §8)
  function mail(url) {
    const { name, id } = client.link, meta = shareMeta({ name, models: client.models, lang: app.lang.code, origin: new URL(url).origin, id });
    const note = app.modelAll.approximate ? t('share.link.inaccurate') : ''; // 링크 페이지의 합계에는 '약'이 붙지 않는다
    return mailLink({ title: meta.ogTitle, text: meta.description, note, url, lang: app.lang.code, t });
  }
  async function send(url) {
    const { name } = client.link;
    try { await navigator.share({ title: name ? t('web.title', { name }) : t('web.titleAnon'), url }); } catch (e) { if (e?.name !== 'AbortError') copy(); } // AbortError: 사용자가 공유 창을 닫았다
  }

  // ── 조각
  function fields(onEdit = () => {}) {
    const bad = text('share__hint share__hint--bad', t('share.link.nameBad'), { id: 'share-name-bad' });
    const name = el('input', { class: 'field__control share__name', id: 'share-name', type: 'text', dir: 'auto', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'share-name-hint share-name-bad', dataset: { key: 'name' },
      oninput: () => { draft.name = name.value; check(); onEdit(); } });
    name.value = form().name;
    const check = () => { const { ok } = readName(name.value); bad.hidden = ok; name.setAttribute('aria-invalid', String(!ok)); };
    check();
    const listed = el('input', { class: 'field__check share__check', id: 'share-listed', type: 'checkbox', 'aria-describedby': 'share-listed-hint', dataset: { key: 'listed' }, onchange: () => { draft.listed = listed.checked; onEdit(); } });
    listed.checked = form().listed;
    return el('div', { class: 'share__fields' },
      el('div', { class: 'share__field' },
        el('label', { class: 'field__label', for: 'share-name', text: t('share.link.name') }), name, bad,
        text('share__hint', t('share.link.nameHint'), { id: 'share-name-hint' })),
      el('div', { class: 'share__field share__field--check' }, listed,
        el('label', { class: 'share__check-label', for: 'share-listed', text: t('share.link.listed') }),
        text('share__hint', t('share.link.listedHint'), { id: 'share-listed-hint' })));
  }
  // 지우기는 한 번 더 묻는다 (같은 주소로 되돌릴 수 없는 것은 아니지만, 받은 사람들에게는 바로 닫힌다)
  function removal() {
    if (!asking) return el('div', { class: 'share__remove' }, el('button', { type: 'button', class: 'btn share__quiet', dataset: { key: 'remove' }, 'aria-disabled': client.busy || leaving ? 'true' : null, onclick: () => { if (!client.busy) { asking = true; draw('keep'); } }, text: t(leaving ? 'share.link.removing' : 'share.link.remove') }), failure('remove'));
    return el('div', { class: 'share__remove', role: 'group', 'aria-labelledby': 'share-remove-ask' },
      text('share__status', t('share.link.removeAsk'), { id: 'share-remove-ask' }),
      el('div', { class: 'share__actions' }, button('remove-yes', t('share.link.remove'), remove), button('keep', t('share.link.keep'), () => { asking = false; draw('remove'); })));
  }

  // ── 화면
  function fresh() {
    const busy = client.busy === 'make', unsure = Boolean(client.link) && !client.busy;
    const list = el('ul', { class: 'share__rows' }, client.models.map((m) => el('li', { class: 'share__row' }, el('span', { class: 'share__row-name', dir: 'auto', text: m.model === 'other' ? t('rank.other.model') : m.model }), el('span', { class: 'num', text: fmt.full(m.tokens) }))));
    return [
      client.removed
        ? el('p', { class: 'share__status share__lead', tabindex: '-1', dataset: { key: 'lead' } }, icon(ICON.check), el('span', { text: t('share.link.removed') }))
        : text('panel__text share__about share__lead', t('share.link.about'), { tabindex: '-1', dataset: { key: 'lead' } }),
      el('div', { class: 'share__sends' },
        el('h3', { class: 'share__heading', text: t('share.link.sends') }),
        text('share__total', t('share.link.total', { tokens: fmt.full(client.total) })),
        app.modelAll.approximate ? text('share__hint', t('share.link.inaccurate')) : null,
        el('details', { class: 'share__models' }, el('summary', { class: 'share__summary', dataset: { key: 'models' }, text: t('share.link.models', { count: client.models.length, n: fmt.full(client.models.length) }) }), list),
        text('share__hint', t('share.link.not'))),
      fields(),
      el('div', { class: 'share__main' },
        button('make', t(busy ? 'share.link.making' : 'share.link.make'), () => save('make', { copies: true }), { glyph: ICON.link, primary: true, busy }),
        failure('make'),
        unsure ? text('share__hint', t('share.link.unsure')) : null),
      unsure ? removal() : null,
    ];
  }
  function existing() {
    const url = client.url(), busy = client.busy === 'make', stale = !client.current;
    const address = el('input', { class: 'share__address', id: 'share-address', type: 'text', readonly: true, dir: 'ltr', dataset: { key: 'address' }, onfocus: () => address.select(), onclick: () => address.select() });
    address.value = url;
    const saveButton = button('save', t(busy ? 'share.link.making' : 'share.link.save'), () => save('save', { copies: false }), { busy });
    const refresh = () => { saveButton.hidden = stale || !edited(); };
    const more = el('div', { class: 'share__edit' }, fields(() => { if (said === 'saved') { said = null; more.querySelector('.share__status')?.remove(); } refresh(); }), saveButton, stale ? null : failure('make'), done('saved'));
    refresh();
    return [
      el('div', { class: 'share__link' },
        el('label', { class: 'share__heading', for: 'share-address', text: t('share.link.address') }), address,
        stale ? text('share__status share__status--warn', t('share.link.stale', { before: fmt.full(client.link.tokens), now: fmt.full(client.total) })) : null,
        app.modelAll.approximate ? text('share__hint', t('share.link.inaccurate')) : null, // 바꾸기·저장을 누르면 이 합계가 올라간다
        stale ? button('update', t(busy ? 'share.link.making' : 'share.link.update'), () => save('update', { copies: true }), { glyph: ICON.link, primary: true, busy }) : null,
        button('copy', t('share.link.copy'), copy, { glyph: ICON.link, primary: !stale }),
        done('copied', 'copyFail'), stale ? failure('make') : null,
        el('div', { class: 'share__actions' },
          typeof navigator.share === 'function' ? button('send', t('share.link.send'), () => send(url), { glyph: 'share' }) : null,
          stale ? null : el('a', { class: 'btn share__action', href: mail(url), dataset: { key: 'mail' } }, icon('mail'), el('span', { class: 'share__action-label', text: t('share.link.email') })),
          el('a', { class: 'btn share__action', href: url, target: '_blank', rel: 'noopener noreferrer', dataset: { key: 'open' } }, icon(ICON.open), el('span', { class: 'share__action-label', text: t('share.link.open') })))),
      more,
      removal(),
    ];
  }

  app.bus.on('share', () => { if (!leaving) draw(); });
  return {
    copy,
    // 서랍이 열렸다: 저장소를 다시 읽고 그린다. 포커스는 있는 링크의 복사 단추에, 아직 없으면 설명글에 둔다 (단추에 두면 Enter 두 번에 자료가 올라간다)
    open(node) {
      box = node; draft = null; asking = false; said = null;
      client.sync(); client.clear(); draw();
      queueMicrotask(() => { if (box === node && node.isConnected) draw(client.made ? 'copy' : 'lead'); });
    },
    close() { box = null; },
    draw,
  };
}
