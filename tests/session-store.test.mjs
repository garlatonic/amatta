import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionStore } from '../src/domain/session-store.mjs';

// Synthetic normalized observations; no CLI or wall-clock waits are involved.
function scenario(options) {
  const store = createSessionStore(options);
  let time = Date.UTC(2026, 0, 1);
  function send(kind, turn = 'T1', fields = {}) {
    time += 1;
    return store.apply({
      toolId: 'codex', channel: 'hook', nativeSessionId: 'S1', projectRef: 'same-project',
      sourceEvent: kind, kind, adapterVersion: 'test', evidence: 'synthetic',
      receivedAt: new Date(time).toISOString(),
      ...(turn === null ? {} : { nativeTurnId: turn }),
      ...fields,
    });
  }
  return { send, sessions: (elapsed = 0) => store.snapshot({ now: time + elapsed }) };
}

test('같은 턴에서 Stop 뒤의 도구 활동과 두 번째 종료 신호를 반영한다', () => {
  const { send, sessions } = scenario();
  assert.equal(send('prompt-submit').session.execution, 'working');
  const stop = send('stop-signal', 'T1', { stopHookActive: false }).session;
  assert.equal(stop.currentTurnId, 'T1');
  assert.equal(stop.execution, 'unknown');
  assert.equal(stop.attention, 'review');
  assert.equal(stop.waiting, 'unknown');
  assert.equal(send('stop-signal', 'T1', { stopHookActive: false }).disposition, 'duplicate');
  assert.equal(send('stop-signal', 'T1', { stopHookActive: true }).disposition, 'applied');

  const resumed = send('tool-start', 'T1', { toolName: 'request_user_input', toolUseId: 'call' });
  assert.equal(resumed.session.execution, 'working');
  send('tool-finish', 'T1', { toolName: 'request_user_input', toolUseId: 'call' });
  assert.deepEqual(sessions()[0].requests, []);
  const secondStop = send('stop-signal');
  assert.equal(secondStop.disposition, 'applied');
  assert.equal(secondStop.session.execution, 'unknown');
  assert.equal(secondStop.session.attention, 'review');
});

test('요청 ID가 없는 승인 신호는 같은 전달의 재시도와 별도 관측을 구분한다', () => {
  const { send, sessions } = scenario();
  const approval = {
    toolName: 'Bash', deliveryId: '00000000-0000-4000-8000-000000000001',
  };
  send('prompt-submit');
  send('tool-start', 'T1', { toolName: 'Bash', toolUseId: 'call' });
  const first = send('approval-signal', 'T1', approval);
  assert.equal(first.session.attention, 'approval');
  assert.equal(first.session.waiting, 'unknown');
  assert.equal(send('approval-signal', 'T1', approval).disposition, 'duplicate');
  send('approval-signal', 'T1', { ...approval, deliveryId: '00000000-0000-4000-8000-000000000002' });
  send('tool-finish', 'T1', { toolName: 'Bash', toolUseId: 'call' });
  send('stop-signal');
  send('prompt-submit', 'T2');

  const { requests } = sessions()[0];
  assert.equal(requests.length, 2);
  assert.notEqual(requests[0].sequence, requests[1].sequence);
  for (const request of requests) {
    assert.equal(request.type, 'approval');
    assert.equal(request.nativeRequestId, undefined);
    assert.equal(request.nativeTurnId, 'T1');
    assert.equal(request.waiting, 'unknown');
    assert.equal(request.resolution, 'unknown');
  }
  const untagged = { toolName: 'Bash', receivedAt: '2026-01-01T00:00:01.000Z' };
  send('approval-signal', 'T2', untagged);
  send('approval-signal', 'T2', untagged);
  assert.equal(sessions()[0].requests.filter(request => request.nativeTurnId === 'T2').length, 2);
});

test('서로 다른 종료 신호 사이의 도구 활동이 늦으면 마지막 종료 신호를 유지한다', () => {
  const { send } = scenario();
  const stamp = (second) => ({ forwardedAt: new Date(second * 1000).toISOString() });
  send('prompt-submit', 'T1', stamp(1));
  send('stop-signal', 'T1', stamp(2));
  assert.equal(send('stop-signal', 'T1', stamp(4)).disposition, 'applied');
  const late = send('tool-start', 'T1', stamp(3));
  assert.equal(late.disposition, 'historical');
  assert.equal(late.session.execution, 'unknown');
  assert.equal(late.session.lastObservation.forwardedAt, stamp(4).forwardedAt);
});

test('지연된 세션 재개가 도착하면 재개 이후에 관측한 턴을 복구한다', () => {
  const { send } = scenario();
  const stamp = (second) => ({ forwardedAt: new Date(second * 1000).toISOString() });
  send('prompt-submit', 'T1', stamp(1));
  send('session-end', null, stamp(2));
  send('prompt-submit', 'T2', stamp(4));
  send('stop-signal', 'T2', stamp(5));
  const resumed = send('session-start', null, { ...stamp(3), startSource: 'resume' });
  assert.equal(resumed.session.currentTurnId, 'T2');
  assert.equal(resumed.session.lastObservation.kind, 'stop-signal');
  assert.equal(resumed.session.attention, 'review');
});

test('예전 턴, 처음 보는 턴, 턴을 알 수 없는 종료 신호가 현재 턴을 덮지 않는다', () => {
  const { send, sessions } = scenario();
  send('prompt-submit');
  send('prompt-submit', 'T2');
  for (const turn of ['T1', 'unseen', null]) {
    const late = send('stop-signal', turn);
    assert.equal(late.disposition, 'historical');
    assert.equal(late.session.currentTurnId, 'T2');
    assert.equal(late.session.execution, 'working');
    assert.equal(late.session.attention, 'none');
  }
  send('approval-signal', 'T1');
  const lateRequest = sessions()[0].requests[0];
  assert.equal(lateRequest.nativeTurnId, 'T1');
  assert.equal(lateRequest.resolution, 'unknown');
  assert.equal(sessions()[0].attention, 'none');
  assert.equal(sessions()[0].turns.find(t => t.nativeTurnId === 'T2').execution, 'working');
});

test('현재 턴 안에서도 원천 시각이 앞선 활동은 종료 신호를 되돌리지 않는다', () => {
  const { send } = scenario();
  send('prompt-submit', 'T1', { sourceAt: '2025-12-31T22:00:00.000Z' });
  send('stop-signal', 'T1', { sourceAt: '2025-12-31T22:00:02.000Z' });
  const late = send('tool-start', 'T1', {
    toolUseId: 'older-call', sourceAt: '2025-12-31T22:00:01.000Z',
  });
  assert.equal(late.disposition, 'historical');
  assert.equal(late.session.execution, 'unknown');
  assert.equal(late.session.attention, 'review');
});

test('턴 ID가 없는 세션은 원천 턴 ID를 만들지 않고 새 프롬프트의 작업 시작을 기록한다', () => {
  const { send, sessions } = scenario();
  send('prompt-submit', null);
  send('stop-signal', null);
  const resumed = send('prompt-submit', null);
  assert.equal(resumed.session.currentTurnId, null);
  assert.equal(resumed.session.execution, 'working');
  assert.equal(resumed.session.waiting, 'unknown');
  assert.deepEqual(sessions()[0].turns, []);
});

test('늦게 받은 과거 턴의 첫 프롬프트를 전달 시각으로 구분한다', () => {
  const { send } = scenario();
  send('prompt-submit', 'new', { forwardedAt: '2025-12-31T22:00:02.000Z' });
  const late = send('prompt-submit', 'old', { forwardedAt: '2025-12-31T22:00:01.000Z' });
  assert.equal(late.disposition, 'historical');
  assert.equal(late.session.currentTurnId, 'new');
  assert.equal(late.session.execution, 'working');
});

test('다음 턴의 활동이 프롬프트보다 먼저 도착해도 턴 순서가 밝혀지면 현재 상태에 반영한다', () => {
  const { send } = scenario();
  send('prompt-submit', 'T1', { sourceAt: '2025-12-31T22:00:01.000Z' });
  const unplaced = send('stop-signal', 'T2', { sourceAt: '2025-12-31T22:00:03.000Z' });
  assert.equal(unplaced.session.currentTurnId, 'T1');
  const anchored = send('prompt-submit', 'T2', { sourceAt: '2025-12-31T22:00:02.000Z' });
  assert.equal(anchored.session.currentTurnId, 'T2');
  assert.equal(anchored.session.execution, 'unknown');
  assert.equal(anchored.session.attention, 'review');
});

test('늦게 받은 승인 요청으로 최신 입력 요청이나 이미 해소된 요청을 덮지 않는다', () => {
  const { send, sessions } = scenario();
  const request = (nativeRequestId, second) => ({
    nativeRequestId, toolId: 'test-tool', sourceAt: `2025-12-31T22:00:0${second}.000Z`,
  });
  send('input-request', 'T1', request('input', 3));
  send('approval-signal', 'T1', request('approval', 1));
  const [withLateApproval] = sessions();
  assert.equal(withLateApproval.attention, 'input');
  assert.equal(withLateApproval.waiting, 'confirmed');
  assert.equal(withLateApproval.requests.find(r => r.nativeRequestId === 'approval').waiting, 'unknown');

  send('request-resolved', null, request('resolved-first', 5));
  send('approval-request', 'T1', request('resolved-first', 4));
  const [after] = sessions();
  const older = after.requests.find(r => r.nativeRequestId === 'resolved-first');
  assert.equal(older.resolution, 'resolved');
  assert.equal(older.waiting, 'no');
  assert.equal(after.requests.find(r => r.nativeRequestId === 'input').waiting, 'confirmed');
});

test('같은 이름의 도구를 반복 실행하면 호출별 시작과 종료를 각각 보존한다', () => {
  const { send } = scenario();
  send('prompt-submit');
  for (const toolUseId of ['first', 'second']) {
    for (const kind of ['tool-start', 'tool-finish']) {
      const call = { toolName: 'Bash', toolUseId };
      assert.equal(send(kind, 'T1', call).disposition, 'applied');
      assert.equal(send(kind, 'T1', call).disposition, 'duplicate');
    }
  }
});

test('부모와 세션·턴 ID를 공유하는 하위 에이전트의 관측을 부모 상태에 반영하지 않는다', () => {
  const { send, sessions } = scenario();
  send('prompt-submit');
  for (const kind of ['approval-signal', 'stop-signal', 'interrupt', 'session-end']) {
    const child = send(kind, 'T1', { agentId: 'child' });
    assert.equal(child.session.currentTurnId, 'T1');
    assert.equal(child.session.execution, 'working');
    assert.equal(child.session.attention, 'none');
    assert.equal(child.session.waiting, 'unknown');
  }
  assert.equal(sessions().length, 1);
});

test('동일 경로와 요청 ID를 공유해도 해당 도구와 세션의 요청 하나만 해소한다', () => {
  const { send, sessions } = scenario();
  // These synthetic adapters provide explicit request evidence unavailable in the Codex Hook.
  for (const [toolId, nativeSessionId] of [['tool-a', 'S1'], ['tool-a', 'S2'], ['tool-b', 'S1']]) {
    const owner = { toolId, nativeSessionId };
    send('prompt-submit', 'T1', owner);
    send('approval-request', 'T1', { ...owner, nativeRequestId: 'R1' });
    send('input-request', 'T1', { ...owner, nativeRequestId: 'R2' });
  }
  send('request-resolved', null, { toolId: 'tool-a', nativeSessionId: 'S1', nativeRequestId: 'R1' });
  const owners = sessions();
  assert.equal(owners.length, 3);
  for (const session of owners) {
    assert.equal(session.requests.length, 2);
    assert.equal(session.waiting, 'confirmed');
    const resolvedHere = session.toolId === 'tool-a' && session.nativeSessionId === 'S1';
    const first = session.requests.find(r => r.nativeRequestId === 'R1');
    assert.equal(first.waiting, resolvedHere ? 'no' : 'confirmed');
    assert.equal(first.resolution === 'resolved', resolvedHere);
    assert.equal(session.requests.find(r => r.nativeRequestId === 'R2').waiting, 'confirmed');
  }
});

test('대응 관계가 확인된 두 채널의 동일 세션과 원천 이벤트를 합친다', () => {
  const { send, sessions } = scenario();
  const id = { nativeEventId: 'event-7', sessionNamespace: 'verified-hook-identity' };
  send('approval-signal', 'T1', { ...id, channel: 'hook' });
  assert.equal(send('approval-signal', 'T1', { ...id, channel: 'mapped' }).disposition, 'duplicate');
  send('approval-signal', 'T1', { channel: 'unmapped', nativeEventId: 'event-7' });
  assert.equal(sessions().length, 2);
  assert.deepEqual(sessions().map(s => s.requests.length), [1, 1]);
});

test('같은 요청 ID를 쓴 두 턴 중 어느 쪽의 해소인지 모르면 두 요청의 현재 대기를 미확인으로 표시한다', () => {
  const { send, sessions } = scenario();
  const request = { toolId: 'test-tool', nativeRequestId: 'reused' };
  for (const turn of ['first', 'second']) {
    send('prompt-submit', turn, { toolId: 'test-tool' });
    send('approval-request', turn, request);
  }
  send('request-resolved', null, request);
  const [session] = sessions();
  assert.equal(session.waiting, 'unknown');
  assert.equal(session.requests.length, 2);
  for (const entry of session.requests) {
    assert.equal(entry.waiting, 'unknown');
    assert.equal(entry.resolution, 'unknown');
  }
});

test('무응답, 명시적 세션 종료, 재개, 수집기 재시작을 구분한다', () => {
  const { send, sessions } = scenario({ staleAfterMs: 50 });
  send('prompt-submit');
  const [recent] = sessions();
  const [silent] = sessions(60000);
  assert.equal(recent.freshness, 'recent');
  assert.equal(silent.freshness, 'stale');
  assert.equal(silent.lastObservedAt, recent.lastObservedAt);
  assert.notEqual(silent.execution, 'ended');
  assert.equal(send('session-end', null).session.execution, 'ended');
  assert.equal(send('stop-signal').session.execution, 'ended');
  send('session-start', null, { startSource: 'resume' });
  send('prompt-submit', 'T2');
  const late = send('tool-finish', 'T1', { toolUseId: 'old-call' });
  assert.equal(late.session.currentTurnId, 'T2');
  assert.equal(late.session.execution, 'working');
  assert.deepEqual(createSessionStore().snapshot(), []);
});
