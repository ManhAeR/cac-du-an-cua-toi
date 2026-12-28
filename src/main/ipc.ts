import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Electron from 'electron';
import {
  APP_VERSION,
} from '../shared/appMeta';
import {
  PROTOCOL_VERSION,
  type AppSettings,
  type ExportedConfigBundle,
  type FirewallStatus,
  type HistoryEntry,
  type IncomingPrompt,
  type InspectPathsResult,
  type InterruptedSession,
  type LanCertStatus,
  type PeerRecord,
  type PromptDecision,
  type QuickSnippet,
  type SpeedTestResult,
  type StagedClipboardImage,
  type TodayTransferStats,
  type TrustedPeer,
  type WebDropStatus,
} from '../shared/protocol';
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  type LocalDeviceSummary,
  type NetInterfaceInfo,
  type TransferCompletedEventPayload,
  type TransferProgressEventPayload,
  type UpdateSettingsInput,
} from '../shared/ipc-api';
import { derivePinSecretV2, generatePinSalt } from './security/auth';
import type { DeviceIdentity } from './security/identity';
import {
  type LanTrustRunner,
  checkLanCertStatus,
  installLanCertTrust,
  uninstallLanCertTrust,
} from './security/lanTrust';
import type { AppStore } from './storage/db';
import { inspectPaths as inspectLocalPaths } from './storage/inspect';
import {
  type DiscoveryService,
  listIpv4Interfaces,
  probeManualPeer,
  selectLanInterfaces,
} from './network/discovery';
import { type CommandRunner, diagnoseFirewall } from './network/firewall';
import { WebDropServer } from './network/webDrop';
import type { ClipboardSyncService } from './network/clipboardSync';
import type {
  ClientCompletedEvent,
  ClientInterruptedEvent,
  ClientProgressEvent,
  ClientRejectedEvent,
  PinRequiredEvent,
  TransferClient,
  VerificationCodeEvent,
} from './network/client';
import type {
  KeyMismatchEvent,
  TransferCancelledEvent,
  TransferCompletedEvent,
  TransferProgressEvent,
  TransferServer,
} from './network/server';

export type { LocalDeviceSummary, UpdateSettingsInput };

export interface AppControllerDeps {
  identity: DeviceIdentity;
  store: AppStore;
  discovery: DiscoveryService;
  server: TransferServer;
  client: TransferClient;
  exePath: string;
  emitEvent: (channel: string, payload: unknown) => void;
  openPath?: (p: string) => Promise<void>;
  readClipboard?: () => string;
  writeClipboard?: (t: string) => void;
  readClipboardImagePng?: () => Buffer | null;
  onSettingsUpdated?: (settings: AppSettings) => void;
  firewallRunner?: CommandRunner;
  lanTrustRunner?: LanTrustRunner;
  webDrop?: WebDropServer;
  clipboardSync?: ClipboardSyncService;
  appVersion?: string;
}

function redactSettings(settings: AppSettings): AppSettings {
  const copy: AppSettings = { ...settings };
  delete copy.pinSecretHex;
  delete copy.pinSaltHex;
  return copy;
}

function isSameOrInsideDir(rootDir: string, candidate: string): boolean {
  const normalizedRoot = process.platform === 'win32' ? rootDir.toLowerCase() : rootDir;
  const normalizedCandidate =
    process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const rel = path.relative(normalizedRoot, normalizedCandidate);
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

function buildSettingsPatch(input: UpdateSettingsInput): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};
  if (input.displayName !== undefined) {
    patch.displayName = input.displayName;
  }
  if (input.downloadDir !== undefined) {
    patch.downloadDir = input.downloadDir;
  }
  if (input.receiveMode !== undefined) {
    patch.receiveMode = input.receiveMode;
  }
  if (input.pinEnabled !== undefined) {
    patch.pinEnabled = input.pinEnabled;
  }
  if (input.autoCopyTrustedText !== undefined) {
    patch.autoCopyTrustedText = input.autoCopyTrustedText;
  }
  if ('preferredNic' in input) {
    patch.preferredNic = input.preferredNic;
  }
  if (input.globalHotkey !== undefined) {
    patch.globalHotkey = input.globalHotkey;
  }
  if (input.closeToTray !== undefined) {
    patch.closeToTray = input.closeToTray;
  }
  if (input.autoStart !== undefined) {
    patch.autoStart = input.autoStart;
  }
  if (input.explorerContextMenu !== undefined) {
    patch.explorerContextMenu = input.explorerContextMenu;
  }
  if (input.maxSpeedMbps !== undefined) {
    patch.maxSpeedMbps = Math.max(0, Number(input.maxSpeedMbps) || 0);
  }
  if (input.folderOrganization !== undefined) {
    patch.folderOrganization = input.folderOrganization;
  }
  if (input.soundEnabled !== undefined) {
    patch.soundEnabled = input.soundEnabled;
  }
  if (input.clipboardSyncEnabled !== undefined) {
    patch.clipboardSyncEnabled = input.clipboardSyncEnabled;
  }
  if (input.themeMode !== undefined) {
    patch.themeMode = input.themeMode;
  }
  if (input.accentTheme !== undefined) {
    patch.accentTheme = input.accentTheme;
  }
  if (input.lanCertPromptDismissed !== undefined) {
    patch.lanCertPromptDismissed = input.lanCertPromptDismissed;
  }
  if (input.clearPin) {
    patch.pinSecretHex = undefined;
    patch.pinSaltHex = undefined;
    patch.pinEnabled = false;
  } else if (typeof input.newPin === 'string' && input.newPin.length > 0) {
    const saltHex = generatePinSalt();
    patch.pinSaltHex = saltHex;
    patch.pinSecretHex = derivePinSecretV2(input.newPin, saltHex);
  }
  return patch;
}

/**
 * Headless orchestration controller bridging discovery, TLS server/client,
 * local persistence, firewall checks, and IPC event forwarding.
 */
export class AppController {
  private readonly identity: DeviceIdentity;
  private readonly store: AppStore;
  private readonly discovery: DiscoveryService;
  private readonly server: TransferServer;
  private readonly client: TransferClient;
  private readonly exePath: string;
  private readonly emitEvent: (channel: string, payload: unknown) => void;
  private readonly openPath?: (p: string) => Promise<void>;
  private readonly readClipboard?: () => string;
  private readonly writeClipboard?: (t: string) => void;
  private readonly readClipboardImagePng?: () => Buffer | null;
  private readonly onSettingsUpdated?: (settings: AppSettings) => void;
  private readonly firewallRunner?: CommandRunner;
  private readonly lanTrustRunner?: LanTrustRunner;
  private readonly webDrop: WebDropServer;
  private readonly clipboardSync?: ClipboardSyncService;
  private readonly appVersion: string;
  private readonly stagedImages = new Set<string>();
  private readonly cleanupFns: Array<() => void> = [];

  constructor(deps: AppControllerDeps) {
    this.identity = deps.identity;
    this.store = deps.store;
    this.discovery = deps.discovery;
    this.server = deps.server;
    this.client = deps.client;
    this.exePath = deps.exePath;
    this.emitEvent = deps.emitEvent;
    this.openPath = deps.openPath;
    this.readClipboard = deps.readClipboard;
    this.writeClipboard = deps.writeClipboard;
    this.readClipboardImagePng = deps.readClipboardImagePng;
    this.onSettingsUpdated = deps.onSettingsUpdated;
    this.firewallRunner = deps.firewallRunner;
    this.lanTrustRunner = deps.lanTrustRunner;
    this.webDrop = deps.webDrop ?? new WebDropServer(deps.store);
    this.clipboardSync = deps.clipboardSync;
    this.appVersion = deps.appVersion ?? APP_VERSION;

    this.attachListeners();
  }

  getLocalInfo(): LocalDeviceSummary {
    const settings = this.store.getSettings();
    const lanIfaces = selectLanInterfaces(listIpv4Interfaces(), settings.preferredNic);
    const primaryIp = lanIfaces[0]?.address ?? '127.0.0.1';
    return {
      device_id: this.identity.deviceId,
      display_name: settings.displayName,
      ip: primaryIp,
      tcp_port: this.server.boundPort,
      receive_mode: settings.receiveMode,
      pin_enabled: settings.pinEnabled && Boolean(settings.pinSecretHex),
      pubkey_short: this.identity.pubkeyShort,
      app_version: this.appVersion,
    };
  }

  listPeers(): PeerRecord[] {
    return this.discovery.listPeers();
  }

  refreshPeers(): void {
    this.discovery.refreshNow();
  }

  async addManualPeer(ipOrHostPort: string): Promise<PeerRecord> {
    const peer = await probeManualPeer(ipOrHostPort);
    this.discovery.addManualPeer(peer);
    return peer;
  }

  async sendText(
    peerIds: string[],
    text: string,
    pins?: Record<string, string>,
  ): Promise<string[]> {
    const targets = this.resolveTargetPeers(peerIds);
    return this.client.sendText(targets, text, pins);
  }

  async sendPaths(
    peerIds: string[],
    paths: string[],
    pins?: Record<string, string>,
    options?: { bundleZip?: boolean },
  ): Promise<string[]> {
    const targets = this.resolveTargetPeers(peerIds);
    return this.client.sendPaths(targets, paths, pins, options);
  }

  async inspectPaths(paths: string[]): Promise<InspectPathsResult> {
    return inspectLocalPaths(paths);
  }

  async pingPeer(deviceId: string): Promise<number | null> {
    const peer = this.discovery.listPeers().find((p) => p.device_id === deviceId);
    if (!peer) {
      return null;
    }
    return this.client.pingPeer(peer);
  }

  async runSpeedTest(deviceId: string): Promise<SpeedTestResult> {
    const peer = this.discovery.listPeers().find((p) => p.device_id === deviceId);
    if (!peer) {
      throw new Error('Thiết bị hiện không trực tuyến.');
    }
    return this.client.runSpeedTest(peer);
  }

  listSnippets(): QuickSnippet[] {
    return this.store.listSnippets();
  }

  saveSnippet(input: { id?: string; title: string; content: string }): QuickSnippet {
    return this.store.saveSnippet(input);
  }

  deleteSnippet(id: string): boolean {
    return this.store.deleteSnippet(id);
  }

  getTodayStats(): TodayTransferStats {
    return this.store.getTodayStats();
  }

  exportConfig(): ExportedConfigBundle {
    return this.store.exportConfig(this.appVersion);
  }

  importConfig(
    bundle: ExportedConfigBundle,
  ): { trustedImported: number; snippetsImported: number } {
    const result = this.store.importConfig(bundle);
    const redacted = redactSettings(this.store.getSettings());
    this.onSettingsUpdated?.(redacted);
    this.emitEvent(IPC_EVENTS.SETTINGS_UPDATED, redacted);
    return result;
  }

  respondIncoming(transferId: string, decision: PromptDecision): boolean {
    return this.server.respondPrompt(transferId, decision);
  }

  async cancelTransfer(transferId: string): Promise<void> {
    await Promise.all([
      this.client.cancelTransfer(transferId),
      this.server.cancelTransfer(transferId),
    ]);
  }

  pauseTransfer(transferId: string): boolean {
    return this.client.pauseTransfer(transferId);
  }

  async resumeTransfer(transferId: string, pin?: string): Promise<void> {
    await this.client.resumeSession(transferId, pin);
  }

  dismissInterrupted(transferId: string): boolean {
    return this.store.deleteInterruptedSession(transferId);
  }

  listInterrupted(): InterruptedSession[] {
    return this.store.listInterruptedSessions();
  }

  listHistory(limit?: number): HistoryEntry[] {
    return this.store.listHistory(limit);
  }

  clearHistory(): void {
    this.store.clearHistory();
  }

  deleteHistoryEntry(id: string): boolean {
    return this.store.deleteHistoryEntry(id);
  }

  listTrustedPeers(): TrustedPeer[] {
    return this.store.listTrustedPeers();
  }

  renameTrustedPeer(deviceId: string, alias?: string): boolean {
    return this.store.renameTrustedPeer(deviceId, alias);
  }

  removeTrustedPeer(deviceId: string): boolean {
    return this.store.removeTrustedPeer(deviceId);
  }

  getSettings(): AppSettings {
    return redactSettings(this.store.getSettings());
  }

  updateSettings(input: UpdateSettingsInput): AppSettings {
    const patch = buildSettingsPatch(input);
    const saved = this.store.saveSettings(patch);

    if (this.server.boundPort > 0) {
      this.discovery.updateBeacon({
        type: 'announce',
        protocol_version: PROTOCOL_VERSION,
        device_id: this.identity.deviceId,
        display_name: saved.displayName,
        os: process.platform,
        tcp_port: this.server.boundPort,
        pin_required: saved.pinEnabled && Boolean(saved.pinSecretHex),
        pubkey_short: this.identity.pubkeyShort,
      });
    }

    if ('preferredNic' in input) {
      this.discovery.setPreferredNic(saved.preferredNic ?? null);
    }

    const redacted = redactSettings(saved);
    this.onSettingsUpdated?.(redacted);
    this.emitEvent(IPC_EVENTS.SETTINGS_UPDATED, redacted);
    return redacted;
  }

  listNetworkInterfaces(): NetInterfaceInfo[] {
    return listIpv4Interfaces();
  }

  async openFolder(targetPath?: string): Promise<void> {
    const downloadDir = path.resolve(this.store.getSettings().downloadDir);

    if (targetPath === undefined) {
      fs.mkdirSync(downloadDir, { recursive: true });
      await this.openPath?.(downloadDir);
      return;
    }

    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
      throw new Error('Target path must be a non-empty string.');
    }

    const resolvedTarget = path.resolve(targetPath);
    if (!isSameOrInsideDir(downloadDir, resolvedTarget)) {
      throw new Error('Target path must be inside the download directory.');
    }
    if (!fs.existsSync(resolvedTarget)) {
      throw new Error('Target path does not exist.');
    }

    const realDownloadDir = fs.realpathSync(downloadDir);
    const realTarget = fs.realpathSync(resolvedTarget);
    if (!isSameOrInsideDir(realDownloadDir, realTarget)) {
      throw new Error('Target path escapes the download directory.');
    }

    const stat = fs.statSync(realTarget);
    const dirToOpen = stat.isDirectory() ? realTarget : path.dirname(realTarget);
    await this.openPath?.(dirToOpen);
  }

  checkFirewallStatus(): Promise<FirewallStatus> {
    return diagnoseFirewall(this.server.boundPort, this.exePath, this.firewallRunner);
  }

  getLanCertStatus(): Promise<LanCertStatus> {
    return checkLanCertStatus(this.exePath, { runner: this.lanTrustRunner });
  }

  installLanCert(): Promise<LanCertStatus> {
    return installLanCertTrust(this.exePath, { runner: this.lanTrustRunner });
  }

  uninstallLanCert(): Promise<LanCertStatus> {
    return uninstallLanCertTrust(this.exePath, { runner: this.lanTrustRunner });
  }

  readClipboardText(): string {
    return this.readClipboard ? this.readClipboard() : '';
  }

  writeClipboardText(text: string): void {
    this.writeClipboard?.(text);
  }

  stageClipboardImage(): StagedClipboardImage | null {
    const png = this.readClipboardImagePng?.();
    if (!png || png.length === 0) {
      return null;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `anh-chup-${stamp}.png`;
    const filePath = path.join(os.tmpdir(), `mlandrop-clip-${crypto.randomBytes(4).toString('hex')}-${name}`);
    fs.writeFileSync(filePath, png);
    this.stagedImages.add(filePath);
    return {
      filePath,
      dataUrl: `data:image/png;base64,${png.toString('base64')}`,
      size: png.length,
      name,
    };
  }

  discardStagedImage(filePath: string): void {
    if (!this.stagedImages.has(filePath)) {
      return;
    }
    this.stagedImages.delete(filePath);
    fs.rmSync(filePath, { force: true });
  }

  async startWebDrop(sharedPaths?: string[]): Promise<WebDropStatus> {
    const ip = this.getLocalInfo().ip;
    return this.webDrop.start(ip, sharedPaths ?? []);
  }

  async stopWebDrop(): Promise<WebDropStatus> {
    return this.webDrop.stop();
  }

  getWebDropStatus(): WebDropStatus {
    return this.webDrop.getStatus();
  }

  addWebDropFiles(paths: string[]): WebDropStatus {
    return this.webDrop.addSharedFiles(paths);
  }

  dispose(): void {
    while (this.cleanupFns.length > 0) {
      const cleanup = this.cleanupFns.pop()!;
      cleanup();
    }
    for (const filePath of this.stagedImages) {
      fs.rmSync(filePath, { force: true });
    }
    this.stagedImages.clear();
    void this.webDrop.stop();
  }

  private resolveTargetPeers(peerIds: string[]): PeerRecord[] {
    const peerMap = new Map(
      this.discovery.listPeers().map((peer) => [peer.device_id, peer]),
    );
    const targets: PeerRecord[] = [];
    for (const id of peerIds) {
      const found = peerMap.get(id);
      if (found) {
        targets.push(found);
      }
    }
    if (targets.length === 0) {
      throw new Error('No matching online peers found.');
    }
    return targets;
  }

  private attachListeners(): void {
    const onPeersUpdated = (peers: PeerRecord[]): void => {
      this.emitEvent(IPC_EVENTS.PEERS_UPDATED, peers);
    };
    this.discovery.on('peers_updated', onPeersUpdated);
    this.cleanupFns.push(() => this.discovery.off('peers_updated', onPeersUpdated));

    const onIncomingRequest = (prompt: IncomingPrompt): void => {
      this.emitEvent(IPC_EVENTS.INCOMING_REQUEST, prompt);
    };
    this.server.on('incoming_request', onIncomingRequest);
    this.cleanupFns.push(() => this.server.off('incoming_request', onIncomingRequest));

    const onServerProgress = (event: TransferProgressEvent): void => {
      const payload: TransferProgressEventPayload = {
        direction: 'received',
        transferId: event.transferId,
        fileId: event.fileId,
        fileName: event.fileName,
        peerName: event.peerName,
        bytesTransferred: event.bytesTransferred,
        totalBytes: event.totalBytes,
        speedBps: event.speedBps,
      };
      this.emitEvent(IPC_EVENTS.TRANSFER_PROGRESS, payload);
    };
    this.server.on('transfer_progress', onServerProgress);
    this.cleanupFns.push(() => this.server.off('transfer_progress', onServerProgress));

    const onServerCompleted = (event: TransferCompletedEvent): void => {
      if (event.copyText && event.text !== undefined) {
        this.clipboardSync?.markIncomingText(event.text);
        this.writeClipboard?.(event.text);
        const normalized = this.readClipboard?.();
        if (normalized) {
          this.clipboardSync?.markIncomingText(normalized);
        }
      }
      const payload: TransferCompletedEventPayload = {
        direction: 'received',
        transferId: event.transferId,
        kind: event.kind,
        savedPaths: event.savedPaths,
        text: event.text,
        copyText: event.copyText,
        sender: event.sender,
      };
      this.emitEvent(IPC_EVENTS.TRANSFER_COMPLETED, payload);
    };
    this.server.on('transfer_completed', onServerCompleted);
    this.cleanupFns.push(() => this.server.off('transfer_completed', onServerCompleted));

    const onServerCancelled = (event: TransferCancelledEvent): void => {
      this.emitEvent(IPC_EVENTS.TRANSFER_CANCELLED, event);
    };
    this.server.on('transfer_cancelled', onServerCancelled);
    this.cleanupFns.push(() => this.server.off('transfer_cancelled', onServerCancelled));

    const onKeyMismatch = (event: KeyMismatchEvent): void => {
      this.emitEvent(IPC_EVENTS.SECURITY_KEY_MISMATCH, event);
    };
    this.server.on('key_mismatch', onKeyMismatch);
    this.cleanupFns.push(() => this.server.off('key_mismatch', onKeyMismatch));

    const onClientProgress = (event: ClientProgressEvent): void => {
      const payload: TransferProgressEventPayload = {
        direction: 'sent',
        transferId: event.transferId,
        fileId: event.fileId,
        bytesTransferred: event.bytesSent,
        totalBytes: event.totalBytes,
        speedBps: event.speedBps,
        peerDeviceId: event.peerDeviceId,
        peerName: event.peerName,
        fileName: event.fileName,
        etaSecs: event.etaSecs,
      };
      this.emitEvent(IPC_EVENTS.TRANSFER_PROGRESS, payload);
    };
    this.client.on('progress', onClientProgress);
    this.cleanupFns.push(() => this.client.off('progress', onClientProgress));

    const onClientCompleted = (event: ClientCompletedEvent): void => {
      const payload: TransferCompletedEventPayload = {
        direction: 'sent',
        transferId: event.transferId,
        kind: event.kind,
        peerDeviceId: event.peerDeviceId,
        peerName: event.peerName,
      };
      this.emitEvent(IPC_EVENTS.TRANSFER_COMPLETED, payload);
    };
    this.client.on('completed', onClientCompleted);
    this.cleanupFns.push(() => this.client.off('completed', onClientCompleted));

    const onClientInterrupted = (event: ClientInterruptedEvent): void => {
      this.emitEvent(IPC_EVENTS.TRANSFER_INTERRUPTED, event);
    };
    this.client.on('interrupted', onClientInterrupted);
    this.cleanupFns.push(() => this.client.off('interrupted', onClientInterrupted));

    const onClientRejected = (event: ClientRejectedEvent): void => {
      this.emitEvent(IPC_EVENTS.TRANSFER_REJECTED, event);
    };
    this.client.on('rejected', onClientRejected);
    this.cleanupFns.push(() => this.client.off('rejected', onClientRejected));

    const onVerificationCode = (event: VerificationCodeEvent): void => {
      this.emitEvent(IPC_EVENTS.TRANSFER_VERIFICATION_CODE, event);
    };
    this.client.on('verification_code', onVerificationCode);
    this.cleanupFns.push(() => this.client.off('verification_code', onVerificationCode));

    const onPinRequired = (event: PinRequiredEvent): void => {
      this.emitEvent(IPC_EVENTS.TRANSFER_PIN_REQUIRED, event);
    };
    this.client.on('pin_required', onPinRequired);
    this.cleanupFns.push(() => this.client.off('pin_required', onPinRequired));

    const onWebDropUpdated = (status: WebDropStatus): void => {
      this.emitEvent(IPC_EVENTS.WEBDROP_UPDATED, status);
    };
    this.webDrop.on('updated', onWebDropUpdated);
    this.cleanupFns.push(() => this.webDrop.off('updated', onWebDropUpdated));

    const onWebDropReceived = (payload: {
      kind: 'text' | 'files';
      transferId: string;
      text?: string;
      savedPaths?: string[];
    }): void => {
      const completed: TransferCompletedEventPayload = {
        direction: 'received',
        transferId: payload.transferId,
        kind: payload.kind,
        text: payload.text,
        savedPaths: payload.savedPaths,
        peerName: 'Trình duyệt Web (LAN)',
      };
      this.emitEvent(IPC_EVENTS.TRANSFER_COMPLETED, completed);
    };
    this.webDrop.on('received', onWebDropReceived);
    this.cleanupFns.push(() => this.webDrop.off('received', onWebDropReceived));
  }
}

/**
 * Registers all Electron ipcMain handlers delegating to AppController, dialogs,
 * and clipboard.
 */
export function registerElectronIpc(
  ipcMain: Electron.IpcMain,
  controller: AppController,
  mainWindowGetter: () => Electron.BrowserWindow | null,
  windowActions?: { toggleMiniDrop?: () => boolean },
): void {
  // Loaded lazily so pure Node/Vitest tests can import AppController without Electron.
  const electron = require('electron') as typeof Electron;

  ipcMain.handle(IPC_CHANNELS.LOCAL_GET_INFO, () => controller.getLocalInfo());
  ipcMain.handle(IPC_CHANNELS.PEERS_LIST, () => controller.listPeers());
  ipcMain.handle(IPC_CHANNELS.PEERS_REFRESH, () => {
    controller.refreshPeers();
  });
  ipcMain.handle(IPC_CHANNELS.PEERS_ADD_MANUAL, (_event, ipOrHostPort: string) =>
    controller.addManualPeer(ipOrHostPort),
  );
  ipcMain.handle(
    IPC_CHANNELS.TRANSFER_SEND_TEXT,
    (_event, peerIds: string[], text: string, pins?: Record<string, string>) =>
      controller.sendText(peerIds, text, pins),
  );
  ipcMain.handle(
    IPC_CHANNELS.TRANSFER_SEND_PATHS,
    (
      _event,
      peerIds: string[],
      paths: string[],
      pins?: Record<string, string>,
      options?: { bundleZip?: boolean },
    ) => controller.sendPaths(peerIds, paths, pins, options),
  );
  ipcMain.handle(
    IPC_CHANNELS.INCOMING_RESPOND,
    (_event, transferId: string, decision: PromptDecision) =>
      controller.respondIncoming(transferId, decision),
  );
  ipcMain.handle(IPC_CHANNELS.TRANSFER_CANCEL, (_event, transferId: string) =>
    controller.cancelTransfer(transferId),
  );
  ipcMain.handle(IPC_CHANNELS.TRANSFER_PAUSE, (_event, transferId: string) =>
    controller.pauseTransfer(transferId),
  );
  ipcMain.handle(
    IPC_CHANNELS.TRANSFER_RESUME,
    (_event, transferId: string, pin?: string) =>
      controller.resumeTransfer(transferId, pin),
  );
  ipcMain.handle(IPC_CHANNELS.INTERRUPTED_DISMISS, (_event, transferId: string) =>
    controller.dismissInterrupted(transferId),
  );
  ipcMain.handle(IPC_CHANNELS.INTERRUPTED_LIST, () => controller.listInterrupted());
  ipcMain.handle(IPC_CHANNELS.HISTORY_LIST, (_event, limit?: number) =>
    controller.listHistory(limit),
  );
  ipcMain.handle(IPC_CHANNELS.HISTORY_CLEAR, () => {
    controller.clearHistory();
  });
  ipcMain.handle(IPC_CHANNELS.HISTORY_DELETE, (_event, id: string) =>
    controller.deleteHistoryEntry(id),
  );
  ipcMain.handle(IPC_CHANNELS.TRUSTED_LIST, () => controller.listTrustedPeers());
  ipcMain.handle(
    IPC_CHANNELS.TRUSTED_RENAME,
    (_event, deviceId: string, alias?: string) =>
      controller.renameTrustedPeer(deviceId, alias),
  );
  ipcMain.handle(IPC_CHANNELS.TRUSTED_REMOVE, (_event, deviceId: string) =>
    controller.removeTrustedPeer(deviceId),
  );
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => controller.getSettings());
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_event, input: UpdateSettingsInput) =>
    controller.updateSettings(input),
  );
  ipcMain.handle(IPC_CHANNELS.NETWORK_LIST_INTERFACES, () =>
    controller.listNetworkInterfaces(),
  );
  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_FOLDER, (_event, targetPath?: string) =>
    controller.openFolder(targetPath),
  );
  ipcMain.handle(IPC_CHANNELS.FIREWALL_CHECK, () =>
    controller.checkFirewallStatus(),
  );
  ipcMain.handle(IPC_CHANNELS.DIALOG_PICK_FILES, async () => {
    const win = mainWindowGetter();
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
    };
    const result = win
      ? await electron.dialog.showOpenDialog(win, options)
      : await electron.dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle(IPC_CHANNELS.DIALOG_PICK_FOLDER, async () => {
    const win = mainWindowGetter();
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
    };
    const result = win
      ? await electron.dialog.showOpenDialog(win, options)
      : await electron.dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_READ_TEXT, () =>
    controller.readClipboardText(),
  );
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_WRITE_TEXT, (_event, text: string) => {
    controller.writeClipboardText(text);
  });
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_STAGE_IMAGE, () =>
    controller.stageClipboardImage(),
  );
  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_DISCARD_STAGED, (_event, filePath: string) => {
    controller.discardStagedImage(filePath);
  });
  ipcMain.handle(IPC_CHANNELS.WEBDROP_START, (_event, sharedPaths?: string[]) =>
    controller.startWebDrop(sharedPaths),
  );
  ipcMain.handle(IPC_CHANNELS.WEBDROP_STOP, () => controller.stopWebDrop());
  ipcMain.handle(IPC_CHANNELS.WEBDROP_STATUS, () => controller.getWebDropStatus());
  ipcMain.handle(IPC_CHANNELS.WEBDROP_ADD_FILES, (_event, paths: string[]) =>
    controller.addWebDropFiles(paths),
  );
  ipcMain.handle(IPC_CHANNELS.FILES_INSPECT_PATHS, (_event, paths: string[]) =>
    controller.inspectPaths(paths),
  );
  ipcMain.handle(IPC_CHANNELS.NETWORK_PING_PEER, (_event, deviceId: string) =>
    controller.pingPeer(deviceId),
  );
  ipcMain.handle(IPC_CHANNELS.NETWORK_SPEED_TEST, (_event, deviceId: string) =>
    controller.runSpeedTest(deviceId),
  );
  ipcMain.handle(IPC_CHANNELS.SNIPPETS_LIST, () => controller.listSnippets());
  ipcMain.handle(
    IPC_CHANNELS.SNIPPETS_SAVE,
    (_event, input: { id?: string; title: string; content: string }) =>
      controller.saveSnippet(input),
  );
  ipcMain.handle(IPC_CHANNELS.SNIPPETS_DELETE, (_event, id: string) =>
    controller.deleteSnippet(id),
  );
  ipcMain.handle(IPC_CHANNELS.STATS_TODAY, () => controller.getTodayStats());
  ipcMain.handle(IPC_CHANNELS.CONFIG_EXPORT, () => controller.exportConfig());
  ipcMain.handle(
    IPC_CHANNELS.CONFIG_IMPORT,
    (_event, bundle: ExportedConfigBundle) => controller.importConfig(bundle),
  );
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, (event) => {
    const win = electron.BrowserWindow.fromWebContents(event.sender) ?? mainWindowGetter();
    win?.minimize();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE, (event) => {
    const win = electron.BrowserWindow.fromWebContents(event.sender) ?? mainWindowGetter();
    if (!win) {
      return false;
    }
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, (event) => {
    const win = electron.BrowserWindow.fromWebContents(event.sender) ?? mainWindowGetter();
    win?.close();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MINI_DROP, () => {
    return windowActions?.toggleMiniDrop ? windowActions.toggleMiniDrop() : false;
  });
  ipcMain.handle(IPC_CHANNELS.SECURITY_LAN_CERT_STATUS, () =>
    controller.getLanCertStatus(),
  );
  ipcMain.handle(IPC_CHANNELS.SECURITY_INSTALL_LAN_CERT, () =>
    controller.installLanCert(),
  );
  ipcMain.handle(IPC_CHANNELS.SECURITY_UNINSTALL_LAN_CERT, () =>
    controller.uninstallLanCert(),
  );
}
