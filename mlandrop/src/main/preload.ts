import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { MmLANDropApi, MmLANDropEventMap } from '../shared/ipc-api';

// Keep runtime channel names inline because Electron sandboxed preload scripts
// cannot require local relative CommonJS modules.
const ALLOWED_EVENTS = new Set<keyof MmLANDropEventMap>([
  'peers:updated',
  'incoming:request',
  'transfer:progress',
  'transfer:completed',
  'transfer:interrupted',
  'transfer:rejected',
  'transfer:cancelled',
  'transfer:verification_code',
  'transfer:pin_required',
  'security:key_mismatch',
  'settings:updated',
  'ui:quick_send',
  'ui:prefill_paths',
  'webdrop:updated',
]);

const api: MmLANDropApi = {
  getLocalInfo: () => ipcRenderer.invoke('local:getInfo'),
  listPeers: () => ipcRenderer.invoke('peers:list'),
  refreshPeers: () => ipcRenderer.invoke('peers:refresh'),
  addManualPeer: (ipOrHostPort) =>
    ipcRenderer.invoke('peers:addManual', ipOrHostPort),
  sendText: (peerIds, text, pins) =>
    ipcRenderer.invoke('transfer:sendText', peerIds, text, pins),
  sendPaths: (peerIds, paths, pins, options) =>
    ipcRenderer.invoke('transfer:sendPaths', peerIds, paths, pins, options),
  respondIncoming: (transferId, decision) =>
    ipcRenderer.invoke('incoming:respond', transferId, decision),
  cancelTransfer: (transferId) =>
    ipcRenderer.invoke('transfer:cancel', transferId),
  pauseTransfer: (transferId) =>
    ipcRenderer.invoke('transfer:pause', transferId),
  resumeTransfer: (transferId, pin) =>
    ipcRenderer.invoke('transfer:resume', transferId, pin),
  dismissInterrupted: (transferId) =>
    ipcRenderer.invoke('interrupted:dismiss', transferId),
  listInterrupted: () => ipcRenderer.invoke('interrupted:list'),
  listHistory: (limit) => ipcRenderer.invoke('history:list', limit),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  deleteHistoryEntry: (id) => ipcRenderer.invoke('history:delete', id),
  listTrustedPeers: () => ipcRenderer.invoke('trusted:list'),
  renameTrustedPeer: (deviceId, alias) =>
    ipcRenderer.invoke('trusted:rename', deviceId, alias),
  removeTrustedPeer: (deviceId) =>
    ipcRenderer.invoke('trusted:remove', deviceId),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (input) => ipcRenderer.invoke('settings:update', input),
  listNetworkInterfaces: () => ipcRenderer.invoke('network:listInterfaces'),
  openFolder: (targetPath) =>
    ipcRenderer.invoke('shell:openFolder', targetPath),
  checkFirewallStatus: () => ipcRenderer.invoke('firewall:check'),
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  readClipboardText: () => ipcRenderer.invoke('clipboard:readText'),
  writeClipboardText: (text) =>
    ipcRenderer.invoke('clipboard:writeText', text),
  stageClipboardImage: () => ipcRenderer.invoke('clipboard:stageImage'),
  discardStagedImage: (filePath) =>
    ipcRenderer.invoke('clipboard:discardStaged', filePath),
  startWebDrop: (sharedPaths) =>
    ipcRenderer.invoke('webdrop:start', sharedPaths),
  stopWebDrop: () => ipcRenderer.invoke('webdrop:stop'),
  getWebDropStatus: () => ipcRenderer.invoke('webdrop:status'),
  addWebDropFiles: (paths) => ipcRenderer.invoke('webdrop:addFiles', paths),
  inspectPaths: (paths) => ipcRenderer.invoke('files:inspectPaths', paths),
  pingPeer: (deviceId) => ipcRenderer.invoke('network:pingPeer', deviceId),
  runSpeedTest: (deviceId) => ipcRenderer.invoke('network:speedTest', deviceId),
  listSnippets: () => ipcRenderer.invoke('snippets:list'),
  saveSnippet: (input) => ipcRenderer.invoke('snippets:save', input),
  deleteSnippet: (id) => ipcRenderer.invoke('snippets:delete', id),
  getTodayStats: () => ipcRenderer.invoke('stats:today'),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importConfig: (bundle) => ipcRenderer.invoke('config:import', bundle),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeToggleWindow: () => ipcRenderer.invoke('window:maximizeToggle'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  toggleMiniDrop: () => ipcRenderer.invoke('window:toggleMiniDrop'),
  getLanCertStatus: () => ipcRenderer.invoke('security:lanCertStatus'),
  installLanCert: () => ipcRenderer.invoke('security:installLanCert'),
  uninstallLanCert: () => ipcRenderer.invoke('security:uninstallLanCert'),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  on(channel, listener) {
    if (!ALLOWED_EVENTS.has(channel)) {
      throw new Error(`Disallowed IPC event channel: ${String(channel)}`);
    }
    const handler = (
      _event: IpcRendererEvent,
      payload: MmLANDropEventMap[typeof channel],
    ): void => {
      listener(payload);
    };
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  },
};

contextBridge.exposeInMainWorld('mlandrop', api);
