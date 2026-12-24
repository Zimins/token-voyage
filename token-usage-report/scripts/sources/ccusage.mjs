// 기본 집계: ccusage가 읽을 수 있는 모든 에이전트 (Claude Code, Codex, pi, Grok, Gemini, Kimi, OpenClaw 등).
// 읽을 폴더를 환경 변수와 설정 파일로 직접 정해 주어, 두 번째 Codex 홈이나 pi 형식 저장소도 함께 센다.
import { childEnv, runCcusage, toDays } from '../lib/ccusage.mjs';
import { SourceError } from '../lib/core.mjs';
import { claudeConfig, codexHomes, envListValue, piLayout } from '../lib/paths.mjs';

export default {
  id: 'ccusage',
  label: '기본 집계(ccusage)',
  detect: () => ({ ok: true }),
  async collect(ctx) {
    // 세 변수는 ccusage의 기본 위치를 대신한다. 그래서 사용자가 정한 값과 기본 위치를 함께 적어 넘기고,
    // 넘길 폴더가 없으면 변수를 지워서 ccusage가 기본 위치를 보게 한다.
    const claude = envListValue(claudeConfig(ctx.sys).dirs);
    const codex = envListValue(codexHomes(ctx.sys).homes);
    const { stores, agentDirs } = piLayout(ctx.sys);
    const pi = envListValue(agentDirs ?? []);
    // 설정 파일을 항상 넘긴다. 사용자의 ccusage.json에 다른 시간대나 기간이 있어도 정해 둔 시간대·전체 기간으로 센다.
    const config = { defaults: { timezone: ctx.zone }, pi: { stores } };
    const env = childEnv(ctx.childEnv, { CLAUDE_CONFIG_DIR: claude.value, CODEX_HOME: codex.value, PI_AGENT_DIR: pi.value });
    const r = await runCcusage({ dir: ctx.tmp('ccusage'), config, env, platform: ctx.sys.platform });
    if (!r.ok) throw new SourceError(r.reason, r.message);
    const unlisted = claude.unlisted.length + codex.unlisted.length + pi.unlisted.length;
    return { days: toDays(r.data.daily), note: unlisted ? `경로에 쉼표가 있어 넘기지 못한 폴더 ${unlisted}개는 빠짐` : '' };
  },
};
