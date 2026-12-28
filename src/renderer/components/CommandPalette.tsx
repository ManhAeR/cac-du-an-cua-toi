import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { SearchCommandIcon } from './Icons';

interface CommandAction {
  id: string;
  group: string;
  label: string;
  keywords: string;
  run: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveTab,
    peers,
    snippets,
    setDraftText,
    openChatWithPeer,
    updateSettings,
    openFolder,
    toggleMiniDrop,
    refreshPeers,
    showToast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 10);
    return () => clearTimeout(timer);
  }, [commandPaletteOpen]);

  const actions = useMemo<CommandAction[]>(() => {
    const items: CommandAction[] = [
      {
        id: 'nav-send',
        group: 'Điều hướng',
        label: 'Đi tới màn hình Gửi tệp & văn bản',
        keywords: 'gui send file van ban',
        run: () => setActiveTab('send'),
      },
      {
        id: 'nav-chat',
        group: 'Điều hướng',
        label: 'Mở khung Trao đổi 1-1 LAN',
        keywords: 'chat trao doi nhan tin',
        run: () => setActiveTab('chat'),
      },
      {
        id: 'nav-history',
        group: 'Điều hướng',
        label: 'Xem Lịch sử truyền nhận',
        keywords: 'lich su history',
        run: () => setActiveTab('history'),
      },
      {
        id: 'nav-trusted',
        group: 'Điều hướng',
        label: 'Quản lý Thiết bị tin cậy',
        keywords: 'tin cay trusted bao mat',
        run: () => setActiveTab('trusted'),
      },
      {
        id: 'nav-settings',
        group: 'Điều hướng',
        label: 'Mở Cài đặt mLANDrop',
        keywords: 'cai dat settings pin theme',
        run: () => setActiveTab('settings'),
      },
      {
        id: 'nav-help',
        group: 'Điều hướng',
        label: 'Xem Hướng dẫn sử dụng chi tiết',
        keywords: 'huong dan help faq',
        run: () => setActiveTab('help'),
      },
      {
        id: 'act-mini-drop',
        group: 'Tiện ích',
        label: 'Bật / Tắt cửa sổ Thả Nhanh nổi (Mini Drop)',
        keywords: 'mini drop noi cua so tha nhanh',
        run: () => void toggleMiniDrop(),
      },
      {
        id: 'act-open-folder',
        group: 'Tiện ích',
        label: 'Mở thư mục lưu tệp nhận được',
        keywords: 'mo thu muc download folder',
        run: () => void openFolder(),
      },
      {
        id: 'act-refresh-peers',
        group: 'Tiện ích',
        label: 'Quét lại thiết bị trong mạng LAN',
        keywords: 'quet lan refresh peers',
        run: () => void refreshPeers(),
      },
      {
        id: 'mode-auto-trusted',
        group: 'Chế độ nhận',
        label: 'Chuyển chế độ nhận: Tự nhận máy tin cậy',
        keywords: 'che do nhan tu nhan trusted',
        run: () => {
          void updateSettings({ receiveMode: 'auto_accept_trusted' });
          showToast('success', 'Đã chuyển sang: Tự nhận máy tin cậy.');
        },
      },
      {
        id: 'mode-disabled',
        group: 'Chế độ nhận',
        label: 'Tắt nhận tạm thời',
        keywords: 'tat nhan disable',
        run: () => {
          void updateSettings({ receiveMode: 'disabled' });
          showToast('info', 'Đã tắt nhận tạm thời.');
        },
      },
    ];

    for (const peer of peers) {
      items.push({
        id: `peer-chat-${peer.device_id}`,
        group: 'Thiết bị LAN',
        label: `Nhắn tin với ${peer.display_name} (${peer.ip})`,
        keywords: `${peer.display_name} ${peer.ip} chat peer`,
        run: () => openChatWithPeer(peer.device_id),
      });
    }

    for (const snippet of snippets) {
      items.push({
        id: `snippet-${snippet.id}`,
        group: 'Mẫu văn bản',
        label: `Chèn mẫu: ${snippet.title}`,
        keywords: `${snippet.title} ${snippet.content} mau snippet`,
        run: () => {
          setDraftText(snippet.content);
          setActiveTab('send');
          showToast('info', `Đã chèn mẫu "${snippet.title}".`);
        },
      });
    }

    return items;
  }, [
    peers,
    snippets,
    setActiveTab,
    toggleMiniDrop,
    openFolder,
    refreshPeers,
    updateSettings,
    showToast,
    openChatWithPeer,
    setDraftText,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  if (!commandPaletteOpen) {
    return null;
  }

  const execute = (action: CommandAction) => {
    setCommandPaletteOpen(false);
    action.run();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setCommandPaletteOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length,
      );
      return;
    }
    if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault();
      execute(filtered[selectedIndex]);
    }
  };

  return (
    <div
      className="cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Bảng lệnh nhanh"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div className="cmd-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-search-row">
          <SearchCommandIcon size={16} />
          <input
            ref={inputRef}
            type="text"
            className="cmd-search-input"
            placeholder="Gõ tên máy LAN, mẫu văn bản, chế độ nhận hoặc tab..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
          <kbd className="cmd-kbd">ESC</kbd>
        </div>

        <div className="cmd-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="empty-state" style={{ padding: '20px' }}>
              Không tìm thấy lệnh phù hợp với "{query}".
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={`cmd-item ${idx === selectedIndex ? 'cmd-item-active' : ''}`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => execute(item)}
              >
                <span>{item.label}</span>
                <span className="cmd-item-group">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
