import { useMemo, useState } from 'react';
import { APP_COPYRIGHT, formatAppVersion } from '../../shared/appMeta';
import { type NavTab, useAppStore } from '../store/appStore';

type HelpCategoryId =
  | 'all'
  | 'quickstart'
  | 'transfer'
  | 'webdrop'
  | 'security'
  | 'automation'
  | 'troubleshoot';

interface HelpStep {
  title: string;
  detail: string;
}

interface HelpTopic {
  id: Exclude<HelpCategoryId, 'all'>;
  badge: string;
  title: string;
  summary: string;
  keywords: string[];
  steps: HelpStep[];
  tip?: string;
  actionTab?: NavTab;
  actionLabel?: string;
}

const CATEGORY_TABS: Array<{ id: HelpCategoryId; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'quickstart', label: 'Bắt đầu nhanh' },
  { id: 'transfer', label: 'Gửi tệp & Ảnh' },
  { id: 'webdrop', label: 'Web & Mã QR' },
  { id: 'security', label: 'Bảo mật & PIN' },
  { id: 'automation', label: 'Đồng bộ & Tiện ích' },
  { id: 'troubleshoot', label: 'Xử lý sự cố' },
];

export function HelpView() {
  const { setActiveTab, settings, localInfo, firewall, writeClipboardText, openFolder } =
    useAppStore();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<HelpCategoryId>('all');

  const hotkeyLabel = settings?.globalHotkey?.trim() || 'Đang tắt';
  const downloadDir = settings?.downloadDir || 'Downloads\\mLANDrop';

  const topics: HelpTopic[] = useMemo(
    () => [
      {
        id: 'quickstart',
        badge: 'Bước 1',
        title: 'Bắt đầu nhanh trong 3 bước',
        summary: 'Kết nối hai máy tính trong cùng mạng LAN và chuyển dữ liệu chỉ trong vài giây.',
        keywords: ['bat dau', 'ket noi', 'lan', 'ip', 'may tinh', 'quét', 'tu dong'],
        steps: [
          {
            title: '1. Mở mLANDrop trên cả hai máy tính cùng mạng LAN',
            detail:
              'Hai PC kết nối chung bộ định tuyến (Ethernet hoặc Wi-Fi nội bộ). Danh sách thiết bị trực tuyến sẽ tự động xuất hiện sau 2–3 giây mà không cần cấu hình IP.',
          },
          {
            title: '2. Chọn một hoặc nhiều máy nhận',
            detail:
              'Tích chọn các máy muốn gửi trong tab Gửi. Nếu router hoặc VLAN chặn gói tin quét tự động, bấm nút "+ Nhập IP" và nhập địa chỉ IP của máy nhận (ví dụ 192.168.1.50).',
          },
          {
            title: '3. Nhập nội dung hoặc kéo-thả tệp và bấm Gửi',
            detail:
              'Bạn có thể gửi đồng thời văn bản lẫn nhiều tệp/thư mục cùng lúc tới nhiều PC song song mà máy chậm không làm nghẽn máy nhanh.',
          },
        ],
        tip: localInfo
          ? `Địa chỉ hiện tại của máy bạn là ${localInfo.ip}:${localInfo.tcp_port} (tên hiển thị: ${localInfo.display_name}).`
          : undefined,
        actionTab: 'send',
        actionLabel: 'Đi tới màn hình Gửi',
      },
      {
        id: 'transfer',
        badge: 'Gửi & Nhận',
        title: 'Gửi văn bản, ảnh chụp màn hình và tệp dung lượng lớn',
        summary: 'Tối ưu tốc độ tối đa mạng LAN, hỗ trợ tạm dừng, truyền tiếp và chống ghi đè.',
        keywords: [
          'van ban',
          'anh chup',
          'screenshot',
          'ctrl+v',
          'file lon',
          'tam dung',
          'pause',
          'resume',
          'bang thong',
          'toc do',
          'chuot phai',
          'explorer',
        ],
        steps: [
          {
            title: 'Dán ảnh chụp màn hình trực tiếp (Ctrl+V)',
            detail:
              'Chụp màn hình bằng Win+Shift+S, sau đó nhấn Ctrl+V trong ô văn bản hoặc bấm nút "Dán ảnh". mLANDrop tự tạo ảnh PNG, hiển thị ảnh thu nhỏ xem trước và gửi đi ngay.',
          },
          {
            title: 'Gửi nhanh từ Clipboard bằng phím tắt toàn cục',
            detail: `Bấm phím tắt hiện tại (${hotkeyLabel}) ở bất kỳ ứng dụng nào để bật mLANDrop và điền sẵn nội dung Clipboard. Văn bản dài quá 10 MB sẽ tự chuyển thành tệp .txt.`,
          },
          {
            title: 'Tạm dừng / Tiếp tục (Pause/Resume) & Giới hạn tốc độ',
            detail:
              'Tệp lớn được chia thành các khối 4 MB kiểm chứng SHA-256 từng khối. Bạn có thể bấm "Tạm dừng" ở thanh tiến trình bên dưới và bấm "Tiếp tục" bất cứ lúc nào trong vòng 24 giờ mà máy nhận không bị hỏi lại. Có thể đặt giới hạn tốc độ (10–100 MB/s) trong Cài đặt.',
          },
          {
            title: 'Gửi trực tiếp từ menu chuột phải Windows Explorer',
            detail:
              'Bật mục "Thêm Gửi qua mLANDrop vào menu chuột phải Explorer" trong Cài đặt (không cần quyền Admin). Sau đó chuột phải bất kỳ tệp hoặc thư mục nào ngoài màn hình để gửi nhanh.',
          },
          {
            title: 'Gộp nhiều tệp thành 1 file .zip & Đo tốc độ LAN (Mới ở v2.5)',
            detail:
              'Khi chọn từ 2 tệp trở lên (đặc biệt trên 20 tệp nhỏ), mLANDrop gợi ý tích "Gộp thành 1 tệp .zip khi gửi" để tăng tốc mạng LAN. Ngoài ra mỗi thẻ thiết bị hiển thị độ trễ ms và nút "Đo LAN" kiểm tra băng thông thực ngay trong bộ nhớ mà không ghi rác ổ cứng.',
          },
        ],
        tip: `Tệp nhận được lưu mặc định tại "${downloadDir}". Nếu trùng tên, mLANDrop tự đổi thành "tên (1).ext" và không bao giờ ghi đè âm thầm.`,
        actionTab: 'send',
        actionLabel: 'Thử gửi ngay',
      },
      {
        id: 'webdrop',
        badge: 'Đa thiết bị',
        title: 'Chia sẻ với điện thoại & PC chưa cài app (Web & Mã QR)',
        summary: 'Mở nhanh một trang Web tạm trong mạng LAN có mã QR và PIN 4 số bảo vệ.',
        keywords: ['web', 'qr', 'dien thoai', 'android', 'ios', 'trinh duyet', 'khong can cai'],
        steps: [
          {
            title: '1. Bật phiên Web & Mã QR',
            detail:
              'Tại tab Gửi, chọn trước các tệp muốn chia sẻ (nếu có), sau đó bấm nút "Web & QR" → "Bật phiên Web & Tạo mã QR".',
          },
          {
            title: '2. Quét mã QR hoặc mở đường dẫn nội bộ',
            detail:
              'Dùng camera điện thoại (cùng Wi-Fi với PC) quét mã QR hiển thị trên màn hình, hoặc mở đường dẫn LAN trên trình duyệt Chrome/Edge của PC khác.',
          },
          {
            title: '3. Nhập mã PIN 4 số để gửi hoặc tải tệp',
            detail:
              'Trình duyệt có thể gửi văn bản, tải tệp lên PC hoặc tải xuống các tệp bạn đã chọn chia sẻ. Phiên Web tự động tắt sau 15 phút hoặc ngay khi bạn bấm "Dừng phiên Web".',
          },
        ],
        tip: 'Mã QR được tạo hoàn toàn offline trên máy tính của bạn, không gửi dữ liệu ra ngoài Internet. Nhập sai PIN 6 lần liên tiếp sẽ tự khóa tạm 1 phút.',
        actionTab: 'send',
        actionLabel: 'Mở tab Gửi để bật Web & QR',
      },
      {
        id: 'security',
        badge: 'Bảo mật',
        title: 'Chế độ nhận, Thiết bị tin cậy, Mã đối chiếu & Mã PIN',
        summary: 'Bảo vệ dữ liệu khi dùng chung mạng LAN văn phòng với mã hóa TLS 1.3 và chữ ký Ed25519.',
        keywords: [
          'bao mat',
          'pin',
          'tin cay',
          'trusted',
          'che do nhan',
          'tls',
          '6 so',
          'canh bao do',
          'biet danh',
          'alias',
        ],
        steps: [
          {
            title: 'Chọn 1 trong 4 Chế độ nhận ở cột bên trái',
            detail:
              '• Hỏi trước: luôn hiện hộp thoại xác nhận trước khi nhận.\n• Tự nhận máy tin cậy: máy đã ghim tin cậy được nhận thẳng, máy lạ vẫn hỏi.\n• Chỉ máy tin cậy: chặn hoàn toàn mọi máy chưa tin cậy.\n• Tắt nhận: từ chối tạm thời mọi kết nối đến.',
          },
          {
            title: 'Đối chiếu mã 6 chữ số & Ghim thiết bị tin cậy',
            detail:
              'Lần đầu nhận từ máy mới, cả hai màn hình hiện cùng một mã 6 chữ số để đối chiếu. Tích chọn "Luôn tin cậy máy này" để lưu khóa Ed25519 và bỏ qua hỏi PIN ở các lần sau. Bạn có thể đặt "Biệt danh" dễ nhớ trong tab Tin cậy.',
          },
          {
            title: 'Hiểu về cảnh báo đỏ "Khóa thiết bị thay đổi"',
            detail:
              'Nếu một máy dùng cùng mã thiết bị với PC tin cậy nhưng khóa Ed25519 khác đi, mLANDrop sẽ chặn cứng và hiện cảnh báo đỏ để ngăn giả mạo. Chỉ gỡ tin cậy và kết nối lại nếu bạn chắc chắn máy kia vừa cài lại hệ điều hành.',
          },
          {
            title: 'Bật mã PIN bảo vệ (scrypt + muối ngẫu nhiên)',
            detail:
              'Trong Cài đặt, bật "Bảo vệ bằng mã PIN" và đặt mã mới. Chỉ các máy chưa tin cậy mới phải nhập PIN khi gửi tới bạn.',
          },
        ],
        actionTab: 'trusted',
        actionLabel: 'Quản lý Thiết bị tin cậy',
      },
      {
        id: 'automation',
        badge: 'Tự động hóa',
        title: 'Đồng bộ Clipboard 2 chiều, Phân loại thư mục & Chạy nền',
        summary: 'Thiết lập một lần để mLANDrop phục vụ mượt mà suốt ngày làm việc.',
        keywords: [
          'clipboard',
          'dong bo',
          'thu muc',
          'ngay',
          'may gui',
          'am thanh',
          'khoi dong',
          'system tray',
          'portable',
        ],
        steps: [
          {
            title: 'Đồng bộ Clipboard 2 chiều cho máy tin cậy',
            detail:
              'Bật trong Cài đặt hoặc bật/tắt nhanh từ biểu tượng mLANDrop dưới khay hệ thống (System Tray). Khi bạn sao chép văn bản ở máy A, các máy tin cậy trực tuyến sẽ tự nhận và chép sẵn vào Clipboard (tự chặn vòng lặp và tự bỏ qua khóa riêng tư / nội dung ẩn của trình quản lý mật khẩu).',
          },
          {
            title: 'Tự động phân loại thư mục nhận & Âm báo',
            detail:
              'Trong Cài đặt, chọn "Phân loại thư mục lưu" theo Tên máy gửi hoặc theo Ngày (YYYY-MM-DD) để thư mục tải về luôn gọn gàng. Có thể bật/tắt âm báo chuông nhẹ.',
          },
          {
            title: 'Chạy ẩn dưới System Tray & Khởi động cùng Windows',
            detail:
              'Bật "Khởi động cùng Windows" để mLANDrop tự mở ẩn dưới khay hệ thống khi bật máy. Với bản Portable, chỉ cần đặt tệp rỗng "portable.flag" cùng thư mục file .exe để lưu toàn bộ dữ liệu tại thư mục "data" cạnh file chạy.',
          },
          {
            title: 'Trao đổi 1-1 LAN, Bảng lệnh Ctrl+K, Cửa sổ Mini Drop & Sao lưu cấu hình (v2.5)',
            detail:
              '• Tab Trao đổi: nhắn tin 1-1 dạng bong bóng, nhấn Enter gửi nhanh, Ctrl+V dán ảnh trực tiếp.\n• Phím tắt Ctrl+K: tìm nhanh máy LAN, chuyển tab, chèn mẫu văn bản đã lưu.\n• Nút Mini Drop trên thanh tiêu đề (hoặc khay hệ thống): ghim cửa sổ thả nhanh nhỏ gọn luôn nổi trên mọi ứng dụng.\n• Trong Cài đặt: dùng Xuất / Nhập cấu hình (.json) để đồng bộ danh sách máy tin cậy & mẫu văn bản sang máy mới (không bao gồm khóa riêng tư hay mã PIN).',
          },
        ],
        actionTab: 'settings',
        actionLabel: 'Mở Cài đặt',
      },
      {
        id: 'troubleshoot',
        badge: 'Khắc phục',
        title: 'Xử lý sự cố thường gặp (FAQ)',
        summary: 'Cách khắc phục nhanh khi không thấy máy trong LAN hoặc bị tường lửa Windows chặn.',
        keywords: [
          'loi',
          'su co',
          'khong thay may',
          'firewall',
          'tuong lua',
          'wsl',
          'docker',
          'vpn',
          'rot mang',
          'faq',
        ],
        steps: [
          {
            title: 'Không thấy PC kia dù chung mạng LAN?',
            detail:
              '1) Vào Cài đặt → kiểm tra mục "Card mạng ưu tiên" và chọn đúng card Ethernet/Wi-Fi thật (tránh card ảo WSL, Docker hoặc VPN).\n2) Nếu mạng công ty chặn UDP Broadcast/Multicast, hãy bấm "+ Nhập IP" ở tab Gửi để kết nối thẳng bằng IPv4.',
          },
          {
            title: 'Bị tường lửa Windows (Windows Firewall) chặn cổng?',
            detail:
              'Mở PowerShell với quyền Administrator và chạy lệnh mở luật cho mạng Private/Domain (không mở trên mạng Public). Nếu biểu ngữ cảnh báo tường lửa đang hiện ở đầu ứng dụng, bạn có thể bấm nút sao chép lệnh ngay bên dưới.',
          },
          {
            title: 'Mất mạng giữa chừng khi đang gửi tệp lớn?',
            detail:
              'mLANDrop tự thử kết nối lại trong 30 giây đầu; nếu mạng vẫn đứt, phiên truyền sẽ nằm ở thanh dưới cùng trong 24 giờ. Khi có mạng lại, bấm "Tiếp tục" để nối từ khối 4 MB kế tiếp. Nếu tệp nguồn bị chỉnh sửa trước khi tiếp tục, app tự gửi lại từ đầu để bảo đảm toàn vẹn.',
          },
        ],
        actionTab: 'settings',
        actionLabel: 'Kiểm tra Card mạng trong Cài đặt',
      },
    ],
    [downloadDir, hotkeyLabel, localInfo],
  );

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topics.filter((topic) => {
      if (category !== 'all' && topic.id !== category) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        topic.title.toLowerCase().includes(q) ||
        topic.summary.toLowerCase().includes(q) ||
        topic.keywords.some((kw) => kw.includes(q)) ||
        topic.steps.some(
          (step) =>
            step.title.toLowerCase().includes(q) || step.detail.toLowerCase().includes(q),
        )
      );
    });
  }, [topics, category, query]);

  return (
    <div className="view-container">
      <section className="section-card">
        <div className="section-header">
          <div>
            <div className="brand-title-row">
              <h2 className="section-title">Hướng dẫn sử dụng mLANDrop chi tiết</h2>
              <span className="version-badge">
                {formatAppVersion(localInfo?.app_version)}
              </span>
            </div>
            <p className="section-desc">
              Tra cứu nhanh cách kết nối LAN, trao đổi 1-1, Mini Drop, chia sẻ Web &amp; QR, bảo mật PIN và xử lý sự cố
            </p>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void openFolder()}
            >
              Mở thư mục nhận tệp
            </button>
            {firewall && !firewall.ok && firewall.fix_command && (
              <button
                type="button"
                className="btn btn-warning btn-sm"
                onClick={() => void writeClipboardText(firewall.fix_command!)}
              >
                Sao chép lệnh mở Firewall
              </button>
            )}
          </div>
        </div>

        <div className="help-toolbar">
          <input
            type="search"
            className="input"
            aria-label="Tìm nhanh hướng dẫn"
            placeholder="Tìm hướng dẫn (ví dụ: QR, PIN, Firewall, ảnh chụp, Clipboard, WSL)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="help-category-pills" role="tablist" aria-label="Nhóm chủ đề hướng dẫn">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={category === tab.id}
                className={`help-pill ${category === tab.id ? 'help-pill-active' : ''}`}
                onClick={() => setCategory(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="help-shortcuts-bar">
          <span className="help-shortcut-item">
            <kbd>Ctrl + K</kbd> Bảng lệnh nhanh
          </span>
          <span className="help-shortcut-item">
            <kbd>{hotkeyLabel}</kbd> Gửi nhanh Clipboard
          </span>
          <span className="help-shortcut-item">
            <kbd>Win + Shift + S</kbd> → <kbd>Ctrl + V</kbd> Dán ảnh chụp màn hình
          </span>
          <span className="help-shortcut-item">
            <kbd>Cổng mặc định</kbd> TCP/UDP 53317 (TLS 1.3)
          </span>
        </div>
      </section>

      {filteredTopics.length === 0 ? (
        <section className="section-card">
          <div className="empty-state">
            <p className="empty-title">Không tìm thấy mục hướng dẫn nào khớp với "{query}".</p>
            <p className="empty-hint">
              Thử từ khóa khác như <strong>QR</strong>, <strong>PIN</strong>,{' '}
              <strong>Firewall</strong>, <strong>Clipboard</strong> hoặc chọn nhóm{' '}
              <strong>Tất cả</strong>.
            </p>
          </div>
        </section>
      ) : (
        <div className="help-topic-grid">
          {filteredTopics.map((topic) => (
            <article key={topic.id} className="section-card help-topic-card">
              <div className="help-topic-header">
                <div>
                  <span className="badge badge-info">{topic.badge}</span>
                  <h3 className="help-topic-title">{topic.title}</h3>
                  <p className="section-desc">{topic.summary}</p>
                </div>
                {topic.actionTab && topic.actionLabel && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => setActiveTab(topic.actionTab!)}
                  >
                    {topic.actionLabel}
                  </button>
                )}
              </div>

              <ol className="help-steps-list">
                {topic.steps.map((step) => (
                  <li key={step.title} className="help-step-item">
                    <div className="help-step-title">{step.title}</div>
                    <p className="help-step-detail">{step.detail}</p>
                  </li>
                ))}
              </ol>

              {topic.tip && (
                <div className="help-tip-box">
                  <strong>Mẹo:</strong> {topic.tip}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <div className="help-copyright-footer">{APP_COPYRIGHT}</div>
    </div>
  );
}
