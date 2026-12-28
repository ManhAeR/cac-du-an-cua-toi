import fs from 'node:fs';
import {
  Menu,
  Notification,
  Tray,
  globalShortcut,
  nativeImage,
  type NativeImage,
} from 'electron';
import { APP_NAME, formatAppVersion } from '../shared/appMeta';
import type {
  AppSettings,
  IncomingPrompt,
  ReceiveMode,
} from '../shared/protocol';
import type { TransferCompletedEventPayload } from '../shared/ipc-api';

// Minimal 16x16 indigo PNG fallback so tray creation works in dev/portable builds
// even before a branded .ico asset is bundled.
const FALLBACK_ICON_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAHUlEQVR42mP8z8BQz0BAwMBAwMgw6oZhNAwHAAB63AIz+tS5VwAAAABJRU5ErkJggg==';

const RECEIVE_MODE_ITEMS: Array<{ mode: ReceiveMode; label: string }> = [
  { mode: 'ask_always', label: 'Luôn hỏi trước khi nhận' },
  { mode: 'auto_accept_trusted', label: 'Tự nhận từ thiết bị tin cậy' },
  { mode: 'trusted_only', label: 'Chỉ nhận từ thiết bị tin cậy' },
  { mode: 'disabled', label: 'Tắt nhận tạm thời' },
];

export interface TrayManagerOptions {
  showWindow: () => void;
  getSettings: () => AppSettings;
  onReceiveModeChange: (mode: ReceiveMode) => void;
  onClipboardSyncToggle?: (enabled: boolean) => void;
  onQuickSendClipboard: () => void;
  onOpenDownloadFolder: () => void;
  onToggleMiniDrop?: () => void;
  onQuit: () => void;
  iconPath?: string;
  appVersion?: string;
}

export interface TrayManager {
  refreshMenu(): void;
  registerHotkey(accelerator: string): boolean;
  showIncomingNotification(prompt: IncomingPrompt): void;
  showCompletedNotification(event: TransferCompletedEventPayload): void;
  dispose(): void;
}

function loadTrayIcon(iconPath?: string): NativeImage {
  if (iconPath && fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return img;
    }
  }
  return nativeImage.createFromBuffer(Buffer.from(FALLBACK_ICON_BASE64, 'base64'));
}

/**
 * Creates the Windows System Tray menu, configurable global clipboard hotkey,
 * and native toast notifications for mLANDrop.
 */
export function createTrayManager(options: TrayManagerOptions): TrayManager {
  const tray = new Tray(loadTrayIcon(options.iconPath));
  tray.setToolTip(`${APP_NAME} ${formatAppVersion(options.appVersion)}`);
  tray.on('click', () => options.showWindow());
  tray.on('double-click', () => options.showWindow());

  let registeredHotkey: string | null = null;
  const activeNotifications = new Set<Notification>();

  const showToast = (title: string, body: string): void => {
    if (!Notification.isSupported()) {
      return;
    }
    const toast = new Notification({ title, body });
    activeNotifications.add(toast);
    toast.on('click', () => options.showWindow());
    toast.on('close', () => activeNotifications.delete(toast));
    toast.show();
  };

  const refreshMenu = (): void => {
    const currentMode = options.getSettings().receiveMode;
    const menu = Menu.buildFromTemplate([
      {
        label: 'Mở cửa sổ',
        click: () => options.showWindow(),
      },
      ...(options.onToggleMiniDrop
        ? [
            {
              label: 'Cửa sổ Thả Nhanh (Mini Drop)',
              click: () => options.onToggleMiniDrop?.(),
            },
          ]
        : []),
      {
        label: 'Gửi nhanh Clipboard...',
        click: () => options.onQuickSendClipboard(),
      },
      { type: 'separator' },
      {
        label: 'Chế độ nhận',
        submenu: RECEIVE_MODE_ITEMS.map(({ mode, label }) => ({
          label,
          type: 'radio' as const,
          checked: currentMode === mode,
          click: () => options.onReceiveModeChange(mode),
        })),
      },
      {
        label: 'Đồng bộ Clipboard 2 chiều (máy tin cậy)',
        type: 'checkbox' as const,
        checked: Boolean(options.getSettings().clipboardSyncEnabled),
        click: (item) => options.onClipboardSyncToggle?.(item.checked),
      },
      {
        label: 'Mở thư mục nhận file',
        click: () => options.onOpenDownloadFolder(),
      },
      { type: 'separator' },
      {
        label: 'Thoát',
        click: () => options.onQuit(),
      },
    ]);
    tray.setContextMenu(menu);
  };

  const registerHotkey = (accelerator: string): boolean => {
    if (registeredHotkey) {
      globalShortcut.unregister(registeredHotkey);
      registeredHotkey = null;
    }
    const trimmed = accelerator.trim();
    if (trimmed.length === 0) {
      return true;
    }
    try {
      const ok = globalShortcut.register(trimmed, () => {
        options.onQuickSendClipboard();
      });
      if (ok) {
        registeredHotkey = trimmed;
      }
      return ok;
    } catch {
      return false;
    }
  };

  const showIncomingNotification = (prompt: IncomingPrompt): void => {
    const body =
      prompt.kind === 'text'
        ? `Văn bản từ ${prompt.sender.display_name}: ${prompt.text_preview ?? ''}`
        : `${prompt.files.length} tệp từ ${prompt.sender.display_name}`;
    showToast('mLANDrop — Yêu cầu nhận mới', body);
  };

  const showCompletedNotification = (
    event: TransferCompletedEventPayload,
  ): void => {
    if (event.direction !== 'received') {
      return;
    }
    const senderName = event.sender?.display_name ?? 'thiết bị LAN';
    const body =
      event.kind === 'text'
        ? event.copyText
          ? `Đã nhận văn bản từ ${senderName} (đã sao chép Clipboard)`
          : `Đã nhận văn bản từ ${senderName}`
        : `Đã nhận ${event.savedPaths?.length ?? 0} tệp từ ${senderName}`;
    showToast('mLANDrop — Nhận hoàn tất', body);
  };

  const dispose = (): void => {
    if (registeredHotkey) {
      globalShortcut.unregister(registeredHotkey);
      registeredHotkey = null;
    }
    activeNotifications.clear();
    tray.destroy();
  };

  refreshMenu();
  registerHotkey(options.getSettings().globalHotkey);

  return {
    refreshMenu,
    registerHotkey,
    showIncomingNotification,
    showCompletedNotification,
    dispose,
  };
}
