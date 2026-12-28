import type { MmLANDropApi } from '../../shared/ipc-api';

/**
 * Returns the typed preload API exposed on `window.mlandrop`.
 * Throws a clear error when invoked outside the Electron renderer bridge
 * (or without a mock injected in tests).
 */
export function getMmLANDropApi(): MmLANDropApi {
  if (typeof window === 'undefined' || !window.mlandrop) {
    throw new Error('Không tìm thấy cầu nối IPC mLANDrop (window.mlandrop).');
  }
  return window.mlandrop;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return unitIdx === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[unitIdx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '0.0 MB/s';
  }
  const mbPerSec = bytesPerSec / (1024 * 1024);
  if (mbPerSec >= 0.1) {
    return `${mbPerSec.toFixed(1)} MB/s`;
  }
  const kbPerSec = bytesPerSec / 1024;
  return `${kbPerSec.toFixed(0)} KB/s`;
}

export function formatEta(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--';
  }
  const rounded = Math.ceil(seconds);
  if (rounded < 60) {
    return `${rounded} giây`;
  }
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins < 60) {
    return `${mins}p ${secs.toString().padStart(2, '0')}g`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}g ${remMins}p`;
}

export function formatTimestamp(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '--';
  }
  return new Date(timestampMs).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getBaseName(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

interface ElectronWebUtilsLike {
  getPathForFile?: (file: File) => string;
}

interface WindowWithOptionalWebUtils {
  electron?: {
    webUtils?: ElectronWebUtilsLike;
  };
}

/**
 * Extracts filesystem paths from dropped `File` objects using Electron's
 * sandbox-safe preload `window.mlandrop.getPathForFile` bridge first, falling
 * back to `window.electron.webUtils.getPathForFile` and legacy `File.path`.
 */
export function getDroppedFilePaths(files: FileList | File[]): string[] {
  const win = typeof window !== 'undefined' ? (window as unknown as WindowWithOptionalWebUtils) : undefined;
  const preloadGetPath = typeof window !== 'undefined' ? window.mlandrop?.getPathForFile : undefined;
  const webUtils = win?.electron?.webUtils;
  const seen = new Set<string>();
  const paths: string[] = [];

  for (const file of Array.from(files)) {
    let resolved = '';
    if (typeof preloadGetPath === 'function') {
      try {
        resolved = preloadGetPath(file);
      } catch {
        resolved = '';
      }
    }
    if (!resolved && typeof webUtils?.getPathForFile === 'function') {
      try {
        resolved = webUtils.getPathForFile(file);
      } catch {
        resolved = '';
      }
    }
    if (!resolved) {
      const legacy = (file as File & { path?: string }).path;
      if (typeof legacy === 'string') {
        resolved = legacy;
      }
    }
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      paths.push(resolved);
    }
  }

  return paths;
}
