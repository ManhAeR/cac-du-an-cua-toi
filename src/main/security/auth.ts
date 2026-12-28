import crypto from 'node:crypto';
import { NONCE_TTL_MS } from '../../shared/protocol';
import { deriveDeviceId } from './identity';

const HEX_PATTERN = /^[0-9a-fA-F]+$/;
const ED25519_SIGNATURE_BYTES = 64;
const SHA256_BYTES = 32;
const NONCE_BYTES = 32;
const PIN_SALT_BYTES = 16;
const PIN_SECRET_PREFIX = 'landrop-pin-v1:';
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

function isValidHex(value: string, expectedBytes?: number): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length % 2 !== 0) {
    return false;
  }
  if (expectedBytes !== undefined && value.length !== expectedBytes * 2) {
    return false;
  }
  return HEX_PATTERN.test(value);
}

export function buildSigningPayload(
  nonce: string,
  receiverTlsFp: string,
  transferId: string,
  methodPath: string,
): Buffer {
  const canonical = JSON.stringify([
    'landrop-sig-v1',
    nonce,
    receiverTlsFp.toLowerCase(),
    transferId,
    methodPath,
  ]);
  return Buffer.from(canonical, 'utf8');
}

export function verifySenderSignature(
  ed25519PubkeyHex: string,
  deviceId: string,
  payload: Buffer,
  signatureHex: string,
): boolean {
  if (
    !isValidHex(ed25519PubkeyHex) ||
    !isValidHex(signatureHex, ED25519_SIGNATURE_BYTES)
  ) {
    return false;
  }

  try {
    if (deviceId !== deriveDeviceId(ed25519PubkeyHex)) {
      return false;
    }

    const publicKey = crypto.createPublicKey({
      key: Buffer.from(ed25519PubkeyHex, 'hex'),
      format: 'der',
      type: 'spki',
    });

    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return false;
    }

    return crypto.verify(
      null,
      payload,
      publicKey,
      Buffer.from(signatureHex, 'hex'),
    );
  } catch {
    return false;
  }
}

export function computeVerificationCode(
  senderPubkeyHex: string,
  receiverTlsFp: string,
): string {
  const digest = crypto
    .createHash('sha256')
    .update(
      `landrop-sas-v1\n${senderPubkeyHex.toLowerCase()}\n${receiverTlsFp.toLowerCase()}`,
      'utf8',
    )
    .digest();
  const numeric = digest.readUInt32BE(0) % 1_000_000;
  return numeric.toString().padStart(6, '0');
}

export function generatePinSalt(): string {
  return crypto.randomBytes(PIN_SALT_BYTES).toString('hex');
}

export function derivePinSecret(pin: string): string {
  return crypto
    .createHash('sha256')
    .update(`${PIN_SECRET_PREFIX}${pin}`, 'utf8')
    .digest('hex');
}

export function derivePinSecretV2(pin: string, saltHex: string): string {
  if (!isValidHex(saltHex, PIN_SALT_BYTES)) {
    throw new Error('Invalid PIN salt hex');
  }
  return crypto
    .scryptSync(pin, Buffer.from(saltHex, 'hex'), SHA256_BYTES, SCRYPT_PARAMS)
    .toString('hex');
}

export function computePinProof(
  pin: string,
  nonce: string,
  receiverTlsFp: string,
  pinSaltHex?: string,
): string {
  const secret =
    pinSaltHex && isValidHex(pinSaltHex, PIN_SALT_BYTES)
      ? derivePinSecretV2(pin, pinSaltHex)
      : derivePinSecret(pin);
  return crypto
    .createHmac('sha256', secret)
    .update(`${nonce}:${receiverTlsFp}`, 'utf8')
    .digest('hex');
}

export function verifyPinProof(
  storedPinSecretHex: string,
  nonce: string,
  receiverTlsFp: string,
  proofHex: string,
): boolean {
  if (
    !isValidHex(storedPinSecretHex, SHA256_BYTES) ||
    !isValidHex(proofHex, SHA256_BYTES)
  ) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', storedPinSecretHex.toLowerCase())
    .update(`${nonce}:${receiverTlsFp}`, 'utf8')
    .digest();
  const actual = Buffer.from(proofHex, 'hex');

  if (expected.length !== actual.length) {
    return false;
  }

  return crypto.timingSafeEqual(expected, actual);
}

export class NonceStore {
  private readonly ttlMs: number;
  private readonly entries = new Map<string, number>();

  constructor(ttlMs = NONCE_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  private prune(nowMs: number): void {
    for (const [nonce, expiresAt] of this.entries) {
      if (expiresAt <= nowMs) {
        this.entries.delete(nonce);
      }
    }
  }

  issue(): { nonce: string; expiresAt: number } {
    const nowMs = Date.now();
    this.prune(nowMs);
    const nonce = crypto.randomBytes(NONCE_BYTES).toString('hex');
    const expiresAt = nowMs + this.ttlMs;
    this.entries.set(nonce, expiresAt);
    return { nonce, expiresAt };
  }

  consume(nonce: string, nowMs = Date.now()): boolean {
    this.prune(nowMs);
    const expiresAt = this.entries.get(nonce);
    if (expiresAt === undefined) {
      return false;
    }
    this.entries.delete(nonce);
    return expiresAt > nowMs;
  }
}
