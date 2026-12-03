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

export function relativeTimeText(value: string | null) {
  const received = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(received)) return '미확인';
  const minutes = Math.floor((Date.now() - received) / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

const eventNames: Record<string, string> = {
  'session-start': '세션 시작', 'session-end': '세션 종료',
  'prompt-submit': '메시지 전송', 'tool-start': '도구 실행 시작', 'tool-finish': '도구 실행 종료',
  'approval-signal': '승인 요청', 'stop-signal': '응답 종료 신호', interrupt: '작업 중단',
  'work-resumed': '승인 대기 후 작업 재개',
  'input-signal': '입력 요청', 'input-request': '입력 대기', 'approval-request': '승인 대기', 'request-resolved': '요청 처리됨',
};

export function eventSummary(observation: Observation | null) {
  if (!observation) return '활동 기록 없음';
  const label = eventNames[observation.kind] ?? observation.kind;
  return observation.toolName ? label + ' · ' + observation.toolName : label;
}

export function needsAttention(session: SessionSummary) {
  return session.attention !== 'none';
}

export function attentionTone(attention: SessionSummary['attention']) {
  if (attention === 'none') return null;
  return attention === 'review' ? 'review' : 'attention';
}

export function attentionTextColor(total: number, requests: number) {
  if (requests > 0) return 'text-attention';
  return total > 0 ? 'text-review' : 'text-muted-foreground';
}

export function recentTime(session: SessionSummary) {
  return Date.parse(session.lastReceivedAt ?? session.lastObservedAt ?? '') || 0;
}

export const featureNames: Record<string, string> = {
  sessionRegistration: '세션 등록', toolActivity: '도구 활동', interrupt: '중단 감지',
  stopSignal: '응답 종료 신호', confirmedTurnEnd: '실제 응답 종료', turnSuccess: '작업 성공 여부',
  approvalOccurrence: '승인 요청', approvalWait: '승인 대기 여부', requestResolution: '요청 처리 여부',
  inputRequest: '입력 요청 감지',
};
