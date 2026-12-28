import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROTOCOL_VERSION,
  type AppSettings,
  type DeviceInfo,
  type PeerRecord,
} from '../../shared/protocol';
import { derivePinSecretV2 } from '../security/auth';
import { resolveRuntimePaths, type DeviceIdentity } from '../security/identity';
import { AppStore } from '../storage/db';
import { AppController } from '../ipc';
import { buildFirewallFixCommand, diagnoseFirewall } from '../network/firewall';

const tempDirs: string[] = [];

function createTempStore(): AppStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-ipc-test-'));
  tempDirs.push(dir);
  return new AppStore(dir, path.join(dir, 'downloads'));
}

function createFakeIdentity(): DeviceIdentity {
  return {
    deviceId: '0123456789abcdef',
    ed25519PublicKeyHex: 'a'.repeat(88),
    pubkeyShort: 'aaaaaaaa',
    tlsCertPem: 'FAKE-CERT',
    tlsKeyPem: 'FAKE-KEY',
    tlsCertFingerprint: 'f'.repeat(64),
    sign: () => '0'.repeat(128),
  };
}

class FakeDiscovery extends EventEmitter {
  updateBeacon = vi.fn();
  setPreferredNic = vi.fn();
  refreshNow = vi.fn();
  addManualPeer = vi.fn();
  listPeers = vi.fn<() => PeerRecord[]>(() => []);
}

class FakeServer extends EventEmitter {
  boundPort = 53317;
  respondPrompt = vi.fn(() => true);
  cancelTransfer = vi.fn(async () => undefined);
}

class FakeClient extends EventEmitter {
  sendText = vi.fn(async () => ['tx-1']);
  sendPaths = vi.fn(async () => ['tx-2']);
  resumeSession = vi.fn(async () => undefined);
  cancelTransfer = vi.fn(async () => undefined);
}

function createHarness() {
  const store = createTempStore();
  const identity = createFakeIdentity();
  const discovery = new FakeDiscovery();
  const server = new FakeServer();
  const client = new FakeClient();
  const emitEvent = vi.fn();
  const writeClipboard = vi.fn();
  const readClipboard = vi.fn(() => 'clip-text');
  const openPath = vi.fn(async () => undefined);
  const onSettingsUpdated = vi.fn<(settings: AppSettings) => void>();

  const controller = new AppController({
    identity,
    store,
    discovery: discovery as never,
    server: server as never,
    client: client as never,
    exePath: 'C:\\Apps\\mLANDrop\\mLANDrop.exe',
    emitEvent,
    readClipboard,
    writeClipboard,
    openPath,
    onSettingsUpdated,
  });

  return {
    store,
    identity,
    discovery,
    server,
    client,
    emitEvent,
    writeClipboard,
    readClipboard,
    openPath,
    onSettingsUpdated,
    controller,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('firewall diagnostics', () => {
  it('buildFirewallFixCommand targets profile=private,domain and never public', () => {
    const exePath = 'C:\\Program Files\\mLANDrop\\mLANDrop.exe';
    const cmd = buildFirewallFixCommand(exePath);

    expect(cmd).toContain('netsh advfirewall firewall add rule');
    expect(cmd).toContain('name="mLANDrop"');
    expect(cmd).toContain(`program="${exePath}"`);
    expect(cmd).toContain('profile=private,domain');
    expect(cmd.toLowerCase()).not.toContain('public');
  });

  it('diagnoseFirewall returns ok=true when rule exists without requiring admin', async () => {
    const runner = vi.fn(async () => ({
      code: 0,
      stdout: [
        'Rule Name: mLANDrop',
        'Enabled: Yes',
        'Direction: In',
        'Profiles: Private,Domain',
        'Action: Allow',
      ].join('\n'),
    }));

    const status = await diagnoseFirewall(53317, 'C:\\mLANDrop.exe', runner);

    expect(runner).toHaveBeenCalledWith('netsh', [
      'advfirewall',
      'firewall',
      'show',
      'rule',
      'name=mLANDrop',
    ]);
    expect(status).toEqual({ ok: true, bound_port: 53317 });
  });

  it('diagnoseFirewall returns ok=false with fix_command when rule is missing', async () => {
    const runner = vi.fn(async () => ({
      code: 1,
      stdout: 'No rules match the specified criteria.',
    }));

    const status = await diagnoseFirewall(53317, 'C:\\mLANDrop.exe', runner);

    expect(status.ok).toBe(false);
    expect(status.bound_port).toBe(53317);
    expect(status.fix_command).toContain('profile=private,domain');
    expect(status.fix_command?.toLowerCase()).not.toContain('public');
  });

  it('diagnoseFirewall returns ok=false with fix_command when port is unbound', async () => {
    const runner = vi.fn(async () => ({
      code: 0,
      stdout: 'Rule Name: mLANDrop\nEnabled: Yes\nAction: Allow',
    }));

    const status = await diagnoseFirewall(0, 'C:\\mLANDrop.exe', runner);

    expect(status.ok).toBe(false);
    expect(status.bound_port).toBe(0);
    expect(status.message).toBeTruthy();
    expect(status.fix_command).toContain('profile=private,domain');
    expect(runner).not.toHaveBeenCalled();
  });

  it('diagnoseFirewall returns ok=false for outbound-only and Public-only rules', async () => {
    const outboundRunner = vi.fn(async () => ({
      code: 0,
      stdout: [
        'Rule Name: mLANDrop',
        'Enabled: Yes',
        'Direction: Out',
        'Profiles: Private,Domain',
        'Action: Allow',
      ].join('\n'),
    }));
    const outboundStatus = await diagnoseFirewall(53317, 'C:\\mLANDrop.exe', outboundRunner);
    expect(outboundStatus.ok).toBe(false);
    expect(outboundStatus.fix_command).toContain('profile=private,domain');

    const publicOnlyRunner = vi.fn(async () => ({
      code: 0,
      stdout: [
        'Rule Name: mLANDrop',
        'Enabled: Yes',
        'Direction: In',
        'Profiles: Public',
        'Action: Allow',
      ].join('\n'),
    }));
    const publicOnlyStatus = await diagnoseFirewall(53317, 'C:\\mLANDrop.exe', publicOnlyRunner);
    expect(publicOnlyStatus.ok).toBe(false);
    expect(publicOnlyStatus.fix_command).toContain('profile=private,domain');
  });

  it('diagnoseFirewall returns ok=true if at least one rule block is enabled inbound allow on Private/Domain', async () => {
    const multiRuleRunner = vi.fn(async () => ({
      code: 0,
      stdout: [
        'Rule Name: mLANDrop',
        'Enabled: No',
        'Direction: In',
        'Profiles: Public',
        'Action: Block',
        '',
        'Rule Name: mLANDrop',
        'Enabled: Yes',
        'Direction: In',
        'Profiles: Private',
        'Action: Allow',
      ].join('\n'),
    }));

    const status = await diagnoseFirewall(53317, 'C:\\mLANDrop.exe', multiRuleRunner);
    expect(status).toEqual({ ok: true, bound_port: 53317 });
  });

  it('resolveRuntimePaths prefers PORTABLE_EXECUTABLE_DIR and PORTABLE_EXECUTABLE_FILE', () => {
    const tempExe = 'C:\\Users\\Alice\\AppData\\Local\\Temp\\1234\\mLANDrop.exe';
    expect(resolveRuntimePaths(tempExe, {})).toEqual({
      exeDir: path.dirname(tempExe),
      exePath: tempExe,
    });

    const portableDir = 'D:\\USB\\mLANDrop';
    const portableExe = 'D:\\USB\\mLANDrop\\mLANDrop-portable.exe';
    expect(
      resolveRuntimePaths(tempExe, {
        PORTABLE_EXECUTABLE_DIR: portableDir,
        PORTABLE_EXECUTABLE_FILE: portableExe,
      }),
    ).toEqual({
      exeDir: portableDir,
      exePath: portableExe,
    });
  });
});

describe('AppController', () => {
  it('updateSettings hashes newPin, redacts pinSecretHex, and updates discovery pin_required', () => {
    const { controller, store, discovery, onSettingsUpdated, identity } = createHarness();

    const updated = controller.updateSettings({
      pinEnabled: true,
      newPin: '4829',
      displayName: 'Desk PC',
    });

    const stored = store.getSettings();
    expect(stored.pinEnabled).toBe(true);
    expect(stored.pinSaltHex).toBeTruthy();
    expect(stored.pinSecretHex).toBe(derivePinSecretV2('4829', stored.pinSaltHex!));
    expect(stored.pinSecretHex).not.toBe('4829');
    expect(updated.pinSaltHex).toBeUndefined();

    expect(updated.pinEnabled).toBe(true);
    expect(updated.pinSecretHex).toBeUndefined();
    expect(controller.getSettings().pinSecretHex).toBeUndefined();

    expect(discovery.updateBeacon).toHaveBeenCalledWith({
      type: 'announce',
      protocol_version: PROTOCOL_VERSION,
      device_id: identity.deviceId,
      display_name: 'Desk PC',
      os: process.platform,
      tcp_port: 53317,
      pin_required: true,
      pubkey_short: identity.pubkeyShort,
    });
    expect(onSettingsUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        pinEnabled: true,
        displayName: 'Desk PC',
      }),
    );
    expect(onSettingsUpdated.mock.calls[0][0].pinSecretHex).toBeUndefined();
    expect('pinSecretHex' in updated).toBe(false);
  });

  it('auto-copies received text to clipboard when copyText is true and emits transfer:completed', () => {
    const { server, emitEvent, writeClipboard } = createHarness();
    const sender: DeviceInfo = {
      protocol_version: PROTOCOL_VERSION,
      device_id: 'fedcba9876543210',
      display_name: 'Laptop',
      os: 'win32',
      tcp_port: 53317,
      pin_required: false,
      ed25519_pubkey: 'b'.repeat(88),
      tls_cert_fingerprint: 'c'.repeat(64),
    };

    server.emit('transfer_completed', {
      transferId: 'tx-text-1',
      kind: 'text',
      text: 'Xin chào mLANDrop',
      copyText: true,
      sender,
    });

    expect(writeClipboard).toHaveBeenCalledWith('Xin chào mLANDrop');
    expect(emitEvent).toHaveBeenCalledWith(
      'transfer:completed',
      expect.objectContaining({
        direction: 'received',
        transferId: 'tx-text-1',
        kind: 'text',
        text: 'Xin chào mLANDrop',
        copyText: true,
        sender,
      }),
    );
  });

  it('forwards security:key_mismatch from server to emitEvent', () => {
    const { server, emitEvent } = createHarness();
    const payload = {
      deviceId: 'fedcba9876543210',
      displayName: 'Spoofed Laptop',
      ip: '192.168.1.50',
    };

    server.emit('key_mismatch', payload);

    expect(emitEvent).toHaveBeenCalledWith('security:key_mismatch', payload);
  });

  it('updateSettings does not call discovery.updateBeacon when server boundPort is 0', () => {
    const { controller, server, discovery } = createHarness();
    server.boundPort = 0;

    controller.updateSettings({ displayName: 'Unbound PC' });

    expect(discovery.updateBeacon).not.toHaveBeenCalled();
  });

  it('openFolder rejects paths outside downloadDir and never creates them', async () => {
    const { controller, store, openPath } = createHarness();
    const outsideDir = path.join(
      path.dirname(store.getSettings().downloadDir),
      'outside-dir',
    );

    await expect(controller.openFolder(outsideDir)).rejects.toThrow(
      /inside the download directory/i,
    );
    expect(fs.existsSync(outsideDir)).toBe(false);
    expect(openPath).not.toHaveBeenCalled();
  });

  it('openFolder opens the parent directory when given a file inside downloadDir', async () => {
    const { controller, store, openPath } = createHarness();
    const downloadDir = store.getSettings().downloadDir;
    const nestedDir = path.join(downloadDir, 'sub');
    fs.mkdirSync(nestedDir, { recursive: true });
    const receivedFile = path.join(nestedDir, 'demo.exe');
    fs.writeFileSync(receivedFile, 'MZ');

    await controller.openFolder(receivedFile);

    expect(openPath).toHaveBeenCalledWith(fs.realpathSync(nestedDir));
  });

  it('openFolder creates and opens default downloadDir when called without targetPath', async () => {
    const { controller, store, openPath } = createHarness();
    const downloadDir = store.getSettings().downloadDir;
    expect(fs.existsSync(downloadDir)).toBe(false);

    await controller.openFolder();

    expect(fs.existsSync(downloadDir)).toBe(true);
    expect(openPath).toHaveBeenCalledWith(path.resolve(downloadDir));
  });
});
