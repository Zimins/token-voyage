// 글꼴 목록 하나: DOM(--font)과 캔버스가 같은 것을 쓴다. 언어마다 그 언어의 글꼴이 먼저 온다:
//   한자는 한국어 · 일본어 · 중국어 간체 · 번체의 모양이 달라서, 순서를 고정하면 일본어 글이 한국어 글꼴로 그려진다.
// 파일에 글꼴을 담지 않는다. 앞에서부터 그 컴퓨터에 있는 것이 쓰인다 (macOS · Windows · 그 밖에서 Noto).
const LATIN = ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto'];
const SCRIPTS = {
  ko: ['"Apple SD Gothic Neo"', '"Malgun Gothic"', '"Noto Sans KR"', '"Noto Sans CJK KR"'],
  ja: ['"Hiragino Sans"', '"Hiragino Kaku Gothic ProN"', '"Yu Gothic UI"', 'Meiryo', '"Noto Sans JP"', '"Noto Sans CJK JP"'],
  'zh-Hans': ['"PingFang SC"', '"Microsoft YaHei UI"', '"Microsoft YaHei"', '"Noto Sans SC"', '"Noto Sans CJK SC"'],
  'zh-Hant': ['"PingFang TC"', '"Microsoft JhengHei UI"', '"Microsoft JhengHei"', '"Noto Sans TC"', '"Noto Sans CJK TC"'],
  hi: ['"Kohinoor Devanagari"', '"Nirmala UI"', '"Noto Sans Devanagari"'],
  ar: ['"SF Arabic"', '"Geeza Pro"', '"Noto Sans Arabic"'],
};
const REST = ['"Apple SD Gothic Neo"', '"Malgun Gothic"', '"Hiragino Sans"', '"PingFang SC"', '"Noto Sans"', '"Geeza Pro"', 'sans-serif'];

export const fontStack = (lang) => [...new Set([...LATIN, ...(SCRIPTS[lang] ?? []), ...REST])].join(', ');

// 지금 언어의 목록. 언어가 바뀌면 app.js 가 setFontLang 을 부른다 (가져다 쓰는 쪽에서는 늘 지금 값이 보인다).
export let FONT_STACK = fontStack('ko');
export function setFontLang(lang) { FONT_STACK = fontStack(lang); return FONT_STACK; }
