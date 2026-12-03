import assert from 'node:assert/strict';
import test from 'node:test';
import { focusSessionTerminal } from '../src/main/terminal-focus.mjs';

const identity = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'abcdef01-2345-6789-abcd-ef0123456789' };
const session = { ...identity, execution: 'working', projectPath: 'C:/같은 폴더' };
const state = { connection: 'connected', evidence: 'live', runId: 'current', sessions: [session] };

test('같은 폴더의 다른 세션은 ID로 구분하고 축약 ID가 충돌하면 전체 ID만 허용한다', async () => {
  async function focusWith(otherId) {
    const sessions = [session, { ...session, nativeSessionId: otherId }];
    return focusSessionTerminal({ ...state, sessions }, identity, 'current', (id, short) => [id, short]);
  }
  assert.deepEqual(await focusWith('01234567-2345-6789-abcd-ef0123456789'), [identity.nativeSessionId, true]);
  assert.deepEqual(await focusWith('ABCDEF01-2345-6789-ABCD-EF0123456700'), [identity.nativeSessionId, false]);
});

test('미연결·종료·교체된 수집기와 확인되지 않은 세션은 OS 창 전환을 요청하지 않는다', async () => {
  const unexpected = () => assert.fail('터미널 전환 시도');
  for (const overrides of [{ connection: 'unavailable' }, { runId: 'new' }, { evidence: 'synthetic' },
    { sessions: [] }, { sessions: [{ ...session, execution: 'ended' }] }]) {
    assert.equal(await focusSessionTerminal({ ...state, ...overrides }, identity, 'current', unexpected), 'unavailable');
  }
  for (const bad of [null, { ...identity, toolId: 'claude-code' }, { ...identity, sessionNamespace: 'other' },
    { ...identity, nativeSessionId: '-Command' }, { ...identity, title: session.projectPath }]) {
    assert.equal(await focusSessionTerminal(state, bad, 'current', unexpected), 'unavailable');
  }
});
