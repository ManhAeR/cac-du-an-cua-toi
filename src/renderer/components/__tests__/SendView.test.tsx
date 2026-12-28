import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LandropApi } from '../../../shared/ipc-api';
import type { PeerRecord, TrustedPeer } from '../../../shared/protocol';
import { AppStoreProvider } from '../../store/appStore';
import { SendView } from '../SendView';

function createMockApi(overrides: Partial<LandropApi> = {}): LandropApi {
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
    delete window.landrop;
  });

  it('prompts for PIN only for untrusted PIN-required peers and submits pins map', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([PEER_KETOAN, PEER_AN]),
      listTrustedPeers: vi.fn().mockResolvedValue([]),
    });
    window.landrop = api;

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
    window.landrop = api;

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
});
