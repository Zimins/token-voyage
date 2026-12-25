// 이메일로 보내기: 받는 사람이 비어 있는 mailto: 주소를 만든다 (SHARE.md §8). 순수 함수다.
// 보는 사람의 메일 프로그램이 열릴 뿐이고, 메일 주소도 메일도 서버를 지나가지 않는다.
import { REPO_URL, SITE_URL } from '../data/links.js';
import { makePath } from '../web/meta.js';

export const MAIL_MAX = 1900; // Windows 는 2,000자 남짓에서 긴 주소를 자른다

// 이름에 줄바꿈이나 제어 문자가 있어도 머리글이나 받는 사람을 더할 수 없게 한 줄로 만든다. 방향 표시 문자도 메일 제목에서는 글자로 보일 수 있어 뺀다.
const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();

// { title, text, note, url, lang, t } → 'mailto:?subject=…&body=…'. text 는 한두 문장의 설명이고, 주소가 너무 길어지면 뺀다.
// note 는 "부정확할 수 있다"처럼 설명을 빼더라도 남겨야 하는 한 문장이다.
export function mailLink({ title, text = '', note = '', url, lang, t }) {
  const make = (withText, withNote = true) => {
    const lead = [withText ? oneLine(text) : '', withNote ? oneLine(note) : ''].filter(Boolean);
    const body = [
      ...(lead.length ? [...lead, ''] : []),
      url, '',
      oneLine(t('share.email.make', { url: SITE_URL + makePath(lang) })),
      oneLine(t('share.email.source', { url: REPO_URL })),
    ].join('\r\n');
    return `mailto:?subject=${encodeURIComponent(oneLine(title))}&body=${encodeURIComponent(body)}`;
  };
  const full = make(Boolean(text));
  if (full.length <= MAIL_MAX) return full;
  const short = make(false);
  return short.length <= MAIL_MAX ? short : make(false, false);
}
