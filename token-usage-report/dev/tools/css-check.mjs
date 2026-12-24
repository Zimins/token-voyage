// CSS 이름 규칙 검사 (SPEC A.9). build.mjs 와 테스트가 함께 쓴다: 어기면 빌드가 실패한다.
// src/styles/<module>.css 는 그대로 이어 붙으므로, 모듈끼리 이름이 부딪히지 않게 한다.
//   · 모듈 파일의 모든 선택자에는 자기 클래스(.<module> · .<module>__x · .<module>--x · .<module>-x)가 하나 이상 있어야 한다.
//   · 그 밖에 쓸 수 있는 클래스는 공통 부품(SHARED)과 상태(.is-* · .has-*)뿐이다. #id 선택자는 쓰지 않는다.
//   · 전역 상태는 html[data-mode="…"] · [dir="rtl"] 같은 속성 선택자로 본다 (클래스가 아니므로 자유롭게 쓸 수 있다).
//   · @keyframes 이름은 <module>- 로 시작한다. @font-face · @import · 그 밖의 @규칙과 CSS 중첩은 쓰지 않는다.
//   · 엔진 담당 파일(base · panels)은 공통 부품과 화면 틀만 정의한다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// 공통 부품. 이름 그대로이거나 __ · -- 로 이어지는 이름(.panel__body, .stat--wide)까지 포함한다.
export const SHARED = ['tv-app', 'tv-stage', 'tv-ui', 'tv-note', 'tv-panels', 'icon-btn', 'btn', 'sr-only', 'icon', 'panel', 'stats', 'stat', 'table', 'num', 'swatch', 'field'];
export const ENGINE_FILES = ['base', 'panels'];
const GROUP_RULES = /^@(media|supports|container|layer)\b/;

const isShared = (c) => SHARED.some((s) => c === s || c.startsWith(`${s}__`) || c.startsWith(`${s}--`));
const isState = (c) => /^(is|has)-/.test(c);
const isOwn = (c, module) => c === module || c.startsWith(`${module}__`) || c.startsWith(`${module}--`) || c.startsWith(`${module}-`);

function splitSelectors(prelude) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < prelude.length; i++) {
    const ch = prelude[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) { out.push(prelude.slice(start, i)); start = i + 1; }
  }
  out.push(prelude.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

// 파일 하나를 검사한다 → 오류 문장 목록. module = 파일 이름(확장자 없이).
export function checkCss(module, text) {
  const errors = [];
  const engine = ENGINE_FILES.includes(module);
  // 주석과 문자열을 같은 길이의 빈칸으로 바꾼다 (줄 번호 유지, 안의 중괄호·점 무시)
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => `"${' '.repeat(m.length - 2)}"`);
  const lineOf = (index) => src.slice(0, index).split('\n').length;
  const fail = (index, message) => errors.push(`src/styles/${module}.css:${lineOf(index)}: ${message}`);
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ';') {
      const head = src.slice(start, i).trim();
      if (/^@import\b/.test(head)) fail(start + src.slice(start, i).search(/\S/), '@import 는 쓸 수 없습니다 (파일 하나로 묶이고, 네트워크 요청을 하지 않습니다).');
      start = i + 1;
    } else if (ch === '{') {
      const raw = src.slice(start, i), prelude = raw.trim(), at = start + Math.max(0, raw.search(/\S/));
      const parent = stack.at(-1);
      if (parent === 'keyframes' || parent === 'skip') stack.push('skip');
      else if (GROUP_RULES.test(prelude)) stack.push('group');
      else if (/^@(-webkit-)?keyframes\b/.test(prelude)) {
        const name = prelude.split(/\s+/)[1] ?? '';
        const prefix = engine ? 'tv-' : `${module}-`;
        if (!name.startsWith(prefix)) fail(at, `@keyframes 이름 "${name}" 은 "${prefix}" 로 시작해야 합니다.`);
        stack.push('keyframes');
      } else if (prelude.startsWith('@')) { fail(at, `${prelude.split(/[\s{(]/)[0]} 는 쓸 수 없습니다.`); stack.push('skip'); }
      else if (parent === 'rule') { fail(at, 'CSS 중첩은 쓰지 않습니다: 선택자를 풀어서 쓰세요.'); stack.push('skip'); }
      else {
        for (const selector of splitSelectors(prelude)) {
          const bare = selector.replace(/\[[^\]]*\]/g, '[]');
          const classes = [...bare.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
          if (engine) {
            for (const c of classes) if (!isShared(c) && !isState(c)) fail(at, `엔진 파일의 클래스 .${c} 가 공통 부품 목록(tools/css-check.mjs 의 SHARED)에 없습니다.`);
            continue;
          }
          if (/#[_a-zA-Z]/.test(bare)) fail(at, `"${selector}": #id 선택자는 쓰지 않습니다.`);
          for (const c of classes) if (!isOwn(c, module) && !isShared(c) && !isState(c)) fail(at, `"${selector}": .${c} 는 이 모듈의 클래스가 아닙니다 (.${module}__… 로 이름을 바꾸세요).`);
          if (!classes.some((c) => isOwn(c, module))) fail(at, `"${selector}": 선택자에 이 모듈의 클래스(.${module} · .${module}__…)가 하나는 있어야 합니다.`);
        }
        stack.push('rule');
      }
      start = i + 1;
    } else if (ch === '}') { stack.pop(); start = i + 1; }
  }
  if (stack.length) errors.push(`src/styles/${module}.css: 중괄호가 닫히지 않았습니다.`);
  return errors;
}

// src/styles 의 모든 파일을 검사한다 → 오류 문장 목록.
export function checkStyles(dir) {
  const errors = [];
  for (const file of readdirSync(dir).sort()) if (file.endsWith('.css')) errors.push(...checkCss(file.slice(0, -4), readFileSync(join(dir, file), 'utf8')));
  return errors;
}
