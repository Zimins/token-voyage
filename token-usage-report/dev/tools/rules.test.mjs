// 소스가 SPEC §3 의 금지 규칙을 지키는지 글자로 훑는다 (주석과 문자열 안은 보지 않는다).
// 완전한 증명은 아니다: 빠져나갈 길(별칭, 계산된 속성 이름)은 있다. 실수로 들어온 것을 리뷰 전에 잡는 그물이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSourceFiles } from './i18n-gen.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// 주석과 문자열 내용을 지운다 (줄 수는 유지). 템플릿 문자열의 ${…} 안까지는 풀지 않는다.
export function stripCode(text) {
  let out = '', i = 0;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < text.length) {
    const ch = text[i], next = text[i + 1];
    if (ch === '/' && next === '/') { const j = text.indexOf('\n', i); const end = j === -1 ? text.length : j; out += blank(text.slice(i, end)); i = end; }
    else if (ch === '/' && next === '*') { const j = text.indexOf('*/', i + 2); const end = j === -1 ? text.length : j + 2; out += blank(text.slice(i, end)); i = end; }
    else if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) { if (text[j] === '\\') j++; if (ch !== '`' && text[j] === '\n') break; j++; }
      out += ch + blank(text.slice(i + 1, j)) + (text[j] === ch ? ch : ''); i = j + 1;
    } else { out += ch; i++; }
  }
  return out;
}

const RULES = [
  { name: '결정성(§3.2): Math.random 을 쓰지 않는다 (난수는 util/rng.js)',
    pattern: /Math\s*\.\s*random/, allow: [] },
  { name: '결정성(§3.2): Date.now · performance.now · 인자 없는 new Date() 를 쓰지 않는다 (시간은 frame.time). 랭킹 클라이언트만 벽시계를 읽는다: 서버의 기한을 지키는 데 쓰고 그림에는 닿지 않는다',
    pattern: /Date\s*\.\s*now|performance\s*\.\s*now|new\s+Date\s*\(\s*\)/, allow: ['src/rank/client.js'] },
  { name: '결정성(§3.2): 장면·스토리·엔진은 시계를 읽지 않는다 (new Date)',
    pattern: /new\s+Date\b/, only: /^src\/(scene|story|engine|passport)\//, allow: [] },
  { name: '주입 금지(§3.4): innerHTML · insertAdjacentHTML · outerHTML · document.write 를 쓰지 않는다 (util/dom.js 의 el 과 textContent)',
    pattern: /\b(innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser)\b|document\s*\.\s*write/, allow: [] },
  { name: '네트워크(§3.1 · §8): 요청은 랭킹 · 공유 링크(SHARE.md §7) 클라이언트와 신호 페이지(SHARE.md §6)만 한다',
    pattern: /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, allow: ['src/rank/client.js', 'src/share/client.js', 'src/web/signals.js'] },
  { name: '조명 없음(A.3): 장면에 조명과 조명이 필요한 재질을 쓰지 않는다 (scene/kit.js 의 재질)',
    pattern: /\b(Ambient|Directional|Hemisphere|Point|Spot|RectArea)Light\b|\bLightProbe\b|\bMesh(Standard|Lambert|Phong|Physical|Toon|Matcap)Material\b/, allow: [] },
];

function scan(files) {
  const hits = RULES.map(() => []);
  for (const { path, text } of files) {
    const lines = stripCode(text).split('\n');
    RULES.forEach((rule, r) => {
      if (rule.allow.includes(path) || (rule.only && !rule.only.test(path))) return;
      lines.forEach((line, n) => { if (rule.pattern.test(line)) hits[r].push(`${path}:${n + 1}: ${text.split('\n')[n].trim().slice(0, 120)}`); });
    });
  }
  return hits;
}

test('검사기 자체: 주석·문자열은 건너뛰고 코드는 잡는다', () => {
  const sample = [
    { path: 'src/scene/x.js', text: "// Math.random() 은 쓰지 않는다\nconst a = 'innerHTML';\nconst b = Math.random();\n/* fetch( */ node.innerHTML = a;\nconst c = new Date();\nconst l = new THREE.DirectionalLight(0xffffff);\nfetch('x');\nconst m = `Date.now()`;" },
    { path: 'src/rank/client.js', text: 'await fetch(url);\nDate.now();\nMath.random();' },
    { path: 'src/format.js', text: 'new Date(iso)' },
  ];
  const hits = scan(sample).map((h) => h.map((x) => x.split(': ')[0]));
  assert.deepEqual(hits, [['src/scene/x.js:3', 'src/rank/client.js:3'], ['src/scene/x.js:5'], ['src/scene/x.js:5'], ['src/scene/x.js:4'], ['src/scene/x.js:7'], ['src/scene/x.js:6']]);
});

const files = readSourceFiles(root);
RULES.forEach((rule, r) => test(rule.name, () => { assert.deepEqual(scan(files)[r], []); }));

test('틀(src/index.html): 바깥 자원을 가리키지 않는다', () => {
  const html = readFileSync(join(root, 'src/index.html'), 'utf8');
  assert.equal(/<link\b|<script[^>]+\bsrc=|<img\b|<iframe\b|url\(\s*["']?https?:|@import/i.test(html), false);
  assert.deepEqual(html.match(/https?:\/\/[^\s"'<>]+/g) ?? [], []);
});
