# Token Voyage 개발 안내

토큰 사용량을 "한 줄로 인쇄한 글자의 길이"로 바꿔, 내 컴퓨터에서 우주까지 물러나며 보여 주는 3D 리포트의 소스입니다.
결과물은 네트워크 없이 열리는 HTML 한 장입니다. 약속과 규칙은 `SPEC.md` 에 있고, **실제로 만들어진 모양은 그 끝의 "Appendix: as built"** 입니다.
본문과 부록이 다르면 부록과 코드가 맞습니다. 모듈을 만들기 전에 부록 A.1(파일 주인) · A.2(app) · 자기 모듈에 해당하는 절을 읽으세요.

## 빌드

```bash
pnpm install
node build.mjs                                              # → ../assets/template.html (데이터 자리가 비어 있는 틀)
node build.mjs --data fixtures/medium.json --out out/medium.html   # fixture 를 넣은 미리보기만 만든다 (틀은 건드리지 않는다)
pnpm fixtures                                               # tiny · small · medium · huge 를 out/ 에 한꺼번에
```

빌드가 하는 일, 순서대로:

1. `src/i18n/<언어>/<모듈>.json` → `src/i18n/tables.gen.js` 생성과 검사. 다음은 **빌드 실패**입니다: 키가 `<모듈>.` 으로 시작하지 않음, 중복 키,
   영어에 없는 키, 한국어에 빠진 키, 영어와 다른 `{칸}`, 소스의 `t('a.b')` 가 영어 표에 없음. 그 밖의 언어에서 빠진 키는 개수만 알려 줍니다(영어로 대신 표시).
2. CSS 이름 규칙 검사(`tools/css-check.mjs`, SPEC A.9). 어기면 **빌드 실패**이고 파일·줄·이유를 알려 줍니다.
3. `src/main.js` 를 esbuild 로 한 파일로 묶기 (`--no-minify` 로 읽을 수 있는 번들).
4. `src/styles/*.css` 를 정해진 순서로 이어 붙이기 (`build.mjs` 의 `CSS_ORDER`, 목록에 없는 파일은 그 뒤에 이름순).
5. `THIRD_PARTY_NOTICES.txt`(번들에 든 패키지의 라이선스 전문)를 페이지 끝에 주석으로 넣기. 번들에 패키지를 더하면 이 파일에도 더합니다(단위 테스트가 확인합니다).

`tables.gen.js` 는 생성 파일이라 저장소에 넣지 않습니다.

## 테스트와 점검

```bash
node --test tools/*.test.mjs        # 브라우저 없이: 모델 · 여정 · 포맷 · 설정/언어/기간 · 모듈 계약 · 금지 규칙(§3) · CSS/i18n 검사기
node tools/smoke.mjs                # 움직이는 화면을 실제로 조작: 재생, 탭, 줌, 끌기, 언어·단위·기간, 패널 포커스, 서랍, 해시, 저장
node tools/contract.mjs             # 부록의 약속을 브라우저에서 하나씩 확인 (25항목). --only 이름  --list  --dir 다른빌드폴더
node tools/determinism.mjs          # 같은 고정 상태를 두 번 그려 픽셀이 같은지. 상태는 레이어·슬라이드에서 뽑는다. --hash "…" 로 추가
node tools/perf.mjs                 # renderFrame 300번의 프레임 시간 (세 배율, dpr 1 · 2)
pnpm check                          # test → fixtures → smoke → contract → determinism

# 손으로 돌리는 것 (pnpm check 에는 없다)
pnpm e2e:export                     # 영상 내보내기를 끝까지: MP4 를 만들어 ffmpeg · ffprobe 로 확인. --only ui,card,cancel,restore,context,fallback,blocked,fixtures,ko,edges
node tools/rank.e2e.mjs [--backend <token-usage-ranking 폴더>] [--state <폴더>] [--port 8811] [--shots <폴더>] [--keep]
                                    # 랭킹을 끝까지: 이 컴퓨터의 wrangler dev --local + 헤드리스 크롬. 배포된 서버에는 보내지 않는다(--remote 없음, 로그인 없음)
node tools/rank.shots.mjs <폴더> [--only intro,ready-blend] [--sizes desktop,phone,tablet] [--langs en,ko] [--fixtures medium] [--pages 3] [--reduced-motion]
                                    # 랭킹 화면 전부의 스크린샷. 서버의 답은 브라우저 안에서 지어낸다
```

- `smoke` · `contract` · `determinism` · `perf` 는 `out/*.html` 을 씁니다. 먼저 `pnpm fixtures` 를 돌리세요.
- **콘솔 경고도 실패입니다.** 도구들은 콘솔 오류 · 경고 · 페이지 오류 · 실패한 요청 · `file:` 이 아닌 요청이 하나라도 있으면 실패로 끝납니다.
  빠진 번역 키, 채우지 않은 `{칸}`, 모르는 이징·아이콘 이름, three.js 의 경고가 모두 여기서 걸립니다.
- 모듈의 단위 테스트는 `tools/<모듈>.test.mjs` 에 둡니다. `i18n.js` 나 `app.js` 를 가져오는 테스트는 `before` 에서 `generateI18n(root)` 을 먼저 부릅니다(`tools/core.test.mjs` 참고).
- `tools/rules.test.mjs` 가 소스에서 금지된 것을 찾습니다: `Math.random`, `src/rank/client.js` 밖의 시계(`Date.now` · `performance.now` · 인자 없는 `new Date()`)와
  네트워크 API, `innerHTML` 류, three.js 조명과 조명이 필요한 재질.
- **배포된 랭킹 서버에는 어떤 시험 요청도 보내지 않습니다.** fixture 의 `ranking.url` 은 빈 문자열로 두고, 끝까지 가는 시험은 `tools/rank.e2e.mjs` 의 로컬 서버로만 합니다.

## 스크린샷

```bash
node tools/shot.mjs out/medium.html out/a.png --size 1440x900 --hash "mode=explore&log=7&freeze=1"
node tools/shots.mjs 목록.json [--only 이름조각]      # 여러 장을 브라우저 하나로 (목록 형식은 파일 머리말)
```

옵션: `--dpr 2` `--lang ko-KR` `--no-webgl` `--reduced-motion` `--eval "js"` `--log`(콘솔 출력을 모두 보여 주고 실패로 치지 않음).
해시에 `freeze=1` 이 있으면 `html[data-ready="1"]` 을 기다렸다가 찍습니다. **찍은 그림은 반드시 열어서 봅니다.**

## URL 해시

`#lang=ko&mode=explore&log=7.2&slide=zoom&st=12.5&freeze=1&period=2026&panel=data&rm=1&q=low&rank=mock&size=portrait`

| 키 | 뜻 |
|---|---|
| `lang` | 언어 코드 (`ko`, `en`, `ar` …) |
| `mode` | `story` `explore` `passport` `data` `rank` |
| `log` | 보기 배율: 보기 반경(m)의 log10, -0.5 … 26.7 |
| `slide`, `st` | `slide` 만: 그 슬라이드의 자막이 다 나온 시점 · `st` 만: 스토리 전체 시간(초) · 둘 다: 그 슬라이드 안에서 `st` 초 |
| `freeze=1` | 자동 재생과 화면 루프 없이 그 상태 한 장만 그린 뒤 `data-ready="1"` |
| `period` | `all` 또는 연도 |
| `panel` | 열어 둘 패널 (`settings` `share` `export` `data` `passport` `rank`) |
| `rm=1` | 움직임 줄이기 · `q=low|high` 화질 · `rank=mock` 가짜 랭킹 통계 · `size=portrait|landscape` 무대를 영상 비율로 |

해시로 준 값은 저장하지 않습니다. 깨진 해시(잘린 `%` 이스케이프)로도 부팅은 멈추지 않습니다.
도구용 창구: `window.__voyage = { app, renderFrame(time), storyDuration }`.

## 어디에 무엇이 있나

| 위치 | 내용 | 주인 |
|---|---|---|
| `src/main.js` | 부팅. 모든 모듈을 정적으로 가져오고, 모듈마다 따로 감싸 하나가 깨져도 나머지가 뜬다 | 동결 |
| `src/app.js` | app 객체, 설정 저장소, 이벤트 버스(구독 함수 격리), `app.ui` 창구, 해시 해석 | 동결 |
| `src/model.js` `format.js` `i18n.js` `journey.js` | 집계, 숫자·거리 표기, 번역, 토큰 → 거리 사다리 | 동결 |
| `src/util/` | `rng.js` `ease.js` `dom.js` `color.js` | 동결 |
| `src/engine/` | 시계, 렌더러, 레이어 관리자, 카메라 리그, 탐색 입력, 오버레이 캔버스, 라벨, 화질 감시 | 동결 |
| `src/data/world.js` | 레이어들이 함께 쓰는 기준점과 좌표계(책상·방·집·길, 지구·달, 황도·적도·은하 좌표) | 동결 |
| `src/data/tools.js` | 도구 이름과 계열. 도구의 이름은 여기에만 있다 | 동결 |
| `src/data/` 나머지 | 조사한 값과 출처: 사다리 52단계 · 큰 이야기 16개 · 비유 상수, 사전 분포(랭킹), 시간대 → 도시 · 육지 마스크(지구), 이동 수단의 빠르기(탐색) | 표의 모듈 |
| `src/scene/` | 레이어 11개와 `backdrop.js` · `reach.js`(내 줄 · 고리 · 화면 끝 화살표) · `kit.js`(동결). `<id>.*.js` 는 그 레이어만 쓰는 파일 | 레이어별 |
| `src/story/` | `director.js`(동결), 타임라인(11장, 자료가 없는 장은 빠진다) · 자막과 그림 · 숫자 올리기 | 스토리 |
| `src/ui/` | 뼈대 `shell.js`(동결), 레일 · 탐색 조작부, 설정 · 내보내기 · 공유 패널, `panels/` 의 데이터 · 여권 · 랭킹 | 모듈별 |
| `src/passport/` | 스탬프와 배지: 규칙(`stamps.js` `badges.js`) · 글자(`*.text.js`) · 그림(`*.art.js` `stamps.neon.js`) | 여권 |
| `src/rank/` | 보낼 자료(`payload.js`) · 서버와 주고받기(`client.js`) · 화면에 적는 숫자(`view.js`, 스토리 · 카드 · 배지도 쓴다) | 랭킹 |
| `src/export/` | 영상: 한 장씩 그리기(`video.js`) · 인코딩(`encode.js`) · MP4(`mp4.js`) | 내보내기 |
| `src/i18n/<언어>/<모듈>.json` | 글자. 키는 `<모듈>.<이름>` | 그 모듈 |
| `src/styles/<모듈>.css` | 모듈별 스타일. 변수와 공통 부품은 `base.css` · `panels.css`(동결) | 그 모듈 |
| `tools/` | 테스트, 스크린샷, 점검 도구, fixture 생성기 | 동결 (자기 `<모듈>.test.mjs` 는 자기 것) |

전체 표는 SPEC A.1 입니다. 모듈은 모두 합쳐졌습니다. 다시 나눠서 작업할 때는 **자기 파일만 고칩니다.** 작업은 파일을 복사해 합치므로, 남의 파일이나 동결 파일을 고치면 합칠 때 사라지거나 남의 작업을 지웁니다.
동결 파일에 바꿀 것이 생기면(새 아이콘, kit 도우미, 의존성 추가 …) 고치지 말고 보고서에 적어 주세요. 대부분은 확장점으로 해결됩니다:
레이어의 `poses`(카메라 자세), `src/scene/<id>.*.js`(자기만 쓰는 도우미), `icon('M… 경로')`, `determinism.mjs --hash`.

## 모듈을 만들 때 자주 쓰는 것

**글자 더하기.** `src/i18n/en/<모듈>.json` 과 `ko/<모듈>.json` 에 같은 키를 넣고 `app.t('모듈.이름', { 변수 })` 로 씁니다.

- 복수형은 `{ "one": "…", "other": "…" }` 꼴이고, 고르는 값은 숫자 `count`, 화면에 보일 숫자는 따로 포맷한 칸으로 줍니다: `t('format.ly', { count: n, n: fmt.full(n) })`.
- 번역된 조각을 이어 붙이지 않습니다. 이름(단계·고리·모델)은 쌍점 뒤나 별도 줄에만 넣습니다: `"다음 목적지: {stage}"` (O), `"{stage}까지 {percent}"` (X, 조사가 이름에 따라 달라집니다).
- `app.t` 와 `app.fmt` 는 언어가 바뀌어도 같은 객체라 `init` 에서 `const { t, fmt } = app` 로 잡아 두어도 됩니다. `app.model` · `app.journey` · `app.lang` 은 바뀌므로 쓸 때마다 `app` 에서 읽습니다.

**스타일 더하기.** `src/styles/<모듈>.css` 에 쓰고, 모든 선택자에 자기 클래스를 하나 이상 넣습니다: `.data`, `.data__row`, `.data--wide`, `.data-chart`.

- 그 밖에 쓸 수 있는 클래스는 공통 부품(`.btn` `.icon-btn` `.panel…` `.stats` `.stat…` `.table` `.num` `.swatch` `.field…` `.sr-only`)과 상태(`.is-*` `.has-*`)뿐입니다.
  공통 부품은 자기 블록 안에서만 꾸밉니다: `.data .table td { … }`.
- 전역 상태는 `<html>` 의 속성으로 봅니다: `html[data-mode="explore"] .rail { … }`, `[dir="rtl"] .data__row { … }`. 움직임 줄이기는 `html[data-rm="1"]` 에서 전환·애니메이션이 모두 꺼지므로 평소대로 쓰면 됩니다.
- `#id` 선택자, CSS 중첩, `@import`, `@font-face` 는 쓰지 않습니다. `@keyframes` 이름은 `<모듈>-` 로 시작합니다.

**패널.** `app.ui.registerPanel({ id, title: () => 글자, size: 'side' | 'full', render(body, app) })`.

- `full` 은 모드 화면이고 id 가 모드 이름(`passport` `data` `rank`)이어야 합니다. `side` 는 그 위에 겹쳐 열리는 서랍입니다.
- 언어·기간·랭킹이 바뀌면 뼈대가 `render` 를 다시 부르고 포커스(`data-key` → `id` → 순서)와 스크롤을 되돌립니다. 컨트롤에 `data-key` 를 주세요. 제자리에서 고치고 싶으면 `render` 가 `{ update(reason), cleanup() }` 을 돌려줍니다.
- `render` 가 던져도 뼈대는 서 있고 패널에 안내가 나옵니다(콘솔에 `[panel <id>]`).

**레이어.** `createLayer(app)` 이 `{ id, unitLog, range, object, poses?, animated?, update(frame), labels(frame), dispose() }` 를 돌려줍니다 (SPEC A.4).

- 단계의 거리는 `journey.stage(id).m` 에서 읽습니다. 나라에 따라 도시 쌍이 그 자리에 설 수 있으므로(`stage.variant`) 외운 숫자를 쓰지 않습니다.
- 재질은 `scene/kit.js` 의 도우미로 만듭니다. 조명은 없고 넣을 수도 없습니다(입체감은 `shadedMaterial`).
- 공유하는 치수와 좌표계는 `data/world.js` 에서 가져옵니다(값을 베끼지 않습니다).
- 시간은 `frame.time`, 난수는 `util/rng.js` 만. `frame.story` 는 스토리 모드가 아니면 `null` 입니다.
- 시간에 따라 움직이는 레이어는 `animated` 를 켜야 가만히 있을 때도 그려집니다. `update` 밖에서 그림을 바꿨으면 `app.engine.requestRender()` 를 부릅니다.
- 라벨에 `fact`(번역 키)를 달면 탐색 모드에서 눌렀을 때 설명 카드가 뜹니다. 사다리 고리와 같은 것을 부르는 라벨에는 `names` 를 달아 이름이 두 번 나오지 않게 합니다(SPEC A.5).

**랭킹 정보.** 순위·참여자·모델 비율은 `app.rank.stats` 에서만 읽습니다. 동의하지 않은 사용자에게는 `null` 이라 아무것도 보이지 않습니다 (SPEC A.10).
순위를 적을 때는 `rank/view.js` 의 `percentView` · `percentTexts` 를 씁니다(1~99%, 언제나 구간과 함께). 비교 대상은 "사용량을 공유한 사람들"이고, "전 세계"나 "모든 개발자"라고 쓰지 않습니다.
