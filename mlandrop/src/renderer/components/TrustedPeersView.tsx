import { useState } from 'react';
import { formatTimestamp } from '../lib/ipc';
import { useAppStore } from '../store/appStore';

export function TrustedPeersView() {
  const { trustedPeers, renameTrustedPeer, removeTrustedPeer, refreshTrustedPeers } = useAppStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState('');

  const handleSaveAlias = async (deviceId: string) => {
    await renameTrustedPeer(deviceId, aliasDraft);
    setEditingId(null);
    setAliasDraft('');
  };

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
            {trustedPeers.map((peer) => {
              const isEditing = editingId === peer.device_id;
              return (
                <div key={peer.device_id} className="trusted-item">
                  <div className="trusted-info">
                    <div className="trusted-name">
                      <span className="star-icon" aria-hidden="true">
                        ★
                      </span>
                      <strong>{peer.alias || peer.display_name}</strong>
                      {peer.alias && (
                        <span className="field-hint">({peer.display_name})</span>
                      )}
                    </div>
                    <div className="trusted-meta">
                      <span className="mono">{peer.device_id}</span>
                      <span>·</span>
                      <span>Tin cậy từ {formatTimestamp(peer.trusted_at)}</span>
                    </div>
                    {isEditing && (
                      <div className="alias-edit-row">
                        <input
                          type="text"
                          className="input input-sm"
                          aria-label={`Biệt danh cho ${peer.display_name}`}
                          placeholder="Nhập biệt danh gợi nhớ..."
                          value={aliasDraft}
                          onChange={(e) => setAliasDraft(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          onClick={() => void handleSaveAlias(peer.device_id)}
                        >
                          Lưu
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="button-row">
                    {!isEditing && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingId(peer.device_id);
                          setAliasDraft(peer.alias ?? '');
                        }}
                      >
                        Đặt biệt danh
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void removeTrustedPeer(peer.device_id)}
                    >
                      Bỏ tin cậy
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
