import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { CommandRunner } from './firewall';

const MENU_LABEL = 'Gửi qua mLANDrop';
const FILE_KEY = 'HKCU\\Software\\Classes\\*\\shell\\mLANDrop';
const DIR_KEY = 'HKCU\\Software\\Classes\\Directory\\shell\\mLANDrop';
const REG_TIMEOUT_MS = 4_000;

function defaultRegRunner(
  cmd: string,
  args: string[],
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: REG_TIMEOUT_MS }, (error, stdout) => {
      const output = typeof stdout === 'string' ? stdout : String(stdout ?? '');
      if (!error) {
        resolve({ code: 0, stdout: output });
        return;
      }
      const exitCode =
        typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
          ? ((error as unknown as { code: number }).code ?? 1)
          : 1;
      resolve({ code: exitCode, stdout: output });
    });
  });
}

/**
 * Extracts existing file/directory paths passed via CLI arguments or Windows
 * Explorer "Send via mLANDrop" context menu, ignoring Electron/app flags.
 */
export function extractLaunchFilePaths(
  argv: string[],
  existsCheck: (candidate: string) => boolean = (p) => fs.existsSync(p),
  baseDir?: string,
): string[] {
  const seen = new Set<string>();
  const results: string[] = [];
  let afterDoubleDash = false;

  // Skip argv[0] (electron / mLANDrop executable).
  for (let i = 1; i < argv.length; i += 1) {
    const raw = argv[i]?.trim();
    if (!raw) {
      continue;
    }
    if (!afterDoubleDash && raw === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && (raw.startsWith('-') || raw === '.')) {
      continue;
    }
    const lower = raw.toLowerCase();
    // Skip main JS entry path when launched via `electron dist-main/main/index.js`.
    if (!afterDoubleDash && lower.endsWith('index.js') && lower.includes('dist-main')) {
      continue;
    }
    const resolved = baseDir ? path.resolve(baseDir, raw) : path.resolve(raw);
    if (!seen.has(resolved) && existsCheck(resolved)) {
      seen.add(resolved);
      results.push(resolved);
    }
  }
  return results;
}

export function buildContextMenuCommand(exePath: string): string {
  const clean = exePath.replace(/"/g, '');
  return `"${clean}" "%1"`;
}

/**
 * Enables or disables the per-user (HKCU, no UAC needed) Windows Explorer
 * right-click menu entry "Gửi qua mLANDrop" for files and folders.
 */
export async function setExplorerContextMenu(
  enabled: boolean,
  exePath: string,
  runner?: CommandRunner,
): Promise<boolean> {
  if (!runner && process.platform !== 'win32') {
    return true;
  }
  const exec = runner ?? defaultRegRunner;
  const cleanExe = exePath.replace(/"/g, '');
  const commandValue = buildContextMenuCommand(cleanExe);

  if (enabled) {
    const ops: string[][] = [
      ['add', FILE_KEY, '/ve', '/d', MENU_LABEL, '/f'],
      ['add', FILE_KEY, '/v', 'Icon', '/d', cleanExe, '/f'],
      ['add', `${FILE_KEY}\\command`, '/ve', '/d', commandValue, '/f'],
      ['add', DIR_KEY, '/ve', '/d', MENU_LABEL, '/f'],
      ['add', DIR_KEY, '/v', 'Icon', '/d', cleanExe, '/f'],
      ['add', `${DIR_KEY}\\command`, '/ve', '/d', commandValue, '/f'],
    ];
    for (const args of ops) {
      const res = await exec('reg', args);
      if (res.code !== 0) {
        return false;
      }
    }
    return true;
  }

  // Delete ignores missing keys gracefully.
  await exec('reg', ['delete', FILE_KEY, '/f']);
  await exec('reg', ['delete', DIR_KEY, '/f']);
  return true;
}
