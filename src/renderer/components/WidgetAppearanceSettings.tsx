import { useEffect, useRef, useState } from 'react';
import { Dice5, ImagePlus, MonitorUp, PanelTop, PawPrint, RefreshCw, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import PetSprite from './PetSprite';
import type { PetPose, WidgetAppearance } from '../types';
import { generateCharacter, importCharacter } from './character-image';
import CharacterPrompt from './CharacterPrompt';

const foxPoses = [
  ['idle', '대기'], ['working', '작업 중'], ['approval', '승인 요청'], ['input', '입력 요청'],
  ['stop', '응답 종료 신호'], ['error', '연결 오류'], ['sleepy', '졸기'], ['sulking', '기다리기'],
] as const;

export default function WidgetAppearanceSettings() {
  const [appearance, setAppearance] = useState<WidgetAppearance | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [previewPose, setPreviewPose] = useState<PetPose>('idle');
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
      if (current) setError('위젯 모양을 불러오지 못했어요.');
    });
    return () => { current = false; mounted.current = false; };
  }, [attempt]);

  async function showOnPrimary() {
    setLocating(true);
    setLocationFeedback('');
    try {
      await window.amatta.showWidgetOnPrimary();
      if (mounted.current) setLocationFeedback('주 화면 위쪽 가운데에 표시됨');
    } catch {
      if (mounted.current) setLocationFeedback('위젯을 표시하지 못했어요.');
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
        .catch(() => { throw new Error('위젯 모양을 저장하지 못했어요.'); });
      if (mounted.current) { setAppearance(next); setStatus(message); }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : '위젯 모양을 바꾸지 못했어요.');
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
            void change(() => ({ mode }), mode === 'simple' ? '심플형 적용됨' : '캐릭터형 적용됨');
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
    {!appearance && !error && <p role="status" className="mt-3 text-sm text-muted-foreground">위젯 모양을 불러오는 중…</p>}
    {appearance?.mode === 'character' && <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="grid size-20 shrink-0 place-items-center rounded-xl border bg-muted/40">
        <PetSprite image={appearance.image} pose={appearance.image ? 'idle' : previewPose} label="위젯 캐릭터 미리보기" />
      </div>
      <div className="min-w-0 flex-1 basis-60">
        {!appearance.image && <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="preview-pose">동작 미리보기</label>
          <Select value={previewPose} onValueChange={next => {
            const pose = foxPoses.find(([value]) => value === next);
            if (pose) setPreviewPose(pose[0]);
          }}>
            <SelectTrigger id="preview-pose" className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              {foxPoses.map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => void change(() => ({ image: generateCharacter(appearance.image) }), '새 캐릭터 적용됨')}>
            <Dice5 aria-hidden="true" />캐릭터 생성
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            <ImagePlus aria-hidden="true" />이미지 가져오기
          </Button>
          {appearance.image && <Button type="button" variant="ghost" size="sm" disabled={busy}
            onClick={() => void change(() => ({ image: null }), '기본 캐릭터로 복원됨')}>
            <RotateCcw aria-hidden="true" />기본 캐릭터로 복원
          </Button>}
        </div>
        <input ref={fileInput} type="file" hidden aria-label="캐릭터 이미지 파일" accept="image/png,image/jpeg,image/webp"
          disabled={busy} onChange={event => {
            const selected = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (selected) void change(async () => ({ image: await importCharacter(selected) }), '이미지 적용됨');
          }} />
        <p className="mt-2 text-xs text-muted-foreground">PNG, JPG, WebP · 최대 8MB. 가져온 이미지는 움직이지 않아요.</p>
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
