import crypto from 'node:crypto';
import type { PeerRecord, TrustedPeer } from '../../shared/protocol';

const DEFAULT_POLL_INTERVAL_MS = 650;
const MAX_SYNC_TEXT_BYTES = 256 * 1024; // 256 KiB cap for automatic background clipboard sync
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

export interface ClipboardSyncDeps {
  readClipboardText: () => string;
  hasConcealedFormat?: () => boolean;
  listPeers: () => PeerRecord[];
  listTrustedPeers: () => TrustedPeer[];
  sendText: (peers: PeerRecord[], text: string) => Promise<string[]>;
  pollIntervalMs?: number;
}

function normalizeClipboardText(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function hashText(text: string): string {
  return crypto.createHash('sha256').update(normalizeClipboardText(text), 'utf8').digest('hex');
}

/**
 * Optional 2-way clipboard synchronization between online Trusted Peers.
 * Normalizes line endings and tracks content hashes to prevent cross-OS echo loops,
 * and skips concealed password-manager formats or PEM private keys.
 */
export class ClipboardSyncService {
  private readonly deps: ClipboardSyncDeps;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private enabled = false;
  private lastSeenHash: string | null = null;

  constructor(deps: ClipboardSyncDeps) {
    this.deps = deps;
    this.pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (enabled) {
      const current = this.safeReadClipboard();
      this.lastSeenHash = current ? hashText(current) : null;
      this.timer = setInterval(() => {
        void this.pollOnce();
      }, this.pollIntervalMs);
      this.timer.unref?.();
    } else if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Marks text received from a remote peer so the next poll tick does not
   * re-broadcast it back to the LAN (loop prevention, CRLF-normalized).
   */
  markIncomingText(text: string): void {
    if (text.length > 0) {
      this.lastSeenHash = hashText(text);
    }
  }

  async pollOnce(): Promise<boolean> {
    if (!this.enabled) {
      return false;
    }
    if (this.safeHasConcealedFormat()) {
      return false;
    }
    const text = this.safeReadClipboard();
    if (
      !text ||
      text.trim().length === 0 ||
      Buffer.byteLength(text, 'utf8') > MAX_SYNC_TEXT_BYTES ||
      PRIVATE_KEY_RE.test(text)
    ) {
      return false;
    }
    const digest = hashText(text);
    if (digest === this.lastSeenHash) {
      return false;
    }
    this.lastSeenHash = digest;

    const trustedIds = new Set(this.deps.listTrustedPeers().map((p) => p.device_id));
    const onlineTrusted = this.deps.listPeers().filter((peer) => trustedIds.has(peer.device_id));
    if (onlineTrusted.length === 0) {
      return false;
    }

    try {
      await this.deps.sendText(onlineTrusted, text);
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.setEnabled(false);
  }

  private safeReadClipboard(): string {
    try {
      return this.deps.readClipboardText();
    } catch {
      return '';
    }
  }

  private safeHasConcealedFormat(): boolean {
    try {
      return Boolean(this.deps.hasConcealedFormat?.());
    } catch {
      return false;
    }
  }
}
