// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MmLANDropApi, MmLANDropEventMap } from '../../../shared/ipc-api';
import type { PeerRecord, TrustedPeer } from '../../../shared/protocol';
import { getDroppedFilePaths } from '../../lib/ipc';
import { AppStoreProvider } from '../../store/appStore';
import { SendView } from '../SendView';
import { TransferBar } from '../TransferBar';

function createMockApi(overrides: Partial<MmLANDropApi> = {}): MmLANDropApi {
  return {
    getLocalInfo: vi.fn().mockResolvedValue({
      device_id: 'dev-local',
      display_name: 'May-Cua-Toi',
      ip: '192.168.1.10',
      tcp_port: 53317,
      receive_mode: 'ask_always',
      pin_enabled: false,
      pubkey_short: 'abcd1234',
    }),
    listPeers: vi.fn().mockResolvedValue([]),
    refreshPeers: vi.fn().mockResolvedValue(undefined),
    addManualPeer: vi.fn(),
    sendText: vi.fn().mockResolvedValue(['tx-1', 'tx-2']),
    sendPaths: vi.fn().mockResolvedValue(['tx-file-1']),
    respondIncoming: vi.fn().mockResolvedValue(true),
    cancelTransfer: vi.fn().mockResolvedValue(undefined),
    resumeTransfer: vi.fn().mockResolvedValue(undefined),
    dismissInterrupted: vi.fn().mockResolvedValue(true),
    listInterrupted: vi.fn().mockResolvedValue([]),
    listHistory: vi.fn().mockResolvedValue([]),
    listTrustedPeers: vi.fn().mockResolvedValue([]),
    removeTrustedPeer: vi.fn().mockResolvedValue(true),
    getSettings: vi.fn().mockResolvedValue({
      displayName: 'May-Cua-Toi',
      downloadDir: 'C:\\Downloads',
      receiveMode: 'ask_always',
      pinEnabled: false,
      autoCopyTrustedText: true,
      globalHotkey: 'CommandOrControl+Shift+L',
      closeToTray: true,
    }),
    updateSettings: vi.fn(),
    listNetworkInterfaces: vi.fn().mockResolvedValue([]),
    openFolder: vi.fn().mockResolvedValue(undefined),
    checkFirewallStatus: vi.fn().mockResolvedValue({ ok: true, bound_port: 53317 }),
    pickFiles: vi.fn().mockResolvedValue([]),
    pickFolder: vi.fn().mockResolvedValue(null),
    readClipboardText: vi.fn().mockResolvedValue(''),
    writeClipboardText: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(() => () => {}),
    ...overrides,
  };
}

const PEER_KETOAN: PeerRecord = {
  device_id: 'dev-ketoan',
  display_name: 'PC-KeToan',
  ip: '192.168.1.20',
  tcp_port: 53317,
  os: 'win32',
  pin_required: true,
  pubkey_short: '1111aaaa',
  is_manual: false,
  last_seen_ms: Date.now(),
};

const PEER_AN: PeerRecord = {
  device_id: 'dev-an',
  display_name: 'Laptop-An',
  ip: '192.168.1.21',
  tcp_port: 53317,
  os: 'win32',
  pin_required: false,
  pubkey_short: '2222bbbb',
  is_manual: false,
  last_seen_ms: Date.now(),
};

describe('SendView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    delete window.mlandrop;
  });

  it('prompts for PIN only for untrusted PIN-required peers and submits pins map', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([PEER_KETOAN, PEER_AN]),
      listTrustedPeers: vi.fn().mockResolvedValue([]),
    });
    window.mlandrop = api;

    render(
      <AppStoreProvider>
        <SendView />
      </AppStoreProvider>,
    );

    const ketoanCard = await screen.findByText('PC-KeToan');
    const anCard = await screen.findByText('Laptop-An');

    await user.click(ketoanCard);
    await user.click(anCard);

    const textarea = screen.getByPlaceholderText('Nhập hoặc dán văn bản tại đây...');
    await user.type(textarea, 'Xin chào');

    await user.click(screen.getByRole('button', { name: 'Gửi tới 2 máy' }));

    // PIN dialog should ask ONLY for PC-KeToan, never for Laptop-An.
    const pinInput = await screen.findByLabelText(/PIN cho PC-KeToan/i);
    expect(screen.queryByLabelText(/PIN cho Laptop-An/i)).not.toBeInTheDocument();
    expect(api.sendText).not.toHaveBeenCalled();

    await user.type(pinInput, '4829');
    await user.click(screen.getByRole('button', { name: /Xác nhận gửi/i }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledTimes(1);
    });
    expect(api.sendText).toHaveBeenCalledWith(
      ['dev-ketoan', 'dev-an'],
      'Xin chào',
      { 'dev-ketoan': '4829' },
    );
  });

  it('bypasses PIN prompt when a PIN-required peer is already trusted', async () => {
    const user = userEvent.setup();
    const trustedKetoan: TrustedPeer = {
      device_id: 'dev-ketoan',
      ed25519_pubkey: 'pub-key-ketoan',
      tls_cert_fingerprint: 'fp-ketoan',
      display_name: 'PC-KeToan',
      trusted_at: Date.now() - 10_000,
    };
    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([PEER_KETOAN]),
      listTrustedPeers: vi.fn().mockResolvedValue([trustedKetoan]),
      sendText: vi.fn().mockResolvedValue(['tx-trusted']),
    });
    window.mlandrop = api;

    render(
      <AppStoreProvider>
        <SendView />
      </AppStoreProvider>,
    );

    const ketoanCard = await screen.findByText('PC-KeToan');
    expect(screen.getByText(/Tin cậy/)).toBeInTheDocument();

    await user.click(ketoanCard);
    await user.type(
      screen.getByPlaceholderText('Nhập hoặc dán văn bản tại đây...'),
      'Báo cáo quý',
    );
    await user.click(screen.getByRole('button', { name: 'Gửi tới 1 máy' }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByLabelText(/PIN cho PC-KeToan/i)).not.toBeInTheDocument();
    expect(api.sendText).toHaveBeenCalledWith(['dev-ketoan'], 'Báo cáo quý', undefined);
  });

  it('retries a non-interrupted transfer inline when transfer:pin_required fires', async () => {
    const user = userEvent.setup();
    const listeners = new Map<keyof MmLANDropEventMap, Array<(payload: unknown) => void>>();
    const onMock = vi.fn(<K extends keyof MmLANDropEventMap>(
      channel: K,
      listener: (payload: MmLANDropEventMap[K]) => void,
    ) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener as (payload: unknown) => void);
      listeners.set(channel, list);
      return () => {
        const current = listeners.get(channel) ?? [];
        listeners.set(
          channel,
          current.filter((item) => item !== listener),
        );
      };
    });

    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([PEER_AN]),
      listInterrupted: vi.fn().mockResolvedValue([]),
      sendText: vi
        .fn()
        .mockResolvedValueOnce(['tx-stale-pin'])
        .mockResolvedValueOnce(['tx-retry-ok']),
      on: onMock,
    });
    window.mlandrop = api;

    render(
      <AppStoreProvider>
        <SendView />
      </AppStoreProvider>,
    );

    const anCard = await screen.findByText('Laptop-An');
    await user.click(anCard);
    await user.type(
      screen.getByPlaceholderText('Nhập hoặc dán văn bản tại đây...'),
      'Ghi chú mật',
    );
    await user.click(screen.getByRole('button', { name: 'Gửi tới 1 máy' }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledWith(['dev-an'], 'Ghi chú mật', undefined);
    });

    act(() => {
      for (const listener of listeners.get('transfer:pin_required') ?? []) {
        listener({
          transferId: 'tx-stale-pin',
          peerDeviceId: 'dev-an',
          reason: 'pin_required',
        });
      }
    });

    const retryInput = await screen.findByLabelText(/Nhập lại PIN cho Laptop-An/i);
    await user.type(retryInput, '9912');
    await user.click(screen.getByRole('button', { name: 'Thử lại với PIN' }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledTimes(2);
    });
    expect(api.sendText).toHaveBeenLastCalledWith(
      ['dev-an'],
      'Ghi chú mật',
      { 'dev-an': '9912' },
    );
    expect(screen.queryByLabelText(/Nhập lại PIN cho Laptop-An/i)).not.toBeInTheDocument();
  });

  it('displays ETA as -- instead of 0 giây when speedBps is 0 and transfer is incomplete', async () => {
    const listeners = new Map<keyof MmLANDropEventMap, Array<(payload: unknown) => void>>();
    const onMock = vi.fn(<K extends keyof MmLANDropEventMap>(
      channel: K,
      listener: (payload: MmLANDropEventMap[K]) => void,
    ) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener as (payload: unknown) => void);
      listeners.set(channel, list);
      return () => {};
    });

    const api = createMockApi({ on: onMock });
    window.mlandrop = api;

    render(
      <AppStoreProvider>
        <TransferBar />
      </AppStoreProvider>,
    );

    act(() => {
      for (const listener of listeners.get('transfer:progress') ?? []) {
        listener({
          direction: 'sent',
          transferId: 'tx-zero-speed',
          fileId: 'file-1',
          fileName: 'archive.zip',
          peerName: 'Laptop-An',
          bytesTransferred: 1024,
          totalBytes: 10_240,
          speedBps: 0,
        });
      }
    });

    expect(await screen.findByText('Còn lại: --')).toBeInTheDocument();
    expect(screen.queryByText('Còn lại: 0 giây')).not.toBeInTheDocument();
  });

  it('retries pin_required using authoritative peerDeviceId even when backend returns fewer transferIds', async () => {
    const user = userEvent.setup();
    const listeners = new Map<keyof MmLANDropEventMap, Array<(payload: unknown) => void>>();
    const onMock = vi.fn(<K extends keyof MmLANDropEventMap>(
      channel: K,
      listener: (payload: MmLANDropEventMap[K]) => void,
    ) => {
      const list = listeners.get(channel) ?? [];
      list.push(listener as (payload: unknown) => void);
      listeners.set(channel, list);
      return () => {};
    });

    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([PEER_AN, { ...PEER_KETOAN, pin_required: false }]),
      sendText: vi
        .fn()
        .mockResolvedValueOnce(['tx-only-second'])
        .mockResolvedValueOnce(['tx-retry-second']),
      on: onMock,
    });
    window.mlandrop = api;

    render(
      <AppStoreProvider>
        <SendView />
      </AppStoreProvider>,
    );

    await user.click(await screen.findByText('Laptop-An'));
    await user.click(await screen.findByText('PC-KeToan'));
    await user.type(
      screen.getByPlaceholderText('Nhập hoặc dán văn bản tại đây...'),
      'Gửi lại đúng máy',
    );
    await user.click(screen.getByRole('button', { name: 'Gửi tới 2 máy' }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledTimes(1);
    });

    act(() => {
      for (const listener of listeners.get('transfer:pin_required') ?? []) {
        listener({
          transferId: 'tx-only-second',
          peerDeviceId: 'dev-ketoan',
          reason: 'pin_required',
        });
      }
    });

    const retryInput = await screen.findByLabelText(/Nhập lại PIN cho PC-KeToan/i);
    await user.type(retryInput, '1234');
    await user.click(screen.getByRole('button', { name: 'Thử lại với PIN' }));

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledTimes(2);
    });
    expect(api.sendText).toHaveBeenLastCalledWith(
      ['dev-ketoan'],
      'Gửi lại đúng máy',
      { 'dev-ketoan': '1234' },
    );
  });

  it('getDroppedFilePaths prefers window.mlandrop.getPathForFile over legacy File.path', () => {
    const getPathForFile = vi.fn((file: File) => `C:\\sandbox-safe\\${file.name}`);
    window.mlandrop = createMockApi({ getPathForFile });

    const dropped = new File(['hello'], 'bao-cao.pdf', { type: 'application/pdf' });
    Object.defineProperty(dropped, 'path', { value: 'C:\\legacy\\bao-cao.pdf' });

    const result = getDroppedFilePaths([dropped]);

    expect(getPathForFile).toHaveBeenCalledWith(dropped);
    expect(result).toEqual(['C:\\sandbox-safe\\bao-cao.pdf']);
  });
});
