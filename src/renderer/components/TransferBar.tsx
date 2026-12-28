import { formatBytes, formatEta, formatSpeed } from '../lib/ipc';
import { useAppStore } from '../store/appStore';

function SpeedSparkline({ samples }: { samples: number[] }) {
  if (samples.length < 2) {
    return null;
  }
  const w = 64;
  const h = 18;
  const maxVal = Math.max(...samples, 1);
  const stepX = w / (samples.length - 1);
  const points = samples
    .map((v, i) => {
      const x = Number((i * stepX).toFixed(1));
      const y = Number((h - 2 - (v / maxVal) * (h - 4)).toFixed(1));
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg
      className="speed-sparkline"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function TransferBar() {
  const {
    activeTransfers,
    interrupted,
    speedHistory,
    pauseTransfer,
    cancelTransfer,
    resumeTransfer,
    dismissInterrupted,
  } = useAppStore();

  const hasItems = activeTransfers.length > 0 || interrupted.length > 0;

  return (
    <footer className={`transfer-bar ${hasItems ? 'transfer-bar-active' : 'transfer-bar-idle'}`}>
      {!hasItems ? (
        <div className="transfer-idle-text">Không có phiên truyền nào đang chạy</div>
      ) : (
        <div className="transfer-list">
          {activeTransfers.map((tx) => {
            const pct =
              tx.totalBytes > 0
                ? Math.min(100, Math.round((tx.bytesTransferred / tx.totalBytes) * 100))
                : 0;
            return (
              <div key={tx.transferId} className="transfer-row">
                <div className="transfer-info">
                  <span className="transfer-direction">
                    {tx.direction === 'sent' ? '↑ Gửi' : '↓ Nhận'}
                  </span>
                  <span className="transfer-name" title={tx.fileName}>
                    {tx.fileName}
                  </span>
                  <span className="transfer-peer">({tx.peerName})</span>
                </div>

                <div className="progress-track" aria-label={`Tiến độ ${pct}%`}>
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="transfer-metrics">
                  <SpeedSparkline samples={speedHistory[tx.transferId] ?? []} />
                  <span>{pct}%</span>
                  <span>{formatSpeed(tx.speedBps)}</span>
                  <span>Còn lại: {formatEta(tx.etaSecs)}</span>
                </div>

                <div className="button-row">
                  {tx.direction === 'sent' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => void pauseTransfer(tx.transferId)}
                    >
                      Tạm dừng
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => void cancelTransfer(tx.transferId)}
                  >
                    Hủy
                  </button>
                </div>
              </div>
            );
          })}

          {interrupted.map((session) => (
            <div key={session.transfer_id} className="transfer-row transfer-row-interrupted">
              <div className="transfer-info">
                <span className={`badge ${session.paused ? 'badge-info' : 'badge-warn'}`}>
                  {session.paused ? 'Đã tạm dừng' : 'Gián đoạn'}
                </span>
                <span className="transfer-name">
                  {session.peer_name} · {session.manifest.files.length} tệp
                </span>
                <span className="transfer-peer">
                  ({formatBytes(session.manifest.total_size)})
                </span>
              </div>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => void resumeTransfer(session.transfer_id).catch(() => {})}
                >
                  Tiếp tục
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => void dismissInterrupted(session.transfer_id)}
                >
                  Xóa
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </footer>
  );
}
