import { useState } from 'react';
import { LoaderCircle, SquareArrowOutUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SessionSummary } from '../types';
import { projectName, shortId } from './display';

const messages = {
  'not-found': '창을 찾지 못했어요. 해당 Codex에서 /title을 열고 Session ID를 추가해 주세요.',
  ambiguous: '같은 세션 ID가 여러 창이나 탭에 표시돼 있어요. 한 곳에만 ID를 표시해 주세요.',
  blocked: 'Windows에서 창 전환을 완료하지 못했어요. 다시 눌러 주세요.',
  busy: '다른 터미널로 이동 중이에요.',
  unavailable: '터미널에 연결할 수 없어요. 세션이 열려 있는지 확인해 주세요.',
};

export default function TerminalFocusButton({ session, runId }: {
  session: SessionSummary; runId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { toolId, sessionNamespace, nativeSessionId } = session;
  if (!runId || toolId !== 'codex' || sessionNamespace !== 'hook' || session.execution === 'ended') return null;

  async function focus(currentRun: string) {
    setBusy(true);
    setMessage('');
    try {
      const result = await window.amatta.focusTerminal({ toolId, sessionNamespace, nativeSessionId }, currentRun);
      if (result !== 'focused') setMessage(messages[result]);
    } catch { setMessage(messages.unavailable); }
    finally { setBusy(false); }
  }
  const label = projectName(session) + ' · ' + shortId(nativeSessionId) + ' 터미널로 이동';
  const Icon = busy ? LoaderCircle : SquareArrowOutUpRight;
  return <>
    <Button type="button" variant="outline" size="sm" disabled={busy} title={label}
      onClick={() => void focus(runId)}>
      <Icon aria-hidden="true" className={busy ? 'size-4 motion-safe:animate-spin' : 'size-4'} />
      터미널로 이동
    </Button>
    {message && <p className="col-span-full w-full text-xs text-muted-foreground" role="status">{message}</p>}
  </>;
}
