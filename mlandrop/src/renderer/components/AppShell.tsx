import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { APP_COPYRIGHT, APP_VERSION, formatAppVersion } from '../../shared/appMeta';
import type { AccentTheme, ReceiveMode, ThemePreference } from '../../shared/protocol';
import { formatBytes, getDroppedFilePaths } from '../lib/ipc';
import { type NavTab, useAppStore } from '../store/appStore';
import {
  BookHelpIcon,
  BrandMarkIcon,
  ChatNavIcon,
  HistoryNavIcon,
  MiniWindowIcon,
  MoonIcon,
  SearchCommandIcon,
  SendNavIcon,
  SettingsNavIcon,
  ShieldNavIcon,
  SunIcon,
  UploadCloudIcon,
  WinCloseIcon,
  WinMaxIcon,
  WinMinIcon,
} from './Icons';

type ResolvedTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'mlandrop-theme';
const ACCENT_STORAGE_KEY = 'mlandrop-accent';

const ACCENT_OPTIONS: Array<{ id: AccentTheme; label: string; hex: string }> = [
  { id: 'blue', label: 'Xanh Dương', hex: '#2563EB' },
  { id: 'indigo', label: 'Chàm Indigo', hex: '#4F46E5' },
  { id: 'emerald', label: 'Xanh Ngọc', hex: '#059669' },
  { id: 'amber', label: 'Hổ Phách', hex: '#D97706' },
];

function resolveSystemTheme(): ResolvedTheme {
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // Fallback to light mode in restricted/test environments.
  }
  return 'light';
}

function getInitialThemePref(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // Fallback
  }
  return 'system';
}

function getInitialAccent(): AccentTheme {
  try {
    const saved = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (saved === 'blue' || saved === 'indigo' || saved === 'emerald' || saved === 'amber') {
      return saved;
    }
  } catch {
    // Fallback
  }
  return 'blue';
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; renderIcon: () => ReactNode }> = [
  { id: 'send', label: 'Gửi', renderIcon: () => <SendNavIcon /> },
  { id: 'chat', label: 'Trao đổi', renderIcon: () => <ChatNavIcon /> },
  { id: 'history', label: 'Lịch sử', renderIcon: () => <HistoryNavIcon /> },
  { id: 'trusted', label: 'Tin cậy', renderIcon: () => <ShieldNavIcon /> },
  { id: 'settings', label: 'Cài đặt', renderIcon: () => <SettingsNavIcon /> },
  { id: 'help', label: 'Hướng dẫn', renderIcon: () => <BookHelpIcon /> },
];

const RECEIVE_MODE_OPTIONS: Array<{ value: ReceiveMode; label: string }> = [
  { value: 'ask_always', label: 'Hỏi trước' },
  { value: 'auto_accept_trusted', label: 'Tự nhận máy tin cậy' },
  { value: 'trusted_only', label: 'Chỉ máy tin cậy' },
  { value: 'disabled', label: 'Tắt nhận' },
];

function formatDisplayVersion(version?: string): string {
  return formatAppVersion(version ?? APP_VERSION);
}

export function AppShell({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  const {
    activeTab,
    setActiveTab,
    localInfo,
    firewall,
    settings,
    trustedPeers,
    interrupted,
    todayStats,
    toast,
    dismissToast,
    updateSettings,
    writeClipboardText,
    showToast,
    appendPrefilledPaths,
    setCommandPaletteOpen,
    minimizeWindow,
    maximizeToggleWindow,
    closeWindow,
    toggleMiniDrop,
  } = useAppStore();

  const [themePref, setThemePref] = useState<ThemePreference>(getInitialThemePref);
  const [accent, setAccent] = useState<AccentTheme>(getInitialAccent);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (settings?.themeMode) {
      setThemePref(settings.themeMode);
    }
    if (settings?.accentTheme) {
      setAccent(settings.accentTheme);
    }
  }, [settings?.themeMode, settings?.accentTheme]);

  const resolvedTheme: ResolvedTheme =
    themePref === 'system' ? resolveSystemTheme() : themePref;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themePref);
    } catch {
      // Ignore storage errors.
    }
  }, [resolvedTheme, themePref]);

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accent);
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch {
      // Ignore storage errors.
    }
  }, [accent]);

  // Global Ctrl+K shortcut for Command Palette + dragend cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    const onDragEnd = () => {
      dragDepthRef.current = 0;
      setGlobalDragOver(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('dragend', onDragEnd);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dragend', onDragEnd);
    };
  }, [setCommandPaletteOpen]);

  const currentMode: ReceiveMode = settings?.receiveMode ?? localInfo?.receive_mode ?? 'ask_always';
  const isDisabled = currentMode === 'disabled';
  const versionBadge = formatDisplayVersion(localInfo?.app_version);

  const handleModeChange = async (mode: ReceiveMode) => {
    try {
      await updateSettings({ receiveMode: mode });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không đổi được chế độ nhận: ${msg}`);
    }
  };

  const handleToggleTheme = () => {
    const next: ThemePreference = resolvedTheme === 'dark' ? 'light' : 'dark';
    setThemePref(next);
    void updateSettings({ themeMode: next }).catch(() => {});
  };

  const handleAccentSelect = (next: AccentTheme) => {
    setAccent(next);
    void updateSettings({ accentTheme: next }).catch(() => {});
  };

  const handleShellDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepthRef.current += 1;
    setGlobalDragOver(true);
  };

  const handleShellDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  };

  const handleShellDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setGlobalDragOver(false);
    }
  };

  const handleShellDrop = (e: DragEvent<HTMLDivElement>) => {
    dragDepthRef.current = 0;
    setGlobalDragOver(false);
    // If a child dropzone (e.g. SendView) already handled the drop, do not double-add.
    if (e.defaultPrevented) return;
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    const dropped = getDroppedFilePaths(e.dataTransfer.files);
    if (dropped.length > 0) {
      appendPrefilledPaths(dropped);
      setActiveTab('send');
      showToast('info', `Đã thêm ${dropped.length} mục vào khung gửi.`);
    }
  };

  return (
    <div
      className="app-shell"
      onDragEnter={handleShellDragEnter}
      onDragOver={handleShellDragOver}
      onDragLeave={handleShellDragLeave}
      onDrop={handleShellDrop}
    >
      <header className="topbar topbar-frameless">
        <div className="brand-group">
          <div className="brand-logo" aria-hidden="true">
            <BrandMarkIcon size={18} />
          </div>
          <div className="brand-title-row">
            <h1 className="brand-title">mLANDrop</h1>
            <span className="version-badge" title={`Phiên bản ${localInfo?.app_version ?? APP_VERSION}`}>
              {versionBadge}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="cmd-trigger-btn no-drag"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Mở bảng lệnh nhanh (Ctrl+K)"
        >
          <SearchCommandIcon size={14} />
          <span className="cmd-trigger-text">Tìm nhanh máy, mẫu, lệnh...</span>
          <kbd className="cmd-kbd">Ctrl+K</kbd>
        </button>

        <div className="topbar-actions no-drag">
          <div
            className={`status-pill ${isDisabled ? 'status-pill-muted' : 'status-pill-ready'}`}
            title={localInfo ? `Mã thiết bị: ${localInfo.device_id}` : undefined}
          >
            <span className={`status-dot ${isDisabled ? '' : 'status-dot-pulse'}`} aria-hidden="true" />
            <span>
              {isDisabled ? 'Tắt nhận' : 'Sẵn sàng'}
              {localInfo ? ` - ${localInfo.display_name} (${localInfo.ip})` : ''}
            </span>
          </div>

          <div className="accent-swatches" role="group" aria-label="Màu nhấn giao diện">
            {ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`accent-dot ${accent === opt.id ? 'accent-dot-active' : ''}`}
                style={{ backgroundColor: opt.hex }}
                onClick={() => handleAccentSelect(opt.id)}
                title={`Màu nhấn: ${opt.label}`}
                aria-label={`Chọn màu nhấn ${opt.label}`}
              />
            ))}
          </div>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={() => void toggleMiniDrop()}
            title="Mở cửa sổ Thả Nhanh nổi (Mini Drop)"
            aria-label="Mở cửa sổ Thả Nhanh nổi"
          >
            <MiniWindowIcon size={15} />
          </button>

          <button
            type="button"
            className={`theme-toggle-btn ${activeTab === 'help' ? 'theme-toggle-btn-active' : ''}`}
            onClick={() => setActiveTab('help')}
            title="Mở hướng dẫn sử dụng chi tiết"
            aria-label="Mở hướng dẫn sử dụng chi tiết"
          >
            <BookHelpIcon size={15} />
          </button>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={handleToggleTheme}
            title={resolvedTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            aria-label={resolvedTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          >
            {resolvedTheme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          </button>

          <div className="win-controls" aria-label="Điều khiển cửa sổ">
            <button
              type="button"
              className="win-ctrl-btn"
              onClick={() => void minimizeWindow()}
              aria-label="Thu nhỏ cửa sổ"
              title="Thu nhỏ"
            >
              <WinMinIcon />
            </button>
            <button
              type="button"
              className="win-ctrl-btn"
              onClick={() => void maximizeToggleWindow()}
              aria-label="Phóng to / Khôi phục cửa sổ"
              title="Phóng to"
            >
              <WinMaxIcon />
            </button>
            <button
              type="button"
              className="win-ctrl-btn win-ctrl-close"
              onClick={() => void closeWindow()}
              aria-label="Đóng cửa sổ"
              title="Đóng"
            >
              <WinCloseIcon />
            </button>
          </div>
        </div>
      </header>

      {firewall && !firewall.ok && (
        <div className="firewall-banner" role="alert">
          <div className="firewall-banner-text">
            <strong>Cảnh báo tường lửa:</strong>{' '}
            <span>
              {firewall.message ??
                `Cổng TCP ${firewall.bound_port} có thể đang bị tường lửa Windows chặn.`}
            </span>
          </div>
          {firewall.fix_command && (
            <button
              type="button"
              className="btn btn-warning btn-sm"
              onClick={() => void writeClipboardText(firewall.fix_command!)}
            >
              Sao chép lệnh sửa
            </button>
          )}
        </div>
      )}

      <div className="workspace-body">
        <aside className="sidebar" aria-label="Điều hướng chính">
          <nav className="nav-list">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              const badgeCount =
                item.id === 'trusted'
                  ? trustedPeers.length
                  : item.id === 'send'
                    ? interrupted.length
                    : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${isActive ? 'nav-item-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                >
                  <span className="nav-icon" aria-hidden="true">
                    {item.renderIcon()}
                  </span>
                  <span className="nav-label">{item.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className={`nav-badge ${item.id === 'send' ? 'nav-badge-warn' : ''}`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="sidebar-footer-stack">
            <section className="today-stat-card" aria-label="Lưu lượng hôm nay">
              <div className="today-stat-head">
                <span className="panel-eyebrow">Hôm nay</span>
                <span className="today-stat-count">{todayStats.transferCount} lượt</span>
              </div>
              <div className="today-stat-value">{formatBytes(todayStats.totalBytes)}</div>
              <div className="today-stat-sub">
                ↑ {formatBytes(todayStats.sentBytes)} · ↓ {formatBytes(todayStats.receivedBytes)}
              </div>
            </section>

            <section className="receive-mode-panel" aria-labelledby="receive-mode-heading">
              <h2 id="receive-mode-heading" className="panel-eyebrow">
                Chế độ nhận
              </h2>
              <div className="radio-stack" role="radiogroup" aria-labelledby="receive-mode-heading">
                {RECEIVE_MODE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={`radio-option ${currentMode === option.value ? 'radio-option-active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="receiveMode"
                      value={option.value}
                      checked={currentMode === option.value}
                      onChange={() => void handleModeChange(option.value)}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </section>
            <div className="sidebar-copyright" title={APP_COPYRIGHT}>
              {APP_COPYRIGHT}
            </div>
          </div>
        </aside>

        <main className="main-content">{children}</main>
      </div>

      {footer}

      {globalDragOver && (
        <div className="global-drop-overlay" aria-hidden="true">
          <div className="global-drop-card">
            <div className="global-drop-icon">
              <UploadCloudIcon size={40} />
            </div>
            <h3>Thả tệp hoặc thư mục vào đây</h3>
            <p>mLANDrop sẽ thêm ngay vào danh sách gửi trong mạng LAN</p>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`toast toast-${toast.kind}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                toast.action?.onClick();
                dismissToast();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            aria-label="Đóng thông báo"
            onClick={dismissToast}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
