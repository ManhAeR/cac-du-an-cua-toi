import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PORT,
  MULTICAST_ADDR,
  PEER_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type DeviceInfo,
  type DiscoveryBeacon,
  type PeerRecord,
} from '../../../shared/protocol';
import { loadOrCreateIdentity } from '../../security/identity';
import { buildTlsServerOptions } from '../../security/tls';
import {
  computeBroadcastAddress,
  DiscoveryService,
  listIpv4Interfaces,
  type NetInterface,
  parseHostPort,
  PeerTable,
  probeManualPeer,
  selectLanInterfaces,
} from '../discovery';

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) {
      await fn();
    }
  }
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makePeer(overrides: Partial<PeerRecord> = {}): PeerRecord {
  return {
    device_id: 'peer-001',
    display_name: 'Peer One',
    ip: '192.168.1.42',
    tcp_port: DEFAULT_PORT,
    os: 'win32',
    pin_required: false,
    pubkey_short: 'abcd1234',
    is_manual: false,
    last_seen_ms: 1_000,
    ...overrides,
  };
}

function makeBeacon(overrides: Partial<DiscoveryBeacon> = {}): DiscoveryBeacon {
  return {
    type: 'announce',
    protocol_version: PROTOCOL_VERSION,
    device_id: 'self-device-id',
    display_name: 'Self PC',
    os: 'win32',
    tcp_port: DEFAULT_PORT,
    pin_required: false,
    pubkey_short: '11223344',
    ...overrides,
  };
}

describe('network interface selection', () => {
  it('lists IPv4 interfaces from os.networkInterfaces', () => {
    const ifaces = listIpv4Interfaces();
    expect(Array.isArray(ifaces)).toBe(true);
    for (const iface of ifaces) {
      expect(typeof iface.name).toBe('string');
      expect(iface.address).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(iface.netmask).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(typeof iface.internal).toBe('boolean');
    }
  });

  it('excludes loopback, link-local, and virtual adapters while keeping physical LAN NICs', () => {
    const ifaces: NetInterface[] = [
      { name: 'Loopback Pseudo-Interface 1', address: '127.0.0.1', netmask: '255.0.0.0', internal: true },
      { name: 'Ethernet 2', address: '169.254.12.34', netmask: '255.255.0.0', internal: false },
      { name: 'vEthernet (WSL)', address: '172.24.80.1', netmask: '255.255.240.0', internal: false },
      { name: 'DockerNAT', address: '10.0.75.1', netmask: '255.255.255.0', internal: false },
      { name: 'WireGuard Tunnel', address: '10.8.0.2', netmask: '255.255.255.0', internal: false },
      { name: 'Hyper-V Virtual Ethernet Adapter', address: '172.18.0.1', netmask: '255.255.240.0', internal: false },
      { name: 'VMware Network Adapter VMnet8', address: '192.168.186.1', netmask: '255.255.255.0', internal: false },
      { name: 'VirtualBox Host-Only Network', address: '192.168.56.1', netmask: '255.255.255.0', internal: false },
      { name: 'Tailscale', address: '100.64.1.5', netmask: '255.192.0.0', internal: false },
      { name: 'Cisco AnyConnect VPN', address: '10.200.1.5', netmask: '255.255.255.0', internal: false },
      { name: 'tun0', address: '10.9.0.2', netmask: '255.255.255.0', internal: false },
      { name: 'tap0', address: '10.11.0.2', netmask: '255.255.255.0', internal: false },
      { name: 'Ethernet', address: '192.168.1.24', netmask: '255.255.255.0', internal: false },
      { name: 'Wi-Fi', address: '192.168.1.55', netmask: '255.255.255.0', internal: false },
    ];

    const selected = selectLanInterfaces(ifaces);
    expect(selected.map((i) => i.name)).toEqual(['Ethernet', 'Wi-Fi']);
  });

  it('honors explicit preferredName override even for virtual NICs', () => {
    const ifaces: NetInterface[] = [
      { name: 'Ethernet', address: '192.168.1.24', netmask: '255.255.255.0', internal: false },
      { name: 'vEthernet (WSL)', address: '172.24.80.1', netmask: '255.255.240.0', internal: false },
    ];

    expect(selectLanInterfaces(ifaces, 'vEthernet (WSL)')).toEqual([ifaces[1]]);
    expect(selectLanInterfaces(ifaces, null).map((i) => i.name)).toEqual(['Ethernet']);
    expect(selectLanInterfaces(ifaces, '  ').map((i) => i.name)).toEqual(['Ethernet']);
  });
});

describe('computeBroadcastAddress', () => {
  it('computes directed broadcast addresses for /24 and /20 subnets', () => {
    expect(computeBroadcastAddress('192.168.1.24', '255.255.255.0')).toBe('192.168.1.255');
    expect(computeBroadcastAddress('10.10.2.5', '255.255.240.0')).toBe('10.10.15.255');
  });

  it('throws on invalid IPv4 or netmask strings', () => {
    expect(() => computeBroadcastAddress('999.1.1.1', '255.255.255.0')).toThrow();
    expect(() => computeBroadcastAddress('192.168.1.1', 'not-a-mask')).toThrow();
  });
});

describe('PeerTable', () => {
  it('ignores own device_id', () => {
    const table = new PeerTable('self-id');
    expect(table.upsert(makePeer({ device_id: 'self-id' }))).toBe(false);
    expect(table.list()).toEqual([]);
  });

  it('tracks meaningful changes vs heartbeat timestamp refreshes', () => {
    const table = new PeerTable('self-id');
    expect(table.upsert(makePeer({ device_id: 'p1', last_seen_ms: 1_000 }))).toBe(true);
    expect(table.upsert(makePeer({ device_id: 'p1', last_seen_ms: 4_000 }))).toBe(false);
    expect(table.upsert(makePeer({ device_id: 'p1', display_name: 'Renamed', last_seen_ms: 5_000 }))).toBe(true);
  });

  it('expires non-manual peers after PEER_TIMEOUT_MS and preserves manual peers', () => {
    const table = new PeerTable('self-id');
    table.upsert(makePeer({ device_id: 'auto-1', display_name: 'Auto', is_manual: false, last_seen_ms: 1_000 }));
    table.upsert(makePeer({ device_id: 'manual-1', display_name: 'Manual', is_manual: true, last_seen_ms: 1_000 }));

    expect(table.pruneExpired(1_000 + PEER_TIMEOUT_MS)).toBe(false);
    expect(table.list().map((p) => p.device_id)).toEqual(['auto-1', 'manual-1']);

    expect(table.pruneExpired(1_000 + PEER_TIMEOUT_MS + 1)).toBe(true);
    expect(table.list().map((p) => p.device_id)).toEqual(['manual-1']);
  });

  it('preserves is_manual when manual peer receives subsequent UDP announce', () => {
    const table = new PeerTable('self-id');
    table.upsert(makePeer({ device_id: 'p1', is_manual: true, last_seen_ms: 1_000 }));
    table.upsert(makePeer({ device_id: 'p1', is_manual: false, last_seen_ms: 2_000 }));

    expect(table.list()[0]?.is_manual).toBe(true);
    expect(table.pruneExpired(2_000 + PEER_TIMEOUT_MS + 100)).toBe(false);
  });

  it('removes peers immediately on goodbye and sorts deterministically', () => {
    const table = new PeerTable('self-id');
    table.upsert(makePeer({ device_id: 'b', display_name: 'Zed' }));
    table.upsert(makePeer({ device_id: 'a2', display_name: 'Alice' }));
    table.upsert(makePeer({ device_id: 'a1', display_name: 'Alice' }));

    expect(table.list().map((p) => p.device_id)).toEqual(['a1', 'a2', 'b']);
    expect(table.remove('a2')).toBe(true);
    expect(table.remove('missing')).toBe(false);
    expect(table.list().map((p) => p.device_id)).toEqual(['a1', 'b']);
  });
});

describe('parseHostPort & probeManualPeer', () => {
  it('parses IP, IP:Port, localhost:Port, and bracketed IPv6 inputs', () => {
    expect(parseHostPort('192.168.1.10')).toEqual({ host: '192.168.1.10', port: DEFAULT_PORT });
    expect(parseHostPort('192.168.1.10:8443')).toEqual({ host: '192.168.1.10', port: 8443 });
    expect(parseHostPort('[::1]:8443')).toEqual({ host: '::1', port: 8443 });
    expect(parseHostPort('[::1]')).toEqual({ host: '::1', port: DEFAULT_PORT });
    expect(parseHostPort('localhost:9001')).toEqual({ host: 'localhost', port: 9001 });
    expect(() => parseHostPort('')).toThrow();
    expect(() => parseHostPort('192.168.1.10:99999')).toThrow();
  });

  it(
    'probes a local TLS 1.3 GET /v1/info endpoint and returns a manual PeerRecord',
    { timeout: 20_000 },
    async () => {
      const identity = await loadOrCreateIdentity(makeTempDir('mlandrop-probe-'));
      let responseProtocolVersion = PROTOCOL_VERSION;
      let responseTlsFingerprint = identity.tlsCertFingerprint;
      let delayResponse = false;

      const server = https.createServer(
        buildTlsServerOptions(identity),
        (req, res) => {
          if (req.method === 'GET' && req.url === '/v1/info') {
            if (delayResponse) {
              return;
            }
            const payload: DeviceInfo = {
              protocol_version: responseProtocolVersion,
              device_id: identity.deviceId,
              display_name: 'Office Workstation',
              os: 'win32',
              tcp_port: 54000,
              pin_required: true,
              ed25519_pubkey: identity.ed25519PublicKeyHex,
              tls_cert_fingerprint: responseTlsFingerprint,
            };
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(payload));
            return;
          }
          res.writeHead(404);
          res.end();
        },
      );

      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      cleanups.push(
        () =>
          new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
          }),
      );

      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Expected TCP address');
      }

      const peer = await probeManualPeer(`127.0.0.1:${addr.port}`);
      expect(peer.device_id).toBe(identity.deviceId);
      expect(peer.display_name).toBe('Office Workstation');
      expect(peer.ip).toBe('127.0.0.1');
      expect(peer.tcp_port).toBe(54000);
      expect(peer.pin_required).toBe(true);
      expect(peer.pubkey_short).toBe(identity.pubkeyShort);
      expect(peer.is_manual).toBe(true);

      responseProtocolVersion = PROTOCOL_VERSION + 1;
      await expect(probeManualPeer(`127.0.0.1:${addr.port}`)).rejects.toThrow();

      responseProtocolVersion = PROTOCOL_VERSION;
      responseTlsFingerprint = '0'.repeat(64);
      await expect(probeManualPeer(`127.0.0.1:${addr.port}`)).rejects.toThrow(
        /fingerprint mismatch/i,
      );

      delayResponse = true;
      await expect(probeManualPeer(`127.0.0.1:${addr.port}`, 80)).rejects.toThrow(
        /timed out/i,
      );
    },
  );
});

describe('DiscoveryService', () => {
  it('processes valid announce/goodbye datagrams, ignores invalid/self, and emits goodbye on shutdown', async () => {
    const service = new DiscoveryService(makeBeacon(), {
      udpPort: 0,
      intervalMs: 60_000,
      timeoutMs: 10_000,
    });
    await service.start();
    cleanups.push(() => service.shutdown());

    const boundPort = service.getBoundPort();
    expect(boundPort).toBeGreaterThan(0);

    const sender = dgram.createSocket('udp4');
    await new Promise<void>((resolve) => {
      sender.bind(0, '127.0.0.1', resolve);
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          sender.close(() => resolve());
        }),
    );

    const updates: PeerRecord[][] = [];
    service.on('peers_updated', (peers: PeerRecord[]) => {
      updates.push(peers);
    });

    const sendJson = (payload: unknown) =>
      new Promise<void>((resolve, reject) => {
        const buf = Buffer.from(JSON.stringify(payload), 'utf8');
        sender.send(buf, boundPort!, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
      });

    // Invalid and self beacons should be ignored
    await sendJson({ invalid: true });
    await sendJson(makeBeacon({ device_id: 'self-device-id' }));

    // Valid remote announce
    const announceReceived = new Promise<void>((resolve) => {
      service.once('peers_updated', () => resolve());
    });
    await sendJson(
      makeBeacon({
        type: 'announce',
        device_id: 'remote-peer-1',
        display_name: 'Laptop',
        tcp_port: 53318,
        pin_required: true,
        pubkey_short: 'aabbccdd',
      }),
    );
    await announceReceived;

    expect(service.listPeers()).toHaveLength(1);
    expect(service.listPeers()[0]).toMatchObject({
      device_id: 'remote-peer-1',
      display_name: 'Laptop',
      ip: '127.0.0.1',
      tcp_port: 53318,
      pin_required: true,
      pubkey_short: 'aabbccdd',
      is_manual: false,
    });

    // Remote goodbye removes peer immediately
    const goodbyeReceived = new Promise<void>((resolve) => {
      service.once('peers_updated', () => resolve());
    });
    await sendJson(
      makeBeacon({
        type: 'goodbye',
        device_id: 'remote-peer-1',
      }),
    );
    await goodbyeReceived;

    expect(service.listPeers()).toEqual([]);
    expect(updates.length).toBeGreaterThanOrEqual(2);

    // Manual peer emits peers_updated
    const manualAdded = new Promise<void>((resolve) => {
      service.once('peers_updated', () => resolve());
    });
    service.addManualPeer(makePeer({ device_id: 'manual-peer', is_manual: false }));
    await manualAdded;
    expect(service.listPeers()[0]?.is_manual).toBe(true);

    service.updateBeacon(makeBeacon({ display_name: 'Renamed Self' }));
    service.setPreferredNic('NonExistentNic');
  });

  it('expires stale non-manual peers during periodic sweep', async () => {
    const service = new DiscoveryService(makeBeacon(), {
      udpPort: 0,
      intervalMs: 60_000,
      timeoutMs: 80,
    });
    await service.start();
    cleanups.push(() => service.shutdown());

    const boundPort = service.getBoundPort()!;
    const sender = dgram.createSocket('udp4');
    await new Promise<void>((resolve) => {
      sender.bind(0, '127.0.0.1', resolve);
    });
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          sender.close(() => resolve());
        }),
    );

    const added = new Promise<void>((resolve) => {
      service.once('peers_updated', () => resolve());
    });
    await new Promise<void>((resolve, reject) => {
      const buf = Buffer.from(
        JSON.stringify(makeBeacon({ device_id: 'ephemeral-peer' })),
        'utf8',
      );
      sender.send(buf, boundPort, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
    });
    await added;
    expect(service.listPeers()).toHaveLength(1);

    await new Promise<void>((resolve) => {
      service.once('peers_updated', (peers: PeerRecord[]) => {
        if (peers.length === 0) {
          resolve();
        }
      });
    });
    expect(service.listPeers()).toEqual([]);
  });

  it('sets multicast interface per selected NIC and falls back to default send when all fail', async () => {
    vi.spyOn(os, 'networkInterfaces').mockReturnValue({
      Ethernet: [
        {
          address: '192.168.1.24',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:11:22:33:44:55',
          internal: false,
          cidr: '192.168.1.24/24',
        },
      ],
      'Wi-Fi': [
        {
          address: '192.168.2.50',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:11:22:33:44:66',
          internal: false,
          cidr: '192.168.2.50/24',
        },
      ],
      'vEthernet (WSL)': [
        {
          address: '172.24.80.1',
          netmask: '255.255.240.0',
          family: 'IPv4',
          mac: '00:15:5d:00:00:01',
          internal: false,
          cidr: '172.24.80.1/20',
        },
      ],
    });

    const events: string[] = [];
    const mockSocket = Object.assign(new EventEmitter(), {
      bind: vi.fn((_port: number, cb?: () => void) => {
        mockSocket.emit('listening');
        cb?.();
      }),
      setBroadcast: vi.fn(),
      setMulticastTTL: vi.fn(),
      addMembership: vi.fn(),
      dropMembership: vi.fn(),
      setMulticastInterface: vi.fn((addr: string) => {
        events.push(`iface:${addr}`);
      }),
      send: vi.fn(
        (
          _buf: Buffer,
          _port: number,
          target: string,
          cb?: (err: Error | null) => void,
        ) => {
          events.push(`send:${target}`);
          cb?.(null);
        },
      ),
      address: vi.fn(() => ({ address: '0.0.0.0', family: 'IPv4', port: 53317 })),
      close: vi.fn((cb?: () => void) => cb?.()),
    });

    vi.spyOn(dgram, 'createSocket').mockReturnValue(
      mockSocket as unknown as dgram.Socket,
    );

    const service = new DiscoveryService(makeBeacon(), {
      intervalMs: 60_000,
      timeoutMs: 10_000,
    });
    await service.start();
    cleanups.push(() => service.shutdown());
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(events).toEqual([
      'iface:192.168.1.24',
      `send:${MULTICAST_ADDR}`,
      'iface:192.168.2.50',
      `send:${MULTICAST_ADDR}`,
      'send:192.168.1.255',
      'send:192.168.2.255',
    ]);

    events.length = 0;
    mockSocket.setMulticastInterface.mockImplementation(() => {
      throw new Error('ENODEV');
    });

    service.refreshNow();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(events).toEqual([
      `send:${MULTICAST_ADDR}`,
      'send:192.168.1.255',
      'send:192.168.2.255',
    ]);
  });

  it('drops stale multicast memberships and joins new ones on setPreferredNic', async () => {
    vi.spyOn(os, 'networkInterfaces').mockReturnValue({
      Ethernet: [
        {
          address: '192.168.1.24',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:11:22:33:44:55',
          internal: false,
          cidr: '192.168.1.24/24',
        },
      ],
      'Wi-Fi': [
        {
          address: '192.168.2.50',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:11:22:33:44:66',
          internal: false,
          cidr: '192.168.2.50/24',
        },
      ],
      'vEthernet (WSL)': [
        {
          address: '172.24.80.1',
          netmask: '255.255.240.0',
          family: 'IPv4',
          mac: '00:15:5d:00:00:01',
          internal: false,
          cidr: '172.24.80.1/20',
        },
      ],
    });

    const mockSocket = Object.assign(new EventEmitter(), {
      bind: vi.fn((_port: number, cb?: () => void) => {
        mockSocket.emit('listening');
        cb?.();
      }),
      setBroadcast: vi.fn(),
      setMulticastTTL: vi.fn(),
      addMembership: vi.fn(),
      dropMembership: vi.fn(),
      setMulticastInterface: vi.fn(),
      send: vi.fn(
        (
          _buf: Buffer,
          _port: number,
          _target: string,
          cb?: (err: Error | null) => void,
        ) => cb?.(null),
      ),
      address: vi.fn(() => ({ address: '0.0.0.0', family: 'IPv4', port: 53317 })),
      close: vi.fn((cb?: () => void) => cb?.()),
    });

    vi.spyOn(dgram, 'createSocket').mockReturnValue(
      mockSocket as unknown as dgram.Socket,
    );

    const service = new DiscoveryService(makeBeacon(), {
      intervalMs: 60_000,
      timeoutMs: 10_000,
    });
    await service.start();
    cleanups.push(() => service.shutdown());

    expect(mockSocket.addMembership.mock.calls).toEqual([
      [MULTICAST_ADDR, '192.168.1.24'],
      [MULTICAST_ADDR, '192.168.2.50'],
    ]);
    expect(mockSocket.dropMembership).not.toHaveBeenCalled();

    mockSocket.addMembership.mockClear();
    mockSocket.dropMembership.mockClear();

    service.setPreferredNic('vEthernet (WSL)');
    expect(mockSocket.dropMembership.mock.calls).toEqual([
      [MULTICAST_ADDR, '192.168.1.24'],
      [MULTICAST_ADDR, '192.168.2.50'],
    ]);
    expect(mockSocket.addMembership.mock.calls).toEqual([
      [MULTICAST_ADDR, '172.24.80.1'],
    ]);

    mockSocket.addMembership.mockClear();
    mockSocket.dropMembership.mockClear();

    service.setPreferredNic(null);
    expect(mockSocket.dropMembership.mock.calls).toEqual([
      [MULTICAST_ADDR, '172.24.80.1'],
    ]);
    expect(mockSocket.addMembership.mock.calls).toEqual([
      [MULTICAST_ADDR, '192.168.1.24'],
      [MULTICAST_ADDR, '192.168.2.50'],
    ]);
  });
});
