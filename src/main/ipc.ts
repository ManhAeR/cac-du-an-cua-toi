import fs from 'node:fs';
import path from 'node:path';
import type Electron from 'electron';
import {
  PROTOCOL_VERSION,
  type AppSettings,
  type FirewallStatus,
  type HistoryEntry,
  type IncomingPrompt,
  type InterruptedSession,
  type PeerRecord,
  type PromptDecision,
  type TrustedPeer,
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
import { derivePinSecret } from './security/auth';
import type { DeviceIdentity } from './security/identity';
import type { AppStore } from './storage/db';
import {
  type DiscoveryService,
  listIpv4Interfaces,
  probeManualPeer,
  selectLanInterfaces,
} from './network/discovery';
import { type CommandRunner, diagnoseFirewall } from './network/firewall';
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
  onSettingsUpdated?: (settings: AppSettings) => void;
  firewallRunner?: CommandRunner;
}

function redactSettings(settings: AppSettings): AppSettings {
  const copy: AppSettings = { ...settings };
  delete copy.pinSecretHex;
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
  if (input.clearPin) {
    patch.pinSecretHex = undefined;
    patch.pinEnabled = false;
  } else if (typeof input.newPin === 'string' && input.newPin.length > 0) {
    patch.pinSecretHex = derivePinSecret(input.newPin);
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
  private readonly onSettingsUpdated?: (settings: AppSettings) => void;
  private readonly firewallRunner?: CommandRunner;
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
    this.onSettingsUpdated = deps.onSettingsUpdated;
    this.firewallRunner = deps.firewallRunner;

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
  ): Promise<string[]> {
    const targets = this.resolveTargetPeers(peerIds);
    return this.client.sendPaths(targets, paths, pins);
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

  listTrustedPeers(): TrustedPeer[] {
    return this.store.listTrustedPeers();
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

  readClipboardText(): string {
    return this.readClipboard ? this.readClipboard() : '';
  }

  writeClipboardText(text: string): void {
    this.writeClipboard?.(text);
  }

  dispose(): void {
    while (this.cleanupFns.length > 0) {
      const cleanup = this.cleanupFns.pop()!;
      cleanup();
    }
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
        this.writeClipboard?.(event.text);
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
    (_event, peerIds: string[], paths: string[], pins?: Record<string, string>) =>
      controller.sendPaths(peerIds, paths, pins),
  );
  ipcMain.handle(
    IPC_CHANNELS.INCOMING_RESPOND,
    (_event, transferId: string, decision: PromptDecision) =>
      controller.respondIncoming(transferId, decision),
  );
  ipcMain.handle(IPC_CHANNELS.TRANSFER_CANCEL, (_event, transferId: string) =>
    controller.cancelTransfer(transferId),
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
  ipcMain.handle(IPC_CHANNELS.TRUSTED_LIST, () => controller.listTrustedPeers());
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
}
