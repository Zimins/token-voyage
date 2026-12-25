import assert from 'node:assert/strict';
import test from 'node:test';
import { REPO_URL, SITE_URL } from '../src/data/links.js';
import { LANGS, makeT } from '../src/i18n.js';
import { MAIL_MAX, mailLink } from '../src/share/mail.js';
import { shareMeta, signalsMeta } from '../src/web/meta.js';

const read = (href) => {
  assert.match(href, /^mailto:\?subject=[^&]*&body=[^&]*$/); // 받는 사람도, 다른 머리글도 없다
  const q = new URLSearchParams(href.slice('mailto:?'.length).replace(/\+/g, '%2B'));
  return { subject: q.get('subject'), body: q.get('body') };
};
const ID = 'AbCdEfGhIjKlMnOp';
const models = [{ model: 'claude-opus-5-5', tokens: 41_000_000_000 }, { model: 'gpt-6.3-astra', tokens: 9_464_909_728 }];

for (const lang of LANGS) {
  test(`메일: ${lang.code} 제목 · 본문 · 길이`, () => {
    const t = makeT(lang);
    for (const name of [null, 'Mina', '가나다라마바사아자차카타파하거너더러머버']) {
      const meta = shareMeta({ name, models, lang: lang.code, origin: SITE_URL, id: ID });
      const href = mailLink({ title: meta.ogTitle, text: meta.description, url: meta.url, lang: lang.code, t });
      assert.ok(href.length <= MAIL_MAX, `${lang.code}: ${href.length}`);
      const { subject, body } = read(href);
      if (name) assert.ok(subject.includes(name));
      assert.ok(!/[\r\n\u2066-\u2069]/.test(subject));
      const lines = body.split('\r\n');
      assert.ok(lines.includes(`${SITE_URL}/s/${ID}?l=${lang.code}`), '공유 링크가 한 줄에 홀로 있다');
      assert.ok(lines.at(-2).endsWith(`${SITE_URL}${lang.code === 'ko' ? '/#install' : '/en#install'}`) && lines.at(-1).includes(REPO_URL));
      assert.ok(!body.includes('{'));
    }
    const s = signalsMeta({ lang: lang.code, origin: SITE_URL });
    assert.ok(read(mailLink({ title: s.title, text: s.description, url: s.url, lang: lang.code, t })).body.includes(`${SITE_URL}/signals?l=${lang.code}`));
  });
}
test('메일: 이름으로 받는 사람이나 머리글을 더할 수 없다', () => {
  const t = makeT(LANGS.find((l) => l.code === 'en'));
  const { subject, body } = read(mailLink({ title: 'a\r\nBcc: x@example.com&cc=y@example.com?to=z', text: 'b\u2028c', url: 'https://example.com/s/1', lang: 'en', t }));
  assert.equal(subject, 'a Bcc: x@example.com&cc=y@example.com?to=z');
  assert.ok(body.startsWith('b c\r\n'));
});
test('메일: 너무 길면 설명을 빼고 링크는 남긴다', () => {
  const t = makeT(LANGS.find((l) => l.code === 'ko'));
  const href = mailLink({ title: '제목', text: '가'.repeat(400), url: 'https://example.com/s/1', lang: 'ko', t });
  assert.ok(href.length <= MAIL_MAX);
  assert.ok(read(href).body.startsWith('https://example.com/s/1\r\n'));
});

test('메일: "부정확할 수 있다"는 말은 모든 언어에서 남는다 (길면 설명 쪽을 뺀다)', () => {
  for (const lang of LANGS) {
    const t = makeT(lang);
    for (const name of [null, '가나다라마바사아자차카타파하거너더러머버']) {
      for (const total of [5e6, 41_000_000_000]) {
        const meta = shareMeta({ name, models: [{ model: 'claude-opus-5-5', tokens: total }], lang: lang.code, origin: SITE_URL, id: ID });
        for (const note of [t('share.link.inaccurate'), meta.noteText]) {
          const href = mailLink({ title: meta.ogTitle, text: meta.description, note, url: meta.url, lang: lang.code, t });
          assert.ok(href.length <= MAIL_MAX, `${lang.code}: ${href.length}`);
          assert.ok(read(href).body.split('\r\n').includes(note), `${lang.code}: 안내가 빠졌습니다`);
        }
      }
    }
  }
});
