// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MmLANDropApi } from '../../../shared/ipc-api';
import type { HistoryEntry, TrustedPeer } from '../../../shared/protocol';
import { generateQrMatrix, generateQrSvgDataUrl } from '../../lib/qr';
import { AppStoreProvider } from '../../store/appStore';
import { HistoryView } from '../HistoryView';
import { SendView } from '../SendView';
import { TrustedPeersView } from '../TrustedPeersView';

function createMockApi(overrides: Partial<MmLANDropApi> = {}): MmLANDropApi {
  return {
    getLocalInfo: vi.fn().mockResolvedValue({
      device_id: 'dev-local',
      display_name: 'PC-Cua-Toi',
      ip: '192.168.1.10',
      tcp_port: 53317,
      receive_mode: 'ask_always',
      pin_enabled: false,
      pubkey_short: 'abcd1234',
    }),
    listPeers: vi.fn().mockResolvedValue([]),
    refreshPeers: vi.fn().mockResolvedValue(undefined),
    addManualPeer: vi.fn(),
    sendText: vi.fn().mockResolvedValue(['tx-1']),
    sendPaths: vi.fn().mockResolvedValue(['tx-file-1']),
    respondIncoming: vi.fn().mockResolvedValue(true),
    cancelTransfer: vi.fn().mockResolvedValue(undefined),
    pauseTransfer: vi.fn().mockResolvedValue(true),
    resumeTransfer: vi.fn().mockResolvedValue(undefined),
    dismissInterrupted: vi.fn().mockResolvedValue(true),
    listInterrupted: vi.fn().mockResolvedValue([]),
    listHistory: vi.fn().mockResolvedValue([]),
    clearHistory: vi.fn().mockResolvedValue(undefined),
    deleteHistoryEntry: vi.fn().mockResolvedValue(true),
    listTrustedPeers: vi.fn().mockResolvedValue([]),
    renameTrustedPeer: vi.fn().mockResolvedValue(true),
    removeTrustedPeer: vi.fn().mockResolvedValue(true),
    getSettings: vi.fn().mockResolvedValue({
      displayName: 'PC-Cua-Toi',
      downloadDir: 'C:\\Users\\Test\\Downloads\\mLANDrop',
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
    stageClipboardImage: vi.fn().mockResolvedValue({
      filePath: 'C:\\Temp\\anh-chup.png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      size: 2048,
      name: 'anh-chup.png',
    }),
    discardStagedImage: vi.fn().mockResolvedValue(undefined),
    startWebDrop: vi.fn().mockResolvedValue({
      active: true,
      url: 'http://192.168.1.10:55123/w/abcdef123456',
      pin: '4829',
      expires_at: Date.now() + 900_000,
      received_count: 0,
      shared_files: [],
    }),
    stopWebDrop: vi.fn().mockResolvedValue({
      active: false,
      received_count: 0,
      shared_files: [],
    }),
    getWebDropStatus: vi.fn().mockResolvedValue({
      active: false,
      received_count: 0,
      shared_files: [],
    }),
    addWebDropFiles: vi.fn(),
    on: vi.fn(() => () => {}),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  delete window.mlandrop;
  vi.restoreAllMocks();
});

describe('v1.1 & v2.0 UI features', () => {
  it('generates offline QR SVG matrices for LAN URLs', () => {
    const url = 'http://192.168.1.10:55123/w/0123456789abcdef01234567';
    const matrix = generateQrMatrix(url);
    expect(matrix.length).toBeGreaterThanOrEqual(29);
    expect(matrix.length).toBe(matrix[0].length);
    const dataUrl = generateQrSvgDataUrl(url);
    expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
  });

  it('filters, searches and clears history entries in HistoryView', async () => {
    const user = userEvent.setup();
    const entries: HistoryEntry[] = [
      {
        id: 'h-1',
        transfer_id: 'tx-1',
        direction: 'sent',
        peer_device_id: 'dev-a',
        peer_name: 'PC-KeToan',
        kind: 'text',
        summary: 'Link họp tuần này',
        text_content: 'https://meet.local/123',
        total_size: 22,
        status: 'completed',
        created_at: Date.now(),
      },
      {
        id: 'h-2',
        transfer_id: 'tx-2',
        direction: 'received',
        peer_device_id: 'dev-b',
        peer_name: 'Laptop-An',
        kind: 'files',
        summary: 'bao-cao.xlsx',
        saved_paths: ['C:\\Downloads\\bao-cao.xlsx'],
        total_size: 4096,
        status: 'completed',
        created_at: Date.now(),
      },
    ];
    const clearHistory = vi.fn().mockResolvedValue(undefined);
    window.mlandrop = createMockApi({
      listHistory: vi.fn().mockResolvedValue(entries),
      clearHistory,
    });

    render(
      <AppStoreProvider>
        <HistoryView />
      </AppStoreProvider>,
    );

    expect(await screen.findByText('Link họp tuần này')).toBeInTheDocument();
    expect(screen.getByText('bao-cao.xlsx')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Tìm kiếm lịch sử'), 'KeToan');
    expect(screen.getByText('Link họp tuần này')).toBeInTheDocument();
    expect(screen.queryByText('bao-cao.xlsx')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xóa tất cả' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận xóa hết' }));
    expect(clearHistory).toHaveBeenCalledTimes(1);
  });

  it('edits trusted peer alias in TrustedPeersView', async () => {
    const user = userEvent.setup();
    const trusted: TrustedPeer[] = [
      {
        device_id: 'dev-1',
        ed25519_pubkey: 'pub',
        tls_cert_fingerprint: 'fp',
        display_name: 'DESKTOP-8K291A',
        trusted_at: Date.now(),
      },
    ];
    const renameTrustedPeer = vi.fn().mockResolvedValue(true);
    window.mlandrop = createMockApi({
      listTrustedPeers: vi.fn().mockResolvedValue(trusted),
      renameTrustedPeer,
    });

    render(
      <AppStoreProvider>
        <TrustedPeersView />
      </AppStoreProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Đặt biệt danh' }));
    await user.type(screen.getByLabelText(/Biệt danh cho DESKTOP-8K291A/i), 'Máy Kế Toán');
    await user.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(renameTrustedPeer).toHaveBeenCalledWith('dev-1', 'Máy Kế Toán');
  });

  it('stages clipboard image with thumbnail preview and opens Quick Web Drop QR modal in SendView', async () => {
    const user = userEvent.setup();
    const startWebDrop = vi.fn().mockResolvedValue({
      active: true,
      url: 'http://192.168.1.10:55123/w/abcdef123456',
      pin: '4829',
      expires_at: Date.now() + 900_000,
      received_count: 0,
      shared_files: [],
    });
    window.mlandrop = createMockApi({ startWebDrop });

    render(
      <AppStoreProvider>
        <SendView />
      </AppStoreProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Dán ảnh' }));
    expect(await screen.findByAltText('anh-chup.png')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Web & QR' }));
    await user.click(screen.getByRole('button', { name: 'Bật phiên Web & Tạo mã QR' }));
    expect(startWebDrop).toHaveBeenCalledTimes(1);
    expect(await screen.findByAltText('Mã QR kết nối mLANDrop Web')).toBeInTheDocument();
    expect(screen.getByText('4829')).toBeInTheDocument();
  });
});
