import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE_BYTES,
  MAX_TEXT_BYTES,
  type IncomingPrompt,
  type PeerRecord,
} from '../../../shared/protocol';
import { computeVerificationCode, derivePinSecret } from '../../security/auth';
import { loadOrCreateIdentity, type DeviceIdentity } from '../../security/identity';
import { buildTlsServerOptions } from '../../security/tls';
import { AppStore } from '../../storage/db';
import {
  TransferServer,
  type TransferCompletedEvent,
  type TransferProgressEvent,
} from '../server';
import { TransferClient, collectTransferItems } from '../client';

interface TcpGateProxy {
  port: number;
  setAllowForwarding: (allowed: boolean) => void;
  setPauseForwarding: (paused: boolean) => void;
  dropActiveSockets: () => void;
  close: () => Promise<void>;
}

async function startTcpGateProxy(targetPort: number): Promise<TcpGateProxy> {
  let allowForwarding = true;
  let pauseForwarding = false;
  const activeSockets = new Set<net.Socket>();
  const pausedPairs: Array<{ client: net.Socket; upstream: net.Socket }> = [];

  const server = net.createServer((clientSocket) => {
    if (!allowForwarding) {
      clientSocket.destroy();
      return;
    }

    const upstream = net.connect(targetPort, '127.0.0.1');
    activeSockets.add(clientSocket);
    activeSockets.add(upstream);

    const cleanup = (): void => {
      activeSockets.delete(clientSocket);
      activeSockets.delete(upstream);
    };
    clientSocket.on('close', cleanup);
    upstream.on('close', cleanup);
    clientSocket.on('error', () => upstream.destroy());
    upstream.on('error', () => clientSocket.destroy());

    if (pauseForwarding) {
      pausedPairs.push({ client: clientSocket, upstream });
      return;
    }

    clientSocket.pipe(upstream);
    upstream.pipe(clientSocket);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind TCP proxy');
  }

  return {
    port: addr.port,
    setAllowForwarding(allowed: boolean): void {
      allowForwarding = allowed;
    },
    setPauseForwarding(paused: boolean): void {
      pauseForwarding = paused;
      if (!paused) {
        while (pausedPairs.length > 0) {
          const pair = pausedPairs.shift()!;
          if (!pair.client.destroyed && !pair.upstream.destroyed) {
            pair.client.pipe(pair.upstream);
            pair.upstream.pipe(pair.client);
          }
        }
      }
    },
    dropActiveSockets(): void {
      for (const sock of Array.from(activeSockets)) {
        sock.destroy();
      }
      activeSockets.clear();
      pausedPairs.length = 0;
    },
    async close(): Promise<void> {
      for (const sock of Array.from(activeSockets)) {
        sock.destroy();
      }
      activeSockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function findFilesWithSuffix(rootDir: string, suffixes: string[]): string[] {
  const matches: string[] = [];
  if (!fs.existsSync(rootDir)) {
    return matches;
  }
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (suffixes.some((suffix) => entry.name.endsWith(suffix))) {
        matches.push(fullPath);
      }
    }
  }
  return matches;
}

function waitForEvent<T>(
  emitter: { once: (event: string, listener: (arg: T) => void) => unknown },
  event: string,
  predicate?: (arg: T) => boolean,
  timeoutMs = 15_000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const emitterAny = emitter as unknown as {
      on: (ev: string, fn: (arg: T) => void) => unknown;
      off: (ev: string, fn: (arg: T) => void) => unknown;
    };
    const timer = setTimeout(() => {
      emitterAny.off(event, handler);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);

    const handler = (arg: T): void => {
      if (!predicate || predicate(arg)) {
        clearTimeout(timer);
        emitterAny.off(event, handler);
        resolve(arg);
      }
    };
    emitterAny.on(event, handler);
  });
}

function toPeerRecord(
  identity: DeviceIdentity,
  displayName: string,
  port: number,
  pinRequired = false,
): PeerRecord {
  return {
    device_id: identity.deviceId,
    display_name: displayName,
    ip: '127.0.0.1',
    tcp_port: port,
    os: process.platform,
    pin_required: pinRequired,
    pubkey_short: identity.pubkeyShort,
    is_manual: false,
    last_seen_ms: Date.now(),
  };
}

describe('TransferClient', () => {
  let tmpDir: string;
  let senderIdentity: DeviceIdentity;
  let senderStore: AppStore;
  let receiverIdentity: DeviceIdentity;
  let receiverStore: AppStore;
  let receiverDownloadDir: string;
  let receiverServer: TransferServer;
  let receiverPort: number;
  const extraServers: TransferServer[] = [];
  const extraProxies: TcpGateProxy[] = [];
  const clients: TransferClient[] = [];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-client-test-'));
    const senderDir = path.join(tmpDir, 'sender-data');
    const receiverDir = path.join(tmpDir, 'receiver-data');
    receiverDownloadDir = path.join(tmpDir, 'receiver-downloads');

    senderIdentity = await loadOrCreateIdentity(senderDir);
    senderStore = new AppStore(senderDir, path.join(tmpDir, 'sender-downloads'));
    senderStore.saveSettings({ displayName: 'Máy Gửi' });

    receiverIdentity = await loadOrCreateIdentity(receiverDir);
    receiverStore = new AppStore(receiverDir, receiverDownloadDir);
    receiverStore.saveSettings({
      displayName: 'Máy Nhận',
      downloadDir: receiverDownloadDir,
      receiveMode: 'ask_always',
    });

    receiverServer = new TransferServer(receiverIdentity, receiverStore, {
      bindHost: '127.0.0.1',
      preferredPort: 0,
      promptTimeoutMs: 15_000,
    });
    receiverPort = await receiverServer.start();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      if (typeof (client as { destroy?: () => void }).destroy === 'function') {
        (client as { destroy: () => void }).destroy();
      }
    }
    for (const proxy of extraProxies.splice(0)) {
      await proxy.close();
    }
    for (const srv of extraServers.splice(0)) {
      await srv.stop();
    }
    await receiverServer.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('collectTransferItems recursively walks nested Vietnamese folders preserving relative paths and sizes', async () => {
    const rootFolder = path.join(tmpDir, 'Dự án Mẫu');
    const nestedFolder = path.join(rootFolder, 'Tài liệu', 'Hình ảnh');
    fs.mkdirSync(nestedFolder, { recursive: true });

    const fileA = path.join(rootFolder, 'giới thiệu.txt');
    const fileB = path.join(nestedFolder, 'báo cáo cuối năm.bin');
    const contentA = Buffer.from('Xin chào mLANDrop Việt Nam!', 'utf8');
    const contentB = crypto.randomBytes(1024);

    fs.writeFileSync(fileA, contentA);
    fs.writeFileSync(fileB, contentB);

    const items = await collectTransferItems([rootFolder]);
    expect(items).toHaveLength(2);

    const byRel = new Map(items.map((item) => [item.relativePath, item]));
    const itemA = byRel.get('Dự án Mẫu/giới thiệu.txt');
    const itemB = byRel.get('Dự án Mẫu/Tài liệu/Hình ảnh/báo cáo cuối năm.bin');

    expect(itemA).toBeDefined();
    expect(itemA?.size).toBe(contentA.length);
    expect(itemA?.mtime).toBe(Math.floor(fs.statSync(fileA).mtimeMs));
    expect(itemA?.absPath).toBe(path.resolve(fileA));

    expect(itemB).toBeDefined();
    expect(itemB?.size).toBe(contentB.length);
    expect(itemB?.mtime).toBe(Math.floor(fs.statSync(fileB).mtimeMs));
    expect(itemB?.absPath).toBe(path.resolve(fileB));
  });

  it('sendText delivers Vietnamese UTF-8 text and emits matching verification_code', async () => {
    const client = new TransferClient(senderIdentity, senderStore);
    clients.push(client);
    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', receiverPort);

    const expectedCode = computeVerificationCode(
      senderIdentity.ed25519PublicKeyHex,
      receiverIdentity.tlsCertFingerprint,
    );
    const verificationPromise = waitForEvent<{
      transferId: string;
      peerDeviceId: string;
      code: string;
    }>(client, 'verification_code');

    const message = 'Xin chào thế giới! Gửi nhanh dữ liệu tiếng Việt: ăâđêôơư 🚀';

    receiverServer.once('incoming_request', (prompt: IncomingPrompt) => {
      expect(prompt.kind).toBe('text');
      expect(prompt.verification_code).toBe(expectedCode);
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: true,
      });
    });

    const serverCompletedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
    );
    const clientCompletedPromise = waitForEvent<{
      transferId: string;
      peerDeviceId: string;
      kind: string;
    }>(client, 'completed');

    const transferIds = await client.sendText([peer], message);
    expect(transferIds).toHaveLength(1);

    const [verification, serverCompleted, clientCompleted] = await Promise.all([
      verificationPromise,
      serverCompletedPromise,
      clientCompletedPromise,
    ]);

    expect(verification.code).toBe(expectedCode);
    expect(verification.transferId).toBe(transferIds[0]);
    expect(serverCompleted.kind).toBe('text');
    expect(serverCompleted.text).toBe(message);
    expect(clientCompleted.transferId).toBe(transferIds[0]);
    expect(clientCompleted.kind).toBe('text');
  });

  it('sendText auto-converts text larger than 10 MiB into a .txt file transfer and cleans up staged file', async () => {
    const client = new TransferClient(senderIdentity, senderStore);
    clients.push(client);
    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', receiverPort);

    const chunkUnit = 'Nội dung tiếng Việt dài để kiểm tra vượt ngưỡng 10 MiB.\n';
    const unitBytes = Buffer.byteLength(chunkUnit, 'utf8');
    const repeats = Math.ceil((MAX_TEXT_BYTES + 1024) / unitBytes);
    const largeText = chunkUnit.repeat(repeats);
    expect(Buffer.byteLength(largeText, 'utf8')).toBeGreaterThan(MAX_TEXT_BYTES);

    receiverServer.once('incoming_request', (prompt: IncomingPrompt) => {
      expect(prompt.kind).toBe('files');
      expect(prompt.files).toHaveLength(1);
      expect(prompt.files[0].relative_path).toMatch(/\.txt$/);
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const serverCompletedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
      undefined,
      30_000,
    );
    const clientCompletedPromise = waitForEvent<{ transferId: string }>(
      client,
      'completed',
      undefined,
      30_000,
    );

    const tempDirsBefore = new Set(
      fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('mlandrop-text-')),
    );
    const transferIds = await client.sendText([peer], largeText);
    expect(transferIds).toHaveLength(1);

    const createdTempDirs = fs
      .readdirSync(os.tmpdir())
      .filter((name) => name.startsWith('mlandrop-text-') && !tempDirsBefore.has(name))
      .map((name) => path.join(os.tmpdir(), name));
    expect(createdTempDirs).toHaveLength(1);

    const [serverCompleted] = await Promise.all([
      serverCompletedPromise,
      clientCompletedPromise,
    ]);

    expect(serverCompleted.kind).toBe('files');
    expect(serverCompleted.savedPaths).toHaveLength(1);
    const savedPath = serverCompleted.savedPaths![0];
    expect(savedPath).toMatch(/\.txt$/);
    expect(fs.readFileSync(savedPath, 'utf8')).toBe(largeText);
    expect(fs.existsSync(createdTempDirs[0])).toBe(false);
  }, 30_000);

  it('enforces PIN challenge flow by emitting pin_required and succeeding with valid PIN', async () => {
    const pin = '482915';
    receiverStore.saveSettings({
      pinEnabled: true,
      pinSecretHex: derivePinSecret(pin),
    });

    const client = new TransferClient(senderIdentity, senderStore);
    clients.push(client);
    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', receiverPort, true);

    const pinRequiredPromise = waitForEvent<{
      transferId: string;
      peerDeviceId: string;
      reason: 'pin_required' | 'invalid_pin';
    }>(client, 'pin_required');

    const [firstId] = await client.sendText([peer], 'Secret');
    const pinEvent = await pinRequiredPromise;
    expect(pinEvent.transferId).toBe(firstId);
    expect(pinEvent.peerDeviceId).toBe(receiverIdentity.deviceId);
    expect(pinEvent.reason).toBe('pin_required');

    receiverServer.once('incoming_request', (prompt: IncomingPrompt) => {
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const completedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
    );
    await client.sendText([peer], 'Secret', { [peer.device_id]: pin });
    const completed = await completedPromise;
    expect(completed.text).toBe('Secret');
  });

  it('resumes interrupted 3x4 MiB transfer from chunk 1 with zero second prompt (Review Focus #4 - unchanged)', async () => {
    const proxy = await startTcpGateProxy(receiverPort);
    extraProxies.push(proxy);

    const sourceFile = path.join(tmpDir, 'video-12mb.bin');
    const originalData = crypto.randomBytes(CHUNK_SIZE_BYTES * 3);
    fs.writeFileSync(sourceFile, originalData);
    const originalHash = sha256File(sourceFile);

    const client = new TransferClient(senderIdentity, senderStore, {
      chunkSize: CHUNK_SIZE_BYTES,
      reconnectWindowMs: 250,
      retryDelayMs: 40,
      requestTimeoutMs: 5_000,
    });
    clients.push(client);

    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', proxy.port);

    let incomingPromptCount = 0;
    receiverServer.on('incoming_request', (prompt: IncomingPrompt) => {
      incomingPromptCount += 1;
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    let droppedOnce = false;
    receiverServer.on('transfer_progress', (ev: TransferProgressEvent) => {
      if (!droppedOnce && ev.bytesTransferred >= CHUNK_SIZE_BYTES) {
        droppedOnce = true;
        proxy.setAllowForwarding(false);
        proxy.dropActiveSockets();
      }
    });

    const interruptedPromise = waitForEvent<{
      transferId: string;
      peerDeviceId: string;
      reason: string;
    }>(client, 'interrupted');

    const [transferId] = await client.sendPaths([peer], [sourceFile]);
    const interrupted = await interruptedPromise;
    expect(interrupted.transferId).toBe(transferId);
    expect(incomingPromptCount).toBe(1);

    const savedSession = senderStore.getInterruptedSession(transferId);
    expect(savedSession).toBeDefined();
    expect(savedSession?.session_token).toBeTruthy();

    // Restore connectivity and resume unchanged source.
    proxy.setAllowForwarding(true);
    const serverCompletedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
      (ev) => ev.transferId === transferId,
      30_000,
    );
    const clientCompletedPromise = waitForEvent<{ transferId: string }>(
      client,
      'completed',
      (ev) => ev.transferId === transferId,
      30_000,
    );

    await client.resumeSession(transferId);
    const [serverCompleted] = await Promise.all([
      serverCompletedPromise,
      clientCompletedPromise,
    ]);

    expect(incomingPromptCount).toBe(1);
    expect(serverCompleted.savedPaths).toHaveLength(1);
    expect(sha256File(serverCompleted.savedPaths![0])).toBe(originalHash);
    expect(senderStore.getInterruptedSession(transferId)).toBeUndefined();
  }, 30_000);

  it('restarts cleanly from chunk 0 when source file is modified before resumeSession (Review Focus #4 - modified)', async () => {
    const proxy = await startTcpGateProxy(receiverPort);
    extraProxies.push(proxy);

    const sourceFile = path.join(tmpDir, 'report-modified.bin');
    const initialData = crypto.randomBytes(CHUNK_SIZE_BYTES * 3);
    fs.writeFileSync(sourceFile, initialData);

    const client = new TransferClient(senderIdentity, senderStore, {
      chunkSize: CHUNK_SIZE_BYTES,
      reconnectWindowMs: 250,
      retryDelayMs: 40,
      requestTimeoutMs: 5_000,
    });
    clients.push(client);

    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', proxy.port);

    const promptTransferIds: string[] = [];
    receiverServer.on('incoming_request', (prompt: IncomingPrompt) => {
      promptTransferIds.push(prompt.transfer_id);
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    let droppedOnce = false;
    receiverServer.on('transfer_progress', (ev: TransferProgressEvent) => {
      if (!droppedOnce && ev.bytesTransferred >= CHUNK_SIZE_BYTES) {
        droppedOnce = true;
        proxy.setAllowForwarding(false);
        proxy.dropActiveSockets();
      }
    });

    const interruptedPromise = waitForEvent<{ transferId: string }>(client, 'interrupted');
    const [transferId] = await client.sendPaths([peer], [sourceFile]);
    await interruptedPromise;
    expect(senderStore.getInterruptedSession(transferId)).toBeDefined();

    // Modify source file completely (different content, size, and mtime) before resuming.
    const modifiedData = crypto.randomBytes(CHUNK_SIZE_BYTES * 2 + 12345);
    fs.writeFileSync(sourceFile, modifiedData);
    const futureTime = new Date(Date.now() + 10_000);
    fs.utimesSync(sourceFile, futureTime, futureTime);
    const modifiedHash = sha256File(sourceFile);

    proxy.setAllowForwarding(true);
    const serverCompletedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
      undefined,
      30_000,
    );
    const clientCompletedPromise = waitForEvent<{ transferId: string }>(
      client,
      'completed',
      undefined,
      30_000,
    );

    await client.resumeSession(transferId);
    const [serverCompleted, clientCompleted] = await Promise.all([
      serverCompletedPromise,
      clientCompletedPromise,
    ]);

    expect(promptTransferIds).toHaveLength(2);
    expect(promptTransferIds[1]).not.toBe(transferId);
    expect(clientCompleted.transferId).toBe(promptTransferIds[1]);
    expect(serverCompleted.savedPaths).toHaveLength(1);
    expect(sha256File(serverCompleted.savedPaths![0])).toBe(modifiedHash);
    expect(fs.statSync(serverCompleted.savedPaths![0]).size).toBe(modifiedData.length);
    expect(senderStore.getInterruptedSession(transferId)).toBeUndefined();
    expect(findFilesWithSuffix(receiverDownloadDir, ['.part', '.meta.json'])).toEqual([]);
  }, 30_000);

  it('sends to multiple peers concurrently without head-of-line blocking (Review Focus #5)', async () => {
    const peerADir = path.join(tmpDir, 'peer-a');
    const peerADownloadDir = path.join(tmpDir, 'peer-a-downloads');
    const peerAIdentity = await loadOrCreateIdentity(peerADir);
    const peerAStore = new AppStore(peerADir, peerADownloadDir);
    peerAStore.saveSettings({
      displayName: 'Peer A (Pending)',
      downloadDir: peerADownloadDir,
      receiveMode: 'ask_always',
    });
    const peerAServer = new TransferServer(peerAIdentity, peerAStore, {
      bindHost: '127.0.0.1',
      preferredPort: 0,
      promptTimeoutMs: 15_000,
    });
    const peerAPort = await peerAServer.start();
    extraServers.push(peerAServer);

    // Peer A intentionally never responds to incoming_request.
    let peerAPendingPromptId: string | undefined;
    const peerAPromptSeen = waitForEvent<IncomingPrompt>(peerAServer, 'incoming_request').then(
      (prompt) => {
        peerAPendingPromptId = prompt.transfer_id;
        return prompt;
      },
    );

    // Peer B (receiverServer) auto-accepts immediately.
    receiverServer.once('incoming_request', (prompt: IncomingPrompt) => {
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const sourceFile = path.join(tmpDir, 'parallel-send.bin');
    const payload = crypto.randomBytes(512 * 1024);
    fs.writeFileSync(sourceFile, payload);
    const expectedHash = sha256File(sourceFile);

    const client = new TransferClient(senderIdentity, senderStore);
    clients.push(client);

    const peerA = toPeerRecord(peerAIdentity, 'Peer A', peerAPort);
    const peerB = toPeerRecord(receiverIdentity, 'Peer B', receiverPort);

    const peerBCompletedPromise = waitForEvent<{
      transferId: string;
      peerDeviceId: string;
    }>(client, 'completed', (ev) => ev.peerDeviceId === peerB.device_id, 5_000);
    const serverBCompletedPromise = waitForEvent<TransferCompletedEvent>(
      receiverServer,
      'transfer_completed',
      undefined,
      5_000,
    );

    const startedAt = Date.now();
    const transferIds = await client.sendPaths([peerA, peerB], [sourceFile]);
    expect(transferIds).toHaveLength(2);

    const [peerAPrompt, peerBCompleted, serverBCompleted] = await Promise.all([
      peerAPromptSeen,
      peerBCompletedPromise,
      serverBCompletedPromise,
    ]);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(5_000);
    expect(peerBCompleted.transferId).toBe(transferIds[1]);
    expect(sha256File(serverBCompleted.savedPaths![0])).toBe(expectedHash);
    expect(peerAPendingPromptId).toBe(transferIds[0]);
    expect(peerAPrompt.transfer_id).toBe(transferIds[0]);

    // Cleanly cancel Peer A's pending request.
    await client.cancelTransfer(transferIds[0]);
  });

  it('cancelTransfer aborts mid-transfer and cleans up .part files on receiver', async () => {
    const proxy = await startTcpGateProxy(receiverPort);
    extraProxies.push(proxy);

    const sourceFile = path.join(tmpDir, 'cancel-me.bin');
    fs.writeFileSync(sourceFile, crypto.randomBytes(CHUNK_SIZE_BYTES * 3));

    const client = new TransferClient(senderIdentity, senderStore, {
      chunkSize: CHUNK_SIZE_BYTES,
      reconnectWindowMs: 5_000,
      retryDelayMs: 100,
      requestTimeoutMs: 5_000,
    });
    clients.push(client);
    const peer = toPeerRecord(receiverIdentity, 'Máy Nhận', proxy.port);

    receiverServer.once('incoming_request', (prompt: IncomingPrompt) => {
      receiverServer.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const firstChunkWritten = waitForEvent<TransferProgressEvent>(
      receiverServer,
      'transfer_progress',
      (ev) => ev.bytesTransferred >= CHUNK_SIZE_BYTES,
    );
    const serverCancelled = waitForEvent<{ transferId: string }>(
      receiverServer,
      'transfer_cancelled',
    );

    const [transferId] = await client.sendPaths([peer], [sourceFile]);
    await firstChunkWritten;

    // Verify receiver actually created partial state before cancelling.
    expect(findFilesWithSuffix(receiverDownloadDir, ['.part', '.meta.json']).length).toBeGreaterThan(
      0,
    );

    await client.cancelTransfer(transferId);
    const cancelledEvent = await serverCancelled;

    expect(cancelledEvent.transferId).toBe(transferId);
    expect(findFilesWithSuffix(receiverDownloadDir, ['.part', '.meta.json'])).toEqual([]);
    expect(senderStore.getInterruptedSession(transferId)).toBeUndefined();
    const cancelledHistory = senderStore
      .listHistory()
      .find((entry) => entry.transfer_id === transferId);
    expect(cancelledHistory?.status).toBe('cancelled');
  }, 30_000);

  it('terminates within reconnectWindowMs with backoff when prepare succeeds but chunk PUT repeatedly returns unexpected_chunk_index', async () => {
    let prepareCalls = 0;
    let chunkCalls = 0;

    const fakeServer = https.createServer(buildTlsServerOptions(receiverIdentity), (req, res) => {
      const pathname = new URL(req.url ?? '/', 'https://localhost').pathname;
      req.resume();
      req.on('end', () => {
        if (req.method === 'POST' && pathname === '/v1/auth/challenge') {
          const payload = JSON.stringify({
            nonce: crypto.randomBytes(32).toString('hex'),
            expires_at: Date.now() + 60_000,
            receiver_tls_fp: receiverIdentity.tlsCertFingerprint,
          });
          res.writeHead(200, {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          });
          res.end(payload);
          return;
        }
        if (req.method === 'POST' && pathname === '/v1/transfers/prepare') {
          prepareCalls += 1;
          const payload = JSON.stringify({
            status: 'accepted',
            session_token: 'tok-resync-loop',
            resume_chunks: { 'file-1': 0 },
          });
          res.writeHead(200, {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          });
          res.end(payload);
          return;
        }
        if (req.method === 'PUT' && pathname.includes('/chunks/')) {
          chunkCalls += 1;
          const payload = JSON.stringify({ error: 'unexpected_chunk_index' });
          res.writeHead(409, {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          });
          res.end(payload);
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve, reject) => {
      fakeServer.once('error', reject);
      fakeServer.listen(0, '127.0.0.1', () => {
        fakeServer.off('error', reject);
        resolve();
      });
    });

    const addr = fakeServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind fake TLS server');
    }

    const sourceFile = path.join(tmpDir, 'resync-loop.bin');
    fs.writeFileSync(sourceFile, crypto.randomBytes(1024));

    const client = new TransferClient(senderIdentity, senderStore, {
      chunkSize: CHUNK_SIZE_BYTES,
      reconnectWindowMs: 250,
      retryDelayMs: 40,
      requestTimeoutMs: 2_000,
    });
    clients.push(client);
    const peer = toPeerRecord(receiverIdentity, 'Spinning Peer', addr.port);

    try {
      const interruptedPromise = waitForEvent<{
        transferId: string;
        peerDeviceId: string;
        reason: string;
      }>(client, 'interrupted', undefined, 1_500);

      const startedAt = Date.now();
      const [transferId] = await client.sendPaths([peer], [sourceFile]);
      const interrupted = await interruptedPromise;
      const elapsedMs = Date.now() - startedAt;

      expect(interrupted.transferId).toBe(transferId);
      expect(interrupted.reason).toBe('unexpected_chunk_index');
      expect(elapsedMs).toBeGreaterThanOrEqual(200);
      expect(elapsedMs).toBeLessThan(1_500);
      expect(prepareCalls).toBeGreaterThanOrEqual(2);
      expect(chunkCalls).toBeGreaterThanOrEqual(2);
      expect(chunkCalls).toBeLessThanOrEqual(8);
      expect(senderStore.getInterruptedSession(transferId)).toBeDefined();
    } finally {
      client.destroy();
      await new Promise<void>((resolve) => {
        fakeServer.close(() => resolve());
        fakeServer.closeAllConnections?.();
      });
    }
  }, 5_000);
});
