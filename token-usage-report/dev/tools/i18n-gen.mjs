// src/i18n/<lang>/<module>.json 을 언어별 표 하나로 합쳐 src/i18n/tables.gen.js 를 만든다. build.mjs 와 테스트가 함께 쓴다.
// 아래 가운데 하나라도 어기면 실패한다(빌드가 멈춘다):
//   · 키는 "<module>." 으로 시작한다(module = 파일 이름). 중복 키는 안 된다.
//   · 영어(en)가 기준이다: 다른 언어에만 있는 키는 안 된다. 한국어(ko)는 영어의 모든 키를 가져야 한다.
//     예외는 PER_LANGUAGE(언어마다 있는 자리가 다른 키)뿐이다.
//   · 같은 키의 {칸} 이름은 모든 언어에서 같아야 한다.
//   · 소스에서 글자 그대로 쓴 키 — t('a.b') · app.t("a.b") · t.has('a.b') — 는 영어 표에 있어야 한다.
// 그 밖의 언어에서 빠진 키는 실패가 아니다: 영어로 대신 보이고, 빌드가 개수를 알려 준다.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LANG_CODES = ['ko', 'en', 'ja', 'zh-Hans', 'zh-Hant', 'es', 'fr', 'de', 'pt-BR', 'ru', 'vi', 'id', 'hi', 'ar'];

// format.big.<지수>: 큰 수의 단위는 언어마다 자리가 다르다 (en 10^15 quadrillion, ko 10^16 경). 그래서 있고 없음을 견주지 않는다.
export const PER_LANGUAGE = /^format\.big\.\d+$/;

// JSON.parse 는 중복 키를 조용히 덮어쓰므로, 최상위 키를 직접 훑어 중복을 찾는다.
export function topLevelKeys(text) {
  const keys = [];
  let depth = 0, i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const raw = text.slice(i, j + 1);
      let k = j + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      if (depth === 1 && text[k] === ':') keys.push(JSON.parse(raw));
      i = j + 1;
      continue;
    }
    if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    i++;
  }
  return keys;
}

// files: [{ lang, module, text }] → { tables, errors, missing: { lang: [key…] }, extra: { lang: [key…] } }
// required: 영어의 모든 키를 가져야 하는 언어
export function mergeTables(files, langs = LANG_CODES, required = ['ko']) {
  const tables = Object.fromEntries(langs.map((l) => [l, {}]));
  const errors = [];
  for (const { lang, module, text } of files) {
    const where = `src/i18n/${lang}/${module}.json`;
    if (!tables[lang]) { errors.push(`${where}: 지원하지 않는 언어 폴더입니다.`); continue; }
    let data;
    try { data = JSON.parse(text); } catch (e) { errors.push(`${where}: JSON 오류 (${e.message})`); continue; }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) { errors.push(`${where}: 최상위는 객체여야 합니다.`); continue; }
    const seen = new Set();
    for (const key of topLevelKeys(text)) {
      if (seen.has(key)) errors.push(`${where}: 중복 키 "${key}"`);
      seen.add(key);
    }
    for (const [key, value] of Object.entries(data)) {
      if (!key.startsWith(`${module}.`)) { errors.push(`${where}: 키 "${key}" 는 "${module}." 으로 시작해야 합니다.`); continue; }
      const okValue = typeof value === 'string' || (value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((v) => typeof v === 'string') && 'other' in value);
      if (!okValue) { errors.push(`${where}: "${key}" 값은 문자열이거나 { one, other … } 복수형 객체여야 합니다.`); continue; }
      if (key in tables[lang]) { errors.push(`${where}: 중복 키 "${key}"`); continue; }
      tables[lang][key] = value;
    }
  }
  const base = Object.keys(tables.en ?? {});
  const missing = {}, extra = {};
  for (const lang of langs) {
    missing[lang] = base.filter((k) => !(k in tables[lang]) && !PER_LANGUAGE.test(k));
    extra[lang] = Object.keys(tables[lang]).filter((k) => !(k in (tables.en ?? {})) && !PER_LANGUAGE.test(k));
    if (lang === 'en') continue;
    for (const key of extra[lang]) errors.push(`src/i18n/${lang}/${key.split('.')[0]}.json: "${key}" 가 영어 표에 없습니다 (src/i18n/en/${key.split('.')[0]}.json 에 먼저 넣으세요).`);
    if (required.includes(lang)) for (const key of missing[lang]) errors.push(`src/i18n/${lang}/${key.split('.')[0]}.json: "${key}" 가 빠졌습니다 (${lang} 는 모든 키를 가져야 합니다).`);
    for (const key of Object.keys(tables[lang])) {
      if (!(key in (tables.en ?? {}))) continue;
      const a = slotsOf(tables.en[key]).join(', '), b = slotsOf(tables[lang][key]).join(', ');
      if (a !== b) errors.push(`src/i18n/${lang}/${key.split('.')[0]}.json: "${key}" 의 {칸} 이 영어와 다릅니다 (영어: ${a || '없음'} · ${lang}: ${b || '없음'}).`);
    }
  }
  return { tables, errors, missing, extra };
}

// 문장(또는 복수형 객체)에 든 {칸} 이름들 (정렬, 중복 없음)
export function slotsOf(value) {
  const names = new Set();
  for (const text of typeof value === 'string' ? [value] : Object.values(value ?? {})) for (const m of String(text).matchAll(/\{(\w+)\}/g)) names.add(m[1]);
  return [...names].sort();
}

// 소스에서 글자 그대로 쓴 번역 키를 찾는다. files: [{ path, text }] → [{ key, path, line }]
// 찾는 꼴: t('a.b') · app.t("a.b") · t.has('a.b'). `a.${x}` 처럼 만들어 쓰는 키는 볼 수 없다(실행 중 경고로 잡는다).
export function findUsedKeys(files) {
  const found = [];
  for (const { path, text } of files) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
    for (const m of code.matchAll(/(?<![\w$])t(?:\.has)?\(\s*(['"`])([A-Za-z][\w-]*(?:\.[\w-]+)+)\1/g)) found.push({ key: m[2], path, line: code.slice(0, m.index).split('\n').length });
  }
  return found;
}

export function readI18nFiles(root) {
  const dir = join(root, 'src/i18n');
  const files = [];
  for (const lang of readdirSync(dir, { withFileTypes: true })) {
    if (!lang.isDirectory()) continue;
    for (const name of readdirSync(join(dir, lang.name)).sort()) {
      if (!name.endsWith('.json')) continue;
      files.push({ lang: lang.name, module: name.slice(0, -5), text: readFileSync(join(dir, lang.name, name), 'utf8') });
    }
  }
  return files;
}

export function renderTables(tables, langs = LANG_CODES) {
  const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  const body = langs.map((l) => `  ${JSON.stringify(l)}: ${JSON.stringify(sorted(tables[l]))},`).join('\n');
  return `// 자동 생성 파일 — 직접 고치지 말 것. node build.mjs 가 src/i18n/<lang>/<module>.json 에서 만든다.\nexport const TABLES = {\n${body}\n};\n`;
}

// 표를 만들어 파일로 쓴다. 오류가 있으면 던진다.
export function readSourceFiles(root, dir = 'src') {
  const out = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...readSourceFiles(root, path));
    else if (entry.name.endsWith('.js') && entry.name !== 'tables.gen.js') out.push({ path, text: readFileSync(join(root, path), 'utf8') });
  }
  return out;
}

export function generateI18n(root, { write = true } = {}) {
  const result = mergeTables(readI18nFiles(root), LANG_CODES, process.env.I18N_DRAFT ? ["ko"] : LANG_CODES); // 열네 언어 모두 빠진 문장이 없어야 한다
  for (const { key, path, line } of findUsedKeys(readSourceFiles(root))) if (!(key in result.tables.en)) result.errors.push(`${path}:${line}: t('${key}') — 영어 표에 없는 키입니다.`);
  if (result.errors.length) throw new Error(`i18n 오류 ${result.errors.length}건\n  ${result.errors.join('\n  ')}`);
  const out = join(root, 'src/i18n/tables.gen.js');
  const text = renderTables(result.tables);
  if (write && (!existsSync(out) || readFileSync(out, 'utf8') !== text)) writeFileSync(out, text);
  return { ...result, out, keys: Object.keys(result.tables.en).length };
}
