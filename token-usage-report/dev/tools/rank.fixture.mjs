// 랭킹 도구(rank.e2e.mjs · rank.shots.mjs)가 쓰는 미리보기 빌드.
// 가상 데이터(fixtures/<이름>.json)의 날짜를 주어진 날로 옮기고 서버 주소를 넣어 out/<name>.html 로 빌드한다. 실제 사용 기록은 쓰지 않는다.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// today: 'YYYY-MM-DD' (없으면 가상 데이터의 날짜 그대로) · url: payload.ranking.url 에 넣을 주소 · edit(data): 가상 데이터를 고쳐서 돌려준다(지어낸 줄을 더할 때)
export function buildRankReport({ fixture = 'medium', url = '', today = null, name = `rank-${fixture}`, edit = (data) => data } = {}) {
  const data = edit(JSON.parse(readFileSync(join(root, 'fixtures', `${fixture}.json`), 'utf8')));
  const shift = today ? Math.round((Date.parse(today) - Date.parse(data.today)) / 864e5) : 0;
  const move = (iso) => (iso ? new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + shift * 864e5).toISOString().slice(0, 10) + iso.slice(10) : iso);
  const dated = { ...data, today: move(data.today), generatedAt: move(data.generatedAt), claudeCompleteFrom: move(data.claudeCompleteFrom), days: Object.fromEntries(Object.entries(data.days).map(([day, rows]) => [move(day), rows])), ranking: { url } };
  mkdirSync(join(root, 'out'), { recursive: true });
  writeFileSync(join(root, 'out', `${name}.json`), JSON.stringify(dated));
  const built = spawnSync(process.execPath, ['build.mjs', '--quiet', '--data', `out/${name}.json`, '--out', `out/${name}.html`], { cwd: root, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`빌드 실패:\n${built.stdout}\n${built.stderr}`);
  return join(root, 'out', `${name}.html`);
}
