import { useRef } from 'react';
import { ArrowLeft, ArrowRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Menubar } from 'radix-ui';
import { Button } from './ui/button';
import type { EditCommand } from '../types';

const editItems: [string, EditCommand][] = [
  ['실행 취소', 'undo'], ['다시 실행', 'redo'], ['잘라내기', 'cut'],
  ['복사', 'copy'], ['붙여넣기', 'paste'], ['모두 선택', 'selectAll'],
];

interface Props {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  move: (offset: -1 | 1) => void;
  openSettings: () => void;
}

export default function DesktopTitleBar({ sidebarOpen, toggleSidebar, canGoBack, canGoForward, move, openSettings }: Props) {
  const sidebarAction = sidebarOpen ? '사이드바 접기' : '사이드바 열기';
  const SidebarIcon = sidebarOpen ? PanelLeftClose : PanelLeftOpen;
  const editTarget = useRef<HTMLElement | null>(null);
  const selection = useRef<Range | null>(null);
  const pendingEdit = useRef<EditCommand | null>(null);

  // The menubar takes keyboard focus while open. Apply editing to the previous selection.
  function rememberTarget(target: EventTarget | null) {
    if (!(target instanceof HTMLElement) || target.closest('.desktop-titlebar, [role="menu"]')) return;
    editTarget.current = target;
    const selected = window.getSelection();
    selection.current = selected?.rangeCount ? selected.getRangeAt(0).cloneRange() : null;
  }
  function finishEdit(event: Event) {
    const command = pendingEdit.current;
    if (!command) return;
    pendingEdit.current = null;
    event.preventDefault();
    const target = editTarget.current;
    if (target?.isConnected) target.focus({ preventScroll: true });
    const range = selection.current;
    if (range?.commonAncestorContainer.isConnected && !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      const selected = window.getSelection();
      selected?.removeAllRanges();
      selected?.addRange(range);
    }
    void window.amatta.runTitleBarCommand(command);
  }

  const menus = [
    { label: '파일', items: [
      { label: '설정', run: openSettings },
      { label: '트레이로 닫기', run: () => window.amatta.runTitleBarCommand('close') },
      { label: 'Amatta 종료', run: () => window.amatta.runTitleBarCommand('quit') },
    ] },
    { label: '편집', items: editItems.map(([label, command]) => ({
      label, run: () => { pendingEdit.current = command; },
    })) },
    { label: '보기', items: [
      { label: sidebarAction, run: toggleSidebar },
      { label: '위젯 표시', run: () => window.amatta.showWidgetOnPrimary() },
    ] },
    { label: '도움말', items: [
      { label: 'Amatta 사용 안내', run: () => window.amatta.runTitleBarCommand('help') },
    ] },
  ];

  return <header className="desktop-titlebar" aria-label="창 제목 표시줄">
    <div className="titlebar-controls" onPointerDownCapture={() => rememberTarget(document.activeElement)}
      onFocusCapture={event => rememberTarget(event.relatedTarget)}>
      <Button variant="ghost" size="icon-sm" aria-label={sidebarAction} title={sidebarAction}
        aria-controls="session-list" aria-expanded={sidebarOpen} data-sidebar-trigger onClick={toggleSidebar}><SidebarIcon /></Button>
      <Button variant="ghost" size="icon-sm" aria-label="뒤로 가기" title="뒤로 가기" disabled={!canGoBack}
        onClick={() => move(-1)}><ArrowLeft /></Button>
      <Button variant="ghost" size="icon-sm" aria-label="앞으로 가기" title="앞으로 가기" disabled={!canGoForward}
        onClick={() => move(1)}><ArrowRight /></Button>
      <Menubar.Root className="titlebar-menus" aria-label="앱 메뉴" loop>
        {menus.map(menu => <Menubar.Menu key={menu.label}>
          <Menubar.Trigger className="titlebar-menu-trigger">{menu.label}</Menubar.Trigger>
          <Menubar.Portal><Menubar.Content className="titlebar-menu-content" sideOffset={3} onCloseAutoFocus={finishEdit}>
            {menu.items.map(item => <Menubar.Item key={item.label} className="titlebar-menu-item" onSelect={item.run}>
              {item.label}
            </Menubar.Item>)}
          </Menubar.Content></Menubar.Portal>
        </Menubar.Menu>)}
      </Menubar.Root>
    </div>
  </header>;
}
