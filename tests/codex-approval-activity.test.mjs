import assert from 'node:assert/strict';
import test from 'node:test';
import { trackCodexApprovalActivity } from '../src/adapters/codex/app-server.mjs';
import { createSessionStore } from '../src/domain/session-store.mjs';
import { createWidgetReminders, pruneWidgetReminders } from '../src/main/widget-reminders.mjs';

const identity = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'terminal-a' };
const receivedAt = '2026-12-02T10:00:00.000Z';
function fixture() {
  const store = createSessionStore();
  const observe = observation => store.apply({ ...observation, receivedAt });
  const hook = (kind, nativeTurnId = 'T1') => observe({ ...identity, channel: 'hook', nativeTurnId, kind, sourceEvent: kind });
  hook('prompt-submit');
  const approval = hook('approval-signal').session;
  const track = trackCodexApprovalActivity(store, observe);
  const active = (activeFlags, threadId = identity.nativeSessionId) => track({ threadId, status: { type: 'active', activeFlags } });
  return { store, track, active, hook, approval };
}

test('같은 터미널의 승인 대기가 끝나면 후속 Hook 없이 작업 중으로 표시한다', () => {
  const { store, active, approval } = fixture();
  const reminders = createWidgetReminders();
  reminders.record({ identity, type: 'approval', sequence: approval.lastObservation.sequence }, 'run');
  active([]);
  active(['waitingOnApproval']);
  active([], 'terminal-b');
  assert.equal(store.sessionDetail(identity).attention, 'approval');
  active([]);
  const session = store.sessionDetail(identity);
  assert.equal(session.lastObservation.channel, 'app-server');
  assert.equal(session.lastObservation.nativeTurnId, 'T1');
  assert.equal(session.execution, 'working');
  assert.equal(session.attention, 'none');
  assert.equal(session.requests[0].resolution, 'unknown');
  pruneWidgetReminders({ connection: 'connected', runId: 'run', sessions: [session] }, reminders.receipts(), reminders);
  assert.equal(reminders.active(), null);
  active([]);
  assert.equal(store.sessionDetail(identity).revision, session.revision);
});

test('이전 요청·과거 상태·재연결·입력 대기를 새 작업 재개로 해석하지 않는다', () => {
  const { store, active, track, hook } = fixture();
  const unchanged = () => assert.equal(store.sessionDetail(identity).attention, 'approval');
  active(['waitingOnApproval']);
  hook('approval-signal');
  active([]);
  unchanged();
  track({ threadId: identity.nativeSessionId, status: { type: 'active', activeFlags: ['waitingOnApproval'] } },
    Date.parse(receivedAt) - 1);
  active([]);
  unchanged();
  for (const status of [{ type: 'notLoaded' }, { type: 'active', activeFlags: ['waitingOnUserInput'] }]) {
    active(['waitingOnApproval']);
    track({ threadId: identity.nativeSessionId, status });
    active([]);
    unchanged();
  }
  active(['waitingOnApproval']);
  const reconnected = trackCodexApprovalActivity(store, () => assert.fail('재연결 전 신호를 사용했습니다.'));
  reconnected({ threadId: identity.nativeSessionId, status: { type: 'active', activeFlags: [] } });
  hook('stop-signal');
  active([]);
  assert.equal(store.sessionDetail(identity).attention, 'review');
});
