import { useEffect, useState } from 'react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import type { ProjectSetupCommands } from '../types';

const guides = [
  {
    tool: 'codex', name: 'Codex CLI', next: 'codex',
    review: '프로젝트 신뢰 안내를 확인하고 Codex 대화창에 /hooks를 입력하세요. 0.172.0에서는 Enter로 이벤트 상세를 열고, codex\\forward-hook.mjs를 가리키는 Amatta 항목을 확인한 뒤 상세 화면에서 t를 눌러 신뢰하세요. 등록된 Amatta 항목은 8개입니다.',
  },
  {
    tool: 'claude-code', name: 'Claude Code', next: 'claude',
    review: '프로젝트 신뢰 안내를 검토한 뒤 Claude Code 대화창의 /hooks에서 claude-code\\forward-hook.mjs가 등록됐는지 확인하세요.',
  },
] as const;

export default function ProjectConnectionGuide() {
  const [commands, setCommands] = useState<ProjectSetupCommands | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    window.amatta.readProjectSetup().then(value => { if (active) setCommands(value); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  return <section className="mt-7" aria-labelledby="project-setup-heading">
    <h2 id="project-setup-heading" className="text-lg font-semibold">프로젝트 연결</h2>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">
      파일 탐색기에서 작업할 프로젝트 폴더를 열고 주소창에 <code>powershell</code>을 입력한 뒤 Enter를 누르세요.
      {' '}<code>node --version</code>으로 Node.js 22.12.0 이상인지 확인하세요.
    </p>
    <Accordion type="single" defaultValue="codex" collapsible>
      {guides.map(({ tool, name, next, review }) => <AccordionItem key={tool} value={tool}>
        <AccordionTrigger>{name} 연결 방법</AccordionTrigger>
        <AccordionContent>
          <p>아래 명령을 선택하고 Ctrl+C로 복사한 뒤 이 프로젝트의 PowerShell에서 실행하세요.</p>
          {commands ? <pre className="my-2 rounded-md border bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere select-all"><code>{commands[tool]}</code></pre>
            : <p role="status" className="my-2">{failed ? '설치 경로를 읽지 못했어요. 설정을 다시 여세요.' : '연결 명령을 불러오는 중…'}</p>}
          <p className="leading-6">“Amatta Hook을 설치했습니다.” 또는 “변경할 항목이 없습니다.”가 뜨면 같은 폴더에서 <code>{next}</code>를 새로 실행하세요. {review}
            {' '}메시지를 하나 보내고 Amatta 세션 목록에서 프로젝트 이름을 확인하세요.</p>
        </AccordionContent>
      </AccordionItem>)}
    </Accordion>
  </section>;
}
