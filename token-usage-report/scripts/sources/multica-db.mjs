// Multica 데이터베이스 백업 (선택: pg_restore와 ~/.multica/backups의 덤프가 있을 때만).
//   Codex 작업 중 rollout으로 세지 않은 것     → "multica-codex"
//   Claude 작업 중 대화 기록으로 세지 않은 것  → "multica-claude"
// 날짜별 합계가 아니라 세션별 기록(장부)을 돌려준다. 어느 세션을 합계에 넣을지는 report.mjs가 실행할 때마다
// "파일에서 이미 센 세션"을 빼고 다시 정한다 (lib/ledger.mjs).
import { SourceError, daysTotal, inYear } from '../lib/core.mjs';
import { bucketUsage, findPgRestore, readDump } from '../lib/multica.mjs';
import { isDir, multicaDump, multicaHome, multicaMachine } from '../lib/paths.mjs';
import { claudeOnDisk, codexOnDisk, countedClaude, countedCodex } from '../lib/seen.mjs';

const union = (...sets) => new Set(sets.flatMap((s) => [...s]));

export default {
  id: 'multica-db',
  label: 'Multica 데이터베이스 백업',
  // 이 도구가 있는 컴퓨터에서는 파일에서 센 세션을 누적 기록에 남긴다 (이 소스를 옵션으로 뺀 실행에서도).
  tracksSessions: (ctx) => isDir(multicaHome(ctx.sys)),
  detect: (ctx) => (isDir(multicaHome(ctx.sys)) ? { ok: true } : { ok: false, reason: 'not-found' }),
  async collect(ctx) {
    const dump = multicaDump(ctx.sys);
    if (!dump) return { skipped: 'no-dump' };
    const pgRestore = ctx.disabled.has('pg_restore') ? null : findPgRestore(ctx.sys);
    if (!pgRestore) return { skipped: 'no-pg-restore' };
    // 버전 1 기록에서 넘어온 뒤 처음 읽을 때는 예전 기록에 이미 든 세션을 가려야 한다. 그 기준(excess)은 옮긴 뒤
    // 기본 집계가 처음 성공했을 때 재어 둔다. 아직 없으면 이번에는 읽지 않는다.
    const legacy = ctx.legacy;
    if (legacy && !legacy.excess) return { skipped: 'needs-ccusage' };

    let tables;
    try {
      tables = await readDump(pgRestore, dump);
    } catch (e) {
      throw new SourceError(e.reason ?? 'pg-restore-failed', e.message);
    }
    // 파일에서 이미 센 세션: 누적 기록이 기억하는 것과 이번 실행에서 센 것.
    const covered = {
      claude: union(ctx.seen.claudeSessions, countedClaude(ctx)),
      codex: union(ctx.seen.codexThreads, countedCodex(ctx)),
    };
    const onDisk = { claude: claudeOnDisk(ctx), codex: union(codexOnDisk(ctx).main, codexOnDisk(ctx).tasks) };
    const { days, stats, held, ledgers } = bucketUsage(tables, multicaMachine(ctx.sys), covered, {
      zone: ctx.zone, legacy, onDisk, retentionDays: ctx.retentionDays,
    });
    const skipped = stats.covered + stats.inHistory;
    const note = skipped ? `이미 센 세션의 기록 ${skipped.toLocaleString('en-US')}건은 제외` : '';
    return { ledgers, tokens: daysTotal(inYear(days, ctx.year)), seen: { claudeSessions: held.claude, codexThreads: held.codex }, stats, note, reconciled: Boolean(legacy) };
  },
};
