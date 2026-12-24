// 로케일별 숫자·날짜·단위 표기. 복수형이 필요한 단위(km, 년, 일 …)는 Intl 의 unit 표기에 맡긴다.
// makeFormat(locale, { distance: 'km' | 'mi', t }) — t 는 광년처럼 Intl 에 없는 단위의 문장 틀(format.ly …)을 주는 번역 함수.
const cache = new Map();

export const LIGHT_YEAR = 9.4607304725808e15; // m (IAU: 율리우스년 × c)
export const LIGHT_DAY = 2.59020683712e13; // m (86 400 s × c)
// t 가 없을 때(테스트·초기화 전) 쓰는 영어 틀
const FALLBACK_PATTERNS = {
  'format.ly': { one: '{n} light-year', other: '{n} light-years' }, 'format.lyShort': '{n} ly',
  'format.ld': { one: '{n} light-day', other: '{n} light-days' }, 'format.ldShort': '{n} ld',
};

// Intl 의 축약 단위는 조(trillion)에서 끝난다. 그 위는 언어마다 단위가 달라 (en 10^15 · 10^18, ko 10^16 · 10^20) 그 언어 표의 format.big.<지수> 를 쓴다.
const RTL_LOCALE = /^(ar|he|fa|ur)\b/;
// Intl 이 단위 표기에서 빠뜨리는 말: 백만 이상을 풀어 쓴 단위 앞의 전치사 ("228 millions de kilomètres", "150 millones de kilómetros").
const OF_MILLIONS = { es: (unit) => `de ${unit}`, pt: (unit) => `de ${unit}`, fr: (unit) => (unit === 'ans' ? 'd’années' : /^[aeiouyàâéèêëîïôöûü]/i.test(unit) ? `d’${unit}` : `de ${unit}`) };
// 축약 단위의 짧은 꼴이 다른 언어의 단위와 헷갈리는 언어 (id "26,2 M" · vi "26,2 T" 는 모두 10억이다): 언제나 풀어 쓴다.
//   hi 는 짧은 꼴과 풀어 쓴 꼴이 단위를 바꾸는 자리가 달라("1 नील" · "103 खरब") 한 화면에 두 단위가 섞인다: 역시 풀어 쓴다.
const WORDY = /^(id|vi|hi)\b/;
// 줄인 숫자 뒤의 단위 꼴을 원래 값으로 고르는 Intl 을 바로잡을 언어: ru "63,9 миллиона мили" → "миль", ar "39.7 مليون ميلاً" → "ميل". 큰 단위 뒤에는 언제나 1e6 의 꼴이 온다.
const COUNTED_UNITS = /^(ru|ar)\b/;
const CJK_WORD = /^[\u3040-\u30ff\u4e00-\u9fff]/;
const BIG_EXPONENTS = [33, 32, 30, 28, 27, 24, 21, 20, 18, 16, 15];

export function makeFormat(locale, { distance = 'km', t = null } = {}) {
  const cacheKey = `${locale}|${distance}`;
  if (cache.has(cacheKey)) { const hit = cache.get(cacheKey); if (t) hit.setT(t); return hit; }
  const nf = (options) => new Intl.NumberFormat(locale, options);
  const memo = new Map();
  const get = (key, options) => memo.get(key) ?? memo.set(key, nf(options)).get(key);
  const integerDigits = (parts) => parts.filter((p) => p.type === 'integer').reduce((n, p) => n + p.value.length, 0);
  const plural = new Intl.PluralRules(locale);
  let translate = t;
  const language = locale.split('-')[0], ofMillions = OF_MILLIONS[language], cjk = language === 'ja' || locale.startsWith('zh-Hant'), wordy = WORDY.test(locale), counted = COUNTED_UNITS.test(locale), firstDay = language === 'fr';
  // 단위가 붙은 숫자. Intl 의 조각을 그대로 잇되, 위의 전치사를 넣고, 한자 · 가나 사이의 빈칸을 뺀다 (ja "9.5 年" → "9.5年", zh-Hant "239,000 英里" → "239,000英里": 문장 속 표기와 같게).
  function withUnit(format, n, long) {
    if (!(cjk || counted || (ofMillions && long && Math.abs(n) >= 999_500))) return format.format(n);
    const parts = format.formatToParts(n);
    if (counted) {
      if (!parts.some((p) => p.type === 'compact')) return format.format(n);
      const unit = format.formatToParts(1e6).find((p) => p.type === 'unit')?.value;
      return parts.map((p) => (p.type === 'unit' && unit ? unit : p.value)).join('');
    }
    return parts.map((p, i) => {
      if (cjk) return p.type === 'literal' && /^\s+$/.test(p.value) && parts[i + 1]?.type === 'unit' && CJK_WORD.test(parts[i + 1].value) ? '' : p.value;
      return p.type === 'unit' ? ofMillions(p.value) : p.value;
    }).join('');
  }
  // 프랑스어의 초하루는 "1er" 다. 러시아어의 "г." 는 해와 떨어지지 않는다 ("2026 / г." 로 줄이 갈리지 않게)
  const ordinal = (format, date) => (firstDay ? format.formatToParts(date).map((p) => (p.type === 'day' && p.value === '1' ? '1er' : p.value)).join('') : format.format(date));
  const yearTail = (text) => (language === 'ru' ? text.replace(/ (?=г\.)/g, '\u00a0') : text);
  const dateText = (options, iso) => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }), date = new Date(`${iso}T00:00:00Z`);
    return yearTail(ordinal(format, date));
  };
  // 광년·광일: 번역 틀에 숫자를 끼운다 (조각을 이어 붙이지 않는다). value 는 화면에 보이는 값: 복수형은 그 숫자를 따른다.
  const pattern = (key, n, value) => {
    if (translate && (!translate.has || translate.has(key))) { const text = translate(key, { n, count: value }); return cjk ? text.replace(/([萬億兆万亿]) (?=[\u4e00-\u9fff])/g, '$1') : text; }
    const message = FALLBACK_PATTERNS[key];
    const text = typeof message === 'string' ? message : message[plural.select(value)] ?? message.other;
    return text.replace('{n}', n);
  };

  // 축약 단위가 만(10^4) 걸음인 언어(ko · ja · zh)인가: 그런 언어는 "1.03억"처럼 소수 두 자리가 있어야 유효숫자가 남는다.
  const myriad = integerDigits(nf({ notation: 'compact' }).formatToParts(1e4)) === 1;
  // 이 수를 줄이는 말이 그 언어에 있는가 (de 에는 천 단위의 줄임말이 없다)
  const shortens = (n) => get('short', { notation: 'compact' }).formatToParts(n).some((p) => p.type === 'compact');
  // 1.2e16 → "12 quadrillion" · "1.2경". 그 언어에 단위 이름이 없으면 null (Intl 표기를 그대로 쓴다).
  function big(n) {
    const a = Math.abs(n);
    if (!(a >= 9.995e14) || !Number.isFinite(a) || !translate?.own) return null;
    const exponent = BIG_EXPONENTS.find((e) => a >= 0.9995 * 10 ** e && translate.own(`format.big.${e}`));
    if (!exponent) return null;
    const value = n / 10 ** exponent, digits = Math.abs(value) < 99.95 ? 1 : 0;
    return translate(`format.big.${exponent}`, { n: get(`big${digits}`, { maximumFractionDigits: digits, useGrouping: 'min2' }).format(value), count: Number(value.toFixed(digits)) });
  }
  // 축약 표기(1.2M, 145억). 앞자리가 세 자리 이상이면 소수점을 뺀다.
  function compactWith(n, extra, key) {
    if (wordy) extra = { ...extra, compactDisplay: 'long' };
    if (!extra.style) { const text = big(n); if (text) return text; }
    // 만 걸음의 언어에서 "1.2천배" 는 어색하다: 만 아래는 그대로 적는다 (1,200배)
    if (myriad && !extra.style && Math.abs(n) >= 1000 && Math.abs(n) < 9999.5) return get('full', { maximumFractionDigits: 0 }).format(n);
    const one = get(`c1${key}`, { notation: 'compact', maximumFractionDigits: 1, ...extra });
    const format = integerDigits(one.formatToParts(n)) < 3 ? one : get(`c0${key}`, { notation: 'compact', maximumFractionDigits: 0, ...extra });
    return extra.unit ? withUnit(format, n, extra.unitDisplay === 'long') : format.format(n);
  }
  // 거리용 숫자+단위: 100만 미만은 유효숫자 digits 자리, 그 이상은 축약 표기
  function distanceCompact(n, extra, key, digits) {
    return myriad ? withUnit(get(`d${digits}${key}`, { notation: 'compact', maximumSignificantDigits: Math.max(2, digits), ...extra }), n, false) : compactWith(n, extra, key);
  }
  function measure(n, unit, long, digits) {
    const million = Math.abs(n) >= 1e6;
    const words = long || (million && language === 'pt' && unit === 'mile'); // 포르투갈어의 "mi" 는 백만의 줄임말이자 마일의 기호다: "63,9 mi mi" 대신 "63,9 mi de milhas"
    const extra = { style: 'unit', unit, unitDisplay: words ? 'long' : 'short' };
    if (million) return distanceCompact(n, { ...extra, compactDisplay: long ? 'long' : 'short' }, `m${unit}${long}`, digits);
    return withUnit(get(`m${unit}${long}${digits}`, { ...extra, maximumSignificantDigits: digits }), n, long);
  }
  function plainNumber(n, long, digits) {
    if (Math.abs(n) >= 1e6) return distanceCompact(n, { compactDisplay: long ? 'long' : 'short' }, `p${long}`, digits);
    return get(`p${digits}`, { maximumSignificantDigits: digits }).format(n);
  }
  // 달러 금액. 오른쪽에서 왼쪽으로 쓰는 글에서는 "US$" 가 "$US" 로 뒤집힌다: 그 언어의 숫자로 왼쪽→오른쪽 한 덩이를 만들어 격리한다.
  const rtl = RTL_LOCALE.test(locale);
  function money(key, options, n) {
    const style = { style: 'currency', currency: 'USD', ...options };
    if (!rtl) return get(key, style).format(n);
    const ltr = memo.get(key) ?? memo.set(key, new Intl.NumberFormat(`en-US-u-nu-${nf({}).resolvedOptions().numberingSystem}`, style)).get(key);
    return `\u2066${ltr.format(n)}\u2069`;
  }
  // 줄여서 보여 주는 숫자("1.2M", "26,2 mil millones")의 복수형을 고를 값. 화면의 숫자와 문법이 맞아야 하므로 원래 값을 넘기지 않는다:
  //   1,234,561 은 러시아어에서 단수지만 화면에는 "1,2 млн" 이 보인다. 백만 이상은 1e6 으로 대표한다
  //   (es · fr · pt 의 many: "86 millones de novelas". 다른 언어에서는 0 으로 끝나는 큰 수의 꼴이 된다).
  function count(n) {
    const a = Math.abs(n);
    return a >= 999_500 ? 1e6 : a >= 999.5 ? 1000 : Number(a.toFixed(a >= 99.95 ? 0 : 1));
  }
  const f = {
    locale,
    count,
    distanceUnit: distance,
    setT(next) { translate = next; },
    compact: (n) => compactWith(n, {}, ''),
    // 단위를 풀어 쓴 축약 표기(26.2 billion, 262억). 큰 제목 숫자에 쓴다.
    compactLong: (n) => compactWith(n, { compactDisplay: 'long' }, 'L'),
    full: (n) => get('full', { maximumFractionDigits: 0 }).format(n),
    // 유효숫자 digits 자리로 반올림한 전체 표기 (비유 수치처럼 어림값일 때)
    //   천 단위의 줄임말이 없는 언어(de "428.293")와 만 아래의 ko · ja · zh 는 줄어들지 않으므로 먼저 반올림한다 ("428.000")
    approx: (n, digits = 3) => (Math.abs(n) < 1000 ? get(`ap${digits}`, { maximumSignificantDigits: digits }).format(n) : f.compact((myriad ? Math.abs(n) < 9999.5 : Math.abs(n) < 1e6 && !shortens(n)) ? Number(n.toPrecision(digits)) : n)),
    decimal: (n, digits = 1) => get(`dec${digits}`, { maximumFractionDigits: digits }).format(n),
    percent: (x, digits = 1) => get(`pct${digits}`, { style: 'percent', maximumFractionDigits: digits }).format(x),
    // 축의 눈금처럼 좁은 자리의 금액 ($600K, US$60만)
    usdTick: (n) => {
      if (Math.abs(n) >= 10000) return money('usdTc', { maximumFractionDigits: 1, minimumFractionDigits: 0, notation: 'compact' }, n);
      const digits = Math.abs(n - Math.round(n)) < 1e-6 ? 0 : 2; // 1달러보다 촘촘한 눈금이 모두 "$0" 이 되지 않게
      return money(`usdT${digits}`, { maximumFractionDigits: digits, minimumFractionDigits: digits }, n);
    },
    usd: (n) => money(n > 0 && n < 100 ? 'usd2' : 'usd0', { maximumFractionDigits: n > 0 && n < 100 ? 2 : 0 }, n),
    // Intl 이 아는 단위: kilometer, meter, year, day, hour, minute, second, kilogram, gigabyte …
    unit(n, unit, { compact = n >= 100000, long = false, digits = 1 } = {}) {
      const extra = { style: 'unit', unit, unitDisplay: long ? 'long' : 'short' };
      if (compact) return compactWith(n, long ? { ...extra, compactDisplay: 'long' } : extra, `u${unit}${long}`);
      const places = Math.abs(n) >= 100 ? 0 : digits; // 자릿수가 값에 따라 달라지므로 캐시 이름에도 넣는다
      return withUnit(get(`u${unit}${long}${places}`, { ...extra, maximumFractionDigits: places }), n, long);
    },
    // 미터 값을 읽기 좋은 단위 하나로: mm → cm → m → km(백만 km 이상은 축약) → 광일 → 광년(백만 광년 이상은 축약).
    // 마일 설정이면 in → ft → mi → 광일 → 광년. digits 는 유효숫자 자릿수.
    distance(metres, { long = false, digits = 3 } = {}) {
      const a = Math.abs(metres);
      if (!Number.isFinite(a)) return '';
      const shown = (n) => (Math.abs(n) >= 999_500 ? 1e6 : Number(n.toPrecision(digits)));
      if (a >= 0.1 * LIGHT_YEAR) { const n = metres / LIGHT_YEAR; return pattern(long ? 'format.ly' : 'format.lyShort', plainNumber(n, long, digits), shown(n)); }
      if (a >= LIGHT_DAY) { const n = metres / LIGHT_DAY; return pattern(long ? 'format.ld' : 'format.ldShort', plainNumber(n, long, digits), shown(n)); }
      if (distance === 'mi') {
        if (a < 0.3048) return measure(metres / 0.0254, 'inch', long, digits);
        if (a < 304.8) return measure(metres / 0.3048, 'foot', long, digits); // 1000 ft 까지는 피트
        return measure(metres / 1609.344, 'mile', long, digits);
      }
      if (a < 0.01) return measure(metres * 1000, 'millimeter', long, digits);
      if (a < 1) return measure(metres * 100, 'centimeter', long, digits);
      if (a < 1000) return measure(metres, 'meter', long, digits);
      return measure(metres / 1000, 'kilometer', long, digits);
    },
    // 초 단위 시간을 가장 알맞은 단위 하나로 (82.6년, 3.5일, 12분)
    duration(seconds, long = true) {
      const steps = [['year', 31557600], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
      const [unit, size] = steps.find(([, s]) => seconds >= s) ?? steps.at(-1);
      return f.unit(seconds / size, unit, { long });
    },
    date: (iso) => dateText({ dateStyle: 'long' }, iso),
    dateShort: (iso) => dateText({ month: 'short', day: 'numeric' }, iso),
    dateMedium: (iso) => dateText({ dateStyle: language === 'ja' || language === 'ar' ? 'long' : 'medium' }, iso), // ja · ar 의 medium 은 "2024/01/01": 다른 날짜와 꼴을 맞춘다
    weekday: (iso) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)),
    month: (key) => yearTail(new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`))),
    // 줄이나 제목의 첫머리에 오는 달 이름 ("tháng 12 năm 2026" → "Tháng 12 năm 2026", "décembre 2026" → "Décembre 2026")
    monthTitle: (key) => { const text = f.month(key), first = String.fromCodePoint(text.codePointAt(0)); return first.toLocaleUpperCase(locale) + text.slice(first.length); },
    monthYearShort: (key) => yearTail(new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`))),
    monthShort: (key) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`)),
    year: (key) => new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key.slice(0, 4)}-01-01T00:00:00Z`)),
    dateTime: (isoTime) => yearTail(ordinal(new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }), new Date(isoTime))),
    list: (items) => new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items),
  };
  cache.set(cacheKey, f);
  return f;
}
