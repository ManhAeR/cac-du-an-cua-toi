import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { APP_COPYRIGHT, APP_VERSION, formatAppVersion } from '../../shared/appMeta';
import type { UpdateSettingsInput } from '../../shared/ipc-api';
import type {
  AccentTheme,
  ExportedConfigBundle,
  FolderOrganization,
  LanCertStatus,
  ThemePreference,
} from '../../shared/protocol';
import { useAppStore } from '../store/appStore';

export function SettingsView() {
  const {
    settings,
    localInfo,
    networkInterfaces,
    updateSettings,
    pickFolder,
    exportConfig,
    importConfig,
    getLanCertStatus,
    installLanCert,
    uninstallLanCert,
    showToast,
  } = useAppStore();

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [lanCert, setLanCert] = useState<LanCertStatus | null>(null);
  const [certBusy, setCertBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getLanCertStatus().then((status) => {
      if (!cancelled && status) {
        setLanCert(status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getLanCertStatus]);

  const handleInstallLanCert = async () => {
    setCertBusy(true);
    try {
      const next = await installLanCert();
      setLanCert(next);
      if (next.installed) {
        showToast('success', 'Đã cài chứng chỉ tin cậy nội bộ LAN và bỏ chặn SmartScreen.');
      } else {
        showToast('info', 'Đã chạy cài đặt nhưng Windows chưa xác nhận tin cậy (bạn có thể bấm thử lại và chọn Yes).');
      }
    } catch (err) {
      showToast('error', `Không cài được chứng chỉ: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCertBusy(false);
    }
  };

  const handleUninstallLanCert = async () => {
    setCertBusy(true);
    try {
      const next = await uninstallLanCert();
      setLanCert(next);
      showToast('info', 'Đã gỡ chứng chỉ tin cậy nội bộ LAN khỏi máy.');
    } catch (err) {
      showToast('error', `Không gỡ được chứng chỉ: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCertBusy(false);
    }
  };

  const [displayName, setDisplayName] = useState('');
  const [downloadDir, setDownloadDir] = useState('');
  const [preferredNic, setPreferredNic] = useState('');
  const [pinEnabled, setPinEnabled] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [clearPin, setClearPin] = useState(false);
  const [autoCopyTrustedText, setAutoCopyTrustedText] = useState(true);
  const [globalHotkey, setGlobalHotkey] = useState('CommandOrControl+Shift+L');
  const [closeToTray, setCloseToTray] = useState(true);
  const [autoStart, setAutoStart] = useState(false);
  const [explorerContextMenu, setExplorerContextMenu] = useState(false);
  const [maxSpeedMbps, setMaxSpeedMbps] = useState(0);
  const [folderOrganization, setFolderOrganization] = useState<FolderOrganization>('flat');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [clipboardSyncEnabled, setClipboardSyncEnabled] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemePreference>('system');
  const [accentTheme, setAccentTheme] = useState<AccentTheme>('blue');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setDisplayName(settings.displayName);
    setDownloadDir(settings.downloadDir);
    setPreferredNic(settings.preferredNic ?? '');
    setPinEnabled(settings.pinEnabled);
    setAutoCopyTrustedText(settings.autoCopyTrustedText);
    setGlobalHotkey(settings.globalHotkey);
    setCloseToTray(settings.closeToTray);
    setAutoStart(Boolean(settings.autoStart));
    setExplorerContextMenu(Boolean(settings.explorerContextMenu));
    setMaxSpeedMbps(settings.maxSpeedMbps ?? 0);
    setFolderOrganization(settings.folderOrganization ?? 'flat');
    setSoundEnabled(settings.soundEnabled !== false);
    setClipboardSyncEnabled(Boolean(settings.clipboardSyncEnabled));
    setThemeMode(settings.themeMode ?? 'system');
    setAccentTheme(settings.accentTheme ?? 'blue');
    setNewPin('');
    setClearPin(false);
  }, [settings]);

  const handleExportConfig = async () => {
    try {
      const bundle = await exportConfig();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mlandrop-config-${formatAppVersion(localInfo?.app_version)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('success', 'Đã xuất cấu hình JSON (không bao gồm khóa riêng tư và mã PIN).');
    } catch (err) {
      showToast('error', `Không xuất được cấu hình: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('error', 'Tệp cấu hình quá lớn (tối đa 2 MB).');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportedConfigBundle;
      const res = await importConfig(parsed);
      showToast(
        'success',
        `Đã khôi phục cấu hình (${res.trustedImported} máy tin cậy, ${res.snippetsImported} mẫu văn bản).`,
      );
    } catch (err) {
      showToast('error', `Tệp cấu hình không hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleChooseFolder = async () => {
    try {
      const folder = await pickFolder();
      if (folder) {
        setDownloadDir(folder);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không chọn được thư mục lưu: ${msg}`);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      showToast('error', 'Tên hiển thị không được để trống.');
      return;
    }

    const input: UpdateSettingsInput = {
      displayName: trimmedName,
      downloadDir: downloadDir.trim(),
      preferredNic: preferredNic || undefined,
      pinEnabled: clearPin ? false : pinEnabled,
      autoCopyTrustedText,
      globalHotkey: globalHotkey.trim(),
      closeToTray,
      autoStart,
      explorerContextMenu,
      maxSpeedMbps,
      folderOrganization,
      soundEnabled,
      clipboardSyncEnabled,
      themeMode,
      accentTheme,
    };

    if (clearPin) {
      input.clearPin = true;
    } else if (newPin.trim().length > 0) {
      input.newPin = newPin.trim();
    }

    setIsSaving(true);
    try {
      await updateSettings(input);
      setNewPin('');
      setClearPin(false);
      showToast('success', 'Đã lưu cài đặt mLANDrop.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không thể lưu cài đặt: ${msg}`);
    } finally {
      setIsSaving(false);
    }
  };

  if (!settings) {
    return (
      <div className="view-container">
        <section className="section-card">
          <div className="empty-state">Đang tải cài đặt...</div>
        </section>
      </div>
    );
  }

  return (
    <div className="view-container">
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Cài đặt</h2>
            <p className="section-desc">
              Cấu hình định danh thiết bị, giao diện, thư mục lưu trữ, bảo mật PIN và sao lưu
            </p>
          </div>
        </div>

        <div className="version-info-card">
          <div>
            <strong>
              mLANDrop {formatAppVersion(localInfo?.app_version)}
            </strong>{' '}
            <span className="muted-cell">· {APP_COPYRIGHT}</span>
            <div className="toggle-sub">
              Mã hóa TLS 1.3 · Định danh Ed25519
              {localInfo ? ` · Khóa công khai: ${localInfo.pubkey_short}` : ''}
              {` · Bản dựng ${localInfo?.app_version ?? APP_VERSION}`}
            </div>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => void handleExportConfig()}
            >
              Xuất cấu hình (.json)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => importFileRef.current?.click()}
            >
              Nhập cấu hình (.json)
            </button>
            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFile(e)}
            />
          </div>
        </div>

        {lanCert?.supported && (
          <div className="version-info-card" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border)' }}>
            <div>
              <strong>Chứng chỉ tin cậy nội bộ LAN (SmartScreen)</strong>{' '}
              <span className={`badge ${lanCert.installed ? 'badge-success' : 'badge-neutral'}`}>
                {lanCert.installed
                  ? 'Đã tin cậy ✓'
                  : lanCert.hasEmbeddedCert
                    ? 'Chưa cài đặt'
                    : 'Bản phát triển'}
              </span>
              <div className="toggle-sub">
                {lanCert.hasEmbeddedCert
                  ? `Thumbprint: ${lanCert.thumbprint?.slice(0, 16)}… · Chữ ký .exe: ${lanCert.signatureStatus}`
                  : (lanCert.message ?? 'Chứng chỉ sẽ tự động nhúng khi đóng gói file .exe Portable.')}
              </div>
            </div>
            {lanCert.hasEmbeddedCert && (
              <div className="button-row">
                {!lanCert.installed ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    disabled={certBusy}
                    onClick={() => void handleInstallLanCert()}
                  >
                    {certBusy ? 'Đang cài...' : 'Cài chứng chỉ tin cậy'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={certBusy}
                    onClick={() => void handleUninstallLanCert()}
                  >
                    {certBusy ? 'Đang gỡ...' : 'Gỡ chứng chỉ'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <form className="settings-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="composer-grid">
            <div className="form-field">
              <label htmlFor="settings-theme-mode">Giao diện nền (Sáng / Tối)</label>
              <select
                id="settings-theme-mode"
                className="input"
                value={themeMode}
                onChange={(e) => setThemeMode(e.target.value as ThemePreference)}
              >
                <option value="system">Theo hệ điều hành Windows</option>
                <option value="light">Nền sáng (Light Mode)</option>
                <option value="dark">Nền tối (Dark Mode)</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="settings-accent-theme">Màu nhấn giao diện</label>
              <select
                id="settings-accent-theme"
                className="input"
                value={accentTheme}
                onChange={(e) => setAccentTheme(e.target.value as AccentTheme)}
              >
                <option value="blue">Xanh Dương (Mặc định)</option>
                <option value="indigo">Chàm Indigo</option>
                <option value="emerald">Xanh Ngọc (Emerald)</option>
                <option value="amber">Hổ Phách (Amber)</option>
              </select>
            </div>
          </div>
          <div className="form-field">
            <label htmlFor="settings-display-name">Tên hiển thị thiết bị</label>
            <input
              id="settings-display-name"
              type="text"
              className="input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label htmlFor="settings-download-dir">Thư mục lưu tệp nhận được</label>
            <div className="input-with-button">
              <input
                id="settings-download-dir"
                type="text"
                className="input"
                value={downloadDir}
                onChange={(e) => setDownloadDir(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleChooseFolder()}
              >
                Chọn thư mục
              </button>
            </div>
          </div>

          <div className="composer-grid">
            <div className="form-field">
              <label htmlFor="settings-folder-org">Phân loại thư mục lưu</label>
              <select
                id="settings-folder-org"
                className="input"
                value={folderOrganization}
                onChange={(e) => setFolderOrganization(e.target.value as FolderOrganization)}
              >
                <option value="flat">Lưu chung một thư mục</option>
                <option value="by_sender">Theo tên máy gửi</option>
                <option value="by_date">Theo ngày nhận (YYYY-MM-DD)</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="settings-max-speed">Giới hạn tốc độ gửi tối đa</label>
              <select
                id="settings-max-speed"
                className="input"
                value={String(maxSpeedMbps)}
                onChange={(e) => setMaxSpeedMbps(Number(e.target.value))}
              >
                <option value="0">Không giới hạn (tối đa LAN)</option>
                <option value="10">10 MB/s</option>
                <option value="25">25 MB/s</option>
                <option value="50">50 MB/s</option>
                <option value="100">100 MB/s</option>
              </select>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="settings-nic">Card mạng ưu tiên</label>
            <select
              id="settings-nic"
              className="input"
              value={preferredNic}
              onChange={(e) => setPreferredNic(e.target.value)}
            >
              <option value="">Tự động (Card mạng vật lý)</option>
              {networkInterfaces.map((iface) => (
                <option key={`${iface.name}-${iface.address}`} value={iface.name}>
                  {iface.name} ({iface.address})
                </option>
              ))}
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-group">
            <div className="toggle-row">
              <div>
                <div className="toggle-title">Bảo vệ bằng mã PIN (scrypt + muối ngẫu nhiên)</div>
                <div className="toggle-sub">
                  Thiết bị chưa tin cậy sẽ phải nhập PIN khi gửi tới máy này.
                  {localInfo?.pin_enabled ? ' (Đang kích hoạt PIN)' : ' (Chưa đặt mã PIN)'}
                </div>
              </div>
              <input
                type="checkbox"
                className="checkbox-lg"
                aria-label="Bảo vệ bằng mã PIN"
                checked={pinEnabled && !clearPin}
                onChange={(e) => {
                  setPinEnabled(e.target.checked);
                  if (e.target.checked) setClearPin(false);
                }}
              />
            </div>

            <div className="pin-settings-row">
              <div className="form-field flex-1">
                <label htmlFor="settings-new-pin">Đặt hoặc đổi mã PIN</label>
                <input
                  id="settings-new-pin"
                  type="password"
                  className="input"
                  placeholder="Để trống nếu giữ nguyên mã PIN hiện tại"
                  value={newPin}
                  disabled={clearPin}
                  onChange={(e) => {
                    setNewPin(e.target.value);
                    if (e.target.value.trim().length > 0 && !pinEnabled) {
                      setPinEnabled(true);
                    }
                  }}
                />
              </div>
              <label className="checkbox-row clear-pin-toggle">
                <input
                  type="checkbox"
                  checked={clearPin}
                  onChange={(e) => {
                    setClearPin(e.target.checked);
                    if (e.target.checked) {
                      setNewPin('');
                      setPinEnabled(false);
                    }
                  }}
                />
                <span>Xóa PIN</span>
              </label>
            </div>
          </div>

          <div className="settings-divider" />

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Đồng bộ Clipboard 2 chiều cho máy tin cậy</div>
              <div className="toggle-sub">
                Tự động đẩy văn bản vừa sao chép sang các máy tin cậy đang trực tuyến.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Đồng bộ Clipboard 2 chiều cho máy tin cậy"
              checked={clipboardSyncEnabled}
              onChange={(e) => setClipboardSyncEnabled(e.target.checked)}
            />
          </div>

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Tự động sao chép văn bản từ máy tin cậy</div>
              <div className="toggle-sub">
                Khi ở chế độ tự nhận máy tin cậy, văn bản nhận được sẽ chép thẳng vào Clipboard.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Tự động sao chép văn bản từ máy tin cậy"
              checked={autoCopyTrustedText}
              onChange={(e) => setAutoCopyTrustedText(e.target.checked)}
            />
          </div>

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Phát âm báo nhẹ khi có yêu cầu hoặc truyền xong</div>
              <div className="toggle-sub">
                Phát tiếng chuông ngắn giúp nhận biết ngay mà không cần nhìn màn hình.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Phát âm báo nhẹ"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
            />
          </div>

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Khởi động cùng Windows (chạy ẩn dưới khay hệ thống)</div>
              <div className="toggle-sub">
                Tự mở mLANDrop khi bật máy để luôn sẵn sàng nhận tệp trong LAN.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Khởi động cùng Windows"
              checked={autoStart}
              onChange={(e) => setAutoStart(e.target.checked)}
            />
          </div>

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Thêm "Gửi qua mLANDrop" vào menu chuột phải Explorer</div>
              <div className="toggle-sub">
                Đăng ký ở cấp người dùng hiện tại (HKCU), không yêu cầu quyền Admin.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Thêm vào menu chuột phải Explorer"
              checked={explorerContextMenu}
              onChange={(e) => setExplorerContextMenu(e.target.checked)}
            />
          </div>

          <div className="toggle-row">
            <div>
              <div className="toggle-title">Thu nhỏ xuống khay hệ thống khi đóng cửa sổ</div>
              <div className="toggle-sub">
                Giữ mLANDrop chạy nền để tiếp tục nhận tệp bất cứ lúc nào.
              </div>
            </div>
            <input
              type="checkbox"
              className="checkbox-lg"
              aria-label="Thu nhỏ xuống khay hệ thống khi đóng cửa sổ"
              checked={closeToTray}
              onChange={(e) => setCloseToTray(e.target.checked)}
            />
          </div>

          <div className="form-field">
            <label htmlFor="settings-hotkey">Phím tắt gửi nhanh Clipboard</label>
            <input
              id="settings-hotkey"
              type="text"
              className="input"
              placeholder="CommandOrControl+Shift+L"
              value={globalHotkey}
              onChange={(e) => setGlobalHotkey(e.target.value)}
            />
            <span className="field-hint">
              Mặc định: <code>CommandOrControl+Shift+L</code>. Xóa trắng để tắt phím tắt toàn
              hệ thống.
            </span>
          </div>

          <div className="settings-footer">
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Đang lưu...' : 'Lưu cài đặt'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
