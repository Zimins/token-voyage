// 띄어 쓰지 않는 글(일본어 · 중국어)에서 Intl.Segmenter 가 낱말 가운데를 자르는 곳을 다시 붙인다. 자막과 공유 카드의 줄바꿈이 함께 쓴다.
//   브라우저의 분절기는 사전에 없는 말을 잘게 자른다: トーク|ン, 使|っ|た, カ|リー|ニ|ン, 韦|布|望远镜. 큰 글자가 그 사이에서 줄을 바꾸면 읽을 수 없다.
//   prev: 바로 앞 조각 · piece: 이번 조각 · cur: 지금까지 붙은 덩이. 붙여야 하면 true. 덩이가 너무 길어지면(줄을 채울 수 없으므로) 붙이지 않는다.
const KATAKANA_END = /[\u30a1-\u30faー]$/, KATAKANA_START = /^[\u30a1-\u30faー]/, HIRAGANA_ONLY = /^[\u3041-\u309fー]+$/, KANA_OR_HAN_END = /[\u3041-\u30ff\u4e00-\u9fff]$/;
const ONE_HAN = /^[\u3400-\u9fff]$/u, ONE_KANA = /^[\u3041-\u30ff]$/;
const DIGIT_END = /\d$/, COUNTER = /^[\u4e00-\u9fff]{1,2}$/; // 1本 · 16体 · 27.7億 · 52个
const KANA_START = /^[\u3041-\u30ff]/;
const LONGEST_JA = 12, LONGEST_ZH = 6;
// 숫자와 빈칸으로 떨어진 짧은 단위 (어느 언어든): "1 cm" 가 줄 끝에서 갈라지지 않게 한다
const NUMBER_THEN_SPACE = /\d\s$/u, UNIT = /^(?:mm|cm|m|km|mi|ft|in|yd|ly|ld|al|px|KB|MB|GB|мм|см|м|км|ми|фт|سم|م|كم|ميل|قدم|公分|公里|公尺)$/u;
export const unitAfterNumber = (before, piece) => NUMBER_THEN_SPACE.test(before) && UNIT.test(piece);

export function keepTogether(cur, prev, piece, locale = 'en') {
  if (!cur || !prev) return false;
  const east = locale.startsWith('ja') || locale.startsWith('zh');
  if (east && ((DIGIT_END.test(prev) && COUNTER.test(piece)) || (/[約约第]$/.test(prev) && /^\d/.test(piece)))) return true;
  if (locale.startsWith('ja')) {
    if (DIGIT_END.test(prev) && KANA_START.test(piece)) return true; // 1トークン
    if (KATAKANA_END.test(prev) && KATAKANA_START.test(piece)) return true; // 외래어 한 낱말: 길어도 자르지 않는다
    if (cur.length + piece.length > LONGEST_JA) return false;
    return (HIRAGANA_ONLY.test(piece) && KANA_OR_HAN_END.test(prev)) || (cur === prev && ONE_KANA.test(prev)); // 조사 · 활용 어미는 앞말에, 홀로 남은 첫 글자는 뒷말에
  }
  if (locale.startsWith('zh')) return ONE_HAN.test(prev) && ONE_HAN.test(piece) && cur.length + piece.length <= LONGEST_ZH; // 음역한 이름
  return false;
}
