import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionStore, sessionRetention } from '../src/domain/session-store.mjs';

function fixture() {
  const store = createSessionStore();
  const identity = { toolId: 'test', sessionNamespace: 'hook', nativeSessionId: 'a' };
  let now = Date.UTC(2026, 0, 1);
  let notifications = 0;
  const send = (kind, nativeTurnId, fields = {}) => {
    const stamp = new Date(++now).toISOString();
    return store.apply({
      toolId: 'test', channel: 'hook', nativeSessionId: 'a', kind, sourceEvent: kind,
      nativeTurnId, receivedAt: stamp, forwardedAt: stamp, deliveryId: String(now), ...fields,
    }, { onApplied: () => { notifications++; } });
  };
  return { store, send, identity, time: () => now, notifications: () => notifications };
}

test('천 턴과 만 턴에서 저장소·최근 이력은 같은 상한을 지키며 목록에는 이력 배열이 없다', () => {
  const { store, send, identity, time, notifications } = fixture();
  let firstPrompt;
  let firstStop;
  let firstApproval;
  let before;
  for (let i = 1; i <= 10000; i++) {
    const turn = 'turn-' + String(i).padStart(5, '0');
    const prompt = send('prompt-submit', turn);
    const approval = send('approval-signal', turn);
    const stop = send('stop-signal', turn);
    if (i === 1) {
      firstPrompt = prompt.session.lastObservation;
      firstApproval = approval.session.lastObservation;
      firstStop = stop.session.lastObservation;
    }
    if (i === 1000) before = store.retentionStats();
  }
  assert.deepEqual(store.retentionStats(), before);
  assert.equal(before.scopes, 51);
  assert.equal(before.requests, 51);
  assert.equal(before.dedupKeys, sessionRetention.dedupKeys);
  const initial = store.listSessions({ now: time() });
  const [row] = initial.sessions;
  for (const field of ['turns', 'requests', 'unassigned', 'recentActivity']) assert.equal(Object.hasOwn(row, field), false);
  assert.equal(row.historyTruncated, true);
  assert.equal(row.latestActivity.kind, 'stop-signal');
  assert.equal(initial.sessionTrackingLimited, false);
  const detail = store.sessionDetail(identity, { now: time() });
  assert.equal(detail.recentActivity.length, 30);
  assert.equal(detail.turns[0].nativeTurnId, 'turn-09950');
  assert.equal(detail.turns.at(-1).nativeTurnId, 'turn-10000');
  const called = notifications();
  for (const record of [firstPrompt, firstStop, firstApproval]) {
    assert.equal(send(record.kind, record.nativeTurnId, {
      deliveryId: record.deliveryId, forwardedAt: record.forwardedAt,
    }).disposition, 'historical');
  }
  assert.deepEqual(store.listSessions({ now: time() }), initial);
  // Even a newly forwarded, unanchored signal for a compacted turn cannot revive it.
  send('approval-signal', firstApproval.nativeTurnId);
  send('stop-signal', firstStop.nativeTurnId);
  assert.equal(notifications(), called);
  const updated = store.sessionDetail(identity, { now: time() });
  assert.deepEqual(updated.lastObservation, detail.lastObservation);
  assert.equal(updated.requestTrackingLimited, true);
  assert.equal(updated.turns.length, 51);
});

test('한 턴의 승인·중복 및 선행 해소 인덱스에 각각 상한을 적용한다', () => {
  const { store, send, identity } = fixture();
  send('prompt-submit', 'main');
  for (let i = 0; i < 1500; i++) {
    send('approval-signal', 'main');
    send('request-resolved', 'main', { nativeRequestId: 'unseen-' + i });
  }
  const stats = store.retentionStats();
  assert.equal(stats.scopes, 1);
  assert.equal(stats.requests, sessionRetention.requests);
  assert.equal(stats.dedupKeys, sessionRetention.dedupKeys);
  assert.equal(stats.resolutionMarkers, sessionRetention.resolutionMarkers);
  const detail = store.sessionDetail(identity);
  assert.equal(detail.requestTrackingLimited, true);
  assert.ok(detail.requests.every(request => request.waiting === 'unknown' && request.resolution === 'unknown'));
});

test('현재 턴의 확정 대기가 가득 차면 새 요청 때문에 기존 대기를 지우지 않는다', () => {
  const { store, send, identity, notifications } = fixture();
  send('prompt-submit', 'main');
  for (let i = 0; i < sessionRetention.requests; i++) send('input-request', 'main', { nativeRequestId: 'r' + i });
  const calls = notifications();
  assert.equal(send('approval-request', 'main', { nativeRequestId: 'extra' }).disposition, 'historical');
  assert.equal(notifications(), calls);
  const detail = store.sessionDetail(identity);
  assert.equal(detail.requestTrackingLimited, true);
  assert.equal(detail.waiting, 'confirmed');
  assert.equal(detail.attention, 'input');
  assert.equal(detail.requests.length, sessionRetention.requests);
  assert.equal(detail.requests[0].nativeRequestId, 'r0');
  assert.equal(send('request-resolved', 'main', { nativeRequestId: 'r0' }).session.waiting, 'confirmed');
});

test('과거 요청을 정리한 뒤 턴 없는 해소는 같은 ID의 현재 요청을 확정 해소하지 않는다', () => {
  const { send, store, identity } = fixture();
  for (let i = 0; i <= 51; i++) {
    send('prompt-submit', String(i));
    if (!i || i === 51) send('input-request', String(i), { nativeRequestId: 'shared' });
  }
  send('request-resolved', undefined, { nativeRequestId: 'shared' });
  let [request] = store.sessionDetail(identity).requests;
  assert.equal(request.resolution, 'unknown');
  assert.equal(request.waiting, 'unknown');
  assert.equal(store.sessionDetail(identity).requestTrackingLimited, true);
  send('request-resolved', '51', { nativeRequestId: 'shared' });
  [request] = store.sessionDetail(identity).requests;
  assert.equal(request.resolution, 'resolved');
  assert.equal(request.waiting, 'no');
});

test('종료 후 24시간에 정리하고 오래된 종료·요청 신호로 세션을 부활시키지 않는다', () => {
  const { send, store, identity, time, notifications } = fixture();
  send('prompt-submit', 't');
  const end = send('session-end').session.lastObservation;
  const endTime = time();
  assert.equal(store.sessionDetail(identity, { now: endTime + sessionRetention.endedMs - 1 }).execution, 'ended');
  send('approval-signal', 't');
  send('session-end', 'another-turn');
  assert.equal(store.sessionDetail(identity, { now: endTime + sessionRetention.endedMs }), null);
  const calls = notifications();
  assert.equal(send('approval-signal', 't').session, null);
  assert.equal(send('stop-signal', 't').session, null);
  assert.equal(send('prompt-submit', 't', { forwardedAt: end.forwardedAt }).session, null);
  assert.equal(notifications(), calls);
  send('session-start', undefined, { startSource: 'startup' });
  assert.equal(send('stop-signal').disposition, 'historical');
  assert.equal(send('stop-signal', 't').disposition, 'historical');
  assert.equal(send('prompt-submit', 'new').session.currentTurnId, 'new');
  assert.equal(send('approval-signal', 'new').disposition, 'applied');
});

test('세션 상한은 활성 세션을 지키고 끝난 세션부터 비우며 추적하지 못한 신호를 표시한다', () => {
  const { send, store, time, notifications } = fixture();
  for (let i = 0; i < sessionRetention.sessions; i++) send('prompt-submit', 'main', { nativeSessionId: 's' + i });
  const calls = notifications();
  assert.equal(send('approval-signal', 'old', { nativeSessionId: 'overflow' }).session, null);
  assert.equal(notifications(), calls);
  const list = store.listSessions({ now: time() + sessionRetention.endedMs * 2 });
  assert.equal(list.sessions.length, sessionRetention.sessions);
  assert.equal(list.sessionTrackingLimited, true);
  assert.ok(list.sessions.every(session => session.execution === 'working' && session.freshness === 'stale'));
  send('session-end', undefined, { nativeSessionId: 's0' });
  assert.equal(send('stop-signal', 'old', { nativeSessionId: 'overflow' }).session, null);
  assert.equal(send('prompt-submit', 'fresh', { nativeSessionId: 'overflow' }).session.currentTurnId, 'fresh');
  assert.equal(send('stop-signal', 'main', { nativeSessionId: 's0' }).session, null);
  assert.equal(store.retentionStats().sessions, sessionRetention.sessions);
});

test('종료 뒤 역사로 받은 턴도 만료·정원 교체 후 같은 원천/전달 관측으로 살아나지 않는다', () => {
  for (const eviction of ['ttl', 'capacity']) {
    const { send, store, time, notifications } = fixture();
    const end = send('session-end').session.lastObservation;
    const historical = [];
    for (const kind of ['prompt-submit', 'stop-signal', 'approval-signal']) {
      // A native source clock and a local delivery clock may use different time bases.
      const fields = { sourceAt: new Date(1000 + historical.length).toISOString(),
        forwardedAt: new Date(time() + 1).toISOString(), deliveryId: 'old-' + kind };
      historical.push([kind, fields]);
      assert.equal(send(kind, 'past', fields).disposition, 'historical');
    }
    if (eviction === 'ttl') {
      assert.deepEqual(store.listSessions({ now: Date.parse(end.receivedAt) + sessionRetention.endedMs }).sessions, []);
    } else {
      for (let i = 0; i < sessionRetention.sessions - 1; i++) send('prompt-submit', 'x', { nativeSessionId: 'other-' + i });
      send('prompt-submit', 'x', { nativeSessionId: 'replacement' });
      // Release a real slot, so an admission failure cannot be attributed to capacity.
      send('session-end', undefined, { nativeSessionId: 'replacement' });
      store.listSessions({ now: time() + sessionRetention.endedMs });
    }
    const calls = notifications();
    for (const [kind, fields] of historical) assert.equal(send(kind, 'past', fields).session, null);
    assert.equal(notifications(), calls);
    assert.equal(send('prompt-submit', 'new', { sourceAt: new Date(5000).toISOString() }).session.currentTurnId, 'new');
  }
});

test('받은 시각만 남은 구형 관측을 제거해도 새 세션의 독립적인 경계 시각과 혼동하지 않는다', () => {
  const { send, store, time } = fixture();
  send('session-end', undefined, { forwardedAt: undefined });
  store.listSessions({ now: time() + sessionRetention.endedMs });
  assert.equal(send('prompt-submit', 'ambiguous', { forwardedAt: undefined }).session, null);
  const session = send('prompt-submit', 'fresh', {
    nativeSessionId: 'another', sourceAt: '2000-01-01T00:00:00.000Z', forwardedAt: undefined,
  }).session;
  assert.equal(session.currentTurnId, 'fresh');
});

test('만료되거나 정원에서 교체된 도구의 순서 경계가 다른 도구의 첫 신호를 가리지 않는다', () => {
  for (const eviction of ['ttl', 'capacity']) {
    for (const [first, second] of [['claude-code', 'codex'], ['codex', 'claude-code']]) {
      const { send, store, time, notifications } = fixture();
      const old = { toolId: first, nativeSessionId: 'shared', sourceAt: '2030-01-01T00:00:00.000Z' };
      send('session-end', undefined, old);
      if (eviction === 'ttl') {
        store.listSessions({ now: time() + sessionRetention.endedMs });
      } else {
        for (let i = 1; i < sessionRetention.sessions; i++) {
          send('prompt-submit', 'active', { toolId: first, nativeSessionId: 'busy-' + i });
        }
      }
      const before = notifications();
      const start = send('stop-signal', 'first-observation', {
        toolId: second, nativeSessionId: 'shared', sourceAt: '2001-01-01T00:00:00.000Z',
      });
      assert.equal(start.disposition, 'applied');
      assert.equal(start.session.toolId, second);
      assert.equal(start.session.attention, 'review');
      assert.equal(notifications(), before + 1);
      assert.equal(send('stop-signal', 'first-observation', old).session, null);
      assert.equal(notifications(), before + 1);
    }
  }
});

test('임의의 도구 ID가 계속 추가돼도 보관 경계의 개수와 세션 정원이 제한된다', () => {
  const { send, store } = fixture();
  for (let i = 0; i < sessionRetention.sessions; i++) send('prompt-submit', 'active', { toolId: 'tool-' + i });
  for (let i = 0; i < 500; i++) assert.equal(send('stop-signal', 'extra', { toolId: 'extra-' + i }).session, null);
  const retained = store.retentionStats();
  assert.equal(retained.sessions, sessionRetention.sessions);
  assert.equal(retained.toolHistories, sessionRetention.sessions);
  send('session-end', undefined, { toolId: 'tool-0' });
  assert.equal(send('stop-signal', 'extra', { toolId: 'extra-0' }).session, null);
  assert.equal(send('prompt-submit', 'new', { toolId: 'extra-0' }).disposition, 'applied');
  assert.equal(store.retentionStats().toolHistories, retained.toolHistories);
});
