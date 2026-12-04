import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export default function LoginStartSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setError('');
    window.amatta.readLoginStart().then(value => {
      if (current) setEnabled(value);
    }).catch(() => {
      if (current) setError('자동 시작이 켜져 있는지 확인할 수 없어요.');
    });
    return () => { current = false; };
  }, [attempt]);

  async function change(next: boolean) {
    setSaving(true);
    setError('');
    try {
      const updated = await window.amatta.writeLoginStart(next);
      setEnabled(updated);
      if (updated !== next) setError('Windows 설정 → 앱 → 시작 프로그램에서 Amatta를 확인하세요.');
    } catch {
      setEnabled(null);
      setError('자동 시작 설정을 바꾸지 못했어요.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="mt-7">
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor="login-start" className="cursor-pointer">Windows 로그인 시 자동 시작</Label>
        <p id="login-start-description" className="mt-1 text-xs leading-5 text-muted-foreground">
          트레이 아이콘을 누르면 대시보드가 열려요.
        </p>
      </div>
      <Switch id="login-start" aria-describedby="login-start-description" checked={enabled === true}
        disabled={enabled === null || saving} onCheckedChange={next => void change(next)} />
    </div>
    {error && <div className="mt-2 flex items-center gap-2">
      <span role="alert" className="text-sm text-destructive">{error}</span>
      {enabled === null && <Button type="button" size="sm" variant="outline" onClick={() => setAttempt(n => n + 1)}>
        다시 읽기
      </Button>}
    </div>}
  </div>;
}
