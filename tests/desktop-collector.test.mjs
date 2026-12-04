import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createDesktopCollector } from '../src/main/desktop-collector.mjs';
import { readDesktopState } from '../src/main/desktop-state.mjs';

async function connectionFile(t) {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta collector '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'connection.json');
}

test('앱이 수집기를 하나만 시작하고 소유한 수집기만 종료한다', async t => {
  const file = await connectionFile(t);
  const first = createDesktopCollector(file);
  const second = createDesktopCollector(file);
  t.after(() => Promise.all([first.stop(), second.stop()]));
  const owners = await Promise.all([first.start(), second.start()]);
  assert.deepEqual([...owners].sort(), ['external', 'owned']);
  const owner = owners[0] === 'owned' ? first : second;
  const guest = owners[0] === 'owned' ? second : first;
  const connection = await readFile(file, 'utf8');
  assert.equal(await owner.start(), 'owned');
  await guest.stop();
  assert.equal(await readFile(file, 'utf8'), connection);
  assert.equal((await readDesktopState(file)).connection, 'connected');
  await owner.stop();
  await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('종료된 수집기의 연결 파일을 복구하고 소유자를 알 수 없는 파일은 보존한다', async t => {
  const file = await connectionFile(t);
  const pid = Number(execFileSync(process.execPath, ['-p', 'process.pid'], { windowsHide: true }));
  const stale = { pid, port: 12345, token: 'a'.repeat(64) };
  await writeFile(file, JSON.stringify(stale));
  const collector = createDesktopCollector(file);
  t.after(() => collector.stop());
  assert.equal(await collector.start(), 'owned');
  assert.notEqual(JSON.parse(await readFile(file, 'utf8')).token, stale.token);
  await collector.stop();
  const old = JSON.stringify({ port: stale.port, token: stale.token });
  await writeFile(file, old);
  assert.equal(await collector.start(), 'external');
  await collector.stop();
  assert.equal(await readFile(file, 'utf8'), old);
});
