import { type DragEvent, useEffect, useState } from 'react';
import { getDroppedFilePaths } from '../lib/ipc';
import { useAppStore } from '../store/appStore';
import { BrandMarkIcon, UploadCloudIcon, WinCloseIcon } from './Icons';

export function MiniDropView() {
  const { peers, sendPaths, closeWindow, settings } = useAppStore();
  const [targetId, setTargetId] = useState<string>('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [statusText, setStatusText] = useState('Thả tệp hoặc thư mục vào đây để gửi ngay');

  useEffect(() => {
    const mode = settings?.themeMode ?? 'system';
    const resolved =
      mode === 'system'
        ? typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : mode;
    document.documentElement.setAttribute('data-theme', resolved);
    if (settings?.accentTheme) {
      document.documentElement.setAttribute('data-accent', settings.accentTheme);
    }
  }, [settings?.themeMode, settings?.accentTheme]);

  const effectiveTargetId =
    targetId && peers.some((p) => p.device_id === targetId)
      ? targetId
      : (peers[0]?.device_id ?? '');

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!effectiveTargetId) {
      setStatusText('Chưa có máy nhận nào trực tuyến!');
      return;
    }
    const paths = getDroppedFilePaths(e.dataTransfer.files);
    if (paths.length === 0) {
      setStatusText('Không đọc được đường dẫn tệp thả vào.');
      return;
    }
    try {
      await sendPaths([effectiveTargetId], paths);
      const targetName =
        peers.find((p) => p.device_id === effectiveTargetId)?.display_name ?? 'máy nhận';
      setStatusText(`Đang gửi ${paths.length} mục tới ${targetName}...`);
    } catch (err) {
      setStatusText(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="mini-drop-shell">
      <div className="mini-drop-header">
        <span className="mini-drop-title">
          <BrandMarkIcon size={14} />
          mLANDrop Mini
        </span>
        <button
          type="button"
          className="win-ctrl-btn win-ctrl-close no-drag"
          style={{ width: 24, height: 22 }}
          aria-label="Đóng cửa sổ Mini Drop"
          onClick={() => void closeWindow()}
        >
          <WinCloseIcon size={10} />
        </button>
      </div>

      <div className="mini-drop-body">
        <select
          className="input input-sm"
          aria-label="Chọn máy nhận nhanh"
          value={effectiveTargetId}
          onChange={(e) => setTargetId(e.target.value)}
        >
          {peers.length === 0 ? (
            <option value="">Đang quét thiết bị LAN...</option>
          ) : (
            peers.map((peer) => (
              <option key={peer.device_id} value={peer.device_id}>
                {peer.display_name} ({peer.ip})
              </option>
            ))
          )}
        </select>

        <div
          className={`mini-drop-zone ${isDragOver ? 'mini-drop-zone-active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => void handleDrop(e)}
        >
          <UploadCloudIcon size={22} />
          <span style={{ marginTop: 4 }}>{statusText}</span>
        </div>
      </div>
    </div>
  );
}
