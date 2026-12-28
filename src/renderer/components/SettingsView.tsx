import { type FormEvent, useEffect, useState } from 'react';
import type { UpdateSettingsInput } from '../../shared/ipc-api';
import type { FolderOrganization } from '../../shared/protocol';
import { useAppStore } from '../store/appStore';

export function SettingsView() {
  const { settings, localInfo, networkInterfaces, updateSettings, pickFolder, showToast } =
    useAppStore();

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
    setNewPin('');
    setClearPin(false);
  }, [settings]);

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
              Cấu hình định danh thiết bị, thư mục lưu trữ, bảo mật PIN, tốc độ và đồng bộ
            </p>
          </div>
        </div>

        <form className="settings-form" onSubmit={(e) => void handleSubmit(e)}>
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
