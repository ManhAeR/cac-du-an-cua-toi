import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type LanTrustRunner,
  checkLanCertStatus,
  installLanCertTrust,
  readEmbeddedCertInfo,
  resolveTargetExePath,
  uninstallLanCertTrust,
} from '../lanTrust';

describe('lanTrust embedded certificate module', () => {
  let tmpDir: string;
  let fakeCerPath: string;
  let fakeCertBytes: Buffer;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-lantrust-'));
    fakeCerPath = path.join(tmpDir, 'mLANDrop-LAN-Trust.cer');
    fakeCertBytes = crypto.randomBytes(512);
    fs.writeFileSync(fakeCerPath, fakeCertBytes);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prefers PORTABLE_EXECUTABLE_FILE over default exePath', () => {
    expect(
      resolveTargetExePath('C:\\temp\\extracted\\mLANDrop.exe', {
        PORTABLE_EXECUTABLE_FILE: 'D:\\Apps\\mLANDrop-2.5.2-portable.exe',
      }),
    ).toBe('D:\\Apps\\mLANDrop-2.5.2-portable.exe');

    expect(resolveTargetExePath('C:\\Apps\\mLANDrop.exe', {})).toBe('C:\\Apps\\mLANDrop.exe');
  });

  it('computes SHA-1 thumbprint from embedded .cer bytes', () => {
    const info = readEmbeddedCertInfo(fakeCerPath);
    expect(info).not.toBeNull();
    const expected = crypto.createHash('sha1').update(fakeCertBytes).digest('hex').toUpperCase();
    expect(info!.thumbprint).toBe(expected);
  });

  it('returns installed=true when certificate is present in both Root and TrustedPublisher', async () => {
    const runner: LanTrustRunner = vi.fn().mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify({ inRoot: true, inPublisher: true, sigStatus: 'Valid' }),
      stderr: '',
    });

    const status = await checkLanCertStatus('C:\\Apps\\mLANDrop.exe', {
      runner,
      certPath: fakeCerPath,
      platform: 'win32',
    });

    expect(status.supported).toBe(true);
    expect(status.hasEmbeddedCert).toBe(true);
    expect(status.installed).toBe(true);
    expect(status.signatureStatus).toBe('Valid');
  });

  it('installs certificate via temporary .cer file, cleans up temp file, and verifies status', async () => {
    let installedState = false;
    const runner: LanTrustRunner = vi.fn().mockImplementation(async (_cmd, args) => {
      const encoded = args[args.length - 1];
      const decoded = Buffer.from(encoded, 'base64').toString('utf16le');
      if (decoded.includes('Import-Certificate')) {
        installedState = true;
        return { exitCode: 0, stdout: '', stderr: '' };
      }
      if (decoded.includes('Remove-Item')) {
        installedState = false;
        return { exitCode: 0, stdout: '', stderr: '' };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          inRoot: installedState,
          inPublisher: installedState,
          sigStatus: installedState ? 'Valid' : 'UnknownError',
        }),
        stderr: '',
      };
    });

    const afterInstall = await installLanCertTrust('C:\\Apps\\mLANDrop.exe', {
      runner,
      certPath: fakeCerPath,
      platform: 'win32',
    });
    expect(afterInstall.installed).toBe(true);
    expect(afterInstall.signatureStatus).toBe('Valid');

    const afterUninstall = await uninstallLanCertTrust('C:\\Apps\\mLANDrop.exe', {
      runner,
      certPath: fakeCerPath,
      platform: 'win32',
    });
    expect(afterUninstall.installed).toBe(false);
  });

  it('returns supported=false on non-Windows platforms', async () => {
    const status = await checkLanCertStatus('/usr/bin/mlandrop', {
      certPath: fakeCerPath,
      platform: 'linux',
    });
    expect(status.supported).toBe(false);
    expect(status.installed).toBe(false);
  });
});
