import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CHUNK_SIZE_BYTES, RESUME_TTL_MS } from '../../shared/protocol';

const TMP_DIR_NAME = '.mlandrop-tmp';
const DISK_SPACE_MARGIN_BYTES = 16 * 1024 * 1024;
const WINDOWS_EXTENDED_THRESHOLD = 240;
const INVALID_CHARS_RE = /[<>:"|?*\x00-\x1f]/;
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:/;
const RESERVED_DEVICE_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export class PathSanitizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PathSanitizationError';
  }
}

export class InsufficientDiskSpaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InsufficientDiskSpaceError';
  }
}

export class ChunkIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChunkIntegrityError';
  }
}

export interface PartMeta {
  file_id: string;
  relative_path: string;
  total_size: number;
  source_mtime: number;
  chunk_size: number;
  next_chunk_index: number;
  updated_at: number;
}

function validateSafeSegment(segment: string, label: string): void {
  if (segment.length === 0) {
    throw new PathSanitizationError(`${label} contains an empty path segment`);
  }
  if (segment === '.' || segment === '..') {
    throw new PathSanitizationError(`${label} contains disallowed segment "${segment}"`);
  }
  if (INVALID_CHARS_RE.test(segment)) {
    throw new PathSanitizationError(`${label} contains invalid Windows characters in "${segment}"`);
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    throw new PathSanitizationError(`${label} segment must not end with a dot or space: "${segment}"`);
  }
  const stem = segment.split('.')[0].trimEnd();
  if (RESERVED_DEVICE_RE.test(stem)) {
    throw new PathSanitizationError(`${label} uses Windows reserved device name "${segment}"`);
  }
}

function validateSafeId(id: string, label: string): string {
  if (typeof id !== 'string' || id.length === 0 || id.includes('/') || id.includes('\\')) {
    throw new PathSanitizationError(`${label} must be a single safe path segment`);
  }
  validateSafeSegment(id, label);
  return id;
}

/** Validates and normalizes an incoming relative path for Windows and POSIX safety. */
export function sanitizeRelativePath(raw: string): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new PathSanitizationError('Path must be a non-empty string');
  }
  if (raw.startsWith('/') || raw.startsWith('\\')) {
    throw new PathSanitizationError(`Absolute or UNC paths are not allowed: "${raw}"`);
  }
  if (WINDOWS_DRIVE_RE.test(raw)) {
    throw new PathSanitizationError(`Drive-letter paths are not allowed: "${raw}"`);
  }

  const segments = raw.split(/[/\\]/);
  for (const segment of segments) {
    validateSafeSegment(segment, 'Path');
  }

  const normalized = path.join(...segments);
  if (
    normalized.length === 0 ||
    normalized === '.' ||
    normalized === '..' ||
    path.isAbsolute(normalized) ||
    normalized.startsWith(`..${path.sep}`)
  ) {
    throw new PathSanitizationError(`Normalized path escapes target root: "${raw}"`);
  }

  return normalized;
}

/** Prefixes long Windows paths (>240 chars) with `\\?\` or `\\?\UNC\`. */
export function toWindowsExtendedPath(absPath: string, forceWin32?: boolean): string {
  const isWin32 = forceWin32 ?? process.platform === 'win32';
  if (!isWin32 || absPath.length <= WINDOWS_EXTENDED_THRESHOLD || absPath.startsWith('\\\\?\\')) {
    return absPath;
  }

  const normalized = path.win32.normalize(absPath);
  if (normalized.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${normalized.slice(2)}`;
  }
  return `\\\\?\\${normalized}`;
}

function pathExists(targetPath: string): boolean {
  try {
    fs.lstatSync(toWindowsExtendedPath(path.resolve(targetPath)));
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return false;
    }
    throw err;
  }
}

function formatCollisionCandidate(destPath: string, counter: number): string {
  if (counter === 0) {
    return destPath;
  }
  const dir = path.dirname(destPath);
  const base = path.basename(destPath);
  const ext = path.extname(base);
  const stem = path.basename(base, ext);
  return path.join(dir, `${stem} (${counter})${ext}`);
}

/** Returns `destPath` if free, otherwise `stem (1).ext`, `stem (2).ext`, etc. */
export function resolveCollisionPath(destPath: string): string {
  let counter = 0;
  while (true) {
    const candidate = formatCollisionCandidate(destPath, counter);
    if (!pathExists(candidate)) {
      return candidate;
    }
    counter += 1;
  }
}

/** Verifies free disk space for `requiredBytes` plus a 16 MiB safety margin. */
export async function checkDiskSpace(dir: string, requiredBytes: number): Promise<void> {
  if (!Number.isFinite(requiredBytes) || requiredBytes < 0) {
    throw new RangeError('requiredBytes must be a non-negative finite number');
  }

  let target = path.resolve(dir);
  while (true) {
    try {
      await fs.promises.access(toWindowsExtendedPath(target));
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw err;
      }
      const parent = path.dirname(target);
      if (parent === target) {
        throw err;
      }
      target = parent;
    }
  }

  const stats = await fs.promises.statfs(toWindowsExtendedPath(target), { bigint: true });
  const available = stats.bavail * stats.bsize;
  const needed = BigInt(Math.ceil(requiredBytes)) + BigInt(DISK_SPACE_MARGIN_BYTES);

  if (available < needed) {
    throw new InsufficientDiskSpaceError(
      `Insufficient disk space on "${target}": need ${needed.toString()} bytes, available ${available.toString()} bytes`,
    );
  }
}

function getExpectedChunkCount(totalSize: number, chunkSize: number): number {
  if (totalSize === 0) {
    return 0;
  }
  return Math.ceil(totalSize / chunkSize);
}

function validateFileSpec(totalSize: number, sourceMtime: number, chunkSize: number): void {
  if (!Number.isSafeInteger(totalSize) || totalSize < 0) {
    throw new RangeError('totalSize must be a non-negative safe integer');
  }
  if (!Number.isFinite(sourceMtime)) {
    throw new RangeError('sourceMtime must be a finite number');
  }
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError('chunkSize must be a positive safe integer');
  }
}

function getStagePaths(downloadDir: string, transferId: string, fileId: string) {
  const safeTransferId = validateSafeId(transferId, 'transferId');
  const safeFileId = validateSafeId(fileId, 'fileId');
  const tmpRoot = path.join(path.resolve(downloadDir), TMP_DIR_NAME);
  const transferDir = path.join(tmpRoot, safeTransferId);
  const partPath = path.join(transferDir, `${safeFileId}.part`);
  const metaPath = path.join(transferDir, `${safeFileId}.part.meta`);
  return { safeTransferId, safeFileId, tmpRoot, transferDir, partPath, metaPath };
}

function parsePartMeta(metaPath: string): PartMeta | null {
  try {
    const raw = fs.readFileSync(toWindowsExtendedPath(metaPath), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const meta = parsed as Partial<PartMeta>;
    if (
      typeof meta.file_id !== 'string' ||
      typeof meta.relative_path !== 'string' ||
      typeof meta.total_size !== 'number' ||
      !Number.isSafeInteger(meta.total_size) ||
      meta.total_size < 0 ||
      typeof meta.source_mtime !== 'number' ||
      !Number.isFinite(meta.source_mtime) ||
      typeof meta.chunk_size !== 'number' ||
      !Number.isSafeInteger(meta.chunk_size) ||
      meta.chunk_size <= 0 ||
      typeof meta.next_chunk_index !== 'number' ||
      !Number.isSafeInteger(meta.next_chunk_index) ||
      meta.next_chunk_index < 0 ||
      typeof meta.updated_at !== 'number' ||
      !Number.isFinite(meta.updated_at)
    ) {
      return null;
    }
    return meta as PartMeta;
  } catch {
    return null;
  }
}

function matchesMeta(
  meta: PartMeta,
  fileId: string,
  expectedSize: number,
  expectedMtime: number,
  chunkSize: number,
  safeRelPath?: string,
): boolean {
  const maxChunks = getExpectedChunkCount(expectedSize, chunkSize);
  return (
    meta.file_id === fileId &&
    (safeRelPath === undefined || meta.relative_path === safeRelPath) &&
    meta.total_size === expectedSize &&
    meta.source_mtime === expectedMtime &&
    meta.chunk_size === chunkSize &&
    meta.next_chunk_index <= maxChunks
  );
}

function getPartSizeIfExists(partPath: string): number | null {
  try {
    const stat = fs.statSync(toWindowsExtendedPath(partPath));
    return stat.isFile() ? stat.size : null;
  } catch {
    return null;
  }
}

function writeMetaAtomicSync(metaPath: string, meta: PartMeta): void {
  const tempPath = `${metaPath}.tmp`;
  fs.writeFileSync(toWindowsExtendedPath(tempPath), JSON.stringify(meta), 'utf8');
  fs.renameSync(toWindowsExtendedPath(tempPath), toWindowsExtendedPath(metaPath));
}

async function writeMetaAtomic(metaPath: string, meta: PartMeta): Promise<void> {
  const tempPath = `${metaPath}.tmp`;
  await fs.promises.writeFile(toWindowsExtendedPath(tempPath), JSON.stringify(meta), 'utf8');
  await fs.promises.rename(toWindowsExtendedPath(tempPath), toWindowsExtendedPath(metaPath));
}

async function writeAllAtOffset(handle: fs.promises.FileHandle, data: Buffer, position: number): Promise<void> {
  let bytesWrittenTotal = 0;
  while (bytesWrittenTotal < data.length) {
    const { bytesWritten } = await handle.write(
      data,
      bytesWrittenTotal,
      data.length - bytesWrittenTotal,
      position + bytesWrittenTotal,
    );
    if (bytesWritten <= 0) {
      throw new Error('Failed to write full chunk to staging file');
    }
    bytesWrittenTotal += bytesWritten;
  }
}

async function removeDirIfEmpty(dirPath: string): Promise<void> {
  try {
    await fs.promises.rmdir(toWindowsExtendedPath(dirPath));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') {
      throw err;
    }
  }
}

function resolveInsideDownloadDir(downloadDir: string, safeRelPath: string): string {
  const root = path.resolve(downloadDir);
  const dest = path.resolve(root, safeRelPath);
  const rel = path.relative(root, dest);
  if (rel.length === 0 || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new PathSanitizationError(`Destination escapes download directory: "${safeRelPath}"`);
  }
  return dest;
}

/** Reads the verified next chunk index for a staged `.part` file, or 0 if unusable. */
export function readResumeChunkIndex(
  downloadDir: string,
  transferId: string,
  fileId: string,
  expectedSize: number,
  expectedMtime: number,
  chunkSize: number = CHUNK_SIZE_BYTES,
): number {
  validateFileSpec(expectedSize, expectedMtime, chunkSize);
  const { safeFileId, partPath, metaPath } = getStagePaths(downloadDir, transferId, fileId);
  const meta = parsePartMeta(metaPath);
  if (!meta || !matchesMeta(meta, safeFileId, expectedSize, expectedMtime, chunkSize)) {
    return 0;
  }

  const partSize = getPartSizeIfExists(partPath);
  const expectedBytesWritten = Math.min(meta.next_chunk_index * chunkSize, expectedSize);
  if (partSize === null || partSize < expectedBytesWritten) {
    return 0;
  }

  return meta.next_chunk_index;
}

/** Stages incoming sequential chunks under `.mlandrop-tmp/<transferId>/` with resume and atomic finalize. */
export class ChunkPartWriter {
  private readonly partPath: string;
  private readonly metaPath: string;
  private readonly destPath: string;
  private readonly fileId: string;
  private readonly relativePath: string;
  private readonly totalSize: number;
  private readonly sourceMtime: number;
  private readonly chunkSize: number;
  private _nextChunkIndex: number;

  private constructor(params: {
    partPath: string;
    metaPath: string;
    destPath: string;
    fileId: string;
    relativePath: string;
    totalSize: number;
    sourceMtime: number;
    chunkSize: number;
    nextChunkIndex: number;
  }) {
    this.partPath = params.partPath;
    this.metaPath = params.metaPath;
    this.destPath = params.destPath;
    this.fileId = params.fileId;
    this.relativePath = params.relativePath;
    this.totalSize = params.totalSize;
    this.sourceMtime = params.sourceMtime;
    this.chunkSize = params.chunkSize;
    this._nextChunkIndex = params.nextChunkIndex;
  }

  static openOrCreate(
    downloadDir: string,
    transferId: string,
    fileId: string,
    safeRelPath: string,
    totalSize: number,
    sourceMtime: number,
    chunkSize: number = CHUNK_SIZE_BYTES,
    destDir?: string,
  ): ChunkPartWriter {
    validateFileSpec(totalSize, sourceMtime, chunkSize);
    const normalizedRelPath = sanitizeRelativePath(safeRelPath);
    const destPath = resolveInsideDownloadDir(destDir ?? downloadDir, normalizedRelPath);
    const { safeFileId, transferDir, partPath, metaPath } = getStagePaths(
      downloadDir,
      transferId,
      fileId,
    );

    fs.mkdirSync(toWindowsExtendedPath(transferDir), { recursive: true });

    let nextChunkIndex = 0;
    const existingMeta = parsePartMeta(metaPath);
    if (
      existingMeta &&
      matchesMeta(existingMeta, safeFileId, totalSize, sourceMtime, chunkSize, normalizedRelPath)
    ) {
      const expectedBytesWritten = Math.min(existingMeta.next_chunk_index * chunkSize, totalSize);
      const partSize = getPartSizeIfExists(partPath);
      if (partSize !== null && partSize >= expectedBytesWritten) {
        if (partSize > expectedBytesWritten) {
          fs.truncateSync(toWindowsExtendedPath(partPath), expectedBytesWritten);
        }
        nextChunkIndex = existingMeta.next_chunk_index;
      }
    }

    if (nextChunkIndex === 0) {
      fs.writeFileSync(toWindowsExtendedPath(partPath), Buffer.alloc(0));
      writeMetaAtomicSync(metaPath, {
        file_id: safeFileId,
        relative_path: normalizedRelPath,
        total_size: totalSize,
        source_mtime: sourceMtime,
        chunk_size: chunkSize,
        next_chunk_index: 0,
        updated_at: Date.now(),
      });
    }

    return new ChunkPartWriter({
      partPath,
      metaPath,
      destPath,
      fileId: safeFileId,
      relativePath: normalizedRelPath,
      totalSize,
      sourceMtime,
      chunkSize,
      nextChunkIndex,
    });
  }

  get nextChunkIndex(): number {
    return this._nextChunkIndex;
  }

  async writeChunk(chunkIndex: number, data: Buffer, expectedSha256Hex: string): Promise<void> {
    if (chunkIndex !== this._nextChunkIndex) {
      throw new Error(`Unexpected chunk index ${chunkIndex}; expected ${this._nextChunkIndex}`);
    }

    const expectedChunks = getExpectedChunkCount(this.totalSize, this.chunkSize);
    if (chunkIndex >= expectedChunks) {
      throw new RangeError(`Chunk index ${chunkIndex} exceeds expected chunk count ${expectedChunks}`);
    }

    const offset = chunkIndex * this.chunkSize;
    const expectedLength = Math.min(this.chunkSize, this.totalSize - offset);
    if (data.length !== expectedLength) {
      throw new RangeError(
        `Invalid chunk length ${data.length} for chunk ${chunkIndex}; expected ${expectedLength}`,
      );
    }

    if (!SHA256_HEX_RE.test(expectedSha256Hex)) {
      throw new ChunkIntegrityError(`Invalid SHA-256 hex digest format for chunk ${chunkIndex}`);
    }

    const actualDigest = crypto.createHash('sha256').update(data).digest();
    const expectedDigest = Buffer.from(expectedSha256Hex, 'hex');
    if (!crypto.timingSafeEqual(actualDigest, expectedDigest)) {
      throw new ChunkIntegrityError(`SHA-256 mismatch for chunk ${chunkIndex}`);
    }

    const handle = await fs.promises.open(toWindowsExtendedPath(this.partPath), 'r+');
    try {
      await writeAllAtOffset(handle, data, offset);
    } finally {
      await handle.close();
    }

    const updatedChunkIndex = chunkIndex + 1;
    await writeMetaAtomic(this.metaPath, {
      file_id: this.fileId,
      relative_path: this.relativePath,
      total_size: this.totalSize,
      source_mtime: this.sourceMtime,
      chunk_size: this.chunkSize,
      next_chunk_index: updatedChunkIndex,
      updated_at: Date.now(),
    });
    this._nextChunkIndex = updatedChunkIndex;
  }

  async finalize(): Promise<string> {
    const expectedChunks = getExpectedChunkCount(this.totalSize, this.chunkSize);
    if (this._nextChunkIndex !== expectedChunks) {
      throw new Error(
        `Cannot finalize before all chunks are written (${this._nextChunkIndex}/${expectedChunks})`,
      );
    }

    const partExtPath = toWindowsExtendedPath(this.partPath);
    const stat = await fs.promises.stat(partExtPath);
    if (stat.size !== this.totalSize) {
      throw new ChunkIntegrityError(
        `Staged file size ${stat.size} does not match expected size ${this.totalSize}`,
      );
    }

    await fs.promises.mkdir(toWindowsExtendedPath(path.dirname(this.destPath)), { recursive: true });
    const finalDest = await this.claimDestination(partExtPath);
    await fs.promises.rm(toWindowsExtendedPath(this.metaPath), { force: true });
    return finalDest;
  }

  private async claimDestination(partExtPath: string): Promise<string> {
    let counter = 0;
    while (true) {
      const candidate = formatCollisionCandidate(this.destPath, counter);
      const candidateExt = toWindowsExtendedPath(candidate);
      let linked = false;
      try {
        await fs.promises.link(partExtPath, candidateExt);
        linked = true;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EEXIST') {
          counter += 1;
          continue;
        }
        if (code === 'EXDEV' || code === 'ENOTSUP' || code === 'EPERM') {
          return this.claimWithExclusivePlaceholder(partExtPath, counter);
        }
        throw err;
      }
      if (linked) {
        await fs.promises.unlink(partExtPath);
        return candidate;
      }
    }
  }

  private async claimWithExclusivePlaceholder(partExtPath: string, startCounter: number): Promise<string> {
    let counter = startCounter;
    while (true) {
      const candidate = formatCollisionCandidate(this.destPath, counter);
      const candidateExt = toWindowsExtendedPath(candidate);
      let handle: fs.promises.FileHandle;
      try {
        handle = await fs.promises.open(candidateExt, 'wx');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
          counter += 1;
          continue;
        }
        throw err;
      }
      await handle.close();
      try {
        await fs.promises.rename(partExtPath, candidateExt);
        return candidate;
      } catch (err) {
        await fs.promises.unlink(candidateExt).catch(() => {});
        throw err;
      }
    }
  }
}

/** Removes an empty `.mlandrop-tmp/<transferId>` directory (and `.mlandrop-tmp` if empty). */
export async function cleanupEmptyTransferDir(downloadDir: string, transferId: string): Promise<void> {
  const safeTransferId = validateSafeId(transferId, 'transferId');
  const tmpRoot = path.join(path.resolve(downloadDir), TMP_DIR_NAME);
  const transferDir = path.join(tmpRoot, safeTransferId);
  await removeDirIfEmpty(transferDir);
  await removeDirIfEmpty(tmpRoot);
}

/** Deletes all staged `.part` and `.part.meta` files for a transfer. */
export async function deleteTransferParts(downloadDir: string, transferId: string): Promise<void> {
  const safeTransferId = validateSafeId(transferId, 'transferId');
  const tmpRoot = path.join(path.resolve(downloadDir), TMP_DIR_NAME);
  const transferDir = path.join(tmpRoot, safeTransferId);
  await fs.promises.rm(toWindowsExtendedPath(transferDir), { recursive: true, force: true });
  await removeDirIfEmpty(tmpRoot);
}

async function getTransferLatestTimestamp(transferDir: string): Promise<number> {
  const extDir = toWindowsExtendedPath(transferDir);
  const entries = await fs.promises.readdir(extDir, { withFileTypes: true });
  const metaTimestamps = new Map<string, number>();
  const fileMtimes = new Map<string, number>();

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const entryPath = path.join(transferDir, entry.name);
    if (entry.name.endsWith('.part.meta')) {
      const meta = parsePartMeta(entryPath);
      if (meta) {
        const stem = entry.name.slice(0, -'.part.meta'.length);
        metaTimestamps.set(stem, meta.updated_at);
        continue;
      }
    }
    const stat = await fs.promises.stat(toWindowsExtendedPath(entryPath));
    fileMtimes.set(entry.name, stat.mtimeMs);
  }

  let latest = -Infinity;
  for (const ts of metaTimestamps.values()) {
    if (ts > latest) {
      latest = ts;
    }
  }
  for (const [name, mtime] of fileMtimes) {
    const stem = name.endsWith('.part') ? name.slice(0, -'.part'.length) : undefined;
    if (stem !== undefined && metaTimestamps.has(stem)) {
      continue;
    }
    if (mtime > latest) {
      latest = mtime;
    }
  }

  if (latest === -Infinity) {
    const dirStat = await fs.promises.stat(extDir);
    return dirStat.mtimeMs;
  }
  return latest;
}

/** Removes `.mlandrop-tmp/<transferId>` directories older than `maxAgeMs`. */
export async function cleanupExpiredParts(
  downloadDir: string,
  maxAgeMs: number = RESUME_TTL_MS,
  nowMs: number = Date.now(),
): Promise<number> {
  const tmpRoot = path.join(path.resolve(downloadDir), TMP_DIR_NAME);
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(toWindowsExtendedPath(tmpRoot), { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return 0;
    }
    throw err;
  }

  let cleaned = 0;
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const transferDir = path.join(tmpRoot, entry.name);
    const latestMs = await getTransferLatestTimestamp(transferDir);
    if (nowMs - latestMs > maxAgeMs) {
      await fs.promises.rm(toWindowsExtendedPath(transferDir), { recursive: true, force: true });
      cleaned += 1;
    }
  }

  await removeDirIfEmpty(tmpRoot);
  return cleaned;
}
