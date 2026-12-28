import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  AUTH_HEADERS,
  CHUNK_SIZE_BYTES,
  DEFAULT_PORT,
  MAX_TEXT_BYTES,
  NONCE_TTL_MS,
  PROTOCOL_VERSION,
  RESUME_TTL_MS,
  TEXT_PREVIEW_LEN,
  type AppSettings,
  type AuthChallengeResponse,
  type CancelRequest,
  type DeviceInfo,
  type FileManifestItem,
  type IncomingPrompt,
  type PrepareRequest,
  type PrepareResponse,
  type PromptDecision,
  type TextTransferRequest,
  type TransferKind,
} from '../../shared/protocol';
import {
  NonceStore,
  buildSigningPayload,
  computeVerificationCode,
  verifyPinProof,
  verifySenderSignature,
} from '../security/auth';
import type { DeviceIdentity } from '../security/identity';
import { buildTlsServerOptions } from '../security/tls';
import type { AppStore, TrustCheckResult } from '../storage/db';
import {
  ChunkIntegrityError,
  ChunkPartWriter,
  InsufficientDiskSpaceError,
  PathSanitizationError,
  checkDiskSpace,
  cleanupEmptyTransferDir,
  deleteTransferParts,
  readResumeChunkIndex,
  sanitizeRelativePath,
} from '../storage/files';

const DEFAULT_BIND_HOST = '0.0.0.0';
const DEFAULT_MAX_PORT_ATTEMPTS = 20;
const DEFAULT_PROMPT_TIMEOUT_MS = 120_000;
const MAX_ACTIVE_NONCES = 1_000;
const MAX_TEXT_BODY_BYTES = MAX_TEXT_BYTES + 64 * 1024;
const MAX_PREPARE_BODY_BYTES = 2 * 1024 * 1024;
const MAX_CANCEL_BODY_BYTES = 16 * 1024;
const MAX_SPEEDTEST_BYTES = 32 * 1024 * 1024;

const SESSION_TOKEN_HEADER = 'x-mlandrop-session-token';
const CHUNK_SHA256_HEADER = 'x-chunk-sha256';
const CHUNK_INDEX_RE = /^\d+$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const CHUNK_ROUTE_RE = /^\/v1\/transfers\/([^/]+)\/files\/([^/]+)\/chunks\/([^/]+)$/;
const CANCEL_ROUTE_RE = /^\/v1\/transfers\/([^/]+)\/cancel$/;

const REJECT_DECISION: PromptDecision = {
  accepted: false,
  trust_sender: false,
  copy_text: false,
};

export interface TransferServerOptions {
  bindHost?: string;
  preferredPort?: number;
  maxPortAttempts?: number;
  promptTimeoutMs?: number;
}

export interface KeyMismatchEvent {
  deviceId: string;
  displayName: string;
  ip: string;
}

export interface TransferProgressEvent {
  transferId: string;
  fileId: string;
  fileName: string;
  peerName: string;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
}

function resolveTransferDownloadDir(
  baseDir: string,
  settings: AppSettings,
  senderDisplayName: string,
): string {
  const mode = settings.folderOrganization ?? 'flat';
  if (mode === 'by_date') {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return path.join(baseDir, `${yyyy}-${mm}-${dd}`);
  }
  if (mode === 'by_sender') {
    const cleaned = senderDisplayName
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/[. ]+$/g, '')
      .trim()
      .slice(0, 64)
      .replace(/[. ]+$/g, '')
      .trim();
    try {
      const safe = cleaned ? sanitizeRelativePath(cleaned) : 'Thiet-bi-LAN';
      return path.join(baseDir, safe);
    } catch {
      return path.join(baseDir, 'Thiet-bi-LAN');
    }
  }
  return baseDir;
}

export interface TransferCompletedEvent {
  transferId: string;
  kind: TransferKind;
  savedPaths?: string[];
  text?: string;
  copyText: boolean;
  sender: DeviceInfo;
}

export interface TransferCancelledEvent {
  transferId: string;
  reason?: string;
}

interface PendingPrompt {
  senderDeviceId: string;
  timer: NodeJS.Timeout;
  resolve: (decision: PromptDecision) => void;
}

interface SessionFileState {
  spec: FileManifestItem;
  sanitizedPath: string;
  writer?: ChunkPartWriter;
  writing: boolean;
  finalized: boolean;
  savedPath?: string;
}

interface ActiveTransferSession {
  transferId: string;
  sessionToken: string;
  sender: DeviceInfo;
  downloadDir: string;
  destDir: string;
  totalSize: number;
  chunkSize: number;
  createdAt: number;
  startedAt: number;
  bytesTransferred: number;
  cancelled: boolean;
  completing: boolean;
  activeWrites: Set<Promise<void>>;
  files: Map<string, SessionFileState>;
  fileOrder: string[];
}

interface AuthResult {
  deviceId: string;
  pubkey: string;
  nonce: string;
  trust: Extract<TrustCheckResult, { status: 'trusted' | 'untrusted' }>;
  remoteIp: string;
}

interface ValidatedFileEntry {
  spec: FileManifestItem;
  sanitizedPath: string;
}

class HttpError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly extra?: Record<string, unknown>;
  readonly closeConnection: boolean;

  constructor(
    statusCode: number,
    errorCode: string,
    options?: { extra?: Record<string, unknown>; closeConnection?: boolean },
  ) {
    super(errorCode);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.extra = options?.extra;
    this.closeConnection = options?.closeConnection ?? false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isSafeIdSegment(value: unknown): value is string {
  if (!isNonEmptyString(value) || value.includes('/') || value.includes('\\')) {
    return false;
  }
  try {
    return sanitizeRelativePath(value) === value;
  } catch {
    return false;
  }
}

function isValidDeviceInfo(value: unknown): value is DeviceInfo {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    value.protocol_version === PROTOCOL_VERSION &&
    isNonEmptyString(value.device_id) &&
    isNonEmptyString(value.display_name) &&
    isNonEmptyString(value.os) &&
    typeof value.tcp_port === 'number' &&
    Number.isInteger(value.tcp_port) &&
    value.tcp_port >= 1 &&
    value.tcp_port <= 65535 &&
    typeof value.pin_required === 'boolean' &&
    isNonEmptyString(value.ed25519_pubkey) &&
    isNonEmptyString(value.tls_cert_fingerprint)
  );
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function readSingleHeader(req: http.IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name];
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractBearerToken(req: http.IncomingMessage): string | undefined {
  const header = readSingleHeader(req, 'authorization');
  if (!header) {
    return undefined;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : undefined;
}

function normalizeRemoteIp(remoteAddress: string | undefined): string {
  if (!remoteAddress) {
    return '';
  }
  return remoteAddress.startsWith('::ffff:') ? remoteAddress.slice(7) : remoteAddress;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, 'invalid_url_encoding');
  }
}

function readBodyWithLimit(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = req.headers['content-length'];
  if (typeof contentLengthHeader === 'string' && contentLengthHeader.trim().length > 0) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return Promise.reject(
        new HttpError(413, 'payload_too_large', { closeConnection: true }),
      );
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) {
        return;
      }
      total += chunk.length;
      if (total > maxBytes) {
        fail(new HttpError(413, 'payload_too_large', { closeConnection: true }));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      fail(err);
    });
  });
}

function parseJsonObject(buf: Buffer): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
  if (!isPlainObject(parsed)) {
    throw new HttpError(400, 'invalid_json');
  }
  return parsed;
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
  closeConnection = false,
): void {
  if (res.headersSent) {
    return;
  }
  const body = JSON.stringify(payload);
  const headers: http.OutgoingHttpHeaders = {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body, 'utf8'),
  };
  if (closeConnection) {
    headers.connection = 'close';
  }
  res.writeHead(statusCode, headers);
  if (closeConnection) {
    res.end(body, () => {
      req.destroy();
    });
  } else {
    res.end(body);
  }
}

function validateFileManifest(rawFiles: unknown, declaredTotalSize: unknown): {
  entries: ValidatedFileEntry[];
  totalSize: number;
} {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw new HttpError(400, 'invalid_file_manifest');
  }
  if (
    typeof declaredTotalSize !== 'number' ||
    !Number.isSafeInteger(declaredTotalSize) ||
    declaredTotalSize < 0
  ) {
    throw new HttpError(400, 'invalid_total_size');
  }

  const seenIds = new Set<string>();
  const entries: ValidatedFileEntry[] = [];
  let sumSize = 0;

  for (const item of rawFiles) {
    if (!isPlainObject(item)) {
      throw new HttpError(400, 'invalid_file_manifest');
    }
    if (!isSafeIdSegment(item.file_id)) {
      throw new HttpError(400, 'invalid_path');
    }
    if (seenIds.has(item.file_id)) {
      throw new HttpError(400, 'duplicate_file_id');
    }
    if (
      typeof item.relative_path !== 'string' ||
      typeof item.size !== 'number' ||
      !Number.isSafeInteger(item.size) ||
      item.size < 0 ||
      typeof item.mtime !== 'number' ||
      !Number.isFinite(item.mtime)
    ) {
      throw new HttpError(400, 'invalid_file_manifest');
    }

    let sanitizedPath: string;
    try {
      sanitizedPath = sanitizeRelativePath(item.relative_path);
    } catch (err) {
      if (err instanceof PathSanitizationError) {
        throw new HttpError(400, 'invalid_path');
      }
      throw err;
    }

    seenIds.add(item.file_id);
    sumSize += item.size;
    if (!Number.isSafeInteger(sumSize)) {
      throw new HttpError(400, 'invalid_total_size');
    }

    entries.push({
      spec: {
        file_id: item.file_id,
        relative_path: item.relative_path,
        size: item.size,
        mtime: item.mtime,
      },
      sanitizedPath,
    });
  }

  if (sumSize !== declaredTotalSize) {
    throw new HttpError(400, 'invalid_total_size');
  }

  return { entries, totalSize: sumSize };
}

function manifestsMatch(
  session: ActiveTransferSession,
  chunkSize: number,
  totalSize: number,
  entries: ValidatedFileEntry[],
): boolean {
  if (
    session.chunkSize !== chunkSize ||
    session.totalSize !== totalSize ||
    session.fileOrder.length !== entries.length
  ) {
    return false;
  }

  for (let i = 0; i < entries.length; i += 1) {
    const incoming = entries[i];
    const existing = session.files.get(incoming.spec.file_id);
    if (
      !existing ||
      existing.sanitizedPath !== incoming.sanitizedPath ||
      existing.spec.size !== incoming.spec.size ||
      existing.spec.mtime !== incoming.spec.mtime
    ) {
      return false;
    }
  }
  return true;
}

function summarizeFiles(savedPaths: string[]): string {
  if (savedPaths.length === 1) {
    return path.basename(savedPaths[0]);
  }
  return `${savedPaths.length} files`;
}

/**
 * TLS 1.3 HTTPS receiver server enforcing mLANDrop's 4-step Ed25519 + PIN +
 * user-approval authorization pipeline and chunked atomic file ingestion.
 */
export class TransferServer extends EventEmitter {
  private readonly identity: DeviceIdentity;
  private readonly store: AppStore;
  private readonly bindHost: string;
  private readonly preferredPort: number;
  private readonly maxPortAttempts: number;
  private readonly promptTimeoutMs: number;
  private readonly nonceStore = new NonceStore(NONCE_TTL_MS);
  private readonly activeNonces = new Map<string, number>();
  private readonly pendingPrompts = new Map<string, PendingPrompt>();
  private readonly sessions = new Map<string, ActiveTransferSession>();
  private activeSpeedTests = 0;
  private server?: https.Server;
  private _boundPort = 0;

  constructor(
    identity: DeviceIdentity,
    store: AppStore,
    options: TransferServerOptions = {},
  ) {
    super();
    this.identity = identity;
    this.store = store;
    this.bindHost = options.bindHost ?? DEFAULT_BIND_HOST;
    this.preferredPort = options.preferredPort ?? DEFAULT_PORT;
    this.maxPortAttempts = options.maxPortAttempts ?? DEFAULT_MAX_PORT_ATTEMPTS;
    this.promptTimeoutMs = options.promptTimeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS;
  }

  get boundPort(): number {
    return this._boundPort;
  }

  async start(): Promise<number> {
    if (this.server) {
      return this._boundPort;
    }

    const tlsOptions = buildTlsServerOptions(this.identity);
    const server = https.createServer(tlsOptions, (req, res) => {
      void this.handleRequest(req, res);
    });
    server.on('tlsClientError', () => {
      // Ignore malformed/aborted TLS handshakes without crashing the process.
    });

    const attempts = this.preferredPort === 0 ? 1 : this.maxPortAttempts + 1;
    let lastError: NodeJS.ErrnoException | undefined;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const candidatePort = this.preferredPort === 0 ? 0 : this.preferredPort + attempt;
      try {
        const boundPort = await this.listenOnPort(server, candidatePort);
        this.server = server;
        this._boundPort = boundPort;
        return boundPort;
      } catch (err) {
        const errno = err as NodeJS.ErrnoException;
        if (errno.code === 'EADDRINUSE' && attempt < attempts - 1) {
          lastError = errno;
          continue;
        }
        throw err;
      }
    }

    throw lastError ?? new Error('Failed to bind HTTPS transfer server');
  }

  respondPrompt(transferId: string, decision: PromptDecision): boolean {
    const pending = this.pendingPrompts.get(transferId);
    if (!pending) {
      return false;
    }
    this.pendingPrompts.delete(transferId);
    clearTimeout(pending.timer);
    pending.resolve({
      accepted: Boolean(decision.accepted),
      trust_sender: Boolean(decision.trust_sender),
      copy_text: Boolean(decision.copy_text),
    });
    return true;
  }

  async cancelTransfer(transferId: string, reason?: string): Promise<void> {
    const pending = this.pendingPrompts.get(transferId);
    if (pending) {
      this.pendingPrompts.delete(transferId);
      clearTimeout(pending.timer);
      pending.resolve(REJECT_DECISION);
    }

    const session = this.sessions.get(transferId);
    let downloadDir = this.store.getSettings().downloadDir;
    if (session) {
      session.cancelled = true;
      downloadDir = session.downloadDir;
      this.sessions.delete(transferId);
      if (session.activeWrites.size > 0) {
        await Promise.allSettled(Array.from(session.activeWrites));
      }
    }

    try {
      await deleteTransferParts(downloadDir, transferId);
    } catch (err) {
      if (!(err instanceof PathSanitizationError)) {
        throw err;
      }
    }

    const event: TransferCancelledEvent = { transferId, reason };
    this.emit('transfer_cancelled', event);
  }

  async stop(): Promise<void> {
    for (const [transferId, pending] of this.pendingPrompts) {
      this.pendingPrompts.delete(transferId);
      clearTimeout(pending.timer);
      pending.resolve(REJECT_DECISION);
    }

    const activeSessions = Array.from(this.sessions.values());
    this.sessions.clear();
    for (const session of activeSessions) {
      session.cancelled = true;
    }
    const writePromises = activeSessions.flatMap((session) =>
      Array.from(session.activeWrites),
    );
    if (writePromises.length > 0) {
      await Promise.allSettled(writePromises);
    }

    this.activeNonces.clear();

    const server = this.server;
    this.server = undefined;
    this._boundPort = 0;

    if (!server) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
      server.closeAllConnections?.();
    });
  }

  private listenOnPort(server: https.Server, port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const onError = (err: Error): void => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = (): void => {
        server.off('error', onError);
        const address = server.address();
        if (!address || typeof address === 'string') {
          reject(new Error('Failed to determine bound port'));
          return;
        }
        resolve(address.port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, this.bindHost);
    });
  }

  private pruneActiveNonces(nowMs: number): void {
    for (const [nonce, expiresAt] of this.activeNonces) {
      if (expiresAt <= nowMs) {
        this.activeNonces.delete(nonce);
      }
    }
  }

  private consumeNonce(nonce: string): boolean {
    this.activeNonces.delete(nonce);
    return this.nonceStore.consume(nonce);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const method = req.method ?? '';
      const rawUrl = req.url ?? '/';
      const pathname = new URL(rawUrl, 'https://localhost').pathname;

      if (method === 'GET' && pathname === '/v1/info') {
        this.handleGetInfo(req, res);
        return;
      }

      if (method === 'GET' && pathname === '/v1/ping') {
        sendJson(req, res, 200, { ts: Date.now() });
        return;
      }

      if (method === 'POST' && pathname === '/v1/speedtest') {
        await this.handleSpeedTest(req, res, pathname);
        return;
      }

      if (method === 'POST' && pathname === '/v1/auth/challenge') {
        this.handleAuthChallenge(req, res);
        return;
      }

      if (method === 'POST' && pathname === '/v1/text') {
        await this.handlePostText(req, res, pathname);
        return;
      }

      if (method === 'POST' && pathname === '/v1/transfers/prepare') {
        await this.handlePrepare(req, res, pathname);
        return;
      }

      if (method === 'PUT') {
        const chunkMatch = CHUNK_ROUTE_RE.exec(pathname);
        if (chunkMatch) {
          await this.handlePutChunk(
            req,
            res,
            decodePathSegment(chunkMatch[1]),
            decodePathSegment(chunkMatch[2]),
            decodePathSegment(chunkMatch[3]),
          );
          return;
        }
      }

      if (method === 'POST') {
        const cancelMatch = CANCEL_ROUTE_RE.exec(pathname);
        if (cancelMatch) {
          await this.handleCancel(req, res, decodePathSegment(cancelMatch[1]), pathname);
          return;
        }
      }

      sendJson(req, res, 404, { error: 'not_found' });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(
          req,
          res,
          err.statusCode,
          { error: err.errorCode, ...(err.extra ?? {}) },
          err.closeConnection,
        );
        return;
      }
      sendJson(req, res, 500, { error: 'internal_error' });
    }
  }

  private handleGetInfo(req: http.IncomingMessage, res: http.ServerResponse): void {
    const settings = this.store.getSettings();
    const info: DeviceInfo = {
      protocol_version: PROTOCOL_VERSION,
      device_id: this.identity.deviceId,
      display_name: settings.displayName,
      os: process.platform,
      tcp_port: this._boundPort,
      pin_required: settings.pinEnabled && Boolean(settings.pinSecretHex),
      ed25519_pubkey: this.identity.ed25519PublicKeyHex,
      tls_cert_fingerprint: this.identity.tlsCertFingerprint,
    };
    sendJson(req, res, 200, info);
  }

  private handleAuthChallenge(req: http.IncomingMessage, res: http.ServerResponse): void {
    const nowMs = Date.now();
    this.pruneActiveNonces(nowMs);
    if (this.activeNonces.size >= MAX_ACTIVE_NONCES) {
      throw new HttpError(429, 'too_many_challenges');
    }

    const { nonce, expiresAt } = this.nonceStore.issue();
    this.activeNonces.set(nonce, expiresAt);

    const settings = this.store.getSettings();
    const payload: AuthChallengeResponse = {
      nonce,
      expires_at: expiresAt,
      receiver_tls_fp: this.identity.tlsCertFingerprint,
      ...(settings.pinEnabled && settings.pinSecretHex && settings.pinSaltHex
        ? { pin_salt: settings.pinSaltHex }
        : {}),
    };
    sendJson(req, res, 200, payload);
  }

  private async handleSpeedTest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
  ): Promise<void> {
    const settings = this.store.getSettings();
    if (settings.receiveMode === 'disabled') {
      throw new HttpError(403, 'receiving_disabled');
    }

    const auth = this.verifySignedRequest(
      req,
      'speedtest',
      `POST ${pathname}`,
      undefined,
      settings,
    );
    this.enforcePinIfRequired(req, auth, settings);

    if (this.activeSpeedTests >= 2) {
      throw new HttpError(429, 'speedtest_busy');
    }

    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_SPEEDTEST_BYTES) {
      throw new HttpError(413, 'payload_too_large', { closeConnection: true });
    }

    this.activeSpeedTests += 1;
    const startedAt = Date.now();
    try {
      const bytes = await new Promise<number>((resolve, reject) => {
        let total = 0;
        let settled = false;
        const timeout = setTimeout(() => {
          fail(new HttpError(408, 'speedtest_timeout', { closeConnection: true }));
        }, 30_000);
        timeout.unref?.();

        const cleanup = (): void => {
          clearTimeout(timeout);
        };
        const fail = (err: Error): void => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };
        req.on('data', (chunk: Buffer) => {
          if (settled) return;
          total += chunk.length;
          if (total > MAX_SPEEDTEST_BYTES) {
            fail(new HttpError(413, 'payload_too_large', { closeConnection: true }));
          }
        });
        req.on('end', () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(total);
        });
        req.on('close', () => {
          if (!settled && !req.complete) {
            fail(new HttpError(499, 'client_disconnected', { closeConnection: true }));
          }
        });
        req.on('error', (err) => fail(err));
      });

      const elapsedMs = Math.max(1, Date.now() - startedAt);
      const speedMBps = Number(((bytes / (1024 * 1024)) / (elapsedMs / 1000)).toFixed(1));
      sendJson(req, res, 200, {
        bytes,
        elapsed_ms: elapsedMs,
        speed_mbps: speedMBps,
      });
    } finally {
      this.activeSpeedTests = Math.max(0, this.activeSpeedTests - 1);
    }
  }

  private verifySignedRequest(
    req: http.IncomingMessage,
    transferId: string,
    methodPath: string,
    senderInfo: DeviceInfo | undefined,
    settings: AppSettings,
  ): AuthResult {
    const deviceId = readSingleHeader(req, AUTH_HEADERS.DEVICE_ID);
    const pubkey = readSingleHeader(req, AUTH_HEADERS.PUBKEY);
    const nonce = readSingleHeader(req, AUTH_HEADERS.NONCE);
    const signature = readSingleHeader(req, AUTH_HEADERS.SIGNATURE);

    if (!deviceId || !pubkey || !nonce || !signature) {
      throw new HttpError(401, 'missing_auth_headers');
    }

    if (!this.consumeNonce(nonce)) {
      throw new HttpError(401, 'invalid_nonce');
    }

    const signingPayload = buildSigningPayload(
      nonce,
      this.identity.tlsCertFingerprint,
      transferId,
      methodPath,
    );
    if (!verifySenderSignature(pubkey, deviceId, signingPayload, signature)) {
      throw new HttpError(401, 'invalid_signature');
    }

    const normalizedPubkey = pubkey.toLowerCase();
    if (
      senderInfo &&
      (senderInfo.device_id !== deviceId ||
        senderInfo.ed25519_pubkey.toLowerCase() !== normalizedPubkey)
    ) {
      throw new HttpError(401, 'sender_mismatch');
    }

    const remoteIp = normalizeRemoteIp(req.socket.remoteAddress);
    const trust = this.store.checkPeerTrust(deviceId, normalizedPubkey);
    if (trust.status === 'key_mismatch') {
      const event: KeyMismatchEvent = {
        deviceId,
        displayName: senderInfo?.display_name ?? trust.peer.display_name,
        ip: remoteIp,
      };
      this.emit('key_mismatch', event);
      throw new HttpError(403, 'key_mismatch');
    }

    if (settings.receiveMode === 'trusted_only' && trust.status !== 'trusted') {
      throw new HttpError(403, 'trusted_only');
    }

    return {
      deviceId,
      pubkey: normalizedPubkey,
      nonce,
      trust,
      remoteIp,
    };
  }

  private enforcePinIfRequired(
    req: http.IncomingMessage,
    auth: AuthResult,
    settings: AppSettings,
  ): void {
    if (auth.trust.status !== 'untrusted' || !settings.pinEnabled || !settings.pinSecretHex) {
      return;
    }

    const pinProof = readSingleHeader(req, AUTH_HEADERS.PIN_PROOF);
    if (!pinProof) {
      throw new HttpError(401, 'pin_required');
    }

    const valid = verifyPinProof(
      settings.pinSecretHex,
      auth.nonce,
      this.identity.tlsCertFingerprint,
      pinProof,
    );
    if (!valid) {
      throw new HttpError(401, 'invalid_pin');
    }
  }

  private async requestUserApproval(
    res: http.ServerResponse,
    prompt: IncomingPrompt,
  ): Promise<PromptDecision> {
    if (this.pendingPrompts.has(prompt.transfer_id)) {
      throw new HttpError(409, 'prompt_already_pending');
    }

    return new Promise<PromptDecision>((resolve) => {
      let settled = false;

      const finish = (decision: PromptDecision): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.pendingPrompts.delete(prompt.transfer_id);
        clearTimeout(timer);
        res.off('close', onClose);
        resolve(decision);
      };

      const onClose = (): void => {
        if (!res.writableEnded) {
          finish(REJECT_DECISION);
        }
      };

      const timer = setTimeout(() => {
        finish(REJECT_DECISION);
      }, this.promptTimeoutMs);
      timer.unref?.();

      this.pendingPrompts.set(prompt.transfer_id, {
        senderDeviceId: prompt.sender.device_id,
        timer,
        resolve: finish,
      });

      res.once('close', onClose);
      this.emit('incoming_request', prompt);
    });
  }

  private async runApprovalGate(
    res: http.ServerResponse,
    auth: AuthResult,
    settings: AppSettings,
    prompt: Omit<IncomingPrompt, 'sender_ip' | 'is_trusted' | 'verification_code'>,
  ): Promise<PromptDecision> {
    const isTrusted = auth.trust.status === 'trusted';
    if (
      isTrusted &&
      (settings.receiveMode === 'auto_accept_trusted' ||
        settings.receiveMode === 'trusted_only' ||
        (prompt.kind === 'text' && Boolean(settings.clipboardSyncEnabled)))
    ) {
      return {
        accepted: true,
        trust_sender: false,
        copy_text: prompt.kind === 'text' && Boolean(settings.clipboardSyncEnabled),
      };
    }

    const fullPrompt: IncomingPrompt = {
      ...prompt,
      sender_ip: auth.remoteIp,
      is_trusted: isTrusted,
      verification_code: computeVerificationCode(
        auth.pubkey,
        this.identity.tlsCertFingerprint,
      ),
    };
    const decision = await this.requestUserApproval(res, fullPrompt);
    if (!decision.accepted) {
      return decision;
    }

    if (decision.trust_sender && !isTrusted) {
      this.store.trustPeer({
        device_id: auth.deviceId,
        ed25519_pubkey: auth.pubkey,
        tls_cert_fingerprint: prompt.sender.tls_cert_fingerprint,
        display_name: prompt.sender.display_name,
        trusted_at: Date.now(),
      });
    }

    return decision;
  }

  private async handlePostText(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
  ): Promise<void> {
    const settings = this.store.getSettings();
    if (settings.receiveMode === 'disabled') {
      throw new HttpError(403, 'receiving_disabled', { closeConnection: true });
    }

    const rawBody = await readBodyWithLimit(req, MAX_TEXT_BODY_BYTES);
    const parsed = parseJsonObject(rawBody);
    if (
      !isNonEmptyString(parsed.transfer_id) ||
      !isValidDeviceInfo(parsed.sender) ||
      typeof parsed.text !== 'string' ||
      typeof parsed.created_at !== 'number' ||
      !Number.isFinite(parsed.created_at)
    ) {
      throw new HttpError(400, 'invalid_text_request');
    }

    const body = parsed as unknown as TextTransferRequest;
    const textBytes = Buffer.byteLength(body.text, 'utf8');
    if (textBytes > MAX_TEXT_BYTES) {
      throw new HttpError(413, 'text_too_large');
    }

    const auth = this.verifySignedRequest(
      req,
      body.transfer_id,
      `POST ${pathname}`,
      body.sender,
      settings,
    );
    this.enforcePinIfRequired(req, auth, settings);

    const decision = await this.runApprovalGate(res, auth, settings, {
      transfer_id: body.transfer_id,
      kind: 'text',
      sender: body.sender,
      text_preview: body.text.slice(0, TEXT_PREVIEW_LEN),
      files: [],
      total_size: textBytes,
    });

    if (!decision.accepted) {
      throw new HttpError(403, 'rejected');
    }

    const isTrusted = auth.trust.status === 'trusted';
    const copyText = decision.copy_text || (isTrusted && settings.autoCopyTrustedText);

    this.store.addHistory({
      id: crypto.randomUUID(),
      transfer_id: body.transfer_id,
      direction: 'received',
      peer_device_id: auth.deviceId,
      peer_name: body.sender.display_name,
      kind: 'text',
      summary: body.text.slice(0, TEXT_PREVIEW_LEN),
      text_content: body.text,
      total_size: textBytes,
      status: 'completed',
      created_at: Date.now(),
    });

    const completed: TransferCompletedEvent = {
      transferId: body.transfer_id,
      kind: 'text',
      text: body.text,
      copyText,
      sender: body.sender,
    };
    this.emit('transfer_completed', completed);
    sendJson(req, res, 200, { status: 'accepted' });
  }

  private getActiveSession(transferId: string): ActiveTransferSession | undefined {
    const session = this.sessions.get(transferId);
    if (!session) {
      return undefined;
    }
    if (session.cancelled || Date.now() - session.createdAt > RESUME_TTL_MS) {
      this.sessions.delete(transferId);
      return undefined;
    }
    return session;
  }

  private async prepareResumeState(session: ActiveTransferSession): Promise<{
    resumeChunks: Record<string, number>;
    bytesCommitted: number;
    allNonZeroFinalized: boolean;
  }> {
    const resumeChunks: Record<string, number> = {};
    let bytesCommitted = 0;

    for (const fileId of session.fileOrder) {
      if (session.cancelled) {
        break;
      }
      const fileState = session.files.get(fileId)!;
      if (fileState.finalized) {
        resumeChunks[fileId] =
          fileState.spec.size === 0 ? 0 : Math.ceil(fileState.spec.size / session.chunkSize);
        bytesCommitted += fileState.spec.size;
        continue;
      }
      if (fileState.spec.size === 0) {
        resumeChunks[fileId] = 0;
        continue;
      }

      const totalChunks = Math.ceil(fileState.spec.size / session.chunkSize);
      const nextIndex = readResumeChunkIndex(
        session.downloadDir,
        session.transferId,
        fileId,
        fileState.spec.size,
        fileState.spec.mtime,
        session.chunkSize,
      );

      if (!fileState.writing && nextIndex === totalChunks) {
        fileState.writing = true;
        const task = (async (): Promise<void> => {
          const writer =
            fileState.writer ??
            ChunkPartWriter.openOrCreate(
              session.downloadDir,
              session.transferId,
              fileState.spec.file_id,
              fileState.sanitizedPath,
              fileState.spec.size,
              fileState.spec.mtime,
              session.chunkSize,
              session.destDir,
            );
          const savedPath = await writer.finalize();
          fileState.writer = undefined;
          fileState.finalized = true;
          fileState.savedPath = savedPath;
        })();
        const settledTask = task.then(
          () => undefined,
          () => undefined,
        );
        session.activeWrites.add(settledTask);
        try {
          await task;
        } finally {
          fileState.writing = false;
          session.activeWrites.delete(settledTask);
        }
        resumeChunks[fileId] = totalChunks;
        bytesCommitted += fileState.spec.size;
        continue;
      }

      resumeChunks[fileId] = nextIndex;
      bytesCommitted += Math.min(nextIndex * session.chunkSize, fileState.spec.size);
    }

    const allNonZeroFinalized = session.fileOrder.every((id) => {
      const state = session.files.get(id)!;
      return state.spec.size === 0 || state.finalized;
    });

    return { resumeChunks, bytesCommitted, allNonZeroFinalized };
  }

  private async handlePrepare(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
  ): Promise<void> {
    const settings = this.store.getSettings();
    if (settings.receiveMode === 'disabled') {
      throw new HttpError(403, 'receiving_disabled', { closeConnection: true });
    }

    const rawBody = await readBodyWithLimit(req, MAX_PREPARE_BODY_BYTES);
    const parsed = parseJsonObject(rawBody);
    if (
      !isSafeIdSegment(parsed.transfer_id) ||
      !isValidDeviceInfo(parsed.sender) ||
      typeof parsed.chunk_size !== 'number' ||
      !Number.isSafeInteger(parsed.chunk_size) ||
      parsed.chunk_size <= 0 ||
      parsed.chunk_size > CHUNK_SIZE_BYTES
    ) {
      throw new HttpError(400, 'invalid_prepare_request');
    }

    const { entries, totalSize } = validateFileManifest(parsed.files, parsed.total_size);
    const body = parsed as unknown as PrepareRequest;

    const auth = this.verifySignedRequest(
      req,
      body.transfer_id,
      `POST ${pathname}`,
      body.sender,
      settings,
    );

    const existingSession = this.getActiveSession(body.transfer_id);
    if (existingSession) {
      if (existingSession.sender.device_id !== auth.deviceId) {
        throw new HttpError(409, 'transfer_id_conflict');
      }
      const providedToken = readSingleHeader(req, SESSION_TOKEN_HEADER);
      if (providedToken && !timingSafeStringEqual(providedToken, existingSession.sessionToken)) {
        throw new HttpError(401, 'invalid_session_token');
      }
      if (!manifestsMatch(existingSession, body.chunk_size, totalSize, entries)) {
        throw new HttpError(409, 'manifest_mismatch');
      }

      const { resumeChunks, bytesCommitted, allNonZeroFinalized } =
        await this.prepareResumeState(existingSession);
      existingSession.bytesTransferred = bytesCommitted;
      if (existingSession.cancelled) {
        throw new HttpError(409, 'transfer_cancelled');
      }
      if (allNonZeroFinalized && !existingSession.completing) {
        existingSession.completing = true;
        await this.finalizeRemainingZeroByteFiles(existingSession);
        await this.completeTransfer(existingSession, true);
        if (existingSession.cancelled) {
          throw new HttpError(409, 'transfer_cancelled');
        }
      }
      const response: PrepareResponse = {
        status: 'accepted',
        session_token: existingSession.sessionToken,
        resume_chunks: resumeChunks,
      };
      sendJson(req, res, 200, response);
      return;
    }

    this.enforcePinIfRequired(req, auth, settings);

    try {
      await checkDiskSpace(settings.downloadDir, totalSize);
    } catch (err) {
      if (err instanceof InsufficientDiskSpaceError) {
        throw new HttpError(507, 'insufficient_disk_space');
      }
      throw err;
    }

    const decision = await this.runApprovalGate(res, auth, settings, {
      transfer_id: body.transfer_id,
      kind: 'files',
      sender: body.sender,
      files: entries.map((entry) => entry.spec),
      total_size: totalSize,
    });

    if (!decision.accepted) {
      throw new HttpError(403, 'rejected', {
        extra: { status: 'rejected', reason: 'rejected' },
      });
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    const filesMap = new Map<string, SessionFileState>();
    const fileOrder: string[] = [];
    for (const entry of entries) {
      filesMap.set(entry.spec.file_id, {
        spec: entry.spec,
        sanitizedPath: entry.sanitizedPath,
        writing: false,
        finalized: false,
      });
      fileOrder.push(entry.spec.file_id);
    }

    const targetDownloadDir = resolveTransferDownloadDir(
      settings.downloadDir,
      settings,
      body.sender.display_name,
    );

    const nowMs = Date.now();
    const session: ActiveTransferSession = {
      transferId: body.transfer_id,
      sessionToken,
      sender: body.sender,
      downloadDir: settings.downloadDir,
      destDir: targetDownloadDir,
      totalSize,
      chunkSize: body.chunk_size,
      createdAt: nowMs,
      startedAt: nowMs,
      bytesTransferred: 0,
      cancelled: false,
      completing: false,
      activeWrites: new Set(),
      files: filesMap,
      fileOrder,
    };

    const { resumeChunks, bytesCommitted, allNonZeroFinalized } =
      await this.prepareResumeState(session);
    session.bytesTransferred = bytesCommitted;
    if (session.cancelled) {
      throw new HttpError(409, 'transfer_cancelled');
    }

    if (allNonZeroFinalized) {
      session.completing = true;
      await this.finalizeRemainingZeroByteFiles(session);
      await this.completeTransfer(session, false);
      if (session.cancelled) {
        throw new HttpError(409, 'transfer_cancelled');
      }
    } else {
      if (this.getActiveSession(session.transferId)) {
        throw new HttpError(409, 'transfer_id_conflict');
      }
      this.sessions.set(session.transferId, session);
    }

    const response: PrepareResponse = {
      status: 'accepted',
      session_token: sessionToken,
      resume_chunks: resumeChunks,
    };
    sendJson(req, res, 200, response);
  }

  private async finalizeRemainingZeroByteFiles(session: ActiveTransferSession): Promise<void> {
    for (const fileId of session.fileOrder) {
      if (session.cancelled) {
        return;
      }
      const fileState = session.files.get(fileId)!;
      if (fileState.finalized || fileState.spec.size !== 0) {
        continue;
      }
      const writer = ChunkPartWriter.openOrCreate(
        session.downloadDir,
        session.transferId,
        fileState.spec.file_id,
        fileState.sanitizedPath,
        0,
        fileState.spec.mtime,
        session.chunkSize,
        session.destDir,
      );
      fileState.savedPath = await writer.finalize();
      fileState.finalized = true;
    }
  }

  private async completeTransfer(
    session: ActiveTransferSession,
    removeActive = true,
  ): Promise<void> {
    if (session.cancelled) {
      return;
    }
    if (removeActive) {
      if (this.sessions.get(session.transferId) !== session) {
        return;
      }
      this.sessions.delete(session.transferId);
    }

    await cleanupEmptyTransferDir(session.downloadDir, session.transferId).catch(
      () => undefined,
    );

    if (session.cancelled) {
      return;
    }

    const savedPaths: string[] = [];
    for (const fileId of session.fileOrder) {
      const savedPath = session.files.get(fileId)?.savedPath;
      if (savedPath !== undefined) {
        savedPaths.push(savedPath);
      }
    }

    this.store.addHistory({
      id: crypto.randomUUID(),
      transfer_id: session.transferId,
      direction: 'received',
      peer_device_id: session.sender.device_id,
      peer_name: session.sender.display_name,
      kind: 'files',
      summary: summarizeFiles(savedPaths),
      saved_paths: savedPaths,
      total_size: session.totalSize,
      status: 'completed',
      created_at: Date.now(),
    });

    const completed: TransferCompletedEvent = {
      transferId: session.transferId,
      kind: 'files',
      savedPaths,
      copyText: false,
      sender: session.sender,
    };
    this.emit('transfer_completed', completed);
  }

  private async handlePutChunk(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    transferId: string,
    fileId: string,
    chunkIndexStr: string,
  ): Promise<void> {
    if (!CHUNK_INDEX_RE.test(chunkIndexStr)) {
      throw new HttpError(400, 'invalid_chunk_index');
    }
    const chunkIndex = Number(chunkIndexStr);
    if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0) {
      throw new HttpError(400, 'invalid_chunk_index');
    }

    const session = this.getActiveSession(transferId);
    if (!session) {
      throw new HttpError(404, 'transfer_not_found');
    }

    const token = extractBearerToken(req);
    if (!token || !timingSafeStringEqual(token, session.sessionToken)) {
      throw new HttpError(401, 'unauthorized');
    }

    const fileState = session.files.get(fileId);
    if (!fileState) {
      throw new HttpError(404, 'file_not_found');
    }

    const expectedSha256 = readSingleHeader(req, CHUNK_SHA256_HEADER);
    if (!expectedSha256 || !SHA256_HEX_RE.test(expectedSha256)) {
      throw new HttpError(422, 'invalid_chunk_hash', { closeConnection: true });
    }

    const body = await readBodyWithLimit(req, session.chunkSize);

    if (session.cancelled || this.sessions.get(transferId) !== session) {
      throw new HttpError(409, 'transfer_cancelled');
    }

    if (fileState.finalized) {
      if (fileState.spec.size === 0 && chunkIndex === 0 && body.length === 0) {
        sendJson(req, res, 200, {
          status: 'ok',
          file_finalized: true,
          transfer_completed: false,
          saved_path: fileState.savedPath,
        });
        return;
      }
      throw new HttpError(409, 'file_already_finalized');
    }

    if (fileState.writing) {
      throw new HttpError(409, 'chunk_write_in_progress');
    }

    fileState.writing = true;
    let writeResult: {
      fileFinalized: boolean;
      transferCompleted: boolean;
      savedPath?: string;
    };

    const task = (async (): Promise<void> => {
      if (fileState.spec.size === 0) {
        const emptyDigest = crypto.createHash('sha256').update(Buffer.alloc(0)).digest();
        const expectedDigest = Buffer.from(expectedSha256, 'hex');
        if (chunkIndex !== 0 || body.length !== 0 || !crypto.timingSafeEqual(emptyDigest, expectedDigest)) {
          throw new HttpError(422, 'chunk_integrity_failed');
        }
        writeResult = {
          fileFinalized: false,
          transferCompleted: false,
        };
        return;
      }

      if (!fileState.writer) {
        fileState.writer = ChunkPartWriter.openOrCreate(
          session.downloadDir,
          session.transferId,
          fileState.spec.file_id,
          fileState.sanitizedPath,
          fileState.spec.size,
          fileState.spec.mtime,
          session.chunkSize,
          session.destDir,
        );
      }

      try {
        await fileState.writer.writeChunk(chunkIndex, body, expectedSha256);
      } catch (err) {
        if (err instanceof ChunkIntegrityError) {
          throw new HttpError(422, 'chunk_integrity_failed');
        }
        if (err instanceof RangeError) {
          throw new HttpError(400, 'invalid_chunk');
        }
        if (err instanceof Error && err.message.startsWith('Unexpected chunk index')) {
          throw new HttpError(409, 'unexpected_chunk_index');
        }
        throw err;
      }

      if (session.cancelled || this.sessions.get(session.transferId) !== session) {
        throw new HttpError(409, 'transfer_cancelled');
      }

      session.bytesTransferred += body.length;
      const elapsedSec = Math.max((Date.now() - session.startedAt) / 1000, 0.001);
      const speedBps = Math.round(session.bytesTransferred / elapsedSec);
      const progressEvent: TransferProgressEvent = {
        transferId: session.transferId,
        fileId: fileState.spec.file_id,
        fileName: path.basename(fileState.sanitizedPath),
        peerName: session.sender.display_name,
        bytesTransferred: session.bytesTransferred,
        totalBytes: session.totalSize,
        speedBps,
      };
      this.emit('transfer_progress', progressEvent);

      const expectedChunks = Math.ceil(fileState.spec.size / session.chunkSize);
      if (fileState.writer.nextChunkIndex !== expectedChunks) {
        writeResult = { fileFinalized: false, transferCompleted: false };
        return;
      }

      if (session.cancelled || this.sessions.get(session.transferId) !== session) {
        throw new HttpError(409, 'transfer_cancelled');
      }

      const savedPath = await fileState.writer.finalize();
      fileState.writer = undefined;
      fileState.finalized = true;
      fileState.savedPath = savedPath;

      if (session.cancelled || this.sessions.get(session.transferId) !== session) {
        throw new HttpError(409, 'transfer_cancelled');
      }

      const allNonZeroFinalized = session.fileOrder.every((id) => {
        const state = session.files.get(id)!;
        return state.spec.size === 0 || state.finalized;
      });

      if (!allNonZeroFinalized || session.completing) {
        writeResult = {
          fileFinalized: true,
          transferCompleted: false,
          savedPath,
        };
        return;
      }

      session.completing = true;
      await this.finalizeRemainingZeroByteFiles(session);

      if (session.cancelled || this.sessions.get(session.transferId) !== session) {
        throw new HttpError(409, 'transfer_cancelled');
      }

      await this.completeTransfer(session);
      if (session.cancelled) {
        throw new HttpError(409, 'transfer_cancelled');
      }
      writeResult = {
        fileFinalized: true,
        transferCompleted: true,
        savedPath,
      };
    })();

    const settledTask = task.then(
      () => undefined,
      () => undefined,
    );
    session.activeWrites.add(settledTask);

    try {
      await task;
    } finally {
      fileState.writing = false;
      session.activeWrites.delete(settledTask);
    }

    const response: Record<string, unknown> = {
      status: 'ok',
      file_finalized: writeResult!.fileFinalized,
      transfer_completed: writeResult!.transferCompleted,
    };
    if (writeResult!.savedPath !== undefined) {
      response.saved_path = writeResult!.savedPath;
    }
    sendJson(req, res, 200, response);
  }

  private async handleCancel(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    transferId: string,
    pathname: string,
  ): Promise<void> {
    const session = this.getActiveSession(transferId);
    const pending = this.pendingPrompts.get(transferId);
    const expectedDeviceId = session?.sender.device_id ?? pending?.senderDeviceId;

    if (!session && !pending) {
      throw new HttpError(404, 'transfer_not_found');
    }

    let authorized = false;
    if (session) {
      const token = extractBearerToken(req);
      if (token && timingSafeStringEqual(token, session.sessionToken)) {
        authorized = true;
      }
    }

    if (!authorized) {
      const deviceId = readSingleHeader(req, AUTH_HEADERS.DEVICE_ID);
      const pubkey = readSingleHeader(req, AUTH_HEADERS.PUBKEY);
      const nonce = readSingleHeader(req, AUTH_HEADERS.NONCE);
      const signature = readSingleHeader(req, AUTH_HEADERS.SIGNATURE);

      if (deviceId && pubkey && nonce && signature && expectedDeviceId) {
        if (!this.consumeNonce(nonce)) {
          throw new HttpError(401, 'invalid_nonce');
        }
        const signingPayload = buildSigningPayload(
          nonce,
          this.identity.tlsCertFingerprint,
          transferId,
          `POST ${pathname}`,
        );
        if (
          deviceId === expectedDeviceId &&
          verifySenderSignature(pubkey, deviceId, signingPayload, signature)
        ) {
          const trust = this.store.checkPeerTrust(deviceId, pubkey.toLowerCase());
          if (trust.status === 'key_mismatch') {
            this.emit('key_mismatch', {
              deviceId,
              displayName: trust.peer.display_name,
              ip: normalizeRemoteIp(req.socket.remoteAddress),
            });
            throw new HttpError(403, 'key_mismatch');
          }
          authorized = true;
        }
      }
    }

    if (!authorized) {
      throw new HttpError(401, 'unauthorized');
    }

    let reason: string | undefined;
    const rawBody = await readBodyWithLimit(req, MAX_CANCEL_BODY_BYTES);
    if (rawBody.length > 0) {
      const parsed = parseJsonObject(rawBody) as Partial<CancelRequest>;
      if (typeof parsed.reason === 'string') {
        reason = parsed.reason;
      }
    }

    await this.cancelTransfer(transferId, reason);
    sendJson(req, res, 200, { status: 'cancelled' });
  }
}
