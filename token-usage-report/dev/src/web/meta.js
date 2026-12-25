// 웹 페이지(/s/<id> · /signals)의 머리말에 들어갈 말과 화면에 넘길 자료 (SHARE.md §4). DOM 이 없는 순수 함수다: 서버(token-usage-ranking)가 묶어서 쓴다.
// 숫자 · 거리 · 문장은 앱과 같은 모듈에서 나온다. 그래서 채팅방에 뜨는 글과 화면의 글이 같다.
// 받는 사람의 나라를 모르므로 거리는 언제나 km 로, 단계는 도시 이름이 없는 사다리(journey.neutral)로 센다.
import { REPO_URL } from '../data/links.js';
import { LIGHT_DAY, makeFormat } from '../format.js';
import { LANGS, makeT, pickLang } from '../i18n.js';
import { makeJourney } from '../journey.js';
import { buildModel } from '../model.js';
import { farText, isolate, percentText } from '../share/words.js';
import { publicModels } from '../util/names.js';

// 이 파일이 쓰는 문장. 서버는 열네 언어의 표에서 이것만 묶는다 (다른 문장을 쓰게 되면 여기에도 넣는다: tools/meta.test.mjs 가 확인한다)
export const META_KEYS = /^(web\.|signals\.meta\.|share\.far\.|share\.card\.(models|under|unknownModel)$|story\.records\.hero$|story\.note\.shared$|rank\.other\.model$|shell\.title$|format\.)/;
const MODEL_ROWS = 5;

// ?l= 이 열네 언어 가운데 하나면 그것, 아니면 Accept-Language 에서 가장 가까운 것, 그것도 없으면 영어
export function pickMetaLang(l, acceptLanguage) {
  const tags = String(acceptLanguage ?? '').split(',').map((part) => {
    const [tag, ...rest] = part.split(';').map((x) => x.trim());
    return { tag, q: Number(rest.find((x) => /^q=/i.test(x))?.slice(2) ?? 1) };
  });
  return pickLang(l, tags.filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q).map((x) => x.tag), () => true).code;
}

// 안내 페이지는 한국어와 영어뿐이다
export const makePath = (code) => (code === 'ko' ? '/#install' : '/en#install');
export const privacyPath = (code) => (code === 'ko' ? '/privacy' : '/en/privacy');

function textsOf(code) {
  const lang = pickLang(code), t = makeT(lang);
  return {
    t, fmt: makeFormat(lang.intl, { distance: 'km', t }),
    common: {
      lang: lang.code, dir: lang.dir,
      locale: lang.code === 'ar' ? 'ar_AR' : lang.intl.replace(/-Han[st]/, '').replace('-', '_'), // Open Graph 의 꼴: ko_KR · zh_TW
      siteName: t('shell.title'),
      makeText: t('web.make'), makeUrl: makePath(lang.code),
      signalsText: t('web.signals'), signalsUrl: '/signals',
      privacyText: t('web.privacy'), privacyUrl: privacyPath(lang.code),
      sourceText: t('web.source'), sourceUrl: REPO_URL,
    },
  };
}

// models: [{ model, tokens }]. name 은 서버가 확인한 것이거나 null 이다.
export function shareMeta({ name, models, lang, origin, id }) {
  const { t, fmt, common } = textsOf(lang);
  const url = `${origin}/s/${id}?l=${common.lang}`;
  const model = buildModel(sharedPayload({ name, url, models })), journey = makeJourney(model), total = model.totals.total;
  const { reach, neutral } = journey;
  const amount = t('story.records.hero', total < 10000 ? { count: total, tokens: fmt.full(total) } : { count: fmt.count(total), tokens: fmt.compactLong(total) });
  const distance = fmt.distance(reach.m, { long: reach.m >= LIGHT_DAY }); // 광일은 풀어 쓴다 (요약 카드와 같다)
  const sentence = farText(t, fmt, { reach, stages: neutral.stages }); // 책상 하나도 못 건넌 거리에는 견줄 것이 없다
  const title = name ? t('web.title', { name: isolate(name, common.dir) }) : t('web.titleAnon');
  return {
    ...common, url, title,
    ogTitle: t('web.ogTitle', { title, amount }),
    description: sentence ? t('web.ogText', { distance, sentence }) : t('web.ogTextStart', { distance }),
    imageAlt: t('web.imageAlt', { amount, distance }),
    tokens: total, metres: reach.m, log: reach.log,
    big: amount, distance, sentence,
    total: fmt.full(total), totalText: t('story.records.hero', { count: total, tokens: fmt.full(total) }),
    noteText: t('story.note.shared'), // 링크에는 통계로 채운 값이 있었는지가 남지 않는다: 늘 적는다
    modelsText: t('share.card.models'),
    models: publicModels(model.models, t('share.card.unknownModel')).slice(0, MODEL_ROWS)
      .map((m) => ({ name: m.name === 'other' ? t('rank.other.model') : m.name, share: percentText(t, fmt, m.tokens / total) })),
  };
}

export function signalsMeta({ lang, origin }) {
  const { t, common } = textsOf(lang), title = t('signals.meta.title');
  return { ...common, url: `${origin}/signals?l=${common.lang}`, title, ogTitle: title, description: t('signals.meta.text'), imageAlt: common.siteName };
}

export function goneMeta({ lang, origin }) {
  const { t, common } = textsOf(lang);
  return { ...common, url: `${origin}/`, title: t('web.gone.title'), text: t('web.gone.text'), imageAlt: common.siteName };
}

// ── 화면에 넘길 자료 (<script id="data">). 날짜는 모델별 합계를 넣어 둘 자리일 뿐이다: buildModel 이 undated 로 표시한다.
const payloadOf = (web, days) => ({ year: '2026', web, generatedAt: null, today: null, days, ranking: { url: '' } });
export const sharedPayload = ({ name, url, models }) =>
  payloadOf({ kind: 'shared', name: name ?? null, url }, { '2026-01-01': { shared: models.map(({ model, tokens }) => ({ m: model, i: 0, o: 0, w: 0, r: 0, x: tokens, c: 0 })) } });
export const signalsPayload = () => payloadOf({ kind: 'signals' }, {});
