import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptHook, claudeHookCapabilities, hookEvents, selectHookFields } from '../src/adapters/claude-code/hook.mjs';
import { adaptHook as adaptCodex } from '../src/adapters/codex/hook.mjs';
import { createNotificationPolicy } from '../src/domain/notification-policy.mjs';
import { createSessionStore } from '../src/domain/session-store.mjs';

const projectRef = cwd => cwd === 'C:/workspace/shared' ? 'project-a' : 'project-b';
const sample = (event, extra = {}) => ({
  hook_event_name: event, session_id: 'session-A', cwd: 'C:/workspace/shared', ...extra,
});

test('Claude 합성 Hook은 프롬프트·에이전트의 원천 식별자와 허용한 메타데이터만 전달한다', () => {
  const raw = sample('PreToolUse', {
    prompt_id: 'prompt-A', agent_id: 'child-1', tool_use_id: 'toolu_42', tool_name: 'Bash',
    turn_id: 'codex-only', transcript_path: 'private-transcript-path', agent_type: 'custom',
    prompt: 'private prompt', tool_input: { command: 'private command' },
    tool_response: 'private result', last_assistant_message: 'private message',
    api_key: 'private key', request_id: 'unrelated-request',
  });
  const selected = selectHookFields(raw);
  assert.deepEqual(selected, sample('PreToolUse', {
    prompt_id: 'prompt-A', agent_id: 'child-1', tool_use_id: 'toolu_42', tool_name: 'Bash',
  }));
  assert.deepEqual(selectHookFields(selected), selected);
  assert.deepEqual(adaptHook(selected, projectRef), {
    toolId: 'claude-code', channel: 'hook', adapterVersion: '0.1.0', nativeSessionId: 'session-A',
    sourceEvent: 'PreToolUse', kind: 'tool-start', projectRef: 'project-a', nativeTurnId: 'prompt-A',
    agentId: 'child-1', toolUseId: 'toolu_42', toolName: 'Bash',
  });
  assert.ok(!Object.hasOwn(adaptHook(sample('Stop', { turn_id: 'codex-only' }), projectRef), 'nativeTurnId'));
  assert.ok(!Object.hasOwn(adaptHook(sample('SessionEnd', { prompt_id: 'old' }), projectRef), 'nativeTurnId'));
  assert.equal(adaptHook(sample('SessionStart', { source: 'resume' }), projectRef).startSource, 'resume');
  assert.equal(adaptHook(sample('Stop', { stop_hook_active: false }), projectRef).stopHookActive, false);
  for (const raw of [null, sample('Interrupt'), sample('SubagentStop'), sample('Notification'),
    sample('ElicitationResult'), sample('Stop', { agent_id: [] }), sample('Stop', { prompt_id: 'bad scope' }),
    sample('Stop', { session_id: 'x'.repeat(257) })]) assert.equal(selectHookFields(raw), null);
  assert.equal(hookEvents.length, 9);
  assert.equal(claudeHookCapabilities.features.approvalWait.status, '미지원');
});

test('Claude의 승인과 MCP 입력은 발생만 기록하고 도구 결과·질문 본문에서 해소를 추정하지 않는다', () => {
  const store = createSessionStore();
  const decide = createNotificationPolicy();
  const notifications = [];
  const settings = { stop: true, approval: true, input: true, paused: false, details: false };
  let count = 0;
  const send = (name, extra = {}) => {
    const stamp = new Date(Date.UTC(2026, 0, 1) + ++count).toISOString();
    const observation = adaptHook(sample(name, { prompt_id: 'p1', ...extra }), projectRef);
    return store.apply({ ...observation, deliveryId: 'd-' + count, receivedAt: stamp, forwardedAt: stamp },
      { onApplied(event, context) {
        const notice = decide({ ...event, ...context, runId: 'mixed', displayName: 'Claude Code' }, settings);
        if (notice) notifications.push(notice);
      } });
  };
  send('UserPromptSubmit');
  const approval = send('PermissionRequest', { tool_name: 'Bash', tool_use_id: 'not-a-permission-id' }).session;
  assert.equal(approval.attention, 'approval');
  assert.equal(approval.waiting, 'unknown');
  assert.ok(!Object.hasOwn(approval.lastObservation, 'nativeRequestId'));
  assert.ok(!Object.hasOwn(approval.lastObservation, 'toolUseId'));
  const input = send('Elicitation', {
    mcp_server_name: 'test-mcp', message: 'private', url: 'private', elicitation_id: 'server-scoped-id',
    requested_schema: { secret: 'private' },
  }).session;
  assert.equal(input.attention, 'input');
  assert.equal(input.waiting, 'unknown');
  assert.ok(!Object.hasOwn(input.lastObservation, 'nativeRequestId'));
  assert.doesNotMatch(JSON.stringify(input), /private|test-mcp|server-scoped-id/u);
  send('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_1' });
  const failed = send('PostToolUseFailure', { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_1' }).session;
  assert.equal(failed.lastObservation.kind, 'tool-finish');
  assert.equal(failed.execution, 'working');
  send('PostToolUse', { tool_name: 'Bash', tool_use_id: 'toolu_2' });
  send('Stop', { last_assistant_message: 'Question?' });
  const [detail] = store.snapshot();
  assert.equal(detail.execution, 'unknown');
  assert.deepEqual(detail.requests.map(({ type, waiting, resolution }) => [type, waiting, resolution]),
    [['approval', 'unknown', 'unknown'], ['input', 'unknown', 'unknown']]);
  assert.deepEqual(notifications.map(notice => notice.type), ['approval', 'input', 'stop']);
  assert.equal(notifications[1].body.split(' · ').at(-1), '입력 요청');
});

test('같은 경로와 ID를 쓴 Codex·Claude와 다른 경로의 Claude 세션은 재전달·지연·종료를 분리한다', () => {
  const store = createSessionStore();
  const notices = [];
  let sequence = 0;
  function send(adapt, event, deliveryId, fields = {}) {
    const stamp = new Date(Date.UTC(2026, 0, 2) + ++sequence).toISOString();
    const observation = adapt(sample(event, fields), projectRef);
    return store.apply({ ...observation, deliveryId, forwardedAt: stamp, receivedAt: stamp },
      { onApplied: record => notices.push(record) });
  }
  send(adaptCodex, 'UserPromptSubmit', 'start', { turn_id: 'same' });
  send(adaptHook, 'UserPromptSubmit', 'start', { prompt_id: 'same' });
  send(adaptHook, 'UserPromptSubmit', 'other', { session_id: 'different', cwd: 'C:/workspace/other', prompt_id: 'same' });
  send(adaptCodex, 'PermissionRequest', 'same-receipt', { turn_id: 'same' });
  send(adaptHook, 'PermissionRequest', 'same-receipt', { prompt_id: 'same' });
  const duplicate = send(adaptHook, 'PermissionRequest', 'same-receipt', { prompt_id: 'same' });
  assert.equal(duplicate.disposition, 'duplicate');
  send(adaptHook, 'UserPromptSubmit', 'next', { prompt_id: 'next' });
  const historical = send(adaptHook, 'Stop', 'old', { prompt_id: 'same' });
  assert.equal(historical.disposition, 'historical');
  send(adaptHook, 'Elicitation', 'child', { agent_id: 'child-1', prompt_id: 'next' });
  send(adaptHook, 'Stop', 'final', { prompt_id: 'next' });
  send(adaptHook, 'SessionEnd', 'end');
  const sessions = store.snapshot({ now: Date.UTC(2026, 0, 2) + sequence });
  assert.equal(sessions.length, 3);
  const codex = sessions.find(item => item.toolId === 'codex');
  const claude = sessions.find(item => item.toolId === 'claude-code' && item.nativeSessionId === 'session-A');
  const other = sessions.find(item => item.nativeSessionId === 'different');
  assert.equal(codex.projectRef, claude.projectRef);
  assert.notEqual(other.projectRef, claude.projectRef);
  assert.equal(codex.attention, 'approval');
  assert.equal(codex.requests.length, 1);
  assert.equal(claude.execution, 'ended');
  assert.equal(other.execution, 'working');
  assert.deepEqual(notices.filter(item => item.kind === 'approval-signal').map(item => item.toolId), ['codex', 'claude-code']);
  assert.equal(notices.filter(item => item.kind === 'stop-signal').length, 1);
  assert.equal(notices.some(item => item.agentId), false);
});
