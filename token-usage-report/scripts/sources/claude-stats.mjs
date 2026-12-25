// Claude Code가 남긴 통계 파일. 여기서는 읽기만 하고, 지워진 날을 채우는 일은 다른 소스를 다 센 뒤에 report.mjs가 한다.
import { readFileSync } from 'node:fs';
import { joinRecords, statsFiles, statsRecords } from '../lib/claude-stats.mjs';
import { inYear } from '../lib/core.mjs';

export default {
  id: 'claude-stats',
  label: 'Claude Code 통계',
  detect(ctx) {
    const files = statsFiles(ctx.sys);
    return files.length ? { ok: true, files } : { ok: false, reason: 'not-found' };
  },
  collect(ctx, { files }) {
    const read = [];
    let broken = 0;
    for (const file of files) {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        read.push({ at: String(raw?.lastComputedDate ?? ''), records: statsRecords(raw) });
      } catch {
        broken++; // 읽을 수 없는 통계 파일 하나 때문에 나머지를 버리지 않는다
      }
    }
    // 폴더를 복사해 겹치는 기록은 가장 최근에 계산한 파일의 나눈 값을 쓴다
    const stats = joinRecords(read.sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.records));
    if (!Object.keys(stats).length) {
      if (broken) throw new Error(`통계 파일을 읽지 못했습니다 (${broken}개)`);
      return { skipped: 'no-data' };
    }
    return { claudeStats: stats, note: `${Object.keys(inYear(stats, ctx.year)).length}일치를 읽음, 지워진 날에만 씀` };
  },
};
