// This is the renderer projection validated by desktop-state.mjs.
export interface Observation {
  kind: string;
  sourceEvent: string;
  sequence: number;
  receivedAt: string;
  toolId: string;
  channel: string;
  nativeSessionId: string;
  nativeTurnId?: string;
  agentId?: string;
  nativeRequestId?: string;
  toolName?: string;
  toolUseId?: string;
  disposition?: 'applied' | 'historical';
}

interface ScopeState {
  execution: 'working' | 'ended' | 'interrupted' | 'unknown';
  attention: 'approval' | 'input' | 'review' | 'none';
  waiting: 'confirmed' | 'unknown';
}

export interface Turn extends ScopeState {
  nativeTurnId?: string;
  agentId?: string;
  lastObservation: Observation;
}

export interface SessionRequest {
  sequence: number;
  type: 'approval' | 'input';
  receivedAt: string;
  nativeTurnId?: string;
  nativeRequestId?: string;
  agentId?: string;
  waiting: 'confirmed' | 'unknown' | 'no';
  resolution: 'resolved' | 'unknown';
  waitingObservedAt?: string;
}

export interface SessionSummary extends SessionIdentity, ScopeState {
  hasUnreadNotification?: boolean;
  channels: string[];
  currentTurnId: string | null;
  statusText: string;
  freshness: 'recent' | 'stale' | 'unverified';
  lastObservedAt: string | null;
  lastReceivedAt: string | null;
  lastObservation: Observation | null;
  projectRef?: string;
  projectPath?: string;
  latestActivity?: Observation;
  revision?: number;
  historyTruncated?: boolean;
  requestTrackingLimited?: boolean;
}

export interface Session extends SessionSummary {
  widgetReminderIds?: number[];
  recentActivity?: (Observation & { disposition: 'applied' | 'historical' })[];
  turns: Turn[];
  unassigned: Turn[];
  requests: SessionRequest[];
}

export interface Capability {
  toolId: string;
  channel: string;
  adapterVersion: string;
  displayName?: string;
  validatedWith: { cliVersion: string; environment: string };
  features: Record<string, { status: '지원' | '일부 지원' | '미지원' | '미검증'; detail?: string }>;
}

export interface SessionIdentity {
  toolId: string;
  sessionNamespace: string;
  nativeSessionId: string;
}

export interface OpenSession {
  id: number;
  identity: SessionIdentity;
}

export type ThemePreference = 'light' | 'dark' | 'system';
export type ProjectSetupCommands = Record<'codex' | 'claude-code', string>;
export type EditCommand = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll';

export interface WidgetAppearance {
  mode: 'simple' | 'character';
  image: string | null;
}

export type WidgetReaction = 'request' | 'stop';
export type PetPose = 'idle' | 'working' | 'approval' | 'input' | 'stop' | 'error' | 'sleepy' | 'sulking';

export interface WidgetState {
  pose: PetPose;
  noticeType?: 'approval' | 'input' | 'stop' | null;
  reaction: WidgetReaction | null;
  appearance: WidgetAppearance;
  connected: boolean;
  sessionCount: number;
  workingCount: number;
  attentionCount: number;
  requestCount: number;
  approvalCount: number;
  requestType: SessionRequest['type'] | 'mixed' | null;
  target: SessionIdentity | null;
}

export type DesktopState = { notificationFeed?: 'connected' | 'unsupported' | 'unavailable' } & (
  | { connection: 'connected'; runId?: string; evidence: 'live' | 'synthetic'; sessions: SessionSummary[];
      capabilities: Capability[]; sessionTrackingLimited?: boolean }
  | { connection: 'unavailable'; evidence: null; sessions: []; capabilities: []; message: string });

export interface NotificationSettings {
  paused: boolean;
  stop: boolean;
  approval: boolean;
  input: boolean;
}
