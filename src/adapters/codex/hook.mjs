/** @type {Map<string, import('../../domain/observation.mjs').ObservationKind>} */
const kinds = new Map([
  ['SessionStart', 'session-start'],
  ['SessionEnd', 'session-end'],
  ['UserPromptSubmit', 'prompt-submit'],
  ['PermissionRequest', 'approval-signal'],
  ['PreToolUse', 'tool-start'],
  ['PostToolUse', 'tool-finish'],
  ['Stop', 'stop-signal'],
  ['Interrupt', 'interrupt'],
]);

export const hookEvents = [...kinds.keys()];
export const codexDisplayName = 'Codex CLI';

// Scope of the observed CLI integration. This describes the adapter, not a running session.
export const codexHookCapabilities = {
  toolId: 'codex',
  channel: 'hook',
  adapterVersion: '0.1.0',
  validatedWith: { cliVersion: '0.172.0', environment: 'Windows PowerShell' },
  features: {
    sessionRegistration: { status: '일부 지원', detail: '같은 폴더의 두 세션과 서로 다른 세 프로젝트의 동시 세션을 구분해요. 세 터미널을 닫은 뒤 각각 세션 종료 신호를 확인했어요. 강제 종료만으로는 종료를 판정할 수 없어요.' },
    toolActivity: { status: '지원', detail: '메시지를 보낼 때, 도구 실행이 시작되거나 끝날 때 신호를 받아요.' },
    interrupt: { status: '지원', detail: '터미널에서 Esc로 작업을 중단했을 때 해당 턴의 중단 신호를 확인했어요.' },
    stopSignal: { status: '지원' },
    confirmedTurnEnd: { status: '미지원' },
    turnSuccess: { status: '미지원' },
    approvalOccurrence: { status: '일부 지원', detail: '파일 생성 명령에서 승인 카드가 뜰 때 요청 신호를 한 번 확인했어요. 파일 패치와 추가 권한 요청은 아직 확인하지 못했어요.' },
    approvalWait: { status: '미지원', detail: 'Hook은 승인 선택을 알려 주지 않아요. Windows 로컬 공유 서버에서 같은 세션의 승인 대기와 작업 재개를 관측하면 작업 중으로 표시해요.' },
    requestResolution: { status: '미지원' },
    inputRequest: { status: '미지원', detail: 'Plan 모드의 선택형 질문에서는 도구 실행의 시작과 끝만 확인할 수 있어요.' },
  },
};

function isIdentifier(value) {
  return typeof value === 'string' && /^[\p{L}\p{N}._:-]{1,256}$/u.test(value);
}

// Shared by the forwarder (before transport) and the collector (before output).
export function selectHookFields(raw) {
  if (!raw || !kinds.has(raw.hook_event_name) || !isIdentifier(raw.session_id)) {
    return null;
  }
  // Dropping a malformed scope would incorrectly attribute the event to its parent.
  for (const value of [raw.agent_id, raw.turn_id]) {
    if (value != null && !isIdentifier(value)) return null;
  }
  const event = raw.hook_event_name;
  const fields = { hook_event_name: event, session_id: raw.session_id };
  if (typeof raw.cwd === 'string' && raw.cwd.length > 0 && raw.cwd.length <= 32767
      && !/[\u0000-\u001f]/u.test(raw.cwd)) {
    fields.cwd = raw.cwd;
  }
  if (raw.turn_id != null) fields.turn_id = raw.turn_id;
  if (raw.agent_id != null) fields.agent_id = raw.agent_id;
  const toolEvent = event === 'PreToolUse' || event === 'PostToolUse';
  if ((toolEvent || event === 'PermissionRequest') && isIdentifier(raw.tool_name)) {
    fields.tool_name = raw.tool_name;
  }
  if (toolEvent && isIdentifier(raw.tool_use_id)) fields.tool_use_id = raw.tool_use_id;
  if (event === 'Stop' && typeof raw.stop_hook_active === 'boolean') {
    fields.stop_hook_active = raw.stop_hook_active;
  }
  if (event === 'SessionStart' && ['startup', 'resume', 'clear', 'compact', 'fork'].includes(raw.source)) {
    fields.source = raw.source;
  }
  return fields;
}

export function adaptHook(payload, projectReference) {
  const fields = selectHookFields(payload);
  if (!fields) return null;
  const observation = {
    toolId: codexHookCapabilities.toolId,
    channel: codexHookCapabilities.channel,
    adapterVersion: codexHookCapabilities.adapterVersion,
    nativeSessionId: fields.session_id,
    sourceEvent: fields.hook_event_name,
    kind: kinds.get(fields.hook_event_name),
  };
  if (fields.cwd) observation.projectRef = projectReference(fields.cwd);
  if (fields.turn_id) observation.nativeTurnId = fields.turn_id;
  if (fields.agent_id) observation.agentId = fields.agent_id;
  if (fields.tool_name) observation.toolName = fields.tool_name;
  if (fields.tool_use_id) observation.toolUseId = fields.tool_use_id;
  if ('stop_hook_active' in fields) observation.stopHookActive = fields.stop_hook_active;
  if (fields.source) observation.startSource = fields.source;
  return observation;
}
