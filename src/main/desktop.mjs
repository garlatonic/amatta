import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, Notification, screen, session, shell, Tray } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNotificationPolicy } from '../domain/notification-policy.mjs';
import { createDesktopCollector } from './desktop-collector.mjs';
import { copyCharacterPrompt, createNativeControls, createSessionNavigation, isSessionIdentity, projectSetupCommands, widgetSnapshot } from './desktop-native.mjs';
import { readDesktopState, readProjectPath, readSessionDetail, watchNotificationEvents } from './desktop-state.mjs';
import { createSettingsStore } from './desktop-settings.mjs';
import { createWidgetReminders, pruneWidgetReminders, widgetWithReminder } from './widget-reminders.mjs';
import { dragWidgetBounds, restoreWidgetBounds, widgetPositionForBounds } from './widget-position.mjs';
import { toastActivatorCLSID, updateToastShortcut, windowsAppId } from './windows-identity.mjs';
import { createWindowsLoginStart, loginStartArgument } from './windows-login.mjs';
import { activateWindowsTerminal, focusSessionTerminal } from './terminal-focus.mjs';

const pageFile = fileURLToPath(new URL('../../dist/index.html', import.meta.url));
const icon = fileURLToPath(new URL('./amatta.ico', import.meta.url));
const dashboardPage = { search: '', window: null };
const widgetPage = { search: '?view=widget', window: null };
let quitting = false;
let showDashboardOnReady = !process.argv.includes(loginStartArgument);
const navigation = createSessionNavigation();
const dashboardBackground = () => nativeTheme.shouldUseDarkColors ? '#181a1c' : '#ffffff';

function isViewUrl(view, address) {
  const url = URL.parse(address);
  if (url?.protocol !== 'file:' || url.search !== view.search || url.hash) return false;
  // Chromium and Node serialize the tilde in Windows short paths differently.
  try { return fileURLToPath(url) === pageFile; }
  catch { return false; }
}

function handle(view, channel, count, action) {
  ipcMain.handle(channel, (event, ...args) => {
    const contents = view.window?.webContents;
    if (quitting || !contents || contents.isDestroyed() || event.sender !== contents ||
        event.senderFrame !== contents.mainFrame || !isViewUrl(view, event.senderFrame.url) ||
        args.length !== count) throw new Error('허용되지 않은 화면 요청입니다.');
    return action(...args);
  });
}

function send(view, channel, value) {
  const contents = view.window?.webContents;
  if (!quitting && contents && !contents.isDestroyed() && isViewUrl(view, contents.getURL())) contents.send(channel, value);
}

function createWindow(view, options, preload) {
  const window = new BrowserWindow({
    title: 'Amatta', icon, show: false, backgroundColor: dashboardBackground(), ...options,
    webPreferences: {
      preload: fileURLToPath(new URL('../preload/' + preload, import.meta.url)),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false,
    },
  });
  view.window = window;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-frame-navigate', event => event.preventDefault());
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.once('closed', () => { view.window = null; });
  return window;
}

function showDashboard(identity) {
  if (quitting) return;
  const window = dashboardPage.window;
  if (identity) send(dashboardPage, 'amatta:open-session', navigation.open(identity));
  if (!window || window.isDestroyed()) {
    showDashboardOnReady = true;
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function start() {
  if (process.platform === 'win32' && app.isPackaged) updateToastShortcut(shell, app.getPath('appData'), process.execPath);
  const connectionFile = process.env.AMATTA_CONNECTION_FILE ||
    join(process.env.LOCALAPPDATA || app.getPath('appData'), 'Amatta', 'connection.json');
  const collector = createDesktopCollector(connectionFile);
  const settings = createSettingsStore(join(app.getPath('userData'), 'settings.json'));
  const decide = createNotificationPolicy();
  const reminders = createWidgetReminders();
  let preferences = null;
  let widgetVisible = true;
  let appearance;
  let widgetPosition;
  let theme;
  let drag = null;
  let widgetLoaded = false;
  let summary = widgetSnapshot(null);
  let feedStatus = 'unavailable';
  let native;
  let stopWatching;
  let timer;
  let snapshotInFlight;
  let stopped = false;

  function updateTray() {
    native?.update({ widget: summary, paused: preferences?.paused ?? null, visible: widgetVisible, feed: feedStatus });
  }
  const widgetState = () => widgetWithReminder(summary, appearance, reminders);
  const publishWidget = () => send(widgetPage, 'amatta:widget-changed', widgetState());
  function refresh() {
    if (snapshotInFlight) return snapshotInFlight;
    const captured = reminders.receipts();
    snapshotInFlight = readDesktopState(connectionFile).then(state => {
      const previousReminder = reminders.active();
      pruneWidgetReminders(state, captured, reminders);
      const next = widgetSnapshot(state);
      if (!quitting && (JSON.stringify(next) !== JSON.stringify(summary) ||
          JSON.stringify(previousReminder) !== JSON.stringify(reminders.active()))) {
        summary = next;
        updateTray();
        publishWidget();
      }
      return state;
    }).finally(() => { snapshotInFlight = null; });
    return snapshotInFlight;
  }
  async function poll() {
    try {
      await refresh();
    } finally {
      if (!quitting) timer = setTimeout(poll, 1500);
    }
  }
  function applyPreferences(next) {
    preferences = next;
    if (reminders.filter(next)) publishWidget();
    updateTray();
    send(dashboardPage, 'amatta:settings-changed', next);
    return next;
  }
  async function setWidgetVisible(show) {
    if (typeof show !== 'boolean') throw new Error('위젯 표시 설정이 올바르지 않습니다.');
    await settings.writeWidgetVisible(show);
    widgetVisible = show;
    if (!quitting && widgetLoaded) {
      if (show) widgetPage.window?.showInactive();
      else {
        finishWidgetDrag();
        widgetPage.window?.hide();
      }
    }
    updateTray();
  }
  function positionWidget() {
    finishWidgetDrag();
    widgetPage.window?.setBounds(restoreWidgetBounds(screen, appearance.mode, widgetPosition));
  }
  function finishWidgetDrag() {
    const moved = drag?.moved;
    drag = null;
    if (moved) {
      return settings.writeWidgetPosition(widgetPosition).catch(() => console.error('위젯 위치를 저장하지 못했습니다.'));
    }
  }
  function setWidgetDragPhase(phase, offset) {
    if (!['start', 'move', 'end'].includes(phase)) throw new Error('위젯 이동 요청이 올바르지 않습니다.');
    const win = widgetPage.window;
    if (!win?.isVisible()) return;
    const bounds = win.getBounds();
    if (phase === 'start') {
      if (!offset || !Number.isFinite(offset.x) || !Number.isFinite(offset.y) ||
          offset.x < 0 || offset.y < 0 || offset.x > bounds.width + 1 || offset.y > bounds.height + 1) {
        throw new Error('위젯을 잡은 위치가 올바르지 않습니다.');
      }
      finishWidgetDrag();
      drag = { offset: { x: offset.x, y: offset.y }, moved: false };
      return;
    }
    if (!drag) return;
    if (phase === 'move' || drag.moved) {
      const next = dragWidgetBounds(screen, appearance.mode, screen.getCursorScreenPoint(), drag.offset);
      if (next.x !== bounds.x || next.y !== bounds.y || next.width !== bounds.width || next.height !== bounds.height) {
        win.setBounds(next);
        widgetPosition = widgetPositionForBounds(screen, win.getBounds());
        drag.moved = true;
      }
    }
    if (phase === 'end') return finishWidgetDrag();
  }

  function shutdown() {
    if (quitting) return;
    finishWidgetDrag();
    quitting = true;
    clearTimeout(timer);
    stopWatching?.();
    for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.off(name, positionWidget);
    }
    native?.dispose();
    Promise.all([
      collector.stop().catch(() => console.error('Amatta 수집기를 정상 종료하지 못했습니다.')),
      settings.read().catch(() => {}), // Wait for earlier tray or dashboard settings writes.
    ]).finally(() => {
      stopped = true;
      app.quit();
    });
  }
  app.on('before-quit', event => {
    if (stopped) return;
    event.preventDefault();
    shutdown();
  });

  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  [preferences, widgetVisible, appearance, widgetPosition, theme] = await Promise.all([
    settings.read().catch(() => null), settings.readWidgetVisible().catch(() => false),
    settings.readWidgetAppearance().catch(() => ({ mode: 'simple', image: null })),
    settings.readWidgetPosition().catch(() => null),
    settings.readTheme().catch(() => 'system'),
  ]);
  if (quitting) return;
  nativeTheme.themeSource = theme;
  native = createNativeControls({ Tray, Menu, Notification }, icon, {
    openDashboard: showDashboard, quit: () => app.quit(),
    setPaused: async paused => applyPreferences(await settings.update({ paused })), setWidgetVisible,
  });
  updateTray();
  const titleBarOverlay = () => ({
    height: 38, color: dashboardBackground(), symbolColor: nativeTheme.shouldUseDarkColors ? '#efefed' : '#202020',
  });
  const windowsTitleBar = process.platform === 'win32';
  const dashboard = createWindow(dashboardPage, { width: 1280, height: 840, minWidth: 800, minHeight: 600,
    ...(windowsTitleBar ? { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay() } : {}),
  }, 'desktop.cjs');
  if (windowsTitleBar && !app.isPackaged) {
    // Group the source window separately. Development toasts use the process-level AppUserModelID.
    dashboard.setAppDetails({
      appId: windowsAppId + '.Dev',
      appIconPath: icon,
      relaunchCommand: `"${process.execPath}" "${app.getAppPath()}"`,
      relaunchDisplayName: 'Amatta',
    });
  }
  const syncDashboardBackground = () => {
    dashboard.setBackgroundColor(dashboardBackground());
    if (windowsTitleBar) dashboard.setTitleBarOverlay(titleBarOverlay());
  };
  nativeTheme.on('updated', syncDashboardBackground);
  dashboard.once('closed', () => nativeTheme.off('updated', syncDashboardBackground));
  const dashboardVisible = () => dashboard.isVisible() && !dashboard.isMinimized();
  handle(dashboardPage, 'amatta:titlebar-command', 1, command => {
    if (!dashboardVisible() || !dashboard.isFocused()) return;
    switch (command) {
      case 'undo': case 'redo': case 'cut': case 'copy': case 'paste': case 'selectAll':
        return dashboard.webContents[command]();
      case 'close': return dashboard.close();
      case 'quit': return app.quit();
      case 'help':
        return dialog.showMessageBox(dashboard, {
          type: 'info', title: 'Amatta 사용 안내', message: 'Amatta ' + app.getVersion(), buttons: ['확인'],
          detail: [
            '세션이 0개라면 설정 → 프로젝트 연결에서 사용하는 CLI의 명령을 복사하세요. 작업할 프로젝트의 PowerShell에서 실행한 뒤 같은 폴더에서 CLI를 새로 여세요. /hooks에서 Amatta 명령을 검토하고 메시지를 보내면 세션 목록에서 확인할 수 있습니다.',
            '알림을 누르면 해당 세션의 프로젝트와 최근 활동이 열립니다. 세션 목록의 보라색 점은 아직 읽지 않은 알림입니다. 승인과 답변은 원래 터미널에서 진행하세요. 뒤로·앞으로 버튼으로 방금 보던 화면에 돌아갈 수 있습니다.',
            '설정 → 위젯 모양에서 심플형이나 캐릭터형을 고르세요. 위젯을 클릭하면 관련 세션이 열립니다. 위젯을 찾으려면 보기 → 위젯 표시를 선택하세요.',
            '대시보드를 닫아도 트레이에서 알림을 받습니다. 관찰을 끝내려면 파일이나 트레이 메뉴에서 Amatta 종료를 선택하세요.',
          ].join('\n\n'),
        }).then(() => {});
      default: throw new Error('지원하지 않는 제목 표시줄 명령입니다.');
    }
  });
  const sendVisibility = () => send(dashboardPage, 'amatta:dashboard-visibility', dashboardVisible());
  for (const event of ['show', 'hide', 'minimize', 'restore']) dashboard.on(event, sendVisibility);
  dashboard.webContents.on('did-finish-load', sendVisibility);
  // Windows can skip before-quit during logoff or shutdown. A confirmed
  // session-end permits best-effort cleanup without delaying the OS shutdown.
  dashboard.once('session-end', shutdown);
  dashboard.on('close', event => {
    if (!quitting) { event.preventDefault(); dashboard.hide(); }
  });
  dashboard.once('ready-to-show', () => { if (!quitting && showDashboardOnReady) dashboard.show(); });
  const initialBounds = restoreWidgetBounds(screen, appearance.mode, widgetPosition);
  const widget = createWindow(widgetPage, {
    ...initialBounds,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    frame: false, resizable: false, movable: true, minimizable: false,
    maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true,
  }, 'widget.cjs');
  // Windows can adjust constructor bounds near the taskbar on a scaled display.
  widget.setBounds(initialBounds);
  widget.on('hide', finishWidgetDrag);
  widget.on('blur', finishWidgetDrag);
  widget.webContents.on('render-process-gone', finishWidgetDrag);
  widget.once('session-end', shutdown);
  widget.once('ready-to-show', () => {
    widgetLoaded = true;
    if (!quitting && widgetVisible) widget.showInactive();
  });
  widget.on('close', event => {
    if (!quitting) {
      event.preventDefault();
      void setWidgetVisible(false).catch(() => console.error('위젯 표시 설정을 저장하지 못했습니다.'));
    }
  });
  for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(name, positionWidget);

  handle(dashboardPage, 'amatta:read-state', 0, async () => ({
    ...reminders.dashboardState(await refresh()), notificationFeed: feedStatus,
  }));
  const scriptsDir = app.isPackaged ? join(process.resourcesPath, 'cli', 'scripts') : join(app.getAppPath(), 'scripts');
  handle(dashboardPage, 'amatta:read-project-setup', 0, () => projectSetupCommands(scriptsDir, connectionFile));
  handle(dashboardPage, 'amatta:read-session-detail', 2, (identity, runId) =>
    dashboardVisible() ? readSessionDetail(connectionFile, identity, runId, reminders.receipts()) : null);
  let focusingTerminal = false;
  const focusScript = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked', 'src', 'main', 'focus-terminal.ps1')
    : fileURLToPath(new URL('./focus-terminal.ps1', import.meta.url));
  handle(dashboardPage, 'amatta:focus-terminal', 2, async (identity, runId) => {
    if (!dashboardVisible() || !dashboard.isFocused()) return 'blocked';
    if (focusingTerminal) return 'busy';
    focusingTerminal = true;
    try {
      return await focusSessionTerminal(await refresh(), identity, runId,
        (id, uniquePrefix) => activateWindowsTerminal(focusScript, id, uniquePrefix));
    } finally { focusingTerminal = false; }
  });
  handle(dashboardPage, 'amatta:read-settings', 0, async () => {
    if (!preferences) {
      const value = await settings.read();
      if (!preferences) applyPreferences(value);
    }
    return preferences;
  });
  handle(dashboardPage, 'amatta:write-settings', 1, async value => applyPreferences(await settings.write(value)));
  const loginStart = process.platform === 'win32' ? createWindowsLoginStart(app, process.execPath) : null;
  handle(dashboardPage, 'amatta:read-login-start', 0, () => loginStart?.read() ?? false);
  handle(dashboardPage, 'amatta:write-login-start', 1, enabled => {
    if (!loginStart) throw new Error('Windows에서 사용할 수 있는 설정입니다.');
    return loginStart.write(enabled);
  });
  handle(dashboardPage, 'amatta:read-theme', 0, settings.readTheme);
  handle(dashboardPage, 'amatta:write-theme', 1, async value => {
    const preference = await settings.writeTheme(value);
    nativeTheme.themeSource = preference;
    return preference;
  });
  handle(dashboardPage, 'amatta:read-widget-appearance', 0, settings.readWidgetAppearance);
  handle(dashboardPage, 'amatta:show-widget-on-primary', 0, async () => {
    drag = null;
    await settings.showWidgetOnPrimary();
    widgetVisible = true;
    widgetPosition = null;
    if (quitting) return;
    widget.setBounds(restoreWidgetBounds(screen, appearance.mode, null));
    updateTray();
    if (widget.webContents.isCrashed()) await widget.loadFile(pageFile, { query: { view: 'widget' } });
    if (!quitting && widgetVisible) {
      widget.showInactive();
      widget.moveTop();
    }
  });
  handle(dashboardPage, 'amatta:copy-character-prompt', 1, prompt =>
    copyCharacterPrompt(prompt, text => clipboard.writeText(text)));
  handle(dashboardPage, 'amatta:write-widget-appearance', 1, async changes => {
    const next = await settings.writeWidgetAppearance(changes);
    const resized = next.mode !== appearance.mode;
    appearance = next;
    if (resized) positionWidget();
    publishWidget();
    return appearance;
  });
  handle(dashboardPage, 'amatta:take-open-session', 0, navigation.take);
  handle(dashboardPage, 'amatta:ack-open-session', 1, navigation.acknowledge);
  handle(dashboardPage, 'amatta:ack-widget-reminder', 2, (identity, ids) => {
    if (!dashboardVisible() || !dashboard.isFocused() ||
        !reminders.acknowledge(identity, ids)) return false;
    publishWidget();
    return true;
  });
  handle(dashboardPage, 'amatta:copy-project-path', 1, async identity => {
    const path = await readProjectPath(connectionFile, identity);
    if (!path) return false;
    clipboard.writeText(path);
    return true;
  });
  handle(widgetPage, 'amatta:read-widget', 0, widgetState);
  handle(widgetPage, 'amatta:widget-drag', 2, setWidgetDragPhase);
  handle(widgetPage, 'amatta:widget-open', 1, async identity => {
    if (identity === null) { showDashboard(); return true; }
    if (!isSessionIdentity(identity)) return false;
    const state = await refresh();
    if (!state.sessions.some(item => item.toolId === identity.toolId && item.sessionNamespace === identity.sessionNamespace &&
        item.nativeSessionId === identity.nativeSessionId)) return false;
    showDashboard(identity);
    return true;
  });

  const pages = Promise.all([dashboard.loadFile(pageFile), widget.loadFile(pageFile, { query: { view: 'widget' } })]);
  const monitor = async () => {
    try { await collector.start(); } catch { console.error('Amatta 수집기 연결을 확인해 주세요.'); }
    if (quitting) return;
    stopWatching = watchNotificationEvents(connectionFile, event => {
      if (quitting || !preferences) return;
      const notice = decide(event, preferences);
      if (notice) {
        native.notify(notice);
        const showInWidget = appearance.mode === 'character' && widgetVisible;
        if (reminders.record(notice, event.runId, showInWidget) && showInWidget) publishWidget();
      }
    }, status => { feedStatus = status; updateTray(); });
    void poll();
  };
  await Promise.all([pages, monitor()]);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? windowsAppId : process.execPath);
    if (app.isPackaged) app.setToastActivatorCLSID(toastActivatorCLSID);
  }
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes(loginStartArgument)) showDashboard();
  });
  app.on('activate', () => showDashboard());
  app.whenReady().then(start).catch(() => {
    console.error('Amatta 화면을 열 수 없습니다. npm run build 실행 후 다시 시작해 주세요.');
    process.exitCode = 1;
    app.quit();
  });
}
