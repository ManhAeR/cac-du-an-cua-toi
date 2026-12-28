import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type tls from 'node:tls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_HEADERS,
  CHUNK_SIZE_BYTES,
  MAX_TEXT_BYTES,
  PROTOCOL_VERSION,
  TEXT_PREVIEW_LEN,
  type AuthChallengeResponse,
  type DeviceInfo,
  type IncomingPrompt,
  type PrepareRequest,
  type PrepareResponse,
  type TextTransferRequest,
} from '../../../shared/protocol';
import {
  buildSigningPayload,
  computePinProof,
  computeVerificationCode,
  derivePinSecret,
} from '../../security/auth';
import { loadOrCreateIdentity, type DeviceIdentity } from '../../security/identity';
import { AppStore } from '../../storage/db';
import { ChunkPartWriter } from '../../storage/files';
import { TransferServer } from '../server';

interface HttpResult {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  tlsProtocol: string | null;
}

function sha256Hex(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function toDeviceInfo(identity: DeviceIdentity, displayName: string, tcpPort = 53318): DeviceInfo {
  return {
    protocol_version: PROTOCOL_VERSION,
    device_id: identity.deviceId,
    display_name: displayName,
    os: process.platform,
    tcp_port: tcpPort,
    pin_required: false,
    ed25519_pubkey: identity.ed25519PublicKeyHex,
    tls_cert_fingerprint: identity.tlsCertFingerprint,
  };
}

function httpsRequest(params: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: Buffer | string;
}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload =
      params.body === undefined
        ? undefined
        : Buffer.isBuffer(params.body)
          ? params.body
          : Buffer.from(params.body, 'utf8');

    const headers: Record<string, string> = { ...(params.headers ?? {}) };
    if (payload !== undefined && headers['content-length'] === undefined) {
      headers['content-length'] = String(payload.length);
    }

    const req = https.request(
      {
        host: '127.0.0.1',
        port: params.port,
        method: params.method,
        path: params.path,
        headers,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        const tlsSocket = res.socket as tls.TLSSocket | null;
        const tlsProtocol = tlsSocket ? tlsSocket.getProtocol() : null;

        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
            tlsProtocol,
          });
        });
      },
    );

    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function parseJson<T>(res: HttpResult): T {
  return JSON.parse(res.body.toString('utf8')) as T;
}

async function fetchChallenge(port: number): Promise<AuthChallengeResponse> {
  const res = await httpsRequest({
    port,
    method: 'POST',
    path: '/v1/auth/challenge',
  });
  expect(res.statusCode).toBe(200);
  return parseJson<AuthChallengeResponse>(res);
}

function buildAuthHeaders(params: {
  sender: DeviceIdentity;
  nonce: string;
  receiverTlsFp: string;
  transferId: string;
  methodPath: string;
  pin?: string;
  overridePubkey?: string;
  overrideSignature?: string;
  overrideDeviceId?: string;
}): Record<string, string> {
  const payload = buildSigningPayload(
    params.nonce,
    params.receiverTlsFp,
    params.transferId,
    params.methodPath,
  );
  const signature = params.overrideSignature ?? params.sender.sign(payload);
  const headers: Record<string, string> = {
    [AUTH_HEADERS.DEVICE_ID]: params.overrideDeviceId ?? params.sender.deviceId,
    [AUTH_HEADERS.PUBKEY]: params.overridePubkey ?? params.sender.ed25519PublicKeyHex,
    [AUTH_HEADERS.NONCE]: params.nonce,
    [AUTH_HEADERS.SIGNATURE]: signature,
  };
  if (params.pin !== undefined) {
    headers[AUTH_HEADERS.PIN_PROOF] = computePinProof(
      params.pin,
      params.nonce,
      params.receiverTlsFp,
    );
  }
  return headers;
}

function waitForEvent<T>(emitter: TransferServer, event: string): Promise<T> {
  return new Promise((resolve) => {
    emitter.once(event, (payload: T) => {
      resolve(payload);
    });
  });
}

describe('TransferServer', () => {
  let tempRoot: string;
  let receiverDir: string;
  let senderDir: string;
  let attackerDir: string;
  let downloadDir: string;
  let receiverIdentity: DeviceIdentity;
  let senderIdentity: DeviceIdentity;
  let attackerIdentity: DeviceIdentity;
  let store: AppStore;
  let server: TransferServer;
  let port: number;

  beforeEach(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-server-test-'));
    receiverDir = path.join(tempRoot, 'receiver');
    senderDir = path.join(tempRoot, 'sender');
    attackerDir = path.join(tempRoot, 'attacker');
    downloadDir = path.join(tempRoot, 'downloads');
    fs.mkdirSync(downloadDir, { recursive: true });

    receiverIdentity = await loadOrCreateIdentity(receiverDir);
    senderIdentity = await loadOrCreateIdentity(senderDir);
    attackerIdentity = await loadOrCreateIdentity(attackerDir);

    store = new AppStore(receiverDir, downloadDir);
    store.saveSettings({
      displayName: 'Receiver PC',
      downloadDir,
      receiveMode: 'ask_always',
      pinEnabled: false,
      autoCopyTrustedText: false,
    });

    server = new TransferServer(receiverIdentity, store, {
      bindHost: '127.0.0.1',
      preferredPort: 0,
      promptTimeoutMs: 5_000,
    });
    port = await server.start();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await server.stop();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('serves GET /v1/info over TLS 1.3 with accurate DeviceInfo and pin_required', async () => {
    let infoRes = await httpsRequest({ port, method: 'GET', path: '/v1/info' });
    expect(infoRes.statusCode).toBe(200);
    expect(infoRes.tlsProtocol).toBe('TLSv1.3');
    let info = parseJson<DeviceInfo>(infoRes);
    expect(info).toEqual({
      protocol_version: PROTOCOL_VERSION,
      device_id: receiverIdentity.deviceId,
      display_name: 'Receiver PC',
      os: process.platform,
      tcp_port: port,
      pin_required: false,
      ed25519_pubkey: receiverIdentity.ed25519PublicKeyHex,
      tls_cert_fingerprint: receiverIdentity.tlsCertFingerprint,
    });

    store.saveSettings({
      pinEnabled: true,
      pinSecretHex: derivePinSecret('246810'),
    });
    infoRes = await httpsRequest({ port, method: 'GET', path: '/v1/info' });
    info = parseJson<DeviceInfo>(infoRes);
    expect(info.pin_required).toBe(true);
    expect(server.boundPort).toBe(port);
  });

  it('rejects requests immediately with 403 when receiveMode is disabled', async () => {
    store.saveSettings({ receiveMode: 'disabled' });
    const challenge = await fetchChallenge(port);
    const body: TextTransferRequest = {
      transfer_id: 'tx-disabled-1',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'hello',
      created_at: Date.now(),
    };
    const res = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: challenge.nonce,
          receiverTlsFp: challenge.receiver_tls_fp,
          transferId: body.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(body),
    });

    expect(res.statusCode).toBe(403);
    expect(parseJson<{ error: string }>(res).error).toBe('receiving_disabled');
  });

  it('rejects untrusted peers with 403 in trusted_only mode and auto-accepts trusted peers', async () => {
    store.saveSettings({ receiveMode: 'trusted_only' });
    const promptSpy = vi.fn();
    server.on('incoming_request', promptSpy);

    const c1 = await fetchChallenge(port);
    const untrustedBody: TextTransferRequest = {
      transfer_id: 'tx-trusted-only-untrusted',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'blocked',
      created_at: Date.now(),
    };
    const r1 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c1.nonce,
          receiverTlsFp: c1.receiver_tls_fp,
          transferId: untrustedBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(untrustedBody),
    });
    expect(r1.statusCode).toBe(403);
    expect(parseJson<{ error: string }>(r1).error).toBe('trusted_only');
    expect(promptSpy).not.toHaveBeenCalled();

    store.trustPeer({
      device_id: senderIdentity.deviceId,
      ed25519_pubkey: senderIdentity.ed25519PublicKeyHex,
      tls_cert_fingerprint: senderIdentity.tlsCertFingerprint,
      display_name: 'Sender PC',
      trusted_at: Date.now(),
    });
    store.saveSettings({ autoCopyTrustedText: true });

    const completedPromise = waitForEvent<{
      transferId: string;
      kind: string;
      text?: string;
      copyText: boolean;
      sender: DeviceInfo;
    }>(server, 'transfer_completed');

    const c2 = await fetchChallenge(port);
    const trustedBody: TextTransferRequest = {
      transfer_id: 'tx-trusted-only-ok',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'trusted hello',
      created_at: Date.now(),
    };
    const r2 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c2.nonce,
          receiverTlsFp: c2.receiver_tls_fp,
          transferId: trustedBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(trustedBody),
    });

    expect(r2.statusCode).toBe(200);
    expect(promptSpy).not.toHaveBeenCalled();
    const completed = await completedPromise;
    expect(completed.text).toBe('trusted hello');
    expect(completed.copyText).toBe(true);
  });

  it('rejects missing, invalid, or replayed nonces and bad signatures with 401', async () => {
    const body: TextTransferRequest = {
      transfer_id: 'tx-replay-1',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'hi',
      created_at: Date.now(),
    };
    const challenge = await fetchChallenge(port);
    const badSigHeaders = buildAuthHeaders({
      sender: senderIdentity,
      nonce: challenge.nonce,
      receiverTlsFp: challenge.receiver_tls_fp,
      transferId: body.transfer_id,
      methodPath: 'POST /v1/text',
      overrideSignature: '00'.repeat(64),
    });

    const badSigRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: { 'content-type': 'application/json', ...badSigHeaders },
      body: JSON.stringify(body),
    });
    expect(badSigRes.statusCode).toBe(401);

    // Reusing the same nonce after a failed attempt must also fail.
    const validAfterFailHeaders = buildAuthHeaders({
      sender: senderIdentity,
      nonce: challenge.nonce,
      receiverTlsFp: challenge.receiver_tls_fp,
      transferId: body.transfer_id,
      methodPath: 'POST /v1/text',
    });
    const replayRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: { 'content-type': 'application/json', ...validAfterFailHeaders },
      body: JSON.stringify(body),
    });
    expect(replayRes.statusCode).toBe(401);
  });

  it('hard-blocks key_mismatch with 403 and emits key_mismatch without prompting', async () => {
    // Store trusted peer with sender's device_id but attacker's public key
    // so signature verifies cleanly for senderIdentity while stored pubkey differs.
    store.trustPeer({
      device_id: senderIdentity.deviceId,
      ed25519_pubkey: attackerIdentity.ed25519PublicKeyHex,
      tls_cert_fingerprint: attackerIdentity.tlsCertFingerprint,
      display_name: 'Sender PC',
      trusted_at: Date.now(),
    });
    store.saveSettings({ receiveMode: 'auto_accept_trusted' });

    const promptSpy = vi.fn();
    server.on('incoming_request', promptSpy);
    const mismatchPromise = waitForEvent<{
      deviceId: string;
      displayName: string;
      ip: string;
    }>(server, 'key_mismatch');

    const challenge = await fetchChallenge(port);
    const body: TextTransferRequest = {
      transfer_id: 'tx-key-mismatch',
      sender: toDeviceInfo(senderIdentity, 'Impostor Sender'),
      text: 'evil',
      created_at: Date.now(),
    };
    const res = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: challenge.nonce,
          receiverTlsFp: challenge.receiver_tls_fp,
          transferId: body.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(body),
    });

    expect(res.statusCode).toBe(403);
    expect(parseJson<{ error: string }>(res).error).toBe('key_mismatch');
    expect(promptSpy).not.toHaveBeenCalled();

    const mismatch = await mismatchPromise;
    expect(mismatch.deviceId).toBe(senderIdentity.deviceId);
    expect(mismatch.displayName).toBe('Impostor Sender');
    expect(mismatch.ip).toContain('127.0.0.1');
  });

  it('enforces PIN on untrusted peers for both /v1/text and /v1/transfers/prepare, while trusted peers bypass PIN and prompt', async () => {
    const pin = '847291';
    store.saveSettings({
      receiveMode: 'auto_accept_trusted',
      pinEnabled: true,
      pinSecretHex: derivePinSecret(pin),
    });

    const textBody: TextTransferRequest = {
      transfer_id: 'tx-pin-text',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'secret message',
      created_at: Date.now(),
    };

    // 1. /v1/text missing PIN -> 401 pin_required
    let c = await fetchChallenge(port);
    let r = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: textBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(textBody),
    });
    expect(r.statusCode).toBe(401);
    expect(parseJson<{ error: string }>(r).error).toBe('pin_required');

    // 2. /v1/text wrong PIN -> 401 invalid_pin
    c = await fetchChallenge(port);
    r = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: textBody.transfer_id,
          methodPath: 'POST /v1/text',
          pin: '000000',
        }),
      },
      body: JSON.stringify(textBody),
    });
    expect(r.statusCode).toBe(401);
    expect(parseJson<{ error: string }>(r).error).toBe('invalid_pin');

    // 3. /v1/text valid PIN -> prompts untrusted peer, accepts when approved
    const promptPromise = waitForEvent<IncomingPrompt>(server, 'incoming_request');
    c = await fetchChallenge(port);
    const okTextPromise = httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: textBody.transfer_id,
          methodPath: 'POST /v1/text',
          pin,
        }),
      },
      body: JSON.stringify(textBody),
    });
    const prompt = await promptPromise;
    expect(prompt.verification_code).toBe(
      computeVerificationCode(
        senderIdentity.ed25519PublicKeyHex,
        receiverIdentity.tlsCertFingerprint,
      ),
    );
    expect(server.respondPrompt(textBody.transfer_id, {
      accepted: true,
      trust_sender: false,
      copy_text: false,
    })).toBe(true);
    r = await okTextPromise;
    expect(r.statusCode).toBe(200);

    // 4. /v1/transfers/prepare missing/wrong PIN -> 401
    const prepareBody: PrepareRequest = {
      transfer_id: 'tx-pin-files',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: 4,
      chunk_size: CHUNK_SIZE_BYTES,
      files: [{ file_id: 'f1', relative_path: 'note.txt', size: 4, mtime: 1000 }],
    };
    c = await fetchChallenge(port);
    r = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepareBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepareBody),
    });
    expect(r.statusCode).toBe(401);
    expect(parseJson<{ error: string }>(r).error).toBe('pin_required');

    c = await fetchChallenge(port);
    r = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepareBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
          pin: '999999',
        }),
      },
      body: JSON.stringify(prepareBody),
    });
    expect(r.statusCode).toBe(401);
    expect(parseJson<{ error: string }>(r).error).toBe('invalid_pin');

    // 5. /v1/transfers/prepare valid PIN -> prompts untrusted peer, accepts & trusts sender
    const prepPromptPromise = waitForEvent<IncomingPrompt>(server, 'incoming_request');
    c = await fetchChallenge(port);
    const okPrepPromise = httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepareBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
          pin,
        }),
      },
      body: JSON.stringify(prepareBody),
    });
    await prepPromptPromise;
    server.respondPrompt(prepareBody.transfer_id, {
      accepted: true,
      trust_sender: true,
      copy_text: false,
    });
    r = await okPrepPromise;
    expect(r.statusCode).toBe(200);
    expect(store.checkPeerTrust(senderIdentity.deviceId, senderIdentity.ed25519PublicKeyHex).status).toBe(
      'trusted',
    );

    // 6. Trusted peer bypasses BOTH PIN and prompt in auto_accept_trusted
    const promptSpy = vi.fn();
    server.on('incoming_request', promptSpy);
    c = await fetchChallenge(port);
    const trustedText: TextTransferRequest = {
      transfer_id: 'tx-trusted-bypass',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: 'no pin needed',
      created_at: Date.now(),
    };
    r = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: trustedText.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(trustedText),
    });
    expect(r.statusCode).toBe(200);
    expect(promptSpy).not.toHaveBeenCalled();
  });

  it('handles text preview truncation, rejection discard, acceptance history, and >10 MiB 413 rejection', async () => {
    // 1. >10 MiB rejected with 413
    const oversizeText = 'a'.repeat(MAX_TEXT_BYTES + 1);
    const oversizeBody: TextTransferRequest = {
      transfer_id: 'tx-oversize',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: oversizeText,
      created_at: Date.now(),
    };
    let c = await fetchChallenge(port);
    const oversizeRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: oversizeBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(oversizeBody),
    });
    expect(oversizeRes.statusCode).toBe(413);

    // 2. Reject discards text (not saved to history) and truncates preview to 200 chars
    const longText = 'X'.repeat(500);
    const rejectBody: TextTransferRequest = {
      transfer_id: 'tx-reject-text',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: longText,
      created_at: Date.now(),
    };
    const rejectPromptPromise = waitForEvent<IncomingPrompt>(server, 'incoming_request');
    c = await fetchChallenge(port);
    const rejectResPromise = httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: rejectBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(rejectBody),
    });

    const rejectPrompt = await rejectPromptPromise;
    expect(rejectPrompt.text_preview).toHaveLength(TEXT_PREVIEW_LEN);
    expect(rejectPrompt.text_preview).toBe('X'.repeat(TEXT_PREVIEW_LEN));
    server.respondPrompt(rejectBody.transfer_id, {
      accepted: false,
      trust_sender: false,
      copy_text: false,
    });
    const rejectRes = await rejectResPromise;
    expect(rejectRes.statusCode).toBe(403);
    expect(store.listHistory()).toHaveLength(0);

    // 3. Accept saves history and emits transfer_completed with full text
    const acceptBody: TextTransferRequest = {
      transfer_id: 'tx-accept-text',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      text: longText,
      created_at: Date.now(),
    };
    const acceptPromptPromise = waitForEvent<IncomingPrompt>(server, 'incoming_request');
    const completedPromise = waitForEvent<{
      transferId: string;
      kind: string;
      text?: string;
      copyText: boolean;
    }>(server, 'transfer_completed');
    c = await fetchChallenge(port);
    const acceptResPromise = httpsRequest({
      port,
      method: 'POST',
      path: '/v1/text',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: acceptBody.transfer_id,
          methodPath: 'POST /v1/text',
        }),
      },
      body: JSON.stringify(acceptBody),
    });
    await acceptPromptPromise;
    server.respondPrompt(acceptBody.transfer_id, {
      accepted: true,
      trust_sender: false,
      copy_text: true,
    });
    const acceptRes = await acceptResPromise;
    expect(acceptRes.statusCode).toBe(200);

    const completed = await completedPromise;
    expect(completed.transferId).toBe('tx-accept-text');
    expect(completed.kind).toBe('text');
    expect(completed.text).toBe(longText);
    expect(completed.copyText).toBe(true);

    const history = store.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0].kind).toBe('text');
    expect(history[0].text_content).toBe(longText);
    expect(history[0].status).toBe('completed');
  });

  it('rejects traversal/reserved paths with 400 and insufficient disk space with 507 on prepare', async () => {
    for (const badPath of ['../evil.txt', 'CON.txt', 'folder/../../escape.bin']) {
      const prepBody: PrepareRequest = {
        transfer_id: `tx-bad-path-${Buffer.from(badPath).toString('hex').slice(0, 8)}`,
        sender: toDeviceInfo(senderIdentity, 'Sender PC'),
        total_size: 10,
        chunk_size: CHUNK_SIZE_BYTES,
        files: [{ file_id: 'f1', relative_path: badPath, size: 10, mtime: 1000 }],
      };
      const c = await fetchChallenge(port);
      const res = await httpsRequest({
        port,
        method: 'POST',
        path: '/v1/transfers/prepare',
        headers: {
          'content-type': 'application/json',
          ...buildAuthHeaders({
            sender: senderIdentity,
            nonce: c.nonce,
            receiverTlsFp: c.receiver_tls_fp,
            transferId: prepBody.transfer_id,
            methodPath: 'POST /v1/transfers/prepare',
          }),
        },
        body: JSON.stringify(prepBody),
      });
      expect(res.statusCode).toBe(400);
    }

    vi.spyOn(fs.promises, 'statfs').mockResolvedValue({
      bavail: 100n,
      bsize: 4096n,
    } as unknown as fs.BigIntStatsFs);

    const largeBody: PrepareRequest = {
      transfer_id: 'tx-no-space',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: 1024 * 1024,
      chunk_size: CHUNK_SIZE_BYTES,
      files: [{ file_id: 'f1', relative_path: 'big.bin', size: 1024 * 1024, mtime: 1000 }],
    };
    const c = await fetchChallenge(port);
    const res = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: largeBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(largeBody),
    });
    expect(res.statusCode).toBe(507);
  });

  it('uploads multi-chunk files atomically, validates token & SHA-256, resumes prepare without re-prompting, and handles 0-byte files', async () => {
    const chunkSize = 1024;
    const chunk0 = crypto.randomBytes(chunkSize);
    const chunk1 = crypto.randomBytes(300);
    const fullFile = Buffer.concat([chunk0, chunk1]);

    const prepBody: PrepareRequest = {
      transfer_id: 'tx-multi-1',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: fullFile.length,
      chunk_size: chunkSize,
      files: [
        { file_id: 'f-main', relative_path: 'sub/archive.bin', size: fullFile.length, mtime: 12345 },
        { file_id: 'f-empty', relative_path: 'sub/empty.txt', size: 0, mtime: 12345 },
      ],
    };

    let promptCount = 0;
    server.on('incoming_request', (prompt: IncomingPrompt) => {
      promptCount += 1;
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const c1 = await fetchChallenge(port);
    const prepRes1 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c1.nonce,
          receiverTlsFp: c1.receiver_tls_fp,
          transferId: prepBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });
    expect(prepRes1.statusCode).toBe(200);
    const prep1 = parseJson<PrepareResponse>(prepRes1);
    expect(prep1.status).toBe('accepted');
    expect(prep1.session_token).toBeTruthy();
    expect(prep1.resume_chunks).toEqual({ 'f-main': 0, 'f-empty': 0 });
    expect(promptCount).toBe(1);

    const token = prep1.session_token!;

    // Wrong bearer token -> 401
    const badTokRes = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f-main/chunks/0`,
      headers: {
        authorization: 'Bearer wrong-token',
        'x-chunk-sha256': sha256Hex(chunk0),
      },
      body: chunk0,
    });
    expect(badTokRes.statusCode).toBe(401);

    // Bad SHA-256 -> 422
    const badHashRes = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f-main/chunks/0`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-chunk-sha256': 'f'.repeat(64),
      },
      body: chunk0,
    });
    expect(badHashRes.statusCode).toBe(422);

    // Upload chunk 0 successfully
    const progressPromise = waitForEvent<{
      transferId: string;
      fileId: string;
      bytesTransferred: number;
      totalBytes: number;
    }>(server, 'transfer_progress');
    const put0Res = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f-main/chunks/0`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-chunk-sha256': sha256Hex(chunk0),
      },
      body: chunk0,
    });
    expect(put0Res.statusCode).toBe(200);
    expect(parseJson<{ file_finalized: boolean; transfer_completed: boolean }>(put0Res)).toEqual({
      status: 'ok',
      file_finalized: false,
      transfer_completed: false,
    });
    const progress = await progressPromise;
    expect(progress.bytesTransferred).toBe(chunkSize);
    expect(progress.totalBytes).toBe(fullFile.length);

    // Resume prepare on same active transfer_id -> ZERO second prompt, returns same token and resume_chunks: 1
    const c2 = await fetchChallenge(port);
    const prepRes2 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        'x-mlandrop-session-token': token,
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c2.nonce,
          receiverTlsFp: c2.receiver_tls_fp,
          transferId: prepBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });
    expect(prepRes2.statusCode).toBe(200);
    const prep2 = parseJson<PrepareResponse>(prepRes2);
    expect(prep2.session_token).toBe(token);
    expect(prep2.resume_chunks).toEqual({ 'f-main': 1, 'f-empty': 0 });
    expect(promptCount).toBe(1);

    // Upload chunk 1 -> atomically commits both main file and 0-byte file
    const completedPromise = waitForEvent<{
      transferId: string;
      kind: string;
      savedPaths?: string[];
    }>(server, 'transfer_completed');
    const put1Res = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f-main/chunks/1`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-chunk-sha256': sha256Hex(chunk1),
      },
      body: chunk1,
    });
    expect(put1Res.statusCode).toBe(200);
    const put1Json = parseJson<{
      status: string;
      file_finalized: boolean;
      transfer_completed: boolean;
      saved_path?: string;
    }>(put1Res);
    expect(put1Json.file_finalized).toBe(true);
    expect(put1Json.transfer_completed).toBe(true);

    const mainDest = path.join(downloadDir, 'sub', 'archive.bin');
    const emptyDest = path.join(downloadDir, 'sub', 'empty.txt');
    expect(fs.readFileSync(mainDest).equals(fullFile)).toBe(true);
    expect(fs.readFileSync(emptyDest)).toHaveLength(0);
    expect(fs.existsSync(path.join(downloadDir, '.mlandrop-tmp'))).toBe(false);

    const completed = await completedPromise;
    expect(completed.transferId).toBe('tx-multi-1');
    expect(completed.savedPaths).toEqual([mainDest, emptyDest]);
    expect(store.listHistory()[0].saved_paths).toEqual([mainDest, emptyDest]);
  });

  it('deletes .part staging files immediately on cancel', async () => {
    const chunk0 = crypto.randomBytes(512);
    const prepBody: PrepareRequest = {
      transfer_id: 'tx-cancel-1',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: 1024,
      chunk_size: 512,
      files: [{ file_id: 'f1', relative_path: 'partial.bin', size: 1024, mtime: 555 }],
    };

    server.on('incoming_request', (prompt: IncomingPrompt) => {
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const c = await fetchChallenge(port);
    const prepRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });
    const token = parseJson<PrepareResponse>(prepRes).session_token!;

    const putRes = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f1/chunks/0`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-chunk-sha256': sha256Hex(chunk0),
      },
      body: chunk0,
    });
    expect(putRes.statusCode).toBe(200);

    const partPath = path.join(downloadDir, '.mlandrop-tmp', 'tx-cancel-1', 'f1.part');
    expect(fs.existsSync(partPath)).toBe(true);

    const cancelledPromise = waitForEvent<{ transferId: string; reason?: string }>(
      server,
      'transfer_cancelled',
    );
    const cancelRes = await httpsRequest({
      port,
      method: 'POST',
      path: `/v1/transfers/${prepBody.transfer_id}/cancel`,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ transfer_id: prepBody.transfer_id, reason: 'user_aborted' }),
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(fs.existsSync(partPath)).toBe(false);
    expect(await cancelledPromise).toEqual({
      transferId: 'tx-cancel-1',
      reason: 'user_aborted',
    });
  });

  it('rejects /v1/auth/challenge with 429 when more than 1000 nonces are active', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 1001; i += 1) {
      const res = await httpsRequest({
        port,
        method: 'POST',
        path: '/v1/auth/challenge',
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 1000).every((code) => code === 200)).toBe(true);
    expect(statuses[1000]).toBe(429);
  });

  it('does not complete transfer or create 0-byte files when cancelled during finalize', async () => {
    const data = crypto.randomBytes(256);
    const prepBody: PrepareRequest = {
      transfer_id: 'tx-cancel-during-finalize',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: data.length,
      chunk_size: 512,
      files: [
        { file_id: 'f-main', relative_path: 'main.bin', size: data.length, mtime: 100 },
        { file_id: 'f-empty', relative_path: 'empty.txt', size: 0, mtime: 100 },
      ],
    };

    server.on('incoming_request', (prompt: IncomingPrompt) => {
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const c = await fetchChallenge(port);
    const prepRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });
    const token = parseJson<PrepareResponse>(prepRes).session_token!;

    const origFinalize = ChunkPartWriter.prototype.finalize;
    let notifyEnteredFinalize!: () => void;
    const enteredFinalize = new Promise<void>((resolve) => {
      notifyEnteredFinalize = resolve;
    });
    let releaseFinalize!: () => void;
    const finalizeGate = new Promise<void>((resolve) => {
      releaseFinalize = resolve;
    });

    vi.spyOn(ChunkPartWriter.prototype, 'finalize').mockImplementationOnce(async function (
      this: ChunkPartWriter,
    ) {
      notifyEnteredFinalize();
      await finalizeGate;
      return origFinalize.call(this);
    });

    const completedSpy = vi.fn();
    server.on('transfer_completed', completedSpy);
    const cancelledPromise = waitForEvent<{ transferId: string; reason?: string }>(
      server,
      'transfer_cancelled',
    );

    const putPromise = httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${prepBody.transfer_id}/files/f-main/chunks/0`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-chunk-sha256': sha256Hex(data),
      },
      body: data,
    });

    await enteredFinalize;
    const cancelPromise = server.cancelTransfer(prepBody.transfer_id, 'race_cancel');
    releaseFinalize();

    const [putRes] = await Promise.all([putPromise, cancelPromise]);
    expect(putRes.statusCode).toBe(409);
    expect(parseJson<{ error: string }>(putRes).error).toBe('transfer_cancelled');
    expect(fs.existsSync(path.join(downloadDir, 'empty.txt'))).toBe(false);
    expect(completedSpy).not.toHaveBeenCalled();
    expect(store.listHistory()).toHaveLength(0);
    expect(await cancelledPromise).toEqual({
      transferId: 'tx-cancel-during-finalize',
      reason: 'race_cancel',
    });
  });

  it('completes multi-file transfer exactly once when last files finalize concurrently', async () => {
    const dataA = crypto.randomBytes(256);
    const dataB = crypto.randomBytes(256);
    const prepBody: PrepareRequest = {
      transfer_id: 'tx-concurrent-finalize',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: dataA.length + dataB.length,
      chunk_size: 512,
      files: [
        { file_id: 'f-a', relative_path: 'a.bin', size: dataA.length, mtime: 200 },
        { file_id: 'f-b', relative_path: 'b.bin', size: dataB.length, mtime: 200 },
        { file_id: 'f-empty', relative_path: 'c.txt', size: 0, mtime: 200 },
      ],
    };

    server.on('incoming_request', (prompt: IncomingPrompt) => {
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const c = await fetchChallenge(port);
    const prepRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c.nonce,
          receiverTlsFp: c.receiver_tls_fp,
          transferId: prepBody.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });
    const token = parseJson<PrepareResponse>(prepRes).session_token!;

    const origFinalize = ChunkPartWriter.prototype.finalize;
    let enteredCount = 0;
    let releaseBoth!: () => void;
    const bothEntered = new Promise<void>((resolve) => {
      releaseBoth = resolve;
    });
    let zeroByteDelayed = false;

    vi.spyOn(ChunkPartWriter.prototype, 'finalize').mockImplementation(async function (
      this: ChunkPartWriter,
    ) {
      if (enteredCount < 2) {
        enteredCount += 1;
        if (enteredCount === 2) {
          releaseBoth();
        }
        await bothEntered;
        return origFinalize.call(this);
      }
      if (!zeroByteDelayed) {
        zeroByteDelayed = true;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return origFinalize.call(this);
    });

    const completedEvents: Array<{ savedPaths?: string[] }> = [];
    server.on('transfer_completed', (evt: { savedPaths?: string[] }) => {
      completedEvents.push(evt);
    });

    const [resA, resB] = await Promise.all([
      httpsRequest({
        port,
        method: 'PUT',
        path: `/v1/transfers/${prepBody.transfer_id}/files/f-a/chunks/0`,
        headers: {
          authorization: `Bearer ${token}`,
          'x-chunk-sha256': sha256Hex(dataA),
        },
        body: dataA,
      }),
      httpsRequest({
        port,
        method: 'PUT',
        path: `/v1/transfers/${prepBody.transfer_id}/files/f-b/chunks/0`,
        headers: {
          authorization: `Bearer ${token}`,
          'x-chunk-sha256': sha256Hex(dataB),
        },
        body: dataB,
      }),
    ]);

    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    const completionFlags = [
      parseJson<{ transfer_completed: boolean }>(resA).transfer_completed,
      parseJson<{ transfer_completed: boolean }>(resB).transfer_completed,
    ];
    expect(completionFlags.filter(Boolean)).toHaveLength(1);
    expect(completedEvents).toHaveLength(1);
    const expectedPaths = [
      path.join(downloadDir, 'a.bin'),
      path.join(downloadDir, 'b.bin'),
      path.join(downloadDir, 'c.txt'),
    ];
    expect(completedEvents[0].savedPaths).toEqual(expectedPaths);
    expect(store.listHistory()).toHaveLength(1);
    expect(store.listHistory()[0].saved_paths).toEqual(expectedPaths);
    expect(fs.readFileSync(expectedPaths[0]).equals(dataA)).toBe(true);
    expect(fs.readFileSync(expectedPaths[1]).equals(dataB)).toBe(true);
    expect(fs.readFileSync(expectedPaths[2])).toHaveLength(0);
  });

  it('rejects cross-sender transfer_id collision with 409 without clobbering active session', async () => {
    const senderData = crypto.randomBytes(128);
    let promptCount = 0;
    server.on('incoming_request', (prompt: IncomingPrompt) => {
      promptCount += 1;
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const senderPrep: PrepareRequest = {
      transfer_id: 'tx-collision-1',
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: senderData.length,
      chunk_size: 512,
      files: [{ file_id: 'f1', relative_path: 'sender.bin', size: senderData.length, mtime: 300 }],
    };
    const c1 = await fetchChallenge(port);
    const r1 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: c1.nonce,
          receiverTlsFp: c1.receiver_tls_fp,
          transferId: senderPrep.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(senderPrep),
    });
    expect(r1.statusCode).toBe(200);
    const token1 = parseJson<PrepareResponse>(r1).session_token!;
    expect(promptCount).toBe(1);

    const attackerPrep: PrepareRequest = {
      transfer_id: 'tx-collision-1',
      sender: toDeviceInfo(attackerIdentity, 'Attacker PC'),
      total_size: 16,
      chunk_size: 512,
      files: [{ file_id: 'f1', relative_path: 'attacker.bin', size: 16, mtime: 300 }],
    };
    const c2 = await fetchChallenge(port);
    const r2 = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: attackerIdentity,
          nonce: c2.nonce,
          receiverTlsFp: c2.receiver_tls_fp,
          transferId: attackerPrep.transfer_id,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(attackerPrep),
    });
    expect(r2.statusCode).toBe(409);
    expect(parseJson<{ error: string }>(r2).error).toBe('transfer_id_conflict');
    expect(promptCount).toBe(1);

    const putRes = await httpsRequest({
      port,
      method: 'PUT',
      path: `/v1/transfers/${senderPrep.transfer_id}/files/f1/chunks/0`,
      headers: {
        authorization: `Bearer ${token1}`,
        'x-chunk-sha256': sha256Hex(senderData),
      },
      body: senderData,
    });
    expect(putRes.statusCode).toBe(200);
    expect(parseJson<{ transfer_completed: boolean }>(putRes).transfer_completed).toBe(true);
    expect(fs.readFileSync(path.join(downloadDir, 'sender.bin')).equals(senderData)).toBe(true);
    expect(fs.existsSync(path.join(downloadDir, 'attacker.bin'))).toBe(false);
  });

  it('finalizes stranded already-complete .part files cleanly on resume prepare', async () => {
    const chunkSize = 512;
    const data = crypto.randomBytes(700);
    const chunk0 = data.subarray(0, chunkSize);
    const chunk1 = data.subarray(chunkSize);
    const mtime = 1_700_000_000_000;
    const transferId = 'tx-stranded-complete';

    // Simulate process crash right after the final chunk was written to .part/.part.meta
    // and before finalize() ran.
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      transferId,
      'f-stranded',
      'recovered/report.bin',
      data.length,
      mtime,
      chunkSize,
    );
    await writer.writeChunk(0, chunk0, sha256Hex(chunk0));
    await writer.writeChunk(1, chunk1, sha256Hex(chunk1));

    server.on('incoming_request', (prompt: IncomingPrompt) => {
      server.respondPrompt(prompt.transfer_id, {
        accepted: true,
        trust_sender: false,
        copy_text: false,
      });
    });

    const completedPromise = waitForEvent<{
      transferId: string;
      kind: string;
      savedPaths?: string[];
    }>(server, 'transfer_completed');

    const prepBody: PrepareRequest = {
      transfer_id: transferId,
      sender: toDeviceInfo(senderIdentity, 'Sender PC'),
      total_size: data.length,
      chunk_size: chunkSize,
      files: [
        {
          file_id: 'f-stranded',
          relative_path: 'recovered/report.bin',
          size: data.length,
          mtime,
        },
      ],
    };

    const challenge = await fetchChallenge(port);
    const prepRes = await httpsRequest({
      port,
      method: 'POST',
      path: '/v1/transfers/prepare',
      headers: {
        'content-type': 'application/json',
        ...buildAuthHeaders({
          sender: senderIdentity,
          nonce: challenge.nonce,
          receiverTlsFp: challenge.receiver_tls_fp,
          transferId,
          methodPath: 'POST /v1/transfers/prepare',
        }),
      },
      body: JSON.stringify(prepBody),
    });

    expect(prepRes.statusCode).toBe(200);
    const prep = parseJson<PrepareResponse>(prepRes);
    expect(prep.status).toBe('accepted');
    expect(prep.resume_chunks).toEqual({ 'f-stranded': 2 });

    const completed = await completedPromise;
    const expectedDest = path.join(downloadDir, 'recovered', 'report.bin');
    expect(completed.transferId).toBe(transferId);
    expect(completed.savedPaths).toEqual([expectedDest]);
    expect(fs.readFileSync(expectedDest).equals(data)).toBe(true);
    expect(fs.existsSync(path.join(downloadDir, '.mlandrop-tmp'))).toBe(false);
    expect(store.listHistory()[0].transfer_id).toBe(transferId);
  });
});
