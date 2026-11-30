const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, listener) {
  if (typeof listener !== 'function') throw new TypeError('리스너가 필요합니다.');
  const forward = (_event, value) => listener(value);
  ipcRenderer.on(channel, forward);
  return () => ipcRenderer.removeListener(channel, forward);
}

contextBridge.exposeInMainWorld('amatta', {
  readState: () => ipcRenderer.invoke('amatta:read-state'),
  readSettings: () => ipcRenderer.invoke('amatta:read-settings'),
  writeSettings: settings => ipcRenderer.invoke('amatta:write-settings', settings),
  readWidgetAppearance: () => ipcRenderer.invoke('amatta:read-widget-appearance'),
  copyCharacterPrompt: prompt => ipcRenderer.invoke('amatta:copy-character-prompt', prompt),
  writeWidgetAppearance: changes => ipcRenderer.invoke('amatta:write-widget-appearance', changes),
  copyProjectPath: identity => ipcRenderer.invoke('amatta:copy-project-path', identity),
  onSettingsChanged: listener => subscribe('amatta:settings-changed', listener),
  onOpenSession: listener => subscribe('amatta:open-session', listener),
  takeOpenSession: () => ipcRenderer.invoke('amatta:take-open-session'),
  ackOpenSession: id => ipcRenderer.invoke('amatta:ack-open-session', id),
  acknowledgeWidgetReminder: (identity, ids) => ipcRenderer.invoke('amatta:ack-widget-reminder', identity, ids),
});
