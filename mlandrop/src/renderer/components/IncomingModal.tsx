import { useEffect, useState } from 'react';
import type { KeyMismatchPayload } from '../../shared/ipc-api';
import type { IncomingPrompt, PromptDecision } from '../../shared/protocol';
import { formatBytes } from '../lib/ipc';

export interface IncomingModalProps {
  prompt: IncomingPrompt | null;
  keyMismatch: KeyMismatchPayload | null;
  onRespond: (transferId: string, decision: PromptDecision) => Promise<void> | void;
  onDismissKeyMismatch: () => void;
}

export function IncomingModal({
  prompt,
  keyMismatch,
  onRespond,
  onDismissKeyMismatch,
}: IncomingModalProps) {
  const [trustSender, setTrustSender] = useState(false);

  useEffect(() => {
    setTrustSender(false);
  }, [prompt?.transfer_id]);

  // Security alert ALWAYS takes priority and NEVER renders an accept action.
  if (keyMismatch) {
    return (
      <div className="modal-backdrop modal-backdrop-danger">
        <div
          className="modal-card modal-card-danger"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="key-mismatch-title"
        >
          <h2 id="key-mismatch-title" className="modal-title danger-title">
            ⚠️ Cảnh báo bảo mật: Khóa thiết bị thay đổi!
          </h2>
          <p className="modal-desc danger-desc">
            Thiết bị dưới đây đang sử dụng khóa công khai hoặc chứng chỉ TLS khác với lần
            tin cậy trước. Kết nối đã bị chặn tự động để phòng tránh giả mạo.
          </p>
          <dl className="detail-grid danger-details">
            <div>
              <dt>Tên thiết bị</dt>
              <dd>{keyMismatch.displayName}</dd>
            </div>
            <div>
              <dt>Địa chỉ IP</dt>
              <dd>{keyMismatch.ip}</dd>
            </div>
            <div>
              <dt>Device ID</dt>
              <dd className="mono">{keyMismatch.deviceId}</dd>
            </div>
          </dl>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-danger"
              onClick={onDismissKeyMismatch}
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!prompt) {
    return null;
  }

  return (
    <div className="modal-backdrop">
      <div className="modal-card modal-card-wide" role="dialog" aria-modal="true" aria-labelledby="incoming-title">
        <div className="incoming-header">
          <div>
            <h2 id="incoming-title" className="modal-title">
              {prompt.kind === 'text' ? 'Nhận văn bản mới' : 'Nhận file mới'}
            </h2>
            <p className="incoming-sender-meta">
              <strong>{prompt.sender.display_name}</strong> ({prompt.sender_ip})
            </p>
          </div>
          <span className={`badge ${prompt.is_trusted ? 'badge-trust' : 'badge-warn'}`}>
            {prompt.is_trusted ? '★ Tin cậy' : 'Thiết bị mới'}
          </span>
        </div>

        {!prompt.is_trusted && (
          <div className="verification-box">
            <span className="verification-box-label">Mã xác minh 6 số</span>
            <div className="verification-code-large">{prompt.verification_code}</div>
            <span className="verification-box-hint">
              Hãy đối chiếu mã này với máy gửi trước khi chấp nhận.
            </span>
          </div>
        )}

        {prompt.kind === 'text' ? (
          <div className="preview-box">
            <div className="preview-label">Nội dung xem trước</div>
            <pre className="preview-text">{prompt.text_preview ?? ''}</pre>
          </div>
        ) : (
          <div className="preview-box">
            <div className="preview-label">
              Danh sách file ({prompt.files.length} mục · {formatBytes(prompt.total_size)})
            </div>
            <ul className="incoming-file-list">
              {prompt.files.map((file) => (
                <li key={file.file_id} className="incoming-file-item">
                  <span className="incoming-file-path">{file.relative_path}</span>
                  <span className="incoming-file-size">{formatBytes(file.size)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!prompt.is_trusted && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={trustSender}
              onChange={(e) => setTrustSender(e.target.checked)}
            />
            <span>Luôn tin cậy máy này</span>
          </label>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              void onRespond(prompt.transfer_id, {
                accepted: false,
                trust_sender: false,
                copy_text: false,
              })
            }
          >
            Từ chối
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void onRespond(prompt.transfer_id, {
                accepted: true,
                trust_sender: !prompt.is_trusted && trustSender,
                copy_text: false,
              })
            }
          >
            Chấp nhận
          </button>
          {prompt.kind === 'text' && (
            <button
              type="button"
              className="btn btn-success"
              onClick={() =>
                void onRespond(prompt.transfer_id, {
                  accepted: true,
                  trust_sender: !prompt.is_trusted && trustSender,
                  copy_text: true,
                })
              }
            >
              Chấp nhận &amp; Sao chép
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
