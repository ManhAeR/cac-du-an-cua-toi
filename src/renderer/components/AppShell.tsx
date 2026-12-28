import { useEffect, useState, type ReactNode } from 'react';
import type { ReceiveMode } from '../../shared/protocol';
import { type NavTab, useAppStore } from '../store/appStore';
import {
  BookHelpIcon,
  BrandMarkIcon,
  HistoryNavIcon,
  MoonIcon,
  SendNavIcon,
  SettingsNavIcon,
  ShieldNavIcon,
  SunIcon,
} from './Icons';

type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'mlandrop-theme';

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Fallback to light mode in restricted/test environments.
  }
  return 'light';
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; renderIcon: () => ReactNode }> = [
  { id: 'send', label: 'Gửi', renderIcon: () => <SendNavIcon /> },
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
    toast,
    dismissToast,
    updateSettings,
    writeClipboardText,
    showToast,
  } = useAppStore();

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);

  const currentMode: ReceiveMode = settings?.receiveMode ?? localInfo?.receive_mode ?? 'ask_always';
  const isDisabled = currentMode === 'disabled';

  const handleModeChange = async (mode: ReceiveMode) => {
    try {
      await updateSettings({ receiveMode: mode });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không đổi được chế độ nhận: ${msg}`);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-logo" aria-hidden="true">
            <BrandMarkIcon size={20} />
          </div>
          <div>
            <h1 className="brand-title">mLANDrop</h1>
            <span className="brand-subtitle">Truyền file &amp; văn bản nội bộ LAN</span>
          </div>
        </div>

        <div className="topbar-actions">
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

          <button
            type="button"
            className={`theme-toggle-btn ${activeTab === 'help' ? 'theme-toggle-btn-active' : ''}`}
            onClick={() => setActiveTab('help')}
            title="Mở hướng dẫn sử dụng chi tiết"
            aria-label="Mở hướng dẫn sử dụng chi tiết"
          >
            <BookHelpIcon size={16} />
          </button>

          <button
            type="button"
            className="theme-toggle-btn"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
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
        </aside>

        <main className="main-content">{children}</main>
      </div>

      {footer}

      {toast && (
        <div
          className={`toast toast-${toast.kind}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{toast.message}</span>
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
