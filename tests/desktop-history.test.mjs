import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionStore } from '../src/domain/session-store.mjs';

test('데스크톱 최근 활동은 세션당 마지막 비중복 관측 30건을 수신 순서로 보여준다', () => {
  const store = createSessionStore();
  const event = {
    toolId: 'codex', channel: 'hook', nativeSessionId: 'parent', nativeTurnId: 'T1',
    kind: 'tool-start', sourceEvent: 'PreToolUse', receivedAt: new Date(0).toISOString(),
  };
  for (let i = 1; i <= 32; i++) store.apply({ ...event, toolUseId: String(i) });
  store.apply({ ...event, toolUseId: '1' });
  store.apply({ ...event, nativeSessionId: 'other' });

  const [parent, other] = store.snapshot({ desktop: true });
  assert.deepEqual(parent.recentActivity.map(item => item.sequence), Array.from({ length: 30 }, (_, i) => 32 - i));
  assert.equal(other.recentActivity.length, 1);
  assert.equal(store.snapshot()[0].recentActivity, undefined);
});

test('뒤늦은 턴 제출로 상태가 확정되면 그 턴의 최신 경로를 보여준다', () => {
  const store = createSessionStore();
  function send(kind, nativeTurnId, second, projectRef, agentId) {
    const path = 'C:\\예제 작업\\' + projectRef;
    store.apply({
      toolId: 'codex', channel: 'hook', nativeSessionId: 'parent', nativeTurnId, agentId,
      sourceEvent: kind, kind, projectRef, receivedAt: new Date().toISOString(),
      forwardedAt: new Date(second * 1000).toISOString(),
    }, { projectPath: path });
  }
  send('tool-start', 'T1', 1, 'child', 'child-agent');
  assert.equal(store.snapshot({ desktop: true })[0].projectPath, undefined);
  send('prompt-submit', 'T1', 2, 'A');
  send('tool-start', 'T2', 4, 'B-new');
  assert.equal(store.snapshot({ desktop: true })[0].projectPath, 'C:\\예제 작업\\A');
  send('prompt-submit', 'T2', 3, 'B-old');
  const [current] = store.snapshot({ desktop: true });
  assert.equal(current.currentTurnId, 'T2');
  assert.equal(current.projectPath, 'C:\\예제 작업\\B-new');
  assert.equal(current.projectRef, 'B-new');
  assert.doesNotMatch(JSON.stringify(store.snapshot()), /예제 작업/);
});
