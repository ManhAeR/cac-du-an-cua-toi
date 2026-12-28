import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LanCertStatus } from '../../shared/protocol';

export interface LanTrustCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type LanTrustRunner = (
  command: string,
  args: string[],
) => Promise<LanTrustCommandResult>;

const THUMBPRINT_RE = /^[0-9A-F]{40}$/;

function defaultRunner(
  command: string,
  args: string[],
): Promise<LanTrustCommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ exitCode: 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
          return;
        }
        const code =
          typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
            ? Number((error as NodeJS.ErrnoException & { code?: unknown }).code)
            : 1;
        resolve({
          exitCode: code,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? error.message ?? ''),
        });
      },
    );
  });
}

function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function resolveTargetExePath(
  defaultExePath: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const portable = env.PORTABLE_EXECUTABLE_FILE?.trim();
  return portable && portable.length > 0 ? portable : defaultExePath;
}

export function findEmbeddedCertPath(explicitPath?: string): string | null {
  const candidates = [
    explicitPath,
    path.join(__dirname, '../../../assets/certs/mLANDrop-LAN-Trust.cer'),
    path.join(__dirname, '../../assets/certs/mLANDrop-LAN-Trust.cer'),
    path.join(process.cwd(), 'assets/certs/mLANDrop-LAN-Trust.cer'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

export function readEmbeddedCertInfo(certPath?: string): {
  certPath: string;
  derBytes: Buffer;
  thumbprint: string;
  subject: string;
} | null {
  const found = findEmbeddedCertPath(certPath);
  if (!found) {
    return null;
  }
  try {
    const derBytes = fs.readFileSync(found);
    if (derBytes.length < 32) {
      return null;
    }
    const thumbprint = crypto.createHash('sha1').update(derBytes).digest('hex').toUpperCase();
    let subject = 'CN=mLANDrop LAN Internal Publisher';
    try {
      const x509 = new crypto.X509Certificate(derBytes);
      if (x509.subject) {
        subject = x509.subject.replace(/\r?\n/g, ', ');
      }
    } catch {
      // Fallback to default subject label if DER parsing varies.
    }
    return { certPath: found, derBytes, thumbprint, subject };
  } catch {
    return null;
  }
}

export interface LanTrustOptions {
  runner?: LanTrustRunner;
  certPath?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
}

export async function unblockTargetExe(
  exePath: string,
  options: LanTrustOptions = {},
): Promise<void> {
  if ((options.platform ?? process.platform) !== 'win32') {
    return;
  }
  const target = resolveTargetExePath(exePath, options.env);
  if (!target) return;
  const runner = options.runner ?? defaultRunner;
  const script = `Unblock-File -LiteralPath ${psSingleQuote(target)} -ErrorAction SilentlyContinue`;
  await runner('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    encodePowerShell(script),
  ]);
}

export async function checkLanCertStatus(
  exePath: string,
  options: LanTrustOptions = {},
): Promise<LanCertStatus> {
  const platform = options.platform ?? process.platform;
  const targetExe = resolveTargetExePath(exePath, options.env);
  if (platform !== 'win32') {
    return {
      supported: false,
      hasEmbeddedCert: false,
      installed: false,
      signatureStatus: 'Unsupported',
      exePath: targetExe,
      message: 'Chỉ hỗ trợ trên hệ điều hành Windows.',
    };
  }

  const cert = readEmbeddedCertInfo(options.certPath);
  if (!cert) {
    return {
      supported: true,
      hasEmbeddedCert: false,
      installed: false,
      signatureStatus: 'NoEmbeddedCert',
      exePath: targetExe,
      message: 'Bản chạy phát triển chưa nhúng chứng chỉ tin cậy LAN.',
    };
  }

  const runner = options.runner ?? defaultRunner;
  const tp = cert.thumbprint;
  if (!THUMBPRINT_RE.test(tp)) {
    return {
      supported: true,
      hasEmbeddedCert: false,
      installed: false,
      signatureStatus: 'InvalidCert',
      exePath: targetExe,
    };
  }

  const script = [
    `$tp = ${psSingleQuote(tp)}`,
    `$exe = ${psSingleQuote(targetExe)}`,
    `$inRoot = (Test-Path "Cert:\\CurrentUser\\Root\\$tp") -or (Test-Path "Cert:\\LocalMachine\\Root\\$tp")`,
    `$inPub = (Test-Path "Cert:\\CurrentUser\\TrustedPublisher\\$tp") -or (Test-Path "Cert:\\LocalMachine\\TrustedPublisher\\$tp")`,
    `$sigStatus = 'Unknown'`,
    `if (Test-Path -LiteralPath $exe) { $sigStatus = [string](Get-AuthenticodeSignature -LiteralPath $exe).Status }`,
    `@{ inRoot = [bool]$inRoot; inPublisher = [bool]$inPub; sigStatus = $sigStatus } | ConvertTo-Json -Compress`,
  ].join('; ');

  const res = await runner('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    encodePowerShell(script),
  ]);

  let inRoot = false;
  let inPublisher = false;
  let sigStatus = 'Unknown';
  if (res.exitCode === 0 && res.stdout.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim()) as {
        inRoot?: boolean;
        inPublisher?: boolean;
        sigStatus?: string;
      };
      inRoot = Boolean(parsed.inRoot);
      inPublisher = Boolean(parsed.inPublisher);
      if (typeof parsed.sigStatus === 'string') {
        sigStatus = parsed.sigStatus;
      }
    } catch {
      // Keep default unknown status.
    }
  }

  return {
    supported: true,
    hasEmbeddedCert: true,
    installed: inRoot && inPublisher,
    signatureStatus: sigStatus,
    thumbprint: cert.thumbprint,
    subject: cert.subject,
    exePath: targetExe,
  };
}

export async function installLanCertTrust(
  exePath: string,
  options: LanTrustOptions = {},
): Promise<LanCertStatus> {
  const platform = options.platform ?? process.platform;
  const targetExe = resolveTargetExePath(exePath, options.env);
  if (platform !== 'win32') {
    throw new Error('Chỉ hỗ trợ cài chứng chỉ tin cậy trên Windows.');
  }

  const cert = readEmbeddedCertInfo(options.certPath);
  if (!cert) {
    throw new Error('Không tìm thấy chứng chỉ công khai nhúng sẵn trong ứng dụng.');
  }

  const runner = options.runner ?? defaultRunner;
  // Write a temporary .cer outside app.asar so Windows Import-Certificate can read it.
  const tempCer = path.join(
    os.tmpdir(),
    `mlandrop-lan-cert-${crypto.randomBytes(6).toString('hex')}.cer`,
  );
  fs.writeFileSync(tempCer, cert.derBytes);

  try {
    const script = [
      `$ErrorActionPreference = 'Stop'`,
      `$exe = ${psSingleQuote(targetExe)}`,
      `$cer = ${psSingleQuote(tempCer)}`,
      `if (Test-Path -LiteralPath $exe) { Unblock-File -LiteralPath $exe -ErrorAction SilentlyContinue }`,
      `$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)`,
      `if ($isAdmin) {`,
      `  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\\LocalMachine\\TrustedPublisher' | Out-Null`,
      `  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\\LocalMachine\\Root' | Out-Null`,
      `} else {`,
      `  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\\CurrentUser\\TrustedPublisher' | Out-Null`,
      `  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\\CurrentUser\\Root' | Out-Null`,
      `}`,
    ].join('\n');

    const res = await runner('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encodePowerShell(script),
    ]);

    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || 'Người dùng đã hủy hoặc không thể cài chứng chỉ.');
    }
  } finally {
    fs.rmSync(tempCer, { force: true });
  }

  return checkLanCertStatus(targetExe, options);
}

export async function uninstallLanCertTrust(
  exePath: string,
  options: LanTrustOptions = {},
): Promise<LanCertStatus> {
  const platform = options.platform ?? process.platform;
  const targetExe = resolveTargetExePath(exePath, options.env);
  if (platform !== 'win32') {
    throw new Error('Chỉ hỗ trợ gỡ chứng chỉ trên Windows.');
  }

  const cert = readEmbeddedCertInfo(options.certPath);
  if (!cert || !THUMBPRINT_RE.test(cert.thumbprint)) {
    throw new Error('Không tìm thấy chứng chỉ nhúng sẵn để gỡ.');
  }

  const runner = options.runner ?? defaultRunner;
  const script = [
    `$tp = ${psSingleQuote(cert.thumbprint)}`,
    `foreach ($store in @('Cert:\\CurrentUser\\TrustedPublisher', 'Cert:\\CurrentUser\\Root', 'Cert:\\LocalMachine\\TrustedPublisher', 'Cert:\\LocalMachine\\Root')) {`,
    `  $p = Join-Path $store $tp`,
    `  if (Test-Path $p) { Remove-Item -Path $p -Force -ErrorAction SilentlyContinue }`,
    `}`,
  ].join('\n');

  await runner('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    encodePowerShell(script),
  ]);

  return checkLanCertStatus(targetExe, options);
}
