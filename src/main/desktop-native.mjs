export function sessionIdentity({ toolId, sessionNamespace, nativeSessionId }) {
  return { toolId, sessionNamespace, nativeSessionId };
}

export function isSessionIdentity(value) {
  const keys = ['toolId', 'sessionNamespace', 'nativeSessionId'];
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key) && typeof value[key] === 'string' &&
      value[key].length > 0 && value[key].length <= 256);
}

export function copyCharacterPrompt(prompt, writeText) {
  if (typeof prompt !== 'string' || prompt.length > 4096 || !prompt.trim() || prompt.includes('\0')) {
    throw new Error('복사할 캐릭터 프롬프트가 올바르지 않습니다.');
  }
  writeText(prompt);
}

// A reload may destroy a renderer between sending IPC and handling the click.
// Only the renderer that accepted the latest request can clear its target.
export function createSessionNavigation() {
  let id = 0;
  let pending = null;
  return {
    open(identity) { pending = { id: ++id, identity }; return pending; },
    take() { return pending; },
    acknowledge(acceptedId) {
      if (!Number.isSafeInteger(acceptedId) || acceptedId <= 0) throw new Error('세션 이동 번호가 올바르지 않습니다.');
      if (acceptedId === pending?.id) pending = null;
    },
  };
}

export function widgetSnapshot(snapshot) {
  const connected = snapshot?.connection === 'connected';
  const sessions = connected ? snapshot.sessions : [];
  let sessionCount = 0;
  let attentionCount = 0;
  let target = null;
  let priority = -1;
  let time = -Infinity;
  for (const item of sessions) {
    const active = item.execution !== 'ended';
    const needsAttention = item.attention !== 'none';
    if (active) sessionCount++;
    if (needsAttention) attentionCount++;
    if (!active && !needsAttention) continue;
    const rank = Number(needsAttention);
    const received = Date.parse(item.lastReceivedAt ?? item.lastObservedAt) || 0;
    if (rank > priority || (rank === priority && received > time)) {
      target = sessionIdentity(item);
      priority = rank;
      time = received;
    }
  }
  return { connected, sessionCount, attentionCount, target };
}

export function widgetBounds({ x, y, width, height }, mode) {
  const character = mode === 'character';
  const w = Math.min(width, character ? 100 : 320);
  const h = Math.min(height, character ? 88 : 48);
  return { x: x + Math.floor((width - w) / 2), y: y + Math.min(8, height - h), width: w, height: h };
}

// Windows Notification Center keeps up to 20 notifications per app, in FIFO order.
const notificationCenterLimit = 20;

export function createNativeControls({ Tray, Menu, Notification }, icon, actions) {
  const tray = new Tray(icon);
  const activeToasts = new Set();
  let disposed = false;
  let failed = false;
  let previousMenu = '';
  let view;

  function menu() {
    if (disposed || !view) return;
    const { widget, paused, visible, feed } = view;
    const observed = widget.connected
      ? `관측 중인 세션 ${widget.sessionCount}개 · 확인 필요 ${widget.attentionCount}개`
      : '수집기 연결 확인 중';
    let availability = '알림 감시 중';
    if (feed === 'unsupported') availability = '알림 피드 미지원 · 수집기 업데이트 필요';
    else if (feed !== 'connected') availability = '알림 피드 연결 확인 중';
    else if (!Notification.isSupported()) availability = '이 환경의 시스템 알림 미지원';
    else if (failed) availability = '시스템 알림 전송 실패';
    else if (paused === null) availability = '알림 설정 미확인';
    else if (paused) availability = '알림 일시 정지 중';
    const key = JSON.stringify([observed, availability, paused, visible]);
    if (key === previousMenu) return;
    previousMenu = key;
    const toggle = (set, checked) => {
      Promise.resolve().then(() => set(checked)).catch(() => {
        // Windows toggled the menu item before attempting the durable write.
        previousMenu = '';
        menu();
        console.error('Amatta 트레이 설정을 저장하지 못했습니다.');
      });
    };
    tray.setToolTip('Amatta · ' + observed + '\n' + availability);
    tray.setContextMenu(Menu.buildFromTemplate([
      { id: 'open-dashboard', label: 'Amatta 열기', click: () => actions.openDashboard() },
      { type: 'separator' },
      { id: 'monitor-status', label: observed, enabled: false },
      { id: 'notification-status', label: availability, enabled: false },
      { id: 'pause-notifications', label: '알림 일시 정지', type: 'checkbox', checked: paused === true,
        enabled: paused !== null, click: item => toggle(actions.setPaused, item.checked) },
      { id: 'show-widget', label: '상단 위젯 표시', type: 'checkbox', checked: visible,
        click: item => toggle(actions.setWidgetVisible, item.checked) },
      { type: 'separator' },
      { id: 'quit', label: 'Amatta 종료', click: actions.quit },
    ]));
  }
  tray.on('click', () => actions.openDashboard());
  tray.on('double-click', () => actions.openDashboard());

  function notify(notice) {
    if (disposed || !Notification.isSupported()) return;
    let toast;
    try {
      toast = new Notification({ title: notice.title, body: notice.body, icon });
      activeToasts.add(toast);
      const release = () => activeToasts.delete(toast);
      toast.once('click', () => {
        if (!disposed && activeToasts.has(toast)) actions.openDashboard(notice.identity);
        release();
      });
      toast.on('close', event => {
        // After its banner times out, the item can still be activated in Notification Center.
        if (event?.reason !== 'timedOut') release();
      });
      toast.once('show', () => { failed = false; menu(); });
      toast.once('failed', () => { failed = true; release(); menu(); });
      toast.show();
      if (activeToasts.size > notificationCenterLimit) {
        const oldest = activeToasts.values().next().value;
        activeToasts.delete(oldest);
        oldest.close();
      }
    } catch {
      activeToasts.delete(toast);
      failed = true;
      menu();
    }
  }

  return {
    update(next) { view = next; menu(); },
    notify,
    dispose() {
      disposed = true;
      for (const toast of activeToasts) toast.close();
      activeToasts.clear();
      tray.destroy();
    },
  };
}
