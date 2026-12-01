import { useEffect, useRef, useState } from 'react';
import { Dice5, ImagePlus, MonitorUp, PanelTop, PawPrint, RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import PetSprite from './PetSprite';
import type { WidgetAppearance } from '../types';
import { generateCharacter, importCharacter } from './character-image';
import CharacterPrompt from './CharacterPrompt';

export default function WidgetAppearanceSettings() {
  const [appearance, setAppearance] = useState<WidgetAppearance | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState('');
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

  async function showOnPrimary() {
    setLocating(true);
    setLocationFeedback('');
    try {
      await window.amatta.showWidgetOnPrimary();
      if (mounted.current) setLocationFeedback('주 화면 상단 중앙에 표시했습니다.');
    } catch {
      if (mounted.current) setLocationFeedback('위젯을 표시하지 못했습니다. 다시 시도하세요.');
    } finally {
      if (mounted.current) setLocating(false);
    }
  }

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
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={locating || busy} onClick={showOnPrimary}>
        <MonitorUp aria-hidden="true" />주 화면에 위젯 표시
      </Button>
      <span role="status" className="text-xs text-muted-foreground">{locationFeedback}</span>
    </div>
    {!appearance && !error && <p role="status" className="mt-3 text-sm text-muted-foreground">위젯 모양을 읽는 중입니다.</p>}
    {appearance?.mode === 'character' && <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="grid size-20 shrink-0 place-items-center rounded-xl border bg-muted/40">
        <PetSprite image={appearance.image} label="위젯 캐릭터 미리보기" />
      </div>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm text-muted-foreground">기본 캐릭터와 생성한 캐릭터는 승인·입력 요청과 응답 종료 신호에 서로 다른 동작을 합니다. 해당 세션을 열 때까지 동작을 반복합니다.</p>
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
        <p className="mt-2 text-xs text-muted-foreground">PNG, JPG, WebP · 최대 8MB. 가져온 이미지는 정지 상태로 표시되며 알림은 말풍선에 나타납니다.</p>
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
