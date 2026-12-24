// Claude 데스크톱 앱의 Cowork / 로컬 에이전트 모드 세션 → 에이전트 "claude-cowork".
// 세션마다 따로 있는 설정 폴더를 링크 폴더 하나로 모아 ccusage에게 그 폴더만 읽게 한다.
import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { isolatedEnv, runCcusage, toDays } from '../lib/ccusage.mjs';
import { SourceError } from '../lib/core.mjs';
import { claudeConfig, coworkProjects, real, within } from '../lib/paths.mjs';

// 링크를 만들 수 없을 때 환경 변수 목록으로 넘길 수 있는 길이 (macOS는 전체 1MB, Linux는 변수 하나 128KB, Windows는 32,767자).
export const envLimit = (platform) => (platform === 'darwin' ? 900_000 : platform === 'win32' ? 30_000 : 120_000);

// dirs를 가리키는 링크를 parent 아래에 만든다. 하나라도 실패하면 false.
// Windows에서는 관리자 권한이 없어도 만들 수 있는 정션(junction)을 쓴다.
export function linkAll(parent, dirs, { platform, disabled, link = symlinkSync }) {
  if (disabled?.has('symlink')) return false;
  mkdirSync(parent, { recursive: true });
  try {
    dirs.forEach((d, i) => link(d.dir, join(parent, `${i}__${d.name}`.slice(0, 200)), platform === 'win32' ? 'junction' : 'dir'));
    return true;
  } catch {
    return false; // 권한이 없거나 링크를 지원하지 않는 파일 시스템
  }
}

// 링크 폴더(<staging>/<sub>)를 만들고 ccusage에 넘길 값을 돌려준다. 링크를 만들 수 없으면 폴더 목록을 쉼표로 이어 넘긴다.
export function stage(ctx, staging, sub, links, fallbackDirs) {
  if (linkAll(join(staging, sub), links, { platform: ctx.sys.platform, disabled: ctx.disabled })) return staging;
  const value = fallbackDirs.join(',');
  if (fallbackDirs.some((d) => d.includes(',')) || value.length > envLimit(ctx.sys.platform)) {
    throw new SourceError('no-symlink', '링크 폴더를 만들 수 없고, 폴더 목록이 환경 변수로 넘기기에는 너무 깁니다');
  }
  return value;
}

export default {
  id: 'claude-cowork',
  label: 'Claude 데스크톱 Cowork',
  detect(ctx) {
    const found = coworkProjects(ctx.sys);
    if (!found.root) return { ok: false, reason: 'not-found' };
    // 기본 집계가 읽는 폴더와 겹치는 것은 뺀다 (기본 위치가 이 폴더 안으로 걸린 링크인 경우 등).
    const main = claudeConfig(ctx.sys).projectRoots.map(real).filter(Boolean);
    const projects = found.projects.filter((p) => {
      const r = real(p.dir);
      return r && !main.some((m) => within(r, m));
    });
    return projects.length ? { ok: true, projects, configDirs: found.configDirs } : { ok: false, reason: 'no-data' };
  },
  async collect(ctx, found) {
    const staging = ctx.tmp('cowork');
    const dirs = stage(ctx, staging, 'projects', found.projects, found.configDirs);
    const env = isolatedEnv(ctx.childEnv, ctx.tmp('empty'), { CLAUDE_CONFIG_DIR: dirs });
    const r = await runCcusage({ dir: staging, config: { defaults: { timezone: ctx.zone } }, env, platform: ctx.sys.platform });
    if (!r.ok) throw new SourceError(r.reason, r.message);
    return { days: toDays(r.data.daily, (agent) => (agent === 'claude' ? 'claude-cowork' : null)) };
  },
};
