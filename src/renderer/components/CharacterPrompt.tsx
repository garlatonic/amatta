import { useState } from 'react';
import { Copy } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { buildCharacterPrompt, characterMotions } from './character-motion';

const example = '크림색 꼬리 끝을 가진 살구빛 아기 여우';
const fieldStyle = 'w-full rounded-md border border-input px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

export default function CharacterPrompt() {
  const [description, setDescription] = useState('');
  const [output, setOutput] = useState('reference');
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  const motion = characterMotions.find(item => item.id === output);
  const prompt = buildCharacterPrompt(description, motion);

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
          먼저 기준 캐릭터 한 장을 만드세요. 같은 그림을 이미지 생성 도구에 첨부하고 동작을 하나씩 고르면, 공통 지침과 그 동작의 네 프레임을 함께 복사할 수 있어요.
        </p>
        <div className="space-y-2">
          <Label htmlFor="character-description">캐릭터 설명</Label>
          <input id="character-description" type="text" maxLength={500} value={description}
            placeholder={example} readOnly={copyState === 'copying'}
            className={fieldStyle + ' h-9 placeholder:text-muted-foreground'}
            onChange={event => { setDescription(event.target.value); setCopyState('idle'); }} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="character-output">생성할 이미지</Label>
          <Select value={output} disabled={copyState === 'copying'} onValueChange={next => {
            setOutput(next);
            setCopyState('idle');
          }}>
            <SelectTrigger id="character-output" className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="reference">기준 캐릭터 한 장</SelectItem>
              {characterMotions.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {motion ? '생성 후 네 칸의 크기와 발밑 위치를 확인하세요. 앱에 가져온 이미지는 정지 그림으로 표시됩니다.'
              : '완성된 기준 PNG는 이미지 가져오기에서 정지 캐릭터로 사용할 수 있어요.'}
          </p>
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
            복사하지 못했어요. 위 프롬프트를 직접 복사하세요.
          </span>}
          <span role="status" className="text-xs text-muted-foreground">
            {copyState === 'copied' ? '복사됨' : ''}
          </span>
        </div>
      </AccordionContent>
    </AccordionItem>
  </Accordion>;
}
