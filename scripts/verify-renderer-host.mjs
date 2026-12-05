import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createNotificationPolicy } from '../src/domain/notification-policy.mjs';
import { copyCharacterPrompt, createSessionNavigation, isSessionIdentity, projectSetupCommands, widgetBounds, widgetSnapshot } from '../src/main/desktop-native.mjs';
import { createSettingsStore } from '../src/main/desktop-settings.mjs';
import { readDesktopState, readProjectPath, readSessionDetail, watchNotificationEvents } from '../src/main/desktop-state.mjs';
import { createWidgetReminders, pruneWidgetReminders, widgetWithReminder } from '../src/main/widget-reminders.mjs';

function installedWindowsBrowser() {
  if (process.platform !== 'win32') throw new Error('브라우저 렌더러 검증에는 Windows가 필요합니다.');
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const [name, path] of [['Edge', 'Microsoft/Edge/Application/msedge.exe'], ['Chrome', 'Google/Chrome/Application/chrome.exe']]) {
    const executablePath = roots.map(root => join(root, path)).find(file => existsSync(file));
    if (executablePath) return { name, executablePath };
  }
  throw new Error('설치된 Microsoft Edge 또는 Google Chrome을 찾을 수 없습니다.');
}

const origin = 'http://127.0.0.1';
const dashboardUrl = origin + '/index.html';
const widgetUrl = dashboardUrl + '?view=widget';

async function createPage(browser, root, viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  // Route only the packaged app and its local assets in both isolated contexts.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    if (url.pathname === '/index.html') return route.fulfill({ path: join(root, 'dist/index.html') });
    if (/^\/assets\/[\w.-]+\.(?:css|js|woff2|png|svg)$/u.test(url.pathname)) {
      return route.fulfill({ path: join(root, 'dist', url.pathname.slice(1)) });
    }
    return route.abort();
  });
  return context.newPage();
}

// Run the production preload with just its Electron IPC primitives substituted.
// This exercises its callback argument projection and unsubscribe behavior too.
async function installPreload(page, url, preload, handlers) {
  await page.exposeBinding('invokeAmatta', ({ frame }, channel, ...args) => {
    const handler = Object.hasOwn(handlers, channel) && handlers[channel];
    if (frame !== page.mainFrame() || frame.url() !== url || !handler || args.length !== handler.length) {
      throw new Error('허용되지 않은 화면 요청입니다.');
    }
    return handler(...args);
  });
  const contents = await readFile(preload, 'utf8');
  await page.addInitScript({ content: `(() => {
    const listeners = new Map();
    function remove(channel, listener) { listeners.get(channel)?.delete(listener); }
    const require = () => ({
      contextBridge: { exposeInMainWorld(key, api) { Object.defineProperty(window, key, { value: Object.freeze(api) }); } },
      ipcRenderer: {
        invoke: (...args) => window.invokeAmatta(...args),
        on(channel, listener) {
          if (!listeners.has(channel)) listeners.set(channel, new Set());
          listeners.get(channel).add(listener);
        },
        off: remove, removeListener: remove,
      },
    });
    window.addEventListener('amatta-verification-message', ({ detail }) => {
      for (const listener of listeners.get(detail.channel) ?? []) listener({}, detail.value);
    });
    ${contents}
  })();` });
}

async function send(page, url, channel, value) {
  if (page.isClosed() || page.url() !== url) return;
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('amatta-verification-message', { detail })), { channel, value });
}

export async function launchRenderer(connectionFile, profile, root) {
  const installed = installedWindowsBrowser();
  const browser = await chromium.launch({ executablePath: installed.executablePath, chromiumSandbox: true });
  let timer;
  let stopWatching;
  let closing = false;
  const close = () => {
    closing = true;
    clearTimeout(timer);
    stopWatching?.();
    return browser.close();
  };
  try {
    const [page, widget] = await Promise.all([
      createPage(browser, root, { width: 1280, height: 840 }), createPage(browser, root, { width: 320, height: 48 }),
    ]);
    const settings = createSettingsStore(join(profile, 'settings.json'));
    let theme = await settings.readTheme();
    let loginStart = false;
    let systemScheme = 'light';
    const applyTheme = () => Promise.all([page, widget].map(view =>
      view.emulateMedia({ colorScheme: theme === 'system' ? systemScheme : theme })));
    await applyTheme();
    let appearance = await settings.readWidgetAppearance();
    let preferences = await settings.read();
    let feed = 'unavailable';
    const decide = createNotificationPolicy();
    const reminders = createWidgetReminders();
    let dashboardVisible = true;
    async function setDashboardVisible(visible) {
      dashboardVisible = visible;
      await send(page, dashboardUrl, 'amatta:dashboard-visibility', visible);
    }
    function resizeWidget() {
      const { width, height } = widgetBounds({ x: 0, y: 0, width: 1280, height: 840 }, appearance.mode);
      return widget.setViewportSize({ width, height });
    }
    await resizeWidget();
    const writes = [];
    let summary = widgetSnapshot(null);
    const widgetState = () => widgetWithReminder(summary, appearance, reminders);
    const publishWidget = () => send(widget, widgetUrl, 'amatta:widget-changed', widgetState());
    let inFlight;
    const dragPhases = [];
    const navigation = createSessionNavigation();

    function refresh() {
      if (inFlight) return inFlight;
      const captured = reminders.receipts();
      inFlight = readDesktopState(connectionFile).then(async state => {
        const previousReminder = reminders.active();
        pruneWidgetReminders(state, captured, reminders);
        const next = widgetSnapshot(state);
        if (!closing && (JSON.stringify(next) !== JSON.stringify(summary) ||
            JSON.stringify(previousReminder) !== JSON.stringify(reminders.active()))) {
          summary = next;
          await publishWidget();
        }
        return state;
      }).finally(() => { inFlight = undefined; });
      return inFlight;
    }
    async function poll() {
      try { await refresh(); }
      catch (error) { if (!closing) console.error('위젯 검증 호스트 오류', error.message); }
      if (!closing) timer = setTimeout(poll, 1500);
    }
    await installPreload(page, dashboardUrl, join(root, 'src/preload/desktop.cjs'), {
      'amatta:read-state': async () => ({ ...reminders.dashboardState(await refresh()), notificationFeed: feed }),
      'amatta:read-project-setup': () => projectSetupCommands(join(root, 'scripts'), connectionFile),
      'amatta:read-session-detail': (identity, runId) =>
        dashboardVisible ? readSessionDetail(connectionFile, identity, runId, reminders.receipts()) : null,
      'amatta:read-settings': settings.read,
      'amatta:read-login-start': () => loginStart,
      'amatta:write-login-start': enabled => {
        if (typeof enabled !== 'boolean') throw new TypeError('자동 시작 설정에는 불리언 값이 필요합니다.');
        loginStart = enabled;
        return loginStart;
      },
      'amatta:read-theme': settings.readTheme,
      'amatta:write-theme': async value => {
        theme = await settings.writeTheme(value);
        await applyTheme();
        return theme;
      },
      'amatta:write-settings': async changes => {
        const next = await settings.write(changes);
        preferences = next;
        if (reminders.filter(next)) await publishWidget();
        await send(page, dashboardUrl, 'amatta:settings-changed', next);
        return next;
      },
      'amatta:read-widget-appearance': settings.readWidgetAppearance,
      'amatta:show-widget-on-primary': settings.showWidgetOnPrimary,
      'amatta:copy-character-prompt': prompt => copyCharacterPrompt(prompt, text => writes.push(text)),
      'amatta:write-widget-appearance': async changes => {
        appearance = await settings.writeWidgetAppearance(changes);
        await resizeWidget();
        await publishWidget();
        return appearance;
      },
      'amatta:copy-project-path': async identity => {
        const path = await readProjectPath(connectionFile, identity);
        if (!path) return false;
        writes.push(path);
        return true;
      },
      'amatta:take-open-session': navigation.take,
      'amatta:ack-open-session': navigation.acknowledge,
      'amatta:ack-widget-reminder': async (identity, ids) => {
        const inFront = await page.evaluate(() => document.visibilityState === 'visible' && document.hasFocus());
        if (!dashboardVisible || !inFront || !reminders.acknowledge(identity, ids)) return false;
        await publishWidget();
        return true;
      },
    });
    await installPreload(widget, widgetUrl, join(root, 'src/preload/widget.cjs'), {
      'amatta:read-widget': widgetState,
      'amatta:widget-drag': (phase, offset) => { dragPhases.push({ phase, offset }); },
      'amatta:widget-open': async identity => {
        if (identity !== null) {
          if (!isSessionIdentity(identity)) return false;
          const state = await refresh();
          if (!state.sessions.some(item => item.toolId === identity.toolId && item.sessionNamespace === identity.sessionNamespace &&
            item.nativeSessionId === identity.nativeSessionId)) return false;
          await send(page, dashboardUrl, 'amatta:open-session', navigation.open(identity));
        }
        await setDashboardVisible(true);
        await page.bringToFront();
        return true;
      },
    });
    await Promise.all([page.goto(dashboardUrl), widget.goto(widgetUrl)]);
    await setDashboardVisible(true);
    stopWatching = watchNotificationEvents(connectionFile, event => {
      const notice = decide(event, preferences);
      if (notice && !closing && reminders.record(notice, event.runId, appearance.mode === 'character') && appearance.mode === 'character') {
        void publishWidget()
          .catch(error => { if (!closing) console.error('위젯 검증 호스트 오류', error.message); });
      }
    }, status => { feed = status; });
    void poll();
    console.log('브라우저 렌더러', installed.name, browser.version());
    return {
      page, widget,
      setSystemScheme: async value => {
        systemScheme = value;
        await applyTheme();
      },
      readDragPhases: () => dragPhases.splice(0),
      resize: (width, height) => page.setViewportSize({ width, height }),
      captureClipboard: () => () => writes.slice(),
      closeWindow: () => setDashboardVisible(false), close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
