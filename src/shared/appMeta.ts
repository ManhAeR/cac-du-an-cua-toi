/**
 * Single source of truth for application metadata (auto-synced on each commit
 * by scripts/bump-version.mjs).
 */
export const APP_NAME = 'mLANDrop';
export const APP_VERSION = '2.5.1';
export const APP_COPYRIGHT = '© 2026 mLANDrop — Phần mềm nội bộ LAN';

export function formatAppVersion(version?: string): string {
  const clean = (version || APP_VERSION).trim().replace(/^v/i, '');
  return `v${clean}`;
}
