// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MmLANDropApi } from '../../../shared/ipc-api';
import type { HistoryEntry, PeerRecord } from '../../../shared/protocol';
import { AppShell } from '../AppShell';
import { ChatView } from '../ChatView';
import { CommandPalette } from '../CommandPalette';
import { MiniDropView } from '../MiniDropView';
import { AppStoreProvider, useAppStore } from '../../store/appStore';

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
      app_version: '2.5.0',
    }),
    listPeers: vi.fn().mockResolvedValue([]),
    refreshPeers: vi.fn().mockResolvedValue(undefined),
    addManualPeer: vi.fn(),
    sendText: vi.fn().mockResolvedValue(['tx-1']),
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
      themeMode: 'light',
      accentTheme: 'blue',
    }),
    updateSettings: vi.fn().mockImplementation(async (patch) => ({
      displayName: 'May-Cua-Toi',
      downloadDir: 'C:\\Downloads',
      receiveMode: 'ask_always',
      pinEnabled: false,
      autoCopyTrustedText: true,
      globalHotkey: 'CommandOrControl+Shift+L',
      closeToTray: true,
      themeMode: 'light',
      accentTheme: 'blue',
      ...patch,
    })),
    listNetworkInterfaces: vi.fn().mockResolvedValue([]),
    openFolder: vi.fn().mockResolvedValue(undefined),
    checkFirewallStatus: vi.fn().mockResolvedValue({ ok: true, bound_port: 53317 }),
    pickFiles: vi.fn().mockResolvedValue([]),
    pickFolder: vi.fn().mockResolvedValue(null),
    readClipboardText: vi.fn().mockResolvedValue(''),
    writeClipboardText: vi.fn().mockResolvedValue(undefined),
    listSnippets: vi.fn().mockResolvedValue([
      { id: 'sn-1', title: 'WiFi Phòng họp', content: 'Pass: 12345678', created_at: Date.now() },
    ]),
    getTodayStats: vi.fn().mockResolvedValue({
      totalBytes: 2 * 1024 * 1024,
      transferCount: 3,
      sentBytes: 1024 * 1024,
      receivedBytes: 1024 * 1024,
    }),
    on: vi.fn(() => () => {}),
    ...overrides,
  };
}

function ActiveTabIndicator() {
  const { activeTab } = useAppStore();
  return <div data-testid="active-tab">{activeTab}</div>;
}

describe('mLANDrop v2.5 Studio UI & features', () => {
  afterEach(() => {
    cleanup();
  });

  it('displays mLANDrop v2.5 version badge, today stats, and opens Ctrl+K Command Palette', async () => {
    const api = createMockApi();
    render(
      <AppStoreProvider api={api}>
        <AppShell>
          <ActiveTabIndicator />
        </AppShell>
        <CommandPalette />
      </AppStoreProvider>,
    );

    expect(await screen.findByText('v2.5.0')).toBeInTheDocument();
    expect(await screen.findByText('© 2026 mLANDrop — Phần mềm nội bộ LAN')).toBeInTheDocument();
    expect(await screen.findByText('3 lượt')).toBeInTheDocument();

    // Open Command Palette via Ctrl+K
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const searchInput = await screen.findByPlaceholderText(
      /Gõ tên máy LAN, mẫu văn bản, chế độ nhận hoặc tab/i,
    );
    expect(searchInput).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(searchInput, 'Trao đổi');
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(screen.getByTestId('active-tab')).toHaveTextContent('chat');
    });
  });

  it('filters ChatView history by peer and sends text on Enter', async () => {
    const peerA: PeerRecord = {
      device_id: 'peer-a',
      display_name: 'PC-KinhDoanh',
      ip: '192.168.1.33',
      tcp_port: 53317,
      os: 'win32',
      pin_required: false,
      pubkey_short: '1111aaaa',
      is_manual: false,
      last_seen_ms: Date.now(),
    };
    const history: HistoryEntry[] = [
      {
        id: 'h-1',
        transfer_id: 't-1',
        direction: 'received',
        peer_device_id: 'peer-a',
        peer_name: 'PC-KinhDoanh',
        kind: 'text',
        summary: 'Gửi giúp báo giá nhé',
        text_content: 'Gửi giúp báo giá nhé',
        total_size: 20,
        status: 'completed',
        created_at: Date.now() - 1000,
      },
      {
        id: 'h-2',
        transfer_id: 't-2',
        direction: 'received',
        peer_device_id: 'peer-other',
        peer_name: 'PC-Khac',
        kind: 'text',
        summary: 'Tin nhắn máy khác',
        text_content: 'Tin nhắn máy khác',
        total_size: 20,
        status: 'completed',
        created_at: Date.now() - 2000,
      },
    ];
    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([peerA]),
      listHistory: vi.fn().mockResolvedValue(history),
    });

    render(
      <AppStoreProvider api={api}>
        <ChatView />
      </AppStoreProvider>,
    );

    expect(await screen.findByText('Gửi giúp báo giá nhé')).toBeInTheDocument();
    expect(screen.queryByText('Tin nhắn máy khác')).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Nhắn cho PC-KinhDoanh/i);
    const user = userEvent.setup();
    await user.type(input, 'Ok mình gửi liền{Enter}');

    await waitFor(() => {
      expect(api.sendText).toHaveBeenCalledWith(['peer-a'], 'Ok mình gửi liền', undefined);
    });
  });

  it('renders MiniDropView with online peers and sends dropped files', async () => {
    const peerA: PeerRecord = {
      device_id: 'peer-mini',
      display_name: 'Laptop-Design',
      ip: '192.168.1.44',
      tcp_port: 53317,
      os: 'win32',
      pin_required: false,
      pubkey_short: '2222bbbb',
      is_manual: false,
      last_seen_ms: Date.now(),
    };
    const api = createMockApi({
      listPeers: vi.fn().mockResolvedValue([peerA]),
    });

    render(
      <AppStoreProvider api={api}>
        <MiniDropView />
      </AppStoreProvider>,
    );

    expect(await screen.findByText('mLANDrop Mini')).toBeInTheDocument();
    expect(await screen.findByText(/Laptop-Design/)).toBeInTheDocument();

    const dropZone = screen.getByText(/Thả tệp hoặc thư mục vào đây/i).parentElement!;
    const mockFile = { name: 'logo.png', path: 'C:\\demo\\logo.png' };
    fireEvent.drop(dropZone, {
      dataTransfer: { files: [mockFile] },
    });

    await waitFor(() => {
      expect(api.sendPaths).toHaveBeenCalledWith(
        ['peer-mini'],
        ['C:\\demo\\logo.png'],
        undefined,
        undefined,
      );
    });
  });
});
