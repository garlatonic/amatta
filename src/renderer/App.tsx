import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity, Bell, BellOff, ChevronRight, CircleAlert, Clock3, Folder, Layers2, ListFilter, LoaderCircle,
  RefreshCw, Settings2, Terminal, Unplug, type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { Capability, DesktopState, NotificationSettings, OpenSession, SessionIdentity, SessionSummary } from './types';
import { attentionTextColor, attentionTone, eventSummary, needsAttention, projectName, recentTime, relativeTimeText, sessionKey, shortId, timeText, toolName } from './components/display';
import SessionDetail from './components/SessionDetail';
import Settings from './components/Settings';
import DesktopTitleBar from './components/DesktopTitleBar';
import amattaMark from './assets/amatta-mark.svg?no-inline';
import { useDashboardNavigation, type Filter } from './useDashboardNavigation';
import './App.css';

const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: '전체' }, { id: 'attention', label: '확인 필요' },
  { id: 'working', label: '작업 중' }, { id: 'ended', label: '종료' },
];

let nativeWindowVisible = false;
function subscribeVisibility(listener: () => void) {
  const unsubscribe = window.amatta.onDashboardVisibility(visible => {
    nativeWindowVisible = visible;
    listener();
  });
  document.addEventListener('visibilitychange', listener);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', listener);
  };
}
const documentVisible = () => nativeWindowVisible && document.visibilityState === 'visible';
const readSummary = () => window.amatta.readState();
const disconnected: DesktopState = {
  connection: 'unavailable', evidence: null, sessions: [], capabilities: [],
  message: '잠시 후 다시 연결해 주세요.',
};

function usePoll<T>(read: () => Promise<T>, enabled: boolean) {
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState(false);
  const retry = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    let timer: number | undefined;
    async function poll() {
      if (!active || pending) return;
      pending = true;
      window.clearTimeout(timer);
      try {
        const next = await read();
        if (active) {
          setValue(next);
          setFailed(false);
        }
      } catch {
        if (active) {
          setValue(undefined);
          setFailed(true);
        }
      } finally {
        pending = false;
        if (active) timer = window.setTimeout(poll, 1500);
      }
    }
    retry.current = poll;
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [read, enabled]);
  return { value, failed, retry: () => retry.current() };
}

function SummaryIndicator({ icon: Icon, label, description, value, color = 'text-muted-foreground' }: {
  icon: LucideIcon; label: string; description: string; value?: number | string; color?: string;
}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <span role="img" tabIndex={0} aria-label={label} className={'summary-indicator ' + color}>
        <Icon size={16} aria-hidden="true" />
        {value !== undefined && <span aria-hidden="true">{value}</span>}
      </span>
    </TooltipTrigger>
    <TooltipContent side="bottom" sideOffset={6} collisionPadding={12} className="max-w-64 leading-relaxed">
      <span className="block font-semibold">{label}</span>
      {description}
    </TooltipContent>
  </Tooltip>;
}

function Summary({ state, settings }: { state: DesktopState | null; settings: NotificationSettings | null }) {
  const sessions = state?.connection === 'connected' ? state.sessions : null;
  const observed = sessions?.filter(session => session.execution !== 'ended').length;
  const working = sessions?.filter(session => session.execution === 'working').length;
  const attention = sessions?.filter(needsAttention).length;
  const requests = sessions?.filter(session => session.attention === 'approval' || session.attention === 'input').length;
  const partial = state?.connection === 'connected' && state.sessionTrackingLimited;
  const paused = settings?.paused;
  return <section className="shell-summary text-xs" aria-label="세션 요약">
    <SummaryIndicator icon={Layers2} value={observed ?? '—'}
      label={observed === undefined ? '세션 수 미확인' : '세션 ' + observed + '개'}
      description={partial ? '목록에 보관된 세션 기준' : '종료된 세션 제외'} />
    <SummaryIndicator icon={Activity} value={working ?? '—'}
      label={working === undefined ? '작업 중인 세션 수 미확인' : '작업 중 ' + working + '개'}
      description="마지막 관측에서 작업 중인 세션" />
    <SummaryIndicator icon={CircleAlert} value={attention ?? '—'} color={attentionTextColor(attention ?? 0, requests ?? 0)}
      label={attention === undefined ? '확인할 세션 수 미확인' : '확인 필요 ' + attention + '개'}
      description={partial ? '목록에 보관된 세션 기준' : '승인 요청, 입력 요청, 응답 종료 신호가 있는 세션'} />
    <Separator orientation="vertical" className="summary-divider" />
    <SummaryIndicator icon={paused ? BellOff : Bell} value={paused === undefined ? '?' : undefined}
      label={paused === undefined ? '알림 설정 미확인' : paused ? '알림 일시 정지 중' : '알림 일시 정지 안 함'}
      description="설정에서 변경" />
  </section>;
}

export function ConnectionStatus({ state }: { state: DesktopState | null }) {
  const connected = state?.connection === 'connected';
  return <div className="shell-connection text-xs" role="status">
    <span className="connection-indicator" data-connected={connected} />
    <span>{state ? connected ? '수집기 연결됨' : '수집기 미연결' : '수집기 확인 중'}</span>
    {connected && state.evidence === 'synthetic' && <Badge variant="outline" className="source-mode">합성 데이터</Badge>}
  </div>;
}

function SidebarPageButton({ icon: Icon, label, current, collapsed, onClick }: {
  icon: LucideIcon; label: string; current: boolean; collapsed: boolean; onClick: () => void;
}) {
  return <Tooltip><TooltipTrigger asChild>
    <Button type="button" variant="ghost" className="shell-navigation-item" aria-label={label}
      aria-current={current ? 'page' : undefined} onClick={onClick}>
      <Icon size={17} aria-hidden="true" /><span>{label}</span>
    </Button>
  </TooltipTrigger>{collapsed && <TooltipContent side="right">{label}</TooltipContent>}</Tooltip>;
}

export function SessionRow({ session, capabilities, selected, onSelect }: {
  session: SessionSummary; capabilities: Capability[]; selected: boolean; onSelect: () => void;
}) {
  const badge = session.statusText;
  const tone = attentionTone(session.attention) ?? (session.execution === 'working' ? 'working' : 'neutral');
  const latest = session.latestActivity ?? session.lastObservation;
  const activity = (latest?.agentId ? '하위 작업 · ' : '') + (latest?.disposition === 'historical' ? '이력 · ' : '') + eventSummary(latest);
  // Keep extra detail next to the badge when the event already supplies its label.
  const activityDetail = badge === activity ? ''
    : activity.startsWith(badge + ' · ') ? activity.slice(badge.length + 3) : activity;
  const path = session.projectPath ?? '작업 경로 미확인';
  const tool = toolName(session, capabilities);
  return <li><Button variant="ghost" className="session-row" type="button" aria-pressed={selected} aria-description={session.statusText}
    aria-controls="workspace-content" onClick={onSelect} data-session-id={session.nativeSessionId} data-tool-id={session.toolId}>
    <Folder className="session-project-icon" size={16} aria-hidden="true" />
    <span className="session-name-line">
      <strong className="truncate" title={projectName(session)}>{projectName(session)}</strong>
      {session.hasUnreadNotification && <span className="session-unread-dot" role="img" aria-label="읽지 않은 알림" title="읽지 않은 알림" />}
      <time className="session-time text-xs" title={'마지막 수신 ' + timeText(session.lastReceivedAt)}
        dateTime={session.lastReceivedAt ?? undefined}>{relativeTimeText(session.lastReceivedAt)}</time></span>
    <span className="session-path truncate text-xs" title={path}>{path}</span>
    <span className="session-identity truncate text-xs" title={tool + ' · ' + session.nativeSessionId}>
      {tool} <span aria-hidden="true">·</span> <code>{shortId(session.nativeSessionId)}</code>
    </span>
    <span className="session-event text-xs">
      <Badge variant="outline" className="session-badge max-w-[70%] gap-1.5 bg-background" title={badge}>
        <span data-status-dot={tone} aria-hidden="true" />{badge}
      </Badge>
      {activityDetail && <span className="truncate" title={activity}>{activityDetail}</span>}
    </span>
    {session.freshness === 'unverified' && <span className="session-age text-xs"><Clock3 size={12} aria-hidden="true" />상태 기록 없음</span>}
  </Button></li>;
}

function EmptyState({ title, text, icon: Icon, action, onAction }: {
  title: string; text?: string; icon: LucideIcon; action?: string; onAction?: () => void;
}) {
  return <Empty className="shell-empty">
    <EmptyHeader className="items-start text-left">
      <EmptyMedia variant="icon"><Icon aria-hidden="true" /></EmptyMedia>
      <EmptyTitle><h1>{title}</h1></EmptyTitle>
      {text && <EmptyDescription>{text}</EmptyDescription>}
    </EmptyHeader>
    {action && <EmptyContent className="items-start"><Button type="button" variant="outline" size="sm" onClick={onAction}>
      {Icon === Unplug && <RefreshCw size={14} aria-hidden="true" />}{action}
    </Button></EmptyContent>}
  </Empty>;
}

function SelectedSession({ identity, runId, capabilities, showAll, terminalRunId }: {
  identity: SessionIdentity; runId: string | null; capabilities: Capability[]; showAll: () => void; terminalRunId?: string;
}) {
  const { toolId, sessionNamespace, nativeSessionId } = identity;
  const readDetail = useCallback(() => window.amatta.readSessionDetail({ toolId, sessionNamespace, nativeSessionId }, runId),
    [toolId, sessionNamespace, nativeSessionId, runId]);
  const { value, failed, retry } = usePoll(readDetail, true);
  if (failed) return <EmptyState icon={Unplug} title="세션 기록을 불러오지 못했어요"
    action="다시 읽기" onAction={retry} />;
  if (value === undefined) return <div role="status" className="text-sm text-muted-foreground">세션 기록을 불러오는 중…</div>;
  if (!value || sessionKey(value) !== sessionKey(identity)) {
    return <EmptyState icon={ListFilter} title="선택한 세션을 찾을 수 없어요"
      action="전체 보기" onAction={showAll} />;
  }
  return <SessionDetail session={value} capabilities={capabilities} terminalRunId={terminalRunId}
    acknowledgeNotices={window.amatta.acknowledgeWidgetReminder} />;
}

export default function App() {
  const windowVisible = useSyncExternalStore(subscribeVisibility, documentVisible);
  const summary = usePoll(readSummary, windowVisible);
  const state = summary.failed ? disconnected : summary.value ?? null;
  const { view, visit, rememberSelection, move, canGoBack, canGoForward } = useDashboardNavigation();
  const { page, filter, toolFilter, selectedKey } = view;
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [requested, setRequested] = useState<OpenSession | null>(null);
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);
  const pendingSettings = useRef(false);
  const settingsRevision = useRef(0);

  async function updateSettings(next?: Partial<NotificationSettings>) {
    if (pendingSettings.current) return;
    pendingSettings.current = true;
    setSettingsBusy(true);
    const revision = settingsRevision.current;
    try {
      const updated = next ? await window.amatta.writeSettings(next) : await window.amatta.readSettings();
      if (settingsRevision.current === revision) setSettings(updated);
      setSettingsError('');
    } catch {
      setSettingsError(next ? '설정을 저장하지 못했어요.' : '설정을 불러오지 못했어요.');
    } finally {
      pendingSettings.current = false;
      setSettingsBusy(false);
    }
  }
  useEffect(() => {
    const unsubscribe = window.amatta.onSettingsChanged(value => {
      settingsRevision.current++;
      setSettings(value);
      setSettingsError('');
    });
    void updateSettings();
    return unsubscribe;
  }, []);
  useEffect(() => {
    let active = true;
    let lastId = 0;
    function open(request: OpenSession | null) {
      if (!active || !request || request.id <= lastId) return;
      lastId = request.id;
      setRequested(request);
      visit({ selectedKey: sessionKey(request.identity), filter: 'all', toolFilter: '', page: 'sessions' });
    }
    const unsubscribe = window.amatta.onOpenSession(open);
    void window.amatta.takeOpenSession().then(open).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, [visit]);
  useEffect(() => {
    if (requested) void window.amatta.ackOpenSession(requested.id).catch(() => {});
  }, [requested]);

  const connected = state?.connection === 'connected';
  const sessions = connected ? state.sessions : [];
  const terminalRunId = connected && state.evidence === 'live' ? state.runId : undefined;
  const tools = new Map(sessions.map(session => [session.toolId, toolName(session, state?.capabilities ?? [])]));
  const visible = sessions.filter(session => {
    if (toolFilter && session.toolId !== toolFilter) return false;
    if (filter === 'attention') return needsAttention(session);
    if (filter === 'all') return true;
    return session.execution === filter;
  }).sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a))
    || recentTime(b) - recentTime(a) || sessionKey(a).localeCompare(sessionKey(b)));
  const missingSelection = connected && selectedKey !== null && !sessions.some(session => sessionKey(session) === selectedKey);
  const selected = visible.find(session => sessionKey(session) === selectedKey) ?? (requested || missingSelection ? undefined : visible[0]);
  const displayedKey = selected ? sessionKey(selected) : null;
  useEffect(() => {
    if (page === 'sessions' && displayedKey && displayedKey !== selectedKey) rememberSelection(displayedKey);
  }, [page, displayedKey, selectedKey, rememberSelection]);

  function chooseSession(session: SessionSummary) {
    setRequested(null);
    visit({ selectedKey: sessionKey(session), page: 'sessions' });
  }
  function changeFilter(value: string) {
    const next = filters.find(option => option.id === value);
    if (next) {
      setRequested(null);
      visit({ selectedKey: missingSelection ? null : selectedKey, filter: next.id, page: 'sessions' });
    }
  }
  function showAll() {
    setRequested(null);
    visit({ selectedKey: null, filter: 'all', toolFilter: '', page: 'sessions' });
  }
  function moveInHistory(offset: -1 | 1) {
    setRequested(null);
    move(offset);
  }
  const openSettings = () => visit({ page: 'settings' });

  return <TooltipProvider delayDuration={400}><div className="desktop-shell" data-sidebar={sidebarOpen ? 'open' : 'closed'}>
    <DesktopTitleBar sidebarOpen={sidebarOpen} toggleSidebar={() => setSidebarOpen(open => !open)}
      canGoBack={canGoBack} canGoForward={canGoForward} move={moveInHistory} openSettings={openSettings} />
    <aside className="session-sidebar" aria-label="세션 탐색">
      <header className="sidebar-brand">
        <span className="wordmark text-xl">
          <img className="brand-symbol" src={amattaMark} alt={sidebarOpen ? '' : 'Amatta'} />
          <span>Amatta</span>
        </span>
      </header>
      <div className="sidebar-navigation">
        <SidebarPageButton icon={Layers2} label="세션" current={page === 'sessions'} collapsed={!sidebarOpen} onClick={() => {
          setRequested(null);
          visit({ selectedKey: missingSelection ? null : selectedKey, page: 'sessions' });
        }} />
      </div>
      <section className="sidebar-list" id="session-list" aria-labelledby="session-list-title" inert={!sidebarOpen}>
        <div className="sidebar-title text-xs">
          <h2 id="session-list-title">세션 목록 {connected && <span>{visible.length}</span>}</h2>
          {sessions.length > 0 && <span title="확인 필요 우선 · 최근 활동순">확인 필요 우선</span>}
        </div>
        {sessions.length > 0 && <ToggleGroup type="single" value={filter} onValueChange={changeFilter}
          className="shell-filters" size="sm" aria-label="세션 필터">
          {filters.map(option => <ToggleGroupItem key={option.id} value={option.id} data-filter={option.id}>{option.label}</ToggleGroupItem>)}
        </ToggleGroup>}
        {(tools.size > 1 || toolFilter) && <ToggleGroup type="single" value={toolFilter || 'all'}
          aria-label="도구 필터" size="sm" className="mb-2 flex-wrap justify-start"
          onValueChange={value => {
            if (!value) return;
            setRequested(null);
            visit({ selectedKey: null, toolFilter: value === 'all' ? '' : value, page: 'sessions' });
          }}>
          <ToggleGroupItem value="all">모든 도구</ToggleGroupItem>
          {[...tools].sort(([a], [b]) => a.localeCompare(b)).map(([id, name]) =>
            <ToggleGroupItem key={id} value={id}>{name}</ToggleGroupItem>)}
        </ToggleGroup>}
        <div className="sidebar-scroll">
          {connected && state.sessionTrackingLimited && <p role="status" className="sidebar-notice text-xs">목록이 가득 차서 일부 세션만 보여요.</p>}
          {visible.length > 0 && state ? <ul className="sidebar-rows">
            {visible.map(session => <SessionRow key={sessionKey(session)} session={session} capabilities={state.capabilities}
              selected={page === 'sessions' && selected === session} onSelect={() => chooseSession(session)} />)}
          </ul> : <p className="sidebar-notice text-sm">{!connected ? '수집기 연결 대기 중' : sessions.length ? '표시할 세션 없음' : '아직 세션 없음'}</p>}
        </div>
      </section>
      <footer className="sidebar-footer">
        <Separator />
        <SidebarPageButton icon={Settings2} label="설정" current={page === 'settings'} collapsed={!sidebarOpen}
          onClick={openSettings} />
        <div className="sidebar-status" aria-hidden={!sidebarOpen}><ConnectionStatus state={state} /></div>
      </footer>
    </aside>
    <main className="shell-main">
      <header className="shell-context">
        <div className="workspace-column context-row">
          <div className="context-title text-sm">
            {page === 'settings' ? <><Settings2 size={15} aria-hidden="true" />설정</> :
              <><Activity size={15} aria-hidden="true" />세션{selected && <><ChevronRight size={13} aria-hidden="true" /><strong>세션 상세</strong></>}</>}
            {!sidebarOpen && <ConnectionStatus state={state} />}
          </div>
          <Summary state={state} settings={settings} />
        </div>
      </header>
      <div id="workspace-content" className="shell-content" key={page === 'sessions' ? displayedKey ?? 'sessions' : 'settings'} tabIndex={-1}>
        <div className="workspace-column workspace-page">
          {page === 'settings' ? <Settings state={state} settings={settings} busy={settingsBusy} error={settingsError}
            onRetry={() => void updateSettings()} onChange={value => void updateSettings(value)} /> :
            !state ? <EmptyState icon={LoaderCircle} title="수집기에 연결하는 중…" /> :
            !connected ? <EmptyState icon={Unplug} title="수집기에 연결할 수 없어요" text={state.message} action="다시 연결" onAction={summary.retry} /> :
            (requested || missingSelection) && !selected ? <EmptyState icon={ListFilter} title="선택한 세션을 찾을 수 없어요"
              action="전체 보기" onAction={showAll} /> :
            sessions.length === 0 ? <EmptyState icon={Terminal} title="아직 연결된 세션이 없어요" text="수집기가 첫 이벤트를 기다리고 있어요. 평소 Codex나 Claude Code를 쓰는 프로젝트를 연결해 보세요."
              action="프로젝트 연결 방법" onAction={openSettings} /> :
            !selected ? <EmptyState icon={ListFilter} title="필터에 맞는 세션이 없어요"
              action="전체 보기" onAction={showAll} /> :
            windowVisible && <SelectedSession key={state.runId ?? 'legacy'} identity={selected} runId={state.runId ?? null}
              capabilities={state.capabilities} showAll={showAll} terminalRunId={terminalRunId} />}
        </div>
      </div>
    </main>
  </div></TooltipProvider>;
}
