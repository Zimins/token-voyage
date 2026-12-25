// 여권 패널(모드): 표지(가장 먼 스탬프 · 다음 목적지와 남은 양) → 스탬프(닿은 것 · 다음 · 잠긴 실루엣) → 배지 → 요약 카드.
// 그림(캔버스)은 장식이고 aria-hidden 이다: 스탬프와 배지마다 같은 내용을 글자로 옆에 둔다.
// 불이 들어오는 움직임은 이 모드에 들어왔을 때 한 번, 화면에 보이기 시작한 그림부터. 고정 상태(freeze)와 움직임 줄이기에서는 켜진 모습만 그린다.
import { el, icon } from '../../util/dom.js';
import { buildStamps, drawStamp } from '../../passport/stamps.js';
import { evaluateBadges } from '../../passport/badges.js';
import { drawBadge } from '../../passport/badges.art.js';
import { stageName, stampText, tokensText, historyIncomplete, dateAbout } from '../../passport/stamps.text.js';
import { badgeText } from '../../passport/badges.text.js';
import { renderShareCard } from '../share.js';
import { missionSection } from './missions.js';

const BLEED = 1.16; // 캔버스는 그림보다 조금 크다: 네온 번짐이 가장자리에서 잘리지 않게
const IGNITE_MS = 1100, STAGGER_MS = 70;
let played = false; // 이번에 여권 모드에 들어와서 점화를 이미 보여 주었는가 (언어·기간이 바뀌어 다시 그릴 때는 되풀이하지 않는다)

const CARD_WIDTH = 230; // 요약 카드 미리보기의 폭(CSS px). passport.css 의 .passport__card-image 와 같은 값.

// 요약 카드 미리보기: 공유 모듈이 아직 없거나 깨져도 여권은 선다. 빈 캔버스(아직 그리지 않는 구현)는 없는 것으로 본다.
// 받은 캔버스를 그대로 붙이지 않고 작은 캔버스에 옮겨 그린다: 공유 모듈이 같은 캔버스를 다른 곳에서도 쓸 수 있다.
function sharePreview(app) {
  let card = null;
  try { card = renderShareCard(app, { size: '4:5' }); } catch (e) { console.error('[passport] share card', e); return null; }
  if (!card || typeof card.getContext !== 'function' || !(card.width > 0) || !(card.height > 0)) return null;
  try {
    const probe = document.createElement('canvas');
    probe.width = 24; probe.height = 30;
    const seen = probe.getContext('2d', { willReadFrequently: true });
    seen.drawImage(card, 0, 0, probe.width, probe.height);
    const { data } = seen.getImageData(0, 0, probe.width, probe.height);
    let blank = true;
    for (let i = 3; i < data.length && blank; i += 4) if (data[i] !== 0) blank = false;
    if (blank) return null;
    const preview = document.createElement('canvas');
    preview.width = Math.min(card.width, Math.round(CARD_WIDTH * Math.min(window.devicePixelRatio || 1, 2)));
    preview.height = Math.round((preview.width * card.height) / card.width);
    const ctx = preview.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(card, 0, 0, preview.width, preview.height);
    return preview;
  } catch (e) { console.error('[passport] share card', e); return null; }
}

export function init(app) {
  app.bus.on('mode', ({ mode }) => { if (mode !== 'passport') played = false; });

  app.ui.registerPanel({
    id: 'passport', size: 'full', title: () => app.t('passport.title'),
    render(body) {
      const { t, fmt, model, journey } = app;
      const stamps = buildStamps(journey);
      const badges = evaluateBadges(model, journey, { rank: app.rank?.stats ?? null, agentInfo: app.payload?.agentInfo ?? null, whole: app.settings.get('period') === app.periods[0] });
      const approx = historyIncomplete(model);
      // 기간을 고르면 줄이 그해 첫날 0에서 다시 시작한다: 표지와 안내문이 그 사실을 말한다.
      const period = app.settings.get('period');
      const year = /^\d{4}$/.test(period) ? fmt.year(period) : model.from ? fmt.year(model.from) : null;
      const reached = stamps.filter((s) => s.state === 'reached'), locked = stamps.filter((s) => s.state === 'locked');
      const next = stamps.find((s) => s.state === 'next') ?? null, current = reached.at(-1) ?? null;
      const earned = badges.filter((b) => b.earned);
      const animate = !played && !app.frozen && !app.reducedMotion && typeof IntersectionObserver === 'function' && typeof requestAnimationFrame === 'function';
      played = true;

      // ── 그림: 캔버스마다 { canvas, draw, item, lit(켜질 수 있는가), start(점화를 시작한 시각, -1 = 아직) }
      const arts = [];
      const art = (draw, item, lit, kind) => {
        const canvas = el('canvas', { class: `passport__art passport__art--${kind}`, 'aria-hidden': 'true' });
        arts.push({ canvas, ctx: canvas.getContext('2d'), draw, item, lit: lit && animate, start: -1, k: lit && animate ? 0 : 1, queued: false, withDate: false, px: 0 });
        return canvas;
      };
      const opts = { x: 0, y: 0, size: 0, ignite: 1, date: false };
      // 진행 막대(장식). 0 이면 채움을 두지 않는다: 아무것도 없는데 조금 찬 것처럼 보이면 안 된다.
      const bar = (share, thin = false) => el('div', { class: `passport__bar${thin ? ' passport__bar--thin' : ''}`, 'aria-hidden': 'true' },
        share > 0 ? el('span', { class: 'passport__bar-fill', style: { width: `${(Math.min(1, share) * 100).toFixed(2)}%` } }) : null);
      const paint = (a) => {
        if (!a.ctx || !a.px) return;
        a.ctx.clearRect(0, 0, a.px, a.px);
        opts.x = a.px / 2; opts.y = a.px / 2; opts.size = a.px / BLEED; opts.ignite = a.k; opts.date = a.withDate;
        a.draw(a.ctx, a.item, opts);
      };
      // 캔버스의 실제 픽셀 수를 화면 크기에 맞춘 뒤 모두 다시 그린다 (처음 · 창 크기가 바뀔 때). 점화 중에는 크기를 다시 재지 않는다.
      const paintAll = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (const a of arts) {
          const px = Math.max(16, Math.round((a.canvas.clientWidth || 96) * dpr));
          if (a.px !== px) { a.px = px; a.canvas.width = px; a.canvas.height = px; }
          paint(a);
        }
      };

      // ── 표지
      const shareButton = (key) => el('button', { type: 'button', class: 'btn passport__share', dataset: { key }, onclick: () => (app.share ? app.share.showImage() : app.ui.openPanel('share')) }, icon('share'), el('span', { text: t('passport.share') }));
      const hero = current ?? next ?? stamps[0] ?? null;
      const cover = el('section', { class: 'passport__cover', 'aria-labelledby': 'passport-cover-title' });
      // 제목 하나로 읽힌다: "지금까지 뽑은 내 줄 · 27,700킬로미터"
      if (hero) { const canvas = art(drawStamp, hero, hero.state === 'reached', 'hero'); arts.at(-1).withDate = true; cover.append(el('div', { class: 'passport__hero' }, canvas)); }
      const facts = el('div', { class: 'passport__facts' },
        el('h3', { class: 'passport__headline', id: 'passport-cover-title' },
          el('span', { class: 'passport__eyebrow', text: year ? t('passport.cover.eyebrow.period', { year }) : t('passport.cover.eyebrow') }), ' ',
          el('span', { class: 'passport__reach', text: fmt.distance(journey.reach.m, { long: true }) }),
        ),
        el('p', { class: 'passport__total', text: model.approximate ? t('passport.cover.approx', { count: fmt.count(journey.reach.tokens), n: fmt.compactLong(journey.reach.tokens) }) : model.lowerBound ? t('passport.cover.atLeast', { count: fmt.count(journey.reach.tokens), n: fmt.compactLong(journey.reach.tokens) }) : tokensText(app, journey.reach.tokens, true) }),
      );
      if (year) facts.append(el('p', { class: 'passport__period', text: t('passport.period.note', { year }) }));
      if (!(model.totals.total > 0)) facts.append(el('p', { class: 'passport__empty', text: t('passport.empty') }));
      if (current) {
        facts.append(el('p', { class: 'passport__line' },
          el('span', { class: 'passport__line-main', text: t('passport.cover.furthest', { stage: stageName(app, current.stage) }) }),
          current.date ? el('span', { class: 'passport__line-sub', text: t(dateAbout(model, current.date) ? 'passport.reachedAbout' : approx ? 'passport.reachedBy' : 'passport.reachedOn', { date: fmt.date(current.date) }) }) : null,
        ));
      }
      if (next) {
        const text = stampText(app, next);
        facts.append(el('div', { class: 'passport__next' },
          el('p', { class: 'passport__next-name', text: t('passport.cover.next', { stage: text.name }) }),
          bar(next.progress),
          el('p', { class: 'passport__next-have', text: t('passport.cover.have', { have: fmt.compact(journey.reach.tokens), need: fmt.compact(next.stage.tokens) }) }),
          el('p', { class: 'passport__next-gap' }, el('strong', { class: 'passport__next-togo', text: text.detail }), el('span', { class: 'passport__next-at', text: text.extra })),
        ));
      } else if (stamps.length) facts.append(el('p', { class: 'passport__line passport__line--done', text: t('passport.cover.complete') }));
      facts.append(el('div', { class: 'passport__actions' },
        shareButton('share-cover'),
        el('p', { class: 'passport__tally' },
          el('span', { text: t('passport.cover.stamps', { n: fmt.full(reached.length), total: fmt.full(stamps.length) }) }),
          el('span', { text: t('passport.cover.badges', { n: fmt.full(earned.length), total: fmt.full(badges.length) }) }),
        ),
      ));
      cover.append(facts);

      // ── 스탬프: 닿은 것(날짜) → 다음 것(남은 양) → 잠긴 것(실루엣과 거리만)
      const tile = (s) => {
        const text = stampText(app, s, { approx, about: dateAbout(model, s.date) });
        const isNext = s.state === 'next';
        // 닿은 스탬프: 타일에는 날짜만 보이고, 낭독기는 통문장("…에 도달")을 읽는다.
        return el('li', { class: `passport__stamp passport__stamp--${s.state}` },
          art(drawStamp, s, !isNext, 'stamp'),
          isNext ? el('span', { class: 'passport__chip', text: text.sr }) : null,
          el('span', { class: 'passport__stamp-name', text: text.name }),
          text.detail ? el('span', { class: `passport__stamp-detail${isNext ? ' passport__stamp-detail--gap' : ''}`, 'aria-hidden': isNext ? null : 'true', text: text.detail }) : null,
          !isNext && text.sr ? el('span', { class: 'sr-only', text: text.sr }) : null,
          text.extra ? el('span', { class: 'passport__stamp-detail', text: text.extra }) : null,
        );
      };
      const stampSection = el('section', { class: 'passport__section', 'aria-labelledby': 'passport-stamps-title' },
        el('header', { class: 'passport__section-head' },
          el('h3', { class: 'passport__section-title', id: 'passport-stamps-title', text: t('passport.stamps.title') }),
          el('p', { class: 'passport__section-count', text: t('passport.stamps.count', { n: fmt.full(reached.length), total: fmt.full(stamps.length) }) }),
        ),
        el('p', { class: 'passport__lede', text: t('passport.about') }),
        el('ol', { class: 'passport__stamps' }, reached.map(tile), next ? tile(next) : null),
      );
      if (locked.length) {
        stampSection.append(
          el('h4', { class: 'passport__sub', text: t('passport.locked.title') }),
          el('p', { class: 'passport__lede', text: t('passport.locked.count', { count: locked.length, n: fmt.full(locked.length) }) }),
          el('ol', { class: 'passport__locked' }, locked.map((s) => {
            const text = stampText(app, s);
            return el('li', { class: 'passport__lock' }, art(drawStamp, s, false, 'lock'), el('span', { class: 'sr-only', text: text.sr }), el('span', { class: 'passport__lock-at', 'aria-hidden': 'true', text: text.name }));
          })),
        );
      }
      if (model.claudeStats) stampSection.append(el('p', { class: 'passport__note', text: t('passport.history.stats', { from: fmt.date(model.claudeStats.from), to: fmt.date(model.claudeStats.to) }) }));
      else if (approx && model.claudeCompleteFrom && model.firstDate < model.claudeCompleteFrom) stampSection.append(el('p', { class: 'passport__note', text: t('passport.history.note', { date: fmt.date(model.claudeCompleteFrom) }) }));
      else if (approx) stampSection.append(el('p', { class: 'passport__note', text: t('data.note.gemini', { date: fmt.date(model.geminiCompleteFrom) }) })); // Gemini CLI만 지웠을 때

      // ── 배지: 얻은 것 먼저(규칙 순서), 그다음 아직인 것
      const card = (b) => {
        const text = badgeText(app, b, { approx, about: dateAbout(model, b.date) });
        return el('li', { class: `passport__badge${b.earned ? ' is-earned' : ''}${b.gold ? ' passport__badge--gold' : ''}` },
          art(drawBadge, b, b.earned, 'badge'),
          el('div', { class: 'passport__badge-text' },
            el('h4', { class: 'passport__badge-name' }, el('span', { text: text.name }), text.gold ? el('span', { class: 'passport__chip passport__chip--gold', text: text.gold }) : null),
            text.value ? el('p', { class: 'passport__badge-value', text: text.value }) : null,
            text.detail ? el('p', { class: 'passport__badge-detail', text: text.detail }) : null,
            text.note ? el('p', { class: 'passport__badge-detail', text: text.note }) : null,
            text.tier || text.date ? el('p', { class: 'passport__badge-meta' },
              text.tier ? el('span', { class: 'passport__badge-tier', text: text.tier }) : null,
              text.date ? el('span', { text: text.date }) : null,
            ) : null,
            b.next !== null ? bar(b.progress, true) : null,
            text.next ? el('p', { class: 'passport__badge-next', text: text.next }) : null,
          ),
        );
      };
      const badgeSection = el('section', { class: 'passport__section', 'aria-labelledby': 'passport-badges-title' },
        el('header', { class: 'passport__section-head' },
          el('h3', { class: 'passport__section-title', id: 'passport-badges-title', text: t('passport.badges.title') }),
          el('p', { class: 'passport__section-count', text: t('passport.badges.count', { n: fmt.full(earned.length), total: fmt.full(badges.length) }) }),
        ),
        el('ul', { class: 'passport__badges' }, earned.map(card), badges.filter((b) => !b.earned).map(card)),
      );

      // ── 요약 카드
      const picture = sharePreview(app);
      const cardSection = el('section', { class: 'passport__section passport__card', 'aria-labelledby': 'passport-card-title' },
        el('div', { class: 'passport__card-text' },
          el('h3', { class: 'passport__section-title', id: 'passport-card-title', text: t('passport.card.title') }),
          el('p', { class: 'passport__lede', text: t('passport.card.about') }),
          shareButton('share-card'),
        ),
      );
      if (picture) {
        picture.classList.add('passport__card-image');
        picture.setAttribute('role', 'img');
        picture.setAttribute('aria-label', t('passport.card.alt', { distance: fmt.distance(journey.reach.m, { long: true }), tokens: [model.approximate ? t('share.card.approx') : model.lowerBound ? t('share.card.atLeast') : '', fmt.compactLong(journey.reach.tokens)].filter(Boolean).join(' '), stage: current ? stageName(app, current.stage) : t('passport.card.noStamp') }));
        cardSection.append(picture);
      } else cardSection.append(el('p', { class: 'passport__card-blank', text: t('passport.card.pending') }));

      const missions = missionSection(app); // 맨 끝의 비밀 임무는 스스로 그리고 스스로 고친다
      body.append(el('div', { class: 'passport' }, cover, stampSection, badgeSection, cardSection, missions.node));
      paintAll();

      // ── 점화: 보이기 시작한 그림부터 차례로. 프레임마다 새로 만드는 것이 없도록 함수와 목록을 미리 둔다.
      let raf = 0, last = -Infinity, observer = null;
      const queue = [];
      const tick = (now) => {
        raf = 0;
        let busy = false;
        for (let i = 0; i < queue.length; i++) {
          const a = queue[i];
          if (a.k >= 1) continue;
          if (a.start < 0) { a.start = Math.max(now, last + STAGGER_MS); last = a.start; }
          const k = (now - a.start) / IGNITE_MS;
          a.k = k >= 1 ? 1 : k > 0 ? k : 0;
          if (k > 0) paint(a);
          if (a.k < 1) busy = true;
        }
        if (busy) raf = requestAnimationFrame(tick);
      };
      if (animate) {
        const byCanvas = new Map(arts.filter((a) => a.lit).map((a) => [a.canvas, a]));
        observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const a = byCanvas.get(entry.target);
            observer.unobserve(entry.target);
            if (a && !a.queued) { a.queued = true; queue.push(a); }
          }
          if (!raf && queue.length) raf = requestAnimationFrame(tick);
        }, { threshold: 0.3 });
        for (const a of byCanvas.values()) observer.observe(a.canvas);
      }
      const offResize = app.bus.on('resize', paintAll);

      return () => {
        missions.close();
        offResize();
        observer?.disconnect();
        if (raf) cancelAnimationFrame(raf);
      };
    },
  });
}
