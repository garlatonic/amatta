import { useEffect, useState } from 'react';
import { ArrowUpRight, CircleAlert, Layers2, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WidgetReaction, WidgetState } from '../types';
import defaultCharacter from '../assets/amatta-character.png';
import './Widget.css';

function CharacterWidget({ image, reaction, connected, attentionCount, label, error, onOpen }: {
  image: string | null;
  reaction: WidgetReaction | null;
  connected: boolean;
  attentionCount: number;
  label: string;
  error: string;
  onOpen: () => void;
}) {
  return <Button type="button" variant="ghost" className="widget-pet" onClick={onOpen}
    data-widget-mode="character" data-reaction={reaction ?? 'idle'} aria-label={label} title={error || label}>
    <span className="widget-pet-sprite" aria-hidden="true">
      <img className="widget-pet-image" src={image || defaultCharacter} alt="" draggable={false}
        onError={({ currentTarget }) => {
          if (currentTarget.getAttribute('src') !== defaultCharacter) currentTarget.src = defaultCharacter;
        }} />
    </span>
    {error ? <><span className="widget-pet-badge" data-widget-badge="error" aria-hidden="true">!</span>
      <span role="status" className="sr-only">{error}</span></> :
      !connected ? <span className="widget-pet-badge" data-widget-badge="unknown" aria-hidden="true">?</span> :
      attentionCount > 0 && <span className="widget-pet-badge" data-widget-badge="attention" aria-hidden="true">
        {attentionCount > 99 ? '99+' : attentionCount}
      </span>}
  </Button>;
}

export default function Widget() {
  const [state, setState] = useState<WidgetState | null>(null);
  const [openError, setOpenError] = useState('');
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
    return () => { current = false; unsubscribe(); };
  }, []);

  const connected = state?.connected === true;
  const observed = connected ? state.sessionCount : '—';
  const attention = connected ? state.attentionCount : '—';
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
  const label = counts + ' · ' + action;
  if (state?.appearance.mode === 'character') {
    return <CharacterWidget image={state.appearance.image} reaction={state.reaction} connected={connected} attentionCount={state.attentionCount}
      label={label} error={openError} onOpen={() => void openDashboard()} />;
  }
  return <Button type="button" variant="ghost" data-widget-mode="simple" onClick={() => void openDashboard()}
    className="h-dvh w-full justify-between gap-2 rounded-xl border border-border bg-background px-3 text-foreground focus-visible:ring-inset"
    aria-label={label} title={openError || label}>
    <span className="flex items-center gap-2">
      <span className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground"><Terminal aria-hidden="true" /></span>
      <strong className="tracking-tight">Amatta</strong>
    </span>
    {openError ? <span role="status" className="truncate text-xs">{openError}</span> :
      <span className="flex items-center gap-3 text-xs tabular-nums">
        <span className="flex items-center gap-1 text-muted-foreground"><Layers2 aria-hidden="true" />관측 <b>{observed}</b></span>
        <span className={'flex items-center gap-1 ' + (connected && state.attentionCount > 0 ? 'text-amber-800' : 'text-muted-foreground')}>
          <CircleAlert aria-hidden="true" />확인 필요 <b>{attention}</b>
        </span>
      </span>}
    <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
  </Button>;
}
