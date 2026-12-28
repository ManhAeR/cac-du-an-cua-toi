import {
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FileCategory, InspectPathsResult, PeerRecord, StagedClipboardImage } from '../../shared/protocol';
import { formatBytes, getBaseName, getDroppedFilePaths } from '../lib/ipc';
import { useAppStore } from '../store/appStore';
import { GaugeSpeedIcon, MonitorIcon, UploadCloudIcon, WifiRadarIcon } from './Icons';
import { WebDropModal } from './WebDropModal';

const FILE_CATEGORY_LABEL: Record<FileCategory, string> = {
  folder: 'DIR',
  image: 'IMG',
  pdf: 'PDF',
  sheet: 'XLS',
  doc: 'DOC',
  archive: 'ZIP',
  video: 'VID',
  audio: 'AUD',
  code: 'CODE',
  file: 'FILE',
};

function formatOsLabel(os: string): string {
  const lower = os.toLowerCase();
  if (lower.startsWith('win')) return 'Windows';
  if (lower.includes('darwin') || lower.includes('mac')) return 'macOS';
  if (lower.includes('linux')) return 'Linux';
  return os;
}

export function SendView() {
  const {
    peers,
    trustedPeers,
    draftText,
    setDraftText,
    verificationCodes,
    pinRequiredError,
    outgoingPayloads,
    interrupted,
    prefilledPaths,
    clearPrefilledPaths,
    webDrop,
    snippets,
    peerPings,
    dismissVerificationCode,
    dismissPinRequiredError,
    refreshPeers,
    addManualPeer,
    sendText,
    sendPaths,
    inspectPaths,
    pingPeer,
    runSpeedTest,
    saveSnippet,
    deleteSnippet,
    openChatWithPeer,
    resumeTransfer,
    pickFiles,
    pickFolder,
    readClipboardText,
    stageClipboardImage,
    discardStagedImage,
    showToast,
  } = useAppStore();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [stagedImages, setStagedImages] = useState<Record<string, StagedClipboardImage>>({});
  const [inspected, setInspected] = useState<InspectPathsResult | null>(null);
  const [bundleZip, setBundleZip] = useState(false);
  const [testingSpeedPeerId, setTestingSpeedPeerId] = useState<string | null>(null);
  const [showSnippetsMenu, setShowSnippetsMenu] = useState(false);
  const [newSnippetTitle, setNewSnippetTitle] = useState('');
  const [showWebDropModal, setShowWebDropModal] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const [showAddIpModal, setShowAddIpModal] = useState(false);
  const [manualIp, setManualIp] = useState('');
  const [manualIpError, setManualIpError] = useState('');
  const [isAddingIp, setIsAddingIp] = useState(false);

  const [pinPromptPeers, setPinPromptPeers] = useState<PeerRecord[]>([]);
  const [pinValues, setPinValues] = useState<Record<string, string>>({});
  const [pinModalError, setPinModalError] = useState('');

  const [retryPin, setRetryPin] = useState('');
  const [isRetryingPin, setIsRetryingPin] = useState(false);

  const trustedById = useMemo(() => {
    const map = new Map<string, (typeof trustedPeers)[number]>();
    for (const peer of trustedPeers) {
      map.set(peer.device_id, peer);
    }
    return map;
  }, [trustedPeers]);

  const trustedIdSet = useMemo(
    () => new Set(trustedPeers.map((peer) => peer.device_id)),
    [trustedPeers],
  );

  const appendPaths = useCallback((incoming: string[]) => {
    if (incoming.length === 0) return;
    setSelectedPaths((prev) => {
      const seen = new Set(prev);
      const next = [...prev];
      for (const p of incoming) {
        if (p && !seen.has(p)) {
          seen.add(p);
          next.push(p);
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (prefilledPaths.length > 0) {
      appendPaths(prefilledPaths);
      clearPrefilledPaths();
      showToast('info', `Đã nạp ${prefilledPaths.length} mục vào khung gửi.`);
    }
  }, [prefilledPaths, appendPaths, clearPrefilledPaths, showToast]);

  // Inspect selected files/folders for pre-send size, counts, categories & thumbnails.
  useEffect(() => {
    let cancelled = false;
    if (selectedPaths.length === 0) {
      setInspected(null);
      setBundleZip(false);
      return;
    }
    void inspectPaths(selectedPaths).then((res) => {
      if (cancelled) return;
      setInspected(res);
      if (res && res.totalFiles > 20) {
        setBundleZip(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedPaths, inspectPaths]);

  // Lightweight live LAN ping for discovered peers (tracked in ref to avoid N^2 bursts).
  const pingedPeersRef = useRef<Set<string>>(new Set());
  const peerIdsKey = peers.map((p) => p.device_id).join(',');
  useEffect(() => {
    const activeSet = new Set(peers.map((p) => p.device_id));
    for (const id of Array.from(pingedPeersRef.current)) {
      if (!activeSet.has(id)) {
        pingedPeersRef.current.delete(id);
      }
    }
    for (const peer of peers) {
      if (!pingedPeersRef.current.has(peer.device_id)) {
        pingedPeersRef.current.add(peer.device_id);
        void pingPeer(peer.device_id);
      }
    }
  }, [peerIdsKey, peers, pingPeer]);

  const inspectedByPath = useMemo(() => {
    const map = new Map<string, NonNullable<InspectPathsResult['items'][number]>>();
    if (inspected) {
      for (const item of inspected.items) {
        map.set(item.path, item);
      }
    }
    return map;
  }, [inspected]);

  const peerById = useMemo(() => {
    const map = new Map<string, PeerRecord>();
    for (const peer of peers) {
      map.set(peer.device_id, peer);
    }
    return map;
  }, [peers]);

  // Preserve selection order while ignoring peers that went offline.
  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => peerById.has(id)),
    [selectedIds, peerById],
  );

  const selectedPeers = useMemo(
    () => activeSelectedIds.map((id) => peerById.get(id)!).filter(Boolean),
    [activeSelectedIds, peerById],
  );

  const togglePeer = (deviceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId],
    );
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshPeers();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await readClipboardText();
      if (!text) {
        showToast('info', 'Bộ nhớ tạm đang trống.');
        return;
      }
      setDraftText(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không đọc được Clipboard: ${msg}`);
    }
  };

  const handlePasteImage = async () => {
    try {
      const staged = await stageClipboardImage();
      if (!staged) {
        showToast('info', 'Không có ảnh nào trong Clipboard.');
        return;
      }
      setStagedImages((prev) => ({ ...prev, [staged.filePath]: staged }));
      appendPaths([staged.filePath]);
      showToast('success', `Đã dán ảnh chụp (${formatBytes(staged.size)}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không dán được ảnh từ Clipboard: ${msg}`);
    }
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const hasImage = Array.from(items).some((item) => item.type.startsWith('image/'));
    if (hasImage) {
      event.preventDefault();
      void handlePasteImage();
    }
  };

  const handleRemoveSelectedPath = (filePath: string) => {
    setSelectedPaths((prev) => prev.filter((item) => item !== filePath));
    if (stagedImages[filePath]) {
      setStagedImages((prev) => {
        const next = { ...prev };
        delete next[filePath];
        return next;
      });
      void discardStagedImage(filePath);
    }
  };

  const handleClearAllSelectedPaths = () => {
    for (const filePath of Object.keys(stagedImages)) {
      void discardStagedImage(filePath);
    }
    setStagedImages({});
    setSelectedPaths([]);
  };

  const handlePickFiles = async () => {
    try {
      const files = await pickFiles();
      appendPaths(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không chọn được file: ${msg}`);
    }
  };

  const handlePickFolder = async () => {
    try {
      const folder = await pickFolder();
      if (folder) {
        appendPaths([folder]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Không chọn được thư mục: ${msg}`);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const dropped = getDroppedFilePaths(event.dataTransfer.files);
    if (dropped.length === 0) {
      showToast('error', 'Không đọc được đường dẫn file kéo thả. Hãy dùng nút Chọn File.');
      return;
    }
    appendPaths(dropped);
  };

  const handleSpeedTest = async (peer: PeerRecord) => {
    if (testingSpeedPeerId) return;
    setTestingSpeedPeerId(peer.device_id);
    try {
      const result = await runSpeedTest(peer.device_id);
      showToast(
        'success',
        `Tốc độ LAN tới ${result.peerName}: ${result.speedMBps} MB/s (${result.elapsedMs} ms)`,
      );
    } catch (err) {
      showToast(
        'error',
        `Đo tốc độ thất bại (${peer.display_name}): ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setTestingSpeedPeerId(null);
    }
  };

  const handleSaveCurrentSnippet = async () => {
    const content = draftText.trim();
    if (!content) {
      showToast('info', 'Hãy nhập nội dung văn bản trước khi lưu mẫu.');
      return;
    }
    const title = newSnippetTitle.trim() || content.slice(0, 28);
    try {
      await saveSnippet({ title, content });
      setNewSnippetTitle('');
    } catch (err) {
      showToast('error', `Không lưu được mẫu: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAddManualSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const target = manualIp.trim();
    if (!target) {
      setManualIpError('Vui lòng nhập địa chỉ IP hoặc IP:cổng.');
      return;
    }
    setIsAddingIp(true);
    setManualIpError('');
    try {
      const peer = await addManualPeer(target);
      setSelectedIds((prev) =>
        prev.includes(peer.device_id) ? prev : [...prev, peer.device_id],
      );
      setManualIp('');
      setShowAddIpModal(false);
    } catch (err) {
      setManualIpError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsAddingIp(false);
    }
  };

  const executeSend = async (pins?: Record<string, string>) => {
    const trimmedText = draftText;
    const hasText = trimmedText.trim().length > 0;
    const hasPaths = selectedPaths.length > 0;
    if (activeSelectedIds.length === 0 || (!hasText && !hasPaths)) {
      return;
    }

    setIsSending(true);
    try {
      if (hasText) {
        await sendText(activeSelectedIds, trimmedText, pins);
        setDraftText('');
      }
      if (hasPaths) {
        await sendPaths(
          activeSelectedIds,
          selectedPaths,
          pins,
          bundleZip ? { bundleZip: true } : undefined,
        );
        setSelectedPaths([]);
        setStagedImages({});
        setBundleZip(false);
      }
      setPinPromptPeers([]);
      setPinValues({});
      setPinModalError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Gửi thất bại: ${msg}`);
    } finally {
      setIsSending(false);
    }
  };

  const handleSendClick = () => {
    const hasText = draftText.trim().length > 0;
    const hasPaths = selectedPaths.length > 0;
    if (activeSelectedIds.length === 0 || (!hasText && !hasPaths)) {
      return;
    }

    // Only untrusted peers that require PIN should prompt the user.
    const peersNeedingPin = selectedPeers.filter(
      (peer) => peer.pin_required && !trustedIdSet.has(peer.device_id),
    );
    if (peersNeedingPin.length > 0) {
      const initialPins: Record<string, string> = {};
      for (const peer of peersNeedingPin) {
        initialPins[peer.device_id] = '';
      }
      setPinValues(initialPins);
      setPinModalError('');
      setPinPromptPeers(peersNeedingPin);
      return;
    }

    void executeSend(undefined);
  };

  const handlePinSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const collectedPins: Record<string, string> = {};
    for (const peer of pinPromptPeers) {
      const pin = (pinValues[peer.device_id] ?? '').trim();
      if (!pin) {
        setPinModalError(`Vui lòng nhập mã PIN cho ${peer.display_name}.`);
        return;
      }
      collectedPins[peer.device_id] = pin;
    }
    await executeSend(collectedPins);
  };

  const pinErrorPeerName = pinRequiredError
    ? (peerById.get(pinRequiredError.peerDeviceId)?.display_name ??
        pinRequiredError.peerDeviceId)
    : '';
  const canResumeInterruptedPinError = Boolean(
    pinRequiredError &&
      interrupted.some((session) => session.transfer_id === pinRequiredError.transferId),
  );
  const retryOutgoingPayload = pinRequiredError
    ? outgoingPayloads[pinRequiredError.transferId]
    : undefined;
  const canRetryPinError = canResumeInterruptedPinError || Boolean(retryOutgoingPayload);

  const handleRetryPinError = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedPin = retryPin.trim();
    if (!pinRequiredError || !trimmedPin) return;
    const targetTransferId = pinRequiredError.transferId;
    setIsRetryingPin(true);
    try {
      if (canResumeInterruptedPinError) {
        await resumeTransfer(targetTransferId, trimmedPin);
      } else if (retryOutgoingPayload) {
        const targetPeerId = pinRequiredError.peerDeviceId;
        const pins = { [targetPeerId]: trimmedPin };
        if (retryOutgoingPayload.kind === 'text') {
          await sendText([targetPeerId], retryOutgoingPayload.text, pins);
        } else {
          await sendPaths([targetPeerId], retryOutgoingPayload.paths, pins);
        }
      }
      setRetryPin('');
      dismissPinRequiredError(targetTransferId);
    } catch (err) {
      if (!canResumeInterruptedPinError) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast('error', `Gửi lại thất bại: ${msg}`);
      }
    } finally {
      setIsRetryingPin(false);
    }
  };

  const canSend =
    activeSelectedIds.length > 0 &&
    (draftText.trim().length > 0 || selectedPaths.length > 0) &&
    !isSending;

  return (
    <div className="view-container">
      {verificationCodes.length > 0 && (
        <div className="banner-stack">
          {verificationCodes.map((entry) => {
            const name = peerById.get(entry.peerDeviceId)?.display_name ?? entry.peerDeviceId;
            return (
              <div key={entry.transferId} className="verification-banner" role="status">
                <div>
                  <div className="verification-banner-title">
                    Mã xác minh cho <strong>{name}</strong>
                  </div>
                  <div className="verification-banner-sub">
                    Đối chiếu 6 số này trên máy nhận để chắc chắn kết nối an toàn.
                  </div>
                </div>
                <div className="verification-banner-actions">
                  <span className="verification-code-pill">{entry.code}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => dismissVerificationCode(entry.transferId)}
                  >
                    Đóng
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pinRequiredError && (
        <div className="pin-error-banner" role="alert">
          <div className="pin-error-copy">
            <strong>
              {pinRequiredError.reason === 'invalid_pin'
                ? 'Mã PIN không đúng'
                : 'Cần nhập mã PIN'}
            </strong>{' '}
            khi gửi tới <strong>{pinErrorPeerName}</strong>.
          </div>
          {canRetryPinError ? (
            <form className="pin-retry-form" onSubmit={(e) => void handleRetryPinError(e)}>
              <input
                type="password"
                className="input input-sm"
                placeholder="Nhập lại PIN..."
                aria-label={`Nhập lại PIN cho ${pinErrorPeerName}`}
                value={retryPin}
                onChange={(e) => setRetryPin(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!retryPin.trim() || isRetryingPin}
              >
                {canResumeInterruptedPinError ? 'Thử lại' : 'Thử lại với PIN'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => dismissPinRequiredError(pinRequiredError.transferId)}
              >
                Đóng
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => dismissPinRequiredError(pinRequiredError.transferId)}
            >
              Đóng
            </button>
          )}
        </div>
      )}

      <section className="section-card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Thiết bị trong mạng LAN</h2>
            <p className="section-desc">
              Chọn một hoặc nhiều máy nhận ({activeSelectedIds.length} đã chọn)
            </p>
          </div>
          <div className="button-row">
            <button
              type="button"
              className={`btn btn-sm ${webDrop.active ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setShowWebDropModal(true)}
            >
              {webDrop.active ? '● Web & QR (Đang bật)' : 'Web & QR'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setManualIpError('');
                setShowAddIpModal(true);
              }}
            >
              + Nhập IP
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
            >
              {isRefreshing ? 'Đang làm mới...' : 'Làm mới'}
            </button>
          </div>
        </div>

        {peers.length === 0 ? (
          <div className="empty-state empty-state-radar">
            <div className="radar-empty-icon" aria-hidden="true">
              <WifiRadarIcon size={26} />
            </div>
            <p className="empty-title">Chưa tìm thấy thiết bị mLANDrop nào khác trong mạng LAN.</p>
            <p className="empty-hint">
              Hãy mở mLANDrop trên máy kia hoặc bấm <strong>+ Nhập IP</strong> để kết nối thủ công.
            </p>
          </div>
        ) : (
          <div className="peer-grid">
            {peers.map((peer) => {
              const isSelected = activeSelectedIds.includes(peer.device_id);
              const isTrusted = trustedIdSet.has(peer.device_id);
              const pingMs = peerPings[peer.device_id];
              return (
                <label
                  key={peer.device_id}
                  className={`peer-card ${isSelected ? 'peer-card-selected' : ''}`}
                >
                  <input
                    type="checkbox"
                    className="peer-checkbox"
                    checked={isSelected}
                    onChange={() => togglePeer(peer.device_id)}
                  />
                  <div className={`peer-avatar ${isSelected ? 'peer-avatar-selected' : ''}`} aria-hidden="true">
                    <MonitorIcon size={17} />
                  </div>
                  <div className="peer-card-body">
                    <div className="peer-card-top">
                      <span className="peer-name">
                        {trustedById.get(peer.device_id)?.alias || peer.display_name}
                      </span>
                      <span className="peer-os">{formatOsLabel(peer.os)}</span>
                    </div>
                    <div className="peer-ip">
                      {peer.ip}:{peer.tcp_port}
                      {trustedById.get(peer.device_id)?.alias
                        ? ` · ${peer.display_name}`
                        : ''}
                    </div>
                    <div className="badge-row">
                      {isTrusted && <span className="badge badge-trust">★ Tin cậy</span>}
                      {typeof pingMs === 'number' && (
                        <span className={`ping-pill ${pingMs > 30 ? 'ping-pill-slow' : ''}`}>
                          {pingMs} ms
                        </span>
                      )}
                      {peer.pin_required && (
                        <span
                          className={`badge ${isTrusted ? 'badge-muted' : 'badge-pin'}`}
                          title={
                            isTrusted
                              ? 'Thiết bị đã tin cậy nên được bỏ qua yêu cầu PIN'
                              : 'Cần nhập mã PIN khi gửi'
                          }
                        >
                          🔒 Cần PIN
                        </span>
                      )}
                      {peer.is_manual && <span className="badge badge-neutral">Thủ công</span>}
                    </div>
                    <div className="peer-card-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openChatWithPeer(peer.device_id);
                        }}
                      >
                        💬 Trao đổi
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={testingSpeedPeerId === peer.device_id}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleSpeedTest(peer);
                        }}
                      >
                        <GaugeSpeedIcon size={12} />{' '}
                        {testingSpeedPeerId === peer.device_id ? 'Đang đo...' : 'Đo LAN'}
                      </button>
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      <section className="section-card composer-card">
        <h2 className="section-title">Nội dung cần gửi</h2>
        <div className="composer-grid">
          <div className="composer-pane">
            <div className="pane-header">
              <label htmlFor="send-text-input" className="pane-label">
                Văn bản nhanh
              </label>
              <div className="button-row snippet-popover-wrap">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setShowSnippetsMenu((prev) => !prev)}
                >
                  Mẫu ({snippets.length}) ▾
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handlePasteClipboard()}
                >
                  Dán từ Clipboard
                </button>
                {showSnippetsMenu && (
                  <div className="snippet-popover" role="region" aria-label="Mẫu văn bản nhanh">
                    <div className="button-row">
                      <input
                        type="text"
                        className="input input-sm"
                        placeholder="Tên mẫu để lưu văn bản hiện tại..."
                        value={newSnippetTitle}
                        onChange={(e) => setNewSnippetTitle(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={() => void handleSaveCurrentSnippet()}
                      >
                        Lưu
                      </button>
                    </div>
                    {snippets.length === 0 ? (
                      <div className="muted-cell" style={{ padding: '6px 4px', fontSize: 12 }}>
                        Chưa có mẫu nào. Nhập văn bản rồi bấm Lưu.
                      </div>
                    ) : (
                      snippets.map((sn) => (
                        <div key={sn.id} className="snippet-item-row">
                          <button
                            type="button"
                            className="snippet-item-btn"
                            onClick={() => {
                              setDraftText(sn.content);
                              setShowSnippetsMenu(false);
                            }}
                          >
                            <div className="snippet-item-title">{sn.title}</div>
                            <div className="snippet-item-preview">{sn.content}</div>
                          </button>
                          <button
                            type="button"
                            className="icon-remove-btn"
                            aria-label={`Xóa mẫu ${sn.title}`}
                            onClick={() => void deleteSnippet(sn.id)}
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
            <textarea
              id="send-text-input"
              className="composer-textarea"
              placeholder="Nhập hoặc dán văn bản tại đây..."
              value={draftText}
              onPaste={handleComposerPaste}
              onChange={(e) => setDraftText(e.target.value)}
            />
          </div>

          <div className="composer-pane">
            <div className="pane-header">
              <span className="pane-label">File &amp; Thư mục</span>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handlePasteImage()}
                >
                  Dán ảnh
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handlePickFiles()}
                >
                  + Chọn File
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handlePickFolder()}
                >
                  + Chọn Thư mục
                </button>
              </div>
            </div>
            <div
              className={`dropzone ${isDragOver ? 'dropzone-active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsDragOver(false);
                }
              }}
              onDrop={handleDrop}
            >
              <div className="dropzone-icon" aria-hidden="true">
                <UploadCloudIcon size={28} />
              </div>
              <p className="dropzone-title">Kéo thả file hoặc thư mục vào đây</p>
              <p className="dropzone-sub">
                Truyền trực tiếp qua TLS nội bộ, giữ nguyên cấu trúc thư mục.
              </p>
            </div>

            {selectedPaths.length > 0 && (
              <div className="selected-files-box">
                <div className="selected-files-header">
                  <span>
                    Đã chọn {selectedPaths.length} mục
                    {inspected
                      ? ` · ${inspected.totalFiles} tệp (${formatBytes(inspected.totalSize)})`
                      : ''}
                  </span>
                  <button
                    type="button"
                    className="link-button"
                    onClick={handleClearAllSelectedPaths}
                  >
                    Xóa tất cả
                  </button>
                </div>

                {inspected && inspected.totalFiles >= 2 && (
                  <div className="file-summary-bar">
                    <label className="zip-toggle-label">
                      <input
                        type="checkbox"
                        checked={bundleZip}
                        onChange={(e) => setBundleZip(e.target.checked)}
                      />
                      <span>Gộp thành 1 tệp .zip khi gửi</span>
                    </label>
                    {inspected.totalFiles > 20 && (
                      <span className="badge badge-info">Gợi ý tăng tốc (&gt;20 tệp)</span>
                    )}
                  </div>
                )}

                <ul className="selected-files-list">
                  {selectedPaths.map((filePath) => {
                    const imgPreview = stagedImages[filePath];
                    const info = inspectedByPath.get(filePath);
                    const thumbSrc = imgPreview?.dataUrl ?? info?.thumbnailDataUrl;
                    return (
                      <li key={filePath} className="selected-file-item" title={filePath}>
                        <div className="selected-file-left">
                          {thumbSrc ? (
                            <img
                              src={thumbSrc}
                              alt={imgPreview ? imgPreview.name : getBaseName(filePath)}
                              className="staged-image-thumb"
                            />
                          ) : info ? (
                            <span className={`file-cat-badge file-cat-${info.category}`}>
                              {FILE_CATEGORY_LABEL[info.category]}
                            </span>
                          ) : null}
                          <span className="selected-file-name">
                            {imgPreview ? imgPreview.name : getBaseName(filePath)}
                            {info
                              ? info.isDirectory
                                ? ` (${info.fileCount} tệp · ${formatBytes(info.totalSize)})`
                                : ` (${formatBytes(info.totalSize)})`
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="icon-remove-btn"
                          aria-label={`Bỏ chọn ${getBaseName(filePath)}`}
                          onClick={() => handleRemoveSelectedPath(filePath)}
                        >
                          ×
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="composer-footer">
          <div className="composer-summary">
            {draftText.trim().length > 0 && (
              <span className="badge badge-neutral">
                Văn bản ({draftText.length} ký tự)
              </span>
            )}
            {selectedPaths.length > 0 && (
              <span className="badge badge-neutral">
                {selectedPaths.length} file/thư mục
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-send"
            disabled={!canSend}
            onClick={handleSendClick}
          >
            {isSending ? 'Đang gửi...' : `Gửi tới ${activeSelectedIds.length} máy`}
          </button>
        </div>
      </section>

      <WebDropModal
        open={showWebDropModal}
        initialSharedPaths={selectedPaths}
        onClose={() => setShowWebDropModal(false)}
      />

      {showAddIpModal && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-ip-title">
            <h3 id="add-ip-title" className="modal-title">
              Thêm thiết bị qua IP
            </h3>
            <p className="modal-desc">
              Nhập địa chỉ IPv4 (ví dụ <code>192.168.1.50</code>) hoặc kèm cổng (
              <code>192.168.1.50:53317</code>).
            </p>
            <form onSubmit={(e) => void handleAddManualSubmit(e)}>
              <div className="form-field">
                <label htmlFor="manual-ip-input">Địa chỉ IP</label>
                <input
                  id="manual-ip-input"
                  type="text"
                  className="input"
                  placeholder="192.168.1.50"
                  value={manualIp}
                  onChange={(e) => setManualIp(e.target.value)}
                  autoFocus
                />
              </div>
              {manualIpError && <p className="field-error">{manualIpError}</p>}
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddIpModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={isAddingIp}>
                  {isAddingIp ? 'Đang kiểm tra...' : 'Thêm thiết bị'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pinPromptPeers.length > 0 && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="pin-modal-title">
            <h3 id="pin-modal-title" className="modal-title">
              Nhập mã PIN cho thiết bị nhận
            </h3>
            <p className="modal-desc">
              Chỉ các thiết bị chưa tin cậy có bật bảo vệ PIN mới cần nhập mã.
            </p>
            <form onSubmit={(e) => void handlePinSubmit(e)}>
              <div className="pin-field-stack">
                {pinPromptPeers.map((peer) => {
                  const inputId = `pin-input-${peer.device_id}`;
                  return (
                    <div key={peer.device_id} className="form-field">
                      <label htmlFor={inputId}>
                        PIN cho {peer.display_name} ({peer.ip})
                      </label>
                      <input
                        id={inputId}
                        type="password"
                        className="input"
                        placeholder="Nhập mã PIN..."
                        value={pinValues[peer.device_id] ?? ''}
                        onChange={(e) =>
                          setPinValues((prev) => ({
                            ...prev,
                            [peer.device_id]: e.target.value,
                          }))
                        }
                        autoFocus={peer.device_id === pinPromptPeers[0].device_id}
                      />
                    </div>
                  );
                })}
              </div>
              {pinModalError && <p className="field-error">{pinModalError}</p>}
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setPinPromptPeers([]);
                    setPinModalError('');
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSending}>
                  Xác nhận gửi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
