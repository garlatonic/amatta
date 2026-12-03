import { useEffect, useState } from 'react';
import { Activity, Bell, Check, Copy, Folder, Info, ListChecks, Terminal } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import TerminalFocusButton from './TerminalFocusButton';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Capability, Observation, Session, SessionIdentity, SessionRequest } from '../types';
import { attentionTone, eventSummary, featureNames, projectName, shortId, timeText, toolName } from './display';

export function CapabilityList({ capabilities }: { capabilities: Capability[] }) {
  if (!capabilities.length) {
    return <p className="text-sm text-muted-foreground">아직 지원 정보를 받지 못했어요.</p>;
  }
  return <div className="space-y-6">{capabilities.map(cap => (
    <div key={JSON.stringify([cap.toolId, cap.channel, cap.adapterVersion])} className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Terminal aria-hidden="true" className="size-4 text-muted-foreground" />
        <strong className="text-sm font-semibold">{cap.displayName ?? cap.toolId}</strong>
        <span className="text-xs text-muted-foreground">{cap.channel} · 어댑터 {cap.adapterVersion}</span>
      </div>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        검증 환경 · {cap.validatedWith.environment} · CLI {cap.validatedWith.cliVersion}
      </p>
      <dl className="mt-3 divide-y divide-border rounded-xl border border-border px-4">{Object.entries(cap.features).map(([key, item]) =>
        <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2.5">
          <dt className="text-sm">{featureNames[key] ?? key}</dt>
          <dd className="text-right">
            <Badge variant={item.status === '지원' ? 'secondary' : 'outline'} className="font-normal">{item.status}</Badge>
          </dd>
          {item.detail && <dd className="col-span-2 mt-1 text-xs leading-5 text-muted-foreground">{item.detail}</dd>}
        </div>)}</dl>
    </div>))}</div>;
}

function availableActivity(session: Session) {
  if (session.recentActivity) return session.recentActivity;
  const observations = new Map<number, Observation>();
  for (const item of [session.lastObservation, ...session.turns.map(turn => turn.lastObservation),
    ...session.unassigned.map(turn => turn.lastObservation)]) {
    if (item) observations.set(item.sequence, item);
  }
  return [...observations.values()].sort((left, right) => right.sequence - left.sequence);
}

function requestStatus(request: SessionRequest) {
  if (request.resolution === 'resolved') return '처리됨';
  if (request.waiting === 'confirmed') return '응답 대기 중';
  if (request.waiting === 'no') return '대기 종료';
  return null;
}

export function CapabilityAccordion({ capabilities }: { capabilities: Capability[] }) {
  return <Accordion type="single" collapsible>
    <AccordionItem value="capabilities" className="border-0">
      <AccordionTrigger className="items-center hover:no-underline">
        <span className="flex items-center gap-2"><ListChecks className="size-4 text-muted-foreground" aria-hidden="true" />감지할 수 있는 항목</span>
      </AccordionTrigger>
      <AccordionContent className="pt-1 pb-2"><CapabilityList capabilities={capabilities} /></AccordionContent>
    </AccordionItem>
  </Accordion>;
}

export default function SessionDetail({ session, capabilities, copyProjectPath, terminalRunId, acknowledgeNotices }: {
  session: Session; capabilities: Capability[]; copyProjectPath?: (path: string) => Promise<void>;
  terminalRunId?: string;
  acknowledgeNotices: (identity: SessionIdentity, ids: number[]) => Promise<boolean>;
}) {
  const [copyResult, setCopyResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  const caps = capabilities.filter(cap => cap.toolId === session.toolId && session.channels.includes(cap.channel));
  const requests = [...session.requests].sort((a, b) => b.sequence - a.sequence);
  const activity = availableActivity(session);
  const tone = attentionTone(session.attention);
  const StateIcon = tone ? Bell : session.execution === 'working' ? Activity : Info;
  useEffect(() => {
    const { toolId, sessionNamespace, nativeSessionId, widgetReminderIds } = session;
    if (!widgetReminderIds?.length) return;
    let frame = 0;
    const afterRender = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.visibilityState === 'visible' && document.hasFocus()) {
          void acknowledgeNotices({ toolId, sessionNamespace, nativeSessionId }, widgetReminderIds)
            .catch(() => {});
        }
      });
    };
    afterRender();
    window.addEventListener('focus', afterRender);
    document.addEventListener('visibilitychange', afterRender);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('focus', afterRender);
      document.removeEventListener('visibilitychange', afterRender);
    };
  }, [session, acknowledgeNotices]);

  useEffect(() => {
    if (copyResult === 'idle') return;
    const timer = window.setTimeout(() => setCopyResult('idle'), 3000);
    return () => window.clearTimeout(timer);
  }, [copyResult]);

  async function copyPath() {
    try {
      if (copyProjectPath && session.projectPath) {
        await copyProjectPath(session.projectPath);
        setCopyResult('copied');
      } else {
        const copied = await window.amatta.copyProjectPath([session.toolId, session.sessionNamespace, session.nativeSessionId]);
        setCopyResult(copied ? 'copied' : 'failed');
      }
    } catch {
      setCopyResult('failed');
    }
  }

  return <section id="session-detail" tabIndex={-1} aria-labelledby="detail-title" className="min-w-0 outline-none">
    <header>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 id="detail-title" className="min-w-0 text-3xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">{projectName(session)}</h1>
          <Badge variant="secondary" className="gap-1.5 font-medium">
            <Terminal aria-hidden="true" className="size-3.5" />{toolName(session, caps)}
          </Badge>
        </div>
        <TerminalFocusButton session={session} runId={terminalRunId} />
      </div>
      <div className="mt-2 flex min-w-0 items-center gap-2 text-muted-foreground">
        <Folder aria-hidden="true" className="size-4 shrink-0" />
        <span title={session.projectPath} className="min-w-0 text-xs leading-5 [overflow-wrap:anywhere]">
          {session.projectPath ?? '작업 경로 미확인'}
        </span>
        {session.projectPath && <Tooltip><TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" aria-label="경로 복사" onClick={copyPath}>
            {copyResult === 'copied' ? <Check /> : <Copy />}
          </Button>
        </TooltipTrigger><TooltipContent>경로 복사</TooltipContent></Tooltip>}
      </div>
      {copyResult !== 'idle' && <p role="status" className="mt-1 text-xs text-muted-foreground">
        {copyResult === 'copied' ? '경로를 복사했어요.' : '경로를 복사하지 못했어요.'}
      </p>}
    </header>

    <Alert role="note" className={'mt-5 ' + (tone ? 'tone-' + tone : 'border-border bg-muted/40')}>
      <StateIcon aria-hidden="true" />
      <AlertTitle className="line-clamp-none [overflow-wrap:anywhere]">{session.statusText}</AlertTitle>
      <AlertDescription>
        {session.lastObservedAt ? '마지막 상태 확인 ' + timeText(session.lastObservedAt) : '상태 기록 없음'}
      </AlertDescription>
    </Alert>

    <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3.5 text-sm sm:grid-cols-2">
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">세션 ID</dt><dd className="mt-1 [overflow-wrap:anywhere]">{session.nativeSessionId}</dd></div>
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">현재 턴</dt><dd className="mt-1 [overflow-wrap:anywhere]">{session.currentTurnId ?? '미확인'}</dd></div>
      <div><dt className="text-xs text-muted-foreground">수집 채널</dt><dd className="mt-1">{session.channels.join(' · ') || '미확인'}</dd></div>
      <div><dt className="text-xs text-muted-foreground">마지막 수신</dt><dd className="mt-1 tabular-nums">{timeText(session.lastReceivedAt)}</dd></div>
    </dl>

    <Separator className="my-6" />
    <section aria-labelledby="requests-heading">
      <h2 id="requests-heading" className="flex items-center gap-2 text-base font-semibold">요청 기록
        <span className="text-sm font-normal tabular-nums text-muted-foreground">{requests.length}</span>
      </h2>
      {session.requestTrackingLimited && <Alert role="note" className="mt-3">
        <Info aria-hidden="true" /><AlertTitle>보관 한도로 일부 요청의 상태를 확인할 수 없어요.</AlertTitle>
      </Alert>}
      {requests.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">
        {session.historyTruncated || session.requestTrackingLimited ? '남아 있는 요청 기록이 없어요.' : '아직 받은 요청이 없어요.'}</p> :
        <ul className="mt-2 divide-y divide-border">{requests.map(request => {
          const status = requestStatus(request);
          return <li key={request.sequence} className="py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <strong className="text-sm font-medium">{request.type === 'approval' ? '승인 요청' : '입력 요청'}</strong>
              <time className="text-xs tabular-nums text-muted-foreground" dateTime={request.receivedAt} title={timeText(request.receivedAt)}>{timeText(request.receivedAt, true)}</time>
            </div>
            {status && <p className="mt-1 text-sm">{status}</p>}
            <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
              턴 {request.nativeTurnId ? shortId(request.nativeTurnId) : '미확인'}
              {request.nativeRequestId && ' · 요청 ' + shortId(request.nativeRequestId)}
              {request.agentId && ' · 하위 작업 ' + shortId(request.agentId)}
            </p>
          </li>;
        })}</ul>}
    </section>

    <Separator className="my-6" />
    <section aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="flex items-center gap-2 text-base font-semibold">{session.recentActivity ? '최근 활동' : '턴별 마지막 활동'}
        {session.historyTruncated && <Badge variant="outline" className="font-normal">최근 기록만 표시</Badge>}
      </h2>
      {activity.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">아직 활동 기록이 없어요.</p> :
        <ol className="mt-4">{activity.map(item => <li key={item.sequence}
          className="relative pl-5 pb-4 before:absolute before:top-2 before:bottom-0 before:left-[3px] before:w-px before:bg-border last:pb-0 last:before:hidden">
          <span aria-hidden="true" className="absolute top-1.5 left-0 size-[7px] rounded-full bg-muted-foreground ring-3 ring-background" />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <strong className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{eventSummary(item)}</strong>
            <time className="text-xs tabular-nums text-muted-foreground" dateTime={item.receivedAt} title={timeText(item.receivedAt)}>{timeText(item.receivedAt, true)}</time>
          </div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{item.sourceEvent}
            {item.disposition === 'historical' && ' · 현재 상태에 반영되지 않은 기록'}
            {item.nativeTurnId && ' · 턴 ' + shortId(item.nativeTurnId)}
            {item.agentId && ' · 하위 작업 ' + shortId(item.agentId)}
          </p>
        </li>)}</ol>}
    </section>

    <Separator className="mt-6" />
    <CapabilityAccordion capabilities={caps} />
  </section>;
}
