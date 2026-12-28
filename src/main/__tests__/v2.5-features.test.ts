import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PeerRecord } from '../../shared/protocol';
import { TransferClient } from '../network/client';
import { TransferServer } from '../network/server';
import { loadOrCreateIdentity } from '../security/identity';
import { AppStore } from '../storage/db';
import { inspectPaths } from '../storage/inspect';
import { createZipArchive } from '../storage/zipper';

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=',
  'base64',
);

describe('mLANDrop v2.5 backend features', () => {
  let rootDir: string;
  let server: TransferServer | null = null;
  let client: TransferClient | null = null;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-v25-'));
  });

  afterEach(async () => {
    client?.destroy();
    client = null;
    if (server) {
      await server.stop();
      server = null;
    }
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it('creates a valid UTF-8 PKZIP archive with Deflate for text and Store for PNG', async () => {
    const srcDir = path.join(rootDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });
    const txtPath = path.join(srcDir, 'báo-cáo-tiếng-việt.txt');
    const pngPath = path.join(srcDir, 'anh.png');
    fs.writeFileSync(txtPath, 'Xin chào mLANDrop v2.5!\n'.repeat(40), 'utf8');
    fs.writeFileSync(pngPath, ONE_PIXEL_PNG);

    const outZip = path.join(rootDir, 'out', 'bundle.zip');
    const res = await createZipArchive(
      [
        { absPath: txtPath, archivePath: 'thu-muc/báo-cáo-tiếng-việt.txt' },
        { absPath: pngPath, archivePath: 'thu-muc/anh.png' },
      ],
      outZip,
    );

    expect(res.entryCount).toBe(2);
    expect(res.size).toBeGreaterThan(60);

    const buf = fs.readFileSync(outZip);
    // First local file header PK\x03\x04
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    // UTF-8 filename flag (bit 11 = 0x0800)
    expect(buf.readUInt16LE(6) & 0x0800).toBe(0x0800);
    // Deflate method (8) for compressible text > 128 bytes
    expect(buf.readUInt16LE(8)).toBe(8);
    // End of Central Directory signature PK\x05\x06 at end
    expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50);
    expect(buf.readUInt16LE(buf.length - 12)).toBe(2);
  });

  it('inspects nested folders, file categories, counts, sizes, and PNG thumbnails', async () => {
    const folder = path.join(rootDir, 'du-an');
    fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
    const pdfPath = path.join(rootDir, 'hop-dong.pdf');
    const imgPath = path.join(rootDir, 'preview.png');
    fs.writeFileSync(path.join(folder, 'a.ts'), 'export const a = 1;', 'utf8');
    fs.writeFileSync(path.join(folder, 'sub', 'b.txt'), 'hello world', 'utf8');
    fs.writeFileSync(pdfPath, '%PDF-1.7 sample', 'utf8');
    fs.writeFileSync(imgPath, ONE_PIXEL_PNG);

    const result = await inspectPaths([folder, pdfPath, imgPath]);
    expect(result.items).toHaveLength(3);
    expect(result.totalFiles).toBe(4);
    expect(result.items[0].isDirectory).toBe(true);
    expect(result.items[0].fileCount).toBe(2);
    expect(result.items[0].category).toBe('folder');
    expect(result.items[1].category).toBe('pdf');
    expect(result.items[2].category).toBe('image');
    expect(result.items[2].thumbnailDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('supports TLS 1.3 ping, in-memory speedtest (no disk writes), and ZIP-bundled file send', async () => {
    const recvDataDir = path.join(rootDir, 'recv-data');
    const recvDownloadDir = path.join(rootDir, 'recv-downloads');
    const sendDataDir = path.join(rootDir, 'send-data');
    fs.mkdirSync(recvDownloadDir, { recursive: true });

    const recvId = await loadOrCreateIdentity(recvDataDir);
    const sendId = await loadOrCreateIdentity(sendDataDir);
    const recvStore = new AppStore(recvDataDir, recvDownloadDir);
    const sendStore = new AppStore(sendDataDir);

    recvStore.saveSettings({ receiveMode: 'auto_accept_trusted' });
    recvStore.trustPeer({
      device_id: sendId.deviceId,
      ed25519_pubkey: sendId.ed25519PublicKeyHex,
      tls_cert_fingerprint: sendId.tlsCertFingerprint,
      display_name: 'Sender-PC',
      trusted_at: Date.now(),
    });

    server = new TransferServer(recvId, recvStore, {
      bindHost: '127.0.0.1',
      preferredPort: 0,
    });
    const port = await server.start();
    client = new TransferClient(sendId, sendStore);

    const peer: PeerRecord = {
      device_id: recvId.deviceId,
      display_name: 'Receiver-PC',
      ip: '127.0.0.1',
      tcp_port: port,
      os: process.platform,
      pin_required: false,
      pubkey_short: recvId.pubkeyShort,
      is_manual: true,
      last_seen_ms: Date.now(),
    };

    // 1. Ping
    const pingMs = await client.pingPeer(peer);
    expect(typeof pingMs).toBe('number');
    expect(pingMs!).toBeGreaterThanOrEqual(1);

    // 2. In-memory speedtest (512 KiB) — must NOT write anything to recvDownloadDir
    const speedRes = await client.runSpeedTest(peer, 512 * 1024);
    expect(speedRes.bytes).toBe(512 * 1024);
    expect(speedRes.speedMBps).toBeGreaterThan(0);
    expect(fs.readdirSync(recvDownloadDir)).toEqual([]);

    // 3. Bundle multiple files into 1 .zip and transfer
    const f1 = path.join(rootDir, 'one.txt');
    const f2 = path.join(rootDir, 'two.txt');
    fs.writeFileSync(f1, 'file one contents', 'utf8');
    fs.writeFileSync(f2, 'file two contents', 'utf8');

    const completedPromise = new Promise<string[]>((resolve) => {
      server!.once('transfer_completed', (ev: { savedPaths?: string[] }) => {
        resolve(ev.savedPaths ?? []);
      });
    });

    await client.sendPaths([peer], [f1, f2], {}, { bundleZip: true });
    const savedPaths = await completedPromise;
    expect(savedPaths).toHaveLength(1);
    expect(savedPaths[0].endsWith('.zip')).toBe(true);
    const savedBuf = fs.readFileSync(savedPaths[0]);
    expect(savedBuf.readUInt32LE(0)).toBe(0x04034b50);
  });

  it('persists quick snippets, computes today stats, and exports/imports config without leaking PIN secrets', () => {
    const storeA = new AppStore(path.join(rootDir, 'storeA'));
    storeA.saveSettings({
      displayName: 'May-A',
      themeMode: 'dark',
      accentTheme: 'emerald',
      pinEnabled: true,
      pinSecretHex: 'super-secret-hash',
      pinSaltHex: 'super-secret-salt',
    });
    storeA.trustPeer({
      device_id: 'peer-1',
      ed25519_pubkey: 'aa'.repeat(32),
      tls_cert_fingerprint: 'bb'.repeat(32),
      display_name: 'PC-KeToan',
      alias: 'Kế toán',
      trusted_at: Date.now(),
    });
    const sn = storeA.saveSnippet({ title: 'STK Công ty', content: '0123456789 - Vietcombank' });
    expect(storeA.listSnippets()).toHaveLength(1);

    storeA.addHistory({
      id: 'h-1',
      transfer_id: 't-1',
      direction: 'sent',
      peer_device_id: 'peer-1',
      peer_name: 'PC-KeToan',
      kind: 'files',
      summary: 'bao-cao.pdf',
      total_size: 4096,
      status: 'completed',
      created_at: Date.now(),
    });
    const stats = storeA.getTodayStats();
    expect(stats.transferCount).toBe(1);
    expect(stats.sentBytes).toBe(4096);
    expect(stats.totalBytes).toBe(4096);

    const exported = storeA.exportConfig('2.5.0');
    expect(exported.format).toBe('mlandrop-config-v1');
    expect(exported.app_version).toBe('2.5.0');
    expect('pinSecretHex' in exported.settings).toBe(false);
    expect('pinSaltHex' in exported.settings).toBe(false);
    expect(exported.snippets).toHaveLength(1);
    expect(exported.trusted_peers).toHaveLength(1);

    // Import into fresh storeB
    const storeB = new AppStore(path.join(rootDir, 'storeB'));
    const imported = storeB.importConfig(exported);
    expect(imported.trustedImported).toBe(1);
    expect(imported.snippetsImported).toBe(1);
    expect(storeB.getSettings().themeMode).toBe('dark');
    expect(storeB.getSettings().accentTheme).toBe('emerald');
    expect(storeB.listTrustedPeers()).toHaveLength(1);
    expect(storeB.listSnippets()[0].title).toBe('STK Công ty');

    // Conflicting trusted peer key must NOT overwrite existing pinned key
    const conflictImport = storeB.importConfig({
      format: 'mlandrop-config-v1',
      exported_at: Date.now(),
      app_version: '2.5.0',
      settings: {
        themeMode: 'invalid_theme' as never,
      },
      trusted_peers: [
        {
          device_id: 'peer-1',
          ed25519_pubkey: 'ff'.repeat(32),
          tls_cert_fingerprint: 'cc'.repeat(32),
          display_name: 'Spoofed',
          trusted_at: Date.now(),
        },
      ],
      snippets: [],
    });
    expect(conflictImport.trustedImported).toBe(0);
    expect(storeB.listTrustedPeers()[0].ed25519_pubkey).toBe('aa'.repeat(32));
    expect(storeB.getSettings().themeMode).toBe('dark');

    expect(storeA.deleteSnippet(sn.id)).toBe(true);
    expect(storeA.listSnippets()).toHaveLength(0);
  });
});
