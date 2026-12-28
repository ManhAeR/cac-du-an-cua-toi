import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import os from 'node:os';
import type tls from 'node:tls';
import {
  DEFAULT_PORT,
  DISCOVERY_INTERVAL_MS,
  type DeviceInfo,
  type DiscoveryBeacon,
  MULTICAST_ADDR,
  PEER_TIMEOUT_MS,
  type PeerRecord,
  PROTOCOL_VERSION,
  validateDiscoveryBeacon,
} from '../../shared/protocol';
import { extractPeerCertFingerprint } from '../security/tls';

const VIRTUAL_ADAPTER_REGEX =
  /wsl|hyper-v|vethernet|docker|virtualbox|vmware|tailscale|wireguard|vpn|tun|tap/i;
const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
const EXPIRY_SWEEP_INTERVAL_MS = 2_000;
const MAX_INFO_RESPONSE_BYTES = 64 * 1024;

export interface NetInterface {
  name: string;
  address: string;
  netmask: string;
  internal: boolean;
}

export interface DiscoveryServiceOptions {
  preferredNic?: string | null;
  udpPort?: number;
  multicastAddr?: string;
  intervalMs?: number;
  timeoutMs?: number;
}

function isLinkLocalIpv4(address: string): boolean {
  return address.startsWith('169.254.');
}

function isLoopbackIpv4(address: string): boolean {
  return address.startsWith('127.');
}

function parseIpv4ToUint32(ip: string): number {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }

  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      throw new Error(`Invalid IPv4 octet "${part}" in ${ip}`);
    }
    const octet = Number(part);
    if (octet < 0 || octet > 255) {
      throw new Error(`Out-of-range IPv4 octet "${part}" in ${ip}`);
    }
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function uint32ToIpv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join('.');
}

/** Lists all active IPv4 network interfaces from the OS. */
export function listIpv4Interfaces(): NetInterface[] {
  const raw = os.networkInterfaces();
  const result: NetInterface[] = [];

  for (const [name, entries] of Object.entries(raw)) {
    if (!entries) {
      continue;
    }
    for (const entry of entries) {
      if (entry.family === 'IPv4') {
        result.push({
          name,
          address: entry.address,
          netmask: entry.netmask,
          internal: entry.internal,
        });
      }
    }
  }

  return result;
}

/**
 * Selects physical LAN IPv4 interfaces, filtering out loopback, link-local,
 * and virtual/VPN adapters unless an explicit preferredName override is given.
 */
export function selectLanInterfaces(
  ifaces: NetInterface[],
  preferredName?: string | null,
): NetInterface[] {
  if (typeof preferredName === 'string' && preferredName.trim().length > 0) {
    return ifaces.filter((iface) => iface.name === preferredName);
  }

  return ifaces.filter((iface) => {
    if (iface.internal || isLoopbackIpv4(iface.address) || isLinkLocalIpv4(iface.address)) {
      return false;
    }
    return !VIRTUAL_ADAPTER_REGEX.test(iface.name);
  });
}

/** Computes the directed IPv4 subnet broadcast address for an IP and netmask. */
export function computeBroadcastAddress(ip: string, netmask: string): string {
  const ipInt = parseIpv4ToUint32(ip);
  const maskInt = parseIpv4ToUint32(netmask);
  const broadcastInt = (ipInt | (~maskInt >>> 0)) >>> 0;
  return uint32ToIpv4(broadcastInt);
}

function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function hasPeerMetadataChanged(a: PeerRecord, b: PeerRecord): boolean {
  return (
    a.display_name !== b.display_name ||
    a.ip !== b.ip ||
    a.tcp_port !== b.tcp_port ||
    a.os !== b.os ||
    a.pin_required !== b.pin_required ||
    a.pubkey_short !== b.pubkey_short ||
    a.is_manual !== b.is_manual
  );
}

/** Tracks discovered and manually probed LAN peers with expiry pruning. */
export class PeerTable {
  private readonly selfDeviceId: string;
  private readonly peers = new Map<string, PeerRecord>();

  constructor(selfDeviceId: string) {
    this.selfDeviceId = selfDeviceId;
  }

  upsert(peer: PeerRecord): boolean {
    if (peer.device_id === this.selfDeviceId) {
      return false;
    }

    const existing = this.peers.get(peer.device_id);
    const nextRecord: PeerRecord = {
      ...peer,
      is_manual: Boolean(existing?.is_manual || peer.is_manual),
    };

    this.peers.set(peer.device_id, nextRecord);

    if (!existing) {
      return true;
    }
    return hasPeerMetadataChanged(existing, nextRecord);
  }

  remove(deviceId: string): boolean {
    return this.peers.delete(deviceId);
  }

  pruneExpired(nowMs: number, timeoutMs = PEER_TIMEOUT_MS): boolean {
    let changed = false;
    for (const [deviceId, peer] of this.peers) {
      if (!peer.is_manual && nowMs - peer.last_seen_ms > timeoutMs) {
        this.peers.delete(deviceId);
        changed = true;
      }
    }
    return changed;
  }

  list(): PeerRecord[] {
    return Array.from(this.peers.values())
      .map((peer) => ({ ...peer }))
      .sort(
        (a, b) =>
          compareStrings(a.display_name, b.display_name) ||
          compareStrings(a.device_id, b.device_id),
      );
  }
}

function parsePort(portStr: string): number {
  if (!/^\d+$/.test(portStr)) {
    throw new Error(`Invalid port: ${portStr}`);
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Port out of range: ${portStr}`);
  }
  return port;
}

/** Parses `IP`, `IP:Port`, `localhost:Port`, or `[IPv6]:Port` strings. */
export function parseHostPort(
  input: string,
  defaultPort = DEFAULT_PORT,
): { host: string; port: number } {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new Error('Host input cannot be empty');
  }

  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx <= 1) {
      throw new Error(`Invalid bracketed host: ${input}`);
    }
    const host = trimmed.slice(1, closeIdx);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length === 0) {
      return { host, port: defaultPort };
    }
    if (!rest.startsWith(':')) {
      throw new Error(`Invalid host:port syntax: ${input}`);
    }
    return { host, port: parsePort(rest.slice(1)) };
  }

  const firstColon = trimmed.indexOf(':');
  const lastColon = trimmed.lastIndexOf(':');

  if (firstColon === -1) {
    if (/[\s/]/.test(trimmed)) {
      throw new Error(`Invalid host: ${input}`);
    }
    return { host: trimmed, port: defaultPort };
  }

  if (firstColon !== lastColon) {
    // Bare IPv6 address without port brackets.
    if (/[\s/]/.test(trimmed)) {
      throw new Error(`Invalid host: ${input}`);
    }
    return { host: trimmed, port: defaultPort };
  }

  const host = trimmed.slice(0, firstColon);
  const portPart = trimmed.slice(firstColon + 1);
  if (host.length === 0 || /[\s/]/.test(host)) {
    throw new Error(`Invalid host: ${input}`);
  }

  return { host, port: parsePort(portPart) };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function validateDeviceInfo(raw: unknown): raw is DeviceInfo {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }

  const info = raw as Record<string, unknown>;
  if (info.protocol_version !== PROTOCOL_VERSION) {
    return false;
  }
  if (
    !isNonEmptyString(info.device_id) ||
    !isNonEmptyString(info.display_name) ||
    !isNonEmptyString(info.os) ||
    !isNonEmptyString(info.ed25519_pubkey) ||
    !isNonEmptyString(info.tls_cert_fingerprint)
  ) {
    return false;
  }
  if (
    typeof info.tcp_port !== 'number' ||
    !Number.isInteger(info.tcp_port) ||
    info.tcp_port < 1 ||
    info.tcp_port > 65535
  ) {
    return false;
  }
  if (typeof info.pin_required !== 'boolean') {
    return false;
  }

  return true;
}

/**
 * Probes a manually entered peer via TLS 1.3 `GET /v1/info` and verifies
 * protocol version and TLS certificate fingerprint.
 */
export function probeManualPeer(
  input: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<PeerRecord> {
  const { host, port } = parseHostPort(input, DEFAULT_PORT);

  return new Promise<PeerRecord>((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, peer?: PeerRecord) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
      } else if (peer) {
        resolve(peer);
      }
    };

    const req = https.request(
      {
        host,
        port,
        path: '/v1/info',
        method: 'GET',
        minVersion: 'TLSv1.3',
        maxVersion: 'TLSv1.3',
        rejectUnauthorized: false,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          finish(new Error(`Unexpected HTTP status ${res.statusCode ?? 'unknown'} from ${host}:${port}`));
          return;
        }

        let peerCertFingerprint: string;
        try {
          peerCertFingerprint = extractPeerCertFingerprint(res.socket as tls.TLSSocket);
        } catch (err) {
          res.resume();
          finish(err instanceof Error ? err : new Error(String(err)));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_INFO_RESPONSE_BYTES) {
            req.destroy();
            finish(new Error('Peer /v1/info response exceeded maximum size'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          try {
            const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (!validateDeviceInfo(parsed)) {
              finish(new Error('Invalid or incompatible peer DeviceInfo payload'));
              return;
            }
            if (parsed.tls_cert_fingerprint.toLowerCase() !== peerCertFingerprint.toLowerCase()) {
              finish(new Error('Peer TLS certificate fingerprint mismatch'));
              return;
            }

            finish(null, {
              device_id: parsed.device_id,
              display_name: parsed.display_name,
              ip: host,
              tcp_port: parsed.tcp_port,
              os: parsed.os,
              pin_required: parsed.pin_required,
              pubkey_short: parsed.ed25519_pubkey.slice(0, 8).toLowerCase(),
              is_manual: true,
              last_seen_ms: Date.now(),
            });
          } catch (err) {
            finish(err instanceof Error ? err : new Error(String(err)));
          }
        });

        res.on('error', (err) => finish(err));
      },
    );

    const timer = setTimeout(() => {
      const timeoutErr = new Error(`Manual peer probe timed out after ${timeoutMs}ms`);
      req.destroy(timeoutErr);
      finish(timeoutErr);
    }, timeoutMs);

    req.on('error', (err) => finish(err));
    req.end();
  });
}

/**
 * UDP multicast + directed subnet broadcast discovery service for LAN peers.
 */
export class DiscoveryService extends EventEmitter {
  private beacon: DiscoveryBeacon;
  private preferredNic: string | null;
  private readonly udpPort: number;
  private readonly multicastAddr: string;
  private readonly intervalMs: number;
  private readonly timeoutMs: number;
  private readonly peerTable: PeerTable;
  private readonly joinedInterfaces = new Set<string>();

  private socket: dgram.Socket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(initialBeacon: DiscoveryBeacon, options?: DiscoveryServiceOptions) {
    super();
    this.beacon = { ...initialBeacon, type: 'announce' };
    this.preferredNic = options?.preferredNic ?? null;
    this.udpPort = options?.udpPort ?? DEFAULT_PORT;
    this.multicastAddr = options?.multicastAddr ?? MULTICAST_ADDR;
    this.intervalMs = options?.intervalMs ?? DISCOVERY_INTERVAL_MS;
    this.timeoutMs = options?.timeoutMs ?? PEER_TIMEOUT_MS;
    this.peerTable = new PeerTable(initialBeacon.device_id);
  }

  private getSelectedInterfaces(): NetInterface[] {
    return selectLanInterfaces(listIpv4Interfaces(), this.preferredNic);
  }

  private getTargetPort(): number {
    if (this.udpPort > 0) {
      return this.udpPort;
    }
    if (this.socket) {
      return this.socket.address().port;
    }
    return this.udpPort;
  }

  private syncMulticastMemberships(): void {
    if (!this.socket) {
      return;
    }

    const selected = this.getSelectedInterfaces();
    const selectedAddresses = new Set(selected.map((iface) => iface.address));

    for (const addr of Array.from(this.joinedInterfaces)) {
      if (selectedAddresses.has(addr)) {
        continue;
      }
      try {
        this.socket.dropMembership(this.multicastAddr, addr);
      } catch {
        // Gracefully ignore multicast drop errors on stale/removed NICs.
      }
      this.joinedInterfaces.delete(addr);
    }

    for (const iface of selected) {
      if (this.joinedInterfaces.has(iface.address)) {
        continue;
      }
      try {
        this.socket.addMembership(this.multicastAddr, iface.address);
        this.joinedInterfaces.add(iface.address);
      } catch {
        // Gracefully ignore multicast errors on individual NICs.
      }
    }
  }

  private sendDatagram(
    socket: dgram.Socket,
    buffer: Buffer,
    port: number,
    target: string,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      try {
        socket.send(buffer, port, target, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  private async sendBeaconDatagrams(type: 'announce' | 'goodbye'): Promise<void> {
    const socket = this.socket;
    if (!socket) {
      return;
    }

    const payload: DiscoveryBeacon = { ...this.beacon, type };
    const buffer = Buffer.from(JSON.stringify(payload), 'utf8');
    const port = this.getTargetPort();
    const selectedIfaces = this.getSelectedInterfaces();
    const broadcastTargets = new Set<string>();

    let multicastSentOnSelectedNic = false;
    for (const iface of selectedIfaces) {
      try {
        socket.setMulticastInterface(iface.address);
        await this.sendDatagram(socket, buffer, port, this.multicastAddr);
        multicastSentOnSelectedNic = true;
      } catch {
        // Gracefully ignore multicast interface/send errors on individual NICs.
      }

      try {
        broadcastTargets.add(computeBroadcastAddress(iface.address, iface.netmask));
      } catch {
        // Ignore invalid interface address/netmask combinations.
      }
    }

    if (!multicastSentOnSelectedNic) {
      await this.sendDatagram(socket, buffer, port, this.multicastAddr);
    }

    const broadcastSends: Array<Promise<void>> = [];
    for (const target of broadcastTargets) {
      broadcastSends.push(this.sendDatagram(socket, buffer, port, target));
    }

    await Promise.all(broadcastSends);
  }

  private handleMessage(msg: Buffer, rinfo: dgram.RemoteInfo): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(msg.toString('utf8'));
    } catch {
      return;
    }

    if (!validateDiscoveryBeacon(parsed)) {
      return;
    }
    if (parsed.device_id === this.beacon.device_id) {
      return;
    }

    if (parsed.type === 'announce') {
      const changed = this.peerTable.upsert({
        device_id: parsed.device_id,
        display_name: parsed.display_name,
        ip: rinfo.address,
        tcp_port: parsed.tcp_port,
        os: parsed.os,
        pin_required: parsed.pin_required,
        pubkey_short: parsed.pubkey_short,
        is_manual: false,
        last_seen_ms: Date.now(),
      });
      if (changed) {
        this.emit('peers_updated', this.peerTable.list());
      }
      return;
    }

    if (parsed.type === 'goodbye') {
      if (this.peerTable.remove(parsed.device_id)) {
        this.emit('peers_updated', this.peerTable.list());
      }
    }
  }

  async start(): Promise<void> {
    if (this.socket) {
      return;
    }

    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('message', (msg, rinfo) => this.handleMessage(msg, rinfo));

    await new Promise<void>((resolve, reject) => {
      const onBindError = (err: Error) => {
        socket.removeListener('listening', onListening);
        try {
          socket.close();
        } catch {
          // Ignore close error on failed bind.
        }
        reject(err);
      };
      const onListening = () => {
        socket.removeListener('error', onBindError);
        resolve();
      };
      socket.once('error', onBindError);
      socket.once('listening', onListening);
      socket.bind(this.udpPort);
    });

    // Prevent unhandled socket error events after startup.
    socket.on('error', () => {});
    socket.setBroadcast(true);
    try {
      socket.setMulticastTTL(1);
    } catch {
      // Ignore if unsupported by platform/interface.
    }

    this.socket = socket;
    this.syncMulticastMemberships();
    this.refreshNow();

    this.heartbeatTimer = setInterval(() => {
      this.refreshNow();
    }, this.intervalMs);

    const sweepIntervalMs = Math.min(
      EXPIRY_SWEEP_INTERVAL_MS,
      Math.max(25, Math.floor(this.timeoutMs / 2)),
    );
    this.sweepTimer = setInterval(() => {
      if (this.peerTable.pruneExpired(Date.now(), this.timeoutMs)) {
        this.emit('peers_updated', this.peerTable.list());
      }
    }, sweepIntervalMs);
  }

  getBoundPort(): number | null {
    if (!this.socket) {
      return null;
    }
    return this.socket.address().port;
  }

  refreshNow(): void {
    void this.sendBeaconDatagrams('announce');
  }

  updateBeacon(beacon: DiscoveryBeacon): void {
    this.beacon = { ...beacon, type: 'announce' };
    this.refreshNow();
  }

  setPreferredNic(preferredNic?: string | null): void {
    this.preferredNic = preferredNic ?? null;
    this.syncMulticastMemberships();
    this.refreshNow();
  }

  addManualPeer(peer: PeerRecord): void {
    if (this.peerTable.upsert({ ...peer, is_manual: true })) {
      this.emit('peers_updated', this.peerTable.list());
    }
  }

  listPeers(): PeerRecord[] {
    return this.peerTable.list();
  }

  async shutdown(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }

    const socket = this.socket;
    if (!socket) {
      return;
    }

    await this.sendBeaconDatagrams('goodbye');
    this.socket = null;
    this.joinedInterfaces.clear();

    await new Promise<void>((resolve) => {
      socket.close(() => resolve());
    });
  }
}
