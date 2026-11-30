import { app, BrowserWindow, clipboard, ipcMain, Menu, Notification, screen, session, shell, Tray } from 'electron';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createNotificationPolicy } from '../domain/notification-policy.mjs';
import { createDesktopCollector } from './desktop-collector.mjs';
import { copyCharacterPrompt, createNativeControls, createSessionNavigation, isSessionIdentity, widgetBounds, widgetSnapshot } from './desktop-native.mjs';
import { readDesktopState, readProjectPath, readSessionDetail, watchNotificationEvents } from './desktop-state.mjs';
import { createSettingsStore } from './desktop-settings.mjs';
import { createWidgetReminders, pruneWidgetReminders, widgetWithReminder } from './widget-reminders.mjs';
import { toastActivatorCLSID, updateToastShortcut, windowsAppId } from './windows-identity.mjs';

const pageFile = fileURLToPath(new URL('../../dist/index.html', import.meta.url));
const pageUrl = pathToFileURL(pageFile).href;
const icon = fileURLToPath(new URL('./amatta.ico', import.meta.url));
const dashboardPage = { url: pageUrl, window: null };
const widgetPage = { url: pageUrl + '?view=widget', window: null };
let quitting = false;
const navigation = createSessionNavigation();

function handle(view, channel, count, action) {
  ipcMain.handle(channel, (event, ...args) => {
    const contents = view.window?.webContents;
    if (quitting || !contents || contents.isDestroyed() || event.sender !== contents ||
        event.senderFrame !== contents.mainFrame || event.senderFrame.url !== view.url ||
        args.length !== count) throw new Error('허용되지 않은 화면 요청입니다.');
    return action(...args);
  });
}

function send(view, channel, value) {
  const contents = view.window?.webContents;
  if (!quitting && contents && !contents.isDestroyed() && contents.getURL() === view.url) contents.send(channel, value);
}

function createWindow(view, options, preload) {
  const window = new BrowserWindow({
    title: 'Amatta', icon, show: false, backgroundColor: '#ffffff', ...options,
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
  if (!window || window.isDestroyed()) return;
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
      else widgetPage.window?.hide();
    }
    updateTray();
  }
  function positionWidget() {
    widgetPage.window?.setBounds(widgetBounds(screen.getPrimaryDisplay().workArea, appearance.mode));
  }

  function shutdown() {
    if (quitting) return;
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
  [preferences, widgetVisible, appearance] = await Promise.all([
    settings.read().catch(() => null), settings.readWidgetVisible().catch(() => false),
    settings.readWidgetAppearance().catch(() => ({ mode: 'simple', image: null })),
  ]);
  if (quitting) return;
  native = createNativeControls({ Tray, Menu, Notification }, icon, {
    openDashboard: showDashboard, quit: () => app.quit(),
    setPaused: async paused => applyPreferences(await settings.update({ paused })), setWidgetVisible,
  });
  updateTray();
  const dashboard = createWindow(dashboardPage, { width: 1280, height: 840, minWidth: 800, minHeight: 600 }, 'desktop.cjs');
  const dashboardVisible = () => dashboard.isVisible() && !dashboard.isMinimized();
  const sendVisibility = () => send(dashboardPage, 'amatta:dashboard-visibility', dashboardVisible());
  for (const event of ['show', 'hide', 'minimize', 'restore']) dashboard.on(event, sendVisibility);
  dashboard.webContents.on('did-finish-load', sendVisibility);
  // Windows can skip before-quit during logoff or shutdown. A confirmed
  // session-end permits best-effort cleanup without delaying the OS shutdown.
  dashboard.once('session-end', shutdown);
  dashboard.on('close', event => {
    if (!quitting) { event.preventDefault(); dashboard.hide(); }
  });
  dashboard.once('ready-to-show', () => { if (!quitting) dashboard.show(); });
  const widget = createWindow(widgetPage, {
    ...widgetBounds(screen.getPrimaryDisplay().workArea, appearance.mode),
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    frame: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true,
  }, 'widget.cjs');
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
    ...await refresh(), notificationFeed: feedStatus,
  }));
  handle(dashboardPage, 'amatta:read-session-detail', 2, (identity, runId) =>
    dashboardVisible() ? readSessionDetail(connectionFile, identity, runId, reminders.receipts()) : null);
  handle(dashboardPage, 'amatta:read-settings', 0, async () => {
    if (!preferences) {
      const value = await settings.read();
      if (!preferences) applyPreferences(value);
    }
    return preferences;
  });
  handle(dashboardPage, 'amatta:write-settings', 1, async value => applyPreferences(await settings.write(value)));
  handle(dashboardPage, 'amatta:read-widget-appearance', 0, settings.readWidgetAppearance);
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
        if (appearance.mode === 'character' && widgetVisible && reminders.record(notice, event.runId)) publishWidget();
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
  app.on('second-instance', () => showDashboard());
  app.on('activate', () => showDashboard());
  app.whenReady().then(start).catch(() => {
    console.error('Amatta 화면을 열 수 없습니다. npm run build 실행 후 다시 시작해 주세요.');
    process.exitCode = 1;
    app.quit();
  });
}
