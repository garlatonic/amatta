import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHookConfig } from '../scripts/claude-code/hook-config.mjs';
import { manageHooks } from '../scripts/claude-code/manage-hooks.mjs';

const execute = promisify(execFile);
const manager = fileURLToPath(new URL('../scripts/claude-code/manage-hooks.mjs', import.meta.url));

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta Claude 실행 '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, '.claude', 'settings.local.json');
  await mkdir(dirname(file));
  return { file, connection: join(directory, "개인 연결 & '자료' $.json") };
}

test('Claude 프로젝트 로컬 설정을 병합하고 동일 설치의 소유 항목만 원복한다', async t => {
  const { file, connection } = await fixture(t);
  const manual = createHookConfig(connection).hooks.SessionEnd[0];
  const existing = { env: { EXAMPLE: '사용자 값' }, permissions: { ask: ['Bash'] },
    hooks: { SessionEnd: [manual], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-tool' }] }] } };
  const original = Buffer.from('\uFEFF' + JSON.stringify(existing, null, '\t').replaceAll('\n', '\r\n'));
  await writeFile(file, original);
  const run = (...args) => execute(process.execPath, [manager, ...args], { windowsHide: true, timeout: 8000 });
  await run('install', file, connection);
  const installed = await readFile(file);
  await run('install', file, connection);
  assert.deepEqual(await readFile(file), installed);
  const settings = JSON.parse(new TextDecoder().decode(installed));
  assert.deepEqual(settings.permissions, existing.permissions);
  assert.deepEqual(settings.hooks.SessionEnd, [manual]);
  assert.deepEqual(settings.hooks.PreToolUse[0], existing.hooks.PreToolUse[0]);
  assert.equal(settings.hooks.Stop[0].hooks[0].command, process.execPath);
  assert.equal(settings.hooks.PreToolUse.at(-1).hooks[0].onFailure, 'continue');
  await run('uninstall', file);
  assert.deepEqual(await readFile(file), original);

  await manageHooks('install', file, connection);
  const nextFile = connection + '-new';
  await manageHooks('install', file, nextFile);
  const edited = JSON.parse(new TextDecoder().decode(await readFile(file)));
  const [handler] = edited.hooks.Stop[0].hooks;
  assert.equal(handler.args[1], nextFile);
  handler.args[1] = '사용자가 바꾼 연결';
  edited.hooks.UserPromptSubmit[0].hooks[0].onFailure = 'block';
  edited.permissions.ask.push('Write');
  await writeFile(file, JSON.stringify(edited));
  const removed = await manageHooks('uninstall', file);
  assert.equal(removed.edited, 2);
  const restored = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(restored, { ...existing, permissions: edited.permissions, hooks: {
    ...existing.hooks, Stop: edited.hooks.Stop, UserPromptSubmit: edited.hooks.UserPromptSubmit,
  } });
});

test('Claude exec 형식 명령은 합성 Hook에서 허용한 필드만 전송하고 수집기 응답·장애를 CLI에 내보내지 않는다', async t => {
  const { file, connection } = await fixture(t);
  const received = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received.push({ path: req.url, authorization: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks)) });
    res.end('관찰 응답');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { if (server.listening) server.close(); });
  const token = '1'.repeat(64);
  await writeFile(connection, JSON.stringify({ port: server.address().port, token }));
  await manageHooks('install', file, connection);
  const settings = JSON.parse(await readFile(file, 'utf8'));
  const [handler] = settings.hooks.PermissionRequest[0].hooks;
  const payload = { hook_event_name: 'PermissionRequest', session_id: 'claude-session', prompt_id: 'prompt-1',
    tool_name: 'Bash', tool_input: { command: '개인 명령' }, transcript_path: '비공개 경로', prompt: '대화' };
  async function invoke() {
    const pending = execute(handler.command, handler.args, { windowsHide: true, timeout: 3500 });
    pending.child.stdin.end(JSON.stringify(payload));
    const { stdout, stderr } = await pending;
    assert.equal(stdout + stderr, '');
  }
  await invoke();
  assert.equal(received.length, 1);
  assert.equal(received[0].path, '/events');
  assert.equal(received[0].authorization, 'Bearer ' + token);
  const { body } = received[0];
  assert.equal(body.toolId, 'claude-code');
  assert.equal(body.channel, 'hook');
  assert.deepEqual(body.payload, { hook_event_name: 'PermissionRequest', session_id: 'claude-session',
    prompt_id: 'prompt-1', tool_name: 'Bash' });
  await new Promise(resolve => server.close(resolve));
  await invoke();
});
