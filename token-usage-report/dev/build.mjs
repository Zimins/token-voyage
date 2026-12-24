// src/ 를 하나의 HTML 파일로 묶는다. three.js 등 의존성도 함께 인라인되어 오프라인에서 열린다.
// 사용법: node build.mjs [--no-minify] [--quiet]                      → ../assets/template.html (데이터 자리가 빈 틀)
//         node build.mjs --data fixtures/x.json [--out out/x.html]    → 데이터까지 채운 미리보기 파일만 만든다 (틀은 건드리지 않는다)
// 하는 일: ① i18n 표 생성과 검사(src/i18n/tables.gen.js) ② CSS 이름 규칙 검사 ③ JS 번들 ④ CSS 이어 붙이기 ⑤ src/index.html 의 표시 세 곳 채우기
import { build } from 'esbuild';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateI18n, LANG_CODES } from './tools/i18n-gen.mjs';
import { checkStyles } from './tools/css-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const quiet = args.includes('--quiet');

// CSS 는 src/styles/<module>.css 를 아래 순서로 이어 붙인다. 목록에 없는 파일은 그 뒤에 이름순으로 붙는다.
// 순서가 곧 우선순위다: base(변수·리셋) → 화면 뼈대 → 개별 UI → 패널 내용 → 스토리.
const CSS_ORDER = ['base', 'shell', 'rail', 'explore', 'panels', 'settings', 'data', 'passport', 'rank', 'export', 'share', 'signals', 'story'];

// ① i18n: 규칙을 어기면(tools/i18n-gen.mjs 머리말) 여기서 멈춘다.
let i18n;
try { i18n = generateI18n(here); } catch (e) { console.error(e.message); process.exit(1); }
if (!quiet) {
  const lacking = LANG_CODES.filter((l) => i18n.missing[l].length).map((l) => `${l} ${i18n.missing[l].length}`);
  console.log(`i18n 키 ${i18n.keys}개 · ko 빠진 키 ${i18n.missing.ko.length}개 · 그 밖의 언어에서 빠진 키(영어로 대신 표시): ${lacking.length ? lacking.join(', ') : '없음'}`);
}

// ② CSS 이름 규칙 (tools/css-check.mjs)
const styleDir = join(here, 'src/styles');
const cssErrors = checkStyles(styleDir);
if (cssErrors.length) { console.error(`CSS 규칙 위반 ${cssErrors.length}건 (SPEC A.9)\n  ${cssErrors.join('\n  ')}`); process.exit(1); }

// ③ JS
const result = await build({
  entryPoints: [join(here, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !args.includes('--no-minify'),
  target: ['chrome110', 'safari16.4', 'firefox115'],
  legalComments: 'inline', // three.js 등의 라이선스 표기를 번들 안에 남긴다
  loader: { '.json': 'json', '.glsl': 'text', '.css': 'text', '.svg': 'text' },
  write: false,
  logLevel: 'warning',
}).catch(() => process.exit(1)); // 오류 내용은 esbuild 가 이미 찍었다
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// ④ CSS
const present = readdirSync(styleDir).filter((f) => f.endsWith('.css')).map((f) => f.slice(0, -4));
const cssNames = [...CSS_ORDER.filter((n) => present.includes(n)), ...present.filter((n) => !CSS_ORDER.includes(n)).sort()];
const css = cssNames.map((n) => `/* ${n} */\n${readFileSync(join(styleDir, `${n}.css`), 'utf8').trim()}`).join('\n').replace(/<\/style/gi, '<\\/style');

// ⑤ 틀에 끼우기
const shell = readFileSync(join(here, 'src/index.html'), 'utf8');
for (const mark of ['/*__CSS__*/', '/*__JS__*/', '__REPORT_DATA__']) {
  if (shell.split(mark).length !== 2) throw new Error(`src/index.html 에 ${mark} 표시가 정확히 한 번 있어야 합니다.`);
}
// 고지: 번들에 들어간 것들의 라이선스 전문(THIRD_PARTY_NOTICES.txt)을 문서 끝의 HTML 주석으로 싣는다 (MIT 는 사본마다 저작권 표시와 허락 문구를 함께 실으라고 한다).
// 문서 맨 앞에는 두지 않는다: <meta charset> 이 첫 1024바이트 밖으로 밀리면 로컬 파일에서 글자가 깨질 수 있다.
const notices = readFileSync(join(here, 'THIRD_PARTY_NOTICES.txt'), 'utf8').trim();
if (/--|<!/.test(notices)) throw new Error('THIRD_PARTY_NOTICES.txt 에는 "--" 와 "<!" 를 쓸 수 없습니다 (HTML 주석 안에 싣습니다).');
const filled = shell.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
const bodyEnd = filled.lastIndexOf('</body>');
if (bodyEnd === -1) throw new Error('src/index.html 에 </body> 가 없습니다.');
const template = `${filled.slice(0, bodyEnd)}<!--\n${notices}\n-->\n${filled.slice(bodyEnd)}`;
if (template.split('__REPORT_DATA__').length !== 2) throw new Error('번들 안에 데이터 표시 문자열이 섞여 들어갔습니다. 소스에서 그 문자열을 쓰지 마세요.');

const size = `${(template.length / 1024).toFixed(0)} KB (JS ${(js.length / 1024).toFixed(0)} KB, CSS ${(css.length / 1024).toFixed(1)} KB: ${cssNames.join(' ')})`;
const dataFile = opt('--data');
if (dataFile) {
  // 미리보기 빌드: 틀(../assets/template.html)은 쓰지 않는다. 여러 사람이 각자 복사본에서 미리보기를 만들어도 서로의 틀을 덮어쓰지 않는다.
  const out = resolve(opt('--out') ?? join(here, 'out/preview.html'));
  const data = JSON.stringify(JSON.parse(readFileSync(resolve(dataFile), 'utf8'))).replace(/</g, '\\u003c');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, template.replace('__REPORT_DATA__', () => data));
  if (!quiet) console.log(`${out} ${size}`);
} else {
  const outTemplate = resolve(opt('--out') ?? join(here, '../assets/template.html'));
  if (!existsSync(dirname(outTemplate))) { console.error(`틀을 쓸 폴더가 없습니다: ${dirname(outTemplate)}`); process.exit(1); }
  writeFileSync(outTemplate, template);
  if (!quiet) console.log(`${outTemplate} ${size}`);
}
