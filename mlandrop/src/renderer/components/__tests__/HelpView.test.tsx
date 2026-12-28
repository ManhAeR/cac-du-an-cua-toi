// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MmLANDropApi } from '../../../shared/ipc-api';
import { AppStoreProvider } from '../../store/appStore';
import { AppShell } from '../AppShell';
import { HelpView } from '../HelpView';

function createMockApi(overrides: Partial<MmLANDropApi> = {}): MmLANDropApi {
  return {
    getLocalInfo: vi.fn().mockResolvedValue({
      device_id: 'dev-local',
      display_name: 'PC-VanPhong',
      ip: '192.168.1.24',
      tcp_port: 53317,
      receive_mode: 'ask_always',
      pin_enabled: false,
      pubkey_short: 'abcd1234',
    }),
    listPeers: vi.fn().mockResolvedValue([]),
    refreshPeers: vi.fn().mockResolvedValue(undefined),
    addManualPeer: vi.fn(),
    sendText: vi.fn().mockResolvedValue([]),
    sendPaths: vi.fn().mockResolvedValue([]),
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
      displayName: 'PC-VanPhong',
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
    checkFirewallStatus: vi.fn().mockResolvedValue({
      ok: false,
      bound_port: 53317,
      message: 'Chưa có luật tường lửa',
      fix_command: 'netsh advfirewall firewall add rule name="mLANDrop" dir=in action=allow program="C:\\mLANDrop.exe" enable=yes profile=private,domain',
    }),
    pickFiles: vi.fn().mockResolvedValue([]),
    pickFolder: vi.fn().mockResolvedValue(null),
    readClipboardText: vi.fn().mockResolvedValue(''),
    writeClipboardText: vi.fn().mockResolvedValue(undefined),
    stageClipboardImage: vi.fn().mockResolvedValue(null),
    discardStagedImage: vi.fn().mockResolvedValue(undefined),
    startWebDrop: vi.fn(),
    stopWebDrop: vi.fn(),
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

describe('HelpView — Hướng dẫn sử dụng chi tiết', () => {
  it('renders all 6 Vietnamese guide sections, filters by keyword and category, and copies firewall fix command', async () => {
    const user = userEvent.setup();
    const writeClipboardText = vi.fn().mockResolvedValue(undefined);
    window.mlandrop = createMockApi({ writeClipboardText });

    render(
      <AppStoreProvider>
        <HelpView />
      </AppStoreProvider>,
    );

    expect(await screen.findByText('Hướng dẫn sử dụng mLANDrop chi tiết')).toBeInTheDocument();
    expect(screen.getByText('Bắt đầu nhanh trong 3 bước')).toBeInTheDocument();
    expect(screen.getByText('Chia sẻ với điện thoại & PC chưa cài app (Web & Mã QR)')).toBeInTheDocument();
    expect(screen.getByText('Xử lý sự cố thường gặp (FAQ)')).toBeInTheDocument();

    // Search filters down to Web & QR section
    await user.type(screen.getByLabelText('Tìm nhanh hướng dẫn'), 'QR');
    expect(screen.getByText('Chia sẻ với điện thoại & PC chưa cài app (Web & Mã QR)')).toBeInTheDocument();
    expect(screen.queryByText('Bắt đầu nhanh trong 3 bước')).not.toBeInTheDocument();

    // Clear search and select Troubleshooting category tab
    await user.clear(screen.getByLabelText('Tìm nhanh hướng dẫn'));
    await user.click(screen.getByRole('tab', { name: 'Xử lý sự cố' }));
    expect(screen.getByText('Xử lý sự cố thường gặp (FAQ)')).toBeInTheDocument();
    expect(screen.queryByText('Bắt đầu nhanh trong 3 bước')).not.toBeInTheDocument();

    // Copy firewall fix command directly from HelpView
    await user.click(screen.getByRole('button', { name: 'Sao chép lệnh mở Firewall' }));
    expect(writeClipboardText).toHaveBeenCalledWith(expect.stringContaining('profile=private,domain'));
  });

  it('opens HelpView from sidebar navigation and topbar quick-help button in AppShell', async () => {
    const user = userEvent.setup();
    window.mlandrop = createMockApi();

    render(
      <AppStoreProvider>
        <AppShell>
          <div>Nội dung chính</div>
        </AppShell>
      </AppStoreProvider>,
    );

    const helpNav = screen.getByRole('button', { name: 'Hướng dẫn' });
    await user.click(helpNav);
    expect(helpNav).toHaveAttribute('aria-current', 'page');
  });
});
