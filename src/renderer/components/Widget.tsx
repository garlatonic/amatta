import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactElement } from 'react';
import { ArrowUpRight, Check, CircleAlert, ClipboardCheck, Cog, Ellipsis, Layers2, Pencil, Terminal, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WidgetReaction, WidgetState } from '../types';
import PetSprite from './PetSprite';
import { attentionTextColor } from './display';

export function PetSpeech({ reaction, requestLabel, connected, requestCount, reviewCount, workingCount, workingLabel, error }: {
  reaction: WidgetReaction | null;
  requestLabel: string;
  connected: boolean;
  requestCount: number;
  reviewCount: number;
  workingCount: number;
  workingLabel: ReactElement | null;
  error: string;
}) {
  const kind = error ? 'error' : !connected ? 'unknown' : reaction ?? (requestCount > 0 ? 'attention' : workingLabel ? 'working' : 'idle');
  const text = {
    request: requestLabel, stop: '응답 종료 신호', attention: requestLabel,
    working: workingLabel, idle: '대기', unknown: '연결 확인 중', error: '창 열기 오류',
  };
  const sparkles = kind === 'request' ? 'amber' : kind === 'stop' ? 'green' : null;
  const parallelWork = workingCount > 0 && ['attention', 'request', 'stop'].includes(kind);
  const isRequest = kind === 'attention' || kind === 'request';
  const tone = isRequest ? requestLabel === '입력 요청' ? 'input' : 'approval' : kind;
  const Icon = { idle: Ellipsis, working: Cog, approval: ClipboardCheck, input: Pencil,
    stop: Check, unknown: TriangleAlert, error: TriangleAlert, request: ClipboardCheck, attention: ClipboardCheck }[tone];
  const count = isRequest ? requestCount : kind === 'stop' ? reviewCount : 0;
  return <span className="widget-pet-speech" data-widget-speech={kind} data-tone={tone} data-parallel={parallelWork || undefined} aria-hidden="true">
    <span className="widget-signal-line"><Icon className="widget-signal-icon" />{text[kind]}
      {count > 0 && <b data-widget-badge={isRequest ? 'attention' : 'review'}>{count}</b>}
    </span>
    {parallelWork && <span className="widget-parallel-work">작업 중 {workingCount}개</span>}
    {sparkles && <span data-widget-sparkles={sparkles}>
      <i className="widget-pet-star" /><i className="widget-pet-star" /><i className="widget-pet-star" />
    </span>}
  </span>;
}

export default function Widget() {
  const [state, setState] = useState<WidgetState | null>(null);
  const [openError, setOpenError] = useState('');
  const gesture = useRef<{ id: number; x: number; y: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => {
    let current = true;
    let receivedChange = false;
    const unsubscribe = window.amattaWidget.onStateChanged(next => {
      receivedChange = true;
      setState(next);
      setOpenError('');
    });
    void window.amattaWidget.readState().then(initial => {
      if (current && !receivedChange) setState(initial);
    }).catch(() => {});
    return () => {
      current = false;
      unsubscribe();
      if (gesture.current) {
        gesture.current = null;
        void window.amattaWidget.setDragPhase('end').catch(() => {});
      }
    };
  }, []);

  const connected = state?.connected === true;
  const observed = connected ? state.sessionCount : '—';
  const attention = connected ? state.attentionCount : '—';
  const workingCount = connected ? state.workingCount : 0;
  const workingSuffix = workingCount > 1 ? ` (${workingCount}개)` : '';
  const workingLabel = workingCount > 0 ? <span>작업중<span data-working-dots aria-hidden="true">
    <span>.</span><span>.</span><span>.</span>
  </span>{workingSuffix}</span> : null;
  const counts = connected ? `세션 ${observed}개, 확인 필요 ${attention}개` : '수집기 연결 미확인';
  const action = state?.target ? '세션 상세 열기' : '대시보드 열기';
  async function openDashboard() {
    try {
      const opened = await window.amattaWidget.openSession(state?.target ?? null);
      setOpenError(opened ? '' : '선택한 세션을 찾을 수 없어요.');
    } catch {
      setOpenError('대시보드를 열 수 없어요.');
    }
  }
  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id: event.pointerId, x: event.screenX, y: event.screenY, dragged: false };
    suppressClick.current = false;
    void window.amattaWidget.setDragPhase('start', { x: event.clientX, y: event.clientY }).catch(() => {});
  }
  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    if (!active.dragged && Math.hypot(event.screenX - active.x, event.screenY - active.y) < 5) return;
    active.dragged = true;
    void window.amattaWidget.setDragPhase('move').catch(() => {});
  }
  function finishPointer(event: PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    if (!active.dragged && event.type === 'pointerup') pointerMove(event);
    suppressClick.current = active.dragged || event.type !== 'pointerup';
    gesture.current = null;
    void window.amattaWidget.setDragPhase('end').catch(() => {});
  }
  function activate(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail > 0 && suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    void openDashboard();
  }
  const interactions = {
    onPointerDown: pointerDown, onPointerMove: pointerMove, onPointerUp: finishPointer,
    onPointerCancel: finishPointer, onLostPointerCapture: finishPointer, onClick: activate,
    'aria-description': '위젯을 끌어서 옮길 수 있어요.',
  };
  const label = [counts, workingLabel && '작업중' + workingSuffix, action].filter(Boolean).join(' · ');
  if (state?.appearance.mode === 'character') {
    const { reaction } = state;
    const requestType = reaction === 'request' ? state.noticeType : state.requestType;
    const requestLabel = requestType === 'approval' ? '승인 요청' : requestType === 'input' ? '입력 요청' : '요청';
    const count = requestType === 'approval' ? state.approvalCount
      : requestType === 'input' ? state.requestCount - state.approvalCount : state.requestCount;
    const signal = reaction === 'stop' ? '응답 종료 신호'
      : reaction === 'request' || state.requestCount > 0 ? requestLabel : null;
    const description = signal ? signal + ' · ' + label : label;
    // Existing user characters have a four-pose sheet and react to unread notices.
    const customPose = reaction === 'request' ? 'approval' : reaction ?? (workingCount ? 'working' : 'idle');
    return <Button {...interactions} type="button" variant="ghost" className="widget-pet" data-widget-mode="character"
      data-reaction={reaction ?? 'idle'} aria-label={description} title={openError || description}>
      <PetSpeech reaction={reaction} requestLabel={requestLabel} connected={connected} requestCount={count}
        reviewCount={state.attentionCount - state.requestCount}
        workingCount={workingCount} workingLabel={workingLabel} error={openError} />
      <PetSprite image={state.appearance.image} pose={openError || !connected ? 'error' : state.appearance.image ? customPose : state.pose} />
      {openError && <span role="status" className="sr-only">{openError}</span>}
    </Button>;
  }
  return <Button {...interactions} type="button" variant="ghost" data-widget-mode="simple"
    className="h-dvh w-full justify-between gap-2 rounded-xl border border-border bg-background px-3 text-foreground focus-visible:ring-inset"
    aria-label={label} title={openError || label}>
    <span className="flex items-center gap-2">
      <span className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground"><Terminal aria-hidden="true" /></span>
      <span className="grid justify-items-start gap-0.5 leading-none">
        <strong className="tracking-tight">Amatta</strong>
        {workingLabel && <span className="text-xs leading-none text-muted-foreground" data-widget-working>{workingLabel}</span>}
      </span>
    </span>
    {openError ? <span role="status" className="truncate text-xs">{openError}</span> :
      <span className="flex items-center gap-3 text-xs tabular-nums">
        <span className="flex items-center gap-1 text-muted-foreground"><Layers2 aria-hidden="true" />세션 <b>{observed}</b></span>
        <span className={'flex items-center gap-1 ' + attentionTextColor(connected ? state.attentionCount : 0, connected ? state.requestCount : 0)}>
          <CircleAlert aria-hidden="true" />확인 필요 <b>{attention}</b>
        </span>
      </span>}
    <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
  </Button>;
}
