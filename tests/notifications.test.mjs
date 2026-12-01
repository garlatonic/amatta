import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNotificationPolicy } from '../src/domain/notification-policy.mjs';
import { startCollector } from '../src/main/collector.mjs';
import { watchNotificationEvents } from '../src/main/desktop-state.mjs';

const enabled = { stop: true, approval: true, input: true, paused: false, details: false };
const example = {
  runId: 'run-1', sequence: 1, evidence: 'live', kind: 'approval-signal',
  toolId: 'codex', displayName: 'Codex CLI', sessionNamespace: 'hook', nativeSessionId: 'session-A',
  projectName: 'Orchard', nativeTurnId: 'turn-1', toolName: 'Bash',
};

test('알림을 정지하거나 유형을 꺼 둔 동안 수신한 관측은 나중에 다시 알리지 않는다', () => {
  const decide = createNotificationPolicy();
  assert.equal(decide(example, { ...enabled, paused: true }), null);
  assert.equal(decide(example, enabled), null);
  const next = { ...example, sequence: 2, kind: 'stop-signal' };
  assert.equal(decide(next, { ...enabled, stop: false }), null);
  assert.equal(decide(next, enabled), null);
  const stop = decide({ ...next, sequence: 3 }, enabled);
  assert.equal(stop.title, 'Amatta');
  assert.equal(stop.body, 'Orchard · 응답 종료 신호');
  assert.deepEqual(stop.identity, { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'session-A' });
  assert.equal(decide({ ...example, kind: 'approval-request', sequence: 4, waiting: 'unknown' }, enabled), null);
  assert.equal(decide({ ...example, kind: 'input-request', sequence: 5, nativeRequestId: 'R', waiting: 'no' }, enabled), null);
  const input = { ...example, kind: 'input-request', sequence: 6, nativeRequestId: 'R2', waiting: 'confirmed' };
  assert.equal(decide(input, { ...enabled, input: false }), null);
  const notice = decide({ ...input, sequence: 7 }, { ...enabled, details: true });
  assert.equal(notice.body, 'Orchard · 입력 대기 · 도구 Bash · 턴 turn-1');
  assert.equal(decide({ ...example, sequence: 8 }, { ...enabled, approval: false }), null);
  assert.equal(decide({ ...example, sequence: 9 }, enabled).body, 'Orchard · 승인 요청');
});

test('프로젝트 이름이 없는 배너는 CLI 이름을 쓰고 긴 표시명과 줄바꿈을 정리한다', () => {
  const decide = createNotificationPolicy();
  const first = decide({ ...example, projectName: null, displayName: 'Codex\nCLI', kind: 'input-signal' }, enabled);
  assert.equal(first.body, 'Codex CLI · 입력 요청');
  const long = decide({ ...example, sequence: 2, projectName: '나'.repeat(40), toolName: 'Read\u2028File' },
    { ...enabled, details: true });
  assert.equal(long.body, '나'.repeat(31) + '… · 승인 요청 · 도구 Read File · 턴 turn-1');
});

test('같은 원천 승인 요청의 대기 확인은 알림을 반복하지 않고 다른 요청 및 세션은 독립적이다', () => {
  const decide = createNotificationPolicy();
  const signal = { ...example, nativeRequestId: 'request-1' };
  assert.equal(decide(signal, enabled).type, 'approval');
  const confirmation = { ...signal, kind: 'approval-request', waiting: 'confirmed' };
  assert.equal(decide({ ...confirmation, sequence: 2 }, enabled), null);
  for (const [index, scope] of [
    { nativeRequestId: 'request-2' }, { nativeSessionId: 'session-B' },
    { nativeTurnId: 'turn-2' }, { sessionNamespace: 'another-source' }, { toolId: 'different-tool' },
  ].entries()) {
    assert.equal(decide({ ...confirmation, ...scope, sequence: index + 3 }, enabled).type, 'approval');
  }
});

test('알림 중복 기록의 보관 경계를 지난 요청은 재알림하지 않고 새 요청은 알린다', () => {
  const decide = createNotificationPolicy();
  for (let sequence = 1; sequence <= 1025; sequence++) {
    assert.ok(decide({ ...example, sequence, nativeRequestId: 'R' + sequence, requestSequence: sequence }, enabled));
  }
  const confirm = { ...example, kind: 'approval-request', waiting: 'confirmed' };
  assert.equal(decide({ ...confirm, nativeRequestId: 'R1', sequence: 1026, requestSequence: 1 }, enabled), null);
  assert.equal(decide({ ...confirm, nativeRequestId: 'R1', sequence: 1027 }, enabled), null);
  assert.ok(decide({ ...confirm, nativeRequestId: 'new', sequence: 1028, requestSequence: 1028 }, enabled));
  assert.ok(decide({ ...example, runId: 'next-run', nativeRequestId: 'R1', sequence: 1 }, enabled));
});

test('구버전 수집기와 연결하면 알림 미지원 상태를 반환한다', { timeout: 5000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta old collector '));
  const file = join(directory, 'connection.json');
  const token = 'c'.repeat(64);
  const server = createServer((request, response) => {
    const oldEndpoint = request.url === '/notification-events' && request.headers.authorization === 'Bearer ' + token;
    response.writeHead(oldEndpoint ? 404 : 401).end();
  });
  let stop;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await writeFile(file, JSON.stringify({ port: server.address().port, token }));
    const firstStatus = Promise.withResolvers();
    stop = watchNotificationEvents(file, () => assert.fail('구버전 수집기에서 알림을 수신했습니다.'), firstStatus.resolve);
    assert.equal(await firstStatus.promise, 'unsupported');
  } finally {
    stop?.();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test('인증된 실시간 구독은 새 부모 신호만 전달하며 수집기 재시작 후 새 순번을 사용한다', { timeout: 15000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'Amatta notice '));
  const file = join(directory, 'connection.json');
  let server;
  let stopWatching;
  try {
    server = await startCollector(file, { evidence: 'synthetic' });
    let connection = JSON.parse(await readFile(file, 'utf8'));
    assert.equal((await fetch('http://127.0.0.1:' + connection.port + '/notification-events')).status, 401);
    let time = 0;
    async function send(kind, turn, extra = {}, { session = 'session-A', deliveryId = randomUUID() } = {}) {
      const response = await fetch('http://127.0.0.1:' + connection.port + '/events', {
        method: 'POST', headers: { authorization: 'Bearer ' + connection.token, 'content-type': 'application/json' },
        body: JSON.stringify({
          toolId: 'codex', channel: 'hook', deliveryId, forwardedAt: new Date(++time * 1000).toISOString(),
          payload: { session_id: session, hook_event_name: kind, turn_id: turn, cwd: 'C:\\private\\Orchard', ...extra },
        }),
      });
      assert.equal(response.status, 204);
    }
    await send('UserPromptSubmit', 'T1');
    await send('Stop', 'T1');
    let connected = Promise.withResolvers();
    const disconnected = Promise.withResolvers();
    let barrier = Promise.withResolvers();
    const events = [];
    const notifications = [];
    const decide = createNotificationPolicy();
    stopWatching = watchNotificationEvents(file, event => {
      events.push(event);
      notifications.push(decide(event, enabled));
      if (event.nativeSessionId === 'barrier') barrier.resolve();
    }, status => {
      if (status === 'connected') connected.resolve();
      if (status === 'unavailable') disconnected.resolve();
    });
    await connected.promise;
    await send('UserPromptSubmit', 'T2');
    const retry = { deliveryId: randomUUID() };
    const command = { tool_name: 'Bash', tool_input: { command: 'SAMPLE_PRIVATE_COMMAND' } };
    await send('PermissionRequest', 'T2', command, retry);
    await send('PermissionRequest', 'T2', command, retry);
    await send('PermissionRequest', 'T2', command);
    await send('Stop', 'T1');
    await send('Stop', 'T2', { agent_id: 'child-agent' });
    await send('PreToolUse', 'T2', { tool_name: 'request_user_input' });
    await send('Stop', 'T2');
    await send('Stop', 'T1', {}, { session: 'barrier' });
    await barrier.promise;
    assert.deepEqual(events.map(event => event.kind), ['approval-signal', 'approval-signal', 'stop-signal', 'stop-signal']);
    assert.equal(notifications.at(-1).identity.nativeSessionId, 'barrier');
    assert.equal(notifications[0].title, 'Amatta');
    assert.equal(notifications[0].body, '합성 · Orchard · 승인 요청');
    assert.doesNotMatch(JSON.stringify(events), /SAMPLE_PRIVATE|private|last_assistant_message/u);
    await server.close();
    await disconnected.promise;
    connected = Promise.withResolvers();
    barrier = Promise.withResolvers();
    server = await startCollector(file, { evidence: 'synthetic' });
    connection = JSON.parse(await readFile(file, 'utf8'));
    await connected.promise;
    await send('Stop', 'new-turn', {}, { session: 'barrier' });
    await barrier.promise;
    assert.equal(notifications.length, 5);
    assert.equal(notifications.at(-1).sequence, 1);
    assert.notEqual(events[0].runId, events.at(-1).runId);
  } finally {
    stopWatching?.();
    await server?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
