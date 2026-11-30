import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWidgetReceipts, createWidgetReminders, widgetWithReminder } from '../src/main/widget-reminders.mjs';

const a = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'same' };
const b = { ...a, sessionNamespace: 'other' };
const enabled = { paused: false, approval: true, input: true, stop: true };
const notice = (identity, type, sequence) => ({ identity, type, sequence });

test('위젯은 요청을 우선하고 같은 우선순위에서 최신 세션으로 이동한다', () => {
  const reminders = createWidgetReminders();
  const first = notice(a, 'approval', 1);
  assert.ok(reminders.record(first, 'run'));
  assert.equal(reminders.record(first, 'run'), false);
  assert.ok(reminders.record(notice(b, 'input', 2), 'run'));
  assert.ok(reminders.record(notice(a, 'stop', 3), 'run'));
  assert.deepEqual(reminders.active(), { identity: b, reaction: 'request' });
  const summary = { connected: true, sessionCount: 2, attentionCount: 1, target: a };
  for (const [mode, target, reaction] of [['simple', a, null], ['character', b, 'request']]) {
    const appearance = { mode, image: null };
    assert.deepEqual(widgetWithReminder(summary, appearance, reminders), { ...summary, appearance, target, reaction });
  }
  const batch = reminders.receipts();
  const seenA = batch.filter(item => item.identity === a).map(item => item.id);
  const seenB = batch.filter(item => item.identity === b).map(item => item.id);
  assert.equal(reminders.acknowledge(a, seenB), false);
  assert.equal(reminders.acknowledge({ ...b, extra: 'x' }, seenB), false);
  for (const invalid of [null, 1, [], [-1], [NaN], Array(1), [Number.MAX_SAFE_INTEGER], [...seenB, 1, 2, 3]]) {
    assert.equal(reminders.acknowledge(b, invalid), false);
  }
  assert.ok(reminders.acknowledge(b, seenB));
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'request' });
  assert.ok(reminders.acknowledge(a, seenA));
  assert.equal(reminders.active(), null);
  assert.equal(reminders.acknowledge(a, seenA), false);
});

test('상세를 읽는 중 같은 종류의 새 신호가 들어오면 본 시점 이후 신호는 남는다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'stop', 1), 'run');
  reminders.record(notice(a, 'approval', 2), 'run');
  const seen = reminders.receipts().map(item => item.id);
  reminders.record(notice(a, 'approval', 3), 'run');
  assert.ok(reminders.acknowledge(a, seen));
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'request' });
  assert.equal(reminders.acknowledge(a, seen), false);
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [3]);
  // The old stop was included in the read; it must not reappear.
  assert.ok(reminders.filter({ ...enabled, approval: false }));
  assert.equal(reminders.active(), null);
  assert.equal(reminders.filter(enabled), false);
});

test('알림 유형과 일시 정지를 적용하고 수집기 실행이 바뀌어도 과거 확인을 재사용하지 않는다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'stop', 11), 'old');
  reminders.record(notice(a, 'input', 12), 'old');
  const [old] = reminders.receipts();
  assert.ok(reminders.filter({ ...enabled, input: false }));
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'stop' });
  reminders.record(notice(a, 'input', 1), 'new');
  const [fresh] = reminders.receipts();
  assert.ok(fresh.id > old.id);
  assert.equal(fresh.runId, 'new');
  assert.equal(reminders.acknowledge(a, [old.id]), false);
  assert.ok(reminders.filter({ ...enabled, paused: true }));
  assert.deepEqual(reminders.receipts(), []);
  assert.equal(reminders.record(notice(a, 'input', 1), 'new'), false);
  assert.equal(reminders.clear(), false);
});

test('올바른 세션에서 해당 순번까지 받은 스냅샷만 읽음 처리가 가능한 번호를 받는다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'approval', 5), 'source');
  const captured = reminders.receipts();
  const snapshot = {
    connection: 'connected', runId: 'source',
    sessions: [{ ...b, lastObservation: { sequence: 6 } }, { ...a, lastObservation: { sequence: 4 } }],
  };
  assert.deepEqual(applyWidgetReceipts(snapshot, captured, reminders), snapshot);
  const session = snapshot.sessions[1];
  for (const known of [
    { ...session, lastObservation: { sequence: 5 } },
    { ...session, recentActivity: [{ sequence: 6 }] },
  ]) {
    const oldCollector = { connection: 'connected', sessions: [known] };
    const result = applyWidgetReceipts(oldCollector, captured, reminders);
    assert.deepEqual(result.sessions, [{ ...known, widgetReminderIds: [captured[0].id] }]);
    assert.equal(known.widgetReminderIds, undefined);
  }
  const unavailable = { connection: 'unavailable', sessions: [] };
  assert.equal(applyWidgetReceipts(unavailable, captured, reminders), unavailable);
  assert.equal(reminders.active().reaction, 'request');
  reminders.record(notice(a, 'stop', 6), 'source');
  applyWidgetReceipts({ ...snapshot, sessions: [] }, captured, reminders);
  assert.equal(reminders.active().reaction, 'stop');
  const restarted = { ...snapshot, runId: 'different' };
  assert.deepEqual(applyWidgetReceipts(restarted, reminders.receipts(), reminders), restarted);
  assert.equal(reminders.active(), null);
});

test('한 세션의 같은 유형이 누적돼도 종류별 최신 토큰만 유지하고 화면이 본 토큰만 확인한다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'stop', 1), 'run');
  for (let sequence = 2; sequence <= 1000; sequence++) {
    reminders.record(notice(a, 'approval', sequence), 'run');
    assert.equal(reminders.receipts().length, 2);
  }
  reminders.record(notice(a, 'input', 1001), 'run');
  const captured = reminders.receipts();
  const state = { connection: 'connected', sessions: [{ ...a, lastObservation: { sequence: 1000 } }] };
  const [session] = applyWidgetReceipts(state, captured, reminders).sessions;
  assert.deepEqual(session.widgetReminderIds, captured.slice(0, 2).map(item => item.id));
  assert.ok(reminders.acknowledge(a, session.widgetReminderIds));
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [1001]);
});
