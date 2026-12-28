import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RESUME_TTL_MS,
  type HistoryEntry,
  type InterruptedSession,
  type TrustedPeer,
} from '../../../shared/protocol';
import { AppStore } from '../db';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-db-test-'));
}

function makeTrustedPeer(overrides: Partial<TrustedPeer> = {}): TrustedPeer {
  return {
    device_id: 'peer-device-1',
    ed25519_pubkey: 'aa'.repeat(32),
    tls_cert_fingerprint: 'bb'.repeat(32),
    display_name: 'Alice Laptop',
    trusted_at: 1_700_000_000_000,
    ...overrides,
  };
}

function makeHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  const id = overrides.id ?? 'hist-1';
  return {
    id,
    transfer_id: overrides.transfer_id ?? `tx-${id}`,
    direction: 'received',
    peer_device_id: 'peer-device-1',
    peer_name: 'Alice Laptop',
    kind: 'files',
    summary: 'report.pdf',
    saved_paths: ['C:\\Downloads\\mLANDrop\\report.pdf'],
    total_size: 1024,
    status: 'completed',
    created_at: 1_700_000_000_000,
    ...overrides,
  };
}

function makeInterruptedSession(
  overrides: Partial<InterruptedSession> = {},
): InterruptedSession {
  const transferId = overrides.transfer_id ?? 'tx-interrupted-1';
  return {
    transfer_id: transferId,
    peer_device_id: 'peer-device-1',
    peer_name: 'Alice Laptop',
    peer_ip: '192.168.1.42',
    peer_port: 53317,
    session_token: 'session-token-123',
    manifest: {
      transfer_id: transferId,
      sender: {
        protocol_version: 1,
        device_id: 'local-device',
        display_name: 'My PC',
        os: 'win32',
        tcp_port: 53317,
        pin_required: false,
        ed25519_pubkey: 'cc'.repeat(32),
        tls_cert_fingerprint: 'dd'.repeat(32),
      },
      total_size: 4096,
      chunk_size: 4_194_304,
      files: [
        {
          file_id: 'file-1',
          relative_path: 'archive.zip',
          size: 4096,
          mtime: 1_700_000_000_000,
        },
      ],
    },
    local_paths: {
      'file-1': 'C:\\temp\\archive.zip',
    },
    created_at: 1_700_000_000_000,
    ...overrides,
  };
}

describe('AppStore', () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  describe('settings', () => {
    it('creates dataDir and returns expected default settings', () => {
      const nestedDir = path.join(dataDir, 'nested', 'store');
      const store = new AppStore(nestedDir);

      expect(fs.existsSync(nestedDir)).toBe(true);
      expect(store.getSettings()).toEqual({
        displayName: os.hostname(),
        downloadDir: path.join(os.homedir(), 'Downloads', 'mLANDrop'),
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
      });
    });

    it('uses custom defaultDownloadDir when provided and persists saved patches across reloads', () => {
      const customDownloadDir = path.join(dataDir, 'incoming');
      const store = new AppStore(dataDir, customDownloadDir);

      expect(store.getSettings().downloadDir).toBe(customDownloadDir);

      const updated = store.saveSettings({
        displayName: 'Studio Desktop',
        receiveMode: 'auto_accept_trusted',
        pinEnabled: true,
        pinSecretHex: 'deadbeef',
        autoCopyTrustedText: true,
        closeToTray: false,
      });

      expect(updated).toEqual({
        displayName: 'Studio Desktop',
        downloadDir: customDownloadDir,
        receiveMode: 'auto_accept_trusted',
        pinEnabled: true,
        pinSecretHex: 'deadbeef',
        autoCopyTrustedText: true,
        globalHotkey: 'CommandOrControl+Shift+L',
        closeToTray: false,
        autoStart: false,
        explorerContextMenu: false,
        maxSpeedMbps: 0,
        folderOrganization: 'flat',
        soundEnabled: true,
        clipboardSyncEnabled: false,
        themeMode: 'system',
        accentTheme: 'blue',
      });

      const reloaded = new AppStore(dataDir, customDownloadDir);
      expect(reloaded.getSettings()).toEqual(updated);
    });
  });

  describe('trusted peers', () => {
    it('trusts, lists, upserts, and removes peers across reloads', () => {
      const store = new AppStore(dataDir);
      const peer1 = makeTrustedPeer();
      const peer2 = makeTrustedPeer({
        device_id: 'peer-device-2',
        ed25519_pubkey: '11'.repeat(32),
        display_name: 'Bob Phone',
      });

      store.trustPeer(peer1);
      store.trustPeer(peer2);

      expect(store.listTrustedPeers()).toEqual([peer1, peer2]);

      const updatedPeer1 = makeTrustedPeer({
        display_name: 'Alice Workstation',
        trusted_at: 1_700_000_500_000,
      });
      store.trustPeer(updatedPeer1);
      expect(store.listTrustedPeers()).toEqual([updatedPeer1, peer2]);

      const reloaded = new AppStore(dataDir);
      expect(reloaded.listTrustedPeers()).toEqual([updatedPeer1, peer2]);

      expect(reloaded.removeTrustedPeer('peer-device-1')).toBe(true);
      expect(reloaded.removeTrustedPeer('peer-device-1')).toBe(false);
      expect(new AppStore(dataDir).listTrustedPeers()).toEqual([peer2]);
    });

    it('detects trusted, untrusted, and key_mismatch peers accurately', () => {
      const store = new AppStore(dataDir);
      const trustedPeer = makeTrustedPeer({
        device_id: 'trusted-dev-1',
        ed25519_pubkey: 'aa'.repeat(32),
      });
      store.trustPeer(trustedPeer);

      expect(store.checkPeerTrust('unknown-dev', 'aa'.repeat(32))).toEqual({
        status: 'untrusted',
      });

      expect(store.checkPeerTrust('trusted-dev-1', 'aa'.repeat(32))).toEqual({
        status: 'trusted',
        peer: trustedPeer,
      });

      const spoofedPubkey = 'ff'.repeat(32);
      expect(store.checkPeerTrust('trusted-dev-1', spoofedPubkey)).toEqual({
        status: 'key_mismatch',
        expectedPubkey: 'aa'.repeat(32),
        receivedPubkey: spoofedPubkey,
        peer: trustedPeer,
      });
    });
  });

  describe('history', () => {
    it('stores newest entries first, supports limit, and caps at 500 entries', () => {
      const store = new AppStore(dataDir);

      for (let i = 1; i <= 505; i += 1) {
        store.addHistory(
          makeHistoryEntry({
            id: `hist-${i}`,
            transfer_id: `tx-${i}`,
            created_at: 1_700_000_000_000 + i,
          }),
        );
      }

      const all = store.listHistory();
      expect(all).toHaveLength(500);
      expect(all[0].id).toBe('hist-505');
      expect(all[499].id).toBe('hist-6');

      expect(store.listHistory(3).map((item) => item.id)).toEqual([
        'hist-505',
        'hist-504',
        'hist-503',
      ]);

      const reloaded = new AppStore(dataDir);
      expect(reloaded.listHistory()).toHaveLength(500);
      expect(reloaded.listHistory(1)[0].id).toBe('hist-505');
    }, 15_000);
  });

  describe('interrupted sessions', () => {
    it('saves, upserts, fetches, lists, and deletes interrupted sessions across reloads', () => {
      const store = new AppStore(dataDir);
      const session1 = makeInterruptedSession({ transfer_id: 'tx-1' });
      const session2 = makeInterruptedSession({
        transfer_id: 'tx-2',
        peer_name: 'Bob Phone',
      });

      store.saveInterruptedSession(session1);
      store.saveInterruptedSession(session2);

      expect(store.getInterruptedSession('tx-1')).toEqual(session1);
      expect(store.getInterruptedSession('missing')).toBeUndefined();
      expect(store.listInterruptedSessions()).toEqual([session1, session2]);

      const updated1 = makeInterruptedSession({
        transfer_id: 'tx-1',
        peer_ip: '192.168.1.99',
      });
      store.saveInterruptedSession(updated1);

      const reloaded = new AppStore(dataDir);
      expect(reloaded.getInterruptedSession('tx-1')).toEqual(updated1);
      expect(reloaded.listInterruptedSessions()).toHaveLength(2);

      expect(reloaded.deleteInterruptedSession('tx-1')).toBe(true);
      expect(reloaded.deleteInterruptedSession('tx-1')).toBe(false);
      expect(new AppStore(dataDir).listInterruptedSessions()).toEqual([
        session2,
      ]);
    });

    it('prunes sessions older than 24h TTL and persists removal', () => {
      const store = new AppStore(dataDir);
      const nowMs = 1_700_100_000_000;

      const expired = makeInterruptedSession({
        transfer_id: 'tx-expired',
        created_at: nowMs - RESUME_TTL_MS - 1,
      });
      const boundary = makeInterruptedSession({
        transfer_id: 'tx-boundary',
        created_at: nowMs - RESUME_TTL_MS,
      });
      const fresh = makeInterruptedSession({
        transfer_id: 'tx-fresh',
        created_at: nowMs - 1_000,
      });

      store.saveInterruptedSession(expired);
      store.saveInterruptedSession(boundary);
      store.saveInterruptedSession(fresh);

      const removed = store.pruneExpiredSessions(nowMs);
      expect(removed).toBe(1);
      expect(
        store.listInterruptedSessions().map((session) => session.transfer_id),
      ).toEqual(['tx-boundary', 'tx-fresh']);

      const reloaded = new AppStore(dataDir);
      expect(
        reloaded
          .listInterruptedSessions()
          .map((session) => session.transfer_id),
      ).toEqual(['tx-boundary', 'tx-fresh']);
      expect(reloaded.pruneExpiredSessions(nowMs)).toBe(0);
    });
  });
});
