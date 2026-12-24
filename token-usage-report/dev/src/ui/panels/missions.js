// 여권 끝의 "비밀 임무" (MISSIONS.md). passport.js 가 missionSection(app) 을 한 번 부르고, 닫을 때 close() 를 부른다.
//   찾기 전   수수께끼 한 줄과 일곱 손님의 윤곽선. 임무의 수수께끼는 접혀 있다: 읽고 싶은 사람만 편다
//   찾은 뒤   임무마다 우표 하나: 마치기 전에는 물음표와 수수께끼, 마치면 불 켜진 그림 · 이름 · 무엇이었는지
//   맨 아래   승무원 이름을 적는 칸(이 브라우저에만 남는다) · 모두 마치면 줄을 무지개색으로 바꾸는 스위치 · 모두 잊기(한 번 더 묻는다)
// 그림(캔버스)은 장식이고 같은 내용이 글자로 옆에 있다. 불이 들어오는 것과 손 흔드는 것은 그림마다 한 번, 화면에 보이기 시작할 때다.
import { el, icon, clear } from '../../util/dom.js';
import { REPO_URL } from '../../data/links.js';
import CREW from '../../data/crew.json' with { type: 'json' };
import { LAST, VISITORS, crewName, findCrew, isGithubName, started } from '../../missions/rules.js';
import { drawGuest, drawMark } from '../../missions/marks.art.js';

const BLEED = 1.16, IGNITE_MS = 1100, WAVE_MS = 1700, STAGGER_MS = 90;
const OPEN = 'M10 5.500H5.500v13h13V14M14 5h5v5M19 5l-8.500 8.500';
const shown = new Set(); // 이미 불을 켜 보인 그림: 언어가 바뀌거나 다시 들어와도 되풀이하지 않는다

export function missionSection(app) {
  const { t, fmt, missions } = app, calm = app.frozen || app.reducedMotion || typeof IntersectionObserver !== 'function';
  const node = el('section', { class: 'passport__section missions', 'aria-labelledby': 'missions-title', hidden: true });
  let arts = [], asking = false, said = null, riddles = false, stale = false, closed = false;
  const name = (id) => t(`missions.m.${id}.name`), key = `missions.visitor.`;

  // ── 그림
  const opts = { x: 0, y: 0, size: 0, ignite: 1, caught: false, wave: 0 };
  function art(id, kind, draw, item, lit, ms) {
    const canvas = el('canvas', { class: `missions__art missions__art--${kind}`, 'aria-hidden': 'true' }), fresh = lit && !calm && !shown.has(id);
    arts.push({ id, canvas, ctx: canvas.getContext('2d'), draw, item, lit, ms, k: fresh ? 0 : 1, start: -1, queued: false, px: 0 });
    return canvas;
  }
  function paint(a) {
    if (!a.ctx || !a.px) return;
    a.ctx.clearRect(0, 0, a.px, a.px);
    opts.x = a.px / 2; opts.y = a.px / 2; opts.size = a.px / BLEED; opts.ignite = a.k; opts.wave = a.k < 1 ? a.k : 0; opts.caught = a.lit;
    a.draw(a.ctx, a.item, opts);
  }
  function paintAll() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const a of arts) {
      const wide = a.canvas.clientWidth;
      if (!wide) continue; // 접혀 있다: 펼치면 다시 불린다
      const px = Math.max(16, Math.round(wide * dpr));
      if (a.px === px && a.canvas.width === px) continue;
      a.px = px; a.canvas.width = px; a.canvas.height = px;
      paint(a);
    }
  }
  let raf = 0, last = -Infinity;
  function tick(now) {
    raf = 0;
    let busy = false;
    for (let i = 0; i < arts.length; i++) {
      const a = arts[i];
      if (!a.queued || a.k >= 1) continue;
      if (a.start < 0) { a.start = Math.max(now, last + STAGGER_MS); last = a.start; }
      a.k = Math.min(1, Math.max(0, (now - a.start) / a.ms));
      if (a.k > 0) paint(a);
      if (a.k < 1) busy = true;
    }
    if (busy) raf = requestAnimationFrame(tick);
  }
  const seen = calm ? null : new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const a = arts.find((x) => x.canvas === entry.target);
      seen.unobserve(entry.target);
      if (a && !a.queued) { a.queued = true; shown.add(a.id); }
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }, { threshold: 0.4 });
  // 크기가 정해지는 때(처음 · 창 크기 · 접힌 것을 펼칠 때)에만 다시 잰다
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(paintAll) : null;
  sized?.observe(node);

  // ── 조각
  const text = (cls, body, props = {}) => el('p', { class: cls, ...props, text: body });
  const button = (id, label, onclick, props = {}) => el('button', { type: 'button', class: 'btn missions__button', dataset: { key: `missions-${id}` }, onclick, text: label, ...props });

  function guests() {
    const met = VISITORS.filter((id) => missions.has(id)).length;
    return [
      el('ul', { class: 'missions__guests', 'aria-label': t('missions.guests.label') }, VISITORS.map((id) => {
        const caught = missions.has(id), who = caught && t.has(`${key}${id}.name`) ? t(`${key}${id}.name`) : null;
        return el('li', { class: `missions__guest${caught ? ' is-met' : ''}` }, art(`guest:${id}`, 'guest', drawGuest, id, caught, WAVE_MS),
          el('span', { class: who ? 'missions__guest-name' : 'sr-only', text: who ?? t('missions.guests.unseen') }));
      })),
      text('missions__tally', t('missions.guests.tally', { count: met, n: fmt.full(met), total: fmt.full(VISITORS.length) })),
      ...(met > 0 && met < VISITORS.length ? [text('missions__order', t('missions.guests.order'))] : []), // 하나라도 만난 사람에게만: 나머지를 어디쯤에서 찾을지
    ];
  }

  // 임무 하나. 마치기 전에는 수수께끼뿐이고, 셀 수 있는 임무는 지금까지의 수를 함께 적는다
  function card(m) {
    const done = m.tier > 0, tiers = m.goals.length, steps = done && tiers > 1, next = steps && !m.full ? m.goals[m.tier] : null;
    const have = m.have > 0 && (tiers > 1 || !done) && t.has(`missions.m.${m.id}.have`) ? t(`missions.m.${m.id}.have`, { count: m.have, n: fmt.full(m.have) }) : null;
    const gold = done && m.id === LAST;
    return el('li', { class: `missions__card missions__card--${m.id}${done ? ' is-done' : ''}${gold ? ' missions__card--gold' : ''}` },
      art(`mark:${m.id}:${m.tier}`, 'mark', drawMark, { id: m.id, tier: m.tier, tiers }, done, IGNITE_MS),
      el('div', { class: 'missions__text' },
        done ? el('h4', { class: 'missions__name', text: name(m.id) }) : null,
        done ? text('missions__what', t(`missions.m.${m.id}.text`)) : text('missions__riddle', t(`missions.riddle.${m.id}`)),
        have ? text('missions__have', have) : null,
        steps ? el('p', { class: 'missions__meta' },
          el('span', { class: 'missions__tier', text: t('passport.tier.of', { tier: fmt.full(m.tier), total: fmt.full(tiers) }) }),
          next === null ? null : el('span', { text: t('missions.next', { target: t(`missions.m.${m.id}.target`, { count: next, n: fmt.full(next) }) }) })) : null,
        m.id === 'crew' ? crew(m) : null,
        gold && app.engine?.ok ? shimmer() : null,
      ),
    );
  }

  // 승무원: 이름을 이 리포트에 든 명단과 견준다. 아무 데도 묻지 않는다
  function crew(m) {
    const mine = findCrew(missions.state.notes.crew, CREW), box = el('div', { class: 'missions__crew' });
    if (mine) {
      box.append(text('missions__found', t('missions.crew.found', { name: mine.github }), { tabindex: '-1', dataset: { key: 'missions-found' } }));
      if (app.engine?.ok && app.explore && missions.star) box.append(button('star', t('missions.crew.go'), () => missions.star(mine)));
    } else {
      const input = el('input', { class: 'field__control missions__input', id: 'missions-crew', type: 'text', dir: 'ltr', maxlength: '40', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-describedby': 'missions-crew-said missions-crew-note', dataset: { key: 'missions-crew' } });
      input.value = missions.state.notes.crew;
      const result = text('missions__said', said ? t(said) : '', { id: 'missions-crew-said', role: 'status', hidden: !said });
      const check = (e) => {
        e.preventDefault();
        const typed = crewName(input.value), good = isGithubName(typed);
        said = typed && !good ? 'missions.crew.bad' : typed && !findCrew(typed, CREW) ? 'missions.crew.none' : null;
        if (said) { result.hidden = false; result.textContent = t(said); input.setAttribute('aria-invalid', String(!good)); }
        if (good || !typed) missions.remember('crew', typed);
      };
      box.append(el('form', { class: 'missions__form', novalidate: true, onsubmit: check },
        el('label', { class: 'field__label missions__label', for: 'missions-crew', text: t('missions.crew.label') }), input,
        el('button', { type: 'submit', class: 'btn missions__button', dataset: { key: 'missions-check' }, text: t('missions.crew.check') })),
      result, text('missions__note', t('missions.crew.note'), { id: 'missions-crew-note' }));
    }
    box.append(el('p', { class: 'missions__meta' },
      el('a', { class: 'missions__link', href: REPO_URL, target: '_blank', rel: 'noopener noreferrer', title: t('missions.crew.joinHint'), dataset: { key: 'missions-join' } }, el('span', { text: t('missions.crew.join') }), icon(OPEN)),
      el('span', { text: t('missions.crew.count', { count: CREW.length, n: fmt.full(CREW.length) }) })));
    return box;
  }

  function shimmer() {
    const input = el('input', { class: 'settings__switch missions__switch', id: 'missions-shimmer', type: 'checkbox', role: 'switch', 'aria-describedby': 'missions-shimmer-note', dataset: { key: 'missions-shimmer' },
      onchange: () => { missions.shimmer = input.checked; app.engine.requestRender(); } });
    input.checked = missions.shimmer;
    return el('div', { class: 'missions__shimmer' }, el('label', { class: 'missions__switch-label', for: 'missions-shimmer', text: t('missions.reward.shimmer') }), input, text('missions__note', t('missions.reward.note'), { id: 'missions-shimmer-note' }));
  }

  // 모두 잊기: 되돌릴 수 없으니 한 번 더 묻는다
  function reset() {
    if (!asking) return el('div', { class: 'missions__reset' }, el('button', { type: 'button', class: 'missions__quiet', dataset: { key: 'missions-reset' }, onclick: () => { asking = true; draw('missions-keep'); }, text: t('missions.reset.open') }));
    return el('div', { class: 'missions__reset', role: 'group', 'aria-labelledby': 'missions-reset-ask' },
      text('missions__ask', t('missions.reset.ask'), { id: 'missions-reset-ask' }),
      el('div', { class: 'missions__actions' },
        button('forget', t('missions.reset.yes'), () => { asking = false; said = null; riddles = false; shown.clear(); missions.reset(); draw('missions-title'); app.ui.announce(t('missions.reset.done')); app.ui.toast(t('missions.reset.done')); }),
        button('keep', t('missions.reset.no'), () => { asking = false; draw('missions-reset'); })));
  }

  // ── 화면. focus: 그린 뒤 포커스를 둘 곳(data-key), 없으면 있던 곳을 지킨다
  function draw(focus = null) {
    stale = false;
    const list = missions.list?.() ?? [], state = missions.state, any = started(state);
    node.hidden = !list.length || (!app.engine?.ok && !any && !list.some((m) => m.id === 'crew'));
    if (node.hidden) return;
    const held = node.contains(document.activeElement) ? document.activeElement.dataset.key : null, typed = node.querySelector('#missions-crew')?.value;
    for (const a of arts) seen?.unobserve(a.canvas);
    arts = [];
    clear(node);
    const others = list.filter((m) => m.id !== LAST && (!m.bonus || m.tier > 0)), done = others.filter((m) => m.tier > 0).length;
    const cards = el('ul', { class: 'missions__cards' }, list.map(card));
    node.append(
      el('header', { class: 'passport__section-head' },
        el('h3', { class: 'passport__section-title missions__title', id: 'missions-title', tabindex: '-1', dataset: { key: 'missions-title' }, text: t('missions.title') }),
        any ? text('passport__section-count', t('missions.count', { n: fmt.full(done), total: fmt.full(others.length) })) : null),
      text('passport__lede', t('missions.about')),
      ...(app.engine?.ok || state.seen.length ? guests() : []),
    );
    if (any) node.append(cards, reset());
    else node.append(el('details', { class: 'missions__riddles', open: riddles, ontoggle: (e) => { riddles = e.target.open; paintAll(); } }, el('summary', { class: 'missions__summary', dataset: { key: 'missions-riddles' }, text: t('missions.riddles.show') }), cards));
    const input = node.querySelector('#missions-crew');
    if (input && typed) input.value = typed;
    paintAll();
    if (seen) for (const a of arts) if (a.k < 1) seen.observe(a.canvas);
    const to = focus ?? held;
    if (to) (node.querySelector(`[data-key="${to}"]`) ?? node.querySelector('[data-key="missions-found"]') ?? node.querySelector('#missions-title'))?.focus({ preventScroll: focus === null });
  }
  // 한 번에 여러 가지가 바뀌어도(이름을 적음 → 임무를 마침) 한 번만 다시 그린다
  const off = app.bus.on('missions', () => { if (!stale) { stale = true; queueMicrotask(() => { if (stale && !closed) draw(); }); } });
  draw();
  return { node, close() { closed = true; off(); seen?.disconnect(); sized?.disconnect(); if (raf) cancelAnimationFrame(raf); } };
}
