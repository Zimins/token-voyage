// 요약 카드에 들어갈 내용(글자와 수치)을 app 상태에서 뽑는다. DOM · 캔버스를 쓰지 않는 순수 함수라 Node 에서 테스트한다.
// 그림은 share.draw.js 가 이 결과만 보고 그린다: 같은 app 상태(데이터 · 언어 · 단위 · 기간 · 랭킹) → 같은 내용 → 같은 픽셀.
// 사람을 알아볼 정보는 넣지 않는다: 이름 · 사는 도시 · 시간대 · 프로젝트 이름. 나라별 단계(도시 쌍)도 쓰지 않는다(사는 나라가 드러난다):
// 도시 쌍이 없는 사다리(app.journey.neutral)로 단계 · 다음 목적지 · 스탬프를 센다.
// 모델 id 는 계정 · 조직 · 프로젝트가 들어갈 수 있는 앞부분을 떼고, 알려지지 않은 이름은 '그 밖의 모델'로 모아 적는다 (publicModels).
import { buildStamps } from '../passport/stamps.js';
import { rankIsGold } from '../passport/badges.js';
import { historyIncomplete, dateAbout } from '../passport/stamps.text.js';
import { LIGHT_DAY } from '../format.js';
import { percentTexts, percentView } from '../rank/view.js';
import { publicModels } from '../util/names.js';
import { farText, isolate, percentText } from '../share/words.js';

export const CARD_SIZES = { '4:5': { w: 1080, h: 1350 }, '9:16': { w: 1080, h: 1920 } };

// 사다리 그림 아래에 이름을 적는 지점: [share.axis.<이름>, 사다리 단계 id]. 단계가 없어지면 그 이름만 빠진다.
const WAYPOINTS = [['desk', 'desk'], ['city', 'city'], ['earth', 'earth-circumference'], ['moon', 'moon'], ['sun', 'sun'], ['star', 'proxima'], ['galaxy', 'milky-way'], ['universe', 'universe']];
const LADDER_FROM = -0.7; // 사다리 그림의 왼쪽 끝(log10 m): 첫 단계(0.5 m)보다 조금 앞

// 방향 격리 문자 (share/words.js 의 isolate 가 넣는 것)
const ISOLATES = /[\u2066-\u2069]/g;

export function buildCardModel(app, { size = '4:5' } = {}) {
  const { fmt } = app;
  // 문장 틀에 끼우는 값은 모두 방향 격리를 거친다
  const t = (key, vars) => { if (!vars) return app.t(key); const safe = {}; for (const name of Object.keys(vars)) safe[name] = isolate(vars[name]); return app.t(key, safe); };
  t.has = (key) => app.t.has(key);
  const data = app.model, journey = { ...app.journey, ...app.journey?.neutral };
  const ratio = CARD_SIZES[size] ? size : '4:5';
  const { w, h } = CARD_SIZES[ratio];
  const tall = ratio === '9:16';
  const total = data?.totals?.total ?? 0;
  const empty = !(total > 0);
  const reach = journey.reach ?? { tokens: 0, m: 0, log: -Infinity };
  const stages = journey.stages ?? [];
  const stageName = (stage) => { const key = `journey.stage.${stage.id}`; return t.has(key) ? t(key) : ''; };
  const percent = (x) => percentText(t, fmt, x);

  // ── 기간
  const period = app.settings.get('period');
  let periodText = t('share.card.allTime');
  if (/^\d{4}$/.test(String(period))) periodText = fmt.year(String(period));
  else if (data?.firstDate) {
    const from = data.firstDate.slice(0, 7), to = data.lastDate.slice(0, 7);
    periodText = from === to ? fmt.monthTitle(from) : t('share.card.range', { from: fmt.monthTitle(from), to: fmt.month(to) });
  }

  // ── 도달 거리를 손에 잡히는 말로
  const sentence = empty ? t('share.card.empty') : farText(t, fmt, { reach, stages }) ?? t('share.card.start');
  const next = journey.next ?? null;
  const nextName = next ? stageName(next) : '';
  const missing = next ? Math.max(0, next.tokens - total) : 0;
  const nextText = empty ? '' : !next ? t('share.card.end') : nextName ? t('share.card.next', { count: fmt.count(missing), stage: nextName, tokens: fmt.compact(missing) }) : '';

  // ── 사다리 그림: log 축 위의 단계 눈금과 내 자리
  const plain = stages.filter((s) => Number.isFinite(s.log));
  const ladder = {
    min: LADDER_FROM,
    max: (plain.length ? plain.at(-1).log : 26.7) + 0.4,
    you: reach.m > 0 && Number.isFinite(reach.log) ? reach.log : null,
    youText: t('share.card.you'),
    scaleText: t('share.card.logScale'), // 눈금 사이가 고르지 않다는 것을 그림에 적는다
    ticks: plain.map((s) => ({ log: s.log, reached: s.reached })),
    waypoints: WAYPOINTS.map(([name, id]) => { const s = plain.find((x) => x.id === id); return s ? { log: s.log, text: t(`share.axis.${name}`), reached: s.reached } : null; }).filter(Boolean),
  };

  // ── 모델(같은 이름은 합친다)과 도구(계열로 합친다) 순위
  const allModels = publicModels(data?.models, t('share.card.unknownModel')).map((m) => (m.name === 'other' ? { ...m, name: t('rank.other.model') } : m)), allTools = app.series.tools(data?.agents).map((x) => ({ name: x.name, tokens: x.total, color: x.color }));
  // 두 목록의 줄 수를 맞춘다: 짧은 쪽에 맞추되 셋까지는 긴 쪽을 따른다 (세로 카드는 다섯 줄까지)
  const rows = Math.min(tall ? 5 : 3, Math.max(Math.min(allModels.length, allTools.length), Math.min(3, Math.max(allModels.length, allTools.length))));
  const list = (title, all) => ({
    title: t(title),
    count: all.length > rows ? t('share.card.outOf', { n: fmt.full(all.length) }) : '',
    rows: all.slice(0, rows).map((x, i) => ({ rank: fmt.full(i + 1), name: x.name, share: percent(x.tokens / total), value: x.tokens / total, color: x.color ?? null })),
  });
  const models = list('share.card.models', allModels);
  const tools = list('share.card.tools', allTools);

  // ── 기록. 한 해 안의 자료면 날짜를 짧게(월 · 일) 쓴다: 연도는 카드 머리의 기간에 있다.
  // 할 말이 없는 기록은 뺀다 (SPEC §3.6): 쓴 날이 하루뿐이면 "가장 많이 쓴 날"은 합계와 같고, 하루짜리 연속은 연속이 아니다.
  const oneYear = Boolean(data?.firstDate) && data.firstDate.slice(0, 4) === data.lastDate.slice(0, 4);
  const tiles = [];
  const best = data?.records?.busiestDay, streak = data?.records?.longestStreak;
  if (best && data.activeDays > 1) tiles.push({ id: 'bestDay', label: t('share.card.bestDay'), value: fmt.approx(best.total), caption: fmt.date(best.date) });
  if (streak && streak.days > 1) tiles.push({ id: 'streak', label: t('share.card.streak'), value: fmt.unit(streak.days, 'day', { long: true, compact: false }),
    caption: oneYear ? t('share.card.range', { from: fmt.dateShort(streak.start), to: fmt.dateShort(streak.end) }) : t('share.card.from', { date: fmt.date(streak.start) }) });
  if (!empty && data.spanDays > 1) tiles.push({ id: 'activeDays', label: t('share.card.activeDays'), value: fmt.full(data.activeDays), caption: t('share.card.activeOf', { days: fmt.unit(data.spanDays, 'day', { long: true, compact: false }) }) });

  // ── 순위: 동의한 사람에게만 있는 app.rank.stats 만 읽는다. 구간 없이 숫자만 내지는 않는다.
  const stats = app.rank?.stats ?? null, place = percentView(stats);
  let rank = null;
  if (place) {
    const pct = percentTexts(fmt, place);
    const basisKey = `share.card.rank.basis.${stats.basis}`;
    rank = {
      top: t('share.card.rank.top', { percent: pct.top }),
      label: t('share.card.rank.label'),
      range: place.edge ? t('rank.edge', pct) : t('share.card.rank.range', pct),
      basis: t.has(basisKey) ? t(basisKey) : '',
      gold: rankIsGold(stats), // 여권의 순위 배지와 같은 규칙: 실제 자료가 섞였고 구간이 모두 상위 10% 안일 때만
    };
  }

  // ── 스탬프: 가장 최근에 받은 것들과 다음 것 하나
  let all = [];
  try { all = buildStamps(journey) ?? []; } catch { all = []; }
  const earned = all.filter((s) => s.state === 'reached'), upcoming = all.find((s) => s.state === 'next');
  const shown = [...earned.slice(-4), upcoming].filter(Boolean); // 다섯 칸까지: 전화기에서 보는 그림이라 이름이 읽힐 만큼 칸이 넓어야 한다
  const stampDay = (iso) => { const date = oneYear ? fmt.dateShort(iso) : fmt.monthYearShort(iso.slice(0, 7)); return dateAbout(data, iso) ? t('share.card.stampAbout', { date }) : historyIncomplete(data) ? t('share.card.stampBy', { date }) : date; }; // 여러 해면 달까지만
  // 그림 쪽(drawStamp)에는 그림에 필요한 것만 넘긴다 (출처 문장에는 도시 이름이 있다)
  const bare = (s) => ({ ...s, stage: { id: s.stage.id, group: s.stage.group, m: s.stage.m, variant: null } });
  const stamps = {
    title: t('share.card.stamps'),
    count: all.length ? t('share.card.stampsCount', { n: fmt.full(earned.length), total: fmt.full(all.length) }) : '',
    items: shown.map((s) => ({ stamp: bare(s), reached: s.state === 'reached', label: stageName(s.stage), note: s.state === 'reached' ? (s.date ? stampDay(s.date) : '') : t('share.card.nextTag') })),
  };

  const card = {
    size: ratio, w, h, tall, empty,
    dir: app.lang?.dir === 'rtl' ? 'rtl' : 'ltr',
    locale: app.lang?.intl ?? 'en',
    kicker: t('share.card.kicker'),
    period: periodText,
    // 지워졌거나 세지 못한 기록이 있으면 합계는 하한이고, 통계로 채운 값이 있으면 "약"이다 (스토리 · 여권과 같은 말)
    atLeast: empty ? '' : data.approximate ? t('share.card.approx') : data.lowerBound ? t('share.card.atLeast') : '',
    total: fmt.full(total),
    totalCaption: [total >= 1e6 ? t('share.card.tokensCompact', { count: fmt.count(total), compact: fmt.compactLong(total) }) : t('share.card.tokens', { count: total }), data.approximate ? t('share.card.inaccurate') : ''].filter(Boolean).join(' · '),
    reachLabel: t('share.card.reachLabel'),
    distance: empty ? '' : fmt.distance(reach.m, { digits: 3, long: reach.m >= LIGHT_DAY }), // 광일 · 광년은 풀어 쓴다: "ld" 는 낯설다
    sentence, next: nextText,
    ladder, models, tools, tiles, rank, stamps,
    product: t('shell.title'),
    tagline: t('share.card.tagline'),
  };
  card.alt = cardText(card);
  return card;
}

// 카드에 적힌 내용을 글자로 (그림을 못 보는 사람을 위한 설명). 문장을 잇지 않고 줄마다 하나씩 늘어놓는다.
export function cardText(card) {
  const lines = [`${card.kicker} · ${card.period}`, [card.atLeast, card.total, card.totalCaption].filter(Boolean).join(' ')];
  if (card.distance) lines.push(`${card.reachLabel}: ${card.distance}`);
  lines.push(card.sentence);
  if (card.next) lines.push(card.next);
  for (const group of [card.models, card.tools]) if (group.rows.length) lines.push(`${group.title}: ${group.rows.map((r) => `${r.rank}. ${r.name} ${r.share}`).join(' · ')}`);
  for (const tile of card.tiles) lines.push(`${tile.label}: ${tile.value} (${tile.caption})`);
  if (card.rank) lines.push(`${card.rank.top} · ${card.rank.label} · ${card.rank.range} · ${card.rank.basis}`);
  if (card.stamps.count) lines.push(`${card.stamps.title}: ${card.stamps.count}`);
  return lines.filter(Boolean).join('\n').replace(ISOLATES, ''); // 방향 격리 문자는 그림에만 필요하다
}
