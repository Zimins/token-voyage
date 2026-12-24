// SOURCES.md 를 자료 파일(ladder · stories · facts)과 영어 · 한국어 이름에서 만든다. 표가 자료와 어긋나지 않게 하려는 것이다.
// 자료나 이름을 고친 뒤:  node tools/worlddata.sources.mjs   (tools/worlddata.test.mjs 가 SOURCES.md 가 최신인지 본다)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LADDER, RETRIEVED } from '../src/data/ladder.js';
import { STORIES } from '../src/data/stories.js';
import { FACTS } from '../src/data/facts.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const EN = JSON.parse(readFileSync(at('../src/i18n/en/journey.json'), 'utf8'));
const KO = JSON.parse(readFileSync(at('../src/i18n/ko/journey.json'), 'utf8'));

const AU = 1.495978707e11, LY = 9.4607304725808e15;
const n = (x, d = 0) => x.toLocaleString('en-US', { maximumFractionDigits: d });
const sig = (x, s = 4) => Number(x.toPrecision(s));
function human(m) {
  if (m < 1000) return `${n(m, 1)} m`;
  if (m < 1e9) return `${n(m / 1000, 1)} km`;
  if (m < 1e12) return `${n(sig(m / 1e9), 2)} million km`;
  if (m < 7e12) return `${n(sig(m / 1e12), 3)} billion km`;
  if (m < 9e15) return `${n(sig(m / AU), 1)} au`;
  if (m < 1e19) { const ly = sig(m / LY); return `${n(ly, 3)} ${ly === 1 ? 'light-year' : 'light-years'}`; }
  if (m < 1e22) return `${n(sig(m / LY))} light-years`;
  if (m < 1e25) return `${n(sig(m / LY / 1e6), 1)} million light-years`;
  return `${n(sig(m / LY / 1e9), 2)} billion light-years`;
}
const sci = (x, digits = 0) => { const [mant, exp] = x.toExponential().split('e'); return `${digits ? Number(Number(mant).toPrecision(digits)) : mant} × 10^${Number(exp)}`; };
const big = (x) => {
  const units = [[1e18, 'quintillion'], [1e15, 'quadrillion'], [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];
  if (x >= 1e21) return sci(x, 5);
  for (const [u, name] of units) if (x >= u) return `${n(sig(x / u, 5), 3)} ${name}`;
  return n(x);
};
const exact = (x) => (Number.isInteger(x) ? BigInt(x).toLocaleString('en-US') : n(x, 6));
const esc = (s) => String(s).replaceAll('|', '\\|');
const link = (url) => (url ? `<${url}>` : '');
const date = (e) => e.asOf ?? `read ${RETRIEVED}`;
const yes = (e) => (e.estimate ? 'estimate' : '');

export function render() {
  const out = [];
  const p = (...lines) => out.push(...lines, '');

  p('# Sources',
    '',
    'Every number in `src/data/ladder.js`, `src/data/stories.js` and `src/data/facts.js`, with its value, its source and its date.',
    'This file is written by `node tools/worlddata.sources.mjs` from those three files, so edit the data or that script, not this file. `tools/worlddata.test.mjs` fails when an entry is missing here or when this file is out of date.');
  p(`Each value was researched once and then checked again independently, by recomputing it or by reading the source again. All sources were last opened on ${RETRIEVED}. The **Date** column gives the date of the figure itself where it has one; otherwise it says when the source was read. **estimate** marks a value that is a rule of thumb, a round typical size, a model, or arithmetic on such values, and not a measurement or a definition.`);

  p('## The scale: one token is 1 cm of text');
  p('- Distance = tokens × 0.01 m. The derivation: about 4 characters per token (OpenAI and Google give this rule of thumb for English) × 2.54 mm per character on a 10-pitch typewriter (12 pt Courier) = 1.016 cm.',
    '- 1 cm is the upper end, not a typical value. Claude models from Opus 4.7 use a tokenizer that makes about 30 % more tokens from the same text, which gives about 0.68 cm per token. An honest range is 0.5 to 1.0 cm for text in the Latin alphabet and 0.4 to 0.7 cm for Chinese, Japanese and Korean.',
    '- At 1 cm per token, 50 tokens reach the screen, 150 tokens cross the desk (1.5 m), 1,000 tokens cross the home (10 m) and 100,000 tokens make 1 km. With 100 tokens the line is 1 m long: it has passed the screen and not yet the desk.',
    '- Why not a larger unit: at 1 m per token the room (4 tokens), the home (10 tokens) and the street (100 tokens) are all over within the first 100 tokens. At 0.7 m per token the street still needs 143 tokens, but the room and the home are over after 15.',
    '- Limits of the text comparisons (`journey.note.*` holds these as sentences in English and Korean). The book, page and reading-time figures are true only **if every token were English prose**: code, Korean and the newer tokenizers put fewer characters in a token. And most tokens an agent uses are **cache reads**, the same text read again, so a total is not that much new writing.');

  p('## Ladder: the stages of the journey');
  p('`measure` says what the number is, and the stage name says the same: a **size** ("Across …", "Once around …"), a **distance** from here ("As far as …", "To the …") or a **height** above the ground ("As high as …"). Planet distances are NASA\'s mean distance at opposition (at inferior conjunction for Venus), that is, a typical close approach and not the record minimum. Beyond Neptune, distances are measured from the Sun, which differs from the distance from Earth by 1 au at most.');
  p('The nine scales the journey was asked to pass each have a stage that says so by name: the computer (`screen`), the home (`home`), the neighbourhood (`neighbourhood`), the village (`village`), the city (`city`), the country (`country`, or the city pair of the user\'s country), the Earth (`earth-diameter`, `earth-circumference`), the solar system (`solar-system`) and the galaxy (`milky-way`). `group` is the scene layer that is on screen when the view frames the stage; the test checks it against the layer ranges.');
  out.push('| id | Stage | Metres | In other units | Tokens | Measure | Date | | Source | Link |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const s of LADDER) out.push(`| \`${s.id}\` | ${EN[`journey.stage.${s.id}`]} | ${s.m >= 1e7 ? sci(s.m) : n(s.m, 2)} | ${human(s.m)} | ${big(s.m * 100)} | ${s.measure} | ${date(s)} | ${yes(s)} | ${esc(s.source)} | ${link(s.url)} |`);
  out.push('');

  p('### City pairs, one for each of the 14 languages\' countries');
  p('In these countries one generic stage is replaced by a pair of cities. The distance is the great-circle distance between the two centres, computed with the haversine formula on a sphere of radius 6,371.0088 km from the coordinates in each place\'s English Wikipedia article (coordinates API, read 2026-12-23). The test recomputes every distance from the coordinates. The WGS84 ellipsoid gives values within 0.5 % of these.');
  p('Road and rail distances are longer than these, and they are the figures people know, so every pair name says "in a straight line" ("직선거리"). A pair is always a `distance`, also where the generic stage it replaces is a height.');
  out.push('| id | Pair | Korean name | km | From (lat, lon) | To (lat, lon) | Stands in place of |', '|---|---|---|---|---|---|---|');
  for (const s of LADDER) for (const [cc, v] of Object.entries(s.variants ?? {})) out.push(`| \`${s.id}.${cc}\` | ${v.from} to ${v.to} | ${KO[`journey.stage.${s.id}.${cc}`]} | ${n(v.m / 1000, 1)} | ${v.fromAt.join(', ')} | ${v.toAt.join(', ')} | \`${s.id}\` (${human(s.m)}) |`);
  out.push('');
  p('Why the pairs stand in four different places. The pairs run from 298.5 km (Taipei to Kaohsiung) to 7,360.3 km (Kaliningrad to Vladivostok), a factor of 25. One stage cannot hold them all and still keep every neighbour between 1.5 and 5 times away. So a pair takes the place of the generic stage nearest to it: `iss`, `country`, `leo` or `continent`. A country without a pair sees the four generic stages.');
  p('Pairs that were researched and not used:',
    '- India: Srinagar to Kanyakumari, 2,904.9 km, is the proverbial pair, but it is only 1.45 times the 2,000 km stage below it. Delhi to Mumbai (1,148.5 km) is used.',
    '- Arabic: Casablanca to Dubai, 6,070.6 km, crosses many countries, so it cannot be called a country. The default country for Arabic is Egypt, and Cairo to Aswan (682.4 km) is used.',
    '- Japan: Tokyo to Osaka 396.5 km. China: Beijing to Shanghai 1,067.6 km, Mohe to Sanya 4,022.4 km. Korea: Hallasan to Mount Paektu 969.4 km. Russia: Moscow to Vladivostok 6,415.5 km. Brazil: São Paulo to Rio de Janeiro 357.4 km. Spain: Madrid to Barcelona 505.6 km. France: Paris to Marseille 660.5 km. Germany: Hamburg to Munich 611.9 km.');

  p('### Examples behind the typical city and metropolitan sizes');
  p('`city` (20 km) and `metro` (50 km) are round typical figures. They rest on these great-circle distances, computed the same way:',
    '- Across a city, 13 examples, median 19.7 km: Shinjuku Station to Tokyo Skytree 10.2 km · Madrid airport to Puerta del Sol 13.6 km · La Défense to Château de Vincennes 15.6 km · Red Fort to Qutb Minar 15.6 km · Brandenburg Gate to Berlin airport 18.7 km · Tamsui to Taipei 101 19.6 km · Monas to Jakarta airport 19.7 km · Manhattan end to end 20.3 km · Hoan Kiem Lake to Noi Bai airport 21 km · MASP to Guarulhos airport 23.3 km · Gimpo airport to Lotte World Tower 28 km · Summer Palace to Beijing Capital airport 29.2 km · Great Pyramid to Cairo airport 30.6 km.',
    '- Across a metropolitan area, airport to airport: Shanghai Hongqiao to Pudong 45.0 km · Tokyo Haneda to Narita 59.5 km · Beijing Capital to Daxing 64.6 km · Moscow Sheremetyevo to Domodedovo 69.9 km.',
    '- Correction applied: the first research pass paired a home in Beijing with a city crossing in Shanghai. The Beijing examples above replace it.');

  p('## Rings: the big stories');
  p('Sixteen public figures, from 2.14 billion to 1.44 quintillion tokens. A ring name never names a private person, always says the period, and says so when the figure is derived, an estimate or a forecast.');
  out.push('| id | Ring | Tokens | Period | As of | Basis | Kind | Source | Link |', '|---|---|---|---|---|---|---|---|---|');
  for (const s of STORIES) out.push(`| \`${s.id}\` | ${EN[`journey.ring.${s.id}`]} | ${exact(s.tokens)} (${big(s.tokens)}) | ${s.period} | ${s.asOf} | ${s.basis} | ${s.kind} | ${esc(s.source)} | ${link(s.url)} |`);
  out.push('');
  p('What the rings do not say:',
    '- They are not the same kind of number. The totals of individuals and of the public leaderboard are 89 to 98 % cache reads. Companies publish one total and do not say which token types or which products it counts. The rings stand on one line so that sizes can be compared, and no label claims that two of them count the same thing.',
    '- `doubao-30d` and `world-year-2030` are arithmetic on another ring (× 30 days, × 12 months), not published figures.',
    '- The three largest rings are one outside estimate and two figures from a forecast. Published estimates of the world\'s 2026 total differ: 134, about 160 and 200 to 230 quadrillion.',
    '- `openai-award-10b` and `trillion` are thresholds of an award, not the total of any one customer.',
    '- `openai-top-user-month` is a remark by the company\'s chief executive, and another press report gives a larger figure for the same person. `meta-30d` is a press report of a paywalled story.',
    `- The leaderboard and OpenRouter pages change every day. Their values were read on ${RETRIEVED}.`);

  p('## Facts: text, paper, heights and distances');
  p('**Range** is given where the source states a range and the value is one end of it: say the range, not the point. **Limit** names the sentence (`journey.note.*`, in English and Korean) that must be shown wherever the value is used in a comparison: `scale` = "Every token is drawn as 1 cm of printed text, the high end for English"; `prose` = "Book, page and reading-time comparisons assume that every token is English prose". A third sentence, `journey.note.cache`, belongs beside every comparison of a token total with text: most agent tokens are cache reads, the same text read again.');
  out.push('| key | Value | Unit | Date | | Range | Limit | Source | Link |', '|---|---|---|---|---|---|---|---|---|');
  for (const [key, f] of Object.entries(FACTS)) out.push(`| \`${key}\` | ${exact(f.value)} | ${f.unit} | ${date(f)} | ${yes(f)} | ${f.range ? f.range.map(big).join(' to ') : ''} | ${f.note ? f.note.split('.').pop() : ''} | ${esc(f.source)} | ${link(f.url)} |`);
  out.push('');

  p('## What is an estimate');
  const tick = (ids) => ids.map((id) => `\`${id}\``).join(', ');
  const ROUND = new Set(['iss', 'scattered-disc', 'oort', 'oort-deep', 'orion-nebula', 'milky-way', 'local-group', 'laniakea']); // 출처가 어림수로 주거나 출처끼리 다른 것
  p(`- Ladder, round typical sizes with no published measurement: ${tick(LADDER.filter((s) => s.estimate && !ROUND.has(s.id)).map((s) => s.id))}.`,
    `- Ladder, round figures where the thing itself moves, sources disagree or the object is a model: ${tick(LADDER.filter((s) => s.estimate && ROUND.has(s.id)).map((s) => s.id))}.`,
    `- Rings that are derived, estimated or forecast: ${tick(STORIES.filter((s) => s.estimate).map((s) => s.id))}.`,
    `- Facts that are rules of thumb, conventions or arithmetic on them: ${tick(Object.entries(FACTS).filter(([, f]) => f.estimate).map(([k]) => k))}.`,
    '- Not flagged, but rounded by the source: `l2`, `trappist-1`, `andromeda`, `crab-nebula`, and every ring whose source says "about" or "more than".',
    '- The city pairs are computed, not estimated: they are exact for the coordinates used, and a different choice of city centre moves them by a few kilometres.');

  p('## Disagreements between sources, and what was not verified');
  p('- Milky Way: NASA gives a disc "about 100,000 light years" across; Wikipedia gives 87,400. The round NASA figure is used.',
    '- Local Group: NASA gives nearly 10 million light-years across; Wikipedia gives 16.7 million. Laniakea: about 400 million light-years; the often quoted 520 million could not be verified.',
    '- Orion Nebula: 1,267 light-years (Wikipedia) against a rounded 1,500 (NASA); 1,300 is used.',
    '- Kármán line: the FAI page could not be opened; the definition is taken from Wikipedia. Audiobook speed: the ACX page could not be opened. Harry Potter word count: a third-party count that could not be checked.',
    '- Scattered disc: 1,000 au is where NASA says the disc ends. Sedna is not an example: NASA classes it as a detached object, and its far point is about 940 to 1,200 au.',
    '- Voyager 1 moves about 3.6 au farther each year, so the name of `light-day` ("As far as Voyager 1") should be checked once a year. Its distance from Earth also swings with the Earth\'s orbit and shrinks from late January to late April 2027; a rough estimate (3.56 au a year outward, an annual swing of about 0.8 au either way from the Earth\'s orbit) puts the least distance near 173.3 au, against 173.1 au for one light-day, so the name should hold through 2027. This was not checked against an ephemeris.',
    '- Solar system: `solar-system` is the width of the planets\' orbits only (Neptune\'s orbit, 60 au across). NASA\'s sheet gives Neptune\'s semi-major axis twice, 30.18 au in the table and 30.07 au in the J2000 elements; the table value is used and the stage is rounded to three digits. Where the solar system ends has no single answer: the main Kuiper Belt ends near 50 au from the Sun, Voyager 1 crossed the heliopause at 121.6 au, and the Oort Cloud may reach 100,000 au.',
    '- Counts given as a range: stars in the Milky Way (100 to 400 billion; the value is the low end) and galaxies in the observable universe (200 billion to 2 trillion; the value is the high end). People ever born: the source prints 117,020,448,575, which is false precision; 117 billion is stored.',
    '- English Wikipedia grows by about 23 million words a month.');

  p('## Ids that left the ladder');
  p('`block`, `yard`, `region`, `geostationary`, `pluto`, `heliopause`, `hundred-ly` and `thousand-ly` were in the provisional ladder and are gone. `geostationary` was 1.12 times away from `earth-circumference`; its altitude is now `FACTS.geostationaryAltitude`, which `src/data/world.js` reads. `heliopause` was 1.42 times away from `light-day`; it is now `FACTS.heliopauseDistance`. `pluto` (39.5 au) was 1.36 times away from `neptune`. `region` carried the city pairs; they now stand in `iss`, `country`, `leo` and `continent`. Code that looks a stage up by one of these ids gets `null` from `journey.stage(id)`.');

  return out.join('\n').replace(/\n+$/, '\n');
}

// 직접 실행하면 SOURCES.md 를 쓴다.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(at('../SOURCES.md'), render());
  console.log('SOURCES.md');
}
