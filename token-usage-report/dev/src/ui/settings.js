// 설정 서랍: 언어 · 거리 단위 · 기간 · 자동 재생 · 움직임 · 화질. 바꾸면 그 자리에서 적용된다(새로 고침 없음).
//   고르는 것은 모두 진짜 <select> 이다: 키보드 · 낭독기 · 휴대폰의 기본 선택창이 그대로 동작한다. 자동 재생만 스위치(checkbox).
//   컨트롤마다 data-key 가 있다: 언어나 기간이 바뀌어 shell 이 서랍을 다시 그려도 쓰던 컨트롤로 포커스가 돌아온다.
//   지금 실제로 어떤 상태인지(시스템이 움직임을 줄이라고 했는지, 자동 화질이 낮춰졌는지)는 컨트롤 밑의 설명에 적고, 바뀌면 그 문장만 고친다.
import { el } from '../util/dom.js';
import { LANGS } from '../i18n.js';
import { REPO_URL, SITE_URL } from '../data/links.js';
import { privacyPath } from '../web/meta.js';
import { MOON } from '../data/world.js';

export function init(app) {
  app.ui.registerPanel({ id: 'settings', size: 'side', title: () => app.t('settings.title'), render });

  function render(body) {
    const { t, fmt, settings } = app;
    const scene = Boolean(app.engine?.ok); // 3D 가 없으면 재생 · 화질은 고를 것이 없다
    const offs = [];

    const select = (key, options, value, write) => {
      const node = el('select', { class: 'field__control settings__select', id: `settings-${key}`, dataset: { key }, onchange: (e) => write(e.target.value) });
      for (const [v, text, lang] of options) node.append(el('option', { value: v, text, lang }));
      node.value = String(value);
      return node;
    };
    // 한 줄: 이름표 왼쪽, 컨트롤 오른쪽, 설명은 그 아래
    const row = (label, control, help = null) => {
      const note = help == null ? null : el('p', { class: 'settings__help', id: `${control.id}-help`, text: help });
      if (note) control.setAttribute('aria-describedby', note.id);
      return [el('div', { class: `settings__row${control.type === 'checkbox' ? ' settings__row--switch' : ''}` }, el('label', { class: 'settings__label', for: control.id, text: label }), control, note), note];
    };
    const group = (title, ...rows) => el('section', { class: 'settings__group' }, el('h3', { class: 'settings__heading', text: title }), rows);

    // ── 언어와 단위
    const lang = select('lang', LANGS.map((l) => [l.code, l.name, l.code]), app.lang.code, (v) => settings.set('lang', v));
    const distance = select('distance', [['km', t('settings.distance.km')], ['mi', t('settings.distance.mi')]], fmt.distanceUnit, (v) => settings.set('distance', v)); // 정하지 않았으면 지역 기본값
    const [langRow] = row(t('settings.language'), lang);
    const [distanceRow] = row(t('settings.distance'), distance, t('settings.distance.help', { example: fmt.distance(MOON.distance, { digits: 3 }) }));

    // ── 기간
    const period = select('period', app.periods.map((p) => [p, p === 'all' ? t('settings.period.all') : fmt.year(p)]), settings.get('period'), (v) => settings.set('period', v));
    const [periodRow] = row(t('settings.period'), period, t('settings.period.help'));

    // ── 재생과 화면
    const canPlay = () => scene && !app.frozen && settings.get('mode') === 'story' && !app.reducedMotion;
    const autoplay = el('input', { type: 'checkbox', role: 'switch', class: 'settings__switch', id: 'settings-autoplay', dataset: { key: 'autoplay' } });
    autoplay.checked = Boolean(settings.get('autoplay'));
    autoplay.addEventListener('change', () => {
      settings.set('autoplay', autoplay.checked);
      // 바로 적용: 끄면 멈추고, 켜면(스토리를 보고 있고 움직임을 줄이지 않았으면) 재생한다
      if (!autoplay.checked) app.director?.pause(); else if (canPlay()) app.director?.play();
    });
    const [autoplayRow] = row(t('settings.autoplay'), autoplay, t('settings.autoplay.help'));

    const motionValue = () => { const v = settings.get('reducedMotion'); return v == null ? 'auto' : v ? 'on' : 'off'; };
    const motionHelp = () => {
      const v = motionValue();
      return v === 'on' ? t('settings.motion.help.reduced') : v === 'off' ? t('settings.motion.help.full') : app.reducedMotion ? t('settings.motion.help.autoReduced') : t('settings.motion.help.autoFull');
    };
    const motion = select('reducedMotion', [['auto', t('settings.motion.auto')], ['on', t('settings.motion.reduced')], ['off', t('settings.motion.full')]], motionValue(), (v) => {
      settings.set('reducedMotion', v === 'auto' ? null : v === 'on');
      if (app.reducedMotion) app.director?.pause(); // 움직임을 줄이면 스토리는 혼자 넘어가지 않는다
    });
    const [motionRow, motionNote] = row(t('settings.motion'), motion, motionHelp());

    const qualityHelp = () => {
      const v = settings.get('quality'), low = app.engine?.quality === 'low';
      return v === 'high' ? t('settings.quality.help.high') : v === 'low' ? t('settings.quality.help.low') : low ? t('settings.quality.help.autoLow') : t('settings.quality.help.autoHigh');
    };
    const quality = select('quality', [['auto', t('settings.quality.auto')], ['high', t('settings.quality.high')], ['low', t('settings.quality.low')]], settings.get('quality'), (v) => settings.set('quality', v));
    const [qualityRow, qualityNote] = row(t('settings.quality'), quality, qualityHelp());

    // 다른 곳에서 바뀐 값(시스템의 움직임 설정, 자동 화질이 낮춰짐, URL 해시)도 그 자리에서 따라간다
    offs.push(app.bus.on('settings', ({ key }) => {
      if (key === 'reducedMotion') { motion.value = motionValue(); motionNote.textContent = motionHelp(); }
      else if (key === 'quality') { quality.value = String(settings.get('quality')); qualityNote.textContent = qualityHelp(); }
      else if (key === 'autoplay') autoplay.checked = Boolean(settings.get('autoplay'));
    }));
    offs.push(app.bus.on('quality', () => { qualityNote.textContent = qualityHelp(); }));

    body.append(
      group(t('settings.group.region'), langRow, distanceRow),
      ...(app.periods.length > 1 ? [group(t('settings.group.data'), periodRow)] : []), // 한 해만 담은 리포트에서는 고를 기간이 없다
      group(t('settings.group.display'), scene && app.modes.includes('story') ? autoplayRow : null, motionRow, scene ? qualityRow : null),
      el('p', { class: 'panel__note settings__note', text: settings.persistent ? t('settings.saved') : t('settings.notSaved') }),
      el('p', { class: 'panel__note settings__source' }, el('a', { class: 'settings__link', href: REPO_URL, target: '_blank', rel: 'noopener noreferrer', text: t('web.source') }),
        el('a', { class: 'settings__link', href: (app.web ? '' : SITE_URL) + privacyPath(app.lang.code), target: '_blank', rel: 'noopener noreferrer', text: t('web.privacy') })),
    );
    return () => { for (const off of offs) off(); };
  }
}
