// 랭킹 패널(모드): 사용량을 공유한 사람들 가운데 상위 몇 % 인지, 그 사람들이 어떤 모델을 쓰는지. 동의한 사람만, 익명으로 (SPEC §8 · A.10).
// 화면은 여섯 가지다: 꺼짐(서버 주소 없는 리포트) · 동의 전 · 보내는 중 · 결과 · 오류 · 철회함.
// 순위·참여자·모델 비율은 app.rank.standing 에서만 읽는다(동의 전에는 null 이라 아무것도 보이지 않는다). 요청은 rank/client.js 만 한다.
//   사용량이 나가는 단추는 둘뿐이고(primary = 참여, update = 보관된 숫자 바꾸기), 그 위에는 언제나 보낼 JSON 전체가 펼쳐져 있다.
//   standing 이 이 리포트의 숫자로 낸 것이 아니면(rank.current === false) 그렇다고 밝힌다: 다른 사람의 리포트나 예전 리포트를 연 때다.
//   순위는 언제나 띠·근거와 함께 적는다. basis 가 prior · blend 인 동안은 정수 퍼센트와 "추정"이라는 말, 1 % … 99 % (rank/view.js).
// 'rank' 이벤트가 오면 뼈대가 이 패널을 다시 그린다. 펼침 상태처럼 다시 그려도 남아야 하는 것은 아래 keep 에 둔다.
import { el, icon } from '../../util/dom.js';
import { percentView, percentTexts, participantsView, shareRows, shareDigits } from '../../rank/view.js';

const HEAD_ROWS = 8, OWN_ROWS = 5;
const RETRY = ['offline', 'server', 'rate', 'pending'];
const OPERATOR = 'Lightsoft', CONTACT = 'contact@lightsoft.dev'; // 서버의 PRIVACY.md 와 같은 값
const SHIELD = 'M12 3l7 3v5.5c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6z';
const WARN = 'M12 4.5l8.5 14.5h-17zM12 10v4.2M12 16.8v.2';
const DONE = 'M5 12.5l4.5 4.5L19 7.5';

// 지금 보여 줄 화면
export function screenOf(rank) {
  if (!rank?.available) return 'off';
  if (rank.busy === 'withdraw') return 'sending';
  if (rank.error?.during === 'withdraw') return 'error';
  if (rank.standing) return 'ready';
  if (rank.withdrawn) return 'withdrawn';
  if (rank.busy) return 'sending';
  if (rank.error && rank.consented) return 'error';
  return 'intro';
}

export function init(app) {
  const { t, fmt } = app;
  const keep = { json: false, more: false, focus: false, spoken: '', screen: null };
  const pct = (x, digits = 0) => fmt.percent(x, digits);
  const bytes = (n) => (n < 1000 ? fmt.unit(n, 'byte', { long: true, digits: 0 }) : fmt.unit(n / 1000, 'kilobyte'));
  const p = (cls, key, vars) => el('p', { class: cls, text: t(key, vars) });
  const card = (cls, ...children) => el('section', { class: `rank__card${cls ? ` ${cls}` : ''}` }, ...children);
  const h = (key) => el('h3', { class: 'rank__h', text: t(key) });
  const list = (tag, cls, keys, vars) => el(tag, { class: `rank__list ${cls}` }, keys.map((k) => el('li', { text: t(k, vars) })));
  const button = (key, label, onclick, { primary = false, danger = false, disabled = false } = {}) =>
    el('button', { type: 'button', class: `btn rank__btn${primary ? ' rank__btn--primary' : ''}${danger ? ' rank__btn--danger' : ''}`, dataset: { key }, disabled, onclick }, label);
  // 단추를 누른 뒤에는 새 화면의 첫머리로 포커스를 옮긴다 (낭독기가 결과를 읽는다)
  const act = (fn) => () => { keep.focus = true; fn(); };

  function sentenceOf(v) {
    const vars = percentTexts(fmt, v);
    if (v.edge) return t(`rank.sentence.${v.top >= 0.5 ? 'low' : 'high'}${v.estimate ? '' : 'Measured'}`, vars);
    return t(v.estimate ? 'rank.sentence.estimate' : 'rank.sentence.measured', vars);
  }
  function errorText(rank) {
    const { code, during, retryAfter } = rank.error ?? {};
    const time = fmt.duration(Math.max(1, retryAfter ?? 60));
    if (during === 'withdraw') return t(`rank.error.withdraw.${['offline', 'rate', 'pending'].includes(code) ? code : 'server'}`, { time });
    if (code === 'rejected' && during === 'read') return t('rank.error.server'); // 묻기만 했다: 보낸 숫자 이야기가 아니다
    return t(t.has(`rank.error.${code}`) ? `rank.error.${code}` : 'rank.error.server', { time });
  }
  const retry = (rank) => ({ withdraw: rank.withdraw, update: rank.update, consent: rank.consent }[rank.error?.during] ?? rank.check)();

  // 보낼(보낸) 내용 그대로. 숫자가 나가는 단추 위에서는 언제나 펼쳐져 있다.
  function message(rank) {
    const info = rank.preview();
    return [el('div', { class: 'rank__message-head' }, el('h4', { class: 'rank__sub rank__sub--plain', text: t('rank.message.title') }),
      el('span', { class: 'rank__chips' },
        el('span', { class: 'rank__chip', text: t('rank.chip.models', { count: info.models, n: fmt.full(info.models) }) }),
        el('span', { class: 'rank__chip', text: bytes(info.bytes) }))),
    el('pre', { class: 'rank__json', role: 'region', tabindex: '0', 'aria-label': t('rank.message.label'), text: info.text }),
    p('rank__fine', 'rank.message.note')];
  }
  function messageDetails(rank) {
    const details = el('details', { class: 'rank__details', open: keep.json },
      el('summary', { class: 'rank__summary', tabindex: '0', dataset: { key: 'json' } }, el('span', { class: 'rank__summary-text', text: t('rank.message.show') })), ...message(rank));
    // 접힌 동안에는 안의 상자가 포커스를 받지 않게 한다(받는 것처럼 보이면 뼈대가 포커스를 잃는다)
    const pre = details.querySelector('.rank__json');
    const sync = () => { keep.json = details.open; if (details.open) pre.setAttribute('tabindex', '0'); else pre.removeAttribute('tabindex'); };
    sync(); details.addEventListener('toggle', sync);
    return details;
  }

  // 머리에 둥근 표지가 붙은 안내 카드 (꺼짐 · 오류 · 철회함)
  const notice = (cls, mark, ...children) => card(`rank__card--notice ${cls}`, el('span', { class: 'rank__badge', 'aria-hidden': 'true' }, icon(mark)), el('div', { class: 'rank__notice-body' }, ...children));

  function off(body) {
    body.append(p('rank__lead', 'rank.about'), notice('rank__card--quiet', SHIELD, h('rank.off.title'), p('rank__text', 'rank.unavailable')));
  }

  function intro(body, rank) {
    const blocked = rank.blocker(), info = rank.preview(), minGroup = fmt.full(5);
    const facts = (cls, titleKey, ...children) => card(cls, h(titleKey), ...children);
    body.append(p('rank__lead', 'rank.about'));
    if (rank.mock) body.append(p('rank__banner', 'rank.mock'));
    const why = blocked ? t(`rank.block.${blocked}`, { date: fmt.date(info.until) }) : rank.error ? errorText(rank) : null, whyId = 'rank-consent-why';
    // 참여가 끝난 까닭(다른 탭에서 철회 · 서버에 자료 없음)은 맨 위에서 먼저 알린다
    const ended = !blocked && ['gone', 'left'].includes(rank.error?.code);
    if (ended) body.append(el('div', { class: 'rank__notice', role: 'alert' }, el('p', { class: 'rank__notice-text', text: why })));
    body.append(facts('rank__card--sent', 'rank.intro.sent.title',
      info.models ? p('rank__text', 'rank.intro.sent.text', { date: fmt.date(info.until) }) : null, p('rank__text', 'rank.intro.sent.only'), p('rank__text', 'rank.intro.sent.names'),
      ...(info.models ? message(rank) : [])));
    body.append(el('div', { class: 'rank__cols' },
      facts('', 'rank.intro.stored.title', p('rank__text', 'rank.intro.stored.text'), list('ol', 'rank__list--rules', ['id', 'model', 'tokens', 'day'].map((k) => `rank.intro.stored.${k}`))),
      facts('', 'rank.intro.ip.title', p('rank__text', 'rank.intro.ip.text')),
      facts('', 'rank.intro.delete.title', list('ul', 'rank__list--dots', ['press', 'auto', 'history', 'lost'].map((k) => `rank.intro.delete.${k}`))),
      facts('', 'rank.intro.later.title', list('ul', 'rank__list--dots', ['manual', 'ask', 'estimate', 'public'].map((k) => `rank.intro.later.${k}`), { n: minGroup }))));
    const go = button('primary', [icon(SHIELD), t('rank.intro.consent')], act(() => rank.consent()), { primary: true, disabled: Boolean(blocked) });
    if (why && !ended) go.setAttribute('aria-describedby', whyId);
    body.append(el('div', { class: 'rank__cta' }, go,
      el('div', { class: 'rank__cta-notes' },
        why && !ended ? el('p', { class: 'rank__why', id: whyId, role: blocked ? null : 'alert', text: why }) : null,
        p('rank__fine', 'rank.intro.nothing'),
        rank.host ? p('rank__fine', 'rank.intro.host', { host: rank.host }) : null,
        p('rank__fine', 'rank.intro.operator', { operator: OPERATOR, contact: CONTACT }))));
  }

  function sending(body, rank) {
    body.append(el('div', { class: 'rank__wait', role: 'status', tabindex: '-1', dataset: { focus: '1' } },
      el('span', { class: 'rank__pulse', 'aria-hidden': 'true' }),
      p('rank__wait-text', `rank.sending.${rank.busy ?? 'read'}`)));
  }

  function failed(body, rank) {
    const { code, during } = rank.error ?? {};
    const leaving = during === 'withdraw', sentSome = during === 'consent' || during === 'update';
    body.append(notice('rank__card--alert', WARN,
      el('h3', { class: 'rank__h', tabindex: '-1', dataset: { focus: '1' }, text: t(leaving ? 'rank.error.withdraw.title' : 'rank.error.title') }),
      el('p', { class: 'rank__text', role: 'alert', text: errorText(rank) }),
      sentSome && (code === 'offline' || code === 'server') ? p('rank__fine', 'rank.error.maybeStored') : null,
      el('div', { class: 'rank__actions' },
        leaving || RETRY.includes(code) ? button('primary', t('rank.action.retry'), act(() => retry(rank)), { primary: true }) : null,
        // 거절당했으면 이번에 저장된 것은 없다: "지우기"가 아니라 "그만두기"라고 적는다 (하는 일은 같다: 혹시 전에 도착한 것이 있으면 지우고 ID 를 잊는다)
        !leaving ? button('withdraw', t(code === 'rejected' ? 'rank.action.stop' : 'rank.action.withdraw'), act(() => rank.withdraw())) : null)));
  }

  function withdrawn(body, rank) {
    body.append(notice('rank__card--done', DONE,
      el('h3', { class: 'rank__h', tabindex: '-1', dataset: { focus: '1' }, text: t('rank.withdrawn.title') }),
      p('rank__text', rank.mock ? 'rank.withdrawn.mock' : 'rank.withdrawn.text'),
      rank.mock ? null : p('rank__fine', 'rank.withdrawn.local'),
      el('div', { class: 'rank__actions' }, button('primary', t('rank.action.again'), act(() => rank.reset())))));
  }

  // 상위 1 % (왼쪽, 많이 쓰는 쪽) … 99 % (오른쪽) 위에 내 자리와 그 띠
  function scale(v) {
    const at = (x) => `${(x * 100).toFixed(2)}%`;
    const vars = percentTexts(fmt, v);
    const wide = v.hi - v.lo >= 0.16; // 띠가 좁으면 양 끝 숫자가 겹친다: 문장에만 적는다
    return el('div', { class: 'rank__scale', role: 'img', 'aria-label': t('rank.scale.label', vars) },
      el('div', { class: 'rank__ticks', 'aria-hidden': 'true' },
        wide ? el('span', { class: 'rank__tick', style: { insetInlineStart: at(v.lo) }, text: vars.lo }) : null,
        wide ? el('span', { class: 'rank__tick', style: { insetInlineStart: at(v.hi) }, text: vars.hi }) : null),
      el('div', { class: 'rank__track', 'aria-hidden': 'true' },
        el('span', { class: 'rank__band', style: { insetInlineStart: at(v.lo), width: at(Math.max(v.hi - v.lo, 0.004)) } }),
        el('span', { class: 'rank__mark', style: { insetInlineStart: at(v.top) } })),
      el('div', { class: 'rank__ends', 'aria-hidden': 'true' }, el('span', { text: t('rank.scale.heavy') }), el('span', { text: t('rank.scale.light') })));
  }

  // 모델 비율: 왼쪽에 참여자(아직 이름을 공개할 수 없으면 공개 리더보드), 오른쪽에 이 리포트의 것
  function shares(rank) {
    const own = rank.own(), until = rank.preview().until;
    const fromPublic = !(rank.standing.models?.length > 0);
    const world = shareRows(fromPublic ? rank.reference.models : rank.standing.models, 'model', { limit: HEAD_ROWS, mine: own.models });
    const mine = shareRows(own.models, 'model', { limit: OWN_ROWS });
    const max = Math.max(0.01, ...world.head.map((r) => r.share), ...mine.head.map((r) => r.share));
    const row = (r) => el('li', { class: 'rank__row' },
      el('span', { class: 'rank__name' }, el('span', { class: 'rank__name-text', text: r.other ? t('rank.other.model') : r.id }), r.mine ? el('span', { class: 'rank__mine', text: t('rank.shares.mine') }) : null),
      el('span', { class: 'rank__pct num', text: fmt.percent(r.share, shareDigits(r.share)) }),
      el('span', { class: 'rank__bar', 'aria-hidden': 'true' }, el('span', { class: 'rank__fill', style: { width: `${Math.max(0.6, (r.share / max) * 100).toFixed(2)}%` } })));
    const column = (variant, titleKey, note, rows, source = null) => {
      const more = rows.rest.length ? el('details', { class: 'rank__more', open: keep.more && variant !== 'you' },
        el('summary', { class: 'rank__summary rank__summary--more', tabindex: '0', dataset: { key: `more-${variant}` }, text: t('rank.shares.more', { n: fmt.full(rows.rest.length) }) }),
        el('ul', { class: 'rank__rows' }, rows.rest.map(row))) : null;
      if (variant !== 'you') more?.addEventListener('toggle', () => { keep.more = more.open; });
      return el('div', { class: `rank__col rank__col--${variant}` },
        el('h4', { class: 'rank__sub', text: t(titleKey) }),
        el('p', { class: 'rank__fine', text: note }),
        rows.head.length ? el('ul', { class: 'rank__rows' }, rows.head.map(row)) : null, more,
        source ? el('p', { class: 'rank__fine rank__source', text: source }) : null);
    };
    return el('section', { class: 'rank__section' }, h('rank.models.title'), el('div', { class: 'rank__cols rank__cols--shares' },
      column(fromPublic ? 'public' : 'world', fromPublic ? 'rank.shares.public' : 'rank.shares.participants',
        fromPublic ? t(rank.mock ? 'rank.shares.publicMock' : 'rank.shares.publicNote', { date: fmt.date(rank.reference.asOf) }) : t('rank.shares.note'), world,
        fromPublic && rank.reference.source ? t('rank.shares.source', { source: rank.reference.source }) : null),
      column('you', 'rank.shares.you', own.total > 0 ? t('rank.shares.youNote', { date: fmt.date(until) }) : t(rank.blocker() === 'filled' ? 'rank.shares.youFilled' : 'rank.shares.youEmpty'), mine)));
  }

  // 보관된 숫자와 이 리포트의 숫자: 같으면 그렇다고 하고, 다르면 바꾸는 단추를 보낼 내용과 함께 보여 준다
  function figures(rank, busy) {
    if (rank.current) return card('rank__card--json', p('rank__text', 'rank.update.same'), messageDetails(rank));
    const info = rank.preview(), blocked = rank.blocker();
    return card('rank__card--update', h('rank.update.title'),
      blocked ? el('p', { class: 'rank__why', text: t(`rank.block.${blocked}`, { date: fmt.date(info.until) }) }) : p('rank__text', 'rank.update.text'),
      ...(info.models ? message(rank) : []),
      blocked ? null : el('div', { class: 'rank__actions' }, button('update', t('rank.update.action'), act(() => rank.update()), { disabled: busy })));
  }

  function ready(body, rank) {
    const stats = rank.standing, v = percentView(stats), info = rank.preview(), people = participantsView(stats), busy = rank.status === 'sending';
    if (rank.mock) body.append(p('rank__banner', 'rank.mock'));
    if (busy) body.append(el('p', { class: 'rank__status', role: 'status', text: t(`rank.sending.${rank.busy ?? 'read'}`) }));
    if (rank.error) {
      body.append(el('div', { class: 'rank__notice', role: 'alert' }, el('p', { class: 'rank__notice-text', text: errorText(rank) }),
        RETRY.includes(rank.error.code) ? button('primary', t('rank.action.retry'), act(() => retry(rank))) : null));
    }
    if (!rank.mock && !rank.current) {
      body.append(el('p', { class: 'rank__other', text: t('rank.update.other', { stored: fmt.compact(stats.tokens), mine: fmt.compact(info.total), date: fmt.date(info.until) }) }));
    }
    const stat = (label, value) => el('div', { class: 'stat rank__stat' }, el('dt', { class: 'stat__label', text: label }), el('dd', { class: 'stat__value', text: value }));
    // 순위를 매긴 숫자는 순위 바로 옆에 둔다: 이 리포트의 것이 아니면 "보관된 합계"라고 적는다
    const mine = el('dl', { class: 'rank__own' },
      el('dt', { class: 'rank__own-label', text: t(rank.current ? 'rank.stat.mine' : 'rank.stat.stored') }),
      el('dd', { class: 'rank__own-value', text: t('rank.stat.tokens', { count: fmt.count(stats.tokens), n: fmt.compact(stats.tokens) }) }),
      rank.sentOn ? el('dd', { class: 'rank__own-sub', text: t('rank.stat.sent', { date: fmt.date(rank.sentOn) }) }) : null);
    if (v) {
      const sample = stats.sample > 0 ? stats.sample : people.n, n = fmt.full(sample);
      const note = rank.mock ? t('rank.note.mock')
        : stats.basis === 'prior' ? t('rank.note.prior') : t(`rank.note.${stats.basis}`, { count: sample, n });
      body.append(el('section', { class: `rank__hero${v.estimate ? ' rank__hero--estimate' : ''}` },
        p('rank__eyebrow', 'rank.who'),
        el('div', { class: 'rank__hero-main' },
          el('div', { class: 'rank__hero-text' },
            el('h3', { class: 'rank__headline', tabindex: '-1', dataset: { focus: '1' } },
              el('span', { class: 'rank__top', text: t('rank.top', { percent: percentTexts(fmt, v).top }) }),
              v.estimate ? el('span', { class: 'rank__tag', text: t('rank.estimateTag') }) : null),
            el('p', { class: 'rank__sentence', text: sentenceOf(v) })),
          mine),
        scale(v),
        el('p', { class: 'rank__basis', text: note })));
    } else body.append(el('section', { class: 'rank__hero rank__hero--plain' }, mine));
    // 참여자 수와 계산한 날은 서버가 준 값이다: mock 에는 없다
    if (!rank.mock) {
      body.append(el('dl', { class: 'stats rank__stats' },
        stat(t('rank.stat.participants'), t(people.few ? 'rank.stat.fewerThan' : 'rank.stat.atLeast', { n: fmt.full(people.n) })),
        stat(t('rank.stat.updated'), stats.asOf ? fmt.date(stats.asOf.slice(0, 10)) : t('rank.stat.notYet'))));
    }
    if (!rank.mock) body.append(figures(rank, busy));
    body.append(shares(rank));
    body.append(el('ul', { class: 'rank__notes' },
      rank.mock ? null : el('li', { text: stats.asOf ? t('rank.rule.daily', { date: fmt.date(stats.asOf.slice(0, 10)) }) : t('rank.rule.none') }),
      el('li', { text: t('rank.rule.group', { n: fmt.full(stats.minGroup > 0 ? stats.minGroup : 5) }) }),
      rank.mock ? null : el('li', { text: t('rank.rule.delay') }),
      rank.cached && !busy ? el('li', { text: t('rank.rule.cached') }) : null));

    // 철회는 한 번 더 묻는다 (지우면 같은 ID 로 되돌릴 수 없다)
    const confirm = el('div', { class: 'rank__confirm', hidden: true },
      p('rank__text', 'rank.action.confirm.text'),
      el('div', { class: 'rank__actions' },
        button('confirm', t('rank.action.confirm.yes'), act(() => rank.withdraw()), { danger: true }),
        button('cancel', t('rank.action.confirm.no'), () => { confirm.hidden = true; ask.hidden = false; ask.focus(); })));
    const ask = rank.mock
      ? button('withdraw', t('rank.action.leave'), () => { rank.withdraw(); keep.focus = true; rank.reset(); }) // 지울 것이 없다: 묻지 않고 처음 화면으로
      : button('withdraw', t('rank.action.withdraw'), () => { confirm.hidden = false; ask.hidden = true; confirm.querySelector('button').focus(); confirm.scrollIntoView?.({ block: 'nearest' }); });
    body.append(el('div', { class: 'rank__foot' },
      el('div', { class: 'rank__actions' }, rank.mock ? null : button('refresh', t('rank.action.refresh'), () => rank.check(), { disabled: busy }), ask),
      rank.mock ? null : confirm));
  }

  const SCREENS = { off, intro, sending, error: failed, withdrawn, ready };
  app.ui.registerPanel({
    id: 'rank', size: 'full', title: () => t('rank.title'),
    render(body) {
      const rank = app.rank, screen = screenOf(rank);
      queueMicrotask(() => rank?.visit?.()); // 전에 참여한 브라우저면 처음 한 번 순위를 묻는다 (사용량은 보내지 않는다)
      const root = el('div', { class: `rank rank--${screen}` });
      body.append(root);
      SCREENS[screen](root, rank);
      const changed = keep.screen != null && keep.screen !== screen;
      keep.screen = screen;
      // 다른 화면에서 동의 전 화면으로 돌아왔으면 포커스를 첫머리에 둔다 (동의 단추에 두면 Enter 두 번에 자료가 나간다)
      if (screen === 'intro' && changed && keep.focus) { const lead = root.querySelector('.rank__lead'); lead.setAttribute('tabindex', '-1'); lead.dataset.focus = '1'; }
      if (keep.focus) {
        if (screen !== 'sending') keep.focus = false;
        // 뼈대가 포커스와 스크롤을 되돌린 다음에 옮긴다. 단추를 눌러 화면이 바뀌었으면 새 화면을 맨 위부터 보여 준다.
        queueMicrotask(() => {
          if (!root.isConnected) return;
          if (changed) for (let node = root.parentNode; node; node = node.parentNode) if (node.scrollTop > 0) node.scrollTop = 0;
          // 뼈대는 되돌릴 곳이 없으면 닫기 단추에 포커스를 둔다: 패널 안(머리 포함)에 있을 때만 새 화면의 첫머리로 옮긴다
          const active = document.activeElement;
          if (active === document.body || (body.parentNode ?? body).contains(active)) root.querySelector('[data-focus]')?.focus({ preventScroll: true });
        });
      }
    },
  });

  // 화면이 바뀌면 낭독기에 알린다 (패널이 열려 있을 때만)
  app.bus.on('rank', () => {
    const rank = app.rank, screen = screenOf(rank);
    const mark = `${screen}:${rank.busy ?? ''}:${rank.status}`;
    if (mark === keep.spoken) return;
    keep.spoken = mark;
    if (app.ui.panelOpen() !== 'rank') return;
    const v = screen === 'ready' && rank.status === 'ready' ? percentView(rank.standing) : null;
    if (v) app.ui.announce(sentenceOf(v));
    else if (screen === 'sending') app.ui.announce(t(`rank.sending.${rank.busy ?? 'read'}`));
    else if (screen === 'withdrawn') app.ui.announce(t(rank.mock ? 'rank.withdrawn.mock' : 'rank.withdrawn.text'));
  });
}
