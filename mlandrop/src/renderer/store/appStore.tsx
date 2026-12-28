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
  MmLANDropApi,
  LocalDeviceSummary,
  NetInterfaceInfo,
  PinRequiredEventPayload,
  UpdateSettingsInput,
  VerificationCodeEventPayload,
} from '../../shared/ipc-api';
import type {
  AppSettings,
  ExportedConfigBundle,
  FirewallStatus,
  HistoryEntry,
  IncomingPrompt,
  InspectPathsResult,
  InterruptedSession,
  LanCertStatus,
  PeerRecord,
  PromptDecision,
  QuickSnippet,
  SpeedTestResult,
  StagedClipboardImage,
  TodayTransferStats,
  TrustedPeer,
  WebDropStatus,
} from '../../shared/protocol';
import { getMmLANDropApi } from '../lib/ipc';
import { playNotificationChime } from '../lib/sound';

export type NavTab = 'send' | 'chat' | 'history' | 'trusted' | 'settings' | 'help';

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

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: ToastAction;
}

export type OutgoingSendPayload =
  | { kind: 'text'; text: string }
  | { kind: 'paths'; paths: string[] };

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
  prefilledPaths: string[];
  appendPrefilledPaths: (paths: string[]) => void;
  clearPrefilledPaths: () => void;
  webDrop: WebDropStatus;
  snippets: QuickSnippet[];
  todayStats: TodayTransferStats;
  peerPings: Record<string, number | null>;
  speedHistory: Record<string, number[]>;
  chatPeerId: string | null;
  setChatPeerId: (deviceId: string | null) => void;
  openChatWithPeer: (deviceId: string) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  toast: ToastMessage | null;
  dismissToast: () => void;
  showToast: (kind: ToastMessage['kind'], message: string, action?: ToastAction) => void;
  refreshPeers: () => Promise<void>;
  addManualPeer: (ipOrHostPort: string) => Promise<PeerRecord>;
  sendText: (peerIds: string[], text: string, pins?: Record<string, string>) => Promise<string[]>;
  sendPaths: (
    peerIds: string[],
    paths: string[],
    pins?: Record<string, string>,
    options?: { bundleZip?: boolean },
  ) => Promise<string[]>;
  inspectPaths: (paths: string[]) => Promise<InspectPathsResult | null>;
  pingPeer: (deviceId: string) => Promise<number | null>;
  runSpeedTest: (deviceId: string) => Promise<SpeedTestResult>;
  saveSnippet: (input: { id?: string; title: string; content: string }) => Promise<QuickSnippet>;
  deleteSnippet: (id: string) => Promise<void>;
  refreshTodayStats: () => Promise<void>;
  exportConfig: () => Promise<ExportedConfigBundle>;
  importConfig: (bundle: ExportedConfigBundle) => Promise<{ trustedImported: number; snippetsImported: number }>;
  minimizeWindow: () => Promise<void>;
  maximizeToggleWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  toggleMiniDrop: () => Promise<void>;
  getLanCertStatus: () => Promise<LanCertStatus | null>;
  installLanCert: () => Promise<LanCertStatus>;
  uninstallLanCert: () => Promise<LanCertStatus>;
  respondIncoming: (transferId: string, decision: PromptDecision) => Promise<void>;
  pauseTransfer: (transferId: string) => Promise<void>;
  cancelTransfer: (transferId: string) => Promise<void>;
  resumeTransfer: (transferId: string, pin?: string) => Promise<void>;
  dismissInterrupted: (transferId: string) => Promise<void>;
  refreshHistory: () => Promise<void>;
  clearHistory: () => Promise<void>;
  deleteHistoryEntry: (id: string) => Promise<void>;
  refreshTrustedPeers: () => Promise<void>;
  renameTrustedPeer: (deviceId: string, alias?: string) => Promise<void>;
  removeTrustedPeer: (deviceId: string) => Promise<void>;
  updateSettings: (input: UpdateSettingsInput) => Promise<AppSettings>;
  openFolder: (targetPath?: string) => Promise<void>;
  pickFiles: () => Promise<string[]>;
  pickFolder: () => Promise<string | null>;
  readClipboardText: () => Promise<string>;
  writeClipboardText: (text: string) => Promise<void>;
  stageClipboardImage: () => Promise<StagedClipboardImage | null>;
  discardStagedImage: (filePath: string) => Promise<void>;
  startWebDrop: (sharedPaths?: string[]) => Promise<WebDropStatus>;
  stopWebDrop: () => Promise<WebDropStatus>;
  addWebDropFiles: (paths: string[]) => Promise<WebDropStatus>;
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
  isMini = false,
}: {
  children: ReactNode;
  api?: MmLANDropApi;
  isMini?: boolean;
}) {
  const apiRef = useRef<MmLANDropApi | null>(null);
  if (!apiRef.current) {
    apiRef.current = injectedApi ?? getMmLANDropApi();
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
  const [prefilledPaths, setPrefilledPaths] = useState<string[]>([]);
  const [webDrop, setWebDrop] = useState<WebDropStatus>({
    active: false,
    received_count: 0,
    shared_files: [],
  });
  const [snippets, setSnippets] = useState<QuickSnippet[]>([]);
  const [todayStats, setTodayStats] = useState<TodayTransferStats>({
    totalBytes: 0,
    transferCount: 0,
    sentBytes: 0,
    receivedBytes: 0,
  });
  const [peerPings, setPeerPings] = useState<Record<string, number | null>>({});
  const [speedHistory, setSpeedHistory] = useState<Record<string, number[]>>({});
  const [chatPeerId, setChatPeerId] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const soundEnabledRef = useRef(true);
  const toastSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    soundEnabledRef.current = settings?.soundEnabled !== false;
  }, [settings?.soundEnabled]);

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

  const deleteSpeedHistory = useCallback((transferId: string) => {
    setSpeedHistory((prev) => {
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

  const showToast = useCallback(
    (kind: ToastMessage['kind'], message: string, action?: ToastAction) => {
      toastSeqRef.current += 1;
      const id = toastSeqRef.current;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({ id, kind, message, action });
      toastTimerRef.current = setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, action ? 6500 : 4500);
    },
    [],
  );

  const refreshTodayStats = useCallback(async () => {
    try {
      if (api.getTodayStats) {
        const next = await api.getTodayStats();
        setTodayStats(next);
      }
    } catch {
      // Keep previous stats on transient failure.
    }
  }, [api]);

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
      if (isMini) {
        const miniResults = await Promise.allSettled([
          api.listPeers(),
          api.getSettings(),
        ]);
        if (cancelled) return;
        if (miniResults[0].status === 'fulfilled') setPeers(miniResults[0].value);
        if (miniResults[1].status === 'fulfilled') setSettings(miniResults[1].value);
        return;
      }

      const results = await Promise.allSettled([
        api.getLocalInfo(),
        api.checkFirewallStatus(),
        api.listPeers(),
        api.listTrustedPeers(),
        api.listHistory(200),
        api.listInterrupted(),
        api.getSettings(),
        api.listNetworkInterfaces(),
        api.getWebDropStatus ? api.getWebDropStatus() : Promise.resolve(null),
        api.listSnippets ? api.listSnippets() : Promise.resolve(null),
        api.getTodayStats ? api.getTodayStats() : Promise.resolve(null),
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
      if (results[8].status === 'fulfilled' && results[8].value) setWebDrop(results[8].value);
      if (results[9].status === 'fulfilled' && results[9].value) setSnippets(results[9].value);
      if (results[10].status === 'fulfilled' && results[10].value) setTodayStats(results[10].value);
    }

    void loadInitial();

    const unsubs: Array<() => void> = [
      api.on('peers:updated', (nextPeers) => {
        setPeers(nextPeers);
      }),
      api.on('incoming:request', (prompt) => {
        if (!isMini && soundEnabledRef.current) {
          playNotificationChime('incoming');
        }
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
        if (payload.speedBps > 0) {
          setSpeedHistory((prev) => {
            const list = prev[payload.transferId] ?? [];
            const nextList = [...list.slice(-17), payload.speedBps];
            return { ...prev, [payload.transferId]: nextList };
          });
        }
      }),
      api.on('transfer:completed', (payload) => {
        if (!isMini && soundEnabledRef.current) {
          playNotificationChime('completed');
        }
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        deleteSpeedHistory(payload.transferId);
        setVerificationCodes((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        removeOutgoingPayload(payload.transferId);
        if (!isMini) {
          void refreshHistory();
          void refreshInterrupted();
          void refreshTodayStats();
        }
        const label = payload.direction === 'sent' ? 'Đã gửi xong' : 'Đã nhận xong';
        const peerText = payload.peerName ? ` (${payload.peerName})` : '';
        let action: ToastAction | undefined;
        if (payload.direction === 'received' && payload.savedPaths && payload.savedPaths.length > 0) {
          const targetPath = payload.savedPaths[0];
          action = {
            label: 'Mở thư mục',
            onClick: () => {
              void api.openFolder(targetPath).catch(() => {});
            },
          };
        } else if (payload.direction === 'received' && payload.text) {
          const receivedText = payload.text;
          action = {
            label: 'Sao chép',
            onClick: () => {
              void api.writeClipboardText(receivedText).catch(() => {});
            },
          };
        }
        showToast('success', `${label}${peerText}.`, action);
      }),
      api.on('transfer:interrupted', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        deleteSpeedHistory(payload.transferId);
        void refreshInterrupted();
        void refreshHistory();
        if (payload.reason === 'paused') {
          showToast('info', `Đã tạm dừng phiên truyền với ${payload.peerName}.`);
        } else {
          showToast('error', `Gián đoạn truyền với ${payload.peerName}: ${payload.reason}`);
        }
      }),
      api.on('transfer:rejected', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        deleteSpeedHistory(payload.transferId);
        setVerificationCodes((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        removeOutgoingPayload(payload.transferId);
        void refreshHistory();
        showToast('error', `${payload.peerName} đã từ chối: ${payload.reason}`);
      }),
      api.on('transfer:cancelled', (payload) => {
        setActiveTransfers((prev) => prev.filter((item) => item.transferId !== payload.transferId));
        deleteSpeedHistory(payload.transferId);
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
        deleteSpeedHistory(payload.transferId);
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
      api.on('ui:prefill_paths', (payload) => {
        if (payload.paths.length > 0) {
          setActiveTab('send');
          setPrefilledPaths((prev) => [...prev, ...payload.paths]);
        }
      }),
      api.on('webdrop:updated', (status) => {
        setWebDrop(status);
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
  }, [
    api,
    isMini,
    deleteSpeedHistory,
    refreshHistory,
    refreshInterrupted,
    refreshLocalInfo,
    refreshTodayStats,
    removeOutgoingPayload,
    showToast,
  ]);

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
        ids.forEach((transferId) => {
          next[transferId] = { kind: 'text', text };
        });
        return next;
      });
      showToast('info', `Đang gửi văn bản tới ${peerIds.length} máy...`);
      return ids;
    },
    [api, showToast],
  );

  const sendPaths = useCallback(
    async (
      peerIds: string[],
      paths: string[],
      pins?: Record<string, string>,
      options?: { bundleZip?: boolean },
    ) => {
      const ids = await api.sendPaths(peerIds, paths, pins, options);
      setOutgoingPayloads((prev) => {
        const next = { ...prev };
        ids.forEach((transferId) => {
          next[transferId] = { kind: 'paths', paths: [...paths] };
        });
        return next;
      });
      showToast(
        'info',
        options?.bundleZip
          ? `Đang đóng gói .zip & gửi tới ${peerIds.length} máy...`
          : `Đang gửi ${paths.length} mục tới ${peerIds.length} máy...`,
      );
      return ids;
    },
    [api, showToast],
  );

  const inspectPaths = useCallback(
    async (paths: string[]): Promise<InspectPathsResult | null> => {
      if (!api.inspectPaths || paths.length === 0) {
        return null;
      }
      try {
        return await api.inspectPaths(paths);
      } catch {
        return null;
      }
    },
    [api],
  );

  const pingPeer = useCallback(
    async (deviceId: string): Promise<number | null> => {
      if (!api.pingPeer) {
        return null;
      }
      try {
        const ms = await api.pingPeer(deviceId);
        setPeerPings((prev) => ({ ...prev, [deviceId]: ms }));
        return ms;
      } catch {
        setPeerPings((prev) => ({ ...prev, [deviceId]: null }));
        return null;
      }
    },
    [api],
  );

  const runSpeedTest = useCallback(
    async (deviceId: string): Promise<SpeedTestResult> => {
      if (!api.runSpeedTest) {
        throw new Error('Tính năng đo tốc độ LAN chưa sẵn sàng.');
      }
      return api.runSpeedTest(deviceId);
    },
    [api],
  );

  const saveSnippet = useCallback(
    async (input: { id?: string; title: string; content: string }): Promise<QuickSnippet> => {
      if (!api.saveSnippet) {
        throw new Error('Tính năng mẫu văn bản chưa sẵn sàng.');
      }
      const saved = await api.saveSnippet(input);
      setSnippets((prev) => {
        const idx = prev.findIndex((s) => s.id === saved.id);
        if (idx === -1) return [saved, ...prev];
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      });
      showToast('success', `Đã lưu mẫu "${saved.title}".`);
      return saved;
    },
    [api, showToast],
  );

  const deleteSnippet = useCallback(
    async (id: string) => {
      await api.deleteSnippet?.(id);
      setSnippets((prev) => prev.filter((s) => s.id !== id));
      showToast('info', 'Đã xóa mẫu văn bản.');
    },
    [api, showToast],
  );

  const exportConfig = useCallback(async (): Promise<ExportedConfigBundle> => {
    if (!api.exportConfig) {
      throw new Error('Tính năng xuất cấu hình chưa sẵn sàng.');
    }
    return api.exportConfig();
  }, [api]);

  const importConfig = useCallback(
    async (bundle: ExportedConfigBundle) => {
      if (!api.importConfig) {
        throw new Error('Tính năng nhập cấu hình chưa sẵn sàng.');
      }
      const res = await api.importConfig(bundle);
      await Promise.allSettled([
        refreshTrustedPeers(),
        refreshLocalInfo(),
        api.listSnippets ? api.listSnippets().then(setSnippets) : Promise.resolve(),
      ]);
      return res;
    },
    [api, refreshLocalInfo, refreshTrustedPeers],
  );

  const minimizeWindow = useCallback(async () => {
    await api.minimizeWindow?.();
  }, [api]);

  const maximizeToggleWindow = useCallback(async () => {
    await api.maximizeToggleWindow?.();
  }, [api]);

  const closeWindow = useCallback(async () => {
    await api.closeWindow?.();
  }, [api]);

  const toggleMiniDrop = useCallback(async () => {
    await api.toggleMiniDrop?.();
  }, [api]);

  const getLanCertStatus = useCallback(async (): Promise<LanCertStatus | null> => {
    if (!api.getLanCertStatus) return null;
    try {
      return await api.getLanCertStatus();
    } catch {
      return null;
    }
  }, [api]);

  const installLanCert = useCallback(async (): Promise<LanCertStatus> => {
    if (!api.installLanCert) {
      throw new Error('Tính năng cài chứng chỉ tin cậy LAN chưa sẵn sàng.');
    }
    return api.installLanCert();
  }, [api]);

  const uninstallLanCert = useCallback(async (): Promise<LanCertStatus> => {
    if (!api.uninstallLanCert) {
      throw new Error('Tính năng gỡ chứng chỉ tin cậy LAN chưa sẵn sàng.');
    }
    return api.uninstallLanCert();
  }, [api]);

  const openChatWithPeer = useCallback((deviceId: string) => {
    setChatPeerId(deviceId);
    setActiveTab('chat');
  }, []);

  const appendPrefilledPaths = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    setPrefilledPaths((prev) => [...prev, ...paths]);
  }, []);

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

  const pauseTransfer = useCallback(
    async (transferId: string) => {
      try {
        const paused = await api.pauseTransfer?.(transferId);
        if (paused) {
          setActiveTransfers((prev) => prev.filter((item) => item.transferId !== transferId));
          await refreshInterrupted();
        }
      } catch (err) {
        showToast('error', `Không thể tạm dừng: ${extractErrorMessage(err)}`);
      }
    },
    [api, refreshInterrupted, showToast],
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

  const clearHistory = useCallback(async () => {
    try {
      await api.clearHistory?.();
      setHistory([]);
      showToast('info', 'Đã xóa toàn bộ lịch sử truyền nhận.');
    } catch (err) {
      showToast('error', `Không thể xóa lịch sử: ${extractErrorMessage(err)}`);
    }
  }, [api, showToast]);

  const deleteHistoryEntry = useCallback(
    async (id: string) => {
      try {
        await api.deleteHistoryEntry?.(id);
        setHistory((prev) => prev.filter((item) => item.id !== id));
      } catch (err) {
        showToast('error', `Không thể xóa mục lịch sử: ${extractErrorMessage(err)}`);
      }
    },
    [api, showToast],
  );

  const renameTrustedPeer = useCallback(
    async (deviceId: string, alias?: string) => {
      try {
        await api.renameTrustedPeer?.(deviceId, alias);
        await refreshTrustedPeers();
        showToast('success', 'Đã cập nhật biệt danh thiết bị.');
      } catch (err) {
        showToast('error', `Không thể đổi biệt danh: ${extractErrorMessage(err)}`);
      }
    },
    [api, refreshTrustedPeers, showToast],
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
  const stageClipboardImage = useCallback(async () => {
    return (await api.stageClipboardImage?.()) ?? null;
  }, [api]);

  const discardStagedImage = useCallback(
    async (filePath: string) => {
      await api.discardStagedImage?.(filePath);
    },
    [api],
  );

  const startWebDrop = useCallback(
    async (sharedPaths?: string[]): Promise<WebDropStatus> => {
      if (!api.startWebDrop) {
        throw new Error('Tính năng Web Drop chưa sẵn sàng.');
      }
      const next = await api.startWebDrop(sharedPaths);
      setWebDrop(next);
      return next;
    },
    [api],
  );

  const stopWebDrop = useCallback(async (): Promise<WebDropStatus> => {
    if (!api.stopWebDrop) {
      return webDrop;
    }
    const next = await api.stopWebDrop();
    setWebDrop(next);
    return next;
  }, [api, webDrop]);

  const addWebDropFiles = useCallback(
    async (paths: string[]): Promise<WebDropStatus> => {
      if (!api.addWebDropFiles) {
        return webDrop;
      }
      const next = await api.addWebDropFiles(paths);
      setWebDrop(next);
      return next;
    },
    [api, webDrop],
  );

  const clearPrefilledPaths = useCallback(() => {
    setPrefilledPaths([]);
  }, []);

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
      prefilledPaths,
      appendPrefilledPaths,
      clearPrefilledPaths,
      webDrop,
      snippets,
      todayStats,
      peerPings,
      speedHistory,
      chatPeerId,
      setChatPeerId,
      openChatWithPeer,
      commandPaletteOpen,
      setCommandPaletteOpen,
      toast,
      dismissToast,
      showToast,
      refreshPeers,
      addManualPeer,
      sendText,
      sendPaths,
      inspectPaths,
      pingPeer,
      runSpeedTest,
      saveSnippet,
      deleteSnippet,
      refreshTodayStats,
      exportConfig,
      importConfig,
      minimizeWindow,
      maximizeToggleWindow,
      closeWindow,
      toggleMiniDrop,
      getLanCertStatus,
      installLanCert,
      uninstallLanCert,
      respondIncoming,
      pauseTransfer,
      cancelTransfer,
      resumeTransfer,
      dismissInterrupted,
      refreshHistory,
      clearHistory,
      deleteHistoryEntry,
      refreshTrustedPeers,
      renameTrustedPeer,
      removeTrustedPeer,
      updateSettings,
      openFolder,
      pickFiles,
      pickFolder,
      readClipboardText,
      writeClipboardText,
      stageClipboardImage,
      discardStagedImage,
      startWebDrop,
      stopWebDrop,
      addWebDropFiles,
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
      prefilledPaths,
      appendPrefilledPaths,
      clearPrefilledPaths,
      webDrop,
      snippets,
      todayStats,
      peerPings,
      speedHistory,
      chatPeerId,
      openChatWithPeer,
      commandPaletteOpen,
      toast,
      dismissToast,
      showToast,
      refreshPeers,
      addManualPeer,
      sendText,
      sendPaths,
      inspectPaths,
      pingPeer,
      runSpeedTest,
      saveSnippet,
      deleteSnippet,
      refreshTodayStats,
      exportConfig,
      importConfig,
      minimizeWindow,
      maximizeToggleWindow,
      closeWindow,
      toggleMiniDrop,
      getLanCertStatus,
      installLanCert,
      uninstallLanCert,
      respondIncoming,
      pauseTransfer,
      cancelTransfer,
      resumeTransfer,
      dismissInterrupted,
      refreshHistory,
      clearHistory,
      deleteHistoryEntry,
      refreshTrustedPeers,
      renameTrustedPeer,
      removeTrustedPeer,
      updateSettings,
      openFolder,
      pickFiles,
      pickFolder,
      readClipboardText,
      writeClipboardText,
      stageClipboardImage,
      discardStagedImage,
      startWebDrop,
      stopWebDrop,
      addWebDropFiles,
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
