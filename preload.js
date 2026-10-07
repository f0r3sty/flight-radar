const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('radar', {
  getAircraft: (bbox) => ipcRenderer.invoke('aircraft:get', bbox),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  getRadarImage: (url) => ipcRenderer.invoke('radar:img', url),
  getText: (url) => ipcRenderer.invoke('fetch:text', url),
  openWidget: () => ipcRenderer.invoke('widget:open'),
  widgetGoto: (data) => ipcRenderer.invoke('widget:goto', data),
  closeWidget: () => ipcRenderer.invoke('widget:close'),
  setWidgetPin: (mode) => ipcRenderer.invoke('widget:pin', mode),
  onGoto: (cb) => ipcRenderer.on('goto-icao', (_e, d) => cb(d)),
});