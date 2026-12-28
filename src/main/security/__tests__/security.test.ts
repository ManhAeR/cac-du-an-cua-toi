import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSigningPayload,
  computePinProof,
  computeVerificationCode,
  derivePinSecret,
  NonceStore,
  verifyPinProof,
  verifySenderSignature,
} from '../auth';
import {
  deriveDeviceId,
  loadOrCreateIdentity,
  resolveDataDir,
} from '../identity';
import { buildTlsServerOptions, extractPeerCertFingerprint } from '../tls';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('identity', () => {
  it('resolves portable data dir when portable.flag exists', () => {
    const exeDir = makeTempDir('mlandrop-exe-portable-');
    const appDataDir = makeTempDir('mlandrop-appdata-');
    fs.writeFileSync(path.join(exeDir, 'portable.flag'), '');

    expect(resolveDataDir(exeDir, appDataDir)).toBe(path.join(exeDir, 'data'));
  });

  it('resolves standard app data dir when portable.flag is absent', () => {
    const exeDir = makeTempDir('mlandrop-exe-std-');
    const appDataDir = makeTempDir('mlandrop-appdata-');

    expect(resolveDataDir(exeDir, appDataDir)).toBe(
      path.join(appDataDir, 'mLANDrop'),
    );
  });

  it(
    'creates, persists atomically, and reloads identical device identity',
    { timeout: 20_000 },
    async () => {
      const dataDir = path.join(makeTempDir('mlandrop-id-'), 'nested');

      const first = await loadOrCreateIdentity(dataDir);
      const files = fs.readdirSync(dataDir);
      expect(files).toEqual(['identity.json']);

      expect(first.deviceId).toMatch(/^[0-9a-f]{16}$/);
      expect(first.deviceId).toBe(deriveDeviceId(first.ed25519PublicKeyHex));
      expect(first.pubkeyShort).toBe(first.ed25519PublicKeyHex.slice(0, 8));
      expect(first.tlsCertFingerprint).toMatch(/^[0-9a-f]{64}$/);

      const expectedFp = crypto
        .createHash('sha256')
        .update(new crypto.X509Certificate(first.tlsCertPem).raw)
        .digest('hex');
      expect(first.tlsCertFingerprint).toBe(expectedFp);

      const second = await loadOrCreateIdentity(dataDir);
      expect(second.deviceId).toBe(first.deviceId);
      expect(second.ed25519PublicKeyHex).toBe(first.ed25519PublicKeyHex);
      expect(second.pubkeyShort).toBe(first.pubkeyShort);
      expect(second.tlsCertPem).toBe(first.tlsCertPem);
      expect(second.tlsKeyPem).toBe(first.tlsKeyPem);
      expect(second.tlsCertFingerprint).toBe(first.tlsCertFingerprint);

      const payload = Buffer.from('reload-check', 'utf8');
      expect(second.sign(payload)).toBe(first.sign(payload));
    },
  );
});

describe('auth', () => {
  it(
    'verifies valid Ed25519 signatures and rejects spoofed deviceId, tampered payload, and malformed input',
    { timeout: 20_000 },
    async () => {
      const identity = await loadOrCreateIdentity(makeTempDir('mlandrop-sig-'));
      const payload = buildSigningPayload(
        'nonce-123',
        identity.tlsCertFingerprint,
        'transfer-abc',
        'POST /api/v1/transfer/prepare',
      );
      const otherPayload = buildSigningPayload(
        'nonce-123',
        identity.tlsCertFingerprint,
        'transfer-xyz',
        'POST /api/v1/transfer/prepare',
      );
      expect(payload.equals(otherPayload)).toBe(false);

      const signature = identity.sign(payload);
      expect(signature).toMatch(/^[0-9a-f]{128}$/);

      expect(
        verifySenderSignature(
          identity.ed25519PublicKeyHex,
          identity.deviceId,
          payload,
          signature,
        ),
      ).toBe(true);

      // Spoofed device_id must be rejected even with a valid signature
      expect(
        verifySenderSignature(
          identity.ed25519PublicKeyHex,
          '0000000000000000',
          payload,
          signature,
        ),
      ).toBe(false);

      // Tampered payload must be rejected
      expect(
        verifySenderSignature(
          identity.ed25519PublicKeyHex,
          identity.deviceId,
          otherPayload,
          signature,
        ),
      ).toBe(false);

      // Malformed hex inputs must return false cleanly
      expect(
        verifySenderSignature(
          'not-hex',
          identity.deviceId,
          payload,
          signature,
        ),
      ).toBe(false);
      expect(
        verifySenderSignature(
          identity.ed25519PublicKeyHex,
          identity.deviceId,
          payload,
          'zz' + signature.slice(2),
        ),
      ).toBe(false);
      expect(
        verifySenderSignature(
          identity.ed25519PublicKeyHex,
          identity.deviceId,
          payload,
          'abcd',
        ),
      ).toBe(false);
    },
  );

  it('enforces single-use and TTL expiration in NonceStore', () => {
    const store = new NonceStore(1_000);
    const issued = store.issue();
    expect(issued.nonce).toMatch(/^[0-9a-f]+$/);
    expect(issued.expiresAt).toBeGreaterThan(0);

    // Unknown nonce rejected
    expect(store.consume('deadbeef')).toBe(false);

    // First consume within TTL succeeds
    expect(store.consume(issued.nonce, issued.expiresAt - 1)).toBe(true);
    // Replay rejected
    expect(store.consume(issued.nonce, issued.expiresAt - 1)).toBe(false);

    // Expired nonce rejected
    const expiring = store.issue();
    expect(store.consume(expiring.nonce, expiring.expiresAt)).toBe(false);
    expect(store.consume(expiring.nonce, expiring.expiresAt - 10)).toBe(false);
  });

  it('computes deterministic 6-digit verification codes', () => {
    const codeA1 = computeVerificationCode('aa'.repeat(44), 'bb'.repeat(32));
    const codeA2 = computeVerificationCode('AA'.repeat(44), 'BB'.repeat(32));
    const codeB = computeVerificationCode('cc'.repeat(44), 'bb'.repeat(32));

    expect(codeA1).toMatch(/^\d{6}$/);
    expect(codeA2).toBe(codeA1);
    expect(codeB).toMatch(/^\d{6}$/);
    expect(codeB).not.toBe(codeA1);
  });

  it('verifies HMAC PIN proofs and rejects wrong or malformed inputs', () => {
    const pin = '482910';
    const secret = derivePinSecret(pin);
    expect(secret).toBe(
      crypto.createHash('sha256').update(`mlandrop-pin-v1:${pin}`).digest('hex'),
    );

    const nonce = 'nonce-xyz';
    const tlsFp = 'ab'.repeat(32);
    const proof = computePinProof(pin, nonce, tlsFp);
    expect(proof).toMatch(/^[0-9a-f]{64}$/);

    expect(verifyPinProof(secret, nonce, tlsFp, proof)).toBe(true);
    expect(verifyPinProof(secret, nonce, tlsFp, computePinProof('000000', nonce, tlsFp))).toBe(false);
    expect(verifyPinProof(secret, 'other-nonce', tlsFp, proof)).toBe(false);
    expect(verifyPinProof(secret, nonce, 'cd'.repeat(32), proof)).toBe(false);
    expect(verifyPinProof(secret, nonce, tlsFp, 'abcd')).toBe(false);
    expect(verifyPinProof(secret, nonce, tlsFp, 'zz'.repeat(32))).toBe(false);
    expect(verifyPinProof('bad-secret', nonce, tlsFp, proof)).toBe(false);
    expect(verifyPinProof(secret, nonce, tlsFp, proof.slice(0, 63))).toBe(false);
  });
});

describe('tls', () => {
  it(
    'builds TLS 1.3 options without mTLS and extracts matching peer cert fingerprint over loopback',
    { timeout: 20_000 },
    async () => {
      const identity = await loadOrCreateIdentity(makeTempDir('mlandrop-tls-'));
      const options = buildTlsServerOptions(identity);

      expect(options.minVersion).toBe('TLSv1.3');
      expect(options.maxVersion).toBe('TLSv1.3');
      expect(options.requestCert).toBe(false);
      expect(options.cert).toBe(identity.tlsCertPem);
      expect(options.key).toBe(identity.tlsKeyPem);

      const server = tls.createServer(options, (socket) => {
        socket.end('ok');
      });

      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });

      try {
        const address = server.address();
        if (!address || typeof address === 'string') {
          throw new Error('Expected TCP address');
        }

        const result = await new Promise<{ protocol: string | null; fingerprint: string }>(
          (resolve, reject) => {
            const client = tls.connect(
              {
                host: '127.0.0.1',
                port: address.port,
                rejectUnauthorized: false,
                minVersion: 'TLSv1.3',
                maxVersion: 'TLSv1.3',
              },
              () => {
                try {
                  resolve({
                    protocol: client.getProtocol(),
                    fingerprint: extractPeerCertFingerprint(client),
                  });
                } catch (error) {
                  reject(error);
                } finally {
                  client.end();
                }
              },
            );
            client.on('error', reject);
          },
        );

        expect(result.protocol).toBe('TLSv1.3');
        expect(result.fingerprint).toBe(identity.tlsCertFingerprint);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
    },
  );

  it('throws when peer TLS certificate is missing', () => {
    const fakeSocket = {
      getPeerCertificate: () => ({}),
    } as unknown as tls.TLSSocket;

    expect(() => extractPeerCertFingerprint(fakeSocket)).toThrow();
  });
});
