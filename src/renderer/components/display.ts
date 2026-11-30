import type { Capability, Observation, SessionIdentity, SessionSummary } from '../types';

export function sessionKey(session: SessionIdentity) {
  return JSON.stringify([session.toolId, session.sessionNamespace, session.nativeSessionId]);
}

export function shortId(id: string) {
  return id.length > 16 ? id.slice(0, 7) + '…' + id.slice(-5) : id;
}

export function projectName(session: SessionSummary) {
  const path = session.projectPath;
  if (path) {
    const segments = path.split(/[/\\]+/).filter(Boolean);
    return segments.at(-1) ?? path;
  }
  return session.projectRef ? '프로젝트 ' + shortId(session.projectRef) : '프로젝트 미확인';
}

export function toolName(session: SessionSummary, capabilities: Capability[]) {
  return capabilities.find(cap => cap.toolId === session.toolId && session.channels.includes(cap.channel))
    ?.displayName ?? session.toolId;
}

const timeFormat = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const clockFormat = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function timeText(value: string | null | undefined, compact = false) {
  if (!value) return '미확인';
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return '미확인';
  if (compact && time.toDateString() === new Date().toDateString()) return clockFormat.format(time);
  return timeFormat.format(time);
}

const eventNames: Record<string, string> = {
  'session-start': '세션 시작', 'session-end': '세션 종료',
  'prompt-submit': '입력 제출', 'tool-start': '도구 호출 시작', 'tool-finish': '도구 호출 종료',
  'approval-signal': '승인 요청 발생', 'stop-signal': '응답 종료 신호', interrupt: '중단 관측',
  'input-signal': '입력 요청 발생', 'input-request': '입력 요청', 'approval-request': '승인 요청', 'request-resolved': '요청 해소',
};

export function eventSummary(observation: Observation | null) {
  if (!observation) return '활동 근거 미확인';
  const label = eventNames[observation.kind] ?? observation.kind;
  return observation.toolName ? label + ' · ' + observation.toolName : label;
}

export const freshnessNames: Record<string, string> = {
  unverified: '상태 근거 미확인', recent: '최근 관측', stale: '오래된 관측',
};

export function needsAttention(session: SessionSummary) {
  return session.attention !== 'none';
}

export function recentTime(session: SessionSummary) {
  return Date.parse(session.lastReceivedAt ?? session.lastObservedAt ?? '') || 0;
}

export const featureNames: Record<string, string> = {
  sessionRegistration: '세션 등록', toolActivity: '도구 활동', interrupt: '중단 감지',
  stopSignal: '응답 종료 신호', confirmedTurnEnd: '응답 종료 확정', turnSuccess: '작업 성공 판정',
  approvalOccurrence: '승인 요청 발생', approvalWait: '승인 대기 판정', requestResolution: '요청 해소',
  inputRequest: '입력 요청 감지',
};
