import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const collector = fileURLToPath(new URL('../../src/main/collector.mjs', import.meta.url));
const forwarder = fileURLToPath(new URL('./forward-hook.mjs', import.meta.url));
const fixture = new URL('../../tests/fixtures/synthetic-hooks.jsonl', import.meta.url);
const runFile = promisify(execFile);
const desktopToolCalls = 31;

async function forward(connection, input) {
  const execution = runFile(process.execPath, [forwarder, connection], { timeout: 2000 });
  execution.child.stdin.end(input);
  const { stdout, stderr } = await execution;
  assert.equal(stdout, '');
  assert.equal(stderr, '');
}

const kinds = {
  SessionStart: 'session-start', UserPromptSubmit: 'prompt-submit',
  PreToolUse: 'tool-start', PermissionRequest: 'approval-signal', PostToolUse: 'tool-finish',
  Stop: 'stop-signal', Interrupt: 'interrupt', SessionEnd: 'session-end',
};

async function checkState(connection, inputs) {
  const { port, token } = JSON.parse(await readFile(connection, 'utf8'));
  const base = `http://127.0.0.1:${port}`;
  const headers = { authorization: 'Bearer ' + token };
  async function snapshot(desktop = false) {
    const response = await fetch(base + (desktop ? '/desktop-state' : '/state'), { headers, signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200);
    const json = await response.text();
    assert.doesNotMatch(json, /SAMPLE_PRIVATE/);
    if (!desktop) assert.doesNotMatch(json, /예제 작업|projectPath|recentActivity/);
    assert.ok(!json.includes(token));
    const state = JSON.parse(json);
    assert.equal(state.evidence, 'synthetic');
    const adapter = state.capabilities.find(item => item.toolId === 'codex' && item.channel === 'hook');
    assert.ok(adapter);
    assert.equal(adapter.displayName, desktop ? 'Codex CLI' : undefined);
    assert.equal(adapter.toolId, 'codex');
    assert.equal(adapter.channel, 'hook');
    assert.equal(adapter.features.stopSignal.status, '지원');
    assert.equal(adapter.features.approvalWait.status, '미지원');
    assert.equal(adapter.features.requestResolution.status, '미지원');
    return state.sessions;
  }
  const post = (envelope) => fetch(base + '/events', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(envelope), signal: AbortSignal.timeout(3000),
  });

  for (const route of ['/state', '/desktop-state']) {
    const unauthorized = await fetch(base + route, { signal: AbortSignal.timeout(3000) });
    assert.equal(unauthorized.status, 401);
  }
  assert.deepEqual(await snapshot(), []);
  for (const input of inputs) await forward(connection, input);
  await forward(connection, '{');
  await forward(connection, '{"hook_event_name":"Stop"}');

  const sessions = await snapshot();
  assert.equal(sessions.length, 3);
  const sessionA = sessions.find(session => session.nativeSessionId === 'sample-a');
  assert.equal(sessionA.currentTurnId, 'turn-a');
  assert.equal(sessionA.execution, 'unknown');
  assert.equal(sessionA.lastObservation.kind, 'stop-signal');
  assert.equal(sessionA.statusText, '응답 종료 신호 · 현재 진행 여부 미확인');
  assert.equal(sessionA.requests.length, 1);
  assert.equal(sessionA.requests[0].waiting, 'unknown');
  assert.equal(sessionA.requests[0].resolution, 'unknown');
  assert.equal(sessions.find(session => session.nativeSessionId === 'sample-c').execution, 'ended');
  const originalPath = JSON.parse(inputs[0]).cwd;
  const [desktopA, desktopB] = await snapshot(true);
  assert.equal(desktopA.projectPath, originalPath);
  assert.equal(desktopB.projectPath, originalPath);
  assert.notEqual(desktopA.nativeSessionId, desktopB.nativeSessionId);
  assert.deepEqual(desktopA.recentActivity.map(item => item.kind), [
    'stop-signal', 'tool-finish', 'approval-signal', 'tool-start', 'prompt-submit', 'session-start',
  ]);

  const newPath = originalPath + '\\다음 폴더';
  await forward(connection, JSON.stringify({
    hook_event_name: 'UserPromptSubmit', session_id: 'sample-a', turn_id: 'next-turn', cwd: newPath,
  }));
  const approval = {
    toolId: 'codex', channel: 'hook',
    payload: { hook_event_name: 'PermissionRequest', session_id: 'sample-a', turn_id: 'turn-a', tool_name: 'Bash', cwd: originalPath },
  };
  assert.equal((await post({
    toolId: 'codex', channel: 'hook',
    payload: { hook_event_name: 'SessionEnd', session_id: 'sample-a', agent_id: {} },
  })).status, 422);
  assert.equal((await post({ ...approval, deliveryId: 'invalid-delivery-id' })).status, 422);
  assert.equal((await post({ ...approval, forwardedAt: '2010-02-31T00:00:00.000Z' })).status, 422);
  const delivery = { ...approval, deliveryId: randomUUID() };
  const replays = await Promise.all([post(delivery), post(delivery)]);
  assert.ok(replays.every(response => response.status === 204));
  // A sender using the phase 0 envelope still produces an independent observation.
  assert.equal((await post(approval)).status, 204);
  assert.equal((await post({
    toolId: 'codex', channel: 'hook', deliveryId: randomUUID(), forwardedAt: '2010-01-01T00:00:00.000Z',
    payload: { hook_event_name: 'UserPromptSubmit', session_id: 'sample-a', turn_id: 'late-turn' },
  })).status, 204);
  const latest = (await snapshot()).find(session => session.nativeSessionId === 'sample-a');
  assert.equal(latest.currentTurnId, 'next-turn');
  assert.equal(latest.execution, 'working');
  assert.equal(latest.requests.length, 3);
  assert.ok(latest.requests.every(request => request.waiting === 'unknown' && request.resolution === 'unknown'));
  const [afterA, afterB] = await snapshot(true);
  assert.equal(afterA.projectPath, newPath);
  assert.equal(afterB.projectPath, originalPath);
  assert.equal(afterA.recentActivity.length, desktopA.recentActivity.length + 4);
  assert.ok(afterA.recentActivity.every(item => item.nativeSessionId === afterA.nativeSessionId));
  assert.ok(afterA.recentActivity.slice(0, 3).every(item => item.disposition === 'historical'));
  assert.equal(afterA.recentActivity[3].disposition, 'applied');
  assert.deepEqual(afterB.recentActivity, desktopB.recentActivity);

  for (let call = 1; call <= desktopToolCalls; call++) {
    const response = await post({
      toolId: 'codex', channel: 'hook', payload: {
        hook_event_name: 'PreToolUse', session_id: 'sample-a', turn_id: 'next-turn',
        tool_name: 'Bash', tool_use_id: 'desktop-' + call,
      },
    });
    assert.equal(response.status, 204);
  }
  const [busyA, quietB] = await snapshot(true);
  assert.deepEqual(busyA.recentActivity.map(event => event.toolUseId),
    Array.from({ length: 30 }, (_, i) => 'desktop-' + (desktopToolCalls - i)));
  assert.deepEqual(quietB.recentActivity, desktopB.recentActivity);
}

async function collect(connection, staleConnection, inputs) {
  const server = spawn(process.execPath, [collector, connection, 'synthetic'], {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const closed = once(server, 'close');
  const output = text(server.stdout);
  try {
    const [ready] = await once(server.stderr, 'data', { signal: AbortSignal.timeout(5000) });
    assert.match(ready.toString(), /collector ready/);
    await copyFile(connection, staleConnection);
    await checkState(connection, inputs);
  } finally {
    server.kill();
    await closed;
  }
  return output;
}

async function verify() {
  const inputs = (await readFile(fixture, 'utf8')).trim().split(/\r?\n/);
  const directory = await mkdtemp(join(tmpdir(), 'Amatta 합성 검증 '));
  const connection = join(directory, 'connection.json');
  const staleConnection = join(directory, 'stale.json');
  let raw;
  try {
    raw = await collect(connection, staleConnection, inputs);
    const start = performance.now();
    await forward(staleConnection, inputs[0]);
    console.log(`수집기 종료 후 전달기 종료 코드 0, 출력 없음 (${Math.round(performance.now() - start)}ms)`);
  } finally {
    await rm(connection, { force: true });
    await rm(staleConnection, { force: true });
    await rmdir(directory);
  }

  assert.doesNotMatch(raw, /SAMPLE_PRIVATE|예제 작업/);
  const records = raw.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const fixtureRecords = records.slice(0, inputs.length);
  const [nextTurn, firstReceipt, replay, legacy, latePrompt] = records.slice(inputs.length);
  assert.equal(records.length, inputs.length + 5 + desktopToolCalls);
  assert.equal(nextTurn.state.disposition, 'applied');
  assert.equal(firstReceipt.state.disposition, 'historical');
  assert.equal(replay.state.disposition, 'duplicate');
  assert.equal(firstReceipt.deliveryId, replay.deliveryId);
  assert.equal(legacy.deliveryId, undefined);
  assert.equal(legacy.state.disposition, 'historical');
  assert.equal(latePrompt.state.disposition, 'historical');
  for (const receipt of [firstReceipt, replay, legacy, latePrompt]) {
    assert.deepEqual(receipt.state.session.lastObservation, nextTurn.state.session.lastObservation);
  }
  const allowedFields = new Set([
    'evidence', 'receivedAt', 'toolId', 'channel', 'adapterVersion', 'nativeSessionId', 'sourceEvent', 'kind',
    'projectRef', 'startSource', 'nativeTurnId', 'toolName', 'toolUseId', 'stopHookActive',
    'deliveryId', 'forwardedAt', 'state',
  ]);
  assert.equal(new Set(fixtureRecords.map(record => record.deliveryId)).size, inputs.length);
  for (const [index, record] of fixtureRecords.entries()) {
    const source = JSON.parse(inputs[index]);
    assert.equal(record.evidence, 'synthetic');
    assert.equal(record.toolId, 'codex');
    assert.equal(record.channel, 'hook');
    assert.equal(record.adapterVersion, '0.1.0');
    assert.equal(record.sourceEvent, source.hook_event_name);
    assert.equal(record.kind, kinds[source.hook_event_name]);
    if (record.kind === 'approval-signal') {
      assert.equal(record.state.session.statusText, '승인 요청 발생 · 현재 대기 여부와 해소 여부 미확인');
    }
    assert.equal(record.nativeSessionId, source.session_id);
    assert.equal(record.nativeTurnId, source.turn_id);
    assert.equal(record.toolName, source.tool_name);
    assert.equal(record.toolUseId, source.tool_use_id);
    assert.equal(record.stopHookActive, source.stop_hook_active);
    assert.equal(typeof record.deliveryId, 'string');
    assert.ok(Number.isFinite(Date.parse(record.forwardedAt)));
    assert.equal(record.state.session.nativeSessionId, record.nativeSessionId);
    assert.ok(!Object.hasOwn(record.state.session, 'turns'));
    assert.ok(!Object.hasOwn(record.state.session, 'requests'));
    assert.ok(Number.isFinite(Date.parse(record.receivedAt)));
    assert.ok(Object.keys(record).every(key => allowedFields.has(key)));
  }
  const [first, sameDirectory, differentDirectory] = records;
  assert.ok(first.projectRef && differentDirectory.projectRef);
  assert.equal(first.projectRef, sameDirectory.projectRef);
  assert.notEqual(first.projectRef, differentDirectory.projectRef);
  assert.equal(new Set(records.map(record => record.nativeSessionId)).size, 3);
  assert.equal(new Set(records.map(record => record.kind)).size, 8);
  console.log(`합성 Hook 8종, 세션 3개, 수신 ${records.length}건 통과 (인증 상태 조회, 이전 턴, 재전송, 데스크톱 최근 활동 30건)`);
}

await verify();
