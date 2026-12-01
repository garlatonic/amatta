import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { ArrowUpRight, CircleAlert, Layers2, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WidgetReaction, WidgetState } from '../types';
import PetSprite from './PetSprite';

function PetSpeech({ reaction, requestLabel, connected, attentionCount, workingLabel, error }: {
  reaction: WidgetReaction | null;
  requestLabel: string;
  connected: boolean;
  attentionCount: number;
  workingLabel: string;
  error: string;
}) {
  const kind = error ? 'error' : !connected ? 'unknown' : reaction ?? (attentionCount > 0 ? 'attention' : workingLabel ? 'working' : null);
  if (!kind) return null;
  const text = {
    request: requestLabel + ' 발생!', stop: '종료 신호야!', attention: '확인해 줄래?',
    working: workingLabel, unknown: '연결 미확인', error: '열지 못했어…',
  };
  const sparkles = kind === 'request' ? 'amber' : kind === 'stop' ? 'green' : null;
  return <span className="widget-pet-speech" data-widget-speech={kind} aria-hidden="true">
    {text[kind]}
    {connected && !error && attentionCount > 0 && <b data-widget-badge="attention">
      {attentionCount > 99 ? '99+' : attentionCount}
    </b>}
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
  const workingLabel = workingCount > 1 ? `작업 중 ${workingCount}개` : workingCount === 1 ? '작업 중' : '';
  const counts = connected ? `관측 중인 세션 ${observed}개, 확인 필요 ${attention}개` : '수집기 연결 미확인';
  const action = state?.target ? '세션 상세 열기' : '대시보드 열기';
  async function openDashboard() {
    try {
      const opened = await window.amattaWidget.openSession(state?.target ?? null);
      setOpenError(opened ? '' : '선택한 세션을 찾을 수 없습니다.');
    } catch {
      setOpenError('대시보드를 열 수 없습니다.');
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
    'aria-description': '끌어서 위젯 위치를 바꿀 수 있습니다.',
  };
  const label = [counts, workingLabel, action].filter(Boolean).join(' · ');
  if (state?.appearance.mode === 'character') {
    const { reaction } = state;
    const requestLabel = state.noticeType === 'approval' ? '승인 요청' : state.noticeType === 'input' ? '입력 요청' : '요청';
    const signal = reaction === 'request' ? requestLabel : '응답 종료 신호';
    const description = reaction ? signal + ' · ' + label : label;
    return <Button {...interactions} type="button" variant="ghost" className="widget-pet" data-widget-mode="character"
      data-reaction={reaction ?? 'idle'} aria-label={description} title={openError || description}>
      <PetSpeech reaction={reaction} requestLabel={requestLabel} connected={connected} attentionCount={state.attentionCount}
        workingLabel={workingLabel} error={openError} />
      <PetSprite image={state.appearance.image} pose={connected && !openError ? reaction ?? (workingLabel ? 'working' : 'idle') : 'idle'} />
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
        <span className="flex items-center gap-1 text-muted-foreground"><Layers2 aria-hidden="true" />관측 <b>{observed}</b></span>
        <span className={'flex items-center gap-1 ' + (connected && state.attentionCount > 0 ? 'text-attention' : 'text-muted-foreground')}>
          <CircleAlert aria-hidden="true" />확인 필요 <b>{attention}</b>
        </span>
      </span>}
    <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
  </Button>;
}
