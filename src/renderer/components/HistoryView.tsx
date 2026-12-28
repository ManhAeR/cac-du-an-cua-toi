import type { HistoryEntry } from '../../shared/protocol';
import { formatBytes, formatTimestamp } from '../lib/ipc';
import { useAppStore } from '../store/appStore';

function getStatusBadge(status: HistoryEntry['status']): { label: string; className: string } {
  switch (status) {
    case 'completed':
      return { label: 'Hoàn tất', className: 'badge-trust' };
    case 'cancelled':
      return { label: 'Đã hủy', className: 'badge-neutral' };
    case 'rejected':
      return { label: 'Bị từ chối', className: 'badge-warn' };
    case 'failed':
      return { label: 'Thất bại', className: 'badge-danger' };
  }
}

export function HistoryView() {
  const { history, writeClipboardText, openFolder, refreshHistory } = useAppStore();

  return (
    <div className="view-container">
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Lịch sử truyền nhận</h2>
            <p className="section-desc">
              Danh sách các văn bản và tệp tin đã gửi hoặc đã nhận gần đây ({history.length})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void refreshHistory()}
          >
            Làm mới
          </button>
        </div>

        {history.length === 0 ? (
          <div className="empty-state">
            <p>Chưa có lịch sử truyền nhận nào.</p>
          </div>
        ) : (
          <div className="history-list">
            {history.map((entry) => {
              const statusBadge = getStatusBadge(entry.status);
              const firstSavedPath = entry.saved_paths?.[0];
              return (
                <article key={entry.id} className="history-item">
                  <div className="history-main">
                    <div className="history-top">
                      <span
                        className={`badge ${entry.direction === 'sent' ? 'badge-info' : 'badge-neutral'}`}
                      >
                        {entry.direction === 'sent' ? '↑ Đã gửi' : '↓ Đã nhận'}
                      </span>
                      <span className={`badge ${statusBadge.className}`}>
                        {statusBadge.label}
                      </span>
                      <strong className="history-peer">{entry.peer_name}</strong>
                      <span className="history-time">{formatTimestamp(entry.created_at)}</span>
                    </div>
                    <p className="history-summary">{entry.summary}</p>
                    <div className="history-meta">
                      <span>{entry.kind === 'text' ? 'Văn bản' : 'Tệp/Thư mục'}</span>
                      <span>·</span>
                      <span>{formatBytes(entry.total_size)}</span>
                    </div>
                  </div>
                  <div className="history-actions">
                    {entry.kind === 'text' && entry.text_content !== undefined && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => void writeClipboardText(entry.text_content!)}
                      >
                        Sao chép
                      </button>
                    )}
                    {entry.kind === 'files' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => void openFolder(firstSavedPath)}
                      >
                        Mở thư mục
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
