// 웹 페이지로 열린 화면의 둘레 (SHARE.md §5): 공유된 여행(/s/<id>)과 다른 사람들의 신호(/signals). 내 컴퓨터의 리포트에서는 아무 일도 하지 않는다.
//   · 제목과 두 링크는 여기서 정하고 위쪽 막대(ui/shell.js) · 스토리의 끝(story/captions.js)이 쓴다.
//   · 공유 단추는 이 페이지의 주소를 복사한다. 손가락으로 쓰는 기기에서는 그 기기의 공유 창을 연다.
//   · #plain(서버가 글로 써 둔 화면)은 3D 의 첫 프레임이 그려진 뒤에 치운다. 3D 를 못 쓰면 그대로 두고 앱을 감춘다.
// 보는 사람을 주인으로 부르는 글을 바꾸는 일은 app.t 가 한다 (web.own.*, src/app.js).
import { REPO_URL } from '../data/links.js';
import { copyLink } from '../share/copy.js';
import { mailLink } from '../share/mail.js';
import { shareModels } from '../share/payload.js';
import { isolate } from '../share/words.js';
import { makePath, shareMeta, signalsMeta } from './meta.js';

// 화면과 문서의 제목. 공유된 여행은 주인이 적은 이름으로 부른다.
export function pageTitle(app) {
  const { t, web } = app;
  if (web?.kind === 'signals') return t('signals.title');
  if (web?.kind === 'shared') return web.name ? t('web.title', { name: isolate(web.name, app.lang.dir) }) : t('web.titleAnon');
  return t('shell.title');
}
// 위쪽 막대의 링크: 소스 코드(좁은 화면에서는 설정 서랍에 있다), 신호 페이지가 아닌 곳에서는 신호 페이지로, 그리고 내 여행 만들기
export const pageLinks = (app) => (!app.web ? [] : [
  { key: 'source', text: app.t('web.source'), href: REPO_URL, away: true },
  ...(app.web.kind === 'signals' ? [] : [{ key: 'signals', text: app.t('web.signals'), href: '/signals' }]),
  { key: 'make', text: app.t('web.make'), href: makePath(app.lang.code), main: true },
]);

// 이 페이지의 주소: 받은 사람의 채팅방에 뜰 미리보기가 지금 보고 있는 말이 되게 l 을 맞춘다
function pageUrl(app) {
  const url = new URL(app.web.kind === 'shared' && app.web.url ? app.web.url : '/signals', location.href);
  url.searchParams.set('l', app.lang.code);
  return url.href;
}
// 이 페이지를 이메일로 보내는 mailto: 주소. 글은 미리보기와 같은 것이다 (SHARE.md §8)
export function pageMail(app) {
  const { web, t } = app, url = pageUrl(app), { origin, pathname } = new URL(url), lang = app.lang.code;
  if (web.kind === 'signals') return mailLink({ title: signalsMeta({ lang, origin }).ogTitle, url, lang, t });
  const meta = shareMeta({ name: web.name, models: shareModels(app.modelAll), lang, origin, id: pathname.split('/').pop() });
  return mailLink({ title: meta.ogTitle, text: meta.description, note: meta.noteText, url, lang, t });
}

export function init(app) {
  if (!app.web) return;
  const plain = document.getElementById('plain');
  if (app.engine?.ok) { const off = app.bus.on('frame', () => { off(); plain?.remove(); }); }
  else if (plain) {
    document.getElementById('app').hidden = true;
    const why = document.createElement('p'); // 서버의 글에는 이 말이 없다: 3D 가 뜨기 전에도 그 글이 잠깐 보인다
    why.className = 'text'; why.lang = app.lang.code; why.dir = app.lang.dir; why.textContent = app.t('shell.noWebgl');
    plain.querySelector('.links')?.before(why);
  }

  const say = (key) => { const text = app.t(key); app.ui.toast(text, 3600); app.ui.announce(text); };
  const copy = async () => say((await copyLink(pageUrl(app))) ? 'web.copied' : 'web.copyFail');
  app.share = {
    available: true,
    async press() {
      if (typeof navigator.share !== 'function' || !window.matchMedia?.('(pointer: coarse)').matches) { await copy(); return; }
      try { await navigator.share({ title: pageTitle(app), url: pageUrl(app) }); } catch (e) { if (e?.name !== 'AbortError') await copy(); } // AbortError: 사용자가 공유 창을 닫았다
    },
  };
}
