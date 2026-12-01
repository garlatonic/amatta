import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity, Bell, BellOff, ChevronRight, CircleAlert, Clock3, Folder, Layers2, ListFilter, LoaderCircle,
  PanelLeftClose, PanelLeftOpen, RefreshCw, Settings2, Terminal, Unplug, type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { Capability, DesktopState, NotificationSettings, OpenSession, SessionIdentity, SessionSummary } from './types';
import { eventSummary, freshnessNames, needsAttention, projectName, recentTime, sessionKey, shortId, timeText, toolName } from './components/display';
import SessionDetail from './components/SessionDetail';
import Settings from './components/Settings';
import './App.css';

type Filter = 'all' | 'attention' | 'working' | 'ended';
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
  message: '데스크톱 연결을 확인한 뒤 다시 시도하세요.',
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

function SummaryIndicator({ icon: Icon, label, description, value, highlighted }: {
  icon: LucideIcon; label: string; description: string; value?: number | string; highlighted?: boolean;
}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <span role="img" tabIndex={0} aria-label={label} className="summary-indicator" data-highlighted={highlighted}>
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
  const attention = sessions?.filter(needsAttention).length;
  const partial = state?.connection === 'connected' && state.sessionTrackingLimited;
  const paused = settings?.paused;
  return <section className="shell-summary text-xs" aria-label="관측 요약">
    <SummaryIndicator icon={Layers2} value={observed ?? '—'}
      label={'관측 중인 세션 ' + (observed === undefined ? '미확인' : observed + '개')}
      description={partial ? '보관 중인 세션에서 집계한 수입니다. 일부 세션은 보관 한도로 제외됐습니다.' : '세션 종료가 관측된 항목은 집계에서 제외합니다.'} />
    <SummaryIndicator icon={CircleAlert} value={attention ?? '—'} highlighted={Boolean(attention)}
      label={'확인 필요 ' + (attention === undefined ? '미확인' : attention + '개')}
      description={partial ? '보관 중인 세션 가운데 요청이나 응답 종료 신호를 확인할 세션 수입니다.' : '요청이나 응답 종료 신호를 확인할 세션 수입니다.'} />
    <Separator orientation="vertical" className="summary-divider" />
    <SummaryIndicator icon={paused ? BellOff : Bell} value={paused === undefined ? '?' : undefined}
      label={'알림 일시 정지 ' + (paused === undefined ? '미확인' : paused ? '켬' : '꺼짐')}
      description="설정에 저장된 전체 알림 일시 정지 상태입니다." />
  </section>;
}

function ConnectionStatus({ state }: { state: DesktopState | null }) {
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

function SessionRow({ session, capabilities, selected, onSelect }: {
  session: SessionSummary; capabilities: Capability[]; selected: boolean; onSelect: () => void;
}) {
  const badge = session.statusText.split(' · ')[0];
  const tone = needsAttention(session) ? 'attention' : session.execution === 'working' ? 'working' : 'neutral';
  const latest = session.latestActivity ?? session.lastObservation;
  const activity = (latest?.agentId ? '하위 작업 · ' : '') + (latest?.disposition === 'historical' ? '이력 · ' : '') + eventSummary(latest);
  // Keep extra detail next to the badge when the event already supplies its label.
  const activityDetail = badge === activity || badge === activity + ' 관측' ? ''
    : activity.startsWith(badge + ' · ') ? activity.slice(badge.length + 3) : activity;
  const path = session.projectPath ?? '작업 경로 미확인';
  const tool = toolName(session, capabilities);
  const observedTime = timeText(session.lastReceivedAt, true);
  const freshness = freshnessNames[session.freshness];
  return <li><Button variant="ghost" className="session-row" type="button" aria-pressed={selected} aria-description={session.statusText}
    aria-controls="workspace-content" onClick={onSelect} data-session-id={session.nativeSessionId} data-tool-id={session.toolId}>
    <Folder className="session-project-icon" size={16} aria-hidden="true" />
    <span className="session-name-line">
      <strong className="truncate" title={projectName(session)}>{projectName(session)}</strong>
      <time className="session-time text-xs" title={freshness + ' · 마지막 수신 ' + timeText(session.lastReceivedAt)}
        dateTime={session.lastReceivedAt ?? undefined}>{observedTime}</time></span>
    <span className="session-path truncate text-xs" title={path}>{path}</span>
    <span className="session-identity truncate text-xs" title={tool + ' · ' + session.nativeSessionId}>
      {tool} <span aria-hidden="true">·</span> <code>{shortId(session.nativeSessionId)}</code>
    </span>
    <span className="session-event text-xs">
      <Badge variant="outline" className={'session-badge tone-' + tone} title={session.statusText}>{badge}</Badge>
      {activityDetail && <span className="truncate" title={activity}>{activityDetail}</span>}
    </span>
    {session.freshness !== 'recent' && <span className="session-age text-xs"><Clock3 size={12} aria-hidden="true" />{freshness}</span>}
  </Button></li>;
}

function EmptyState({ title, text, icon: Icon, action, onAction }: {
  title: string; text: string; icon: LucideIcon; action?: string; onAction?: () => void;
}) {
  return <Empty className="shell-empty">
    <EmptyHeader className="items-start text-left">
      <EmptyMedia variant="icon"><Icon aria-hidden="true" /></EmptyMedia>
      <EmptyTitle><h1>{title}</h1></EmptyTitle>
      <EmptyDescription>{text}</EmptyDescription>
    </EmptyHeader>
    {action && <EmptyContent className="items-start"><Button type="button" variant="outline" size="sm" onClick={onAction}>
      {Icon === Unplug && <RefreshCw size={14} aria-hidden="true" />}{action}
    </Button></EmptyContent>}
  </Empty>;
}

function SelectedSession({ identity, runId, capabilities, showAll }: {
  identity: SessionIdentity; runId: string | null; capabilities: Capability[]; showAll: () => void;
}) {
  const { toolId, sessionNamespace, nativeSessionId } = identity;
  const readDetail = useCallback(() => window.amatta.readSessionDetail({ toolId, sessionNamespace, nativeSessionId }, runId),
    [toolId, sessionNamespace, nativeSessionId, runId]);
  const { value, failed, retry } = usePoll(readDetail, true);
  if (failed) return <EmptyState icon={Unplug} title="세션 상세를 읽을 수 없습니다" text="선택한 세션의 기록을 다시 조회하세요."
    action="다시 읽기" onAction={retry} />;
  if (value === undefined) return <div role="status" className="text-sm text-muted-foreground">세션 상세를 읽는 중입니다.</div>;
  if (!value || sessionKey(value) !== sessionKey(identity)) {
    return <EmptyState icon={ListFilter} title="선택한 세션을 찾을 수 없습니다"
      text="현재 수집기의 보관 목록에서 이 세션을 확인할 수 없습니다." action="전체 보기" onAction={showAll} />;
  }
  return <SessionDetail session={value} capabilities={capabilities} />;
}

export default function App() {
  const windowVisible = useSyncExternalStore(subscribeVisibility, documentVisible);
  const summary = usePoll(readSummary, windowVisible);
  const state = summary.failed ? disconnected : summary.value ?? null;
  const [page, setPage] = useState<'sessions' | 'settings'>('sessions');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [toolFilter, setToolFilter] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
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
      setSettingsError(next ? '설정을 저장하지 못했습니다.' : '설정을 읽지 못했습니다.');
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
      setSelectedKey(sessionKey(request.identity));
      setFilter('all');
      setToolFilter('');
      setPage('sessions');
    }
    const unsubscribe = window.amatta.onOpenSession(open);
    void window.amatta.takeOpenSession().then(open).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (requested) void window.amatta.ackOpenSession(requested.id).catch(() => {});
  }, [requested]);

  const connected = state?.connection === 'connected';
  const sessions = connected ? state.sessions : [];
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
  useEffect(() => { if (displayedKey) setSelectedKey(displayedKey); }, [displayedKey]);

  function chooseSession(session: SessionSummary) {
    setRequested(null);
    setSelectedKey(sessionKey(session));
    setPage('sessions');
  }
  function changeFilter(value: string) {
    const next = filters.find(option => option.id === value);
    if (next) {
      setRequested(null);
      if (missingSelection) setSelectedKey(null);
      setFilter(next.id);
      setPage('sessions');
    }
  }
  function showAll() {
    setRequested(null);
    setSelectedKey(null);
    setFilter('all');
    setToolFilter('');
  }
  const sidebarAction = sidebarOpen ? '사이드바 접기' : '사이드바 열기';
  const SidebarIcon = sidebarOpen ? PanelLeftClose : PanelLeftOpen;

  return <TooltipProvider delayDuration={400}><div className="desktop-shell" data-sidebar={sidebarOpen ? 'open' : 'closed'}>
    <aside className="session-sidebar" aria-label="세션 탐색">
      <header className="sidebar-brand">
        <span className="wordmark text-xl" aria-hidden={!sidebarOpen}><span className="brand-symbol"><Terminal size={19} strokeWidth={2.1} aria-hidden="true" /></span><span>Amatta</span></span>
        <Tooltip><TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="sidebar-trigger" aria-label={sidebarAction}
            aria-controls="session-list" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)} data-sidebar-trigger>
            <SidebarIcon size={17} aria-hidden="true" />
          </Button>
        </TooltipTrigger><TooltipContent side="right">{sidebarAction}</TooltipContent></Tooltip>
      </header>
      <div className="sidebar-navigation">
        <SidebarPageButton icon={Layers2} label="세션" current={page === 'sessions'} collapsed={!sidebarOpen} onClick={() => {
          setRequested(null);
          if (missingSelection) setSelectedKey(null);
          setPage('sessions');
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
            setSelectedKey(null);
            setToolFilter(value === 'all' ? '' : value);
            setPage('sessions');
          }}>
          <ToggleGroupItem value="all">모든 도구</ToggleGroupItem>
          {[...tools].sort(([a], [b]) => a.localeCompare(b)).map(([id, name]) =>
            <ToggleGroupItem key={id} value={id}>{name}</ToggleGroupItem>)}
        </ToggleGroup>}
        <div className="sidebar-scroll">
          {connected && state.sessionTrackingLimited && <p role="status" className="sidebar-notice text-xs">세션 보관 한도로 일부 세션이 목록에서 제외됐습니다.</p>}
          {visible.length > 0 && state ? <ul className="sidebar-rows">
            {visible.map(session => <SessionRow key={sessionKey(session)} session={session} capabilities={state.capabilities}
              selected={page === 'sessions' && selected === session} onSelect={() => chooseSession(session)} />)}
          </ul> : <p className="sidebar-notice text-sm">{!connected ? '수집기 연결 대기 중' : sessions.length ? '표시할 세션 없음' : '관측된 세션 없음'}</p>}
        </div>
      </section>
      <footer className="sidebar-footer">
        <Separator />
        <SidebarPageButton icon={Settings2} label="설정" current={page === 'settings'} collapsed={!sidebarOpen}
          onClick={() => setPage('settings')} />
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
            !state ? <EmptyState icon={LoaderCircle} title="수집기를 확인하고 있습니다" text="로컬 수집기의 응답을 기다리는 중입니다." /> :
            !connected ? <EmptyState icon={Unplug} title="수집기에 연결할 수 없습니다" text={state.message} action="다시 연결" onAction={summary.retry} /> :
            (requested || missingSelection) && !selected ? <EmptyState icon={ListFilter} title="선택한 세션을 찾을 수 없습니다" text="현재 수집기의 보관 목록에서 이 세션을 확인할 수 없습니다."
              action="전체 보기" onAction={showAll} /> :
            sessions.length === 0 ? <EmptyState icon={Terminal} title="연결된 세션이 없습니다" text="터미널에서 Hook을 연결한 코딩 CLI 세션을 시작하세요."
              action="연동 설정 확인" onAction={() => setPage('settings')} /> :
            !selected ? <EmptyState icon={ListFilter} title="필터에 맞는 세션이 없습니다" text="전체 목록에서 다른 세션을 확인할 수 있습니다."
              action="전체 보기" onAction={showAll} /> :
            windowVisible && <SelectedSession key={state.runId ?? 'legacy'} identity={selected} runId={state.runId ?? null}
              capabilities={state.capabilities} showAll={showAll} />}
        </div>
      </div>
    </main>
  </div></TooltipProvider>;
}
