import { useEffect, useRef, useState } from 'react';
import { Dice5, ImagePlus, PanelTop, PawPrint, RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import defaultCharacter from '../assets/amatta-character.png';
import type { WidgetAppearance } from '../types';
import { generateCharacter, importCharacter } from './character-image';
import CharacterPrompt from './CharacterPrompt';

export default function WidgetAppearanceSettings() {
  const [appearance, setAppearance] = useState<WidgetAppearance | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    let current = true;
    mounted.current = true;
    setError('');
    window.amatta.readWidgetAppearance().then(next => {
      if (current) setAppearance(next);
    }).catch(() => {
      if (current) setError('위젯 모양을 읽을 수 없습니다.');
    });
    return () => { current = false; mounted.current = false; };
  }, [attempt]);

  async function change(
    prepare: () => Partial<WidgetAppearance> | Promise<Partial<WidgetAppearance>>,
    message: string,
  ) {
    if (!appearance || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const changes = await prepare();
      if (!mounted.current) return;
      const next = await window.amatta.writeWidgetAppearance(changes)
        .catch(() => { throw new Error('위젯 모양을 저장하지 못했습니다. 다시 시도하세요.'); });
      if (mounted.current) { setAppearance(next); setStatus(message); }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : '위젯 모양을 변경할 수 없습니다.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <section aria-labelledby="widget-appearance-heading" className="mt-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="widget-appearance-heading" className="text-lg font-semibold">위젯 모양</h2>
      {appearance && <ToggleGroup type="single" value={appearance.mode} size="sm" variant="outline"
        aria-label="위젯 모양" disabled={busy}
        onValueChange={mode => {
          if (mode === 'simple' || mode === 'character') {
            void change(() => ({ mode }), mode === 'simple' ? '심플형을 적용했습니다.' : '캐릭터형을 적용했습니다.');
          }
        }}>
        <ToggleGroupItem value="simple"><PanelTop aria-hidden="true" />심플형</ToggleGroupItem>
        <ToggleGroupItem value="character"><PawPrint aria-hidden="true" />캐릭터형</ToggleGroupItem>
      </ToggleGroup>}
    </div>
    {!appearance && !error && <p role="status" className="mt-3 text-sm text-muted-foreground">위젯 모양을 읽는 중입니다.</p>}
    {appearance?.mode === 'character' && <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="grid size-20 shrink-0 place-items-center rounded-xl border bg-muted/40">
        <img src={appearance.image ?? defaultCharacter} alt="위젯 캐릭터 미리보기" className="size-16 object-contain" />
      </div>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm text-muted-foreground">평소에는 4초마다 살짝 숨을 쉬고, 알림이 오면 해당 세션 상세를 볼 때까지 동작을 반복합니다.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => void change(() => ({ image: generateCharacter(appearance.image) }), '새 픽셀 캐릭터를 적용했습니다.')}>
            <Dice5 aria-hidden="true" />캐릭터 생성
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            <ImagePlus aria-hidden="true" />이미지 가져오기
          </Button>
          {appearance.image && <Button type="button" variant="ghost" size="sm" disabled={busy}
            onClick={() => void change(() => ({ image: null }), '기본 캐릭터로 복원했습니다.')}>
            <RotateCcw aria-hidden="true" />기본 캐릭터로 복원
          </Button>}
        </div>
        <input ref={fileInput} type="file" hidden aria-label="캐릭터 이미지 파일" accept="image/png,image/jpeg,image/webp"
          disabled={busy} onChange={event => {
            const selected = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (selected) void change(async () => ({ image: await importCharacter(selected) }), '선택한 이미지를 적용했습니다.');
          }} />
        <p className="mt-2 text-xs text-muted-foreground">PNG, JPG, WebP · 최대 8MB</p>
      </div>
    </div>}
    {appearance?.mode === 'character' && <CharacterPrompt />}
    <p aria-live="polite" className="sr-only">{status}</p>
    {error && <div className="mt-3 flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-destructive">{error}</p>
      {!appearance && <Button type="button" size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>
        <RefreshCw aria-hidden="true" />다시 읽기
      </Button>}
    </div>}
  </section>;
}
