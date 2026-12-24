import assert from 'node:assert/strict';
import { chmodSync, linkSync, realpathSync, renameSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  appDataDirs, asideAccounts, claudeConfig, claudeSessionIds, codexHomes, codexThreadIds, coworkProjects, cursorDbs,
  cursorInstalled, envListValue, findOnPath, multicaCodexDirs, multicaDump, multicaMachine, multicaWorkspaces, paperclipLogs, piLayout, piStores,
  unmeasuredTools,
} from '../lib/paths.mjs';
import { mkdir, scratch, sysFor, write } from './helpers.mjs';

// macOS는 임시 폴더가 /private 아래로 걸린 링크라서 실제 경로로 맞춘다.
const home = (t) => realpathSync(scratch(t));
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const rollout = (id, ext = '.jsonl') => `rollout-2026-12-01T00-00-00-${id}${ext}`;

test('빈 홈 폴더에서는 아무것도 찾지 않고 오류도 없다', (t) => {
  const sys = sysFor(home(t));
  assert.deepEqual(claudeConfig(sys), { dirs: [], projectRoots: [] });
  assert.deepEqual(codexHomes(sys), { homes: [], dirs: [] });
  assert.deepEqual(envListValue([]), { value: null, unlisted: [] }); // 넘길 폴더가 없으면 변수를 지운다
  assert.deepEqual(multicaWorkspaces(sys), { roots: [], offline: [] });
  assert.deepEqual(piStores(sys), []);
  assert.deepEqual(coworkProjects(sys), { root: null, configDirs: [], projects: [] });
  assert.deepEqual(multicaCodexDirs(sys), []);
  assert.equal(multicaDump(sys), null);
  assert.deepEqual(asideAccounts(sys), []);
  assert.deepEqual(paperclipLogs(sys), []);
  assert.deepEqual(cursorDbs(sys), []);
  assert.equal(cursorInstalled(sys), false);
  assert.deepEqual(unmeasuredTools(sys), []);
  assert.equal(multicaMachine(sys).daemonIds.size, 0);
});

test('앱 데이터 폴더는 운영 체제마다 다르다', () => {
  assert.deepEqual(appDataDirs({ home: '/h', platform: 'darwin' }), [join('/h', 'Library', 'Application Support')]);
  assert.deepEqual(appDataDirs({ home: '/h', platform: 'linux' }), [join('/h', '.config')]);
  assert.deepEqual(appDataDirs({ home: '/h', platform: 'linux', env: { XDG_CONFIG_HOME: '/x' } }), ['/x']);
  assert.deepEqual(appDataDirs({ home: 'C:\\U', platform: 'win32', env: { APPDATA: 'C:\\R', LOCALAPPDATA: 'C:\\L' } }), ['C:\\R', 'C:\\L']);
});

test('Claude 설정 폴더: 사용자가 정한 값이 있어도 기본 위치를 함께 넘긴다', (t) => {
  const h = home(t);
  mkdir(h, '.claude', 'projects', 'p1');
  write(join(h, '.claude', 'projects', 'p1', 'sess-a.jsonl'));
  write(join(h, '.claude', 'projects', 'p1', 'notes.txt'));
  mkdir(h, '.config', 'claude', 'projects', 'p2');
  write(join(h, '.config', 'claude', 'projects', 'p2', 'sess-b.jsonl'));
  write(join(h, 'other', 'projects', 'p3', 'sess-c.jsonl'));
  const defaults = [join(h, '.config', 'claude'), join(h, '.claude')];

  const byDefault = claudeConfig(sysFor(h));
  assert.deepEqual(byDefault.dirs, defaults);
  assert.equal(envListValue(byDefault.dirs).value, defaults.join(','));
  assert.deepEqual([...claudeSessionIds(byDefault.projectRoots)].sort(), ['sess-a', 'sess-b']);

  // CLAUDE_CONFIG_DIR는 ccusage의 기본 위치를 대신하는 변수다. 그 값만 넘기면 ~/.claude가 통째로 빠지므로 둘 다 넘긴다.
  // 없는 폴더는 뺀다 (쓸 수 있는 폴더가 하나도 없으면 ccusage 전체가 실패한다).
  const own = claudeConfig(sysFor(h, { env: { CLAUDE_CONFIG_DIR: `${join(h, 'other')}, ${join(h, 'missing')}` } }));
  assert.deepEqual(own.dirs, [join(h, 'other'), ...defaults]);
  assert.deepEqual(own.projectRoots, [join(h, 'other', 'projects'), ...defaults.map((d) => join(d, 'projects'))]);
  assert.deepEqual([...claudeSessionIds(own.projectRoots)].sort(), ['sess-a', 'sess-b', 'sess-c']);
  assert.deepEqual(claudeConfig(sysFor(h, { env: { CLAUDE_CONFIG_DIR: join(h, 'missing') } })).dirs, defaults);

  // projects 폴더를 직접 적었거나, 기본 위치를 다시 적었거나, 링크로 같은 곳을 가리켜도 한 번씩만 넣는다.
  symlinkSync(join(h, '.claude'), join(h, 'claude-link'), 'dir');
  const again = claudeConfig(sysFor(h, { env: { CLAUDE_CONFIG_DIR: [join(h, 'other', 'projects'), join(h, '.claude'), join(h, 'claude-link')].join(',') } }));
  assert.deepEqual(again.dirs, [join(h, 'other'), join(h, '.claude'), join(h, '.config', 'claude')]);

  // 쉼표가 든 경로는 목록으로 넘길 수 없다. 넘기지 못한 폴더를 따로 알려 준다.
  assert.deepEqual(envListValue(['/a', '/b,c', '/d']), { value: '/a,/d', unlisted: ['/b,c'] });
  assert.deepEqual(envListValue(['/b,c']), { value: null, unlisted: ['/b,c'] });
});

test('Claude 설정 폴더: Cowork 세션 안에서 실행해도 그 세션 폴더는 기본 집계에 넣지 않는다', (t) => {
  const h = home(t);
  mkdir(h, '.claude', 'projects', 'p1');
  // Cowork 세션 안에서는 CLAUDE_CONFIG_DIR가 그 세션의 설정 폴더를 가리킨다. 그 폴더는 claude-cowork 소스가 센다.
  // 기본 집계에도 넣으면 이번에는 "claude", 다음에는 "claude-cowork"로 세어져 누적 기록에 두 번 남는다.
  const session = mkdir(h, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions', 'acct', 'org', 'local_1', '.claude');
  mkdir(session, 'projects', '-sessions-a');
  const sys = sysFor(h, { env: { CLAUDE_CONFIG_DIR: session } });
  assert.deepEqual(claudeConfig(sys).dirs, [join(h, '.claude')]);
  assert.deepEqual(coworkProjects(sys).projects.map((p) => p.name), ['-sessions-a']);
});

test('Codex 홈: 기본 홈에 세션이 든 ~/.codex-* 폴더를 더한다', (t) => {
  const h = home(t);
  write(join(h, '.codex', 'sessions', '2026', '12', '01', rollout(T1)));
  write(join(h, '.codex', 'archived_sessions', rollout(T2, '.jsonl.zst')));
  write(join(h, '.codex-work', 'sessions', rollout(T3)));
  mkdir(h, '.codex-empty'); // 세션 폴더가 없으면 넣지 않는다
  write(join(h, '.codex-file')); // 폴더가 아니면 넣지 않는다

  const found = codexHomes(sysFor(h));
  assert.deepEqual(found.homes, [join(h, '.codex'), join(h, '.codex-work')]);
  assert.deepEqual(found.dirs, [join(h, '.codex', 'sessions'), join(h, '.codex', 'archived_sessions'), join(h, '.codex-work', 'sessions')]);
  assert.deepEqual([...codexThreadIds(found.dirs)].sort(), [T1, T2, T3]);

  // CODEX_HOME은 ccusage의 기본 위치를 대신하는 변수다. 사용자가 정한 홈에 기본 홈(~/.codex)과 ~/.codex-* 를 더해 넘긴다.
  // (이 컴퓨터의 ~/.zshrc처럼 Codex를 CODEX_HOME=~/.codex-work 로 실행하면, 그 안에서 실행한 스크립트가 이 값을 물려받는다.)
  mkdir(h, 'my-codex', 'sessions');
  const own = codexHomes(sysFor(h, { env: { CODEX_HOME: join(h, 'my-codex') } }));
  assert.deepEqual(own.homes, [join(h, 'my-codex'), join(h, '.codex'), join(h, '.codex-work')]);
  const wrapped = codexHomes(sysFor(h, { env: { CODEX_HOME: '~/.codex-work' } }));
  assert.deepEqual(wrapped.homes, [join(h, '.codex-work'), join(h, '.codex')]);
  assert.deepEqual([...codexThreadIds(wrapped.dirs)].sort(), [T1, T2, T3]);
  // 기본 홈 아래 multica-sessions도 빠지지 않는다.
  write(join(h, '.codex', 'multica-sessions', 'ws', 'issue', rollout(T1.replace(/1/g, '4'))));
  assert.deepEqual(multicaCodexDirs(sysFor(h, { env: { CODEX_HOME: '~/.codex-work' } })), [join(h, '.codex', 'multica-sessions')]);

  // 같은 폴더를 두 번 적거나 링크로 가리켜도 한 번만 넣는다.
  symlinkSync(join(h, '.codex-work'), join(h, '.codex-link'), 'dir');
  assert.deepEqual(codexHomes(sysFor(h)).homes, [join(h, '.codex'), join(h, '.codex-link')]);
  assert.deepEqual(codexHomes(sysFor(h, { env: { CODEX_HOME: `${join(h, '.codex')},${join(h, 'missing')}` } })).homes, [join(h, '.codex'), join(h, '.codex-link')]);
});

test('Codex 홈: Multica 작업 안에서 실행해도 그 작업의 홈은 기본 집계에 넣지 않는다', (t) => {
  const h = home(t);
  write(join(h, '.codex', 'sessions', rollout(T1)));
  const taskHome = mkdir(h, 'multica_workspaces', 'ws', 'task-a', 'codex-home');
  write(join(taskHome, 'sessions', rollout(T2)));
  // Multica가 실행한 Codex 안에서는 CODEX_HOME이 작업 폴더의 홈을 가리킨다. 그 홈은 multica-codex 소스가 센다.
  const sys = sysFor(h, { env: { CODEX_HOME: taskHome } });
  assert.deepEqual(codexHomes(sys).homes, [join(h, '.codex')]);
  assert.deepEqual(multicaCodexDirs(sys), [join(taskHome, 'sessions')]);
  assert.deepEqual([...codexThreadIds(multicaCodexDirs(sys))], [T2]);
});

test('pi 형식 저장소: 있는 폴더만, 사용자가 적어 둔 저장소도 함께', (t) => {
  const h = home(t);
  assert.deepEqual(piStores(sysFor(h)), []);
  mkdir(h, '.omo', 'agent', 'sessions');
  assert.deepEqual(piStores(sysFor(h)), [{ name: 'omo', path: join(h, '.omo', 'agent', 'sessions') }]);
  mkdir(h, '.multica', 'pi-sessions');
  mkdir(h, 'custom-pi');
  mkdir(h, '.claude', 'projects');
  write(join(h, '.claude', 'ccusage.json'), JSON.stringify({
    pi: { stores: [{ name: 'mine', path: '~/custom-pi' }, { name: 'Bad Name', path: '~/custom-pi' }, { name: 'gone', path: '~/nowhere' }, { name: 'omo', path: '~/custom-pi' }] },
  }));
  assert.deepEqual(piStores(sysFor(h)), [
    { name: 'mine', path: join(h, 'custom-pi') },
    { name: 'omo', path: join(h, '.omo', 'agent', 'sessions') },
    { name: 'multica-pi', path: join(h, '.multica', 'pi-sessions') },
  ]);
});

test('pi 형식 저장소: ccusage가 이미 읽는 pi 폴더와 겹치는 저장소는 뺀다', (t) => {
  // ccusage 20.1.4는 pi.stores의 경로가 기본 pi 저장소나 다른 저장소와 겹치면 설정 전체를 거부한다 (실행해서 확인).
  // 그러면 기본 집계 전체가 실패하므로 겹치는 저장소는 넘기지 않는다.
  const h = home(t);
  const omo = mkdir(h, '.omo', 'agent', 'sessions');
  const multica = mkdir(h, '.multica', 'pi-sessions');
  const both = [{ name: 'omo', path: omo }, { name: 'multica-pi', path: multica }];
  assert.deepEqual(piStores(sysFor(h)), both);
  assert.equal(piLayout(sysFor(h)).agentDirs, null); // 변수가 없으면 ccusage의 기본 위치를 그대로 쓴다

  // PI_AGENT_DIR가 이름 붙인 저장소와 같거나, 저장소를 감싸거나, 저장소 안에 있으면 그 항목을 ccusage에 넘기지 않는다.
  // (omo 안에서 실행하면 변수가 omo 폴더를 가리킨다. 그대로 넘기면 ccusage가 설정을 거부하고, 저장소를 빼면 같은 기록이
  //  그 실행에서만 "pi"로 세어져 누적 기록에 두 이름으로 남는다.)
  const elsewhere = mkdir(h, 'elsewhere');
  for (const dir of [omo, join(h, '.omo', 'agent'), join(h, '.omo'), mkdir(omo, 'sub')]) {
    assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: dir } })), { stores: both, agentDirs: null }, dir);
  }
  symlinkSync(join(h, '.omo'), join(h, 'omo-link'), 'dir'); // 링크로 가리켜도 같은 폴더다
  assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: join(h, 'omo-link', 'agent') } })), { stores: both, agentDirs: null });
  // 다른 폴더를 가리키는 항목은 남긴다. 쉼표 목록의 항목마다 본다.
  assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: `${elsewhere}, ~/.omo/agent` } })), { stores: both, agentDirs: [elsewhere] });
  assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: join(h, 'missing') } })), { stores: both, agentDirs: [join(h, 'missing')] });
  // 기본 위치(~/.pi/agent/sessions)가 있으면 함께 넘긴다: 변수는 기본 위치를 대신하기 때문이다.
  const fallback = mkdir(h, '.pi', 'agent', 'sessions');
  assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: elsewhere } })).agentDirs, [elsewhere, fallback]);
  for (const dir of [fallback, join(h, '.pi', 'agent'), join(h, '.pi')]) { // 이미 기본 위치를 품고 있으면 그대로
    assert.deepEqual(piLayout(sysFor(h, { env: { PI_AGENT_DIR: dir } })).agentDirs, [dir], dir);
  }
  // 사용자가 적은 폴더와 겹치는 이름 붙은 저장소는 없으므로 둘 다 남는다. 사용자의 ccusage.json 저장소가 겹치면 그쪽을 뺀다.
  assert.deepEqual(piStores(sysFor(h, { env: { PI_AGENT_DIR: elsewhere } })), both);

  // 변수가 없을 때의 기본 저장소는 ~/.pi/agent/sessions 다. 사용자가 적어 둔 저장소가 그것과 겹치거나 서로 겹쳐도 뺀다.
  mkdir(h, '.pi', 'agent', 'sessions', 'inner');
  mkdir(h, '.pi', 'agent', 'other');
  mkdir(h, 'mine', 'nested');
  mkdir(h, '.claude', 'projects');
  write(join(h, '.claude', 'ccusage.json'), JSON.stringify({
    pi: { stores: [
      { name: 'whole', path: '~/.pi/agent' }, { name: 'inside', path: '~/.pi/agent/sessions/inner' }, { name: 'beside', path: '~/.pi/agent/other' },
      { name: 'mine', path: '~/mine' }, { name: 'nested', path: '~/mine/nested' }, { name: 'same', path: '~/mine' },
      { name: 'pi', path: '~/elsewhere' }, { name: 'claude', path: '~/elsewhere' }, // ccusage가 이미 쓰는 에이전트 이름
    ] },
  }));
  assert.deepEqual(piStores(sysFor(h)), [{ name: 'beside', path: join(h, '.pi', 'agent', 'other') }, { name: 'mine', path: join(h, 'mine') }, ...both]);
});

test('Cowork 세션 폴더를 운영 체제별 위치에서 찾는다', (t) => {
  const h = home(t);
  const layout = (base) => {
    mkdir(base, 'acct', 'org', 'local_1', '.claude', 'projects', '-sessions-a');
    mkdir(base, 'acct', 'org', 'local_1', '.claude', 'projects', '-sessions-b');
    mkdir(base, 'acct', 'org', 'agent', 'local_ditto_2', '.claude', 'projects', '-sessions-c');
    mkdir(base, 'acct', 'org', 'local_3', 'outputs'); // 대화 기록이 없는 세션
    write(join(base, 'acct', 'org', 'local_1.json'), '{}');
  };
  layout(join(h, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions'));
  const mac = coworkProjects(sysFor(h));
  assert.equal(mac.configDirs.length, 2);
  assert.deepEqual(mac.projects.map((p) => p.name).sort(), ['-sessions-a', '-sessions-b', '-sessions-c']);

  assert.equal(coworkProjects(sysFor(h, { platform: 'linux' })).root, null);
  layout(join(h, '.config', 'Claude', 'local-agent-mode-sessions'));
  assert.equal(coworkProjects(sysFor(h, { platform: 'linux' })).projects.length, 3);
  layout(join(h, 'AppData', 'Roaming', 'Claude', 'local-agent-mode-sessions'));
  assert.equal(coworkProjects(sysFor(h, { platform: 'win32' })).projects.length, 3);
});

test('Multica 작업 폴더: 같은 rollout 폴더가 여러 경로로 보여도 하나씩만 고른다', (t) => {
  const h = home(t);
  write(join(h, '.codex', 'sessions', rollout(T1)));
  // 여러 작업이 함께 쓰는 세션 폴더 (작업 홈의 sessions가 여기로 걸린 링크)
  const shared = mkdir(h, '.codex', 'multica-sessions', 'ws', 'issue-1');
  write(join(shared, '2026', rollout(T2)));
  // 작업 폴더 묶음 자체가 다른 디스크로 걸린 링크인 경우
  const disk = mkdir(h, 'volume', 'multica_workspaces');
  symlinkSync(disk, join(h, 'multica_workspaces'), 'dir');
  for (const task of ['task-a', 'task-b']) {
    mkdir(disk, 'ws', task, 'codex-home');
    symlinkSync(shared, join(disk, 'ws', task, 'codex-home', 'sessions'), 'dir');
  }
  write(join(disk, 'ws', 'task-c', 'codex-home', 'sessions', rollout(T3)));
  linkSync(join(disk, 'ws', 'task-c', 'codex-home', 'sessions', rollout(T3)), join(mkdir(disk, 'ws', 'task-c', 'codex-home', 'multica-sessions'), rollout(T3)));
  mkdir(disk, 'ws', 'task-d', 'workdir'); // codex-home이 없는 작업
  // 작업 홈의 sessions가 기본 Codex 홈을 가리키면 기본 집계가 이미 읽으므로 뺀다
  mkdir(h, 'multica_workspaces_2', 'ws', 'task-e', 'codex-home');
  symlinkSync(join(h, '.codex', 'sessions'), join(h, 'multica_workspaces_2', 'ws', 'task-e', 'codex-home', 'sessions'), 'dir');

  const sys = sysFor(h);
  const dirs = multicaCodexDirs(sys);
  assert.deepEqual(dirs.sort(), [
    join(h, '.codex', 'multica-sessions'), // task-a, task-b의 세션은 이 안에 있으므로 따로 넣지 않는다
    join(disk, 'ws', 'task-c', 'codex-home', 'multica-sessions'),
    join(disk, 'ws', 'task-c', 'codex-home', 'sessions'),
  ].sort());
  assert.deepEqual([...codexThreadIds(dirs)].sort(), [T2, T3]);
  assert.deepEqual([...codexThreadIds(codexHomes(sys).dirs)], [T1]);
});

test('Multica 작업 폴더가 연결되지 않은 디스크로 건 링크이면 알려 준다', (t) => {
  const h = home(t);
  const disk = mkdir(h, 'volume', 'multica_workspaces');
  write(join(disk, 'ws', 'task-a', 'codex-home', 'sessions', rollout(T1)));
  symlinkSync(disk, join(h, 'multica_workspaces'), 'dir');
  mkdir(h, 'multica_workspaces_local');
  write(join(h, 'multica_workspaces.txt')); // 폴더도 링크도 아닌 것은 상관없다
  assert.deepEqual(multicaWorkspaces(sysFor(h)), { roots: [disk, join(h, 'multica_workspaces_local')], offline: [] });
  renameSync(join(h, 'volume'), join(h, 'unmounted')); // 디스크가 빠졌다
  assert.deepEqual(multicaWorkspaces(sysFor(h)), { roots: [join(h, 'multica_workspaces_local')], offline: ['multica_workspaces'] });
  assert.deepEqual(multicaCodexDirs(sysFor(h)), []);
});

test('실행 파일은 PATH에서 찾는다 (Windows에서는 PATHEXT의 확장자를 붙여서)', (t) => {
  const h = home(t);
  const tool = write(join(h, 'bin', 'npx'), '#!/bin/sh\n');
  chmodSync(tool, 0o755);
  write(join(h, 'bin', 'data-file'), 'x'); // 실행 권한이 없다
  mkdir(h, 'bin', 'pnpm'); // 같은 이름의 폴더
  const env = { PATH: [join(h, 'none'), join(h, 'bin')].join(':') };
  assert.equal(findOnPath('npx', { env, platform: 'linux' }), tool);
  if (process.platform !== 'win32') assert.equal(findOnPath('data-file', { env, platform: 'linux' }), null);
  assert.equal(findOnPath('pnpm', { env, platform: 'linux' }), null);
  assert.equal(findOnPath('bunx', { env, platform: 'linux' }), null);
  assert.equal(findOnPath('npx', { env: {}, platform: 'linux' }), null);
  const cmd = write(join(h, 'win', 'npx.CMD'), '');
  assert.equal(findOnPath('npx', { env: { Path: [join(h, 'none'), join(h, 'win')].join(';'), PATHEXT: '.EXE;.CMD' }, platform: 'win32' }), cmd);
  assert.equal(findOnPath('npx', { env: { Path: join(h, 'win'), PATHEXT: '.EXE' }, platform: 'win32' }), null);
});

test('Multica 백업은 가장 최근 덤프 하나만 고르고, 이 컴퓨터의 데몬 id를 읽는다', (t) => {
  const h = home(t);
  const old = write(join(h, '.multica', 'backups', 'multica-v1-old.dump'), 'x');
  const recent = write(join(h, '.multica', 'backups', 'multica-v1-new.dump'), 'x');
  write(join(h, '.multica', 'backups', 'server.env-backup'), 'SECRET=1');
  utimesSync(old, new Date('2026-12-01'), new Date('2026-12-01'));
  utimesSync(recent, new Date('2026-12-20'), new Date('2026-12-20'));
  assert.equal(multicaDump(sysFor(h)), recent);
  write(join(h, '.multica', 'daemon.id'), 'daemon-1\n');
  write(join(h, '.multica', 'profiles', 'work', 'daemon.id'), 'daemon-2');
  const machine = multicaMachine(sysFor(h));
  assert.deepEqual([...machine.daemonIds].sort(), ['daemon-1', 'daemon-2']);
  assert.equal(machine.host, 'test-mac.local');
});

test('Aside, Paperclip, Cursor, 토큰 기록이 없는 도구', (t) => {
  const h = home(t);
  write(join(h, '.aside', 'u', '0', 'bayside.sqlite'));
  write(join(h, '.aside', 'u', '0', 'sessions', 's1', 'messages.jsonl'));
  mkdir(h, '.aside', 'u', '0', 'sessions', 's2');
  write(join(h, '.aside', 'u', '1', 'sessions', 's3', 'messages.jsonl'));
  mkdir(h, '.aside', 'u', '2');
  const accounts = asideAccounts(sysFor(h));
  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].db, join(h, '.aside', 'u', '0', 'bayside.sqlite'));
  assert.deepEqual(accounts[0].legacy, [join(h, '.aside', 'u', '0', 'sessions', 's1', 'messages.jsonl')]);
  assert.equal(accounts[1].db, null);

  const run = write(join(h, '.paperclip', 'instances', 'default', 'data', 'run-logs', 'co', 'agent', 'run-1.ndjson'));
  write(join(h, '.paperclip', 'instances', 'default', 'data', 'run-logs', 'co', 'agent', 'run-1.txt'));
  write(join(h, '.paperclip', 'instances', 'default', 'secrets', 'x.ndjson'));
  assert.deepEqual(paperclipLogs(sysFor(h)), [run]);

  const app = join(h, 'Library', 'Application Support');
  write(join(app, 'Cursor', 'User', 'globalStorage', 'state.vscdb'));
  assert.equal(cursorInstalled(sysFor(h)), true);
  assert.deepEqual(cursorDbs(sysFor(h)), [join(app, 'Cursor', 'User', 'globalStorage', 'state.vscdb')]);

  mkdir(app, 'Grok Bot');
  mkdir(h, '.gemini', 'antigravity');
  mkdir(app, 'Code', 'User', 'globalStorage', 'github.copilot-chat');
  mkdir(h, '.kiro'); // 설정 폴더만 있고 앱은 없는 경우는 넣지 않는다
  assert.deepEqual(unmeasuredTools(sysFor(h)), ['grok-bot', 'antigravity', 'copilot-chat']);
  assert.deepEqual(unmeasuredTools(sysFor(h, { platform: 'linux' })), ['antigravity']);
});
