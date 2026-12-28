import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, app, clipboard, ipcMain, shell } from 'electron';
import { PROTOCOL_VERSION, type IncomingPrompt } from '../shared/protocol';
import {
  IPC_EVENTS,
  type TransferCompletedEventPayload,
} from '../shared/ipc-api';
import {
  loadOrCreateIdentity,
  resolveDataDir,
  resolveRuntimePaths,
} from './security/identity';
import { AppStore } from './storage/db';
import { cleanupExpiredParts } from './storage/files';
import { DiscoveryService } from './network/discovery';
import { TransferServer } from './network/server';
import { TransferClient } from './network/client';
import { extractLaunchFilePaths, setExplorerContextMenu } from './network/contextMenu';
import { ClipboardSyncService } from './network/clipboardSync';
import { AppController, registerElectronIpc } from './ipc';
import { type TrayManager, createTrayManager } from './tray';

let mainWindow: BrowserWindow | null = null;
let trayManager: TrayManager | null = null;
let controller: AppController | null = null;
let discovery: DiscoveryService | null = null;
let server: TransferServer | null = null;
let client: TransferClient | null = null;
let clipboardSync: ClipboardSyncService | null = null;
let store: AppStore | null = null;
let isQuitting = false;
let cleanupDone = false;
let shutdownPromise: Promise<void> | null = null;
let pendingLaunchPaths: string[] = extractLaunchFilePaths(process.argv);
const launchHidden = process.argv.includes('--hidden');

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send(channel, payload);
}

function createMainWindow(): BrowserWindow {
  const windowIconPath = path.join(__dirname, '../../assets/icon.png');
  const win = new BrowserWindow({
    width: 1040,
    height: 700,
    minWidth: 780,
    minHeight: 540,
    title: 'mLANDrop — Chuyển văn bản & tệp mạng LAN',
    icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed() && (!launchHidden || pendingLaunchPaths.length > 0)) {
      win.show();
    }
  });

  win.webContents.once('did-finish-load', () => {
    if (pendingLaunchPaths.length > 0) {
      const paths = [...pendingLaunchPaths];
      pendingLaunchPaths = [];
      sendToRenderer(IPC_EVENTS.UI_PREFILL_PATHS, { paths });
    }
  });

  win.on('close', (event) => {
    if (!isQuitting && store?.getSettings().closeToTray) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const allowedOrigin = (() => {
    if (!devServerUrl) {
      return null;
    }
    try {
      return new URL(devServerUrl).origin;
    } catch {
      return null;
    }
  })();
  const expectedIndexUrl = pathToFileURL(path.join(__dirname, '../../dist/index.html'));

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (allowedOrigin) {
        if (parsed.origin === allowedOrigin) {
          return;
        }
      } else if (
        parsed.protocol === 'file:' &&
        parsed.pathname.toLowerCase() === expectedIndexUrl.pathname.toLowerCase()
      ) {
        return;
      }
    } catch {
      // Malformed URL: prevent navigation below.
    }
    event.preventDefault();
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  return win;
}

function shutdownServices(): Promise<void> {
  if (shutdownPromise) {
    return shutdownPromise;
  }
  shutdownPromise = (async () => {
    clipboardSync?.dispose();
    clipboardSync = null;

    trayManager?.dispose();
    trayManager = null;

    await controller?.stopWebDrop().catch(() => undefined);
    controller?.dispose();
    controller = null;

    client?.destroy();
    client = null;

    await discovery?.shutdown().catch(() => undefined);
    discovery = null;

    await server?.stop().catch(() => undefined);
    server = null;
  })();
  return shutdownPromise;
}

async function bootstrap(): Promise<void> {
  const { exeDir, exePath } = resolveRuntimePaths(app.getPath('exe'), process.env);
  const dataDir = resolveDataDir(exeDir, app.getPath('appData'));

  const identity = await loadOrCreateIdentity(dataDir);
  store = new AppStore(dataDir);
  const initialSettings = store.getSettings();

  await cleanupExpiredParts(initialSettings.downloadDir).catch(() => 0);
  store.pruneExpiredSessions();

  server = new TransferServer(identity, store);
  let boundPort = 0;
  try {
    boundPort = await server.start();
  } catch {
    boundPort = 0;
  }

  discovery = new DiscoveryService(
    {
      type: 'announce',
      protocol_version: PROTOCOL_VERSION,
      device_id: identity.deviceId,
      display_name: initialSettings.displayName,
      os: process.platform,
      tcp_port: boundPort,
      pin_required:
        initialSettings.pinEnabled && Boolean(initialSettings.pinSecretHex),
      pubkey_short: identity.pubkeyShort,
    },
    { preferredNic: initialSettings.preferredNic },
  );
  if (boundPort > 0) {
    await discovery.start().catch(() => undefined);
  }

  client = new TransferClient(identity, store);

  clipboardSync = new ClipboardSyncService({
    readClipboardText: () => clipboard.readText(),
    hasConcealedFormat: () => {
      const formats = clipboard.availableFormats().map((f) => f.toLowerCase());
      return formats.some(
        (f) =>
          f.includes('excludeclipboardcontentfrommonitorprocessing') ||
          f.includes('concealedtype') ||
          f.includes('transienttype') ||
          f.includes('canincludeinclipboardhistory'),
      );
    },
    listPeers: () => discovery?.listPeers() ?? [],
    listTrustedPeers: () => store?.listTrustedPeers() ?? [],
    sendText: (peers, text) => client!.sendText(peers, text),
  });
  clipboardSync.setEnabled(Boolean(initialSettings.clipboardSyncEnabled));

  let currentHotkey = initialSettings.globalHotkey;
  let currentAutoStart = Boolean(initialSettings.autoStart);
  let currentContextMenu = Boolean(initialSettings.explorerContextMenu);

  controller = new AppController({
    identity,
    store,
    discovery,
    server,
    client,
    clipboardSync,
    exePath,
    emitEvent: (channel, payload) => {
      sendToRenderer(channel, payload);
      if (channel === IPC_EVENTS.INCOMING_REQUEST) {
        trayManager?.showIncomingNotification(payload as IncomingPrompt);
      } else if (channel === IPC_EVENTS.TRANSFER_COMPLETED) {
        trayManager?.showCompletedNotification(
          payload as TransferCompletedEventPayload,
        );
      }
    },
    openPath: async (targetPath) => {
      if (fs.statSync(targetPath).isDirectory()) {
        await shell.openPath(targetPath);
      }
    },
    readClipboard: () => clipboard.readText(),
    writeClipboard: (text) => clipboard.writeText(text),
    readClipboardImagePng: () => {
      const img = clipboard.readImage();
      if (img.isEmpty()) {
        return null;
      }
      const buf = img.toPNG();
      return buf.length > 0 ? buf : null;
    },
    onSettingsUpdated: (settings) => {
      trayManager?.refreshMenu();
      clipboardSync?.setEnabled(Boolean(settings.clipboardSyncEnabled));
      if (settings.globalHotkey !== currentHotkey) {
        currentHotkey = settings.globalHotkey;
        trayManager?.registerHotkey(settings.globalHotkey);
      }
      const nextAutoStart = Boolean(settings.autoStart);
      if (nextAutoStart !== currentAutoStart) {
        currentAutoStart = nextAutoStart;
        try {
          app.setLoginItemSettings({
            openAtLogin: nextAutoStart,
            args: ['--hidden'],
          });
        } catch {
          // Ignore on unsupported environments.
        }
      }
      const nextContextMenu = Boolean(settings.explorerContextMenu);
      if (nextContextMenu !== currentContextMenu) {
        currentContextMenu = nextContextMenu;
        void setExplorerContextMenu(nextContextMenu, exePath);
      }
    },
  });

  registerElectronIpc(ipcMain, controller, () => mainWindow);

  const iconCandidate = path.join(__dirname, '../../assets/icon.png');
  trayManager = createTrayManager({
    showWindow: showMainWindow,
    getSettings: () => controller?.getSettings() ?? initialSettings,
    onReceiveModeChange: (receiveMode) => {
      controller?.updateSettings({ receiveMode });
    },
    onClipboardSyncToggle: (clipboardSyncEnabled) => {
      controller?.updateSettings({ clipboardSyncEnabled });
    },
    onQuickSendClipboard: () => {
      showMainWindow();
      sendToRenderer(IPC_EVENTS.UI_QUICK_SEND, { text: clipboard.readText() });
    },
    onOpenDownloadFolder: () => {
      void controller?.openFolder();
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    },
    iconPath: fs.existsSync(iconCandidate) ? iconCandidate : undefined,
  });

  mainWindow = createMainWindow();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine, workingDirectory) => {
    showMainWindow();
    const extraPaths = extractLaunchFilePaths(commandLine, undefined, workingDirectory);
    if (extraPaths.length > 0) {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) {
        pendingLaunchPaths.push(...extraPaths);
      } else {
        sendToRenderer(IPC_EVENTS.UI_PREFILL_PATHS, { paths: extraPaths });
      }
    }
  });

  app.on('before-quit', (event) => {
    isQuitting = true;
    if (cleanupDone) {
      return;
    }
    event.preventDefault();
    void shutdownServices().finally(() => {
      cleanupDone = true;
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (isQuitting || !store?.getSettings().closeToTray) {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    } else {
      showMainWindow();
    }
  });

  void app.whenReady().then(() => bootstrap()).catch((err) => {
    console.error('[mLANDrop] Bootstrap failed:', err);
  });
}
