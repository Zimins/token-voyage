// 스탬프의 글자: 화면과 화면 낭독기가 같은 문장을 쓴다. app 의 { t, fmt } 만 쓰므로 Node 테스트에서도 돈다.

// 단계 이름. 사다리에 새로 생긴 단계에 아직 문자열이 없으면 거리로 대신한다(경고 없이).
export function stageName({ t, fmt }, stage) {
  if (stage.labelKey && t.has(stage.labelKey)) return t(stage.labelKey);
  const key = `journey.stage.${stage.id}`;
  return t.has(key) ? t(key) : fmt.distance(stage.m, { long: true, digits: stage.digits });
}
// "27.7억 토큰" / "2.77 billion tokens". long 이면 단위를 풀어 쓴다.
export const tokensText = ({ t, fmt }, n, long = false) => t('passport.tokens', { count: fmt.count(n), n: long ? fmt.compactLong(n) : fmt.compact(n) });
// 오래된 기록이 지워졌을 수 있는 데이터인가: 그러면 날짜는 "늦어도 그날"이다. Gemini CLI도 기본 설정에서 오래된 대화를 지운다.
export const historyIncomplete = (model) => Boolean(
  (model?.claudeCompleteFrom && model.firstDate && model.firstDate < model.claudeCompleteFrom)
  || (model?.geminiCompleteFrom && model.agents?.some((a) => a.id === 'gemini')));
// Claude Code 통계로 채운 날부터의 날짜는 앞뒤로 어긋날 수 있다(채운 값이 실제보다 많을 수도, 빠진 날이 있을 수도 있다): "{date}쯤".
export const dateAbout = (model, date) => Boolean(date && model?.claudeStats && date >= model.claudeStats.from);

// 스탬프 하나 → { name, detail, extra, sr }
//   reached: 이름 + 닿은 날(detail: 날짜만, 타일 아래에 작게 · sr: 같은 내용의 통문장) · next: 이름 + 남은 토큰(detail) + 스탬프가 있는 거리(extra)
//   locked: 이름을 가리고 거리만(name), 낭독기에는 sr
export function stampText(app, stamp, { approx = false, about = false } = {}) {
  const { t, fmt } = app;
  const { stage } = stamp;
  if (stamp.state === 'reached') {
    const date = stamp.date ? fmt.date(stamp.date) : '';
    return { name: stageName(app, stage), detail: date, extra: '', sr: date ? t(about ? 'passport.reachedAbout' : approx ? 'passport.reachedBy' : 'passport.reachedOn', { date }) : '' };
  }
  if (stamp.state === 'next') {
    return {
      name: stageName(app, stage),
      detail: t('passport.toGo', { count: fmt.count(stamp.missingTokens), n: fmt.compactLong(stamp.missingTokens) }),
      extra: t('passport.stampAt', { distance: fmt.distance(stage.m, { digits: stage.digits }) }),
      sr: t('passport.stamp.next'),
    };
  }
  return { name: fmt.distance(stage.m, { digits: stage.digits }), detail: '', extra: '', sr: t('passport.locked.item', { distance: fmt.distance(stage.m, { long: true, digits: stage.digits }) }) };
}
