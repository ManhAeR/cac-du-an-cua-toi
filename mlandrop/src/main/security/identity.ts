import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import selfsigned from 'selfsigned';

const IDENTITY_FILENAME = 'identity.json';
const PORTABLE_FLAG_FILENAME = 'portable.flag';
const CERT_VALIDITY_DAYS = 3650;
const RSA_KEY_BITS = 2048;

export interface DeviceIdentity {
  deviceId: string;
  ed25519PublicKeyHex: string;
  pubkeyShort: string;
  tlsCertPem: string;
  tlsKeyPem: string;
  tlsCertFingerprint: string;
  sign(payload: Buffer): string;
}

interface PersistedIdentity {
  deviceId: string;
  ed25519PublicKeyHex: string;
  ed25519PrivateKeyHex: string;
  tlsCertPem: string;
  tlsKeyPem: string;
  tlsCertFingerprint: string;
}

export function resolveRuntimePaths(
  appExePath: string,
  env: NodeJS.ProcessEnv = process.env,
): { exeDir: string; exePath: string } {
  const portableDir = env.PORTABLE_EXECUTABLE_DIR?.trim() || undefined;
  const portableExe = env.PORTABLE_EXECUTABLE_FILE?.trim() || undefined;
  return {
    exeDir: portableDir || path.dirname(appExePath),
    exePath: portableExe || appExePath,
  };
}

export function resolveDataDir(exeDir: string, appDataDir: string): string {
  if (fs.existsSync(path.join(exeDir, PORTABLE_FLAG_FILENAME))) {
    return path.join(exeDir, 'data');
  }
  return path.join(appDataDir, 'mLANDrop');
}

export function deriveDeviceId(ed25519PublicKeyHex: string): string {
  const spkiDer = Buffer.from(ed25519PublicKeyHex, 'hex');
  return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
}

function computeCertFingerprint(certPem: string): string {
  const cert = new crypto.X509Certificate(certPem);
  return crypto.createHash('sha256').update(cert.raw).digest('hex');
}

function generateTlsCertificate(
  commonName: string,
): Promise<{ cert: string; private: string }> {
  return new Promise((resolve, reject) => {
    selfsigned.generate(
      [{ name: 'commonName', value: commonName }],
      {
        keySize: RSA_KEY_BITS,
        algorithm: 'sha256',
        days: CERT_VALIDITY_DAYS,
        extensions: [
          { name: 'basicConstraints', cA: false },
          {
            name: 'keyUsage',
            digitalSignature: true,
            keyEncipherment: true,
          },
        ],
      },
      (err, result) => {
        if (err) {
          reject(err);
          return;
        }
        resolve({ cert: result.cert, private: result.private });
      },
    );
  });
}

function buildDeviceIdentity(
  ed25519PublicKeyHex: string,
  privateKey: crypto.KeyObject,
  tlsCertPem: string,
  tlsKeyPem: string,
): DeviceIdentity {
  const normalizedPubkey = ed25519PublicKeyHex.toLowerCase();
  const deviceId = deriveDeviceId(normalizedPubkey);
  const tlsCertFingerprint = computeCertFingerprint(tlsCertPem);

  return {
    deviceId,
    ed25519PublicKeyHex: normalizedPubkey,
    pubkeyShort: normalizedPubkey.slice(0, 8),
    tlsCertPem,
    tlsKeyPem,
    tlsCertFingerprint,
    sign(payload: Buffer): string {
      return crypto.sign(null, payload, privateKey).toString('hex');
    },
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function loadPersistedIdentity(identityPath: string): DeviceIdentity {
  const parsed: unknown = JSON.parse(fs.readFileSync(identityPath, 'utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid identity file: ${identityPath}`);
  }

  const record = parsed as Record<string, unknown>;
  if (
    !isNonEmptyString(record.ed25519PublicKeyHex) ||
    !isNonEmptyString(record.ed25519PrivateKeyHex) ||
    !isNonEmptyString(record.tlsCertPem) ||
    !isNonEmptyString(record.tlsKeyPem)
  ) {
    throw new Error(`Incomplete identity file: ${identityPath}`);
  }

  const privateKey = crypto.createPrivateKey({
    key: Buffer.from(record.ed25519PrivateKeyHex, 'hex'),
    format: 'der',
    type: 'pkcs8',
  });

  return buildDeviceIdentity(
    record.ed25519PublicKeyHex,
    privateKey,
    record.tlsCertPem,
    record.tlsKeyPem,
  );
}

function writeFileAtomically(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(
    dir,
    `${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );

  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw error;
  }
}

export async function loadOrCreateIdentity(
  dataDir: string,
): Promise<DeviceIdentity> {
  const identityPath = path.join(dataDir, IDENTITY_FILENAME);
  if (fs.existsSync(identityPath)) {
    return loadPersistedIdentity(identityPath);
  }

  fs.mkdirSync(dataDir, { recursive: true });

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const ed25519PublicKeyHex = publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('hex');
  const ed25519PrivateKeyHex = privateKey
    .export({ type: 'pkcs8', format: 'der' })
    .toString('hex');
  const deviceId = deriveDeviceId(ed25519PublicKeyHex);

  const pems = await generateTlsCertificate(deviceId);
  const identity = buildDeviceIdentity(
    ed25519PublicKeyHex,
    privateKey,
    pems.cert,
    pems.private,
  );

  const persisted: PersistedIdentity = {
    deviceId: identity.deviceId,
    ed25519PublicKeyHex: identity.ed25519PublicKeyHex,
    ed25519PrivateKeyHex,
    tlsCertPem: identity.tlsCertPem,
    tlsKeyPem: identity.tlsKeyPem,
    tlsCertFingerprint: identity.tlsCertFingerprint,
  };

  writeFileAtomically(identityPath, JSON.stringify(persisted, null, 2));
  return identity;
}
