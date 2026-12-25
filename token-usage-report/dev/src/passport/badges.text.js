// 배지의 글자: 이름 · 값 · 단계 · 다음 단계 · 얻은 날. 화면과 화면 낭독기가 같은 문장을 쓴다.
// 문장은 모두 app.t 의 통문장이고, 숫자·날짜는 app.fmt 가 만든다. 번역된 이름은 쌍점 뒤나 제 줄에만 온다.
import { FACTS } from '../data/facts.js';
import { percentTexts } from '../rank/view.js';

const words = (b) => b.value * FACTS.wordsPerNovel.value; // 소설 권수 → 낱말 수 (같은 어림값)

const approxCount = (fmt, n) => (n < 1000 ? Number(n.toPrecision(2)) : fmt.count(n)); // fmt.approx(n, 2) 가 보여 주는 숫자의 복수형

const days = (fmt, n) => fmt.unit(n, 'day', { long: true, digits: 0 });

// 단계 기준값(또는 모자란 양)을 그 배지의 말로: "30일 연속", "모델 5개", "하루에 1만 km"
function target(app, b, n) {
  const { t, fmt } = app;
  switch (b.unit) {
    case 'day': return b.id === 'streak' ? t('passport.badge.streak.target', { days: days(fmt, n) }) : days(fmt, n);
    case 'month': return fmt.unit(n, 'month', { long: true, digits: 0 });
    case 'year': return fmt.unit(n, 'year', { long: true, digits: 0 });
    case 'token': return t('passport.badge.bigDay.target', { distance: fmt.distance(n * FACTS.metresPerToken.value, { long: true, digits: 2 }) });
    case 'share': return t('passport.badge.cache.target', { percent: fmt.percent(n, 0) });
    case 'novel': return t('passport.badge.author.target', { count: n < 1e6 ? n : fmt.count(n), n: n < 1e6 ? fmt.full(n) : fmt.compact(n) });
    case 'top': return t('passport.badge.rank.target', { percent: fmt.percent(n, 0) });
    default: return t(`passport.badge.${b.id}.target`, { count: n, n: fmt.full(n) });
  }
}
// 다음 단계까지 모자란 양. 세어서 말할 수 있는 단위만 (비율·거리·순위는 기준값만 보여 준다).
function missing(app, b) {
  if (!(b.missing > 0) || !(b.value > 0)) return null; // 아직 0 이면 기준값과 같은 말이다
  if (b.unit === 'day') return days(app.fmt, b.missing);
  if (b.unit === 'month') return app.fmt.unit(b.missing, 'month', { long: true, digits: 0 });
  if (b.unit === 'count') return app.t(`passport.badge.${b.id}.target`, { count: b.missing, n: app.fmt.full(b.missing) });
  return null;
}
function value(app, b) {
  const { t, fmt } = app;
  switch (b.id) {
    case 'rank': return t('passport.badge.rank.value', { percent: percentTexts(fmt, b.extra.place).top });
    case 'first': return b.date ? t('passport.badge.first.value', { date: fmt.date(b.date) }) : '';
    case 'anniversary': return b.extra?.days == null ? '' : t('passport.badge.anniversary.value', { days: days(fmt, b.extra.days) });
    case 'streak': return t('passport.badge.streak.value', { days: days(fmt, b.value) });
    case 'activeDays': return t('passport.badge.activeDays.value', { days: days(fmt, b.value) });
    case 'months': return t('passport.badge.months.value', { months: fmt.unit(b.value, 'month', { long: true, digits: 0 }) });
    case 'bigDay': return t('passport.badge.bigDay.value', { count: fmt.count(b.value), n: fmt.compact(b.value) });
    // 소설 한 권이 안 되면 권수(0.0071권) 대신 낱말 수로 말한다
    case 'author': return b.value >= 1 ? t('passport.badge.author.value', { count: approxCount(fmt, b.value), n: fmt.approx(b.value, 2) }) : t('passport.badge.author.words', { count: approxCount(fmt, Math.round(words(b))), n: fmt.approx(Math.round(words(b)), 2) });
    case 'cache': return t('passport.badge.cache.value', { percent: fmt.percent(b.value, 1) });
    default: return t(`passport.badge.${b.id}.value`, { count: b.value, n: fmt.full(b.value) });
  }
}
function detail(app, b) {
  const { t, fmt } = app;
  if (b.id === 'rank' && b.extra) return t(b.extra.place.edge ? 'rank.edge' : 'passport.badge.rank.detail', percentTexts(fmt, b.extra.place));
  if (b.id === 'bigDay' && b.extra?.recordDate && b.value > 0) return t('passport.badge.bigDay.detail', { distance: fmt.distance(b.extra.metres, { long: true, digits: 3 }), date: fmt.date(b.extra.recordDate) });
  if (b.id === 'author') return t('passport.badge.author.detail', { perToken: fmt.decimal(FACTS.wordsPerToken.value, 2), perNovel: fmt.full(FACTS.wordsPerNovel.value) });
  // 경로만 다른 같은 도구를 하나로 센 경우: 다른 화면의 에이전트 줄 수와 다른 까닭을 밝힌다
  if (b.id === 'agents' && b.extra?.routes > b.value) return t('passport.badge.agents.detail', { n: fmt.full(b.extra.routes) });
  return '';
}
function note(app, b) {
  if (b.id !== 'rank' || !b.extra) return '';
  const key = `passport.badge.rank.basis.${b.extra.basis}`;
  return app.t.has(key) ? app.t(key) : app.t('passport.badge.rank.basis.prior');
}
function nextLine(app, b) {
  const { t, fmt } = app;
  if (b.closed && b.earned) return ''; // 이 기간에는 더 오를 수 없다. 최고 단계는 아니다
  if (b.next === null) return b.tiers.length > 1 ? t('passport.tier.max') : '';
  const goal = target(app, b, b.next);
  if (b.nextDate) return b.earned ? t('passport.tier.nextOn', { target: goal, date: fmt.date(b.nextDate) }) : t('passport.tier.firstOn', { target: goal, date: fmt.date(b.nextDate) });
  const left = missing(app, b);
  if (left) return b.earned ? t('passport.tier.nextToGo', { target: goal, missing: left }) : t('passport.tier.firstToGo', { target: goal, missing: left });
  return b.earned ? t('passport.tier.next', { target: goal }) : t('passport.tier.first', { target: goal });
}

// 배지 하나 → { name, value, detail, tier, next, date, note, gold } (없는 줄은 빈 문자열)
//   approx: 오래된 기록이 지워졌을 수 있으면 얻은 날을 "늦어도 그날"로 말한다.  about: 통계로 채운 값이 섞인 날은 "{date}쯤".
export function badgeText(app, b, { approx = false, about = false } = {}) {
  const { t, fmt } = app;
  return {
    name: t(`passport.badge.${b.id}.name`),
    value: value(app, b),
    detail: detail(app, b),
    tier: !b.earned ? t('passport.tier.none') : b.tiers.length > 1 ? t('passport.tier.of', { tier: fmt.full(b.tier), total: fmt.full(b.tiers.length) }) : '',
    next: nextLine(app, b),
    date: b.earned && b.date && b.id !== 'first' ? t(about ? 'passport.earnedAbout' : approx ? 'passport.earnedBy' : 'passport.earnedOn', { date: fmt.date(b.date) }) : '',
    note: note(app, b),
    gold: b.gold ? t('passport.gold') : '',
  };
}
