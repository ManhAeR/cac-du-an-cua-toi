import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, app, clipboard, ipcMain, shell } from 'electron';
import {
  DEFAULT_PORT,
  PROTOCOL_VERSION,
  type IncomingPrompt,
} from '../shared/protocol';
import {
  IPC_EVENTS,
  type TransferCompletedEventPayload,
} from '../shared/ipc-api';
import { loadOrCreateIdentity, resolveDataDir } from './security/identity';
import { AppStore } from './storage/db';
import { cleanupExpiredParts } from './storage/files';
import { DiscoveryService } from './network/discovery';
import { TransferServer } from './network/server';
import { TransferClient } from './network/client';
import { AppController, registerElectronIpc } from './ipc';
import { type TrayManager, createTrayManager } from './tray';

let mainWindow: BrowserWindow | null = null;
let trayManager: TrayManager | null = null;
let controller: AppController | null = null;
let discovery: DiscoveryService | null = null;
let server: TransferServer | null = null;
let client: TransferClient | null = null;
let store: AppStore | null = null;
let isQuitting = false;
let cleanupDone = false;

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
  const win = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 780,
    minHeight: 540,
    title: 'LanDrop',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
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
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  return win;
}

async function shutdownServices(): Promise<void> {
  trayManager?.dispose();
  trayManager = null;

  controller?.dispose();
  controller = null;

  client?.destroy();
  client = null;

  await discovery?.shutdown().catch(() => undefined);
  discovery = null;

  await server?.stop().catch(() => undefined);
  server = null;
}

async function bootstrap(): Promise<void> {
  const exePath = app.getPath('exe');
  const dataDir = resolveDataDir(path.dirname(exePath), app.getPath('appData'));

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
      tcp_port: boundPort || DEFAULT_PORT,
      pin_required:
        initialSettings.pinEnabled && Boolean(initialSettings.pinSecretHex),
      pubkey_short: identity.pubkeyShort,
    },
    { preferredNic: initialSettings.preferredNic },
  );
  await discovery.start().catch(() => undefined);

  client = new TransferClient(identity, store);

  let currentHotkey = initialSettings.globalHotkey;

  mainWindow = createMainWindow();

  controller = new AppController({
    identity,
    store,
    discovery,
    server,
    client,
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
      if (!fs.existsSync(targetPath)) {
        fs.mkdirSync(targetPath, { recursive: true });
      }
      await shell.openPath(targetPath);
    },
    readClipboard: () => clipboard.readText(),
    writeClipboard: (text) => clipboard.writeText(text),
    onSettingsUpdated: (settings) => {
      trayManager?.refreshMenu();
      if (settings.globalHotkey !== currentHotkey) {
        currentHotkey = settings.globalHotkey;
        trayManager?.registerHotkey(settings.globalHotkey);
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
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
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

  void app.whenReady().then(() => bootstrap());
}
