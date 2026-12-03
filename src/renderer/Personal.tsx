import amattaMark from './assets/amatta-mark.svg?no-inline';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bell } from 'lucide-react';
import { ConnectionStatus, SessionRow } from './App';
import { needsAttention, recentTime, sessionKey } from './components/display';
import PetSprite from './components/PetSprite';
import SessionDetail from './components/SessionDetail';
import { PetSpeech } from './components/Widget';
import { Button } from './components/ui/button';
import { TooltipProvider } from './components/ui/tooltip';
import type { DesktopState, PetPose, Session, SessionIdentity } from './types';
import './theme.css';
import './Personal.css';

interface Snapshot {
  state: DesktopState;
  pose: PetPose;
  workingCount: number;
  signalCount: number;
  hookManager: string;
  feed: string;
  cursor: number;
  notices: { id: number; runId: string; sequence: number; title: string; body: string; identity: SessionIdentity }[];
}

const access = location.hash.slice(1);
if (access) {
  history.replaceState(null, '', location.pathname);
  if (/^[a-f0-9]{64}$/.test(access)) sessionStorage.setItem('amatta.read', access);
}
const token = sessionStorage.getItem('amatta.read');
const reopen = 'Amatta 터미널에서 Enter를 눌러 이 창을 다시 열어 주세요.';
async function acknowledgeNotices({ toolId, sessionNamespace, nativeSessionId }: SessionIdentity, ids: number[]): Promise<boolean> {
  const params = new URLSearchParams({ toolId, sessionNamespace, nativeSessionId });
  for (const id of ids) params.append('id', String(id));
  const response = await fetch('/api/acknowledge-notices?' + params, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, redirect: 'error',
  });
  return response.ok && await response.json() === true;
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { headers: { Authorization: 'Bearer ' + token }, signal, redirect: 'error' });
  if (response.status === 401) throw new Error(reopen);
  if (!response.ok) throw new Error('대시보드에 다시 연결하는 중이에요.');
  return response.json();
}

function Personal() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState('');
  const [selection, select] = useState<string | null>(null);
  const [detail, setDetail] = useState<Session | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [permissionMessage, setPermissionMessage] = useState('');
  const [notify, setNotify] = useState(() => 'Notification' in window && Notification.permission === 'granted'
    && localStorage.getItem('amatta.notify') === 'on');

  async function toggleNotifications() {
    setPermissionMessage('');
    if (!notify && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') {
      setPermissionMessage('브라우저 주소창의 사이트 권한에서 알림을 허용해 주세요.');
      return;
    }
    localStorage.setItem('amatta.notify', notify ? 'off' : 'on');
    setNotify(!notify);
  }
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let cursor: number | null = null;
    async function poll() {
      try {
        const next = await read<Snapshot>('/api/state' + (cursor === null ? '' : '?after=' + cursor), controller.signal);
        if (controller.signal.aborted) return;
        cursor = next.cursor;
        setData(next);
        setFailure('');
        if (notify && Notification.permission === 'granted') {
          for (const notice of next.notices) {
            try {
              const popup = new Notification(notice.title, { body: notice.body, tag: 'amatta-' + notice.runId + '-' + notice.sequence });
              popup.onclick = () => { window.focus(); select(sessionKey(notice.identity)); popup.close(); };
            } catch { setPermissionMessage('브라우저에서 알림을 표시할 수 없어요.'); }
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setData(null);
        cursor = null;
        setFailure(error instanceof Error && error.message === reopen ? reopen : '연결이 끊겼어요. Amatta 터미널이 열려 있는지 확인해 주세요.');
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 1500);
    }
    if (token) void poll();
    else setFailure(reopen);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [notify]);

  const state = data?.state;
  const sessions = [...(state?.sessions ?? [])].sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a))
    || recentTime(b) - recentTime(a) || sessionKey(a).localeCompare(sessionKey(b)));
  const chosen = selection === null ? sessions[0] : sessions.find(session => sessionKey(session) === selection);
  const chosenKey = chosen ? sessionKey(chosen) : null;
  useEffect(() => { if (chosenKey) select(chosenKey); }, [chosenKey]);
  const { toolId, sessionNamespace, nativeSessionId } = chosen ?? {};
  const runId = state?.connection === 'connected' ? state.runId : null;
  useEffect(() => {
    setDetail(null);
    setDetailError(false);
    if (!toolId || !sessionNamespace || !nativeSessionId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ toolId, sessionNamespace, nativeSessionId });
    if (runId) params.set('runId', runId);
    let timer: number;
    async function refreshDetail() {
      try {
        const value = await read<Session | null>('/api/session?' + params, controller.signal);
        if (controller.signal.aborted) return;
        setDetail(value);
        setDetailError(!value);
      } catch {
        if (controller.signal.aborted) return;
        setDetail(null);
        setDetailError(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refreshDetail, 1500);
    }
    void refreshDetail();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [toolId, sessionNamespace, nativeSessionId, runId]);

  const connected = state?.connection === 'connected';
  const pose = data?.pose ?? (failure ? 'error' : 'idle');
  const request = ['approval', 'sulking', 'input'].includes(pose);
  const working = data?.workingCount ?? 0;
  const copyPath = (path: string) => navigator.clipboard.writeText(path);
  return <TooltipProvider><div className="desktop-shell personal-shell">
    <aside className="session-sidebar" aria-label="세션 목록">
      <header className="sidebar-brand"><span className="wordmark text-xl"><img className="brand-symbol" src={amattaMark} alt="" />Amatta</span></header>
      <div className="personal-pet" aria-label="여우 상태">
        <PetSpeech reaction={request ? 'request' : pose === 'stop' ? 'stop' : null} requestLabel={pose === 'input' ? '입력 요청' : '승인 요청'}
          connected={connected} requestCount={request ? data?.signalCount ?? 0 : 0} reviewCount={data?.signalCount ?? 0}
          workingCount={working} workingLabel={working ? <span>작업 중 {working}개</span> : null} error="" />
        <PetSprite image={null} pose={pose} label={{ idle: '대기', working: '작업 중', approval: '승인 요청', input: '입력 요청',
          stop: '응답 종료 신호', error: '연결 미확인', sleepy: '작업 중', sulking: '승인 요청' }[pose]} />
      </div>
      <div className="sidebar-title"><h2>세션 목록 <span>{connected ? sessions.length : '—'}</span></h2></div>
      <div className="sidebar-scroll"><ul className="sidebar-rows">{sessions.map(session =>
        <SessionRow key={sessionKey(session)} session={session} capabilities={state?.capabilities ?? []}
          selected={sessionKey(session) === chosenKey} onSelect={() => select(sessionKey(session))} />)}</ul></div>
      <footer className="sidebar-footer"><ConnectionStatus state={state ?? null} /></footer>
    </aside>
    <main className="shell-main">
      <header className="shell-context"><div className="workspace-column context-row">
        <strong className="text-sm">{chosen ? '세션 상세' : '세션'}</strong>
        {'Notification' in window && <Button variant="outline" size="sm" aria-pressed={notify}
          onClick={() => void toggleNotifications().catch(() => setPermissionMessage('알림 권한을 확인해 주세요.'))}>
          <Bell />{notify ? '브라우저 알림 끄기' : '브라우저 알림 켜기'}</Button>}
      </div></header>
      <div className="shell-content" id="workspace-content"><div className="workspace-column workspace-page">
        {permissionMessage && <p role="status" className="mb-4 text-sm">{permissionMessage}</p>}
        {notify && connected && data?.feed !== 'connected' && <p role="status" className="mb-4 text-sm">알림 수신 연결을 확인하고 있어요.</p>}
        {failure || !connected ? <p role="status">{failure || (state?.connection === 'unavailable' ? state.message : '수집기에 연결하는 중…')}</p>
          : chosen ? detail && sessionKey(detail) === chosenKey ? <SessionDetail session={detail} capabilities={state.capabilities}
            acknowledgeNotices={acknowledgeNotices} copyProjectPath={copyPath} />
            : <p role="status">{detailError ? '세션 기록을 다시 확인하고 있어요.' : '세션 기록을 읽는 중…'}</p>
          : selection !== null ? <section><h1 className="text-2xl font-semibold">선택한 세션을 찾을 수 없어요</h1>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => select(null)}>전체 보기</Button>
          </section> : <section><h1 className="text-2xl font-semibold">아직 연결된 세션이 없어요</h1>
            <p className="mt-3 text-sm">이미 연결한 프로젝트라면 Codex에서 메시지를 보내세요.</p>
            <details className="mt-6 text-sm"><summary className="cursor-pointer font-medium">새 프로젝트 연결하기</summary>
              <p className="mt-3">관찰할 프로젝트의 PowerShell에서 한 번 실행하세요.</p>
              <pre className="my-3 overflow-x-auto rounded-lg border bg-muted p-3 select-all"><code>{"node '" + data?.hookManager.replaceAll("'", "''") + "' install '.codex/hooks.json'"}</code></pre>
              <p>그 프로젝트에서 Codex를 다시 열고 <code>/hooks</code>에서 Amatta 명령을 검토하고 신뢰하세요.</p>
            </details></section>}
      </div></div>
    </main>
  </div></TooltipProvider>;
}

createRoot(document.getElementById('root')!).render(<Personal />);
