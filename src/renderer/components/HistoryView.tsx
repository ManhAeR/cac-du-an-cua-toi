import { useMemo, useState } from 'react';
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
  const {
    history,
    writeClipboardText,
    openFolder,
    refreshHistory,
    clearHistory,
    deleteHistoryEntry,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'text' | 'files'>('all');
  const [dirFilter, setDirFilter] = useState<'all' | 'sent' | 'received'>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((entry) => {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
      if (dirFilter !== 'all' && entry.direction !== dirFilter) return false;
      if (!q) return true;
      return (
        entry.peer_name.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        (entry.text_content?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [history, query, kindFilter, dirFilter]);

  return (
    <div className="view-container">
      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Lịch sử truyền nhận</h2>
            <p className="section-desc">
              Hiển thị {filtered.length}/{history.length} mục đã gửi hoặc đã nhận gần đây
            </p>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void refreshHistory()}
            >
              Làm mới
            </button>
            {history.length > 0 && !confirmClear && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmClear(true)}
              >
                Xóa tất cả
              </button>
            )}
            {confirmClear && (
              <>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    setConfirmClear(false);
                    void clearHistory();
                  }}
                >
                  Xác nhận xóa hết
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfirmClear(false)}
                >
                  Hủy
                </button>
              </>
            )}
          </div>
        </div>

        {history.length > 0 && (
          <div className="history-filter-bar">
            <input
              type="search"
              className="input flex-1"
              aria-label="Tìm kiếm lịch sử"
              placeholder="Tìm theo tên máy hoặc nội dung..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="input input-sm"
              aria-label="Lọc theo loại"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'all' | 'text' | 'files')}
            >
              <option value="all">Tất cả loại</option>
              <option value="text">Văn bản</option>
              <option value="files">Tệp / Thư mục</option>
            </select>
            <select
              className="input input-sm"
              aria-label="Lọc theo chiều"
              value={dirFilter}
              onChange={(e) => setDirFilter(e.target.value as 'all' | 'sent' | 'received')}
            >
              <option value="all">Mọi chiều</option>
              <option value="sent">Đã gửi</option>
              <option value="received">Đã nhận</option>
            </select>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="empty-state">
            <p>
              {history.length === 0
                ? 'Chưa có lịch sử truyền nhận nào.'
                : 'Không tìm thấy mục nào khớp với bộ lọc.'}
            </p>
          </div>
        ) : (
          <div className="history-list">
            {filtered.map((entry) => {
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
                    {entry.kind === 'files' && entry.status === 'completed' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => void openFolder(firstSavedPath)}
                      >
                        Mở thư mục
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      aria-label={`Xóa mục ${entry.summary}`}
                      onClick={() => void deleteHistoryEntry(entry.id)}
                    >
                      Xóa
                    </button>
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
