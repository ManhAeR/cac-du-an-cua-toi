import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  RESUME_TTL_MS,
  type AppSettings,
  type ExportedConfigBundle,
  type HistoryEntry,
  type InterruptedSession,
  type QuickSnippet,
  type TodayTransferStats,
  type TrustedPeer,
} from '../../shared/protocol';

const SETTINGS_FILENAME = 'settings.json';
const TRUSTED_PEERS_FILENAME = 'trusted_peers.json';
const HISTORY_FILENAME = 'history.json';
const INTERRUPTED_SESSIONS_FILENAME = 'interrupted_sessions.json';
const SNIPPETS_FILENAME = 'snippets.json';
const MAX_HISTORY_ENTRIES = 500;
const MAX_SNIPPETS = 100;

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

  listSnippets(): QuickSnippet[] {
    return this.readJson<QuickSnippet[]>(SNIPPETS_FILENAME, []);
  }

  saveSnippet(input: { id?: string; title: string; content: string }): QuickSnippet {
    const title = input.title.trim();
    const content = input.content;
    if (!title || !content.trim()) {
      throw new Error('Tiêu đề và nội dung mẫu không được để trống.');
    }
    const list = this.listSnippets();
    if (input.id) {
      const idx = list.findIndex((item) => item.id === input.id);
      if (idx >= 0) {
        const updated: QuickSnippet = { ...list[idx], title, content };
        list[idx] = updated;
        this.writeJsonAtomic(SNIPPETS_FILENAME, list);
        return updated;
      }
    }
    const created: QuickSnippet = {
      id: input.id ?? crypto.randomUUID(),
      title,
      content,
      created_at: Date.now(),
    };
    const next = [created, ...list].slice(0, MAX_SNIPPETS);
    this.writeJsonAtomic(SNIPPETS_FILENAME, next);
    return created;
  }

  deleteSnippet(id: string): boolean {
    const list = this.listSnippets();
    const next = list.filter((item) => item.id !== id);
    if (next.length === list.length) {
      return false;
    }
    this.writeJsonAtomic(SNIPPETS_FILENAME, next);
    return true;
  }

  getTodayStats(nowMs: number = Date.now()): TodayTransferStats {
    const startOfDay = new Date(nowMs);
    startOfDay.setHours(0, 0, 0, 0);
    const cutoff = startOfDay.getTime();
    let sentBytes = 0;
    let receivedBytes = 0;
    let transferCount = 0;
    for (const entry of this.listHistory()) {
      if (entry.status !== 'completed' || entry.created_at < cutoff) {
        continue;
      }
      transferCount += 1;
      if (entry.direction === 'sent') {
        sentBytes += entry.total_size;
      } else {
        receivedBytes += entry.total_size;
      }
    }
    return {
      totalBytes: sentBytes + receivedBytes,
      transferCount,
      sentBytes,
      receivedBytes,
    };
  }

  exportConfig(appVersion: string): ExportedConfigBundle {
    const settings = this.getSettings();
    const safeSettings: Partial<Omit<AppSettings, 'pinSecretHex' | 'pinSaltHex'>> = {
      displayName: settings.displayName,
      receiveMode: settings.receiveMode,
      autoCopyTrustedText: settings.autoCopyTrustedText,
      globalHotkey: settings.globalHotkey,
      closeToTray: settings.closeToTray,
      autoStart: settings.autoStart,
      maxSpeedMbps: settings.maxSpeedMbps,
      folderOrganization: settings.folderOrganization,
      soundEnabled: settings.soundEnabled,
      clipboardSyncEnabled: settings.clipboardSyncEnabled,
      themeMode: settings.themeMode,
      accentTheme: settings.accentTheme,
    };
    return {
      format: 'mlandrop-config-v1',
      exported_at: Date.now(),
      app_version: appVersion,
      settings: safeSettings,
      trusted_peers: this.listTrustedPeers(),
      snippets: this.listSnippets(),
    };
  }

  importConfig(bundle: ExportedConfigBundle): { trustedImported: number; snippetsImported: number } {
    if (!bundle || bundle.format !== 'mlandrop-config-v1') {
      throw new Error('Định dạng tệp sao lưu mLANDrop không hợp lệ.');
    }

    const VALID_RECEIVE_MODES = new Set([
      'ask_always',
      'auto_accept_trusted',
      'trusted_only',
      'disabled',
    ]);
    const VALID_FOLDER_ORGS = new Set(['flat', 'by_sender', 'by_date']);
    const VALID_THEMES = new Set(['system', 'light', 'dark']);
    const VALID_ACCENTS = new Set(['blue', 'indigo', 'emerald', 'amber']);
    const HEX64_RE = /^[0-9a-f]{64}$/i;

    if (bundle.settings && typeof bundle.settings === 'object' && !Array.isArray(bundle.settings)) {
      const s = bundle.settings;
      const patch: Partial<AppSettings> = {};
      if (typeof s.displayName === 'string' && s.displayName.trim().length > 0) {
        patch.displayName = s.displayName.trim().slice(0, 64);
      }
      if (typeof s.receiveMode === 'string' && VALID_RECEIVE_MODES.has(s.receiveMode)) {
        patch.receiveMode = s.receiveMode;
      }
      if (typeof s.autoCopyTrustedText === 'boolean') {
        patch.autoCopyTrustedText = s.autoCopyTrustedText;
      }
      if (typeof s.globalHotkey === 'string' && s.globalHotkey.length <= 64) {
        patch.globalHotkey = s.globalHotkey.trim();
      }
      if (typeof s.closeToTray === 'boolean') {
        patch.closeToTray = s.closeToTray;
      }
      if (typeof s.autoStart === 'boolean') {
        patch.autoStart = s.autoStart;
      }
      if (typeof s.maxSpeedMbps === 'number' && Number.isFinite(s.maxSpeedMbps) && s.maxSpeedMbps >= 0) {
        patch.maxSpeedMbps = Math.min(10_000, Math.round(s.maxSpeedMbps));
      }
      if (typeof s.folderOrganization === 'string' && VALID_FOLDER_ORGS.has(s.folderOrganization)) {
        patch.folderOrganization = s.folderOrganization;
      }
      if (typeof s.soundEnabled === 'boolean') {
        patch.soundEnabled = s.soundEnabled;
      }
      if (typeof s.clipboardSyncEnabled === 'boolean') {
        patch.clipboardSyncEnabled = s.clipboardSyncEnabled;
      }
      if (typeof s.themeMode === 'string' && VALID_THEMES.has(s.themeMode)) {
        patch.themeMode = s.themeMode;
      }
      if (typeof s.accentTheme === 'string' && VALID_ACCENTS.has(s.accentTheme)) {
        patch.accentTheme = s.accentTheme;
      }
      if (Object.keys(patch).length > 0) {
        this.saveSettings(patch);
      }
    }

    let trustedImported = 0;
    if (Array.isArray(bundle.trusted_peers)) {
      const existingById = new Map(this.listTrustedPeers().map((p) => [p.device_id, p]));
      for (const peer of bundle.trusted_peers.slice(0, 500)) {
        if (
          !peer ||
          typeof peer !== 'object' ||
          typeof peer.device_id !== 'string' ||
          !peer.device_id.trim() ||
          typeof peer.ed25519_pubkey !== 'string' ||
          !HEX64_RE.test(peer.ed25519_pubkey) ||
          typeof peer.display_name !== 'string' ||
          !peer.display_name.trim()
        ) {
          continue;
        }
        const normalizedKey = peer.ed25519_pubkey.toLowerCase();
        const existing = existingById.get(peer.device_id);
        // Never silently overwrite an existing pinned key with a different key.
        if (existing && existing.ed25519_pubkey.toLowerCase() !== normalizedKey) {
          continue;
        }
        const cleanPeer: TrustedPeer = {
          device_id: peer.device_id.trim().slice(0, 128),
          ed25519_pubkey: normalizedKey,
          tls_cert_fingerprint:
            typeof peer.tls_cert_fingerprint === 'string' && HEX64_RE.test(peer.tls_cert_fingerprint)
              ? peer.tls_cert_fingerprint.toLowerCase()
              : (existing?.tls_cert_fingerprint ?? ''),
          display_name: peer.display_name.trim().slice(0, 64),
          ...(typeof peer.alias === 'string' && peer.alias.trim()
            ? { alias: peer.alias.trim().slice(0, 64) }
            : {}),
          trusted_at:
            typeof peer.trusted_at === 'number' && Number.isFinite(peer.trusted_at)
              ? peer.trusted_at
              : Date.now(),
        };
        this.trustPeer(cleanPeer);
        existingById.set(cleanPeer.device_id, cleanPeer);
        trustedImported += 1;
      }
    }

    let snippetsImported = 0;
    if (Array.isArray(bundle.snippets)) {
      const existingIds = new Set(this.listSnippets().map((sn) => sn.id));
      for (const sn of bundle.snippets.slice(0, 200)) {
        if (
          !sn ||
          typeof sn !== 'object' ||
          typeof sn.title !== 'string' ||
          !sn.title.trim() ||
          typeof sn.content !== 'string' ||
          !sn.content.trim()
        ) {
          continue;
        }
        const id = typeof sn.id === 'string' && sn.id.trim() ? sn.id.trim() : undefined;
        if (id && existingIds.has(id)) {
          continue;
        }
        const saved = this.saveSnippet({
          id,
          title: sn.title.trim().slice(0, 80),
          content: sn.content.slice(0, 100_000),
        });
        existingIds.add(saved.id);
        snippetsImported += 1;
      }
    }
    return { trustedImported, snippetsImported };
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
      themeMode: 'system',
      accentTheme: 'blue',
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
    if (patch.themeMode !== undefined) {
      merged.themeMode = patch.themeMode;
    }
    if (patch.accentTheme !== undefined) {
      merged.accentTheme = patch.accentTheme;
    }
    if (patch.lanCertPromptDismissed !== undefined) {
      merged.lanCertPromptDismissed = patch.lanCertPromptDismissed;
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
