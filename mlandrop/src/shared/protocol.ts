export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 53317;
export const MULTICAST_ADDR = '224.0.0.167';
export const CHUNK_SIZE_BYTES = 4_194_304;
export const MAX_TEXT_BYTES = 10_485_760;
export const DISCOVERY_INTERVAL_MS = 3_000;
export const PEER_TIMEOUT_MS = 10_000;
export const RESUME_TTL_MS = 86_400_000;
export const NONCE_TTL_MS = 60_000;
export const RECONNECT_WINDOW_MS = 30_000;
export const TEXT_PREVIEW_LEN = 200;

export const AUTH_HEADERS = {
  DEVICE_ID: 'x-mlandrop-device-id',
  PUBKEY: 'x-mlandrop-pubkey',
  NONCE: 'x-mlandrop-nonce',
  SIGNATURE: 'x-mlandrop-signature',
  PIN_PROOF: 'x-mlandrop-pin-proof',
} as const;

export type ReceiveMode =
  | 'ask_always'
  | 'auto_accept_trusted'
  | 'trusted_only'
  | 'disabled';

export type TransferKind = 'text' | 'files';

export type FolderOrganization = 'flat' | 'by_sender' | 'by_date';

export type ThemePreference = 'system' | 'light' | 'dark';

export type AccentTheme = 'blue' | 'indigo' | 'emerald' | 'amber';

export interface DeviceInfo {
  protocol_version: number;
  device_id: string;
  display_name: string;
  os: string;
  tcp_port: number;
  pin_required: boolean;
  ed25519_pubkey: string;
  tls_cert_fingerprint: string;
}

export interface DiscoveryBeacon {
  type: 'announce' | 'goodbye';
  protocol_version: number;
  device_id: string;
  display_name: string;
  os: string;
  tcp_port: number;
  pin_required: boolean;
  pubkey_short: string;
}

export interface AuthChallengeResponse {
  nonce: string;
  expires_at: number;
  receiver_tls_fp: string;
  pin_salt?: string;
}

export type SignedAuthHeaders = {
  'x-mlandrop-device-id': string;
  'x-mlandrop-pubkey': string;
  'x-mlandrop-nonce': string;
  'x-mlandrop-signature': string;
  'x-mlandrop-pin-proof'?: string;
};

export interface TextTransferRequest {
  transfer_id: string;
  sender: DeviceInfo;
  text: string;
  created_at: number;
}

export interface FileManifestItem {
  file_id: string;
  relative_path: string;
  size: number;
  mtime: number;
}

export interface PrepareRequest {
  transfer_id: string;
  sender: DeviceInfo;
  total_size: number;
  chunk_size: number;
  files: FileManifestItem[];
}

export interface PrepareResponse {
  status: 'accepted' | 'rejected';
  reason?: string;
  session_token?: string;
  resume_chunks?: Record<string, number>;
}

export interface CancelRequest {
  transfer_id: string;
  reason?: string;
}

export interface PeerRecord {
  device_id: string;
  display_name: string;
  ip: string;
  tcp_port: number;
  os: string;
  pin_required: boolean;
  pubkey_short: string;
  is_manual: boolean;
  last_seen_ms: number;
}

export interface AppSettings {
  displayName: string;
  downloadDir: string;
  receiveMode: ReceiveMode;
  pinEnabled: boolean;
  pinSecretHex?: string;
  pinSaltHex?: string;
  autoCopyTrustedText: boolean;
  preferredNic?: string;
  globalHotkey: string;
  closeToTray: boolean;
  autoStart?: boolean;
  explorerContextMenu?: boolean;
  maxSpeedMbps?: number;
  folderOrganization?: FolderOrganization;
  soundEnabled?: boolean;
  clipboardSyncEnabled?: boolean;
  themeMode?: ThemePreference;
  accentTheme?: AccentTheme;
  lanCertPromptDismissed?: boolean;
}

export interface TrustedPeer {
  device_id: string;
  ed25519_pubkey: string;
  tls_cert_fingerprint: string;
  display_name: string;
  alias?: string;
  trusted_at: number;
}

export interface HistoryEntry {
  id: string;
  transfer_id: string;
  direction: 'sent' | 'received';
  peer_device_id: string;
  peer_name: string;
  kind: TransferKind;
  summary: string;
  text_content?: string;
  saved_paths?: string[];
  total_size: number;
  status: 'completed' | 'cancelled' | 'failed' | 'rejected';
  created_at: number;
}

export interface InterruptedSession {
  transfer_id: string;
  peer_device_id: string;
  peer_name: string;
  peer_ip: string;
  peer_port: number;
  session_token: string;
  manifest: PrepareRequest;
  local_paths: Record<string, string>;
  created_at: number;
  paused?: boolean;
}

export interface StagedClipboardImage {
  filePath: string;
  dataUrl: string;
  size: number;
  name: string;
}

export interface WebDropSharedFile {
  id: string;
  name: string;
  size: number;
}

export interface WebDropStatus {
  active: boolean;
  url?: string;
  pin?: string;
  expires_at?: number;
  received_count: number;
  shared_files: WebDropSharedFile[];
}

export interface QuickSnippet {
  id: string;
  title: string;
  content: string;
  created_at: number;
}

export type FileCategory =
  | 'folder'
  | 'image'
  | 'pdf'
  | 'sheet'
  | 'doc'
  | 'archive'
  | 'video'
  | 'audio'
  | 'code'
  | 'file';

export interface InspectedPathItem {
  path: string;
  name: string;
  isDirectory: boolean;
  fileCount: number;
  totalSize: number;
  ext: string;
  category: FileCategory;
  thumbnailDataUrl?: string;
}

export interface InspectPathsResult {
  items: InspectedPathItem[];
  totalFiles: number;
  totalSize: number;
}

export interface SpeedTestResult {
  peerDeviceId: string;
  peerName: string;
  bytes: number;
  elapsedMs: number;
  speedMBps: number;
}

export interface TodayTransferStats {
  totalBytes: number;
  transferCount: number;
  sentBytes: number;
  receivedBytes: number;
}

export interface ExportedConfigBundle {
  format: 'mlandrop-config-v1';
  exported_at: number;
  app_version: string;
  settings: Partial<Omit<AppSettings, 'pinSecretHex' | 'pinSaltHex'>>;
  trusted_peers: TrustedPeer[];
  snippets: QuickSnippet[];
}

export interface IncomingPrompt {
  transfer_id: string;
  kind: TransferKind;
  sender: DeviceInfo;
  sender_ip: string;
  is_trusted: boolean;
  verification_code: string;
  text_preview?: string;
  files: FileManifestItem[];
  total_size: number;
}

export interface PromptDecision {
  accepted: boolean;
  trust_sender: boolean;
  copy_text: boolean;
}

export interface FirewallStatus {
  ok: boolean;
  bound_port: number;
  message?: string;
  fix_command?: string;
}

export interface LanCertStatus {
  supported: boolean;
  hasEmbeddedCert: boolean;
  installed: boolean;
  signatureStatus: string;
  thumbprint?: string;
  subject?: string;
  exePath?: string;
  message?: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Validates an untrusted UDP discovery beacon payload against protocol v1. */
export function validateDiscoveryBeacon(raw: unknown): raw is DiscoveryBeacon {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }

  const candidate = raw as Record<string, unknown>;
  if (candidate.type !== 'announce' && candidate.type !== 'goodbye') {
    return false;
  }
  if (candidate.protocol_version !== PROTOCOL_VERSION) {
    return false;
  }
  if (
    !isNonEmptyString(candidate.device_id) ||
    !isNonEmptyString(candidate.display_name) ||
    !isNonEmptyString(candidate.os) ||
    !isNonEmptyString(candidate.pubkey_short)
  ) {
    return false;
  }
  if (
    typeof candidate.tcp_port !== 'number' ||
    !Number.isInteger(candidate.tcp_port) ||
    candidate.tcp_port < 1 ||
    candidate.tcp_port > 65535
  ) {
    return false;
  }
  if (typeof candidate.pin_required !== 'boolean') {
    return false;
  }

  return true;
}
