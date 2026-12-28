import crypto from 'node:crypto';
import type tls from 'node:tls';
import type { DeviceIdentity } from './identity';

export function buildTlsServerOptions(identity: DeviceIdentity): tls.TlsOptions {
  return {
    key: identity.tlsKeyPem,
    cert: identity.tlsCertPem,
    minVersion: 'TLSv1.3',
    maxVersion: 'TLSv1.3',
    requestCert: false,
  };
}

export function extractPeerCertFingerprint(socket: tls.TLSSocket): string {
  const peerCert = socket.getPeerCertificate(true);
  if (!peerCert || !peerCert.raw || peerCert.raw.length === 0) {
    throw new Error('Peer TLS certificate is missing');
  }
  return crypto.createHash('sha256').update(peerCert.raw).digest('hex');
}
