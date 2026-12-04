import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { adaptHook as adaptClaudeHook } from '../src/adapters/claude-code/hook.mjs';
import { createSessionStore } from '../src/domain/session-store.mjs';

test('0단계 실수신 기록 재생 — 네 턴의 종료 신호와 명령 승인 요청 한 건', async () => {
  const fixture = new URL('./fixtures/observed-codex-hooks.jsonl', import.meta.url);
  const records = (await readFile(fixture, 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
  const store = createSessionStore();
  let stopCount = 0;
  let approvalCount = 0;
  for (const record of records) {
    const { disposition, session } = store.apply(record);
    assert.equal(disposition, 'applied');
    assert.equal(session.waiting, 'unknown');
    if (record.kind === 'stop-signal') {
      stopCount++;
      assert.equal(session.execution, 'unknown');
      assert.equal(session.currentTurnId, record.nativeTurnId);
    }
    if (record.kind === 'approval-signal') {
      approvalCount++;
      assert.equal(session.attention, 'approval');
    }
  }
  assert.equal(stopCount, 4);
  assert.equal(approvalCount, 1);
  const [withQuestion, withApproval] = store.snapshot();
  assert.equal(withQuestion.projectRef, withApproval.projectRef);
  assert.notEqual(withQuestion.nativeSessionId, withApproval.nativeSessionId);
  assert.equal(withQuestion.turns.length, 3);
  assert.deepEqual(withQuestion.requests, []);
  assert.equal(withApproval.turns.length, 1);
  assert.equal(withApproval.requests.length, 1);
  const [request] = withApproval.requests;
  assert.equal(request.nativeRequestId, undefined);
  assert.equal(request.waiting, 'unknown');
  assert.equal(request.resolution, 'unknown');
});

test('Claude 터미널 실수신 기록 재생 — 폼 제출·취소 후에도 개별 요청의 대기와 해소는 미확인이다', async () => {
  const fixture = new URL('./fixtures/observed-claude-tui.jsonl', import.meta.url);
  const records = (await readFile(fixture, 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
  const store = createSessionStore();
  const replayStart = Date.UTC(2026, 10, 30);
  for (const [index, record] of records.entries()) {
    const observation = adaptClaudeHook({
      hook_event_name: record.sourceEvent, session_id: record.nativeSessionId, prompt_id: record.nativeTurnId,
    }, () => undefined);
    assert.equal(observation.kind, record.kind);
    const receivedAt = new Date(replayStart + index).toISOString();
    const { disposition, session } = store.apply({ ...observation, receivedAt });
    assert.equal(disposition, 'applied');
    assert.deepEqual([session.attention, session.waiting, session.execution],
      [record.attention, record.waiting, record.execution]);
  }
  const requests = Object.fromEntries(store.snapshot({ now: replayStart + records.length }).map(session =>
    [session.nativeSessionId, session.requests.map(({ type, waiting, resolution }) => [type, waiting, resolution])]));
  assert.deepEqual(requests, {
    'session-a': [['input', 'unknown', 'unknown']],
    'session-b': [['approval', 'unknown', 'unknown'], ['input', 'unknown', 'unknown']],
  });
});
