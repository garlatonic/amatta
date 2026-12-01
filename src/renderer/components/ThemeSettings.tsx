import { useEffect, useState } from 'react';
import { Monitor, Moon, RefreshCw, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { ThemePreference } from '../types';

export default function ThemeSettings() {
  const [theme, setTheme] = useState<ThemePreference | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setError('');
    window.amatta.readTheme().then(value => {
      if (current) setTheme(value);
    }).catch(() => {
      if (current) setError('화면 테마를 읽을 수 없습니다.');
    });
    return () => { current = false; };
  }, [attempt]);

  async function select(value: string) {
    if (saving || (value !== 'light' && value !== 'dark' && value !== 'system')) return;
    setSaving(true);
    setError('');
    try {
      setTheme(await window.amatta.writeTheme(value));
    } catch {
      setError('화면 테마를 저장하지 못했습니다. 다시 선택하세요.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="mt-7" aria-labelledby="theme-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="theme-heading" className="text-lg font-semibold">화면 테마</h2>
      <ToggleGroup type="single" role="radiogroup" aria-labelledby="theme-heading" variant="outline" size="sm"
        value={theme ?? ''} disabled={!theme || saving} onValueChange={value => void select(value)}>
        <ToggleGroupItem value="light"><Sun aria-hidden="true" />라이트</ToggleGroupItem>
        <ToggleGroupItem value="dark"><Moon aria-hidden="true" />다크</ToggleGroupItem>
        <ToggleGroupItem value="system"><Monitor aria-hidden="true" />시스템</ToggleGroupItem>
      </ToggleGroup>
    </div>
    {error && <div className="mt-2 flex items-center gap-2">
      <span role="alert" className="text-sm text-destructive">{error}</span>
      {!theme && <Button type="button" size="sm" variant="outline" onClick={() => setAttempt(n => n + 1)}>
        <RefreshCw aria-hidden="true" />다시 읽기
      </Button>}
    </div>}
  </section>;
}
