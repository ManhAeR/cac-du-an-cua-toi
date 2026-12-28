// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyMismatchPayload } from '../../../shared/ipc-api';
import type { IncomingPrompt } from '../../../shared/protocol';
import { IncomingModal } from '../IncomingModal';

const UNTRUSTED_TEXT_PROMPT: IncomingPrompt = {
  transfer_id: 'tx-1',
  kind: 'text',
  sender: {
    protocol_version: 1,
    device_id: 'dev-sender-9',
    display_name: 'Laptop-Minh',
    os: 'win32',
    tcp_port: 53317,
    pin_required: false,
    ed25519_pubkey: 'pub-minh',
    tls_cert_fingerprint: 'fp-minh',
  },
  sender_ip: '192.168.1.44',
  is_trusted: false,
  verification_code: '482910',
  text_preview: 'Chào bạn, đây là ghi chú họp chiều nay.',
  files: [],
  total_size: 46,
};

const KEY_MISMATCH_ALERT: KeyMismatchPayload = {
  deviceId: 'dev-ketoan',
  displayName: 'PC-KeToan',
  ip: '192.168.1.99',
};

describe('IncomingModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows 6-digit verification code and trust toggle for untrusted requests', async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn().mockResolvedValue(undefined);
    const onDismissKeyMismatch = vi.fn();

    render(
      <IncomingModal
        prompt={UNTRUSTED_TEXT_PROMPT}
        keyMismatch={null}
        onRespond={onRespond}
        onDismissKeyMismatch={onDismissKeyMismatch}
      />,
    );

    expect(screen.getByText('482910')).toBeInTheDocument();
    expect(screen.getByText('Chào bạn, đây là ghi chú họp chiều nay.')).toBeInTheDocument();
    expect(screen.getByText('Laptop-Minh')).toBeInTheDocument();
    expect(screen.getByText(/Thiết bị mới/)).toBeInTheDocument();

    const trustCheckbox = screen.getByLabelText(/Luôn tin cậy máy này/i);
    await user.click(trustCheckbox);
    await user.click(screen.getByRole('button', { name: 'Chấp nhận' }));

    expect(onRespond).toHaveBeenCalledWith('tx-1', {
      accepted: true,
      trust_sender: true,
      copy_text: false,
    });
  });

  it('renders red KeyMismatchAlert with sender info and NO accept button', async () => {
    const user = userEvent.setup();
    const onRespond = vi.fn().mockResolvedValue(undefined);
    const onDismissKeyMismatch = vi.fn();

    render(
      <IncomingModal
        prompt={null}
        keyMismatch={KEY_MISMATCH_ALERT}
        onRespond={onRespond}
        onDismissKeyMismatch={onDismissKeyMismatch}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveClass('modal-card-danger');
    expect(screen.getByText(/Cảnh báo bảo mật: Khóa thiết bị thay đổi/i)).toBeInTheDocument();
    expect(screen.getByText('PC-KeToan')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.99')).toBeInTheDocument();
    expect(screen.getByText('dev-ketoan')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /Chấp nhận/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(onDismissKeyMismatch).toHaveBeenCalledTimes(1);
  });
});
