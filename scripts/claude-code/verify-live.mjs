// Exercise the real CLI's local --init-only lifecycle with an isolated profile.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { manageHooks } from './manage-hooks.mjs';
import { startCollector } from '../../src/main/collector.mjs';

const cli = process.argv[2];
if (!cli || !isAbsolute(cli)) throw new Error('사용법: node scripts/claude-code/verify-live.mjs <claude.exe 절대 경로>');
const directory = await mkdtemp(join(tmpdir(), 'Amatta Claude init '));
const project = join(directory, 'project');
const otherProject = join(directory, 'other-project');
const config = join(directory, 'profile');
const connection = join(directory, 'connection.json');
const settings = join(project, '.claude', 'settings.local.json');
const otherSettings = join(otherProject, '.claude', 'settings.local.json');
const env = { ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1' };
const execute = promisify(execFile);
const records = [];
let collector;
try {
  await mkdir(project);
  await mkdir(otherProject);
  await mkdir(config);
  const options = { cwd: project, env, timeout: 45000, windowsHide: true };
  const { stdout: version } = await execute(cli, ['--version'], options);
  collector = await startCollector(connection, { writeRecord: record => records.push(record) });
  await manageHooks('install', settings, connection);
  await manageHooks('install', otherSettings, connection);
  // All three CLI processes enter their project and exit without a model request.
  await Promise.all([project, project, otherProject].map(cwd =>
    execute(cli, ['--setting-sources', 'local', '--init-only'], { ...options, cwd })));
  const starts = records.filter(r => r.sourceEvent === 'SessionStart');
  assert.equal(starts.length, 3);
  assert.equal(new Set(starts.map(r => r.nativeSessionId)).size, 3);
  assert.equal(new Set(starts.map(r => r.projectRef)).size, 2);
  for (const start of starts) {
    const lifecycle = records.filter(r => r.nativeSessionId === start.nativeSessionId);
    assert.deepEqual(lifecycle.map(r => r.kind), ['session-start', 'session-end']);
    assert.ok(lifecycle.every(r => r.toolId === 'claude-code' && r.evidence === 'live'));
    assert.equal(lifecycle[1].state.session.execution, 'ended');
  }
  console.log(version.trim(), '· 실제 CLI 3개, 프로젝트 2개, SessionStart·SessionEnd 3쌍 수신');
  // The example omits machine paths, original IDs, timestamps and receipt metadata.
  for (const record of records.filter(r => r.nativeSessionId === starts[0].nativeSessionId)) {
    const { sourceEvent, kind, startSource, nativeTurnId } = record;
    console.log(JSON.stringify({ nativeSessionId: 'session-a', sourceEvent, kind, startSource, nativeTurnId }));
  }
  await manageHooks('uninstall', settings, connection);
  await manageHooks('uninstall', otherSettings, connection);
} finally {
  try { await collector?.close(); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 3 }); }
}
