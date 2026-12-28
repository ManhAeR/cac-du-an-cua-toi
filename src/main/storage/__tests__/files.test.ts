import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_SIZE_BYTES, RESUME_TTL_MS } from '../../../shared/protocol';
import {
  ChunkIntegrityError,
  ChunkPartWriter,
  InsufficientDiskSpaceError,
  PathSanitizationError,
  checkDiskSpace,
  cleanupEmptyTransferDir,
  cleanupExpiredParts,
  deleteTransferParts,
  readResumeChunkIndex,
  resolveCollisionPath,
  sanitizeRelativePath,
  toWindowsExtendedPath,
} from '../files';

function sha256Hex(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mlandrop-files-test-'));
}

describe('sanitizeRelativePath', () => {
  it('accepts valid nested Vietnamese UTF-8 paths and normalizes separators', () => {
    expect(sanitizeRelativePath('Thư mục/Báo cáo tháng 12.xlsx')).toBe(
      path.join('Thư mục', 'Báo cáo tháng 12.xlsx'),
    );
    expect(sanitizeRelativePath('Tài liệu\\2026\\Kế hoạch quý 1.pdf')).toBe(
      path.join('Tài liệu', '2026', 'Kế hoạch quý 1.pdf'),
    );
  });

  it('accepts normal names resembling reserved words or containing dots', () => {
    expect(sanitizeRelativePath('console.txt')).toBe('console.txt');
    expect(sanitizeRelativePath('archive.tar.gz')).toBe('archive.tar.gz');
    expect(sanitizeRelativePath('file.con')).toBe('file.con');
  });

  it.each([
    ['empty string', ''],
    ['whitespace only', '   '],
    ['parent traversal', '../secret.txt'],
    ['nested traversal', 'a/../../secret.txt'],
    ['backslash traversal', 'a\\..\\secret.txt'],
    ['current dir segment', './file.txt'],
    ['unix absolute path', '/etc/passwd'],
    ['rooted backslash path', '\\Windows\\System32\\cmd.exe'],
    ['windows drive backslash', 'C:\\Users\\Alice\\file.txt'],
    ['windows drive slash', 'C:/Users/Alice/file.txt'],
    ['windows drive relative', 'C:file.txt'],
    ['UNC backslash path', '\\\\server\\share\\file.txt'],
    ['UNC forward slash path', '//server/share/file.txt'],
    ['extended path prefix', '\\\\?\\C:\\file.txt'],
    ['reserved CON.txt', 'CON.txt'],
    ['reserved NUL', 'NUL'],
    ['reserved lowercase com1', 'folder/com1'],
    ['reserved LPT9.log', 'LPT9.log'],
    ['reserved PRN', 'PRN'],
    ['reserved AUX', 'aux.dat'],
    ['reserved with space before ext', 'CON .txt'],
    ['colon invalid char', 'a/b:c.txt'],
    ['angle bracket', 'a/<bad>.txt'],
    ['quote char', 'a/"bad".txt'],
    ['pipe char', 'a/b|c.txt'],
    ['question mark', 'a/b?.txt'],
    ['asterisk', 'a/b*.txt'],
    ['control char NUL', 'a/b\x00c.txt'],
    ['control char LF', 'a/b\nc.txt'],
    ['control char TAB', 'a/b\tc.txt'],
    ['trailing dot on file', 'report.'],
    ['trailing dot on folder', 'folder./report.txt'],
    ['trailing space on file', 'report.txt '],
    ['trailing space on folder', 'folder /report.txt'],
    ['empty segment', 'folder//file.txt'],
    ['trailing separator', 'folder/'],
  ])('rejects %s (%j)', (_label, input) => {
    expect(() => sanitizeRelativePath(input)).toThrow(PathSanitizationError);
  });
});

describe('toWindowsExtendedPath', () => {
  it('leaves short paths untouched', () => {
    const shortPath = 'C:\\Downloads\\mLANDrop\\report.pdf';
    expect(toWindowsExtendedPath(shortPath, true)).toBe(shortPath);
  });

  it('adds \\\\?\\ prefix to long drive paths (>240 chars)', () => {
    const longPath = `C:\\Downloads\\${'a'.repeat(240)}\\file.txt`;
    expect(longPath.length).toBeGreaterThan(240);
    expect(toWindowsExtendedPath(longPath, true)).toBe(`\\\\?\\${longPath}`);
  });

  it('adds \\\\?\\UNC\\ prefix to long UNC paths (>240 chars)', () => {
    const longUnc = `\\\\server\\share\\${'d'.repeat(240)}\\file.txt`;
    expect(longUnc.length).toBeGreaterThan(240);
    expect(toWindowsExtendedPath(longUnc, true)).toBe(
      `\\\\?\\UNC\\server\\share\\${'d'.repeat(240)}\\file.txt`,
    );
  });

  it('does not double-prefix already extended paths', () => {
    const already = `\\\\?\\C:\\Downloads\\${'a'.repeat(240)}\\file.txt`;
    expect(toWindowsExtendedPath(already, true)).toBe(already);
  });

  it('leaves long paths untouched when forceWin32 is false', () => {
    const longPath = `/tmp/${'a'.repeat(250)}/file.txt`;
    expect(toWindowsExtendedPath(longPath, false)).toBe(longPath);
  });
});

describe('resolveCollisionPath', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns the original path when no collision exists', () => {
    const dest = path.join(tempDir, 'doc.pdf');
    expect(resolveCollisionPath(dest)).toBe(dest);
  });

  it('auto-renames colliding files with (1), (2), ... without overwriting', () => {
    const dest = path.join(tempDir, 'doc.pdf');
    fs.writeFileSync(dest, 'orig');
    expect(resolveCollisionPath(dest)).toBe(path.join(tempDir, 'doc (1).pdf'));

    fs.writeFileSync(path.join(tempDir, 'doc (1).pdf'), 'first copy');
    expect(resolveCollisionPath(dest)).toBe(path.join(tempDir, 'doc (2).pdf'));
  });

  it('auto-renames extensionless files as name (1)', () => {
    const dest = path.join(tempDir, 'README');
    fs.writeFileSync(dest, 'orig');
    expect(resolveCollisionPath(dest)).toBe(path.join(tempDir, 'README (1)'));
  });
});

describe('checkDiskSpace', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('succeeds for a small required size including nonexistent subdirectories', async () => {
    const nested = path.join(tempDir, 'does', 'not', 'exist');
    await expect(checkDiskSpace(nested, 1024)).resolves.toBeUndefined();
  });

  it('throws InsufficientDiskSpaceError for an impossibly large required size', async () => {
    await expect(
      checkDiskSpace(tempDir, Number.MAX_SAFE_INTEGER),
    ).rejects.toThrow(InsufficientDiskSpaceError);
  });
});

describe('ChunkPartWriter and resume lifecycle', () => {
  let downloadDir: string;

  beforeEach(() => {
    downloadDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(downloadDir, { recursive: true, force: true });
  });

  it('rejects a chunk with bad SHA-256 and does not advance nextChunkIndex', async () => {
    const payload = Buffer.from('hello world');
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-1',
      'file-1',
      'hello.txt',
      payload.length,
      1_700_000_000_000,
    );

    await expect(
      writer.writeChunk(0, payload, '0'.repeat(64)),
    ).rejects.toThrow(ChunkIntegrityError);
    expect(writer.nextChunkIndex).toBe(0);
  });

  it('writes sequential 4 MiB chunks, resumes across reopen, and finalizes atomically with exact bytes', async () => {
    const chunk0 = Buffer.alloc(CHUNK_SIZE_BYTES, 0x41);
    const chunk1 = Buffer.alloc(CHUNK_SIZE_BYTES, 0x42);
    const chunk2 = Buffer.from('final partial chunk tiếng Việt');
    const full = Buffer.concat([chunk0, chunk1, chunk2]);
    const relPath = path.join('Thư mục', 'data.bin');
    const mtime = 1_700_000_001_000;

    const writer1 = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-resume',
      'file-1',
      relPath,
      full.length,
      mtime,
    );
    await writer1.writeChunk(0, chunk0, sha256Hex(chunk0));
    await writer1.writeChunk(1, chunk1, sha256Hex(chunk1));
    expect(writer1.nextChunkIndex).toBe(2);

    expect(
      readResumeChunkIndex(
        downloadDir,
        'tx-resume',
        'file-1',
        full.length,
        mtime,
      ),
    ).toBe(2);

    const writer2 = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-resume',
      'file-1',
      relPath,
      full.length,
      mtime,
    );
    expect(writer2.nextChunkIndex).toBe(2);

    await writer2.writeChunk(2, chunk2, sha256Hex(chunk2));
    const finalPath = await writer2.finalize();

    expect(finalPath).toBe(path.join(downloadDir, relPath));
    expect(fs.readFileSync(finalPath).equals(full)).toBe(true);

    const transferTmpDir = path.join(downloadDir, '.mlandrop-tmp', 'tx-resume');
    expect(fs.existsSync(path.join(transferTmpDir, 'file-1.part'))).toBe(false);
    expect(fs.existsSync(path.join(transferTmpDir, 'file-1.part.meta'))).toBe(false);
    await cleanupEmptyTransferDir(downloadDir, 'tx-resume');
    expect(fs.existsSync(transferTmpDir)).toBe(false);
    expect(fs.existsSync(path.join(downloadDir, '.mlandrop-tmp'))).toBe(false);
  });

  it('resets resume index to 0 when source mtime mismatches', async () => {
    const chunk = Buffer.from('initial data');
    const writer1 = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-mtime',
      'file-1',
      'note.txt',
      chunk.length,
      1_700_000_000_000,
    );
    await writer1.writeChunk(0, chunk, sha256Hex(chunk));

    expect(
      readResumeChunkIndex(
        downloadDir,
        'tx-mtime',
        'file-1',
        chunk.length,
        1_700_000_009_999,
      ),
    ).toBe(0);

    const writer2 = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-mtime',
      'file-1',
      'note.txt',
      chunk.length,
      1_700_000_009_999,
    );
    expect(writer2.nextChunkIndex).toBe(0);
  });

  it('auto-renames on finalize when destination already exists', async () => {
    const existing = path.join(downloadDir, 'report.txt');
    fs.writeFileSync(existing, 'existing content');

    const incoming = Buffer.from('new content');
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-collision',
      'file-1',
      'report.txt',
      incoming.length,
      1_700_000_000_000,
    );
    await writer.writeChunk(0, incoming, sha256Hex(incoming));
    const finalPath = await writer.finalize();

    expect(finalPath).toBe(path.join(downloadDir, 'report (1).txt'));
    expect(fs.readFileSync(existing, 'utf8')).toBe('existing content');
    expect(fs.readFileSync(finalPath).equals(incoming)).toBe(true);
  });

  it('handles 0-byte files cleanly', async () => {
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-empty',
      'file-0',
      'empty.txt',
      0,
      1_700_000_000_000,
    );
    expect(writer.nextChunkIndex).toBe(0);

    const finalPath = await writer.finalize();
    expect(finalPath).toBe(path.join(downloadDir, 'empty.txt'));
    expect(fs.statSync(finalPath).size).toBe(0);
    const transferTmpDir = path.join(downloadDir, '.mlandrop-tmp', 'tx-empty');
    expect(fs.existsSync(path.join(transferTmpDir, 'file-0.part'))).toBe(false);
    expect(fs.existsSync(path.join(transferTmpDir, 'file-0.part.meta'))).toBe(false);
    await cleanupEmptyTransferDir(downloadDir, 'tx-empty');
    expect(fs.existsSync(transferTmpDir)).toBe(false);
  });

  it('deletes staged parts with deleteTransferParts', async () => {
    const data = Buffer.from('abc');
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-delete',
      'file-1',
      'abc.txt',
      data.length,
      1_700_000_000_000,
    );
    await writer.writeChunk(0, data, sha256Hex(data));

    const transferTmpDir = path.join(downloadDir, '.mlandrop-tmp', 'tx-delete');
    expect(fs.existsSync(transferTmpDir)).toBe(true);

    await deleteTransferParts(downloadDir, 'tx-delete');
    expect(fs.existsSync(transferTmpDir)).toBe(false);
  });

  it('cleans up only expired transfer directories in cleanupExpiredParts', async () => {
    const nowMs = 1_800_000_000_000;
    const tmpRoot = path.join(downloadDir, '.mlandrop-tmp');
    const oldDir = path.join(tmpRoot, 'tx-old');
    const freshDir = path.join(tmpRoot, 'tx-fresh');
    fs.mkdirSync(oldDir, { recursive: true });
    fs.mkdirSync(freshDir, { recursive: true });

    fs.writeFileSync(path.join(oldDir, 'f1.part'), 'old');
    fs.writeFileSync(
      path.join(oldDir, 'f1.part.meta'),
      JSON.stringify({
        file_id: 'f1',
        relative_path: 'old.bin',
        total_size: 100,
        source_mtime: 1_700_000_000_000,
        chunk_size: CHUNK_SIZE_BYTES,
        next_chunk_index: 0,
        updated_at: nowMs - RESUME_TTL_MS - 1_000,
      }),
    );

    fs.writeFileSync(path.join(freshDir, 'f2.part'), 'fresh');
    fs.writeFileSync(
      path.join(freshDir, 'f2.part.meta'),
      JSON.stringify({
        file_id: 'f2',
        relative_path: 'fresh.bin',
        total_size: 100,
        source_mtime: 1_700_000_000_000,
        chunk_size: CHUNK_SIZE_BYTES,
        next_chunk_index: 0,
        updated_at: nowMs - 1_000,
      }),
    );

    const cleaned = await cleanupExpiredParts(
      downloadDir,
      RESUME_TTL_MS,
      nowMs,
    );
    expect(cleaned).toBe(1);
    expect(fs.existsSync(oldDir)).toBe(false);
    expect(fs.existsSync(freshDir)).toBe(true);
  });

  it('claims distinct collision-free paths across concurrent finalize() calls', async () => {
    const count = 5;
    const payloads = Array.from({ length: count }, (_, idx) =>
      Buffer.from(`payload-number-${idx}-${'x'.repeat(32)}`),
    );
    const writers = await Promise.all(
      payloads.map(async (payload, idx) => {
        const writer = ChunkPartWriter.openOrCreate(
          downloadDir,
          `tx-concurrent-${idx}`,
          `file-${idx}`,
          'shared.txt',
          payload.length,
          1_700_000_000_000 + idx,
        );
        await writer.writeChunk(0, payload, sha256Hex(payload));
        return writer;
      }),
    );

    const finalPaths = await Promise.all(writers.map((writer) => writer.finalize()));
    expect(new Set(finalPaths).size).toBe(count);

    const expectedNames = [
      'shared.txt',
      'shared (1).txt',
      'shared (2).txt',
      'shared (3).txt',
      'shared (4).txt',
    ];
    expect(finalPaths.map((p) => path.basename(p)).sort()).toEqual(expectedNames.sort());

    const actualContents = finalPaths.map((p) => fs.readFileSync(p, 'utf8')).sort();
    expect(actualContents).toEqual(payloads.map((b) => b.toString('utf8')).sort());
    for (let idx = 0; idx < count; idx += 1) {
      await cleanupEmptyTransferDir(downloadDir, `tx-concurrent-${idx}`);
    }
    expect(fs.existsSync(path.join(downloadDir, '.mlandrop-tmp'))).toBe(false);
  });

  it('advances collision counter on link EEXIST and unlinks staging part', async () => {
    const incoming = Buffer.from('linked payload');
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-link-eexist',
      'file-1',
      'race.txt',
      incoming.length,
      1_700_000_000_000,
    );
    await writer.writeChunk(0, incoming, sha256Hex(incoming));

    const eexist = Object.assign(new Error('exists'), { code: 'EEXIST' });
    const linkSpy = vi
      .spyOn(fs.promises, 'link')
      .mockRejectedValueOnce(eexist)
      .mockResolvedValueOnce(undefined);
    const unlinkSpy = vi.spyOn(fs.promises, 'unlink').mockResolvedValueOnce(undefined);
    try {
      const finalPath = await writer.finalize();
      expect(linkSpy).toHaveBeenCalledTimes(2);
      expect(linkSpy.mock.calls[0][1]).toBe(path.join(downloadDir, 'race.txt'));
      expect(linkSpy.mock.calls[1][1]).toBe(path.join(downloadDir, 'race (1).txt'));
      expect(unlinkSpy).toHaveBeenCalledTimes(1);
      expect(finalPath).toBe(path.join(downloadDir, 'race (1).txt'));
    } finally {
      linkSpy.mockRestore();
      unlinkSpy.mockRestore();
    }
  });

  it('falls back to non-overwriting rename when hard links are unsupported', async () => {
    const existing = path.join(downloadDir, 'fallback.txt');
    fs.writeFileSync(existing, 'keep me');

    const incoming = Buffer.from('fallback payload');
    const writer = ChunkPartWriter.openOrCreate(
      downloadDir,
      'tx-fallback',
      'file-1',
      'fallback.txt',
      incoming.length,
      1_700_000_000_000,
    );
    await writer.writeChunk(0, incoming, sha256Hex(incoming));

    const err = Object.assign(new Error('not supported'), { code: 'ENOTSUP' });
    const linkSpy = vi.spyOn(fs.promises, 'link').mockRejectedValueOnce(err);
    try {
      const finalPath = await writer.finalize();
      expect(linkSpy).toHaveBeenCalledTimes(1);
      expect(finalPath).toBe(path.join(downloadDir, 'fallback (1).txt'));
      expect(fs.readFileSync(existing, 'utf8')).toBe('keep me');
      expect(fs.readFileSync(finalPath).equals(incoming)).toBe(true);
      await cleanupEmptyTransferDir(downloadDir, 'tx-fallback');
      expect(fs.existsSync(path.join(downloadDir, '.mlandrop-tmp'))).toBe(false);
    } finally {
      linkSpy.mockRestore();
    }
  });

  it('resolves relative paths longer than 240 chars before applying \\\\?\\ prefix', async () => {
    const originalCwd = process.cwd();
    const relLongDir = path.join('a'.repeat(80), 'b'.repeat(80), 'c'.repeat(85));
    expect(relLongDir.length).toBeGreaterThan(240);

    const absLongDir = path.resolve(downloadDir, relLongDir);
    fs.mkdirSync(toWindowsExtendedPath(absLongDir), { recursive: true });

    process.chdir(downloadDir);
    try {
      const relExisting = path.join(relLongDir, 'note.txt');
      fs.writeFileSync(toWindowsExtendedPath(path.resolve(downloadDir, relExisting)), 'orig');
      expect(resolveCollisionPath(relExisting)).toBe(path.join(relLongDir, 'note (1).txt'));

      const payload = Buffer.from('long relative payload');
      const writer = ChunkPartWriter.openOrCreate(
        relLongDir,
        'tx-rel-long',
        'file-1',
        'staged.txt',
        payload.length,
        1_700_000_000_000,
      );
      await writer.writeChunk(0, payload, sha256Hex(payload));
      const finalPath = await writer.finalize();
      expect(finalPath).toBe(path.join(absLongDir, 'staged.txt'));
      expect(fs.readFileSync(toWindowsExtendedPath(finalPath)).equals(payload)).toBe(true);
      await cleanupEmptyTransferDir(relLongDir, 'tx-rel-long');

      const delWriter = ChunkPartWriter.openOrCreate(
        relLongDir,
        'tx-rel-del',
        'file-1',
        'del.txt',
        payload.length,
        1_700_000_000_000,
      );
      await delWriter.writeChunk(0, payload, sha256Hex(payload));
      await deleteTransferParts(relLongDir, 'tx-rel-del');

      const expWriter = ChunkPartWriter.openOrCreate(
        relLongDir,
        'tx-rel-exp',
        'file-1',
        'exp.txt',
        payload.length,
        1_700_000_000_000,
      );
      await expWriter.writeChunk(0, payload, sha256Hex(payload));
      const cleaned = await cleanupExpiredParts(
        relLongDir,
        RESUME_TTL_MS,
        Date.now() + RESUME_TTL_MS + 1_000,
      );
      expect(cleaned).toBe(1);
    } finally {
      process.chdir(originalCwd);
    }
  });
});
