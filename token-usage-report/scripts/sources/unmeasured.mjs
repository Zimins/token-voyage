// 설치되어 있지만 이 컴퓨터에 토큰 수를 남기지 않는 도구 (Grok Bot, Antigravity, Windsurf, Copilot Chat 등).
// 폴더가 있는지만 확인하고 안의 파일은 열지 않는다. 합계에 넣지 않고 "coverage"로만 알린다.
import { unmeasuredTools } from '../lib/paths.mjs';

const NAMES = {
  'grok-bot': 'Grok Bot', antigravity: 'Antigravity', windsurf: 'Windsurf', 'copilot-chat': 'Copilot Chat', devin: 'Devin', kiro: 'Kiro',
};

export default {
  id: 'unmeasured',
  label: '토큰 기록을 남기지 않는 도구',
  outsideTotals: true,
  detect: () => ({ ok: true }),
  collect(ctx) {
    // 같은 이름의 에이전트가 이미 집계되었으면(예: 새 버전 Antigravity) 목록에서 뺀다.
    const counted = new Set(Object.values(ctx.days).flatMap((agents) => Object.keys(agents)));
    const ids = unmeasuredTools(ctx.sys).filter((id) => !counted.has(id));
    return {
      coverage: ids.map((id) => ({ id, status: 'unavailable' })),
      note: ids.length ? ids.map((id) => NAMES[id] ?? id).join(', ') : '해당하는 도구 없음',
    };
  },
};
