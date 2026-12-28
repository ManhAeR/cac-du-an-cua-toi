import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  KeyMismatchPayload,
  LandropApi,
  LocalDeviceSummary,
  NetInterfaceInfo,
  PinRequiredEventPayload,
  UpdateSettingsInput,
  VerificationCodeEventPayload,
} from '../../shared/ipc-api';
import type {
  AppSettings,
  FirewallStatus,
  HistoryEntry,
  IncomingPrompt,
  InterruptedSession,
  PeerRecord,
  PromptDecision,
  TrustedPeer,
} from '../../shared/protocol';
import { getLandropApi } from '../lib/ipc';

export type NavTab = 'send' | 'history' | 'trusted' | 'settings';

export interface ActiveTransfer {
  transferId: string;
  direction: 'sent' | 'received';
  fileId: string;
  peerDeviceId?: string;
  peerName: string;
  fileName: string;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  etaSecs?: number;
}

export interface ToastMessage {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export type OutgoingSendPayload =
  | { kind: 'text'; peerDeviceId: string; text: string }
  | { kind: 'paths'; peerDeviceId: string; paths: string[] };

export interface AppStoreValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  localInfo: LocalDeviceSummary | null;
  firewall: FirewallStatus | null;
  peers: PeerRecord[];
  trustedPeers: TrustedPeer[];
  history: HistoryEntry[];
  interrupted: InterruptedSession[];
  settings: AppSettings | null;
  networkInterfaces: NetInterfaceInfo[];
  activeTransfers: ActiveTransfer[];
  incomingQueue: IncomingPrompt[];
  keyMismatchAlert: KeyMismatchPayload | null;
  verificationCodes: VerificationCodeEventPayload[];
  pinRequiredError: PinRequiredEventPayload | null;
  outgoingPayloads: Record<string, OutgoingSendPayload>;
  draftText: string;
  setDraftText: (text: string) => void;
  toast: ToastMessage | null;
  dismissToast: () => void;
  showToast: (kind: ToastMessage['kind'], message: string) => void;
  refreshPeers: () => Promise<void>;
  addManualPeer: (ipOrHostPort: string) => Promise<PeerRecord>;
  sendText: (peerIds: string[], text: string, pins?: Record<string, string>) => Promise<string[]>;
  sendPaths: (peerIds: string[], paths: string[], pins?: Record<string, string>) => Promise<string[]>;
  respondIncoming: (transferId: string, decision: PromptDecision) => Promise<void>;
  cancelTransfer: (transferId: string) => Promise<void>;
  resumeTransfer: (transferId: string, pin?: string) => Promise<void>;
  dismissInterrupted: (transferId: string) => Promise<void>;
  refreshHistory: () => Promise<void>;
  refreshTrustedPeers: () => Promise<void>;
  removeTrustedPeer: (deviceId: string) => Promise<void>;
  updateSettings: (input: UpdateSettingsInput) => Promise<AppSettings>;
  openFolder: (targetPath?: string) => Promise<void>;
  pickFiles: () => Promise<string[]>;
  pickFolder: () => Promise<string | null>;
  readClipboardText: () => Promise<string>;
  writeClipboardText: (text: string) => Promise<void>;
  dismissKeyMismatch: () => void;
  dismissVerificationCode: (transferId: string) => void;
  dismissPinRequiredError: (transferId?: string) => void;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return String(err);
}

export function AppStoreProvider({
  children,
  api: injectedApi,
}: {
  children: ReactNode;
  api?: LandropApi;
}) {
  const apiRef = useRef<LandropApi | null>(null);
  if (!apiRef.current) {
    apiRef.current = injectedApi ?? getLandropApi();
  }
  const api = apiRef.current;

  const [activeTab, setActiveTab] = useState<NavTab>('send');
  const [localInfo, setLocalInfo] = useState<LocalDeviceSummary | null>(null);
  const [firewall, setFirewall] = useState<FirewallStatus | null>(null);
  const [peers, setPeers] = useState<PeerRecord[]>([]);
  const [trustedPeers, setTrustedPeers] = useState<TrustedPeer[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [interrupted, setInterrupted] = useState<InterruptedSession[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [networkInterfaces, setNetworkInterfaces] = useState<NetInterfaceInfo[]>([]);
  const [activeTransfers, setActiveTransfers] = useState<ActiveTransfer[]>([]);
  const [incomingQueue, setIncomingQueue] = useState<IncomingPrompt[]>([]);
  const [keyMismatchAlert, setKeyMismatchAlert] = useState<KeyMismatchPayload | null>(null);
  const [verificationCodes, setVerificationCodes] = useState<VerificationCodeEventPayload[]>([]);
  const [pinRequiredError, setPinRequiredError] = useState<PinRequiredEventPayload | null>(null);
  const [outgoingPayloads, setOutgoingPayloads] = useState<Record<string, OutgoingSendPayload>>({});
  const [draftText, setDraftText] = useState('');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const removeOutgoingPayload = useCallback((transferId: string) => {
    setOutgoingPayloads((prev) => {
      if (!(transferId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[transferId];
      return next;
    });
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((kind: ToastMessage['kind'], message: string) => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ id, kind, message });
    toastTimerRef.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4500);
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const next = await api.listHistory(200);
      setHistory(next);
    } catch (err) {
      showToast('error', `Không tải được lịch sử: ${extractErrorMessage(err)}`);
    }
  }, [api, showToast]);

  const refreshTrustedPeers = useCallback(async () => {
    try {
      const next = await api.listTrustedPeers();
      setTrustedPeers(next);
    } catch (err) {
      showToast('error', `Không tải được danh sách tin cậy: ${extractErrorMessage(err)}`);
    }
  }, [api, showToast]);

  const refreshInterrupted = useCallback(async () => {
    try {
      const next = await api.listInterrupted();
      setInterrupted(next);
    } catch {
      // Keep previous list if transient refresh fails.
    }
  }, [api]);

  const refreshLocalInfo = useCallback(async () => {
    try {
      const info = await api.getLocalInfo();
      setLocalInfo(info);
    } catch {
      // Ignore transient refresh failure.
    }
  }, [api]);

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      const results = await Promise.allSettled([
        api.getLocalInfo(),
        api.checkFirewallStatus(),
        api.listPeers(),
        api.listTrustedPeers(),
        api.listHistory(200),
        api.listInterrupted(),
        api.getSettings(),
        api.listNetworkInterfaces(),
      ]);

      if (cancelled) {
        return;
      }

      if (results[0].status === 'fulfilled') setLocalInfo(results[0].value);
      if (results[1].status === 'fulfilled') setFirewall(results[1].value);
      if (results[2].status === 'fulfilled') setPeers(results[2].value);
      if (results[3].status === 'fulfilled') setTrustedPeers(results[3].value);
      if (results[4].status === 'fulfilled') setHistory(results[4].value);
      if (results[5].status === 'fulfilled') setInterrupted(results[5].value);
      if (results[6].status === 'fulfilled') setSettings(results[6].value);
      if (results[7].status === 'fulfilled') setNetworkInterfaces(results[7].value);
    }

    void loadInitial();

    const unsubs: Array<() => void> = [
      api.on('peers:updated', (nextPeers) => {
        setPeers(nextPeers);
      }),
      api.on('incoming:request', (prompt) => {
        setIncomingQueue((prev) => {
          if (prev.some((item) => item.transfer_id === prompt.transfer_id)) {
            return prev;
          }
          return [...prev, prompt];
        });
      }),
      api.on('transfer:progress', (payload) => {
        const computedEta =
          payload.etaSecs !== undefined
            ? payload.etaSecs
            : payload.totalBytes > 0 && payload.bytesTransferred >= payload.totalBytes
              ? 0
              : payload.speedBps > 0 && payload.totalBytes > payload.bytesTransferred
                ? (payload.totalBytes - payload.bytesTransferred) / payload.speedBps
                : undefined;
        setActiveTransfers((prev) => {
          const idx = prev.findIndex((item) => item.transferId === payload.transferId);
          const nextItem: ActiveTransfer = {
            transferId: payload.transferId,
            direction: payload.direction,
            fileId: payload.fileId,
            peerDeviceId: payload.peerDeviceId,
            peerName: payload.peerName ?? payload.peerDeviceId ?? 'Thiết bị LAN',
            fileName: payload.fileName ?? payload.fileId,
            bytesTransferred: payload.bytesTransferred,
            totalBytes: payload.totalBytes,
            speedBps: payload.speedBps,
            etaSecs: computedEta,
          };
          if (idx === -1) {
            return [...prev, nextItem];
          }
          const copy = [...prev];
          copy[idx] = {
            ...copy[idx],
            ...nextItem,
          };
          return copy;
        });
      }),
      api.on('transfer:completed', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        setVerificationCodes((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        removeOutgoingPayload(payload.transferId);
        void refreshHistory();
        void refreshInterrupted();
        const label = payload.direction === 'sent' ? 'Đã gửi xong' : 'Đã nhận xong';
        const peerText = payload.peerName ? ` (${payload.peerName})` : '';
        showToast('success', `${label}${peerText}.`);
      }),
      api.on('transfer:interrupted', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        void refreshInterrupted();
        void refreshHistory();
        showToast('error', `Gián đoạn truyền với ${payload.peerName}: ${payload.reason}`);
      }),
      api.on('transfer:rejected', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        setVerificationCodes((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        removeOutgoingPayload(payload.transferId);
        void refreshHistory();
        showToast('error', `${payload.peerName} đã từ chối: ${payload.reason}`);
      }),
      api.on('transfer:cancelled', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        setVerificationCodes((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        setIncomingQueue((prev) => prev.filter((item) => item.transfer_id !== payload.transferId));
        removeOutgoingPayload(payload.transferId);
        void refreshHistory();
        showToast('info', 'Đã hủy phiên truyền.');
      }),
      api.on('transfer:verification_code', (payload) => {
        setVerificationCodes((prev) => {
          const idx = prev.findIndex((item) => item.transferId === payload.transferId);
          if (idx === -1) {
            return [...prev, payload];
          }
          const copy = [...prev];
          copy[idx] = payload;
          return copy;
        });
      }),
      api.on('transfer:pin_required', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        setPinRequiredError(payload);
        showToast(
          'error',
          payload.reason === 'invalid_pin'
            ? 'Mã PIN không đúng. Vui lòng thử lại.'
            : 'Thiết bị nhận yêu cầu mã PIN.',
        );
      }),
      api.on('security:key_mismatch', (payload) => {
        setKeyMismatchAlert(payload);
      }),
      api.on('settings:updated', (nextSettings) => {
        setSettings(nextSettings);
        void refreshLocalInfo();
      }),
      api.on('ui:quick_send', (payload) => {
        setActiveTab('send');
        if (payload.text) {
          setDraftText(payload.text);
        } else {
          void api
            .readClipboardText()
            .then((clip) => {
              if (clip) setDraftText(clip);
            })
            .catch(() => {});
        }
      }),
    ];

    return () => {
      cancelled = true;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [api, refreshHistory, refreshInterrupted, refreshLocalInfo, removeOutgoingPayload, showToast]);

  const refreshPeers = useCallback(async () => {
    try {
      await api.refreshPeers();
      const next = await api.listPeers();
      setPeers(next);
      showToast('info', 'Đã làm mới danh sách thiết bị LAN.');
    } catch (err) {
      showToast('error', `Không thể làm mới danh sách: ${extractErrorMessage(err)}`);
    }
  }, [api, showToast]);

  const addManualPeer = useCallback(
    async (ipOrHostPort: string): Promise<PeerRecord> => {
      const peer = await api.addManualPeer(ipOrHostPort);
      const nextPeers = await api.listPeers();
      setPeers(nextPeers);
      showToast('success', `Đã thêm ${peer.display_name} (${peer.ip}).`);
      return peer;
    },
    [api, showToast],
  );

  const sendText = useCallback(
    async (peerIds: string[], text: string, pins?: Record<string, string>) => {
      const ids = await api.sendText(peerIds, text, pins);
      setOutgoingPayloads((prev) => {
        const next = { ...prev };
        ids.forEach((transferId, idx) => {
          const peerDeviceId = peerIds[idx];
          if (peerDeviceId) {
            next[transferId] = { kind: 'text', peerDeviceId, text };
          }
        });
        return next;
      });
      showToast('info', `Đang gửi văn bản tới ${peerIds.length} máy...`);
      return ids;
    },
    [api, showToast],
  );

  const sendPaths = useCallback(
    async (peerIds: string[], paths: string[], pins?: Record<string, string>) => {
      const ids = await api.sendPaths(peerIds, paths, pins);
      setOutgoingPayloads((prev) => {
        const next = { ...prev };
        ids.forEach((transferId, idx) => {
          const peerDeviceId = peerIds[idx];
          if (peerDeviceId) {
            next[transferId] = { kind: 'paths', peerDeviceId, paths: [...paths] };
          }
        });
        return next;
      });
      showToast('info', `Đang gửi ${paths.length} mục tới ${peerIds.length} máy...`);
      return ids;
    },
    [api, showToast],
  );

  const respondIncoming = useCallback(
    async (transferId: string, decision: PromptDecision) => {
      try {
        await api.respondIncoming(transferId, decision);
        setIncomingQueue((prev) => prev.filter((item) => item.transfer_id !== transferId));
        if (decision.trust_sender) {
          void refreshTrustedPeers();
        }
      } catch (err) {
        showToast('error', `Không phản hồi được yêu cầu: ${extractErrorMessage(err)}`);
      }
    },
    [api, refreshTrustedPeers, showToast],
  );

  const cancelTransfer = useCallback(
    async (transferId: string) => {
      try {
        await api.cancelTransfer(transferId);
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== transferId));
      } catch (err) {
        showToast('error', `Không thể hủy phiên truyền: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const resumeTransfer = useCallback(
    async (transferId: string, pin?: string) => {
      try {
        await api.resumeTransfer(transferId, pin);
        await refreshInterrupted();
        showToast('info', 'Đang tiếp tục phiên truyền...');
      } catch (err) {
        showToast('error', `Không thể tiếp tục truyền: ${extractErrorMessage(err)}`);
        throw err;
      }
    },
    [api, refreshInterrupted, showToast],
  );

  const dismissInterrupted = useCallback(
    async (transferId: string) => {
      try {
        await api.dismissInterrupted(transferId);
        setInterrupted((prev) => prev.filter((item) => item.transfer_id !== transferId));
      } catch (err) {
        showToast('error', `Không thể xóa mục gián đoạn: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const removeTrustedPeer = useCallback(
    async (deviceId: string) => {
      try {
        await api.removeTrustedPeer(deviceId);
        setTrustedPeers((prev) => prev.filter((peer) => peer.device_id !== deviceId));
        showToast('info', 'Đã bỏ tin cậy thiết bị.');
      } catch (err) {
        showToast('error', `Không thể bỏ tin cậy: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const updateSettings = useCallback(
    async (input: UpdateSettingsInput) => {
      const updated = await api.updateSettings(input);
      setSettings(updated);
      await refreshLocalInfo();
      return updated;
    },
    [api, refreshLocalInfo],
  );

  const openFolder = useCallback(
    async (targetPath?: string) => {
      try {
        await api.openFolder(targetPath);
      } catch (err) {
        showToast('error', `Không mở được thư mục: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const pickFiles = useCallback(() => api.pickFiles(), [api]);
  const pickFolder = useCallback(() => api.pickFolder(), [api]);
  const readClipboardText = useCallback(() => api.readClipboardText(), [api]);

  const writeClipboardText = useCallback(
    async (text: string) => {
      try {
        await api.writeClipboardText(text);
        showToast('success', 'Đã sao chép vào bộ nhớ tạm.');
      } catch (err) {
        showToast('error', `Không thể sao chép: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const dismissKeyMismatch = useCallback(() => setKeyMismatchAlert(null), []);
  const dismissVerificationCode = useCallback((transferId: string) => {
    setVerificationCodes((prev) => prev.filter((item) => item.transferId !== transferId));
  }, []);
  const dismissPinRequiredError = useCallback(
    (transferId?: string) => {
      const idToRemove = transferId ?? pinRequiredError?.transferId;
      if (idToRemove) {
        removeOutgoingPayload(idToRemove);
      }
      setPinRequiredError((current) => {
        if (!current) return null;
        if (transferId && current.transferId !== transferId) {
          return current;
        }
        return null;
      });
    },
    [pinRequiredError, removeOutgoingPayload],
  );

  const value = useMemo<AppStoreValue>(
    () => ({
      activeTab,
      setActiveTab,
      localInfo,
      firewall,
      peers,
      trustedPeers,
      history,
      interrupted,
      settings,
      networkInterfaces,
      activeTransfers,
      incomingQueue,
      keyMismatchAlert,
      verificationCodes,
      pinRequiredError,
      outgoingPayloads,
      draftText,
      setDraftText,
      toast,
      dismissToast,
      showToast,
      refreshPeers,
      addManualPeer,
      sendText,
      sendPaths,
      respondIncoming,
      cancelTransfer,
      resumeTransfer,
      dismissInterrupted,
      refreshHistory,
      refreshTrustedPeers,
      removeTrustedPeer,
      updateSettings,
      openFolder,
      pickFiles,
      pickFolder,
      readClipboardText,
      writeClipboardText,
      dismissKeyMismatch,
      dismissVerificationCode,
      dismissPinRequiredError,
    }),
    [
      activeTab,
      localInfo,
      firewall,
      peers,
      trustedPeers,
      history,
      interrupted,
      settings,
      networkInterfaces,
      activeTransfers,
      incomingQueue,
      keyMismatchAlert,
      verificationCodes,
      pinRequiredError,
      outgoingPayloads,
      draftText,
      toast,
      dismissToast,
      showToast,
      refreshPeers,
      addManualPeer,
      sendText,
      sendPaths,
      respondIncoming,
      cancelTransfer,
      resumeTransfer,
      dismissInterrupted,
      refreshHistory,
      refreshTrustedPeers,
      removeTrustedPeer,
      updateSettings,
      openFolder,
      pickFiles,
      pickFolder,
      readClipboardText,
      writeClipboardText,
      dismissKeyMismatch,
      dismissVerificationCode,
      dismissPinRequiredError,
    ],
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error('useAppStore phải được sử dụng bên trong AppStoreProvider.');
  }
  return ctx;
}
