// 웹 페이지를 보는 도구(web.test.mjs · share.e2e.mjs)가 함께 쓰는 자료와 검사하는 말. 자료는 지어낸 것이다(fixtures/shared.json).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TOTALS = [300, 2.8e9, 5.05e10, 3e13]; // 책상 위 · 대륙 · 달 너머 · 행성 너머

// 서버가 /s/<id> 에 넣는 자료(SHARE.md §4). total 을 주면 모델별 비율을 지키며 그 합계로 바꾼다.
export function sharedReport({ total = null, ...web } = {}) {
  const data = JSON.parse(readFileSync(join(root, 'fixtures/shared.json'), 'utf8')), rows = data.days['2026-01-01'].shared;
  const k = total == null ? 1 : total / rows.reduce((n, r) => n + r.x, 0);
  for (const r of rows) r.x = Math.max(1, Math.round(r.x * k));
  Object.assign(data.web, web);
  return data;
}
// 보는 사람을 주인으로 부르는 말
export const OWNER = { ko: /(^|[\s("'“‘])(내|나|나의|내가|우리|당신)(?=\s|의|$)/u, en: /\b(you|your|yours|my|mine)\b/i };
// 공유된 자료에 없는 것을 말하는 글: 날짜 · 오늘 · 연속 기록 · 사용한 날 · 에이전트 · 비용. 공개된 기록의 이름(에이전트 16개로 만든 C 컴파일러)은 이 여행의 에이전트가 아니다.
export const DATED = /\d{4}-\d\d|\d+월|오늘|연속|사용한 날|에이전트(?! 16개)|비용|\b(today|streak|active days?|(?<!16-)agents?|cost)\b|\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b \d/i;
