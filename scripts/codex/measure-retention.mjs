import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTick } from 'node:timers/promises';
import { adaptHook } from '../../src/adapters/codex/hook.mjs';
import { createSessionStore } from '../../src/domain/session-store.mjs';
import { startCollector } from '../../src/main/collector.mjs';

if (!global.gc) throw new Error('실행 방법: node --expose-gc scripts/codex/measure-retention.mjs');

// Feed ordinary adapter output directly into the HTTP collector's own store.
// This isolates retention from the cost of spawning 30,000 Node forwarders.
const store = createSessionStore();
const directory = await mkdtemp(join(tmpdir(), 'Amatta retention '));
const file = join(directory, 'connection.json');
const identity = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'sample-session' };
const projectPath = 'C:/Example/Amatta';
const start = Date.now() - 60000;
let observations = 0;
let notices = 0;
let collector;

function ingest(turn, hook) {
  const payload = { session_id: identity.nativeSessionId, turn_id: 'turn-' + String(turn).padStart(5, '0'),
    cwd: projectPath, hook_event_name: hook };
  if (hook === 'PermissionRequest') payload.tool_name = 'Bash';
  const timestamp = new Date(start + ++observations).toISOString();
  const event = { ...adaptHook(payload, () => 'sample-project'), evidence: 'synthetic',
    deliveryId: randomUUID(), forwardedAt: timestamp, receivedAt: timestamp };
  store.apply(event, { projectPath, onApplied(observed) {
    if (observed.kind === 'approval-signal' || observed.kind === 'stop-signal') notices++;
  } });
}

async function read(credentials, endpoint) {
  const response = await fetch('http://127.0.0.1:' + credentials.port + endpoint, {
    headers: { authorization: 'Bearer ' + credentials.token }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  return { value: JSON.parse(text), bytes: Buffer.byteLength(text) };
}

async function sample(credentials, turns) {
  const summary = await read(credentials, '/desktop-summary');
  const detail = await read(credentials, '/desktop-session?' + new URLSearchParams(identity));
  const [row] = summary.value.sessions;
  for (const field of ['turns', 'unassigned', 'requests', 'recentActivity']) {
    assert.ok(!Object.hasOwn(row, field), '목록 응답에 상세 이력이 포함됐습니다: ' + field);
  }
  const session = detail.value.session;
  assert.equal(session.currentTurnId, 'turn-' + String(turns).padStart(5, '0'));
  assert.equal(session.turns.length, 51);
  assert.equal(session.recentActivity.length, 30);
  assert.equal(session.historyTruncated, true);
  const stats = store.retentionStats();
  assert.ok(stats.requests > 0 && stats.requests <= 128 && stats.dedupKeys <= 1024);
  return { turns, ...stats, recentActivity: session.recentActivity.length,
    summaryBytes: summary.bytes, detailBytes: detail.bytes };
}

async function verifyDelayedHooks({ port, token }) {
  const endpoint = 'http://127.0.0.1:' + port;
  const headers = { authorization: 'Bearer ' + token };
  const signal = AbortSignal.timeout(5000);
  const stream = await fetch(endpoint + '/notification-events', { headers, signal });
  assert.equal(stream.status, 200);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  async function post(turnId, kind) {
    const payload = { session_id: identity.nativeSessionId, turn_id: turnId, hook_event_name: kind };
    const response = await fetch(endpoint + '/events', { method: 'POST', signal,
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ toolId: 'codex', channel: 'hook', deliveryId: randomUUID(),
        forwardedAt: new Date().toISOString(), payload }),
    });
    assert.equal(response.status, 204);
  }
  try {
    const head = store.listSessions().sessions[0].lastObservation;
    await post('turn-00001', 'Stop');
    await post('turn-00001', 'PermissionRequest');
    assert.deepEqual(store.listSessions().sessions[0].lastObservation, head);
    // A real notification on the retained turn marks the end of the ordered feed.
    await post('turn-10000', 'PermissionRequest');
    let line = '';
    while (!line.includes('\n')) {
      const chunk = await reader.read();
      assert.ok(!chunk.done, '현재 턴의 알림을 받기 전에 구독이 끊겼습니다.');
      line += chunk.value;
    }
    const first = JSON.parse(line.split('\n')[0]);
    assert.equal(first.nativeTurnId, 'turn-10000', '정리한 턴의 신호가 먼저 알림으로 전달됐습니다.');
    assert.equal(first.kind, 'approval-signal');
  } finally {
    await reader.cancel();
  }
}

try {
  collector = await startCollector(file, { evidence: 'synthetic', store });
  const credentials = JSON.parse(await readFile(file, 'utf8'));
  let previous = 0;
  const samples = [];
  for (const limit of [1000, 10000]) {
    for (let turn = previous + 1; turn <= limit; turn++) {
      for (const hook of ['UserPromptSubmit', 'PermissionRequest', 'Stop']) ingest(turn, hook);
    }
    const result = await sample(credentials, limit);
    await nextTick();
    global.gc();
    await nextTick();
    global.gc();
    result.heapMiB = Number((process.memoryUsage().heapUsed / 2 ** 20).toFixed(2));
    samples.push(result);
    previous = limit;
  }
  const [first, last] = samples;
  // Sequence numbers acquire an extra digit. The records and payloads must plateau.
  assert.equal(first.scopes, last.scopes);
  assert.equal(first.requests, last.requests);
  assert.ok(last.summaryBytes <= first.summaryBytes + 128);
  assert.ok(last.detailBytes <= first.detailBytes + 2048);
  assert.ok(last.heapMiB <= first.heapMiB + 4, '추가 9천 턴에서 GC 후 힙이 4MiB 이상 증가했습니다.');
  assert.equal(notices, 20000, '진행 중인 턴의 정상 신호를 누락했습니다.');
  await verifyDelayedHooks(credentials);
  console.log(JSON.stringify({ samples, delayedSignals: 2, firstNotificationTurn: 'turn-10000' }, null, 2));
} finally {
  try { await collector?.close(); } finally { await rmdir(directory); }
}
