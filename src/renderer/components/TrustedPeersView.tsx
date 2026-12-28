import { formatTimestamp } from '../lib/ipc';
import { useAppStore } from '../store/appStore';

export function TrustedPeersView() {
  const { trustedPeers, removeTrustedPeer, refreshTrustedPeers } = useAppStore();

  return (
    <div className="view-container">
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Thiết bị tin cậy</h2>
            <p className="section-desc">
              Các máy đã ghim khóa Ed25519 &amp; TLS để tự động bỏ qua yêu cầu mã PIN (
              {trustedPeers.length})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void refreshTrustedPeers()}
          >
            Làm mới
          </button>
        </div>

        {trustedPeers.length === 0 ? (
          <div className="empty-state">
            <p>Chưa có thiết bị nào trong danh sách tin cậy.</p>
            <p className="empty-hint">
              Khi nhận dữ liệu từ một máy mới, chọn <strong>Luôn tin cậy máy này</strong> để thêm
              vào đây.
            </p>
          </div>
        ) : (
          <div className="trusted-list">
            {trustedPeers.map((peer) => (
              <div key={peer.device_id} className="trusted-item">
                <div className="trusted-info">
                  <div className="trusted-name">
                    <span className="star-icon" aria-hidden="true">
                      ★
                    </span>
                    <strong>{peer.display_name}</strong>
                  </div>
                  <div className="trusted-meta">
                    <span className="mono">{peer.device_id}</span>
                    <span>·</span>
                    <span>Tin cậy từ {formatTimestamp(peer.trusted_at)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void removeTrustedPeer(peer.device_id)}
                >
                  Bỏ tin cậy
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
