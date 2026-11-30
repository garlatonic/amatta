/** @type {Map<string, import('../../domain/observation.mjs').ObservationKind>} */
const kinds = new Map([
  ['SessionStart', 'session-start'],
  ['SessionEnd', 'session-end'],
  ['UserPromptSubmit', 'prompt-submit'],
  ['PreToolUse', 'tool-start'],
  ['PostToolUse', 'tool-finish'],
  ['PostToolUseFailure', 'tool-finish'],
  ['PermissionRequest', 'approval-signal'],
  ['Elicitation', 'input-signal'],
  ['Stop', 'stop-signal'],
]);

export const hookEvents = [...kinds.keys()];
export const claudeDisplayName = 'Claude Code';
export const claudeHookCapabilities = {
  toolId: 'claude-code', displayName: claudeDisplayName, channel: 'hook', adapterVersion: '0.1.0',
  validatedWith: { cliVersion: '2.1.332', environment: 'Windows PowerShell · --init-only 및 대화형 터미널 · 로컬 테스트 모델 응답' },
  features: {
    sessionRegistration: { status: '일부 지원', detail: '프로젝트 로컬 Hook으로 세션 시작·종료를 실수신했습니다. 대화 재개와 강제 종료는 미검증입니다.' },
    toolActivity: { status: '일부 지원', detail: '입력 제출과 MCP 도구 호출 전후를 실수신했습니다. 실패한 도구 호출은 합성 입력으로 검증했습니다.' },
    interrupt: { status: '미지원' },
    stopSignal: { status: '지원', detail: '대화형 터미널의 응답 표시와 Stop을 대조했습니다. 현재 진행 여부와 작업 성공은 미확인입니다.' },
    confirmedTurnEnd: { status: '미지원' },
    turnSuccess: { status: '미지원' },
    approvalOccurrence: { status: '일부 지원', detail: 'MCP 도구의 일회 승인 카드와 PermissionRequest를 대조했습니다. 다른 승인 종류는 미검증입니다.' },
    approvalWait: { status: '미지원' },
    requestResolution: { status: '미지원', detail: '승인 결정과 입력 응답을 개별 요청에 연결하지 않습니다.' },
    inputRequest: { status: '일부 지원', detail: 'MCP 입력 폼을 취소하거나 제출한 두 턴에서 Elicitation을 실수신했습니다. URL 입력과 AskUserQuestion 화면은 미검증입니다.' },
  },
};

function identifier(value) {
  return typeof value === 'string' && /^[\p{L}\p{N}._:-]{1,256}$/u.test(value);
}

// Both ends of the transport apply the same allowlist. Hook inputs may contain
// a transcript path, full messages, tool arguments, answers or authentication URLs.
export function selectHookFields(raw) {
  if (!raw || !kinds.has(raw.hook_event_name) || !identifier(raw.session_id)) return null;
  if ((raw.prompt_id !== undefined && !identifier(raw.prompt_id)) ||
      (raw.agent_id !== undefined && !identifier(raw.agent_id))) return null;
  const event = raw.hook_event_name;
  const fields = { hook_event_name: event, session_id: raw.session_id };
  if (typeof raw.cwd === 'string' && raw.cwd.length > 0 && raw.cwd.length <= 32767 &&
      !/[\u0000-\u001f]/u.test(raw.cwd)) fields.cwd = raw.cwd;
  // Session lifecycle events describe the session even if the previous prompt
  // is still present in the hook context at resume or shutdown.
  if (raw.prompt_id && event !== 'SessionStart' && event !== 'SessionEnd') fields.prompt_id = raw.prompt_id;
  if (raw.agent_id) fields.agent_id = raw.agent_id;
  const toolEvent = event === 'PreToolUse' || event === 'PostToolUse' || event === 'PostToolUseFailure';
  if ((toolEvent || event === 'PermissionRequest') && identifier(raw.tool_name)) fields.tool_name = raw.tool_name;
  if (toolEvent && identifier(raw.tool_use_id)) fields.tool_use_id = raw.tool_use_id;
  if (event === 'SessionStart' && ['startup', 'resume', 'clear', 'compact', 'fork'].includes(raw.source)) {
    fields.source = raw.source;
  }
  if (event === 'Stop' && typeof raw.stop_hook_active === 'boolean') fields.stop_hook_active = raw.stop_hook_active;
  return fields;
}

export function adaptHook(payload, projectReference) {
  const fields = selectHookFields(payload);
  if (!fields) return null;
  const observation = {
    toolId: claudeHookCapabilities.toolId, channel: claudeHookCapabilities.channel,
    adapterVersion: claudeHookCapabilities.adapterVersion, nativeSessionId: fields.session_id,
    sourceEvent: fields.hook_event_name, kind: kinds.get(fields.hook_event_name),
  };
  if (fields.cwd) observation.projectRef = projectReference(fields.cwd);
  if (fields.prompt_id) observation.nativeTurnId = fields.prompt_id;
  if (fields.agent_id) observation.agentId = fields.agent_id;
  if (fields.tool_name) observation.toolName = fields.tool_name;
  if (fields.tool_use_id) observation.toolUseId = fields.tool_use_id;
  if (fields.source) observation.startSource = fields.source;
  if ('stop_hook_active' in fields) observation.stopHookActive = fields.stop_hook_active;
  return observation;
}
