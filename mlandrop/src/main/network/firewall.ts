import { execFile } from 'node:child_process';
import type { FirewallStatus } from '../../shared/protocol';

const FIREWALL_RULE_NAME = 'mLANDrop';
const DEFAULT_NETSH_TIMEOUT_MS = 4_000;

export type CommandRunner = (
  cmd: string,
  args: string[],
) => Promise<{ code: number; stdout: string }>;

function defaultCommandRunner(
  cmd: string,
  args: string[],
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { windowsHide: true, timeout: DEFAULT_NETSH_TIMEOUT_MS },
      (error, stdout) => {
        const output = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        if (!error) {
          resolve({ code: 0, stdout: output });
          return;
        }
        const exitCode =
          typeof (error as NodeJS.ErrnoException & { code?: unknown }).code ===
          'number'
            ? ((error as unknown as { code: number }).code ?? 1)
            : 1;
        resolve({ code: exitCode, stdout: output });
      },
    );
  });
}

/**
 * Builds the elevated netsh command a user can copy and run manually to allow
 * mLANDrop on Private and Domain Windows networks only (never Public).
 */
export function buildFirewallFixCommand(exePath: string): string {
  const sanitized = exePath.replace(/"/g, '');
  return `netsh advfirewall firewall add rule name="${FIREWALL_RULE_NAME}" dir=in action=allow program="${sanitized}" enable=yes profile=private,domain`;
}

function isRuleAllowedAndEnabled(code: number, stdout: string): boolean {
  if (code !== 0) {
    return false;
  }
  const trimmed = stdout.trim();
  if (trimmed.length === 0 || /no rules match/i.test(trimmed)) {
    return false;
  }

  const blocks = trimmed.split(/(?=^Rule Name:\s*)/im);
  for (const block of blocks) {
    if (!/^Rule Name:\s*/im.test(block.trimStart())) {
      continue;
    }
    const isEnabled = /^Enabled:\s*Yes\s*$/im.test(block);
    const isAllow = /^Action:\s*Allow\s*$/im.test(block);
    const isInbound = /^Direction:\s*In\s*$/im.test(block);
    const profilesMatch = /^Profiles:\s*(.+)$/im.exec(block);
    const hasPrivateOrDomain =
      profilesMatch !== null && /\b(private|domain)\b/i.test(profilesMatch[1]);

    if (isEnabled && isAllow && isInbound && hasPrivateOrDomain) {
      return true;
    }
  }
  return false;
}

/**
 * Non-admin firewall diagnostic: verifies the local transfer server bound to a
 * valid port and best-effort queries Windows Firewall without requesting UAC.
 */
export async function diagnoseFirewall(
  boundPort: number,
  exePath: string,
  runner?: CommandRunner,
): Promise<FirewallStatus> {
  const fixCommand = buildFirewallFixCommand(exePath);

  if (!Number.isInteger(boundPort) || boundPort <= 0 || boundPort > 65535) {
    return {
      ok: false,
      bound_port: boundPort,
      message: 'Máy chủ mLANDrop không thể mở cổng TCP nội bộ.',
      fix_command: fixCommand,
    };
  }

  if (!runner && process.platform !== 'win32') {
    return { ok: true, bound_port: boundPort };
  }

  const exec = runner ?? defaultCommandRunner;
  try {
    const result = await exec('netsh', [
      'advfirewall',
      'firewall',
      'show',
      'rule',
      `name=${FIREWALL_RULE_NAME}`,
    ]);
    if (isRuleAllowedAndEnabled(result.code, result.stdout)) {
      return { ok: true, bound_port: boundPort };
    }
    return {
      ok: false,
      bound_port: boundPort,
      message:
        'Chưa phát hiện luật cho phép mLANDrop qua Windows Firewall trên mạng Private/Domain.',
      fix_command: fixCommand,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Không thể kiểm tra trạng thái tường lửa Windows.';
    return {
      ok: false,
      bound_port: boundPort,
      message: detail,
      fix_command: fixCommand,
    };
  }
}
