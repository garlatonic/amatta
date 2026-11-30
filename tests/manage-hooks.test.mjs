import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { link, lstat, mkdtemp, mkdir, readFile, readdir, readlink, rename, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { createHookConfig } from '../scripts/codex/hook-config.mjs';
import { manageHooks } from '../scripts/codex/manage-hooks.mjs';
import { startCollector } from '../src/main/collector.mjs';

const execute = promisify(execFile);
const manager = fileURLToPath(new URL('../scripts/codex/manage-hooks.mjs', import.meta.url));
const existing = { type: 'command', command: 'Write-Output "원래 Hook"', timeout: 4 };
const group = handler => ({ hooks: [handler] });

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'amatta 설정 '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, '한글 프로젝트', '.codex', 'hooks.json');
  await mkdir(dirname(file), { recursive: true });
  return { file, connection: join(directory, "작업자의 '연결’ 파일.json") };
}

test('관리 CLI는 빈 프로젝트에 관찰 Hook을 한 번만 설치하고 설치한 파일을 해제한다', async t => {
  const { file, connection } = await fixture(t);
  const run = (...args) => execute(process.execPath, [manager, ...args], { windowsHide: true });
  await run('install', file, connection);
  const installed = await readFile(file, 'utf8');
  const { hooks } = JSON.parse(installed);
  assert.equal(Object.keys(hooks).length, 8);
  const plainHooks = createHookConfig(connection).hooks;
  for (const [event, groups] of Object.entries(hooks)) {
    assert.equal(groups.length, 1);
    assert.equal(groups[0].hooks.length, 1);
    const [entry] = groups[0].hooks;
    assert.ok(entry.command.startsWith(plainHooks[event][0].hooks[0].command + ' # Amatta/'));
    assert.ok(entry.command.includes("작업자의 ''연결'’ 파일.json"));
    assert.equal(entry.timeout, 2);
  }
  await run('install', file, connection);
  assert.equal(await readFile(file, 'utf8'), installed);
  await run('uninstall', file);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  await run('uninstall', file);
  assert.deepEqual(await readdir(dirname(file)), ['.amatta-backups']);
  const directory = join(dirname(file), '.amatta-backups');
  const backup = (await readdir(directory)).find(name => name.endsWith('.bak'));
  assert.match(backup, /\.bak$/u);
  assert.equal(await readFile(join(directory, backup), 'utf8'), installed);
});

test('기존 설정의 바이트 백업과 원복, 연결 파일 변경과 수동 등록 소유권을 보존한다', async t => {
  const { file, connection } = await fixture(t);
  const manual = createHookConfig(connection).hooks.SessionEnd[0];
  const value = { $schema: '기존', hooks: { Stop: [group(existing)], SessionEnd: [manual], Interrupt: [] } };
  const bytes = Buffer.from('\uFEFF' + JSON.stringify(value, null, '\t').replaceAll('\n', '\r\n'));
  await writeFile(file, bytes);
  const { backup } = await manageHooks('install', file, connection);
  assert.deepEqual(await readFile(backup), bytes);
  const read = async () => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/u, ''));
  assert.deepEqual((await read()).hooks.SessionEnd, [manual]);
  const updatedConnection = join(dirname(file), '재배치.json');
  const result = await manageHooks('install', file, updatedConnection);
  assert.equal(result.changed, true);
  const updated = await read();
  assert.equal(updated.hooks.Stop.length, 2);
  assert.match(updated.hooks.Stop[1].hooks[0].command, /재배치\.json/u);
  assert.deepEqual(updated.hooks.SessionEnd[0], manual);
  await manageHooks('uninstall', file);
  assert.deepEqual(await readFile(file), bytes);
});

test('설치한 PowerShell 명령이 한글·공백·따옴표 경로에서 합성 Stop을 전달한다', { skip: process.platform !== 'win32' }, async t => {
  const { file, connection } = await fixture(t);
  const records = [];
  const collector = await startCollector(connection, { evidence: 'synthetic', writeRecord: record => records.push(record) });
  t.after(() => collector.close());
  await manageHooks('install', file, connection);
  const config = JSON.parse(await readFile(file, 'utf8'));
  const command = config.hooks.Stop[0].hooks[0].command;
  const pending = execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 8000 });
  pending.child.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 'phase4-managed', turn_id: 'turn-1' }));
  const { stdout, stderr } = await pending;
  assert.equal(stdout + stderr, '');
  assert.equal(records.length, 1);
  assert.equal(records[0].kind, 'stop-signal');
});

test('설치 후 보탠 Hook·직접 고친 관리 항목·삭제한 기존 그룹을 해제 시 보존한다', async t => {
  const { file, connection } = await fixture(t);
  await writeFile(file, JSON.stringify({ hooks: { Stop: [group(existing)] } }));
  await manageHooks('install', file, connection);
  const modified = JSON.parse(await readFile(file, 'utf8'));
  delete modified.hooks.Stop;
  modified.hooks.SessionStart[0].hooks.unshift(existing);
  modified.hooks.PermissionRequest[0].hooks[0].timeout = 3;
  modified.extension = { version: 2 };
  await writeFile(file, JSON.stringify(modified));
  const { backup, edited } = await manageHooks('uninstall', file);
  assert.equal(edited, 1);
  assert.deepEqual(JSON.parse(await readFile(backup, 'utf8')), modified);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(saved, { hooks: {
    SessionStart: [group(existing)], PermissionRequest: modified.hooks.PermissionRequest,
  }, extension: { version: 2 } });
});

test('손상된 JSON과 알 수 없는 그룹은 보존하고 잠금 충돌 후 재시도할 수 있다', async t => {
  const { file, connection } = await fixture(t);
  for (const source of ['{', '{"hooks":{"Stop":null}}', '{"hooks":{"Stop":[{}]}}']) {
    await writeFile(file, source);
    await assert.rejects(manageHooks('install', file, connection));
    assert.equal(await readFile(file, 'utf8'), source);
    assert.deepEqual(await readdir(dirname(file)), ['hooks.json']);
  }
  await writeFile(file, '{}');
  const simultaneous = await Promise.allSettled([
    manageHooks('install', file, connection), manageHooks('install', file, connection),
  ]);
  assert.ok(simultaneous.some(result => result.status === 'fulfilled'));
  for (const result of simultaneous.filter(result => result.status === 'rejected')) assert.match(result.reason.message, /잠금/u);
  assert.equal((await manageHooks('install', file, connection)).changed, false);
  await unlink(file);
  await manageHooks('install', file, connection);
  await manageHooks('uninstall', file);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('설정·설치 기록·원본 백업이 하드 링크이면 설치와 해제가 파일 관계를 보존한다', async t => {
  const { file, connection } = await fixture(t);
  const original = Buffer.from(JSON.stringify({ hooks: { Stop: [group(existing)] } }));
  await writeFile(file, original);
  const { backup } = await manageHooks('install', file, connection);
  const sidecar = file + '.amatta-install.json';
  const installed = await readFile(file);
  for (const path of [file, sidecar, backup, join(dirname(backup), '.gitignore')]) {
    const shared = join(dirname(file), '공유 파일');
    await link(path, shared);
    const before = await readFile(shared);
    for (const action of ['install', 'uninstall']) {
      await assert.rejects(manageHooks(action, file, connection), /링크/u);
      assert.equal((await lstat(path)).nlink, 2);
      assert.deepEqual(await readFile(shared), before);
      assert.deepEqual(await readFile(file), installed);
    }
    await unlink(shared);
  }
  await manageHooks('uninstall', file);
  assert.deepEqual(await readFile(file), original);
});

test('대상이 없더라도 링크인 hooks.json은 교체하지 않는다', async t => {
  const { file, connection } = await fixture(t);
  const target = join(dirname(file), '개인 설정.json');
  try { await symlink(target, file, 'file'); }
  catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    // A junction also reports a symbolic link through lstat and requires no special privileges.
    await mkdir(target);
    try { await symlink(target, file, 'junction'); }
    catch (junctionError) {
      if (junctionError.code !== 'EPERM') throw junctionError;
      t.skip('이 환경에서는 파일 심볼릭 링크와 디렉터리 정션을 만들 수 없습니다.');
      return;
    }
    await rmdir(target);
    t.diagnostic('Windows 파일 심볼릭 링크 생성 권한이 없어 대상이 없는 디렉터리 정션으로 확인했습니다.');
  }
  assert.ok((await lstat(file)).isSymbolicLink());
  for (const action of ['install', 'uninstall']) {
    await assert.rejects(manageHooks(action, file, connection), /링크/u);
    assert.equal(await readlink(file), target);
    assert.deepEqual(await readdir(dirname(file)), ['hooks.json']);
  }
});

test('신규 백업은 전용 폴더의 Git 제외 규칙을 적용하고 기존 규칙을 보존한다', async t => {
  const { file, connection } = await fixture(t);
  const project = dirname(dirname(file));
  const directory = join(dirname(file), '.amatta-backups');
  const ignore = join(directory, '.gitignore');
  const source = '{"hooks":{}}';
  await execute('git', ['init', '--quiet', project], { windowsHide: true });
  await writeFile(file, source);
  await mkdir(directory);
  await writeFile(ignore, '*.tmp\n');
  await assert.rejects(manageHooks('install', file, connection), /\.gitignore/u);
  assert.equal(await readFile(ignore, 'utf8'), '*.tmp\n');
  assert.equal(await readFile(file, 'utf8'), source);
  assert.deepEqual(await readdir(directory), ['.gitignore']);
  await unlink(ignore);
  const { backup } = await manageHooks('install', file, connection);
  assert.equal(dirname(backup), directory);
  const checked = await execute('git', ['check-ignore', '-v', '--', '.codex/.amatta-backups/' + basename(backup)],
    { cwd: project, windowsHide: true });
  assert.ok(checked.stdout.startsWith('.codex/.amatta-backups/.gitignore:1:*\t'));
  assert.deepEqual(await readFile(backup, 'utf8'), source);
});

test('v1 설치는 기존 위치의 원본을 복원하고 새 백업을 Git 제외 폴더에 남긴다', async t => {
  const { file, connection } = await fixture(t);
  const original = Buffer.from('\uFEFF{"hooks":{}}\r\n');
  await writeFile(file, original);
  const { backup } = await manageHooks('install', file, connection);
  const sidecar = file + '.amatta-install.json';
  const info = JSON.parse(await readFile(sidecar, 'utf8'));
  assert.equal(info.version, 2);
  const legacy = file + '.amatta-' + info.id + '.bak';
  await rename(backup, legacy);
  await unlink(join(dirname(backup), '.gitignore'));
  await rmdir(dirname(backup));
  await writeFile(sidecar, JSON.stringify({ ...info, version: 1 }));
  const uninstalled = await manageHooks('uninstall', file);
  assert.equal(dirname(uninstalled.backup), dirname(backup));
  assert.deepEqual(await readFile(legacy), original);
  assert.deepEqual(await readFile(file), original);
  await assert.rejects(readFile(sidecar), { code: 'ENOENT' });
});

test('설정 폴더와 백업 폴더가 외부 디렉터리에 연결되면 그 대상에 기록하지 않는다', async t => {
  const { file, connection } = await fixture(t);
  const configDirectory = dirname(file);
  const backupDirectory = join(configDirectory, '.amatta-backups');
  const external = join(dirname(configDirectory), '공유 설정');
  await mkdir(external);
  const original = '{"hooks":{}}';
  await writeFile(file, original);
  try { await symlink(external, backupDirectory, 'junction'); }
  catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    t.skip('이 환경에서는 디렉터리 정션을 만들 수 없습니다.');
    return;
  }
  await assert.rejects(manageHooks('install', file, connection), /링크/u);
  assert.equal(await readFile(file, 'utf8'), original);
  assert.deepEqual(await readdir(external), []);
  await rename(configDirectory, join(dirname(configDirectory), '원래 폴더'));
  await symlink(external, configDirectory, 'junction');
  for (const action of ['install', 'uninstall']) {
    await assert.rejects(manageHooks(action, file, connection), /링크/u);
    assert.deepEqual(await readdir(external), []);
  }
});
