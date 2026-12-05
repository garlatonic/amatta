const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, listener) {
  if (typeof listener !== 'function') throw new TypeError('리스너가 필요합니다.');
  const forward = (_event, value) => listener(value);
  ipcRenderer.on(channel, forward);
  return () => ipcRenderer.removeListener(channel, forward);
}

// The native window may already be showing when React subscribes, or hidden
// while Chromium still reports a visible document.
let dashboardVisible = false;
ipcRenderer.on('amatta:dashboard-visibility', (_event, visible) => { dashboardVisible = visible; });

contextBridge.exposeInMainWorld('amatta', {
  runTitleBarCommand: command => ipcRenderer.invoke('amatta:titlebar-command', command),
  onDashboardVisibility: listener => {
    const unsubscribe = subscribe('amatta:dashboard-visibility', listener);
    listener(dashboardVisible);
    return unsubscribe;
  },
  readState: () => ipcRenderer.invoke('amatta:read-state'),
  readProjectSetup: () => ipcRenderer.invoke('amatta:read-project-setup'),
  readSessionDetail: (identity, runId) => ipcRenderer.invoke('amatta:read-session-detail', identity, runId),
  focusTerminal: (identity, runId) => ipcRenderer.invoke('amatta:focus-terminal', identity, runId),
  readSettings: () => ipcRenderer.invoke('amatta:read-settings'),
  writeSettings: settings => ipcRenderer.invoke('amatta:write-settings', settings),
  readLoginStart: () => ipcRenderer.invoke('amatta:read-login-start'),
  writeLoginStart: enabled => ipcRenderer.invoke('amatta:write-login-start', enabled),
  readTheme: () => ipcRenderer.invoke('amatta:read-theme'),
  writeTheme: value => ipcRenderer.invoke('amatta:write-theme', value),
  readWidgetAppearance: () => ipcRenderer.invoke('amatta:read-widget-appearance'),
  showWidgetOnPrimary: () => ipcRenderer.invoke('amatta:show-widget-on-primary'),
  copyCharacterPrompt: prompt => ipcRenderer.invoke('amatta:copy-character-prompt', prompt),
  writeWidgetAppearance: changes => ipcRenderer.invoke('amatta:write-widget-appearance', changes),
  copyProjectPath: identity => ipcRenderer.invoke('amatta:copy-project-path', identity),
  onSettingsChanged: listener => subscribe('amatta:settings-changed', listener),
  onOpenSession: listener => subscribe('amatta:open-session', listener),
  takeOpenSession: () => ipcRenderer.invoke('amatta:take-open-session'),
  ackOpenSession: id => ipcRenderer.invoke('amatta:ack-open-session', id),
  acknowledgeWidgetReminder: (identity, ids) => ipcRenderer.invoke('amatta:ack-widget-reminder', identity, ids),
});
