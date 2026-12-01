import { CircleAlert, Info, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import type { DesktopState, NotificationSettings } from '../types';
import { CapabilityAccordion } from './SessionDetail';
import WidgetAppearanceSettings from './WidgetAppearanceSettings';
import ThemeSettings from './ThemeSettings';

const controls: { key: keyof NotificationSettings; label: string; description?: string }[] = [
  { key: 'paused', label: '전체 알림 일시 정지' },
  { key: 'stop', label: '응답 종료 신호' },
  { key: 'approval', label: '승인 요청' },
  { key: 'input', label: '입력 요청', description: '현재 수집기에서 입력 요청 감지는 미지원입니다.' },
  { key: 'details', label: '알림 상세 요약', description: '도구 이름과 턴 ID가 수집되면 알림 본문에 함께 표시합니다.' },
];

const feedStatus = {
  connected: '실시간 알림이 연결되었습니다. 배너 표시는 Windows 알림 설정에 따릅니다.',
  unsupported: '현재 수집기는 실시간 알림을 지원하지 않습니다. 알림을 받으려면 수집기를 업데이트하세요.',
  unavailable: '실시간 알림 연결을 기다리는 중입니다.',
};

type SettingsProps = {
  state: DesktopState | null;
  settings: NotificationSettings | null;
  busy: boolean;
  error: string;
  onRetry: () => void;
  onChange: (changes: Partial<NotificationSettings>) => void;
};

export default function Settings({ state, settings, busy, error, onRetry, onChange }: SettingsProps) {
  const inputUnsupported = state?.connection === 'connected' && state.capabilities.length > 0
    && state.capabilities.every(cap => cap.features.inputRequest?.status === '미지원');
  return <section aria-labelledby="settings-title">
    <h1 id="settings-title" className="text-3xl leading-tight font-semibold tracking-tight">설정</h1>

    <ThemeSettings />
    <WidgetAppearanceSettings />
    <Separator className="my-7" />
    <section aria-labelledby="notifications-heading">
      <h2 id="notifications-heading" className="text-lg font-semibold">알림 설정</h2>
      <Alert role="note" className="mt-3 border-border bg-muted/40">
        <Info aria-hidden="true" />
        <AlertDescription>
          {state?.notificationFeed ? feedStatus[state.notificationFeed] : '실시간 알림 연결 상태를 확인 중입니다.'}
        </AlertDescription>
      </Alert>
      {error && <Alert variant="destructive" className="mt-3">
        <CircleAlert aria-hidden="true" /><AlertTitle>{error}</AlertTitle>
        <AlertDescription>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRetry}>
            <RefreshCw aria-hidden="true" />설정 다시 읽기
          </Button>
        </AlertDescription>
      </Alert>}
      {settings ? <div className="mt-3 divide-y divide-border">{controls.map(({ key, label, description }) => {
        const id = 'preference-' + key;
        const descriptionId = description && (key !== 'input' || inputUnsupported) ? key + '-support' : undefined;
        return <div key={key} className="flex min-h-13 items-center justify-between gap-4 py-2">
          <div>
            <Label htmlFor={id} className="cursor-pointer">{label}</Label>
            {descriptionId && <p id={descriptionId} className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>}
          </div>
          <Switch id={id} checked={settings[key]} disabled={busy} aria-describedby={descriptionId}
            onCheckedChange={checked => onChange({ [key]: checked })} />
        </div>;
      })}</div> : !error && <p role="status" className="mt-4 text-sm text-muted-foreground">설정을 읽는 중입니다.</p>}
    </section>

    <Separator className="my-7" />
    <section aria-labelledby="collector-heading">
      <h2 id="collector-heading" className="text-lg font-semibold">수집기 연동</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        수집기와 프로젝트 Hook에 같은 연결 파일을 지정하세요. 각 CLI의{' '}
        <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">/hooks</code>에서
        등록된 Amatta 전달 명령을 확인할 수 있습니다.
      </p>
      {state?.connection === 'connected' ? <div className="mt-3 border-t border-border">
        <ul className="divide-y divide-border" aria-label="도구별 수신 기록">
          {state.capabilities.map(cap => {
            const count = state.sessions.filter(s => s.toolId === cap.toolId && s.channels.includes(cap.channel)).length;
            return <li key={cap.toolId + '/' + cap.channel} className="flex justify-between gap-3 py-2 text-sm">
              <span>{cap.displayName ?? cap.toolId}</span>
              <span className="text-muted-foreground">{count ? '수신한 세션 ' + count + '개' : '보관된 수신 기록 없음'}</span>
            </li>;
          })}
        </ul>
        <CapabilityAccordion capabilities={state.capabilities} />
      </div> : <p className="mt-3 text-sm text-muted-foreground">
        {state?.message ?? '연결을 확인하면 감지 지원 범위를 표시합니다.'}
      </p>}
    </section>
  </section>;
}
