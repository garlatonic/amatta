const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, listener) {
  if (typeof listener !== 'function') throw new TypeError('리스너가 필요합니다.');
  const forward = (_event, value) => listener(value);
  ipcRenderer.on(channel, forward);
  return () => ipcRenderer.removeListener(channel, forward);
}

contextBridge.exposeInMainWorld('amattaWidget', {
  readState: () => ipcRenderer.invoke('amatta:read-widget'),
  onStateChanged: listener => subscribe('amatta:widget-changed', listener),
  openSession: identity => ipcRenderer.invoke('amatta:widget-open', identity),
  setDragPhase: (phase, offset = null) => ipcRenderer.invoke('amatta:widget-drag', phase, offset),
});
