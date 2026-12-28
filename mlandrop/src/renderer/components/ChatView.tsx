import { type ClipboardEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatTimestamp } from '../lib/ipc';
import { useAppStore } from '../store/appStore';

export function ChatView() {
  const {
    peers,
    trustedPeers,
    history,
    chatPeerId,
    setChatPeerId,
    sendText,
    sendPaths,
    pickFiles,
    stageClipboardImage,
    writeClipboardText,
    openFolder,
    showToast,
  } = useAppStore();

  const [messageText, setMessageText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Merge online peers + historical peer IDs so user can also browse past conversations.
  const conversationPeers = useMemo(() => {
    const map = new Map<
      string,
      { deviceId: string; name: string; online: boolean; ip?: string; lastAt: number }
    >();
    const trustedAlias = new Map(trustedPeers.map((t) => [t.device_id, t.alias]));

    for (const peer of peers) {
      map.set(peer.device_id, {
        deviceId: peer.device_id,
        name: trustedAlias.get(peer.device_id) || peer.display_name,
        online: true,
        ip: peer.ip,
        lastAt: peer.last_seen_ms,
      });
    }

    for (const entry of history) {
      if (!entry.peer_device_id) continue;
      const existing = map.get(entry.peer_device_id);
      if (existing) {
        existing.lastAt = Math.max(existing.lastAt, entry.created_at);
      } else {
        map.set(entry.peer_device_id, {
          deviceId: entry.peer_device_id,
          name: trustedAlias.get(entry.peer_device_id) || entry.peer_name,
          online: false,
          lastAt: entry.created_at,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.lastAt - a.lastAt;
    });
  }, [peers, trustedPeers, history]);

  const activePeerId =
    chatPeerId && conversationPeers.some((p) => p.deviceId === chatPeerId)
      ? chatPeerId
      : (conversationPeers[0]?.deviceId ?? null);

  const activePeer = conversationPeers.find((p) => p.deviceId === activePeerId) ?? null;

  const threadMessages = useMemo(() => {
    if (!activePeerId) return [];
    return history
      .filter((item) => item.peer_device_id === activePeerId)
      .slice()
      .sort((a, b) => a.created_at - b.created_at);
  }, [history, activePeerId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [threadMessages.length, activePeerId]);

  const handleSend = async () => {
    const text = messageText.trim();
    if (!text || !activePeer || !activePeer.online || isSending) return;
    setIsSending(true);
    try {
      await sendText([activePeer.deviceId], text);
      setMessageText('');
    } catch (err) {
      showToast('error', `Không gửi được tin nhắn: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!activePeer?.online) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const hasImage = Array.from(items).some((it) => it.type.startsWith('image/'));
    if (hasImage) {
      e.preventDefault();
      void (async () => {
        try {
          const staged = await stageClipboardImage();
          if (staged) {
            await sendPaths([activePeer.deviceId], [staged.filePath]);
          }
        } catch (err) {
          showToast(
            'error',
            `Không gửi được ảnh chụp: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      })();
    }
  };

  const handleAttachFile = async () => {
    if (!activePeer?.online) return;
    try {
      const files = await pickFiles();
      if (files.length > 0) {
        await sendPaths([activePeer.deviceId], files);
      }
    } catch (err) {
      showToast('error', `Không chọn được tệp: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="view-container">
      <div className="chat-layout">
        <aside className="chat-peer-list" aria-label="Cuộc trò chuyện LAN">
          <div className="panel-eyebrow" style={{ padding: '4px 6px' }}>
            Trao đổi 1-1 LAN
          </div>
          {conversationPeers.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 8px' }}>
              Chưa có thiết bị hoặc lịch sử trò chuyện nào.
            </div>
          ) : (
            conversationPeers.map((peer) => (
              <button
                key={peer.deviceId}
                type="button"
                className={`chat-peer-btn ${peer.deviceId === activePeerId ? 'chat-peer-btn-active' : ''}`}
                onClick={() => setChatPeerId(peer.deviceId)}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <strong style={{ fontSize: 13 }}>{peer.name}</strong>
                  <span className={`badge ${peer.online ? 'badge-success' : 'badge-neutral'}`}>
                    {peer.online ? 'Trực tuyến' : 'Ngoại tuyến'}
                  </span>
                </div>
                <span className="muted-cell" style={{ fontSize: 11.5 }}>
                  {peer.ip ?? 'Lịch sử trước đây'}
                </span>
              </button>
            ))
          )}
        </aside>

        <section className="chat-thread-panel" aria-label="Nội dung trao đổi">
          {!activePeer ? (
            <div className="empty-state" style={{ margin: 'auto' }}>
              Chọn một thiết bị LAN ở cột bên trái để bắt đầu nhắn tin &amp; gửi tệp 1-1.
            </div>
          ) : (
            <>
              <div className="chat-thread-header">
                <div>
                  <h2 className="section-title" style={{ margin: 0, fontSize: 15 }}>
                    {activePeer.name}
                  </h2>
                  <span className="section-desc">
                    {activePeer.online
                      ? `Đang trực tuyến (${activePeer.ip}) · Mã hóa TLS 1.3`
                      : 'Thiết bị đang ngoại tuyến (chỉ xem lịch sử)'}
                  </span>
                </div>
              </div>

              <div className="chat-messages-scroll">
                {threadMessages.length === 0 ? (
                  <div className="empty-state" style={{ margin: 'auto' }}>
                    Chưa có tin nhắn hoặc tệp nào với {activePeer.name}. Nhập bên dưới và nhấn Enter để gửi!
                  </div>
                ) : (
                  threadMessages.map((msg) => {
                    const isSent = msg.direction === 'sent';
                    const bodyText = msg.text_content ?? msg.summary;
                    return (
                      <div
                        key={msg.id}
                        className={`chat-bubble ${isSent ? 'chat-bubble-sent' : 'chat-bubble-received'}`}
                      >
                        {msg.kind === 'files' ? (
                          <div>
                            <strong>📎 {msg.summary}</strong>
                            <div style={{ fontSize: 11.5, opacity: 0.85 }}>
                              {formatBytes(msg.total_size)}
                            </div>
                          </div>
                        ) : (
                          <div style={{ whiteSpace: 'pre-wrap' }}>{bodyText}</div>
                        )}
                        <div className="chat-bubble-meta">
                          <span>{formatTimestamp(msg.created_at)}</span>
                          <div className="button-row">
                            {msg.kind === 'text' && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                style={isSent ? { color: '#ffffff' } : undefined}
                                onClick={() => void writeClipboardText(bodyText)}
                              >
                                Sao chép
                              </button>
                            )}
                            {msg.kind === 'files' && msg.saved_paths && msg.saved_paths.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void openFolder(msg.saved_paths![0])}
                              >
                                Mở thư mục
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <div className="chat-composer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!activePeer.online}
                  onClick={() => void handleAttachFile()}
                  title="Đính kèm tệp gửi ngay"
                >
                  📎 Tệp
                </button>
                <textarea
                  className="input chat-composer-input"
                  rows={1}
                  placeholder={
                    activePeer.online
                      ? `Nhắn cho ${activePeer.name} (Enter để gửi, Shift+Enter xuống dòng, Ctrl+V dán ảnh)...`
                      : 'Thiết bị đang ngoại tuyến...'
                  }
                  disabled={!activePeer.online}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!activePeer.online || !messageText.trim() || isSending}
                  onClick={() => void handleSend()}
                >
                  Gửi
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
