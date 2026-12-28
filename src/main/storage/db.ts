import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  RESUME_TTL_MS,
  type AppSettings,
  type HistoryEntry,
  type InterruptedSession,
  type TrustedPeer,
} from '../../shared/protocol';

const SETTINGS_FILENAME = 'settings.json';
const TRUSTED_PEERS_FILENAME = 'trusted_peers.json';
const HISTORY_FILENAME = 'history.json';
const INTERRUPTED_SESSIONS_FILENAME = 'interrupted_sessions.json';
const MAX_HISTORY_ENTRIES = 500;

export type TrustCheckResult =
  | { status: 'trusted'; peer: TrustedPeer }
  | { status: 'untrusted' }
  | {
      status: 'key_mismatch';
      expectedPubkey: string;
      receivedPubkey: string;
      peer: TrustedPeer;
    };

/**
 * Atomic JSON-backed local store for mLANDrop settings, trusted peers,
 * transfer history, and interrupted resume sessions.
 */
export class AppStore {
  private readonly dataDir: string;
  private readonly defaultDownloadDir: string;

  constructor(dataDir: string, defaultDownloadDir?: string) {
    this.dataDir = dataDir;
    this.defaultDownloadDir =
      defaultDownloadDir ?? path.join(os.homedir(), 'Downloads', 'mLANDrop');
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  getSettings(): AppSettings {
    const defaults = this.buildDefaultSettings();
    const stored = this.readJson<Partial<AppSettings>>(SETTINGS_FILENAME, {});
    return this.mergeSettings(defaults, stored);
  }

  saveSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const merged = this.mergeSettings(current, patch);

    // Allow callers to explicitly clear optional fields by passing undefined.
    if ('pinSecretHex' in patch && patch.pinSecretHex === undefined) {
      delete merged.pinSecretHex;
    }
    if ('pinSaltHex' in patch && patch.pinSaltHex === undefined) {
      delete merged.pinSaltHex;
    }
    if ('preferredNic' in patch && patch.preferredNic === undefined) {
      delete merged.preferredNic;
    }

    this.writeJsonAtomic(SETTINGS_FILENAME, merged);
    return merged;
  }

  trustPeer(peer: TrustedPeer): void {
    const peers = this.listTrustedPeers();
    const idx = peers.findIndex((item) => item.device_id === peer.device_id);
    if (idx >= 0) {
      const existingAlias = peers[idx].alias;
      peers[idx] = {
        ...peer,
        alias: peer.alias !== undefined ? peer.alias : existingAlias,
      };
    } else {
      peers.push({ ...peer });
    }
    this.writeJsonAtomic(TRUSTED_PEERS_FILENAME, peers);
  }

  renameTrustedPeer(deviceId: string, alias?: string): boolean {
    const peers = this.listTrustedPeers();
    const idx = peers.findIndex((item) => item.device_id === deviceId);
    if (idx < 0) {
      return false;
    }
    const trimmed = alias?.trim();
    if (trimmed) {
      peers[idx] = { ...peers[idx], alias: trimmed };
    } else {
      const updated = { ...peers[idx] };
      delete updated.alias;
      peers[idx] = updated;
    }
    this.writeJsonAtomic(TRUSTED_PEERS_FILENAME, peers);
    return true;
  }

  removeTrustedPeer(deviceId: string): boolean {
    const peers = this.listTrustedPeers();
    const next = peers.filter((item) => item.device_id !== deviceId);
    if (next.length === peers.length) {
      return false;
    }
    this.writeJsonAtomic(TRUSTED_PEERS_FILENAME, next);
    return true;
  }

  listTrustedPeers(): TrustedPeer[] {
    return this.readJson<TrustedPeer[]>(TRUSTED_PEERS_FILENAME, []);
  }

  checkPeerTrust(deviceId: string, ed25519Pubkey: string): TrustCheckResult {
    const peer = this.listTrustedPeers().find(
      (item) => item.device_id === deviceId,
    );
    if (!peer) {
      return { status: 'untrusted' };
    }
    if (peer.ed25519_pubkey !== ed25519Pubkey) {
      return {
        status: 'key_mismatch',
        expectedPubkey: peer.ed25519_pubkey,
        receivedPubkey: ed25519Pubkey,
        peer,
      };
    }
    return { status: 'trusted', peer };
  }

  addHistory(entry: HistoryEntry): void {
    const entries = this.listHistory();
    const next = [{ ...entry }, ...entries].slice(0, MAX_HISTORY_ENTRIES);
    this.writeJsonAtomic(HISTORY_FILENAME, next);
  }

  listHistory(limit?: number): HistoryEntry[] {
    const entries = this.readJson<HistoryEntry[]>(HISTORY_FILENAME, []);
    if (limit === undefined) {
      return entries;
    }
    if (limit <= 0) {
      return [];
    }
    return entries.slice(0, limit);
  }

  clearHistory(): void {
    this.writeJsonAtomic(HISTORY_FILENAME, []);
  }

  deleteHistoryEntry(id: string): boolean {
    const entries = this.listHistory();
    const next = entries.filter((entry) => entry.id !== id);
    if (next.length === entries.length) {
      return false;
    }
    this.writeJsonAtomic(HISTORY_FILENAME, next);
    return true;
  }

  saveInterruptedSession(session: InterruptedSession): void {
    const sessions = this.listInterruptedSessions();
    const idx = sessions.findIndex(
      (item) => item.transfer_id === session.transfer_id,
    );
    if (idx >= 0) {
      sessions[idx] = { ...session };
    } else {
      sessions.push({ ...session });
    }
    this.writeJsonAtomic(INTERRUPTED_SESSIONS_FILENAME, sessions);
  }

  getInterruptedSession(transferId: string): InterruptedSession | undefined {
    return this.listInterruptedSessions().find(
      (item) => item.transfer_id === transferId,
    );
  }

  deleteInterruptedSession(transferId: string): boolean {
    const sessions = this.listInterruptedSessions();
    const next = sessions.filter((item) => item.transfer_id !== transferId);
    if (next.length === sessions.length) {
      return false;
    }
    this.writeJsonAtomic(INTERRUPTED_SESSIONS_FILENAME, next);
    return true;
  }

  listInterruptedSessions(): InterruptedSession[] {
    return this.readJson<InterruptedSession[]>(
      INTERRUPTED_SESSIONS_FILENAME,
      [],
    );
  }

  pruneExpiredSessions(
    nowMs: number = Date.now(),
    ttlMs: number = RESUME_TTL_MS,
  ): number {
    const sessions = this.listInterruptedSessions();
    const retained = sessions.filter(
      (session) => nowMs - session.created_at <= ttlMs,
    );
    const removedCount = sessions.length - retained.length;
    if (removedCount > 0) {
      this.writeJsonAtomic(INTERRUPTED_SESSIONS_FILENAME, retained);
    }
    return removedCount;
  }

  private buildDefaultSettings(): AppSettings {
    return {
      displayName: os.hostname(),
      downloadDir: this.defaultDownloadDir,
      receiveMode: 'ask_always',
      pinEnabled: false,
      autoCopyTrustedText: false,
      globalHotkey: 'CommandOrControl+Shift+L',
      closeToTray: true,
      autoStart: false,
      explorerContextMenu: false,
      maxSpeedMbps: 0,
      folderOrganization: 'flat',
      soundEnabled: true,
      clipboardSyncEnabled: false,
    };
  }

  private mergeSettings(
    base: AppSettings,
    patch: Partial<AppSettings>,
  ): AppSettings {
    const merged: AppSettings = { ...base };
    if (patch.displayName !== undefined) {
      merged.displayName = patch.displayName;
    }
    if (patch.downloadDir !== undefined) {
      merged.downloadDir = patch.downloadDir;
    }
    if (patch.receiveMode !== undefined) {
      merged.receiveMode = patch.receiveMode;
    }
    if (patch.pinEnabled !== undefined) {
      merged.pinEnabled = patch.pinEnabled;
    }
    if (patch.pinSecretHex !== undefined) {
      merged.pinSecretHex = patch.pinSecretHex;
    }
    if (patch.pinSaltHex !== undefined) {
      merged.pinSaltHex = patch.pinSaltHex;
    }
    if (patch.autoCopyTrustedText !== undefined) {
      merged.autoCopyTrustedText = patch.autoCopyTrustedText;
    }
    if (patch.preferredNic !== undefined) {
      merged.preferredNic = patch.preferredNic;
    }
    if (patch.globalHotkey !== undefined) {
      merged.globalHotkey = patch.globalHotkey;
    }
    if (patch.closeToTray !== undefined) {
      merged.closeToTray = patch.closeToTray;
    }
    if (patch.autoStart !== undefined) {
      merged.autoStart = patch.autoStart;
    }
    if (patch.explorerContextMenu !== undefined) {
      merged.explorerContextMenu = patch.explorerContextMenu;
    }
    if (patch.maxSpeedMbps !== undefined) {
      merged.maxSpeedMbps = patch.maxSpeedMbps;
    }
    if (patch.folderOrganization !== undefined) {
      merged.folderOrganization = patch.folderOrganization;
    }
    if (patch.soundEnabled !== undefined) {
      merged.soundEnabled = patch.soundEnabled;
    }
    if (patch.clipboardSyncEnabled !== undefined) {
      merged.clipboardSyncEnabled = patch.clipboardSyncEnabled;
    }
    return merged;
  }

  private readJson<T>(filename: string, fallback: T): T {
    const targetPath = path.join(this.dataDir, filename);
    if (!fs.existsSync(targetPath)) {
      return fallback;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    return JSON.parse(raw) as T;
  }

  private writeJsonAtomic(filename: string, value: unknown): void {
    const targetPath = path.join(this.dataDir, filename);
    const tempPath = path.join(
      this.dataDir,
      `.${filename}.${process.pid}.${Date.now()}.${Math.random()
        .toString(16)
        .slice(2)}.tmp`,
    );
    try {
      fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), 'utf8');
      fs.renameSync(tempPath, targetPath);
    } finally {
      if (fs.existsSync(tempPath)) {
        fs.rmSync(tempPath, { force: true });
      }
    }
  }
}
