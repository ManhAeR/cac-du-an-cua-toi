import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computePinProof,
  derivePinSecret,
  derivePinSecretV2,
  generatePinSalt,
  verifyPinProof,
} from '../security/auth';
import { loadOrCreateIdentity } from '../security/identity';
import { AppStore } from '../storage/db';
import { extractLaunchFilePaths, setExplorerContextMenu } from '../network/contextMenu';
import { ClipboardSyncService } from '../network/clipboardSync';
import { WebDropServer } from '../network/webDrop';
import { TransferServer } from '../network/server';
import { TransferClient } from '../network/client';
import { DiscoveryService } from '../network/discovery';
import { AppController } from '../ipc';
import { PROTOCOL_VERSION, type PeerRecord } from '../../shared/protocol';

const cleanupDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (cleanupDirs.length > 0) {
    fs.rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

describe('v1.1 & v2.0 backend features', () => {
  it('supports scrypt v2 PIN proof with random pin_salt while staying backward-compatible with v1', () => {
    const salt = generatePinSalt();
    const secretV2 = derivePinSecretV2('9876', salt);
    const proofV2 = computePinProof('9876', 'nonce-a', 'fp-1', salt);
    expect(verifyPinProof(secretV2, 'nonce-a', 'fp-1', proofV2)).toBe(true);
    expect(verifyPinProof(secretV2, 'nonce-a', 'fp-1', computePinProof('0000', 'nonce-a', 'fp-1', salt))).toBe(false);

    // v1 fallback without salt still works
    const secretV1 = derivePinSecret('9876');
    const proofV1 = computePinProof('9876', 'nonce-a', 'fp-1');
    expect(verifyPinProof(secretV1, 'nonce-a', 'fp-1', proofV1)).toBe(true);

    // Malformed non-undefined pin_salt must NOT silently downgrade to v1 SHA-256
    expect(() => computePinProof('9876', 'nonce-a', 'fp-1', 'bad-salt')).toThrow();
  });

  it('renames trusted peers, clears/deletes history, and persists new v1.1/v2 settings', () => {
    const dir = makeTempDir('mlandrop-v2-db-');
    const store = new AppStore(dir);
    store.trustPeer({
      device_id: 'dev-1',
      ed25519_pubkey: 'pub-1',
      tls_cert_fingerprint: 'fp-1',
      display_name: 'DESKTOP-ABC',
      trusted_at: 1000,
    });
    expect(store.renameTrustedPeer('dev-1', 'Máy Kế Toán 2')).toBe(true);
    expect(store.listTrustedPeers()[0].alias).toBe('Máy Kế Toán 2');

    // Re-trusting preserves existing alias when alias is not overwritten
    store.trustPeer({
      device_id: 'dev-1',
      ed25519_pubkey: 'pub-1',
      tls_cert_fingerprint: 'fp-2',
      display_name: 'DESKTOP-ABC',
      trusted_at: 2000,
    });
    expect(store.listTrustedPeers()[0].alias).toBe('Máy Kế Toán 2');

    store.addHistory({
      id: 'h-1',
      transfer_id: 'tx-1',
      direction: 'sent',
      peer_device_id: 'dev-1',
      peer_name: 'PC',
      kind: 'text',
      summary: 'abc',
      total_size: 3,
      status: 'completed',
      created_at: 1000,
    });
    store.addHistory({
      id: 'h-2',
      transfer_id: 'tx-2',
      direction: 'received',
      peer_device_id: 'dev-1',
      peer_name: 'PC',
      kind: 'text',
      summary: 'xyz',
      total_size: 3,
      status: 'completed',
      created_at: 2000,
    });
    expect(store.deleteHistoryEntry('h-1')).toBe(true);
    expect(store.listHistory().map((h) => h.id)).toEqual(['h-2']);
    store.clearHistory();
    expect(store.listHistory()).toEqual([]);

    const saved = store.saveSettings({
      autoStart: true,
      explorerContextMenu: true,
      maxSpeedMbps: 25,
      folderOrganization: 'by_sender',
      soundEnabled: false,
      clipboardSyncEnabled: true,
    });
    expect(saved.autoStart).toBe(true);
    expect(saved.maxSpeedMbps).toBe(25);
    expect(saved.folderOrganization).toBe('by_sender');
    expect(saved.soundEnabled).toBe(false);
    expect(saved.clipboardSyncEnabled).toBe(true);
  });

  it('extracts launch file paths cleanly and writes per-user HKCU Explorer context menu keys', async () => {
    const dir = makeTempDir('mlandrop-ctx-');
    const fileA = path.join(dir, 'doc.pdf');
    fs.writeFileSync(fileA, 'hello');

    const extracted = extractLaunchFilePaths([
      'C:\\Apps\\mLANDrop.exe',
      '--hidden',
      '.',
      'C:\\repo\\dist-main\\main\\index.js',
      fileA,
      fileA,
      path.join(dir, 'missing.txt'),
    ]);
    expect(extracted).toEqual([path.resolve(fileA)]);

    const calls: string[][] = [];
    const runner = vi.fn(async (_cmd: string, args: string[]) => {
      calls.push(args);
      return { code: 0, stdout: '' };
    });

    expect(await setExplorerContextMenu(true, 'C:\\Apps\\mLANDrop.exe', runner)).toBe(true);
    expect(calls.every((args) => args[1].startsWith('HKCU\\Software\\Classes\\'))).toBe(true);
    expect(calls.some((args) => args.includes('Gửi qua mLANDrop'))).toBe(true);

    calls.length = 0;
    expect(await setExplorerContextMenu(false, 'C:\\Apps\\mLANDrop.exe', runner)).toBe(true);
    expect(calls.every((args) => args[0] === 'delete')).toBe(true);
  });

  it('syncs clipboard text to online trusted peers only and prevents echo loops', async () => {
    let clipText = 'initial';
    const sendText = vi.fn(async () => ['tx-sync-1']);
    const peerTrusted: PeerRecord = {
      device_id: 'dev-trusted',
      display_name: 'PC-B',
      ip: '192.168.1.20',
      tcp_port: 53317,
      os: 'win32',
      pin_required: false,
      pubkey_short: 'abcd',
      is_manual: false,
      last_seen_ms: Date.now(),
    };
    const peerUntrusted: PeerRecord = {
      ...peerTrusted,
      device_id: 'dev-stranger',
      display_name: 'PC-Stranger',
    };

    const sync = new ClipboardSyncService({
      readClipboardText: () => clipText,
      listPeers: () => [peerTrusted, peerUntrusted],
      listTrustedPeers: () => [
        {
          device_id: 'dev-trusted',
          ed25519_pubkey: 'pub',
          tls_cert_fingerprint: 'fp',
          display_name: 'PC-B',
          trusted_at: 1,
        },
      ],
      sendText,
      pollIntervalMs: 60_000,
    });

    sync.setEnabled(true);
    // Initial clipboard content is seeded, not broadcast
    expect(await sync.pollOnce()).toBe(false);

    // Incoming remote text marked with LF -> Windows CRLF normalized read must NOT bounce back
    clipText = 'line1\r\nline2';
    sync.markIncomingText('line1\nline2');
    expect(await sync.pollOnce()).toBe(false);
    expect(sendText).not.toHaveBeenCalled();

    // PEM private keys are never synced automatically
    clipText = '-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----';
    expect(await sync.pollOnce()).toBe(false);
    expect(sendText).not.toHaveBeenCalled();

    // New local copy -> broadcasts ONLY to trusted peer
    clipText = 'copied locally';
    expect(await sync.pollOnce()).toBe(true);
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(sendText).toHaveBeenCalledWith([peerTrusted], 'copied locally');
    sync.dispose();
  });

  it('hosts Quick Web Drop with PIN protection, text/file upload and shared file download', async () => {
    const dir = makeTempDir('mlandrop-webdrop-');
    const store = new AppStore(dir, path.join(dir, 'downloads'));
    const sharedFile = path.join(dir, 'share.txt');
    fs.writeFileSync(sharedFile, 'Noi dung chia se tu PC');

    const webDrop = new WebDropServer(store, { bindHost: '127.0.0.1', ttlMs: 60_000 });
    try {
      const status = await webDrop.start('127.0.0.1', [sharedFile]);
      expect(status.active).toBe(true);
      expect(status.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/w\/[a-f0-9]+$/);
      expect(status.pin).toMatch(/^\d{4}$/);
      expect(status.shared_files).toHaveLength(1);

      const req = (url: string, opts: http.RequestOptions, body?: Buffer | string) =>
        new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
          const r = http.request(url, opts, (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
          });
          r.on('error', reject);
          if (body) r.write(body);
          r.end();
        });

      // HTML page loads without PIN
      const htmlRes = await req(status.url!, { method: 'GET' });
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.body.toString('utf8')).toContain('mLANDrop Web');

      // Wrong PIN rejected (including multi-byte UTF-8 without crashing with 500)
      const badRes = await req(`${status.url!}/files`, {
        method: 'GET',
        headers: { 'x-webdrop-pin': '123é' },
      });
      expect(badRes.status).toBe(401);

      // HTML page uses DOM APIs (no unsafe innerHTML concatenation of filenames)
      expect(htmlRes.body.toString('utf8')).not.toContain('box.innerHTML');

      // Upload text with valid PIN
      const txtRes = await req(
        `${status.url!}/text`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-webdrop-pin': status.pin! },
        },
        JSON.stringify({ text: 'Xin chào từ điện thoại' }),
      );
      expect(txtRes.status).toBe(200);

      // Upload file with valid PIN
      const upRes = await req(
        `${status.url!}/upload?name=${encodeURIComponent('ảnh-từ-điện-thoại.txt')}`,
        {
          method: 'POST',
          headers: { 'x-webdrop-pin': status.pin! },
        },
        Buffer.from('file-body-123', 'utf8'),
      );
      expect(upRes.status).toBe(200);
      expect(
        fs.readFileSync(path.join(dir, 'downloads', 'ảnh-từ-điện-thoại.txt'), 'utf8'),
      ).toBe('file-body-123');

      // Download shared file
      const dlRes = await req(
        `${status.url!}/download/${status.shared_files[0].id}?pin=${status.pin!}`,
        { method: 'GET' },
      );
      expect(dlRes.status).toBe(200);
      expect(dlRes.body.toString('utf8')).toBe('Noi dung chia se tu PC');
      expect(store.listHistory().length).toBe(2);
    } finally {
      await webDrop.stop();
    }
  });

  it('organizes received files by sender, emits rich server progress, supports pause/resume, and stages clipboard images', async () => {
    const dirRx = makeTempDir('mlandrop-v2-rx-');
    const dirTx = makeTempDir('mlandrop-v2-tx-');
    const idRx = await loadOrCreateIdentity(dirRx);
    const idTx = await loadOrCreateIdentity(dirTx);
    const storeRx = new AppStore(dirRx, path.join(dirRx, 'downloads'));
    const storeTx = new AppStore(dirTx, path.join(dirTx, 'downloads'));

    storeRx.trustPeer({
      device_id: idTx.deviceId,
      ed25519_pubkey: idTx.ed25519PublicKeyHex,
      tls_cert_fingerprint: idTx.tlsCertFingerprint,
      display_name: 'PC-Gui',
      trusted_at: Date.now(),
    });
    storeRx.saveSettings({
      displayName: 'PC-Nhan',
      receiveMode: 'auto_accept_trusted',
      folderOrganization: 'by_sender',
    });
    storeTx.saveSettings({ displayName: 'PC-Gui' });

    const server = new TransferServer(idRx, storeRx, { bindHost: '127.0.0.1', preferredPort: 0 });
    const port = await server.start();
    const client = new TransferClient(idTx, storeTx, { chunkSize: 256 * 1024 });

    try {
      // Stage and discard clipboard image via AppController
      const disc = new DiscoveryService({
        type: 'announce',
        protocol_version: PROTOCOL_VERSION,
        device_id: idTx.deviceId,
        display_name: 'PC-Gui',
        os: 'win32',
        tcp_port: 53317,
        pin_required: false,
        pubkey_short: idTx.pubkeyShort,
      });
      const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const ctrl = new AppController({
        identity: idTx,
        store: storeTx,
        discovery: disc,
        server,
        client,
        exePath: 'C:\\mLANDrop.exe',
        emitEvent: () => {},
        readClipboardImagePng: () => fakePng,
      });
      const staged = ctrl.stageClipboardImage();
      expect(staged).not.toBeNull();
      expect(fs.existsSync(staged!.filePath)).toBe(true);
      expect(staged!.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
      ctrl.discardStagedImage(staged!.filePath);
      expect(fs.existsSync(staged!.filePath)).toBe(false);
      ctrl.dispose();

      // Send a 3-chunk file, pause right after chunk 0, then resume and verify by_sender folder + rich progress
      const bigFile = path.join(dirTx, 'bao-cao.bin');
      const payload = Buffer.alloc(600 * 1024, 0x42);
      fs.writeFileSync(bigFile, payload);

      const rxProgress: Array<{ fileName: string; peerName: string }> = [];
      server.on('transfer_progress', (ev) => {
        rxProgress.push({ fileName: ev.fileName, peerName: ev.peerName });
      });

      const peer: PeerRecord = {
        device_id: idRx.deviceId,
        display_name: 'PC-Nhan',
        ip: '127.0.0.1',
        tcp_port: port,
        os: 'win32',
        pin_required: false,
        pubkey_short: idRx.pubkeyShort,
        is_manual: true,
        last_seen_ms: Date.now(),
      };

      let pausedOnce = false;
      const interruptedPromise = new Promise<string>((resolve) => {
        client.once('interrupted', (ev) => resolve(ev.transferId));
      });
      client.on('progress', (ev) => {
        if (!pausedOnce) {
          pausedOnce = true;
          client.pauseTransfer(ev.transferId);
        }
      });

      const [txId] = await client.sendPaths([peer], [bigFile]);
      const pausedId = await interruptedPromise;
      expect(pausedId).toBe(txId);
      expect(storeTx.getInterruptedSession(txId)?.paused).toBe(true);

      const completedPromise = new Promise<void>((resolve) => {
        client.once('completed', () => resolve());
      });
      await client.resumeSession(txId);
      await completedPromise;

      const expectedSaved = path.join(dirRx, 'downloads', 'PC-Gui', 'bao-cao.bin');
      expect(fs.existsSync(expectedSaved)).toBe(true);
      expect(fs.readFileSync(expectedSaved).equals(payload)).toBe(true);
      expect(rxProgress.length).toBeGreaterThan(0);
      expect(rxProgress[0]).toEqual({ fileName: 'bao-cao.bin', peerName: 'PC-Gui' });
    } finally {
      client.destroy();
      await server.stop();
    }
  });
});
