// 비유에 쓰는 상수: 글(단어 · 책 · 읽기), 종이, 높이와 거리. 조사하고 다시 검증한 값이다 (표는 SOURCES.md).
// 모양: FACTS.<name> = { value, unit, source, url?, asOf?, estimate?, range?, note? }.  value 는 항상 유한한 숫자다.
//   estimate = 재거나 정의한 값이 아니라 어림 · 관례 · 계산으로 얻은 값.
//   range    = [아래, 위]. 출처가 범위로 말하는 값이다. 문장에 쓸 때는 한 점이 아니라 범위임을 밝힌다.
//   note     = 이 값을 문장에 쓸 때 함께 보여야 하는 한계 문장의 i18n 키 (journey.note.scale · journey.note.prose).
// 비유의 한계 (글에 빗대는 문장을 쓸 때는 반드시 함께 밝힌다. 문장은 i18n journey.note.*, 해당 상수의 note 가 그 키다):
//   ① 책 · 단어 · 읽는 시간은 "토큰이 모두 영어 산문이라면"일 때의 값이다. 코드 · 한국어 · 최신 토크나이저에서는 토큰당 글자가 더 적다.
//   ② 에이전트 토큰의 대부분은 캐시 읽기다. 같은 글을 다시 읽은 것이지 새로 쓴 글이 아니다 (journey.note.cache: 토큰 합계를 글에 빗댈 때마다).
//   ③ 토큰 하나 = 1 cm 는 윗값이다: 최신 토크나이저로는 영어가 0.5~1.0 cm, 한중일 글자가 0.4~0.7 cm 쯤이다.
//      1 cm 일 때 150토큰이 책상 너비(1.5 m)이고, 100토큰으로는 화면(50토큰)만 지난다.

const OPENAI = 'https://help.openai.com/en/articles/4936856-what-are-tokens-and-how-to-count-them';
const CLAUDE_MODELS = 'https://platform.claude.com/docs/en/about-claude/models/overview';
const BRYSBAERT = 'https://doi.org/10.1016/j.jml.2019.104047';
const EARTH = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html';
const MOON = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html';
const ESA_ORBITS = 'https://www.esa.int/Enabling_Support/Space_Transportation/Types_of_orbits';
const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const LOC = 'https://www.loc.gov/static/portals/about/reports-and-budgets/documents/annual-reports/AR25-digital_accessibility.pdf';
const C = 299792458;

export const FACTS = {
  // ── 리포트의 약속: 토큰 하나를 글자로 찍으면 약 1 cm
  metresPerToken: { value: 0.01, unit: 'm per token', estimate: true, note: 'journey.note.scale', source: 'Scale chosen for this report: about 4 characters per token × 2.54 mm per character (10-pitch typewriter, 12 pt Courier) = 1.016 cm. The upper end: newer tokenizers give about 0.5–1.0 cm for English and 0.4–0.7 cm for Chinese, Japanese and Korean', url: OPENAI },

  // ── 토큰과 글 (영어 산문 기준)
  charsPerToken: { value: 4, unit: 'characters per token', estimate: true, note: 'journey.note.prose', source: 'OpenAI Help Center rule of thumb for English: "1 token is approximately 4 characters" (measured 3.7–5.3 on real texts; Google gives the same figure)', url: OPENAI },
  wordsPerToken: { value: 0.75, unit: 'words per token', estimate: true, note: 'journey.note.prose', source: 'OpenAI Help Center rule of thumb for English: "100 tokens are approximately 75 words" (measured 0.67–0.87 on real texts)', url: OPENAI },
  charsPerTokenNewTokenizer: { value: 2.5, unit: 'characters per token', estimate: true, note: 'journey.note.prose', source: 'Anthropic models overview: 1 million tokens is about 2.5 million characters on the current Claude tokenizer (Opus 4.7 and later)', url: CLAUDE_MODELS },
  wordsPerTokenNewTokenizer: { value: 0.555, unit: 'words per token', estimate: true, note: 'journey.note.prose', source: 'Anthropic models overview: 1 million tokens is about 555,000 words on the current Claude tokenizer, about 750,000 before it', url: CLAUDE_MODELS },
  newTokenizerMultiplier: { value: 1.3, unit: 'times more tokens', estimate: true, source: 'Anthropic glossary: Claude 4.7 and later produce "approximately 30 percent more tokens for the same text" than earlier models; it depends on the content', url: 'https://platform.claude.com/docs/en/about-claude/glossary' },

  // ── 책과 쪽
  wordsPerPage: { value: 300, unit: 'words per printed page', estimate: true, note: 'journey.note.prose', source: 'Rule of thumb for a trade paperback; guides give 240–390 by page size. No industry standard exists', url: 'https://cmosshoptalk.com/2021/09/21/counting-pages-or-words-in-a-manuscript-submission' },
  wordsPerManuscriptPage: { value: 250, unit: 'words per manuscript page', estimate: true, source: 'Standard manuscript format: 25 double-spaced lines of a monospaced font are counted as 250 words (Wikipedia; Chicago Manual of Style gives 250–300)', url: 'https://en.wikipedia.org/wiki/Standard_manuscript_format' },
  wordsPerNovel: { value: 90000, unit: 'words', estimate: true, note: 'journey.note.prose', source: "Writer's Digest (2016) submission guide: 80,000–100,000 words is the safe range for an adult novel; the midpoint. A convention, not a measured average", url: 'https://writersdigest.com/whats-new/word-count-for-novels-and-childrens-books-the-definitive-post' },
  pagesPerNovel: { value: 300, unit: 'pages', estimate: true, note: 'journey.note.prose', source: 'Derived: 90,000 words ÷ 300 words per printed page' },
  tokensPerNovel: { value: 120000, unit: 'tokens', estimate: true, note: 'journey.note.prose', source: 'Derived: 90,000 words ÷ 0.75 words per token. Measured with the o200k_base tokenizer on book prose: about 122,400; on the current Claude tokenizer about 162,000' },
  paperbackThickness: { value: 0.019, unit: 'm', estimate: true, source: 'Amazon KDP spine formula: 300 pages × 0.0635 mm per page of cream paper = 19 mm', url: 'https://kdp.amazon.com/en_US/help/topic/G201953020' },

  // ── 읽기와 말하기 (영어)
  readingWordsPerMinute: { value: 238, unit: 'words per minute', note: 'journey.note.prose', source: 'Brysbaert 2019 (Journal of Memory and Language 109), a meta-analysis of 190 studies: adults read English non-fiction silently at 238 words per minute; most fall between 175 and 300', url: BRYSBAERT },
  readingWordsPerMinuteFiction: { value: 260, unit: 'words per minute', note: 'journey.note.prose', source: 'Brysbaert 2019: adults read English fiction silently at 260 words per minute; most fall between 200 and 320', url: BRYSBAERT },
  readingAloudWordsPerMinute: { value: 183, unit: 'words per minute', note: 'journey.note.prose', source: 'Brysbaert 2019: average reading-aloud rate, from 77 studies', url: BRYSBAERT },
  audiobookWordsPerMinute: { value: 155, unit: 'words per minute', estimate: true, note: 'journey.note.prose', source: 'Planning figure of about 9,300 words per finished hour of audiobook (ACX, as quoted by secondary sources; the page itself could not be opened)', url: 'https://help.acx.com/s/article/how-long-will-my-narrated-audiobook-be' },
  lifetimeReadingWords: { value: 10014278400, unit: 'words', estimate: true, note: 'journey.note.prose', source: 'Derived: reading without a break for 80 years at 238 words per minute (238 × 60 × 24 × 365.25 × 80)', url: BRYSBAERT },

  // ── 큰 글 뭉치
  bibleWords: { value: 783137, unit: 'words', source: 'King James Bible, traditional count (a fresh count of the Project Gutenberg text gives 790,394)', url: 'https://wordcounter.net/blog/2015/12/08/10975_how-many-words-bible.html' },
  bibleTokens: { value: 1075612, unit: 'tokens', note: 'journey.note.prose', source: 'King James Bible (Project Gutenberg #10, verse numbers removed) counted with the o200k_base tokenizer; about 1.4 million on the current Claude tokenizer', url: 'https://www.gutenberg.org/cache/epub/10/pg10.txt' },
  harryPotterWords: { value: 1084170, unit: 'words', estimate: true, source: 'The seven Harry Potter novels: a widely repeated third-party count that could not be checked against the text', url: 'https://wordcounter.net/blog/?p=922' },
  britannicaWords: { value: 44000000, unit: 'words', estimate: true, source: 'Guinness World Records: the last printed Encyclopaedia Britannica (32 volumes, 2010) has "more than 44 million words"; Wikipedia says about 40 million', url: 'https://www.guinnessworldrecords.com/world-records/67347-largest-encyclopedia-english' },
  wikipediaEnWords: { value: 5347071643, unit: 'words', asOf: '2026-12-23', source: 'English Wikipedia, words in articles (MediaWiki site statistics, read 23 Dec 2026); it grows by about 23 million words a month', url: 'https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json' },
  wikipediaEnArticles: { value: 7282144, unit: 'articles', asOf: '2026-12-23', source: 'English Wikipedia, number of articles (MediaWiki site statistics, read 23 Dec 2026)', url: 'https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json' },
  wikipediaEnTokens: { value: 7.1e9, unit: 'tokens', asOf: '2026-12-23', estimate: true, note: 'journey.note.prose', source: 'Derived: 5,347,071,643 words ÷ 0.75 words per token. Sampling with the o200k_base tokenizer gives 7.0–7.3 billion; about 9.6 billion on the current Claude tokenizer' },
  wikipediaKoWords: { value: 310057185, unit: 'words', asOf: '2026-12-23', source: 'Korean Wikipedia, space-delimited words in articles (MediaWiki site statistics, read 23 Dec 2026); not comparable one to one with English words', url: 'https://ko.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json' },
  libraryOfCongressBooks: { value: 26135318, unit: 'books', asOf: '2025-09-30', source: 'Library of Congress, Annual Report for fiscal 2025, Table 4: cataloged books in the classified collections. Not the 184 million items of all kinds', url: LOC },
  libraryOfCongressTokens: { value: 3.2e12, unit: 'tokens', asOf: '2025-09-30', estimate: true, note: 'journey.note.prose', source: 'Derived, order of magnitude only (2–4 trillion): 26,135,318 books × 90,000 words × 1.36 tokens per word, as if every volume were an English novel', url: LOC },
  nationalLibraryOfKoreaBooks: { value: 12838029, unit: 'books', asOf: '2025-12-31', source: 'National Library of Korea, collection status: domestic and foreign books (15,091,683 items of all kinds)', url: 'https://nl.go.kr/NL/contents/N50106020200.do' },

  // ── 종이 (쌓아 올리는 비유)
  a4Width: { value: 0.21, unit: 'm', source: 'ISO 216: A4 is 210 × 297 mm', url: 'https://en.wikipedia.org/wiki/ISO_216' },
  a4Height: { value: 0.297, unit: 'm', source: 'ISO 216: A4 is 210 × 297 mm', url: 'https://en.wikipedia.org/wiki/ISO_216' },
  sheetThickness: { value: 0.000108, unit: 'm', source: 'Double A 80 g/m² copy paper data sheet: 108 µm (ISO 534, ± 2); other 80 g/m² papers run 97–110 µm', url: 'https://www.europapier.at/AT%20Produktdatenbl%C3%A4tter/Office/Double%20A_TDS_08_2024.pdf' },
  sheetMass: { value: 0.00499, unit: 'kg', source: 'One A4 sheet of 80 g/m² paper: 80 g/m² × 0.210 m × 0.297 m = 4.99 g (nominal; ISO 216 area)', url: 'https://en.wikipedia.org/wiki/ISO_216' },
  wordsPerA4Page: { value: 500, unit: 'words per page', estimate: true, note: 'journey.note.prose', source: 'Rule of thumb for a single-spaced page of 12 pt text with 1-inch margins (Howard Community College library); a completely filled page holds 640–920', url: 'https://howardcc.libanswers.com/faq/69833' },
  tokensPerA4Page: { value: 667, unit: 'tokens per page', estimate: true, note: 'journey.note.prose', source: 'Derived: 500 words per page ÷ 0.75 words per token' },

  // ── 높이와 길이 (지상)
  eiffelTowerHeight: { value: 330, unit: 'm', asOf: '2022-03-15', source: 'Eiffel Tower, height to the tip since a new antenna was added on 15 March 2022 (Wikipedia, citing Reuters)', url: 'https://en.wikipedia.org/wiki/Eiffel_Tower' },
  lotteWorldTowerHeight: { value: 554.5, unit: 'm', source: 'Lotte World Tower, Seoul: architectural height (CTBUH Skyscraper Center)', url: 'https://www.skyscrapercenter.com/building/lotte-world-tower/88' },
  burjKhalifaHeight: { value: 828, unit: 'm', source: 'Burj Khalifa, Dubai: architectural height (CTBUH Skyscraper Center)', url: 'https://www.skyscrapercenter.com/building/burj-khalifa/3' },
  everestHeight: { value: 8848.86, unit: 'm', asOf: '2020-12', source: 'Mount Everest: height announced jointly by Nepal and China in December 2020 (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Mount_Everest' },
  airlinerCruiseAltitude: { value: 10668, unit: 'm', estimate: true, source: 'Airliners typically cruise between 31,000 and 38,000 ft; 35,000 ft taken as the middle (Wikipedia, Cruise (aeronautics))', url: 'https://en.wikipedia.org/wiki/Cruise_(aeronautics)' },
  marathonLength: { value: 42195, unit: 'm', source: 'Marathon distance, standardised in 1921 (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Marathon' },
  greatWallLength: { value: 21196180, unit: 'm', asOf: '2012-06-05', source: 'Great Wall of China: official total of all walls and trenches of every dynasty, 21,196.18 km (2012 survey, via Wikipedia); not one continuous line', url: 'https://en.wikipedia.org/wiki/Great_Wall_of_China' },

  // ── 지구 둘레의 높이
  karmanLine: { value: 1e5, unit: 'm', source: 'FAI definition of where space begins: 100 km above mean sea level (via Wikipedia)', url: 'https://en.wikipedia.org/wiki/K%C3%A1rm%C3%A1n_line' },
  issAltitude: { value: 4e5, unit: 'm', asOf: '2026-12', estimate: true, source: 'NASA: average altitude of approximately 250 miles; a round figure, the station was 412–421 km up in December 2026 (CelesTrak orbital elements)', url: 'https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-the-international-space-station/' },
  lowEarthOrbitCeiling: { value: 2e6, unit: 'm', source: 'ESA, Types of orbits: low Earth orbit is "under altitudes of 2000 km"', url: ESA_ORBITS },
  gpsAltitude: { value: 2.02e7, unit: 'm', source: 'ESA Navipedia: GPS satellites orbit at an altitude of 20,200 km', url: 'https://gssc.esa.int/navipedia/index.php/GPS_Space_Segment' },
  geostationaryAltitude: { value: 3.5786e7, unit: 'm', source: 'ESA, Types of orbits: geostationary satellites orbit "at an altitude of 35 786 km" above the equator', url: ESA_ORBITS },

  // ── 지구와 달
  earthRadius: { value: 6.371e6, unit: 'm', source: 'NASA Earth Fact Sheet: volumetric mean radius 6,371.0 km', url: EARTH },
  earthEquatorialRadius: { value: 6.378137e6, unit: 'm', source: 'NASA Earth Fact Sheet: equatorial radius 6,378.137 km', url: EARTH },
  earthCircumference: { value: 4.0075017e7, unit: 'm', source: 'Around the equator: 2π × 6,378.137 km (NASA Earth Fact Sheet)', url: EARTH },
  moonDistance: { value: 3.844e8, unit: 'm', source: 'NASA Moon Fact Sheet: mean Earth–Moon distance (semi-major axis) 384,400 km, centre to centre', url: MOON },
  moonPerigee: { value: 3.633e8, unit: 'm', source: 'NASA Moon Fact Sheet: mean perigee 363,300 km', url: MOON },
  moonApogee: { value: 4.055e8, unit: 'm', source: 'NASA Moon Fact Sheet: mean apogee 405,500 km', url: MOON },
  artemis2MaxDistance: { value: 4.06771e8, unit: 'm', asOf: '2026-04-06', source: 'Artemis II: the farthest a crew has been from Earth, 252,756 miles (406,771 km) on 6 April 2026 (NASA flight-day blog)', url: 'https://www.nasa.gov/blogs/missions/2026/04/06/artemis-ii-flight-day-6-crew-wraps-historic-lunar-flyby/' },

  // ── 빛과 천문 단위
  speedOfLight: { value: C, unit: 'm/s', source: 'SI definition of the metre (exact)', url: 'https://en.wikipedia.org/wiki/Speed_of_light' },
  lightSecond: { value: C, unit: 'm', source: 'Exact: 1 s × 299,792,458 m/s' },
  lightMinute: { value: C * 60, unit: 'm', source: 'Exact: 60 s × 299,792,458 m/s' },
  lightHour: { value: C * 3600, unit: 'm', source: 'Exact: 3,600 s × 299,792,458 m/s' },
  lightDay: { value: C * 86400, unit: 'm', source: 'Exact: 86,400 s × 299,792,458 m/s' },
  lightYear: { value: 9.4607304725808e15, unit: 'm', source: 'IAU: a Julian year (365.25 days) × 299,792,458 m/s (exact)', url: 'https://en.wikipedia.org/wiki/Light-year' },
  astronomicalUnit: { value: 1.495978707e11, unit: 'm', source: 'IAU 2012 Resolution B2 (exact by definition)', url: 'https://en.wikipedia.org/wiki/Astronomical_unit' },

  // ── 태양계 바깥쪽
  sunRadius: { value: 6.957e8, unit: 'm', source: 'NASA Sun Fact Sheet: volumetric mean radius 695,700 km', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html' },
  neptuneOrbitRadius: { value: 4.514953e12, unit: 'm', source: 'NASA Neptune Fact Sheet: semi-major axis 4,514.953 million km (30.18 au); the J2000 orbital elements on the same sheet give 30.07 au', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/neptunefact.html' },
  l2Distance: { value: 1.5e9, unit: 'm', source: 'NASA: the Sun–Earth L2 point, where the Webb telescope orbits, is 1.5 million km from Earth', url: 'https://science.nasa.gov/mission/webb/orbit/' },
  heliopauseDistance: { value: 1.8191101077e13, unit: 'm', asOf: '2012-08-25', source: 'Voyager 1 crossed the heliopause on 25 Aug 2012 at 121.6 au from the Sun (JPL Horizons; NASA says "about 122 AU"). The boundary moves and differs by direction', url: 'https://science.nasa.gov/mission/voyager/interstellar-mission/' },
  voyager1Distance: { value: 2.5956391804e13, unit: 'm', asOf: '2026-12-23', source: 'Voyager 1, distance from Earth on 23 Dec 2026: 173.508 au (JPL Horizons)', url: HORIZONS },
  voyager1MetresPerYear: { value: 5.32495207e11, unit: 'm per year', asOf: '2026-12-23', source: 'Voyager 1, growth of its distance from Earth over the next 365 days: about 3.56 au (JPL Horizons)', url: HORIZONS },

  // ── 세는 비유
  milkyWayStars: { value: 1e11, range: [1e11, 4e11], unit: 'stars', estimate: true, source: 'NASA Imagine the Universe: "approximately 100 billion stars"; estimates run up to 400 billion. The value is the low end of the range', url: 'https://imagine.gsfc.nasa.gov/science/objects/milkyway1.html' },
  observableGalaxies: { value: 2e12, range: [2e11, 2e12], unit: 'galaxies', estimate: true, source: 'NASA (2016, Conselice et al.): at least ten times the earlier estimate of about 200 billion. The value is the high end of the range', url: 'https://science.nasa.gov/missions/hubble/hubble-reveals-observable-universe-contains-10-times-more-galaxies-than-previously-thought/' },
  humansEverBorn: { value: 1.17e11, unit: 'people', asOf: '2022-11-15', estimate: true, source: 'Population Reference Bureau (Kaneda and Haub, 2022): "about 117 billion" people have ever been born; its table gives 117,020,448,575, a semi-scientific estimate whose digits carry no precision', url: 'https://www.prb.org/articles/how-many-people-have-ever-lived-on-earth/' },
  worldPopulation: { value: 8335111500, unit: 'people', asOf: '2027-01-01', estimate: true, source: 'UN World Population Prospects 2024, medium variant: population on 1 January 2027', url: 'https://population.un.org/wpp/' },
};
