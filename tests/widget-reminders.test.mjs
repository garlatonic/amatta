import assert from 'node:assert/strict';
import test from 'node:test';
import { createWidgetReminders, pruneWidgetReminders, widgetWithReminder } from '../src/main/widget-reminders.mjs';
import { widgetSnapshot } from '../src/main/desktop-native.mjs';

const a = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'same' };
const b = { ...a, sessionNamespace: 'other' };
const enabled = { paused: false, approval: true, input: true, stop: true };
const notice = (identity, type, sequence) => ({ identity, type, sequence });

test('위젯을 숨겨도 세션별 미열람 점을 유지하고 상세에서 본 알림만 지운다', () => {
  const reminders = createWidgetReminders();
  const state = { connection: 'connected', runId: 'run', sessions: [a, b] };
  const unread = snapshot => reminders.dashboardState(snapshot).sessions.filter(item => item.hasUnreadNotification)
    .map(item => item.sessionNamespace);
  reminders.record(notice(a, 'approval', 1), 'run', false);
  reminders.record(notice(b, 'stop', 2), 'run', false);
  assert.equal(reminders.active(), null);
  assert.deepEqual(unread(state), [a.sessionNamespace, b.sessionNamespace]);
  assert.deepEqual(unread({ ...state, runId: 'other' }), []);
  const [seenA, seenB] = reminders.receipts();
  reminders.record(notice(a, 'approval', 3), 'run', false);
  assert.equal(reminders.acknowledge(a, [seenA.id]), false);
  assert.ok(reminders.acknowledge(b, [seenB.id]));
  assert.deepEqual(unread(state), [a.sessionNamespace]);
  assert.equal(a.hasUnreadNotification, undefined);
});

test('졸기와 기다리기는 해당 턴과 승인 신호의 경과 시간에만 반응한다', () => {
  const started = Date.UTC(2026, 11, 2);
  const at = ms => new Date(started + ms).toISOString();
  const running = { ...a, attention: 'none', execution: 'working', turnStartedAt: at(0), lastObservedAt: at(295_000) };
  const approval = { ...b, attention: 'approval', execution: 'unknown',
    lastObservation: { kind: 'approval-signal', receivedAt: at(190_000) } };
  const reminders = createWidgetReminders();
  const inspect = (sessions, elapsed) => widgetWithReminder(
    widgetSnapshot({ connection: 'connected', sessions }, started + elapsed), { mode: 'character' }, reminders);
  assert.equal(inspect([running], 299_999).pose, 'working');
  assert.equal(inspect([running], 300_000).pose, 'sleepy');
  assert.equal(inspect([{ ...running, turnStartedAt: at(300_000) }], 301_000).pose, 'working');
  assert.equal(inspect([running, approval], 309_999).pose, 'approval');
  assert.equal(inspect([running, approval], 310_000).pose, 'sulking');
  assert.equal(inspect([running, approval], 310_000).workingCount, 1);
  reminders.record(notice(a, 'approval', 1), 'run');
  assert.equal(inspect([running, approval], 310_000).pose, 'approval');
  reminders.clear();
  assert.equal(inspect([running, { ...approval, attention: 'none' }], 310_000).pose, 'sleepy');
  assert.equal(inspect([], 310_000).pose, 'idle');
});

test('위젯은 요청을 우선하고 같은 우선순위에서 최신 세션으로 이동한다', () => {
  const reminders = createWidgetReminders();
  const first = notice(a, 'approval', 1);
  assert.ok(reminders.record(first, 'run'));
  assert.equal(reminders.record(first, 'run'), false);
  assert.ok(reminders.record(notice(b, 'input', 2), 'run'));
  assert.ok(reminders.record(notice(a, 'stop', 3), 'run'));
  assert.deepEqual(reminders.active(), { identity: b, reaction: 'request', noticeType: 'input' });
  const summary = { connected: true, sessionCount: 2, attentionCount: 1, target: a };
  for (const [mode, target, reaction, noticeType] of [['simple', a, null, null], ['character', b, 'request', 'input']]) {
    const appearance = { mode, image: null };
    assert.deepEqual(widgetWithReminder(summary, appearance, reminders), { ...summary, appearance, target, reaction, noticeType,
      pose: mode === 'character' ? 'input' : 'idle' });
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
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'request', noticeType: 'approval' });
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
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'request', noticeType: 'approval' });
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
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'stop', noticeType: 'stop' });
  reminders.record(notice(a, 'input', 1), 'new');
  const [fresh] = reminders.receipts();
  assert.ok(fresh.id > old.id);
  assert.equal(fresh.runId, 'new');
  assert.equal(reminders.acknowledge(a, [old.id]), false);
  assert.ok(reminders.filter({ ...enabled, paused: true }));
  assert.deepEqual(reminders.receipts(), [fresh]);
  assert.equal(reminders.active(), null);
  assert.equal(reminders.record(notice(a, 'input', 1), 'new'), false);
  assert.equal(reminders.clear(), true);
});

test('목록이 미확인이면 알림을 유지하고 사라진 세션이나 교체된 수집기의 알림은 정리한다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'approval', 5), 'source');
  const captured = reminders.receipts();
  const snapshot = {
    connection: 'connected', runId: 'source',
    sessions: [{ ...b, lastObservation: { sequence: 6 } }, { ...a, lastObservation: { sequence: 4 } }],
  };
  pruneWidgetReminders(snapshot, captured, reminders);
  assert.deepEqual(reminders.receipts(), captured);
  assert.equal(snapshot.sessions[1].widgetReminderIds, undefined);
  const unavailable = { connection: 'unavailable', sessions: [] };
  pruneWidgetReminders(unavailable, captured, reminders);
  assert.equal(reminders.active().reaction, 'request');
  reminders.record(notice(a, 'stop', 6), 'source');
  pruneWidgetReminders({ ...snapshot, sessions: [] }, captured, reminders);
  assert.equal(reminders.active().reaction, 'stop');
  const restarted = { ...snapshot, runId: 'different' };
  pruneWidgetReminders(restarted, reminders.receipts(), reminders);
  assert.equal(reminders.active(), null);
});

test('확인 필요 세션이 1개에서 0개가 되면 승인 반응이 끝나고 작업 중 표시가 가능해진다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'approval', 5), 'run');
  const captured = reminders.receipts();
  const pruneAt = (sequence, attention) => pruneWidgetReminders({
    connection: 'connected', runId: 'run', sessions: [
      { ...a, attention, waiting: 'unknown', revision: 10, lastObservation: { sequence } },
    ],
  }, captured, reminders);

  pruneAt(4, 'none');
  pruneAt(5, 'none');
  pruneAt(5, 'approval');
  assert.equal(reminders.active()?.noticeType, 'approval');
  pruneAt(6, 'none');
  const summary = { connected: true, sessionCount: 1, attentionCount: 0, workingCount: 1, target: a };
  const widget = widgetWithReminder(summary, { mode: 'character', image: null }, reminders);
  assert.equal(widget.reaction, null);
  assert.equal(widget.workingCount, 1);
  assert.deepEqual(reminders.receipts(), captured);
});

test('종료를 읽기 전에 같은 세션이 작업을 재개하면 그 세션의 종료 말풍선만 거둔다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(b, 'stop', 1), 'run');
  reminders.record(notice(a, 'stop', 3), 'run');
  const captured = reminders.receipts();
  const state = (sequence, execution) => ({
    connection: 'connected', runId: 'run', sessions: [
      { ...a, attention: 'none', execution, lastObservation: { sequence } },
      { ...b, attention: 'review', execution: 'unknown', lastObservation: { sequence: 1 } },
    ],
  });
  pruneWidgetReminders(state(2, 'working'), captured, reminders);
  assert.deepEqual(reminders.receipts(), captured);

  const resumed = state(4, 'working');
  pruneWidgetReminders(resumed, captured, reminders);
  const inspect = () => widgetWithReminder(widgetSnapshot(resumed), { mode: 'character' }, reminders);
  assert.deepEqual(inspect().target, b);
  assert.equal(inspect().reaction, 'stop');
  assert.equal(inspect().workingCount, 1);
  reminders.acknowledge(b, [captured[0].id]);
  assert.equal(inspect().reaction, null);
  assert.equal(inspect().pose, 'working');

  reminders.record(notice(a, 'stop', 5), 'run');
  pruneWidgetReminders(resumed, captured, reminders);
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [5]);
});

test('현재 요청 표시를 마치면 같은 세션 종료 신호와 다른 세션 요청을 계속 표시한다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(b, 'approval', 1), 'run');
  reminders.record(notice(a, 'approval', 2), 'run');
  reminders.record(notice(a, 'input', 3), 'run');
  reminders.record(notice(a, 'stop', 4), 'run');
  const state = {
    connection: 'connected', runId: 'run', sessions: [
      { ...b, attention: 'approval', waiting: 'unknown', lastObservation: { sequence: 1 } },
      { ...a, attention: 'review', waiting: 'unknown', lastObservation: { sequence: 4 } },
    ],
  };
  pruneWidgetReminders(state, reminders.receipts(), reminders);
  assert.deepEqual(reminders.active(), { identity: b, reaction: 'request', noticeType: 'approval' });
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [1, 2, 3, 4]);
  const seen = reminders.receipts().filter(item => item.identity === b);
  reminders.acknowledge(b, seen.map(item => item.id));
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'stop', noticeType: 'stop' });
});

test('같은 세션의 승인·입력 동시 대기와 조회 중 새 승인 신호는 보존한다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'approval', 1), 'run');
  reminders.record(notice(a, 'input', 2), 'run');
  const captured = reminders.receipts();
  const state = (attention, sequence) => ({
    connection: 'connected', runId: 'run',
    sessions: [{ ...a, attention, waiting: 'confirmed', lastObservation: { sequence } }],
  });
  pruneWidgetReminders(state('approval', 3), captured, reminders);
  assert.deepEqual(reminders.receipts(), captured);
  assert.equal(reminders.active()?.noticeType, 'input');
  pruneWidgetReminders(state('input', 4), captured, reminders);
  assert.deepEqual(reminders.receipts(), captured);
  assert.equal(reminders.active()?.noticeType, 'input');

  reminders.record(notice(a, 'approval', 6), 'run');
  pruneWidgetReminders(state('none', 5), captured, reminders);
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [6, 2]);
  assert.deepEqual(reminders.active(), { identity: a, reaction: 'request', noticeType: 'approval' });
});

test('한 세션의 같은 유형이 누적돼도 종류별 최신 토큰만 유지하고 화면이 본 토큰만 확인한다', () => {
  const reminders = createWidgetReminders();
  reminders.record(notice(a, 'stop', 1), 'run');
  for (let sequence = 2; sequence <= 1000; sequence++) {
    reminders.record(notice(a, 'approval', sequence), 'run');
    assert.equal(reminders.receipts().length, 2);
  }
  const captured = reminders.receipts();
  reminders.record(notice(a, 'input', 1001), 'run');
  assert.ok(reminders.acknowledge(a, captured.map(item => item.id)));
  assert.deepEqual(reminders.receipts().map(item => item.sequence), [1001]);
});

test('목록 조회가 중단돼도 위젯은 최근 알림을 받은 128개 세션까지만 보관한다', () => {
  const reminders = createWidgetReminders();
  for (let i = 1; i <= 128; i++) {
    reminders.record(notice({ ...a, nativeSessionId: String(i) }, 'stop', i), 'run');
  }
  const first = { ...a, nativeSessionId: '1' };
  reminders.record(notice(first, 'approval', 129), 'run');
  reminders.record(notice({ ...a, nativeSessionId: '129' }, 'stop', 130), 'run');
  const tracked = new Set(reminders.receipts().map(receipt => receipt.identity.nativeSessionId));
  assert.equal(tracked.size, 128);
  assert.ok(tracked.has('1') && !tracked.has('2'));
  assert.deepEqual(reminders.active().identity, first);
});
