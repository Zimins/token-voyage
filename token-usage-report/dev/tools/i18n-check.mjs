// 번역 검사: 빌드가 보지 않는 것까지 본다. 사용법: node tools/i18n-check.mjs [언어 …] [--module rank] [--max 40]
//   오류(종료 코드 1): 빠진 키 · 다른 {칸} · 그 언어에 필요한 복수형이 없음 · 영어 문장 그대로 · 영어에 있는 숫자가 사라짐 · 깨진 글자 · 앞뒤 공백
//   참고(통과): 영어보다 훨씬 긴 짧은 문구 (좁은 자리에서 잘릴 수 있다)
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANG_CODES, PER_LANGUAGE, mergeTables, readI18nFiles, slotsOf } from './i18n-gen.mjs';

const SCRIPT = { ja: /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u, 'zh-Hans': /\p{sc=Han}/u, 'zh-Hant': /\p{sc=Han}/u, ru: /\p{sc=Cyrillic}/u, hi: /\p{sc=Devanagari}/u, ar: /\p{sc=Arabic}/u, ko: /\p{sc=Hangul}/u };
// 정수를 셀 때 실제로 나오는 복수형 (es · fr · pt 의 many 는 백만 단위의 드문 꼴이라 other 로 충분하다)
const FORMS = (lang) => { const rules = new Intl.PluralRules(lang), seen = new Set(['other']); for (let n = 0; n <= 1000; n++) seen.add(rules.select(n)); return [...seen]; };
const MANY = /^(es|fr|pt-BR)$/, COMPACT = /^(format\.l[yd]|story\.(books|zoom|here|beyond|summary|records\.hero|total\.note)|passport\.(tokens|toGo|cover\.atLeast|badge\.(author|bigDay))|share\.(far|card\.(next|tokensCompact))|explore\.fact|rail|reach|rank\.stat\.tokens)/;
const texts = (v) => (typeof v === 'string' ? [v] : Object.values(v ?? {}));
const bare = (s) => s.replace(/\{\w+\}/g, ' ');
const numbers = (s) => (bare(s).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, ''));
// 어느 언어에서나 그대로 두는 이름은 영어 낱말로 세지 않는다
const NAMES = /Token Voyage|OpenAI|Anthropic|Claude Code|Claude|Codex|Gemini CLI|Cursor|GitHub Copilot|Copilot Chat|Grok Bot|Lightsoft|Cloudflare|SHA-256|WebGL|WebM|JSON|Proxima Centauri|Alpha Centauri|Epsilon Eridani|Tau Ceti/g;
const words = (s) => bare(s).replace(NAMES, ' ').match(/\p{L}{3,}/gu) ?? [];

export function checkLanguage(tables, ko, lang, only = null) {
  const errors = [], notes = [], table = tables[lang], forms = FORMS(lang);
  for (const [key, en] of Object.entries(tables.en)) {
    if (only && !key.startsWith(`${only}.`)) continue;
    const value = table[key];
    if (value == null) { if (!PER_LANGUAGE.test(key)) errors.push(`${key}: 빠졌습니다`); continue; }
    const mine = texts(value), base = texts(en);
    if (slotsOf(value).join() !== slotsOf(en).join()) errors.push(`${key}: {칸} 이 다릅니다 (영어 ${slotsOf(en).join() || '없음'} · ${slotsOf(value).join() || '없음'})`);
    if (typeof en === 'object' && typeof value === 'object' && MANY.test(lang) && !value.many && COMPACT.test(key) && /\{(n|tokens|compact)\}/.test(value.other) && !/:\s*\{(n|tokens|compact)\}/.test(value.other)) notes.push(`${key}: many 꼴이 없습니다. 백만 이상을 줄여 적으면 "de" 가 빠집니다`);
    if (typeof en === 'object') { // 세는 말: 문자열 하나로 충분한 언어는 복수형이 하나뿐인 언어다
      const have = typeof value === 'string' ? ['other'] : Object.keys(value), lack = forms.filter((f) => !have.includes(f));
      if (lack.length) errors.push(`${key}: 복수형 ${lack.join(', ')} 이 없습니다`);
    } else if (typeof value !== 'string' && !PER_LANGUAGE.test(key)) errors.push(`${key}: 영어는 문자열 하나인데 복수형 객체입니다`);
    for (const s of mine) {
      if (s !== s.trim() && !base.some((b) => b !== b.trim())) errors.push(`${key}: 앞뒤에 공백이 있습니다`);
      if (/\uFFFD|[\u0000-\u0008\u000B-\u001F]/.test(s) || s === '') errors.push(`${key}: 깨졌거나 빈 글자입니다`);
      if (base.includes(s) && words(s).length >= 2 && !texts(ko[key]).includes(s)) errors.push(`${key}: 영어 그대로입니다 "${s.slice(0, 60)}"`);
      else if (SCRIPT[lang] && words(s).length >= 2 && !SCRIPT[lang].test(s) && !texts(ko[key]).includes(s)) errors.push(`${key}: 이 언어의 글자가 없습니다 "${s.slice(0, 60)}"`);
    }
    const lost = numbers(base.at(-1)).filter((n) => !numbers(mine.join(' ')).includes(n));
    if (lost.length) notes.push(`${key}: 영어에 있는 숫자 ${lost.join(', ')} 가 없습니다 "${mine.at(-1).slice(0, 70)}"`);
    const longest = Math.max(...mine.map((s) => s.length)), room = Math.max(...base.map((s) => s.length));
    if (room <= 28 && longest > room * 1.8 + 6) notes.push(`${key}: 영어보다 깁니다 (${room} → ${longest}) "${mine.find((s) => s.length === longest)}"`);
  }
  // 언어마다 다른 단위 이름: 복수형 객체면 그 언어의 꼴을 다 가져야 한다
  for (const [key, value] of Object.entries(table)) {
    if (!PER_LANGUAGE.test(key) || typeof value !== 'object' || (only && !key.startsWith(`${only}.`))) continue;
    const lack = forms.filter((f) => !(f in value));
    if (lack.length) errors.push(`${key}: 복수형 ${lack.join(', ')} 이 없습니다`);
  }
  return { errors, notes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
  const only = opt('--module'), max = Number(opt('--max') ?? 40);
  const merged = mergeTables(readI18nFiles(join(dirname(fileURLToPath(import.meta.url)), '..')));
  const langs = args.length ? args : LANG_CODES.filter((l) => l !== 'en');
  const mine = merged.errors.filter((e) => langs.some((l) => e.startsWith(`src/i18n/${l}/`)));
  let bad = mine.length;
  for (const e of mine.slice(0, max)) console.log(`오류 ${e}`);
  for (const lang of langs) {
    const { errors, notes } = checkLanguage(merged.tables, merged.tables.ko, lang, only);
    bad += errors.length;
    console.log(`${lang}: 오류 ${errors.length} · 참고 ${notes.length}`);
    for (const e of errors.slice(0, max)) console.log(`  오류 ${e}`);
    for (const e of notes.slice(0, max)) console.log(`  참고 ${e}`);
  }
  process.exitCode = bad ? 1 : 0;
}
