// Multica가 실행한 Codex 작업 중 작업 폴더에 rollout이 남아 있는 것 → 에이전트 "multica-codex".
// 같은 rollout 파일이 여러 작업 폴더에 걸려 있으므로, 모든 폴더를 한 번의 ccusage 호출로 읽어야 겹치지 않는다.
import { basename } from 'node:path';
import { isolatedEnv, runCcusage, toDays } from '../lib/ccusage.mjs';
import { SourceError } from '../lib/core.mjs';
import { isDir, multicaCodexDirs, multicaHome, multicaWorkspaces } from '../lib/paths.mjs';
import { stage } from './claude-cowork.mjs';

export default {
  id: 'multica-codex',
  label: 'Multica Codex 작업(작업 폴더)',
  detect(ctx) {
    const dirs = multicaCodexDirs(ctx.sys);
    // 작업 폴더가 외장 디스크로 건 링크인데 디스크가 연결되어 있지 않은 경우. 그 작업은 이번에는 데이터베이스 기록으로만
    // 세어지고, 디스크가 다시 연결되면 rollout으로 센다 (데이터베이스 쪽에서는 그때 빠진다).
    const { offline } = multicaWorkspaces(ctx.sys);
    if (dirs.length) return { ok: true, dirs, offline };
    if (offline.length) return { ok: false, reason: 'volume-offline' };
    return { ok: false, reason: isDir(multicaHome(ctx.sys)) ? 'no-data' : 'not-found' };
  },
  async collect(ctx, found) {
    const staging = ctx.tmp('multica-codex');
    // <staging>/sessions/<번호> → 실제 rollout 폴더. ccusage는 sessions/ 아래를 링크까지 따라가며 읽는다.
    const homes = stage(ctx, staging, 'sessions', found.dirs.map((dir) => ({ dir, name: basename(dir) })), found.dirs);
    const env = isolatedEnv(ctx.childEnv, ctx.tmp('empty'), { CODEX_HOME: homes });
    const r = await runCcusage({ dir: staging, config: { defaults: { timezone: ctx.zone } }, env, platform: ctx.sys.platform });
    if (!r.ok) throw new SourceError(r.reason, r.message);
    const note = found.offline.length ? `연결되지 않은 작업 폴더(${found.offline.join(', ')})는 읽지 못함` : '';
    return { days: toDays(r.data.daily, (agent) => (agent === 'codex' ? 'multica-codex' : null)), note };
  },
};
