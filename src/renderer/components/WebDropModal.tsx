import { useMemo, useState } from 'react';
import { formatBytes } from '../lib/ipc';
import { generateQrSvgDataUrl } from '../lib/qr';
import { useAppStore } from '../store/appStore';

export function WebDropModal({
  open,
  initialSharedPaths,
  onClose,
}: {
  open: boolean;
  initialSharedPaths: string[];
  onClose: () => void;
}) {
  const {
    webDrop,
    startWebDrop,
    stopWebDrop,
    addWebDropFiles,
    pickFiles,
    writeClipboardText,
    showToast,
  } = useAppStore();

  const [busy, setBusy] = useState(false);

  const qrDataUrl = useMemo(() => {
    if (!webDrop.active || !webDrop.url) {
      return null;
    }
    try {
      return generateQrSvgDataUrl(webDrop.url);
    } catch {
      return null;
    }
  }, [webDrop.active, webDrop.url]);

  if (!open) {
    return null;
  }

  const handleStart = async () => {
    setBusy(true);
    try {
      await startWebDrop(initialSharedPaths);
      showToast('success', 'Đã mở phiên Web tạm & mã QR trong mạng LAN.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không thể mở phiên Web tạm: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      await stopWebDrop();
      showToast('info', 'Đã dừng phiên Web tạm.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFiles = async () => {
    try {
      const picked = await pickFiles();
      if (picked.length > 0) {
        await addWebDropFiles(picked);
        showToast('success', `Đã thêm ${picked.length} tệp chia sẻ qua Web.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không thể thêm tệp chia sẻ: ${msg}`);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="webdrop-title">
      <div className="modal-card modal-card-wide">
        <h3 id="webdrop-title" className="modal-title">
          Chia sẻ nhanh qua Web &amp; Mã QR (LAN)
        </h3>
        <p className="modal-desc">
          Dành cho điện thoại (Android/iOS) hoặc máy tính chưa cài mLANDrop. Phiên Web tạm chỉ
          hoạt động trong mạng nội bộ LAN và tự động tắt sau 15 phút.
        </p>

        {!webDrop.active ? (
          <div className="empty-state">
            <p className="empty-title">Phiên Web tạm đang tắt</p>
            <p className="empty-hint">
              Bấm nút bên dưới để tạo liên kết nội bộ, mã QR và mã PIN 4 số bảo vệ.
              {initialSharedPaths.length > 0
                ? ` (${initialSharedPaths.length} mục đang chọn sẽ được chia sẻ sẵn)`
                : ''}
            </p>
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void handleStart()}
              >
                {busy ? 'Đang khởi tạo...' : 'Bật phiên Web & Tạo mã QR'}
              </button>
            </div>
          </div>
        ) : (
          <div className="webdrop-active-grid">
            {qrDataUrl && (
              <div className="qr-box">
                <img src={qrDataUrl} alt="Mã QR kết nối mLANDrop Web" className="qr-image" />
                <span className="field-hint">Quét bằng camera điện thoại</span>
              </div>
            )}

            <div className="webdrop-info">
              <div className="form-field">
                <label>Đường dẫn nội bộ LAN</label>
                <div className="input-with-button">
                  <input type="text" className="input mono" readOnly value={webDrop.url ?? ''} />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => webDrop.url && void writeClipboardText(webDrop.url)}
                  >
                    Sao chép
                  </button>
                </div>
              </div>

              <div className="webdrop-pin-row">
                <div>
                  <div className="field-hint">Mã PIN phiên (4 số)</div>
                  <div className="verification-code-pill">{webDrop.pin}</div>
                </div>
                <div>
                  <div className="field-hint">Đã nhận từ trình duyệt</div>
                  <strong>{webDrop.received_count} mục</strong>
                </div>
              </div>

              <div className="selected-files-box">
                <div className="selected-files-header">
                  <span>Tệp đang chia sẻ ({webDrop.shared_files.length})</span>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void handleAddFiles()}
                  >
                    + Thêm tệp
                  </button>
                </div>
                {webDrop.shared_files.length === 0 ? (
                  <div className="field-hint">Chưa chia sẻ tệp nào (trình duyệt vẫn có thể gửi tệp lên PC).</div>
                ) : (
                  <ul className="selected-files-list">
                    {webDrop.shared_files.map((file) => (
                      <li key={file.id} className="selected-file-item">
                        <span className="selected-file-name">{file.name}</span>
                        <span className="field-hint">{formatBytes(file.size)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="modal-actions">
          {webDrop.active && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() => void handleStop()}
            >
              Dừng phiên Web
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
