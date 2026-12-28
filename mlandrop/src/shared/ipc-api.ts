import type {
  AppSettings,
  DeviceInfo,
  ExportedConfigBundle,
  FirewallStatus,
  HistoryEntry,
  IncomingPrompt,
  InspectPathsResult,
  InterruptedSession,
  LanCertStatus,
  PeerRecord,
  PromptDecision,
  QuickSnippet,
  ReceiveMode,
  SpeedTestResult,
  StagedClipboardImage,
  TodayTransferStats,
  TransferKind,
  TrustedPeer,
  WebDropStatus,
} from './protocol';

export const IPC_CHANNELS = {
  LOCAL_GET_INFO: 'local:getInfo',
  PEERS_LIST: 'peers:list',
  PEERS_REFRESH: 'peers:refresh',
  PEERS_ADD_MANUAL: 'peers:addManual',
  TRANSFER_SEND_TEXT: 'transfer:sendText',
  TRANSFER_SEND_PATHS: 'transfer:sendPaths',
  INCOMING_RESPOND: 'incoming:respond',
  TRANSFER_CANCEL: 'transfer:cancel',
  TRANSFER_PAUSE: 'transfer:pause',
  TRANSFER_RESUME: 'transfer:resume',
  INTERRUPTED_DISMISS: 'interrupted:dismiss',
  INTERRUPTED_LIST: 'interrupted:list',
  HISTORY_LIST: 'history:list',
  HISTORY_CLEAR: 'history:clear',
  HISTORY_DELETE: 'history:delete',
  TRUSTED_LIST: 'trusted:list',
  TRUSTED_RENAME: 'trusted:rename',
  TRUSTED_REMOVE: 'trusted:remove',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  NETWORK_LIST_INTERFACES: 'network:listInterfaces',
  SHELL_OPEN_FOLDER: 'shell:openFolder',
  FIREWALL_CHECK: 'firewall:check',
  DIALOG_PICK_FILES: 'dialog:pickFiles',
  DIALOG_PICK_FOLDER: 'dialog:pickFolder',
  CLIPBOARD_READ_TEXT: 'clipboard:readText',
  CLIPBOARD_WRITE_TEXT: 'clipboard:writeText',
  CLIPBOARD_STAGE_IMAGE: 'clipboard:stageImage',
  CLIPBOARD_DISCARD_STAGED: 'clipboard:discardStaged',
  WEBDROP_START: 'webdrop:start',
  WEBDROP_STOP: 'webdrop:stop',
  WEBDROP_STATUS: 'webdrop:status',
  WEBDROP_ADD_FILES: 'webdrop:addFiles',
  FILES_INSPECT_PATHS: 'files:inspectPaths',
  NETWORK_PING_PEER: 'network:pingPeer',
  NETWORK_SPEED_TEST: 'network:speedTest',
  SNIPPETS_LIST: 'snippets:list',
  SNIPPETS_SAVE: 'snippets:save',
  SNIPPETS_DELETE: 'snippets:delete',
  STATS_TODAY: 'stats:today',
  CONFIG_EXPORT: 'config:export',
  CONFIG_IMPORT: 'config:import',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximizeToggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_TOGGLE_MINI_DROP: 'window:toggleMiniDrop',
  SECURITY_LAN_CERT_STATUS: 'security:lanCertStatus',
  SECURITY_INSTALL_LAN_CERT: 'security:installLanCert',
  SECURITY_UNINSTALL_LAN_CERT: 'security:uninstallLanCert',
} as const;

export const IPC_EVENTS = {
  PEERS_UPDATED: 'peers:updated',
  INCOMING_REQUEST: 'incoming:request',
  TRANSFER_PROGRESS: 'transfer:progress',
  TRANSFER_COMPLETED: 'transfer:completed',
  TRANSFER_INTERRUPTED: 'transfer:interrupted',
  TRANSFER_REJECTED: 'transfer:rejected',
  TRANSFER_CANCELLED: 'transfer:cancelled',
  TRANSFER_VERIFICATION_CODE: 'transfer:verification_code',
  TRANSFER_PIN_REQUIRED: 'transfer:pin_required',
  SECURITY_KEY_MISMATCH: 'security:key_mismatch',
  SETTINGS_UPDATED: 'settings:updated',
  UI_QUICK_SEND: 'ui:quick_send',
  UI_PREFILL_PATHS: 'ui:prefill_paths',
  WEBDROP_UPDATED: 'webdrop:updated',
} as const;

export interface UpdateSettingsInput
  extends Partial<Omit<AppSettings, 'pinSecretHex' | 'pinSaltHex'>> {
  newPin?: string;
  clearPin?: boolean;
}

export interface LocalDeviceSummary {
  device_id: string;
  display_name: string;
  ip: string;
  tcp_port: number;
  receive_mode: ReceiveMode;
  pin_enabled: boolean;
  pubkey_short: string;
  app_version?: string;
}

export interface NetInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  internal: boolean;
}

export interface KeyMismatchPayload {
  deviceId: string;
  displayName: string;
  ip: string;
}

export interface TransferProgressEventPayload {
  direction: 'sent' | 'received';
  transferId: string;
  fileId: string;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  peerDeviceId?: string;
  peerName?: string;
  fileName?: string;
  etaSecs?: number;
}

export interface TransferCompletedEventPayload {
  direction: 'sent' | 'received';
  transferId: string;
  kind: TransferKind;
  savedPaths?: string[];
  text?: string;
  copyText?: boolean;
  sender?: DeviceInfo;
  peerDeviceId?: string;
  peerName?: string;
}

export interface TransferCancelledEventPayload {
  transferId: string;
  reason?: string;
}

export interface TransferInterruptedEventPayload {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  reason: string;
}

export interface TransferRejectedEventPayload {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  reason: string;
}

export interface VerificationCodeEventPayload {
  transferId: string;
  peerDeviceId: string;
  code: string;
}

export interface PinRequiredEventPayload {
  transferId: string;
  peerDeviceId: string;
  reason: 'pin_required' | 'invalid_pin';
}

export interface QuickSendEventPayload {
  text: string;
}

export interface PrefillPathsEventPayload {
  paths: string[];
}

export interface MmLANDropEventMap {
  'peers:updated': PeerRecord[];
  'incoming:request': IncomingPrompt;
  'transfer:progress': TransferProgressEventPayload;
  'transfer:completed': TransferCompletedEventPayload;
  'transfer:interrupted': TransferInterruptedEventPayload;
  'transfer:rejected': TransferRejectedEventPayload;
  'transfer:cancelled': TransferCancelledEventPayload;
  'transfer:verification_code': VerificationCodeEventPayload;
  'transfer:pin_required': PinRequiredEventPayload;
  'security:key_mismatch': KeyMismatchPayload;
  'settings:updated': AppSettings;
  'ui:quick_send': QuickSendEventPayload;
  'ui:prefill_paths': PrefillPathsEventPayload;
  'webdrop:updated': WebDropStatus;
}

export interface MmLANDropApi {
  getLocalInfo(): Promise<LocalDeviceSummary>;
  listPeers(): Promise<PeerRecord[]>;
  refreshPeers(): Promise<void>;
  addManualPeer(ipOrHostPort: string): Promise<PeerRecord>;
  sendText(
    peerIds: string[],
    text: string,
    pins?: Record<string, string>,
  ): Promise<string[]>;
  sendPaths(
    peerIds: string[],
    paths: string[],
    pins?: Record<string, string>,
    options?: { bundleZip?: boolean },
  ): Promise<string[]>;
  respondIncoming(
    transferId: string,
    decision: PromptDecision,
  ): Promise<boolean>;
  cancelTransfer(transferId: string): Promise<void>;
  pauseTransfer?(transferId: string): Promise<boolean>;
  resumeTransfer(transferId: string, pin?: string): Promise<void>;
  dismissInterrupted(transferId: string): Promise<boolean>;
  listInterrupted(): Promise<InterruptedSession[]>;
  listHistory(limit?: number): Promise<HistoryEntry[]>;
  clearHistory?(): Promise<void>;
  deleteHistoryEntry?(id: string): Promise<boolean>;
  listTrustedPeers(): Promise<TrustedPeer[]>;
  renameTrustedPeer?(deviceId: string, alias?: string): Promise<boolean>;
  removeTrustedPeer(deviceId: string): Promise<boolean>;
  getSettings(): Promise<AppSettings>;
  updateSettings(input: UpdateSettingsInput): Promise<AppSettings>;
  listNetworkInterfaces(): Promise<NetInterfaceInfo[]>;
  openFolder(targetPath?: string): Promise<void>;
  checkFirewallStatus(): Promise<FirewallStatus>;
  pickFiles(): Promise<string[]>;
  pickFolder(): Promise<string | null>;
  readClipboardText(): Promise<string>;
  writeClipboardText(text: string): Promise<void>;
  stageClipboardImage?(): Promise<StagedClipboardImage | null>;
  discardStagedImage?(filePath: string): Promise<void>;
  startWebDrop?(sharedPaths?: string[]): Promise<WebDropStatus>;
  stopWebDrop?(): Promise<WebDropStatus>;
  getWebDropStatus?(): Promise<WebDropStatus>;
  addWebDropFiles?(paths: string[]): Promise<WebDropStatus>;
  inspectPaths?(paths: string[]): Promise<InspectPathsResult>;
  pingPeer?(deviceId: string): Promise<number | null>;
  runSpeedTest?(deviceId: string): Promise<SpeedTestResult>;
  listSnippets?(): Promise<QuickSnippet[]>;
  saveSnippet?(input: { id?: string; title: string; content: string }): Promise<QuickSnippet>;
  deleteSnippet?(id: string): Promise<boolean>;
  getTodayStats?(): Promise<TodayTransferStats>;
  exportConfig?(): Promise<ExportedConfigBundle>;
  importConfig?(bundle: ExportedConfigBundle): Promise<{ trustedImported: number; snippetsImported: number }>;
  minimizeWindow?(): Promise<void>;
  maximizeToggleWindow?(): Promise<boolean>;
  closeWindow?(): Promise<void>;
  toggleMiniDrop?(): Promise<boolean>;
  getLanCertStatus?(): Promise<LanCertStatus>;
  installLanCert?(): Promise<LanCertStatus>;
  uninstallLanCert?(): Promise<LanCertStatus>;
  getPathForFile?: (file: File) => string;
  on<K extends keyof MmLANDropEventMap>(
    channel: K,
    listener: (payload: MmLANDropEventMap[K]) => void,
  ): () => void;
}

declare global {
  interface Window {
    mlandrop?: MmLANDropApi;
  }
}
