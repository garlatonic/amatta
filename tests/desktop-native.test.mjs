import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { copyCharacterPrompt, createNativeControls, createSessionNavigation, isSessionIdentity, widgetBounds, widgetSnapshot } from '../src/main/desktop-native.mjs';
import { toastActivatorCLSID, updateToastShortcut, windowsAppId } from '../src/main/windows-identity.mjs';

const approval = { toolId: 'codex', sessionNamespace: 'hook', nativeSessionId: 'a' };
const working = { ...approval, nativeSessionId: 'b' };
const ended = { ...approval, nativeSessionId: 'c' };

test('설치된 앱의 시작 메뉴 바로가기에만 알림 ID를 설정한다', () => {
  const exe = 'C:/Apps/Amatta/Amatta.exe';
  const writes = [];
  let link = { target: 'C:/Another/Amatta.exe' };
  const shell = {
    readShortcutLink: () => link,
    writeShortcutLink: (_shortcut, mode, details) => { writes.push(mode); link = details; return true; },
  };
  assert.equal(updateToastShortcut(shell, 'C:/Profile', exe), false);
  link = { target: exe };
  assert.equal(updateToastShortcut(shell, 'C:/Profile', exe), true);
  assert.deepEqual(link, { target: exe, appUserModelId: windowsAppId, toastActivatorClsid: toastActivatorCLSID });
  assert.equal(updateToastShortcut(shell, 'C:/Profile', exe), true);
  assert.deepEqual(writes, ['update']);
});

test('캐릭터 프롬프트는 줄바꿈을 포함해 그대로 복사하고 잘못된 입력은 클립보드를 건드리지 않는다', () => {
  const writes = [];
  const writeText = value => writes.push(value);
  const prompt = '초록 목도리를 두른 고양이 🐈\n투명 배경 PNG';
  copyCharacterPrompt(prompt, writeText);
  for (const invalid of [null, {}, '  ', 'a\0b', '가'.repeat(4097)]) {
    assert.throws(() => copyCharacterPrompt(invalid, writeText));
  }
  assert.deepEqual(writes, [prompt]);
});

test('심플형과 캐릭터형 창은 크기를 바꿔도 작업 영역 상단 중앙에 놓인다', () => {
  const area = { x: -1600, y: 40, width: 1600, height: 900 };
  assert.deepEqual(widgetBounds(area, 'simple'), { x: -960, y: 48, width: 320, height: 48 });
  assert.deepEqual(widgetBounds(area, 'character'), { x: -876, y: 48, width: 152, height: 116 });
  const small = { x: 15, y: 10, width: 80, height: 64 };
  assert.deepEqual(widgetBounds(small, 'character'), small);
});

test('창 재로드를 넘겨 클릭을 보관하고 이전 창의 늦은 확인이 뒤의 이동을 지우지 않는다', () => {
  const navigation = createSessionNavigation();
  assert.equal(navigation.take(), null);
  const first = navigation.open(approval);
  assert.deepEqual(navigation.take(), first);
  const latest = navigation.open(working);
  navigation.acknowledge(first.id);
  assert.deepEqual(navigation.take(), latest);
  assert.throws(() => navigation.acknowledge(String(latest.id)));
  navigation.acknowledge(latest.id);
  assert.equal(navigation.take(), null);
});

test('위젯은 종료된 세션을 관측 수에서 빼고 확인 필요 세션의 복합 키를 유지한다', () => {
  const observation = (identity, attention, execution, second) => ({
    ...identity, attention, execution, lastReceivedAt: new Date(second * 1000).toISOString(),
  });
  const sessions = [
    observation(working, 'none', 'working', 3), observation(ended, 'none', 'ended', 4),
    observation(approval, 'approval', 'unknown', 1),
  ];
  assert.deepEqual(widgetSnapshot({ connection: 'connected', sessions }), {
    connected: true, sessionCount: 2, workingCount: 1, attentionCount: 1, requestCount: 1, requestType: 'approval', target: approval,
    olderApprovals: [], targetRequestType: 'approval', longWorking: false, approvalCount: 1,
  });
  assert.equal(widgetSnapshot({ connection: 'connected', sessions: [sessions[1]] }).target, null);
  assert.equal(widgetSnapshot({ connection: 'unavailable' }).connected, false);
  assert.equal(isSessionIdentity(approval), true);
  assert.equal(isSessionIdentity({ ...approval, path: 'local' }), false);
  assert.equal(isSessionIdentity({ ...approval, nativeSessionId: '' }), false);
});

test('종료 신호는 확인 필요 세션에 포함하고 펫의 요청 개수에서는 제외한다', () => {
  const review = { ...ended, execution: 'unknown', attention: 'review', lastReceivedAt: '2026-12-01T10:01:00Z' };
  const snapshot = sessions => widgetSnapshot({ connection: 'connected', sessions });
  assert.equal(snapshot([review]).requestCount, 0);
  assert.equal(snapshot([review]).requestType, null);
  for (const attention of ['approval', 'input']) {
    const request = { ...approval, execution: 'unknown', attention, lastReceivedAt: '2026-12-01T10:00:00Z' };
    const mixed = snapshot([request, review]);
    assert.equal(mixed.attentionCount, 2);
    assert.equal(mixed.requestCount, 1);
    assert.equal(mixed.requestType, attention);
    assert.deepEqual(mixed.target, approval);
  }
});

test('요청 세션을 합산할 때 단일 종류와 승인·입력이 섞인 경우를 구분한다', () => {
  const snapshot = sessions => widgetSnapshot({ connection: 'connected', sessions });
  for (const attention of ['approval', 'input']) {
    const first = { ...approval, execution: 'unknown', attention };
    const second = { ...first, ...working };
    const third = { ...first, ...ended, attention: attention === 'approval' ? 'input' : 'approval' };
    const oneType = snapshot([first, second]);
    assert.equal(oneType.requestType, attention);
    assert.equal(oneType.requestCount, 2);
    const mixed = snapshot([first, third, second]);
    assert.equal(mixed.requestType, 'mixed');
    assert.equal(mixed.requestCount, 3);
  }
});

test('위젯은 장시간 작업도 마지막 실행 상태에 따라 세고 연결이 끊기면 표시를 비운다', () => {
  const session = { ...working, execution: 'working', freshness: 'recent', attention: 'none' };
  const sessions = [
    session, { ...session, nativeSessionId: 'long-running', freshness: 'stale' },
    { ...session, nativeSessionId: 'stopped', execution: 'unknown' },
    { ...session, nativeSessionId: 'interrupted', execution: 'interrupted' },
    { ...session, nativeSessionId: 'ended', execution: 'ended' },
  ];
  assert.equal(widgetSnapshot({ connection: 'connected', sessions }).workingCount, 2);
  assert.equal(widgetSnapshot({ connection: 'connected', sessions: [] }).workingCount, 0);
  assert.equal(widgetSnapshot({ connection: 'unavailable', sessions }).workingCount, 0);
});

test('트레이 메뉴는 감시·알림 상태를 표시하고 네이티브 알림 클릭은 원래 세션을 연다', async () => {
  let tray;
  const shown = [];
  const operations = [];
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setContextMenu(items) { this.items = Object.fromEntries(items.filter(item => item.id).map(item => [item.id, item])); }
    setToolTip(value) { this.tooltip = value; }
    destroy() { this.destroyed = true; }
  }
  class Notification extends EventEmitter {
    static isSupported() { return true; }
    constructor(options) { super(); this.options = options; }
    show() { shown.push(this); this.emit('show'); }
    close() { this.closed = true; this.emit('close'); }
  }
  const native = createNativeControls({ Tray, Menu: { buildFromTemplate: items => items }, Notification }, 'icon.ico', {
    openDashboard: identity => operations.push(['open', identity]),
    setPaused: checked => operations.push(['pause', checked]),
    setWidgetVisible: checked => operations.push(['widget', checked]),
    quit: () => operations.push(['quit']),
  });
  const view = { widget: { connected: true, sessionCount: 2, attentionCount: 1 }, paused: false, visible: true };
  native.update({ ...view, feed: 'unsupported' });
  assert.match(tray.items['notification-status'].label, /미지원/);
  native.update({ ...view, feed: 'connected', paused: true });
  assert.match(tray.tooltip, /세션 2개 · 확인 필요 1개/);
  assert.equal(tray.items['pause-notifications'].checked, true);
  tray.items['open-dashboard'].click();
  tray.items['pause-notifications'].click({ checked: false });
  tray.items['show-widget'].click({ checked: false });
  await setImmediate();
  assert.deepEqual(operations, [['open', undefined], ['pause', false], ['widget', false]]);

  for (const identity of [approval, working]) native.notify({ identity, title: 'Amatta', body: '확인 필요' });
  assert.deepEqual(shown[0].options, { title: 'Amatta', body: '확인 필요', icon: 'icon.ico' });
  shown[0].emit('close', { reason: 'timedOut' });
  shown[0].emit('click');
  assert.deepEqual(operations.at(-1), ['open', approval]);
  shown[1].emit('failed');
  assert.match(tray.items['notification-status'].label, /전송 실패/);
  native.notify({ identity: working, title: 'Amatta', body: '다음 신호' });
  tray.items.quit.click();
  assert.deepEqual(operations.at(-1), ['quit']);
  native.dispose();
  assert.equal(tray.destroyed, true);
  assert.equal(shown[2].closed, true);
  shown[2].emit('click');
  assert.deepEqual(operations.at(-1), ['quit']);
});
