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
    sessionRegistration: { status: '일부 지원', detail: '프로젝트에 설치한 Hook으로 세션 시작과 종료를 확인했어요. 대화 재개와 강제 종료는 아직 확인하지 못했어요.' },
    toolActivity: { status: '일부 지원', detail: '메시지 전송과 MCP 도구 실행의 시작과 끝을 터미널에서 확인했어요. 도구가 실패한 경우는 테스트용 데이터로 확인했어요.' },
    interrupt: { status: '미지원' },
    stopSignal: { status: '지원', detail: '터미널에 응답이 표시됐을 때 Stop 신호를 받았어요. 작업이 계속되는지, 성공했는지는 이 신호로 알 수 없어요.' },
    confirmedTurnEnd: { status: '미지원' },
    turnSuccess: { status: '미지원' },
    approvalOccurrence: { status: '일부 지원', detail: 'MCP 도구에서 일회 승인 카드가 떴을 때 PermissionRequest 신호를 받았어요. 다른 종류의 승인은 아직 확인하지 못했어요.' },
    approvalWait: { status: '미지원' },
    requestResolution: { status: '미지원', detail: '각 승인·입력 요청이 처리됐는지는 알 수 없어요.' },
    inputRequest: { status: '일부 지원', detail: 'MCP 입력 폼을 취소한 턴과 제출한 턴 모두 Elicitation 신호를 받았어요. URL 입력과 AskUserQuestion 화면은 아직 확인하지 못했어요.' },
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
