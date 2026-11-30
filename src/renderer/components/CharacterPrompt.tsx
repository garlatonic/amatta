import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

const example = '크림색 꼬리 끝을 가진 살구빛 아기 여우';
const fieldStyle = 'w-full rounded-md border border-input px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export default function CharacterPrompt() {
  const [description, setDescription] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  const prompt = [
    '데스크톱 위젯에 쓸 캐릭터를 그려 주세요.',
    description.trim() || example,
    '정사각형 캔버스 중앙에 한 캐릭터의 전신을 정지 포즈 하나로 배치해 주세요. 가장자리에 얇은 여백을 두고 몸 전체가 크게 보이게 해 주세요.',
    '72px로 줄여도 표정과 실루엣이 또렷하도록 굵은 윤곽선과 대비가 뚜렷한 몇 가지 색을 사용해 주세요. 밝은 바탕과 어두운 바탕 어디서든 윤곽이 구분되게 해 주세요.',
    '글자와 배경 소품은 생략하고, 배경이 완전히 투명한 PNG 한 장으로 만들어 주세요.',
  ].join('\n\n');

  async function copy() {
    setCopyState('copying');
    try {
      await window.amatta.copyCharacterPrompt(prompt);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return <Accordion type="single" collapsible className="mt-4 border-t border-border">
    <AccordionItem value="character-prompt">
      <AccordionTrigger>이미지 생성 프롬프트</AccordionTrigger>
      <AccordionContent className="space-y-4">
        <p className="text-sm leading-6 text-muted-foreground">
          프롬프트를 이미지 생성 도구에 붙여 넣으세요. 완성된 PNG는 위의 <strong className="font-medium text-foreground">이미지 가져오기</strong>로 적용하세요.
        </p>
        <div className="space-y-2">
          <Label htmlFor="character-description">캐릭터 설명</Label>
          <input id="character-description" type="text" maxLength={500} value={description}
            placeholder={example} readOnly={copyState === 'copying'}
            className={fieldStyle + ' h-9 placeholder:text-muted-foreground'}
            onChange={event => { setDescription(event.target.value); setCopyState('idle'); }} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="character-prompt-text">생성 프롬프트</Label>
          <textarea id="character-prompt-text" readOnly rows={6} value={prompt}
            className={fieldStyle + ' block resize-y bg-muted/35 leading-6'} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="outline" onClick={() => void copy()} disabled={copyState === 'copying'}>
            <Copy aria-hidden="true" />프롬프트 복사
          </Button>
          {copyState === 'failed' && <span role="alert" className="text-xs text-destructive">
            복사하지 못했습니다. 위 프롬프트를 선택해 직접 복사하세요.
          </span>}
          <span role="status" className="text-xs text-muted-foreground">
            {copyState === 'copied' ? '프롬프트를 복사했습니다.' : ''}
          </span>
        </div>
      </AccordionContent>
    </AccordionItem>
  </Accordion>;
}
