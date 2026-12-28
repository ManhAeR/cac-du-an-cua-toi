import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE_BYTES,
  PROTOCOL_VERSION,
  type IncomingPrompt,
  type PeerRecord,
  type ReceiveMode,
} from '../../shared/protocol';
import {
  IPC_EVENTS,
  type TransferCompletedEventPayload,
  type VerificationCodeEventPayload,
} from '../../shared/ipc-api';
import { loadOrCreateIdentity, type DeviceIdentity } from '../security/identity';
import { AppStore } from '../storage/db';
import { DiscoveryService } from '../network/discovery';
import { TransferServer } from '../network/server';
import { TransferClient } from '../network/client';
import { AppController } from '../ipc';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

interface FullStack {
  rootDir: string;
  dataDir: string;
  downloadDir: string;
  identity: DeviceIdentity;
  store: AppStore;
  discovery: DiscoveryService;
  server: TransferServer;
  client: TransferClient;
  controller: AppController;
  events: EventEmitter;
  emitted: Array<{ channel: string; payload: unknown }>;
  clipboard: { text: string };
  toPeerRecord: () => PeerRecord;
  waitForEvent: <T>(
    channel: string,
    predicate?: (payload: T) => boolean,
    timeoutMs?: number,
  ) => Promise<T>;
  cleanup: () => Promise<void>;
}

const activeStacks: FullStack[] = [];
const tempDirs: string[] = [];

async function createFullStack(
  displayName: string,
  options: { receiveMode?: ReceiveMode; autoCopyTrustedText?: boolean } = {},
): Promise<FullStack> {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-e2e-'));
  tempDirs.push(rootDir);
  const dataDir = path.join(rootDir, 'data');
  const downloadDir = path.join(rootDir, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });

  const identity = await loadOrCreateIdentity(dataDir);
  const store = new AppStore(dataDir, downloadDir);
  store.saveSettings({
    displayName,
    downloadDir,
    receiveMode: options.receiveMode ?? 'auto_accept_trusted',
    autoCopyTrustedText: options.autoCopyTrustedText ?? false,
  });

  const server = new TransferServer(identity, store, {
    bindHost: '127.0.0.1',
    preferredPort: 0,
  });
  const boundPort = await server.start();

  const discovery = new DiscoveryService({
    type: 'announce',
    protocol_version: PROTOCOL_VERSION,
    device_id: identity.deviceId,
    display_name: displayName,
    os: process.platform,
    tcp_port: boundPort,
    pin_required: false,
    pubkey_short: identity.pubkeyShort,
  });

  const client = new TransferClient(identity, store);
  const events = new EventEmitter();
  const emitted: Array<{ channel: string; payload: unknown }> = [];
  const clipboard = { text: '' };

  const controller = new AppController({
    identity,
    store,
    discovery,
    server,
    client,
    exePath: path.join(rootDir, 'mLANDrop.exe'),
    emitEvent: (channel, payload) => {
      emitted.push({ channel, payload });
      events.emit(channel, payload);
    },
    readClipboard: () => clipboard.text,
    writeClipboard: (text) => {
      clipboard.text = text;
    },
  });

  const toPeerRecord = (): PeerRecord => {
    const info = controller.getLocalInfo();
    return {
      device_id: info.device_id,
      display_name: info.display_name,
      ip: '127.0.0.1',
      tcp_port: info.tcp_port,
      os: process.platform,
      pin_required: info.pin_enabled,
      pubkey_short: info.pubkey_short,
      is_manual: true,
      last_seen_ms: Date.now(),
    };
  };

  const waitForEvent = <T>(
    channel: string,
    predicate?: (payload: T) => boolean,
    timeoutMs = 20_000,
  ): Promise<T> => {
    const already = emitted.find(
      (entry) =>
        entry.channel === channel && (!predicate || predicate(entry.payload as T)),
    );
    if (already) {
      return Promise.resolve(already.payload as T);
    }

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        events.off(channel, handler);
        const seen = emitted.map((entry) => entry.channel).join(', ');
        reject(new Error(`Timed out waiting for IPC event "${channel}" (seen: ${seen})`));
      }, timeoutMs);

      const handler = (payload: T): void => {
        if (!predicate || predicate(payload)) {
          clearTimeout(timer);
          events.off(channel, handler);
          resolve(payload);
        }
      };

      events.on(channel, handler);
    });
  };

  const stack: FullStack = {
    rootDir,
    dataDir,
    downloadDir,
    identity,
    store,
    discovery,
    server,
    client,
    controller,
    events,
    emitted,
    clipboard,
    toPeerRecord,
    waitForEvent,
    cleanup: async () => {
      controller.dispose();
      client.destroy();
      await discovery.shutdown().catch(() => undefined);
      await server.stop().catch(() => undefined);
    },
  };

  activeStacks.push(stack);
  return stack;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function listAllFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const files: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else {
        files.push(fullPath);
      }
    }
  }
  return files;
}

async function establishTrustViaText(
  sender: FullStack,
  receiver: FullStack,
  text: string,
): Promise<{
  senderCode: string;
  receiverPrompt: IncomingPrompt;
  transferId: string;
}> {
  sender.discovery.addManualPeer(receiver.toPeerRecord());

  const senderCodePromise = sender.waitForEvent<VerificationCodeEventPayload>(
    IPC_EVENTS.TRANSFER_VERIFICATION_CODE,
  );
  const incomingPromise = receiver.waitForEvent<IncomingPrompt>(
    IPC_EVENTS.INCOMING_REQUEST,
  );

  const [transferId] = await sender.controller.sendText(
    [receiver.identity.deviceId],
    text,
  );

  const [senderCodeEvent, receiverPrompt] = await Promise.all([
    senderCodePromise,
    incomingPromise,
  ]);

  const receiverDone = receiver.waitForEvent<TransferCompletedEventPayload>(
    IPC_EVENTS.TRANSFER_COMPLETED,
    (payload) => payload.direction === 'received' && payload.transferId === transferId,
  );
  const senderDone = sender.waitForEvent<TransferCompletedEventPayload>(
    IPC_EVENTS.TRANSFER_COMPLETED,
    (payload) => payload.direction === 'sent' && payload.transferId === transferId,
  );

  const responded = receiver.controller.respondIncoming(receiverPrompt.transfer_id, {
    accepted: true,
    trust_sender: true,
    copy_text: true,
  });
  expect(responded).toBe(true);

  await Promise.all([receiverDone, senderDone]);

  return {
    senderCode: senderCodeEvent.code,
    receiverPrompt,
    transferId,
  };
}

afterEach(async () => {
  while (activeStacks.length > 0) {
    const stack = activeStacks.pop()!;
    await stack.cleanup();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('mLANDrop E2E loopback & Windows packaging', () => {
  it(
    'completes untrusted Vietnamese UTF-8 text transfer with matching 6-digit code, trust, and clipboard copy',
    async () => {
      const sender = await createFullStack('Máy gửi');
      const receiver = await createFullStack('Máy nhận', {
        receiveMode: 'auto_accept_trusted',
      });

      const message = 'Xin chào từ mLANDrop! Báo cáo dự án năm 2026 — tiếng Việt có dấu.';
      const { senderCode, receiverPrompt } = await establishTrustViaText(
        sender,
        receiver,
        message,
      );

      expect(senderCode).toMatch(/^\d{6}$/);
      expect(receiverPrompt.is_trusted).toBe(false);
      expect(receiverPrompt.verification_code).toBe(senderCode);
      expect(receiver.clipboard.text).toBe(message);

      const trustedPeers = receiver.controller.listTrustedPeers();
      expect(trustedPeers).toHaveLength(1);
      expect(trustedPeers[0].device_id).toBe(sender.identity.deviceId);
      expect(trustedPeers[0].ed25519_pubkey).toBe(sender.identity.ed25519PublicKeyHex);
      expect(trustedPeers[0].tls_cert_fingerprint).toBe(sender.identity.tlsCertFingerprint);
    },
    20_000,
  );

  it(
    'auto-accepts trusted nested Vietnamese folder twice with exact tree and collision auto-rename',
    async () => {
      const sender = await createFullStack('Laptop Văn Phòng');
      const receiver = await createFullStack('PC Ở Nhà', {
        receiveMode: 'auto_accept_trusted',
      });

      await establishTrustViaText(sender, receiver, 'Xác nhận tin cậy thiết bị.');
      const incomingPromptsAfterTrust: IncomingPrompt[] = [];
      receiver.events.on(IPC_EVENTS.INCOMING_REQUEST, (prompt: IncomingPrompt) => {
        incomingPromptsAfterTrust.push(prompt);
      });

      const srcRoot = path.join(sender.rootDir, 'Tài liệu');
      // Use "Thư mục con" instead of "Con" because Windows reserves CON as a device name.
      const nestedDir = path.join(srcRoot, 'Thư mục con');
      fs.mkdirSync(nestedDir, { recursive: true });

      const reportV1 = Buffer.from('Nội dung báo cáo lần 1 — tiếng Việt UTF-8.', 'utf8');
      const imageV1 = crypto.randomBytes(8 * 1024);
      fs.writeFileSync(path.join(srcRoot, 'Báo cáo.txt'), reportV1);
      fs.writeFileSync(path.join(nestedDir, 'Ảnh.bin'), imageV1);

      // First folder transfer
      const [tx1] = await sender.controller.sendPaths(
        [receiver.identity.deviceId],
        [srcRoot],
      );
      await Promise.all([
        receiver.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) => payload.direction === 'received' && payload.transferId === tx1,
        ),
        sender.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) => payload.direction === 'sent' && payload.transferId === tx1,
        ),
      ]);

      // Mutate source content before second transfer to verify originals are not overwritten
      const reportV2 = Buffer.from('Nội dung báo cáo lần 2 — bản mới.', 'utf8');
      const imageV2 = crypto.randomBytes(8 * 1024);
      fs.writeFileSync(path.join(srcRoot, 'Báo cáo.txt'), reportV2);
      fs.writeFileSync(path.join(nestedDir, 'Ảnh.bin'), imageV2);

      // Second folder transfer
      const [tx2] = await sender.controller.sendPaths(
        [receiver.identity.deviceId],
        [srcRoot],
      );
      await Promise.all([
        receiver.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) => payload.direction === 'received' && payload.transferId === tx2,
        ),
        sender.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) => payload.direction === 'sent' && payload.transferId === tx2,
        ),
      ]);

      expect(incomingPromptsAfterTrust).toHaveLength(0);

      const originalReport = path.join(receiver.downloadDir, 'Tài liệu', 'Báo cáo.txt');
      const renamedReport = path.join(receiver.downloadDir, 'Tài liệu', 'Báo cáo (1).txt');
      const originalImage = path.join(
        receiver.downloadDir,
        'Tài liệu',
        'Thư mục con',
        'Ảnh.bin',
      );
      const renamedImage = path.join(
        receiver.downloadDir,
        'Tài liệu',
        'Thư mục con',
        'Ảnh (1).bin',
      );

      expect(fs.readFileSync(originalReport).equals(reportV1)).toBe(true);
      expect(fs.readFileSync(renamedReport).equals(reportV2)).toBe(true);
      expect(fs.readFileSync(originalImage).equals(imageV1)).toBe(true);
      expect(fs.readFileSync(renamedImage).equals(imageV2)).toBe(true);
    },
    25_000,
  );

  it(
    'streams a 24 MiB (6 x 4 MiB chunks) binary file over TLS 1.3 with matching SHA-256, history, and clean tmp dir',
    async () => {
      const sender = await createFullStack('Sender-24M');
      const receiver = await createFullStack('Receiver-24M', {
        receiveMode: 'auto_accept_trusted',
      });

      await establishTrustViaText(sender, receiver, 'Trust before 24 MiB stream.');

      const fileSize = 6 * CHUNK_SIZE_BYTES;
      expect(fileSize).toBe(25_165_824);

      const sourcePath = path.join(sender.rootDir, 'large-24mib.bin');
      const fd = fs.openSync(sourcePath, 'w');
      try {
        for (let i = 0; i < 6; i += 1) {
          fs.writeSync(fd, crypto.randomBytes(CHUNK_SIZE_BYTES));
        }
      } finally {
        fs.closeSync(fd);
      }
      const sourceSha256 = sha256File(sourcePath);

      const [transferId] = await sender.controller.sendPaths(
        [receiver.identity.deviceId],
        [sourcePath],
      );

      const [receiverCompleted] = await Promise.all([
        receiver.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) =>
            payload.direction === 'received' && payload.transferId === transferId,
          30_000,
        ),
        sender.waitForEvent<TransferCompletedEventPayload>(
          IPC_EVENTS.TRANSFER_COMPLETED,
          (payload) => payload.direction === 'sent' && payload.transferId === transferId,
          30_000,
        ),
      ]);

      const receivedPath =
        receiverCompleted.savedPaths?.[0] ??
        path.join(receiver.downloadDir, 'large-24mib.bin');
      expect(fs.existsSync(receivedPath)).toBe(true);
      expect(fs.statSync(receivedPath).size).toBe(fileSize);
      expect(sha256File(receivedPath)).toBe(sourceSha256);

      const senderHistory = sender.controller.listHistory();
      const receiverHistory = receiver.controller.listHistory();
      expect(
        senderHistory.some(
          (entry) =>
            entry.transfer_id === transferId &&
            entry.direction === 'sent' &&
            entry.status === 'completed' &&
            entry.total_size === fileSize,
        ),
      ).toBe(true);
      expect(
        receiverHistory.some(
          (entry) =>
            entry.transfer_id === transferId &&
            entry.direction === 'received' &&
            entry.status === 'completed' &&
            entry.total_size === fileSize,
        ),
      ).toBe(true);

      const tmpDir = path.join(receiver.downloadDir, '.mlandrop-tmp');
      expect(listAllFilesRecursive(tmpDir)).toHaveLength(0);
    },
    45_000,
  );

  it('verifies Windows packaging configs restrict firewall to private,domain and run asInvoker', () => {
    const nshPath = path.join(REPO_ROOT, 'build', 'installer.nsh');
    const builderConfigPath = path.join(REPO_ROOT, 'electron-builder.yml');
    const portableScriptPath = path.join(REPO_ROOT, 'scripts', 'build-portable.ps1');

    expect(fs.existsSync(nshPath)).toBe(true);
    expect(fs.existsSync(builderConfigPath)).toBe(true);
    expect(fs.existsSync(portableScriptPath)).toBe(true);

    const nshContent = fs.readFileSync(nshPath, 'utf8');
    expect(nshContent).toContain('customInstall');
    expect(nshContent).toContain('customUnInstall');
    const deleteRuleCmd =
      'netsh advfirewall firewall delete rule name="mLANDrop" program="$INSTDIR\\mLANDrop.exe"';
    const addRuleCmd =
      'netsh advfirewall firewall add rule name="mLANDrop" dir=in action=allow program="$INSTDIR\\mLANDrop.exe" enable=yes profile=private,domain';
    const installSection = nshContent.split('!macro customUnInstall')[0];
    expect(installSection.indexOf(deleteRuleCmd)).toBeGreaterThan(-1);
    expect(installSection.indexOf(addRuleCmd)).toBeGreaterThan(
      installSection.indexOf(deleteRuleCmd),
    );
    expect(nshContent).toContain(deleteRuleCmd);
    expect(nshContent.toLowerCase()).not.toContain('public');

    const builderConfig = fs.readFileSync(builderConfigPath, 'utf8');
    expect(builderConfig).toContain('appId: dev.mlandrop.app');
    expect(builderConfig).toContain('productName: mLANDrop');
    expect(builderConfig).toContain('requestedExecutionLevel: asInvoker');
    expect(builderConfig).toContain('perMachine: true');
    expect(builderConfig).toContain('dist/**');
    expect(builderConfig).toContain('dist-main/**');
    expect(builderConfig).toContain('package.json');
    expect(builderConfig).toContain('include: build/installer.nsh');
    expect(builderConfig).toContain('oneClick: false');
    expect(builderConfig).toContain('allowToChangeInstallationDirectory: true');
    expect(builderConfig).toMatch(/\bportable\b/);

    const portableScript = fs.readFileSync(portableScriptPath, 'utf8');
    expect(portableScript).toContain('npm.cmd run build:renderer');
    expect(portableScript).toContain('npm.cmd run build:main');
    expect(portableScript).toContain('npx.cmd electron-builder --win portable --x64');
    expect(portableScript).toContain('portable.flag');
    expect(portableScript).toContain('mLANDrop-portable.zip');
  });
});
