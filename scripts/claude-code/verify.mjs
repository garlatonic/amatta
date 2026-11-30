import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startCollector } from '../../src/main/collector.mjs';
import { readDesktopState, readSessionDetail } from '../../src/main/desktop-state.mjs';

const run = promisify(execFile);
const directory = await mkdtemp(join(tmpdir(), 'Amatta mixed hooks '));
const connection = join(directory, 'connection.json');
const sharedPath = 'C:/Amatta/같은 프로젝트';
const privateText = '합성 검증용 비공개 본문';
let collector;
let reader;

async function send(tool, event, fields = {}) {
  const script = fileURLToPath(new URL('../' + tool + '/forward-hook.mjs', import.meta.url));
  const child = run(process.execPath, [script, connection], { timeout: 4500, windowsHide: true });
  child.child.stdin.end(JSON.stringify({ hook_event_name: event, session_id: 'shared', cwd: sharedPath,
    ...fields, prompt: privateText, last_assistant_message: privateText, tool_input: { command: privateText } }));
  const { stdout, stderr } = await child;
  assert.equal(stdout + stderr, '');
}

try {
  collector = await startCollector(connection, { evidence: 'synthetic' });
  const { port, token } = JSON.parse(await readFile(connection, 'utf8'));
  const stream = await fetch('http://127.0.0.1:' + port + '/notification-events', {
    headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000),
  });
  assert.equal(stream.status, 200);
  reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  await send('codex', 'UserPromptSubmit', { turn_id: 'first' });
  await send('claude-code', 'UserPromptSubmit', { prompt_id: 'first' });
  await send('codex', 'PermissionRequest', { turn_id: 'first' });
  await send('claude-code', 'PermissionRequest', { prompt_id: 'first' });
  await send('claude-code', 'Elicitation', { prompt_id: 'first', message: privateText });
  await send('claude-code', 'SessionEnd');
  await send('claude-code', 'SessionStart', { session_id: 'elsewhere', cwd: 'C:/Amatta/Other', source: 'startup' });
  await send('codex', 'Stop', { turn_id: 'first' });

  let lines = '';
  while (lines.split('\n').length <= 4) {
    const chunk = await reader.read();
    assert.ok(!chunk.done, '예상한 현재 세션 알림을 모두 받기 전에 스트림이 종료됐습니다.');
    lines += chunk.value;
  }
  assert.ok(!lines.includes(privateText));
  const notices = lines.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(notices.map(n => [n.toolId, n.displayName, n.kind]), [
    ['codex', 'Codex CLI', 'approval-signal'], ['claude-code', 'Claude Code', 'approval-signal'],
    ['claude-code', 'Claude Code', 'input-signal'], ['codex', 'Codex CLI', 'stop-signal'],
  ]);
  const state = await readDesktopState(connection);
  assert.equal(state.connection, 'connected');
  assert.equal(state.sessions.length, 3);
  assert.ok(state.sessions.some(s => s.nativeSessionId === 'elsewhere' && s.projectPath === 'C:/Amatta/Other'));
  for (const toolId of ['codex', 'claude-code']) {
    const identity = { toolId, nativeSessionId: 'shared', sessionNamespace: 'hook' };
    const detail = await readSessionDetail(connection, identity, state.runId);
    assert.equal(detail.projectPath, sharedPath);
    assert.ok(!JSON.stringify(detail).includes(privateText));
    assert.equal(detail.lastObservation.kind, toolId === 'codex' ? 'stop-signal' : 'session-end');
    assert.deepEqual(detail.requests.map(r => [r.type, r.waiting, r.resolution]), toolId === 'codex'
      ? [['approval', 'unknown', 'unknown']] : [['approval', 'unknown', 'unknown'], ['input', 'unknown', 'unknown']]);
  }
  console.log('합성 혼합 검증 통과 · Windows 경로 2개, 세션 3개, 실제 전달기 2종, 수집기·대시보드 조회 및 알림 4건');
} finally {
  try { await reader?.cancel(); } finally {
    try { await collector?.close(); } finally { await rmdir(directory); }
  }
}
