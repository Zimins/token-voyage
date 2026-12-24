// 문자열 표와 언어 선택. 문자열은 src/i18n/<코드>/<모듈>.json 에 있고, 빌드가 언어별 표 하나(tables.gen.js)로 합친다.
// 없는 키는 영어 → 키 이름 순으로 대신한다.
// 메시지는 "문장 {name}" 형태의 문자열이거나, 복수형이 필요하면 { one, few, many, other … } 객체다(vars.count 로 고른다).
import { TABLES } from './i18n/tables.gen.js';

// code: 문자열 표 이름이자 저장 값, intl: Intl 에 넘기는 로케일, name: 그 언어로 쓴 이름
export const LANGS = [
  { code: 'ko', intl: 'ko-KR', name: '한국어', dir: 'ltr' },
  { code: 'en', intl: 'en-US', name: 'English', dir: 'ltr' },
  { code: 'ja', intl: 'ja-JP', name: '日本語', dir: 'ltr' },
  { code: 'zh-Hans', intl: 'zh-Hans-CN', name: '简体中文', dir: 'ltr' },
  { code: 'zh-Hant', intl: 'zh-Hant-TW', name: '繁體中文', dir: 'ltr' },
  { code: 'es', intl: 'es-ES', name: 'Español', dir: 'ltr' },
  { code: 'fr', intl: 'fr-FR', name: 'Français', dir: 'ltr' },
  { code: 'de', intl: 'de-DE', name: 'Deutsch', dir: 'ltr' },
  { code: 'pt-BR', intl: 'pt-BR', name: 'Português', dir: 'ltr' },
  { code: 'ru', intl: 'ru-RU', name: 'Русский', dir: 'ltr' },
  { code: 'vi', intl: 'vi-VN', name: 'Tiếng Việt', dir: 'ltr' },
  { code: 'id', intl: 'id-ID', name: 'Bahasa Indonesia', dir: 'ltr' },
  { code: 'hi', intl: 'hi-IN', name: 'हिन्दी', dir: 'ltr' },
  { code: 'ar', intl: 'ar', name: 'العربية', dir: 'rtl' },
].map((l) => ({ ...l, table: TABLES[l.code] ?? {} }));
const byCode = new Map(LANGS.map((l) => [l.code, l]));
const en = byCode.get('en').table;

// 이야기와 화면 뼈대의 말이 (거의) 다 번역되었는가. 덜 된 언어는 영어 문장에 그 언어의 숫자가 섞여 나오므로 저절로 고르지는 않는다.
const CORE = /^(story|journey|shell|format|share)\./;
export function isReady(lang) {
  const keys = Object.keys(en).filter((k) => CORE.test(k));
  return keys.filter((k) => lang.table[k] != null).length >= keys.length * 0.98;
}

// saved: 사용자가 고른 언어 (번역이 덜 되었어도 그대로 따른다).  없으면 브라우저 언어 목록에서 가장 가까운 것을 고르되, 준비된(ready) 언어만 고른다.
export function pickLang(saved, preferred = [], ready = isReady) {
  if (saved && byCode.has(saved)) return byCode.get(saved);
  const nearest = (lower) => {
    if (lower.startsWith('zh')) return byCode.get(/hant|-tw|-hk|-mo/.test(lower) ? 'zh-Hant' : 'zh-Hans');
    if (lower.startsWith('pt')) return byCode.get('pt-BR');
    return LANGS.find((l) => l.code.toLowerCase() === lower) ?? LANGS.find((l) => l.code.toLowerCase() === lower.split('-')[0]);
  };
  for (const tag of preferred) { const hit = nearest(String(tag).toLowerCase()); if (hit && ready(hit)) return hit; }
  return byCode.get('en');
}

const warned = new Set();
const warnOnce = (text) => { if (!warned.has(text)) { warned.add(text); console.warn(text); } };

// t(key, vars) → 문장.  t.has(key) → 그 키가 (현재 언어나 영어에) 있는지.
//   복수형은 vars.count(숫자)로 고르고, 화면에 보일 숫자는 따로 포맷해서 {n} 같은 칸으로 넘긴다: t('format.ly', { count: 2.5, n: fmt.decimal(2.5) })
//   없는 키와 채우지 않은 {칸} 은 한 번씩 console.warn 으로 알린다 (도구는 경고도 실패로 본다).
//   영어로 대신한 문장의 복수형은 영어 규칙으로 고른다 (프랑스어의 1.3 은 단수, 일본어의 1 은 other 다).
export function makeT(lang) {
  const plural = new Intl.PluralRules(lang.intl), pluralEn = new Intl.PluralRules('en');
  const resolve = (key, message, vars, rules) => {
    if (message == null) return null;
    let text = message;
    if (typeof message !== 'string') {
      const category = typeof vars?.count === 'number' ? rules.select(vars.count) : 'other';
      text = message[category] ?? message.other ?? Object.values(message)[0];
    }
    return text.replace(/\{(\w+)\}/g, (whole, name) => {
      if (vars && name in vars) return String(vars[name]);
      warnOnce(`[i18n] ${key}: no value for {${name}}`);
      return whole;
    });
  };
  const t = (key, vars) => {
    const text = resolve(key, lang.table[key], vars, plural) ?? resolve(key, en[key], vars, pluralEn);
    if (text != null) return text;
    warnOnce(`[i18n] missing key: ${key}`);
    return key;
  };
  t.has = (key) => key in lang.table || key in en;
  t.own = (key) => key in lang.table; // 영어로 대신하면 안 되는 것(언어마다 단위가 다른 format.big.*)을 찾을 때
  return t;
}
