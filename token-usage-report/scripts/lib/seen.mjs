// 대화 기록·rollout 파일로 이미 센 세션. Multica DB나 Paperclip 로그처럼 같은 사용량을 따로 적어 둔 장부가
// 그 세션을 한 번 더 더하지 않도록 하는 데 쓴다. 한 번 훑은 결과는 ctx.memo에 두고 소스들이 함께 쓴다.
import { claudeConfig, claudeSessionIds, codexHomes, codexThreadIds, multicaCodexDirs } from './paths.mjs';

// 지금 디스크에 대화 기록이 있는 Claude 세션 id.
export const claudeOnDisk = (ctx) => (ctx.memo.claudeOnDisk ??= claudeSessionIds(claudeConfig(ctx.sys).projectRoots));

// 지금 디스크에 rollout이 있는 Codex 스레드 id: 기본 Codex 홈(main)과 Multica 작업 폴더(tasks).
export function codexOnDisk(ctx) {
  if (!ctx.memo.codexOnDisk) {
    const homes = codexHomes(ctx.sys);
    ctx.memo.codexOnDisk = { main: codexThreadIds(homes.dirs), tasks: codexThreadIds(multicaCodexDirs(ctx.sys, homes)) };
  }
  return ctx.memo.codexOnDisk;
}

// 이번 실행에서 실제로 센 소스의 세션만 "이미 센 것"으로 누적 기록에 남긴다.
export const countedClaude = (ctx) => (ctx.status.ccusage === 'ok' ? [...claudeOnDisk(ctx)] : []);
export const countedCodex = (ctx) => [
  ...(ctx.status.ccusage === 'ok' ? codexOnDisk(ctx).main : []),
  ...(ctx.status['multica-codex'] === 'ok' ? codexOnDisk(ctx).tasks : []),
];
