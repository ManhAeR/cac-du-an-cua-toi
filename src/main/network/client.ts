import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import type http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type tls from 'node:tls';
import {
  AUTH_HEADERS,
  CHUNK_SIZE_BYTES,
  DEFAULT_PORT,
  MAX_TEXT_BYTES,
  PROTOCOL_VERSION,
  RECONNECT_WINDOW_MS,
  TEXT_PREVIEW_LEN,
  type AuthChallengeResponse,
  type DeviceInfo,
  type FileManifestItem,
  type InterruptedSession,
  type PeerRecord,
  type PrepareRequest,
  type PrepareResponse,
  type SpeedTestResult,
  type TextTransferRequest,
  type TransferKind,
} from '../../shared/protocol';
import {
  buildSigningPayload,
  computePinProof,
  computeVerificationCode,
} from '../security/auth';
import type { DeviceIdentity } from '../security/identity';
import { extractPeerCertFingerprint } from '../security/tls';
import type { AppStore } from '../storage/db';
import { toWindowsExtendedPath } from '../storage/files';
import { createZipArchive } from '../storage/zipper';

const SESSION_TOKEN_HEADER = 'x-mlandrop-session-token';
const CHUNK_SHA256_HEADER = 'x-chunk-sha256';
const DEFAULT_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 5_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_APPROVAL_TIMEOUT_MS = 130_000;
const AGENT_MAX_SOCKETS = 16;

export interface LocalFileItem {
  fileId: string;
  absPath: string;
  relativePath: string;
  size: number;
  mtime: number;
}

export interface TransferClientOptions {
  chunkSize?: number;
  reconnectWindowMs?: number;
  retryDelayMs?: number;
  requestTimeoutMs?: number;
}

export interface VerificationCodeEvent {
  transferId: string;
  peerDeviceId: string;
  code: string;
}

export interface ClientProgressEvent {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  fileId: string;
  fileName: string;
  bytesSent: number;
  totalBytes: number;
  speedBps: number;
  etaSecs: number;
}

export interface PinRequiredEvent {
  transferId: string;
  peerDeviceId: string;
  reason: 'pin_required' | 'invalid_pin';
}

export interface ClientInterruptedEvent {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  reason: string;
}

export interface ClientCompletedEvent {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  kind: TransferKind;
}

export interface ClientRejectedEvent {
  transferId: string;
  peerDeviceId: string;
  peerName: string;
  reason: string;
}

interface HttpResponse {
  statusCode: number;
  body: Buffer;
  peerTlsFp: string;
}

interface ActiveTransfer {
  transferId: string;
  peer: PeerRecord;
  kind: TransferKind;
  summary: string;
  totalSize: number;
  abortController: AbortController;
  cancelled: boolean;
  paused: boolean;
  sessionToken?: string;
  verificationCodeEmitted: boolean;
  tempDir?: string;
}

interface TempDirEntry {
  refs: number;
}

class TransientNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientNetworkError';
  }
}

class ResyncRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResyncRequiredError';
  }
}

class PinRequiredError extends Error {
  readonly reason: 'pin_required' | 'invalid_pin';

  constructor(reason: 'pin_required' | 'invalid_pin') {
    super(reason);
    this.name = 'PinRequiredError';
    this.reason = reason;
  }
}

class RejectedError extends Error {
  readonly reason: string;
  readonly historyStatus: 'rejected' | 'failed';

  constructor(reason: string, historyStatus: 'rejected' | 'failed') {
    super(reason);
    this.name = 'RejectedError';
    this.reason = reason;
    this.historyStatus = historyStatus;
  }
}

class AbortedTransferError extends Error {
  constructor() {
    super('transfer_aborted');
    this.name = 'AbortedTransferError';
  }
}

function summarizeLocalItems(items: LocalFileItem[]): string {
  if (items.length === 1) {
    return path.posix.basename(items[0].relativePath);
  }
  return `${items.length} files`;
}

function parseErrorCode(body: Buffer): string | undefined {
  if (body.length === 0) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(body.toString('utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (typeof record.error === 'string' && record.error.length > 0) {
        return record.error;
      }
      if (typeof record.reason === 'string' && record.reason.length > 0) {
        return record.reason;
      }
    }
  } catch {
    // Ignore non-JSON error bodies.
  }
  return undefined;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new AbortedTransferError());
  }
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new AbortedTransferError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function walkDirectory(
  currentDir: string,
  relativePrefix: string,
  results: LocalFileItem[],
  nextId: () => string,
): Promise<void> {
  const entries = await fs.promises.readdir(toWindowsExtendedPath(currentDir), {
    withFileTypes: true,
  });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    const relPath = `${relativePrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      await walkDirectory(fullPath, relPath, results, nextId);
    } else if (entry.isFile()) {
      const stat = await fs.promises.stat(toWindowsExtendedPath(fullPath));
      results.push({
        fileId: nextId(),
        absPath: fullPath,
        relativePath: relPath,
        size: stat.size,
        mtime: Math.floor(stat.mtimeMs),
      });
    }
  }
}

/**
 * Recursively collects files from input paths, preserving forward-slash
 * relative paths and UTF-8 names (including Vietnamese characters).
 */
export async function collectTransferItems(inputPaths: string[]): Promise<LocalFileItem[]> {
  const results: LocalFileItem[] = [];
  let counter = 0;
  const nextId = (): string => {
    counter += 1;
    return `file-${counter}`;
  };

  for (const rawPath of inputPaths) {
    const resolved = path.resolve(rawPath);
    const stat = await fs.promises.stat(toWindowsExtendedPath(resolved));
    if (stat.isFile()) {
      results.push({
        fileId: nextId(),
        absPath: resolved,
        relativePath: path.basename(resolved),
        size: stat.size,
        mtime: Math.floor(stat.mtimeMs),
      });
    } else if (stat.isDirectory()) {
      await walkDirectory(resolved, path.basename(resolved), results, nextId);
    }
  }

  return results;
}

function buildManifest(
  transferId: string,
  sender: DeviceInfo,
  items: LocalFileItem[],
  chunkSize: number,
): { manifest: PrepareRequest; localPaths: Record<string, string> } {
  const files: FileManifestItem[] = [];
  const localPaths: Record<string, string> = {};
  let totalSize = 0;

  for (const item of items) {
    files.push({
      file_id: item.fileId,
      relative_path: item.relativePath,
      size: item.size,
      mtime: item.mtime,
    });
    localPaths[item.fileId] = item.absPath;
    totalSize += item.size;
  }

  const manifest: PrepareRequest = {
    transfer_id: transferId,
    sender,
    total_size: totalSize,
    chunk_size: chunkSize,
    files,
  };
  return { manifest, localPaths };
}

function buildPeerFromSession(session: InterruptedSession): PeerRecord {
  return {
    device_id: session.peer_device_id,
    display_name: session.peer_name,
    ip: session.peer_ip,
    tcp_port: session.peer_port,
    os: '',
    pin_required: false,
    pubkey_short: '',
    is_manual: false,
    last_seen_ms: Date.now(),
  };
}

/**
 * TLS 1.3 HTTPS sender supporting UTF-8 text (with >10 MiB auto-file fallback),
 * multi-file/folder streaming in 4 MiB chunks, Ed25519 + PIN binding,
 * source-verified resume, and concurrent multi-peer delivery.
 */
export class TransferClient extends EventEmitter {
  private readonly identity: DeviceIdentity;
  private readonly store: AppStore;
  private readonly chunkSize: number;
  private readonly reconnectWindowMs: number;
  private readonly retryDelayMs: number;
  private readonly requestTimeoutMs: number;
  private readonly agents = new Map<string, https.Agent>();
  private readonly activeTransfers = new Map<string, ActiveTransfer>();
  private readonly tempDirs = new Map<string, TempDirEntry>();
  private readonly interruptedTempDirs = new Map<string, string>();

  constructor(
    identity: DeviceIdentity,
    store: AppStore,
    options: TransferClientOptions = {},
  ) {
    super();
    const chunkSize = options.chunkSize ?? CHUNK_SIZE_BYTES;
    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0 || chunkSize > CHUNK_SIZE_BYTES) {
      throw new RangeError(`chunkSize must be between 1 and ${CHUNK_SIZE_BYTES}`);
    }
    this.identity = identity;
    this.store = store;
    this.chunkSize = chunkSize;
    this.reconnectWindowMs = options.reconnectWindowMs ?? RECONNECT_WINDOW_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  async sendText(
    peers: PeerRecord[],
    text: string,
    pins: Record<string, string> = {},
  ): Promise<string[]> {
    if (peers.length === 0) {
      return [];
    }

    const textBytes = Buffer.byteLength(text, 'utf8');
    if (textBytes > MAX_TEXT_BYTES) {
      const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mlandrop-text-'));
      const tempFilePath = path.join(tempDir, `text-${Date.now()}.txt`);
      try {
        await fs.promises.writeFile(tempFilePath, text, 'utf8');
        const items = await collectTransferItems([tempFilePath]);
        this.tempDirs.set(tempDir, { refs: peers.length });
        return this.launchFileTransfers(peers, items, pins, tempDir);
      } catch (err) {
        await fs.promises.rm(tempDir, { recursive: true, force: true });
        throw err;
      }
    }

    const transferIds: string[] = [];
    const summary = text.slice(0, TEXT_PREVIEW_LEN);

    for (const peer of peers) {
      const transferId = crypto.randomUUID();
      const active: ActiveTransfer = {
        transferId,
        peer,
        kind: 'text',
        summary,
        totalSize: textBytes,
        abortController: new AbortController(),
        cancelled: false,
        paused: false,
        verificationCodeEmitted: false,
      };
      this.activeTransfers.set(transferId, active);
      transferIds.push(transferId);

      void this.runTextTransfer(active, text, pins[peer.device_id]);
    }

    return transferIds;
  }

  async sendPaths(
    peers: PeerRecord[],
    inputPaths: string[],
    pins: Record<string, string> = {},
    options?: { bundleZip?: boolean },
  ): Promise<string[]> {
    if (peers.length === 0) {
      return [];
    }

    const items = await collectTransferItems(inputPaths);
    if (items.length === 0) {
      throw new Error('No files found to send');
    }

    if (options?.bundleZip) {
      const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mlandrop-zip-'));
      const baseName =
        inputPaths.length === 1
          ? path.basename(path.resolve(inputPaths[0])).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'mLANDrop-bundle'
          : `mLANDrop-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
      const zipPath = path.join(tempDir, `${baseName}.zip`);
      try {
        const zipResult = await createZipArchive(
          items.map((item) => ({
            absPath: item.absPath,
            archivePath: item.relativePath,
          })),
          zipPath,
        );
        if (zipResult.entryCount === 0) {
          throw new Error('Không có tệp hợp lệ nào để đóng gói .zip.');
        }
        const zipItems = await collectTransferItems([zipPath]);
        this.tempDirs.set(tempDir, { refs: peers.length });
        return this.launchFileTransfers(peers, zipItems, pins, tempDir);
      } catch (err) {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
    }

    return this.launchFileTransfers(peers, items, pins);
  }

  async pingPeer(peer: PeerRecord): Promise<number | null> {
    const startedAt = Date.now();
    try {
      const res = await this.httpsRequest({
        peer,
        method: 'GET',
        path: '/v1/ping',
        timeoutMs: 3_000,
      });
      if (res.statusCode !== 200) {
        return null;
      }
      return Math.max(1, Date.now() - startedAt);
    } catch {
      return null;
    }
  }

  async runSpeedTest(
    peer: PeerRecord,
    sizeBytes = 8 * 1024 * 1024,
    pin?: string,
  ): Promise<SpeedTestResult> {
    const clampedSize = Math.max(256 * 1024, Math.min(32 * 1024 * 1024, Math.floor(sizeBytes)));
    const { nonce, receiverTlsFp, pinSalt } = await this.requestChallenge(peer);
    const headers: Record<string, string> = {
      'content-type': 'application/octet-stream',
      'content-length': String(clampedSize),
      ...this.buildSignedHeaders(
        nonce,
        receiverTlsFp,
        'speedtest',
        'POST /v1/speedtest',
        pin,
        pinSalt,
      ),
    };
    const payload = Buffer.alloc(clampedSize);
    const startedAt = Date.now();
    const res = await this.httpsRequest({
      peer,
      method: 'POST',
      path: '/v1/speedtest',
      headers,
      body: payload,
      timeoutMs: 30_000,
    });
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    if (res.statusCode !== 200) {
      throw new Error(parseErrorCode(res.body) ?? `speedtest_http_${res.statusCode}`);
    }
    const speedMBps = Number(((clampedSize / (1024 * 1024)) / (elapsedMs / 1000)).toFixed(1));
    return {
      peerDeviceId: peer.device_id,
      peerName: peer.display_name,
      bytes: clampedSize,
      elapsedMs,
      speedMBps,
    };
  }

  async resumeSession(transferId: string, pin?: string): Promise<void> {
    const saved = this.store.getInterruptedSession(transferId);
    if (!saved) {
      throw new Error(`Interrupted session not found: ${transferId}`);
    }

    const peer = buildPeerFromSession(saved);
    const updatedItems: LocalFileItem[] = [];
    let modified = false;

    for (const fileSpec of saved.manifest.files) {
      const absPath = saved.local_paths[fileSpec.file_id];
      if (!absPath) {
        throw new Error(`Missing local path for file ${fileSpec.file_id}`);
      }
      const stat = await fs.promises.stat(toWindowsExtendedPath(absPath));
      const currentMtime = Math.floor(stat.mtimeMs);
      if (stat.size !== fileSpec.size || currentMtime !== fileSpec.mtime) {
        modified = true;
      }
      updatedItems.push({
        fileId: fileSpec.file_id,
        absPath,
        relativePath: fileSpec.relative_path,
        size: stat.size,
        mtime: currentMtime,
      });
    }

    const stagedTempDir = this.interruptedTempDirs.get(transferId);
    this.interruptedTempDirs.delete(transferId);

    if (modified) {
      // Source changed on disk: discard stale session and restart cleanly from chunk 0.
      this.store.deleteInterruptedSession(transferId);
      await this.sendCancelBestEffort(peer, transferId, saved.session_token || undefined);

      const freshTransferId = crypto.randomUUID();
      const { manifest, localPaths } = buildManifest(
        freshTransferId,
        this.buildDeviceInfo(),
        updatedItems,
        this.chunkSize,
      );
      const active: ActiveTransfer = {
        transferId: freshTransferId,
        peer,
        kind: 'files',
        summary: summarizeLocalItems(updatedItems),
        totalSize: manifest.total_size,
        abortController: new AbortController(),
        cancelled: false,
        paused: false,
        verificationCodeEmitted: false,
        tempDir: stagedTempDir,
      };
      this.activeTransfers.set(freshTransferId, active);
      await this.runFileTransfer(active, manifest, updatedItems, localPaths, pin);
      return;
    }

    const active: ActiveTransfer = {
      transferId: saved.transfer_id,
      peer,
      kind: 'files',
      summary: summarizeLocalItems(updatedItems),
      totalSize: saved.manifest.total_size,
      abortController: new AbortController(),
      cancelled: false,
        paused: false,
      sessionToken: saved.session_token || undefined,
      verificationCodeEmitted: false,
      tempDir: stagedTempDir,
    };
    this.activeTransfers.set(saved.transfer_id, active);
    await this.runFileTransfer(
      active,
      saved.manifest,
      updatedItems,
      saved.local_paths,
      pin,
    );
  }

  pauseTransfer(transferId: string): boolean {
    const active = this.activeTransfers.get(transferId);
    if (!active || active.kind !== 'files' || active.cancelled) {
      return false;
    }
    const saved = this.store.getInterruptedSession(transferId);
    if (!saved) {
      return false;
    }
    active.paused = true;
    this.store.saveInterruptedSession({ ...saved, paused: true });
    if (active.tempDir) {
      this.interruptedTempDirs.set(transferId, active.tempDir);
    }
    active.abortController.abort();
    this.activeTransfers.delete(transferId);
    const interrupted: ClientInterruptedEvent = {
      transferId,
      peerDeviceId: active.peer.device_id,
      peerName: active.peer.display_name,
      reason: 'paused',
    };
    this.emit('interrupted', interrupted);
    return true;
  }

  async cancelTransfer(transferId: string): Promise<void> {
    const active = this.activeTransfers.get(transferId);
    const saved = this.store.getInterruptedSession(transferId);

    if (active) {
      active.cancelled = true;
      active.abortController.abort();
      this.activeTransfers.delete(transferId);
    }

    const tempDir = active?.tempDir ?? this.interruptedTempDirs.get(transferId);
    this.interruptedTempDirs.delete(transferId);
    if (tempDir) {
      await this.releaseTempDir(tempDir);
    }

    this.store.deleteInterruptedSession(transferId);

    const peer = active?.peer ?? (saved ? buildPeerFromSession(saved) : undefined);
    const sessionToken = active?.sessionToken ?? (saved?.session_token || undefined);

    if (peer) {
      await this.sendCancelBestEffort(peer, transferId, sessionToken);
    }

    if (active || saved) {
      this.store.addHistory({
        id: crypto.randomUUID(),
        transfer_id: transferId,
        direction: 'sent',
        peer_device_id: active?.peer.device_id ?? saved!.peer_device_id,
        peer_name: active?.peer.display_name ?? saved!.peer_name,
        kind: active?.kind ?? 'files',
        summary: active?.summary ?? `${saved!.manifest.files.length} files`,
        total_size: active?.totalSize ?? saved!.manifest.total_size,
        status: 'cancelled',
        created_at: Date.now(),
      });
    }
  }

  destroy(): void {
    for (const active of this.activeTransfers.values()) {
      active.cancelled = true;
      active.abortController.abort();
    }
    this.activeTransfers.clear();
    const dirsToRemove = new Set<string>([
      ...this.interruptedTempDirs.values(),
      ...this.tempDirs.keys(),
    ]);
    for (const transferId of this.interruptedTempDirs.keys()) {
      this.store.deleteInterruptedSession(transferId);
    }
    this.interruptedTempDirs.clear();
    this.tempDirs.clear();
    for (const dir of dirsToRemove) {
      void fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    for (const agent of this.agents.values()) {
      agent.destroy();
    }
    this.agents.clear();
  }

  private launchFileTransfers(
    peers: PeerRecord[],
    items: LocalFileItem[],
    pins: Record<string, string>,
    tempDir?: string,
  ): string[] {
    const transferIds: string[] = [];
    const summary = summarizeLocalItems(items);
    const senderInfo = this.buildDeviceInfo();

    for (const peer of peers) {
      const transferId = crypto.randomUUID();
      const { manifest, localPaths } = buildManifest(
        transferId,
        senderInfo,
        items,
        this.chunkSize,
      );
      const active: ActiveTransfer = {
        transferId,
        peer,
        kind: 'files',
        summary,
        totalSize: manifest.total_size,
        abortController: new AbortController(),
        cancelled: false,
        paused: false,
        verificationCodeEmitted: false,
        tempDir,
      };
      this.activeTransfers.set(transferId, active);
      transferIds.push(transferId);

      void this.runFileTransfer(active, manifest, items, localPaths, pins[peer.device_id]);
    }

    return transferIds;
  }

  private buildDeviceInfo(): DeviceInfo {
    const settings = this.store.getSettings();
    return {
      protocol_version: PROTOCOL_VERSION,
      device_id: this.identity.deviceId,
      display_name: settings.displayName || os.hostname() || 'mLANDrop',
      os: process.platform,
      tcp_port: DEFAULT_PORT,
      pin_required: settings.pinEnabled && Boolean(settings.pinSecretHex),
      ed25519_pubkey: this.identity.ed25519PublicKeyHex,
      tls_cert_fingerprint: this.identity.tlsCertFingerprint,
    };
  }

  private getAgent(peer: PeerRecord): https.Agent {
    const key = `${peer.ip}:${peer.tcp_port}`;
    let agent = this.agents.get(key);
    if (!agent) {
      agent = new https.Agent({
        keepAlive: true,
        minVersion: 'TLSv1.3',
        maxVersion: 'TLSv1.3',
        rejectUnauthorized: false,
        maxSockets: AGENT_MAX_SOCKETS,
      });
      this.agents.set(key, agent);
    }
    return agent;
  }

  private async releaseTempDir(tempDir: string | undefined): Promise<void> {
    if (!tempDir) {
      return;
    }
    const entry = this.tempDirs.get(tempDir);
    if (!entry) {
      return;
    }
    entry.refs -= 1;
    if (entry.refs <= 0) {
      this.tempDirs.delete(tempDir);
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private preserveTempDirForResume(active: ActiveTransfer): void {
    if (active.tempDir) {
      this.interruptedTempDirs.set(active.transferId, active.tempDir);
    }
  }

  private saveInterrupted(
    active: ActiveTransfer,
    manifest: PrepareRequest,
    localPaths: Record<string, string>,
  ): void {
    const session: InterruptedSession = {
      transfer_id: active.transferId,
      peer_device_id: active.peer.device_id,
      peer_name: active.peer.display_name,
      peer_ip: active.peer.ip,
      peer_port: active.peer.tcp_port,
      session_token: active.sessionToken ?? '',
      manifest,
      local_paths: localPaths,
      created_at: Date.now(),
    };
    this.store.saveInterruptedSession(session);
  }

  private emitVerificationCodeOnce(active: ActiveTransfer, receiverTlsFp: string): void {
    if (active.verificationCodeEmitted) {
      return;
    }
    active.verificationCodeEmitted = true;
    const event: VerificationCodeEvent = {
      transferId: active.transferId,
      peerDeviceId: active.peer.device_id,
      code: computeVerificationCode(this.identity.ed25519PublicKeyHex, receiverTlsFp),
    };
    this.emit('verification_code', event);
  }

  private buildSignedHeaders(
    nonce: string,
    receiverTlsFp: string,
    transferId: string,
    methodPath: string,
    pin?: string,
    pinSalt?: string,
  ): Record<string, string> {
    const payload = buildSigningPayload(nonce, receiverTlsFp, transferId, methodPath);
    const headers: Record<string, string> = {
      [AUTH_HEADERS.DEVICE_ID]: this.identity.deviceId,
      [AUTH_HEADERS.PUBKEY]: this.identity.ed25519PublicKeyHex,
      [AUTH_HEADERS.NONCE]: nonce,
      [AUTH_HEADERS.SIGNATURE]: this.identity.sign(payload),
    };
    if (pin !== undefined && pin.length > 0) {
      headers[AUTH_HEADERS.PIN_PROOF] = computePinProof(
        pin,
        nonce,
        receiverTlsFp,
        pinSalt,
      );
    }
    return headers;
  }

  private httpsRequest(params: {
    peer: PeerRecord;
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: Buffer;
    signal?: AbortSignal;
    timeoutMs: number;
  }): Promise<HttpResponse> {
    const { peer, method, path: reqPath, body, signal, timeoutMs } = params;
    if (signal?.aborted) {
      return Promise.reject(new AbortedTransferError());
    }

    const headers: Record<string, string> = { ...(params.headers ?? {}) };
    if (body !== undefined && headers['content-length'] === undefined) {
      headers['content-length'] = String(body.length);
    }

    const agent = this.getAgent(peer);

    return new Promise<HttpResponse>((resolve, reject) => {
      let settled = false;
      let peerTlsFp = '';
      let activeTlsSocket: tls.TLSSocket | undefined;

      const onSecureConnect = (): void => {
        if (!activeTlsSocket) {
          return;
        }
        try {
          peerTlsFp = extractPeerCertFingerprint(activeTlsSocket);
        } catch {
          // Will re-check on response arrival.
        }
      };

      const cleanupListeners = (): void => {
        signal?.removeEventListener('abort', onAbort);
        activeTlsSocket?.off('secureConnect', onSecureConnect);
      };

      const fail = (err: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanupListeners();
        reject(err);
      };

      const onAbort = (): void => {
        req.destroy();
        fail(new AbortedTransferError());
      };

      const req: http.ClientRequest = https.request(
        {
          host: peer.ip,
          port: peer.tcp_port,
          method,
          path: reqPath,
          headers,
          agent,
          minVersion: 'TLSv1.3',
          maxVersion: 'TLSv1.3',
          rejectUnauthorized: false,
        },
        (res) => {
          const tlsSocket = res.socket as tls.TLSSocket | null;
          if (!peerTlsFp && tlsSocket) {
            try {
              peerTlsFp = extractPeerCertFingerprint(tlsSocket);
            } catch (err) {
              req.destroy();
              fail(
                new TransientNetworkError(
                  err instanceof Error ? err.message : 'missing_peer_certificate',
                ),
              );
              return;
            }
          }

          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
          });
          res.on('end', () => {
            if (settled) {
              return;
            }
            settled = true;
            cleanupListeners();
            resolve({
              statusCode: res.statusCode ?? 0,
              body: Buffer.concat(chunks),
              peerTlsFp,
            });
          });
          res.on('aborted', () => {
            fail(new TransientNetworkError('response_aborted'));
          });
          res.on('error', (err) => {
            fail(new TransientNetworkError(err.message));
          });
        },
      );

      req.setTimeout(timeoutMs, () => {
        req.destroy();
        fail(new TransientNetworkError('request_timeout'));
      });

      req.on('socket', (socket) => {
        const tlsSocket = socket as tls.TLSSocket;
        activeTlsSocket = tlsSocket;
        try {
          peerTlsFp = extractPeerCertFingerprint(tlsSocket);
        } catch {
          tlsSocket.once('secureConnect', onSecureConnect);
        }
      });

      req.on('error', (err) => {
        if (signal?.aborted) {
          fail(new AbortedTransferError());
          return;
        }
        fail(new TransientNetworkError(err.message));
      });

      signal?.addEventListener('abort', onAbort, { once: true });

      if (body !== undefined) {
        req.write(body);
      }
      req.end();
    });
  }

  private async requestChallenge(
    peer: PeerRecord,
    signal?: AbortSignal,
  ): Promise<{ nonce: string; receiverTlsFp: string; pinSalt?: string }> {
    const res = await this.httpsRequest({
      peer,
      method: 'POST',
      path: '/v1/auth/challenge',
      headers: { 'content-length': '0' },
      signal,
      timeoutMs: this.requestTimeoutMs,
    });

    if (res.statusCode !== 200) {
      throw new TransientNetworkError(
        parseErrorCode(res.body) ?? `challenge_failed_${res.statusCode}`,
      );
    }

    let parsed: AuthChallengeResponse;
    try {
      parsed = JSON.parse(res.body.toString('utf8')) as AuthChallengeResponse;
    } catch {
      throw new TransientNetworkError('invalid_challenge_json');
    }

    if (
      typeof parsed.nonce !== 'string' ||
      parsed.nonce.length === 0 ||
      typeof parsed.receiver_tls_fp !== 'string' ||
      parsed.receiver_tls_fp.length === 0
    ) {
      throw new TransientNetworkError('invalid_challenge_response');
    }

    if (parsed.receiver_tls_fp.toLowerCase() !== res.peerTlsFp.toLowerCase()) {
      throw new RejectedError('tls_fingerprint_mismatch', 'failed');
    }

    return {
      nonce: parsed.nonce,
      receiverTlsFp: res.peerTlsFp,
      pinSalt: typeof parsed.pin_salt === 'string' ? parsed.pin_salt : undefined,
    };
  }

  private async runTextTransfer(
    active: ActiveTransfer,
    text: string,
    pin?: string,
  ): Promise<void> {
    const { peer, transferId, abortController } = active;
    const signal = abortController.signal;
    const bodyBuf = Buffer.from(
      JSON.stringify({
        transfer_id: transferId,
        sender: this.buildDeviceInfo(),
        text,
        created_at: Date.now(),
      } satisfies TextTransferRequest),
      'utf8',
    );

    try {
      const { nonce, receiverTlsFp, pinSalt } = await this.requestChallenge(peer, signal);
      this.emitVerificationCodeOnce(active, receiverTlsFp);

      const authHeaders = this.buildSignedHeaders(
        nonce,
        receiverTlsFp,
        transferId,
        'POST /v1/text',
        pin,
        pinSalt,
      );

      const res = await this.httpsRequest({
        peer,
        method: 'POST',
        path: '/v1/text',
        headers: {
          ...authHeaders,
          'content-type': 'application/json; charset=utf-8',
        },
        body: bodyBuf,
        signal,
        timeoutMs: Math.max(this.requestTimeoutMs, DEFAULT_APPROVAL_TIMEOUT_MS),
      });

      if (active.cancelled || signal.aborted) {
        return;
      }

      if (res.statusCode === 200) {
        this.activeTransfers.delete(transferId);
        this.store.addHistory({
          id: crypto.randomUUID(),
          transfer_id: transferId,
          direction: 'sent',
          peer_device_id: peer.device_id,
          peer_name: peer.display_name,
          kind: 'text',
          summary: active.summary,
          text_content: text,
          total_size: active.totalSize,
          status: 'completed',
          created_at: Date.now(),
        });
        const completed: ClientCompletedEvent = {
          transferId,
          peerDeviceId: peer.device_id,
          peerName: peer.display_name,
          kind: 'text',
        };
        this.emit('completed', completed);
        return;
      }

      this.handleAuthOrRejectResponse(res.statusCode, res.body);
    } catch (err) {
      if (active.cancelled || signal.aborted || err instanceof AbortedTransferError) {
        return;
      }
      this.activeTransfers.delete(transferId);
      if (err instanceof PinRequiredError) {
        const event: PinRequiredEvent = {
          transferId,
          peerDeviceId: peer.device_id,
          reason: err.reason,
        };
        this.emit('pin_required', event);
        return;
      }
      if (err instanceof RejectedError) {
        this.recordAndEmitRejected(active, err.reason, err.historyStatus);
        return;
      }
      const event: ClientInterruptedEvent = {
        transferId,
        peerDeviceId: peer.device_id,
        peerName: peer.display_name,
        reason: err instanceof Error ? err.message : 'network_error',
      };
      this.emit('interrupted', event);
    }
  }

  private handleAuthOrRejectResponse(statusCode: number, body: Buffer): never {
    const errorCode = parseErrorCode(body) ?? `http_${statusCode}`;
    if (statusCode === 401 && (errorCode === 'pin_required' || errorCode === 'invalid_pin')) {
      throw new PinRequiredError(errorCode);
    }
    if (statusCode === 403) {
      throw new RejectedError(errorCode, 'rejected');
    }
    if (statusCode >= 500 && statusCode !== 507) {
      throw new TransientNetworkError(errorCode);
    }
    throw new RejectedError(errorCode, 'failed');
  }

  private recordAndEmitRejected(
    active: ActiveTransfer,
    reason: string,
    historyStatus: 'rejected' | 'failed',
  ): void {
    this.store.addHistory({
      id: crypto.randomUUID(),
      transfer_id: active.transferId,
      direction: 'sent',
      peer_device_id: active.peer.device_id,
      peer_name: active.peer.display_name,
      kind: active.kind,
      summary: active.summary,
      total_size: active.totalSize,
      status: historyStatus,
      created_at: Date.now(),
    });
    const event: ClientRejectedEvent = {
      transferId: active.transferId,
      peerDeviceId: active.peer.device_id,
      peerName: active.peer.display_name,
      reason,
    };
    this.emit('rejected', event);
  }

  private async runPrepare(
    active: ActiveTransfer,
    manifest: PrepareRequest,
    pin?: string,
  ): Promise<PrepareResponse> {
    const signal = active.abortController.signal;
    const { nonce, receiverTlsFp, pinSalt } = await this.requestChallenge(active.peer, signal);
    this.emitVerificationCodeOnce(active, receiverTlsFp);

    const headers = this.buildSignedHeaders(
      nonce,
      receiverTlsFp,
      active.transferId,
      'POST /v1/transfers/prepare',
      pin,
      pinSalt,
    );
    headers['content-type'] = 'application/json; charset=utf-8';
    if (active.sessionToken) {
      headers[SESSION_TOKEN_HEADER] = active.sessionToken;
    }

    const res = await this.httpsRequest({
      peer: active.peer,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers,
      body: Buffer.from(JSON.stringify(manifest), 'utf8'),
      signal,
      timeoutMs: Math.max(this.requestTimeoutMs, DEFAULT_APPROVAL_TIMEOUT_MS),
    });

    if (res.statusCode !== 200) {
      this.handleAuthOrRejectResponse(res.statusCode, res.body);
    }

    let parsed: PrepareResponse;
    try {
      parsed = JSON.parse(res.body.toString('utf8')) as PrepareResponse;
    } catch {
      throw new TransientNetworkError('invalid_prepare_response');
    }

    if (parsed.status !== 'accepted' || !parsed.session_token) {
      throw new RejectedError(parsed.reason ?? 'rejected', 'rejected');
    }

    return parsed;
  }

  private async runFileTransfer(
    active: ActiveTransfer,
    manifest: PrepareRequest,
    items: LocalFileItem[],
    localPaths: Record<string, string>,
    pin?: string,
  ): Promise<void> {
    const { peer, transferId, abortController } = active;
    const signal = abortController.signal;
    const chunkSize = manifest.chunk_size;
    let failureStartMs: number | undefined;
    let attempt = 0;

    while (true) {
      if (active.cancelled || signal.aborted) {
        return;
      }

      try {
        const prepareResp = await this.runPrepare(active, manifest, pin);
        if (active.cancelled || signal.aborted) {
          return;
        }

        active.sessionToken = prepareResp.session_token!;
        this.saveInterrupted(active, manifest, localPaths);

        const resumeChunks = prepareResp.resume_chunks ?? {};
        let bytesSent = 0;
        for (const item of items) {
          const nextChunk = resumeChunks[item.fileId] ?? 0;
          bytesSent += Math.min(nextChunk * chunkSize, item.size);
        }
        const sessionStartBytes = bytesSent;
        const sessionStartTime = Date.now();

        if (manifest.total_size === 0) {
          const progress: ClientProgressEvent = {
            transferId,
            peerDeviceId: peer.device_id,
            peerName: peer.display_name,
            fileId: items[0].fileId,
            fileName: path.posix.basename(items[0].relativePath),
            bytesSent: 0,
            totalBytes: 0,
            speedBps: 0,
            etaSecs: 0,
          };
          this.emit('progress', progress);
        } else {
          for (const item of items) {
            if (active.cancelled || signal.aborted) {
              return;
            }
            const totalChunks = Math.ceil(item.size / chunkSize);
            const startChunk = resumeChunks[item.fileId] ?? 0;
            if (item.size === 0 || startChunk >= totalChunks) {
              continue;
            }

            bytesSent = await this.streamFileChunks(
              active,
              item,
              chunkSize,
              startChunk,
              totalChunks,
              bytesSent,
              manifest.total_size,
              sessionStartBytes,
              sessionStartTime,
              () => {
                failureStartMs = undefined;
                attempt = 0;
              },
            );
          }
        }

        if (active.cancelled || signal.aborted) {
          return;
        }

        this.activeTransfers.delete(transferId);
        this.store.deleteInterruptedSession(transferId);
        await this.releaseTempDir(active.tempDir);

        this.store.addHistory({
          id: crypto.randomUUID(),
          transfer_id: transferId,
          direction: 'sent',
          peer_device_id: peer.device_id,
          peer_name: peer.display_name,
          kind: 'files',
          summary: active.summary,
          total_size: manifest.total_size,
          status: 'completed',
          created_at: Date.now(),
        });
        const completed: ClientCompletedEvent = {
          transferId,
          peerDeviceId: peer.device_id,
          peerName: peer.display_name,
          kind: 'files',
        };
        this.emit('completed', completed);
        return;
      } catch (err) {
        if (active.cancelled || signal.aborted || err instanceof AbortedTransferError) {
          return;
        }

        if (err instanceof PinRequiredError) {
          this.activeTransfers.delete(transferId);
          if (active.sessionToken) {
            this.saveInterrupted(active, manifest, localPaths);
            this.preserveTempDirForResume(active);
          } else {
            await this.releaseTempDir(active.tempDir);
          }
          const event: PinRequiredEvent = {
            transferId,
            peerDeviceId: peer.device_id,
            reason: err.reason,
          };
          this.emit('pin_required', event);
          return;
        }

        if (err instanceof RejectedError) {
          this.activeTransfers.delete(transferId);
          this.store.deleteInterruptedSession(transferId);
          await this.releaseTempDir(active.tempDir);
          this.recordAndEmitRejected(active, err.reason, err.historyStatus);
          return;
        }

        if (err instanceof TransientNetworkError || err instanceof ResyncRequiredError) {
          const now = Date.now();
          if (failureStartMs === undefined) {
            failureStartMs = now;
          }
          const remainingMs = failureStartMs + this.reconnectWindowMs - now;
          if (remainingMs <= 0) {
            this.activeTransfers.delete(transferId);
            this.saveInterrupted(active, manifest, localPaths);
            this.preserveTempDirForResume(active);
            const event: ClientInterruptedEvent = {
              transferId,
              peerDeviceId: peer.device_id,
              peerName: peer.display_name,
              reason: err.message,
            };
            this.emit('interrupted', event);
            return;
          }

          const delay = Math.min(
            this.retryDelayMs * 2 ** attempt,
            MAX_RETRY_DELAY_MS,
            remainingMs,
          );
          attempt += 1;
          try {
            await sleepAbortable(delay, signal);
          } catch {
            return;
          }
          continue;
        }

        this.activeTransfers.delete(transferId);
        this.saveInterrupted(active, manifest, localPaths);
        this.preserveTempDirForResume(active);
        const event: ClientInterruptedEvent = {
          transferId,
          peerDeviceId: peer.device_id,
          peerName: peer.display_name,
          reason: err instanceof Error ? err.message : 'transfer_failed',
        };
        this.emit('interrupted', event);
        return;
      }
    }
  }

  private async streamFileChunks(
    active: ActiveTransfer,
    item: LocalFileItem,
    chunkSize: number,
    startChunk: number,
    totalChunks: number,
    initialBytesSent: number,
    totalBytes: number,
    sessionStartBytes: number,
    sessionStartTime: number,
    onChunkAck: () => void,
  ): Promise<number> {
    const signal = active.abortController.signal;
    const fileName = path.posix.basename(item.relativePath);
    const buffer = Buffer.allocUnsafe(Math.min(chunkSize, item.size));
    const handle = await fs.promises.open(toWindowsExtendedPath(item.absPath), 'r');
    let bytesSent = initialBytesSent;

    try {
      for (let chunkIndex = startChunk; chunkIndex < totalChunks; chunkIndex += 1) {
        if (active.cancelled || active.paused || signal.aborted) {
          throw new AbortedTransferError();
        }
        const chunkStartedAt = Date.now();

        const offset = chunkIndex * chunkSize;
        const expectedLen = Math.min(chunkSize, item.size - offset);
        let totalRead = 0;

        while (totalRead < expectedLen) {
          const { bytesRead } = await handle.read(
            buffer,
            totalRead,
            expectedLen - totalRead,
            offset + totalRead,
          );
          if (bytesRead === 0) {
            throw new Error('source_file_modified');
          }
          totalRead += bytesRead;
        }

        const chunkSlice = buffer.subarray(0, expectedLen);
        const chunkSha256 = crypto.createHash('sha256').update(chunkSlice).digest('hex');
        const chunkPath = `/v1/transfers/${encodeURIComponent(active.transferId)}/files/${encodeURIComponent(item.fileId)}/chunks/${chunkIndex}`;

        const res = await this.httpsRequest({
          peer: active.peer,
          method: 'PUT',
          path: chunkPath,
          headers: {
            authorization: `Bearer ${active.sessionToken}`,
            [CHUNK_SHA256_HEADER]: chunkSha256,
            'content-type': 'application/octet-stream',
            'content-length': String(chunkSlice.length),
          },
          body: chunkSlice,
          signal,
          timeoutMs: this.requestTimeoutMs,
        });

        if (active.cancelled || signal.aborted) {
          throw new AbortedTransferError();
        }

        if (res.statusCode === 200) {
          onChunkAck();
          bytesSent += chunkSlice.length;
          const maxSpeedMbps = this.store.getSettings().maxSpeedMbps ?? 0;
          if (maxSpeedMbps > 0) {
            const targetMs = (chunkSlice.length / (maxSpeedMbps * 1024 * 1024)) * 1000;
            const elapsedMs = Date.now() - chunkStartedAt;
            if (targetMs > elapsedMs) {
              await sleepAbortable(targetMs - elapsedMs, signal);
            }
          }
          const elapsedSec = Math.max((Date.now() - sessionStartTime) / 1000, 0.001);
          const speedBps = Math.round((bytesSent - sessionStartBytes) / elapsedSec);
          const etaSecs =
            speedBps > 0 ? Math.max(0, Math.ceil((totalBytes - bytesSent) / speedBps)) : 0;

          const progress: ClientProgressEvent = {
            transferId: active.transferId,
            peerDeviceId: active.peer.device_id,
            peerName: active.peer.display_name,
            fileId: item.fileId,
            fileName,
            bytesSent,
            totalBytes,
            speedBps,
            etaSecs,
          };
          this.emit('progress', progress);
          continue;
        }

        const errorCode = parseErrorCode(res.body) ?? `http_${res.statusCode}`;
        if (res.statusCode === 409 && errorCode === 'file_already_finalized') {
          bytesSent += item.size - offset;
          break;
        }
        if (res.statusCode === 409 && errorCode === 'unexpected_chunk_index') {
          throw new ResyncRequiredError(errorCode);
        }
        if (res.statusCode === 409 && errorCode === 'transfer_cancelled') {
          throw new RejectedError(errorCode, 'failed');
        }
        if (res.statusCode === 422 || (res.statusCode >= 500 && res.statusCode !== 507)) {
          throw new TransientNetworkError(errorCode);
        }
        throw new RejectedError(errorCode, 'failed');
      }
    } finally {
      await handle.close();
    }

    return bytesSent;
  }

  private async sendCancelBestEffort(
    peer: PeerRecord,
    transferId: string,
    sessionToken?: string,
  ): Promise<void> {
    const cancelPath = `/v1/transfers/${encodeURIComponent(transferId)}/cancel`;
    const body = Buffer.from(
      JSON.stringify({ transfer_id: transferId, reason: 'cancelled_by_sender' }),
      'utf8',
    );
    try {
      let headers: Record<string, string> = {
        'content-type': 'application/json; charset=utf-8',
      };
      if (sessionToken) {
        headers.authorization = `Bearer ${sessionToken}`;
      } else {
        const { nonce, receiverTlsFp } = await this.requestChallenge(peer);
        headers = {
          ...headers,
          ...this.buildSignedHeaders(nonce, receiverTlsFp, transferId, `POST ${cancelPath}`),
        };
      }
      await this.httpsRequest({
        peer,
        method: 'POST',
        path: cancelPath,
        headers,
        body,
        timeoutMs: Math.min(this.requestTimeoutMs, 5_000),
      });
    } catch {
      // Best-effort remote cleanup; ignore offline/already-finished peers.
    }
  }
}
