import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { toWindowsExtendedPath } from './files';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32Update(crc: number, chunk: Buffer): number {
  let c = crc >>> 0;
  for (let i = 0; i < chunk.length; i += 1) {
    c = CRC_TABLE[(c ^ chunk[i]) & 0xff] ^ (c >>> 8);
  }
  return c >>> 0;
}

const ALREADY_COMPRESSED_EXTS = new Set([
  '.zip', '.rar', '.7z', '.gz', '.bz2', '.xz', '.zst',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif',
  '.mp4', '.mkv', '.mov', '.webm', '.mp3', '.aac', '.ogg', '.flac', '.pdf',
]);

const MAX_ZIP32_SIZE = 0xfffffffe; // < 4 GiB non-ZIP64 ceiling
const MAX_ZIP_ENTRIES = 65_535;
const MAX_NAME_BYTES = 65_535;

export interface ZipInputEntry {
  absPath: string;
  archivePath: string;
}

interface CentralDirRecord {
  nameBuf: Buffer;
  method: number;
  crc: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
  dosTime: number;
  dosDate: number;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear()) - 1980;
  const dosDate =
    ((year & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  return { dosTime, dosDate };
}

function sanitizeArchivePath(raw: string): string | null {
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return null;
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return null;
    }
  }
  return segments.join('/');
}

async function writeFullBuffer(
  handle: fs.promises.FileHandle,
  buf: Buffer,
  position: number,
): Promise<number> {
  let written = 0;
  while (written < buf.length) {
    const res = await handle.write(buf, written, buf.length - written, position + written);
    written += res.bytesWritten;
  }
  return written;
}

async function streamEntryData(
  extPath: string,
  useStore: boolean,
  handle: fs.promises.FileHandle,
  startOffset: number,
): Promise<{ crc: number; compSize: number; uncompSize: number }> {
  let crc = 0xffffffff;
  let uncompSize = 0;
  let compSize = 0;
  let writePos = startOffset;

  const readStream = fs.createReadStream(extPath, { highWaterMark: 256 * 1024 });

  if (useStore) {
    for await (const rawChunk of readStream) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      uncompSize += chunk.length;
      compSize += chunk.length;
      if (uncompSize > MAX_ZIP32_SIZE || startOffset + compSize > MAX_ZIP32_SIZE) {
        readStream.destroy();
        throw new Error('Tổng dung lượng tệp vượt quá giới hạn ZIP chuẩn 4 GB.');
      }
      crc = crc32Update(crc, chunk);
      await writeFullBuffer(handle, chunk, writePos);
      writePos += chunk.length;
    }
    return { crc: (crc ^ 0xffffffff) >>> 0, compSize, uncompSize };
  }

  return new Promise((resolve, reject) => {
    const deflater = zlib.createDeflateRaw({ level: 1 });
    let settled = false;
    let writeChain = Promise.resolve();

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      readStream.destroy();
      deflater.destroy();
      reject(err);
    };

    readStream.on('data', (rawChunk: string | Buffer) => {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      uncompSize += chunk.length;
      if (uncompSize > MAX_ZIP32_SIZE) {
        fail(new Error('Tệp vượt quá giới hạn ZIP chuẩn 4 GB.'));
        return;
      }
      crc = crc32Update(crc, chunk);
      if (!deflater.write(chunk)) {
        readStream.pause();
      }
    });

    deflater.on('drain', () => {
      readStream.resume();
    });

    readStream.on('end', () => {
      deflater.end();
    });

    readStream.on('error', (err) => fail(err));
    deflater.on('error', (err) => fail(err));

    deflater.on('data', (compressedChunk: Buffer) => {
      deflater.pause();
      writeChain = writeChain
        .then(async () => {
          if (settled) return;
          compSize += compressedChunk.length;
          if (startOffset + compSize > MAX_ZIP32_SIZE) {
            throw new Error('Tổng dung lượng nén vượt quá giới hạn ZIP chuẩn 4 GB.');
          }
          await writeFullBuffer(handle, compressedChunk, writePos);
          writePos += compressedChunk.length;
          deflater.resume();
        })
        .catch((err) => fail(err instanceof Error ? err : new Error(String(err))));
    });

    deflater.on('end', () => {
      void writeChain.then(() => {
        if (settled) return;
        settled = true;
        resolve({ crc: (crc ^ 0xffffffff) >>> 0, compSize, uncompSize });
      });
    });
  });
}

/**
 * Pure-Node streaming ZIP archive writer (UTF-8 filenames via bit 11, Store for already-compressed
 * formats, async streaming Deflate level 1 for compressible files). Zero external dependencies.
 */
export async function createZipArchive(
  entries: ZipInputEntry[],
  outputZipPath: string,
): Promise<{ path: string; size: number; entryCount: number }> {
  const resolvedOut = path.resolve(outputZipPath);
  const outExt = toWindowsExtendedPath(resolvedOut);
  fs.mkdirSync(toWindowsExtendedPath(path.dirname(resolvedOut)), {
    recursive: true,
  });

  const handle = await fs.promises.open(outExt, 'w');
  const records: CentralDirRecord[] = [];
  let offset = 0;

  try {
    for (const entry of entries) {
      if (records.length >= MAX_ZIP_ENTRIES) {
        throw new Error(`Số tệp vượt quá giới hạn ZIP chuẩn (${MAX_ZIP_ENTRIES} tệp).`);
      }

      const normalizedName = sanitizeArchivePath(entry.archivePath);
      if (!normalizedName) continue;

      const nameBuf = Buffer.from(normalizedName, 'utf8');
      if (nameBuf.length > MAX_NAME_BYTES) {
        throw new Error('Đường dẫn tệp trong gói .zip quá dài.');
      }

      const extPath = toWindowsExtendedPath(path.resolve(entry.absPath));
      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(extPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      if (stat.size > MAX_ZIP32_SIZE) {
        throw new Error('Tệp vượt quá giới hạn ZIP chuẩn 4 GB. Hãy tắt tùy chọn gộp .zip.');
      }

      const ext = path.extname(normalizedName).toLowerCase();
      const useStore = stat.size < 128 || ALREADY_COMPRESSED_EXTS.has(ext);
      const method = useStore ? 0 : 8;
      const { dosTime, dosDate } = toDosTimeDate(new Date(stat.mtimeMs));

      const localHeaderOffset = offset;
      if (localHeaderOffset > MAX_ZIP32_SIZE) {
        throw new Error('Tổng dung lượng gói .zip vượt quá giới hạn 4 GB.');
      }

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
      localHeader.writeUInt16LE(20, 4); // Version needed 2.0
      localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      await writeFullBuffer(handle, localHeader, localHeaderOffset);
      await writeFullBuffer(handle, nameBuf, localHeaderOffset + 30);

      const dataStart = localHeaderOffset + 30 + nameBuf.length;
      const { crc, compSize, uncompSize } = await streamEntryData(
        extPath,
        useStore,
        handle,
        dataStart,
      );

      // Patch CRC32, compressed size, and uncompressed size back into the local header.
      const patch = Buffer.alloc(12);
      patch.writeUInt32LE(crc, 0);
      patch.writeUInt32LE(compSize, 4);
      patch.writeUInt32LE(uncompSize, 8);
      await writeFullBuffer(handle, patch, localHeaderOffset + 14);

      offset = dataStart + compSize;
      records.push({
        nameBuf,
        method,
        crc,
        compSize,
        uncompSize,
        localOffset: localHeaderOffset,
        dosTime,
        dosDate,
      });
    }

    const centralDirOffset = offset;
    if (centralDirOffset > MAX_ZIP32_SIZE) {
      throw new Error('Tổng dung lượng gói .zip vượt quá giới hạn 4 GB.');
    }

    let centralDirSize = 0;
    for (const rec of records) {
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0); // Central directory header signature
      cd.writeUInt16LE(20, 4); // Version made by
      cd.writeUInt16LE(20, 6); // Version needed
      cd.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
      cd.writeUInt16LE(rec.method, 10);
      cd.writeUInt16LE(rec.dosTime, 12);
      cd.writeUInt16LE(rec.dosDate, 14);
      cd.writeUInt32LE(rec.crc, 16);
      cd.writeUInt32LE(rec.compSize, 20);
      cd.writeUInt32LE(rec.uncompSize, 24);
      cd.writeUInt16LE(rec.nameBuf.length, 28);
      cd.writeUInt16LE(0, 30);
      cd.writeUInt16LE(0, 32);
      cd.writeUInt16LE(0, 34);
      cd.writeUInt16LE(0, 36);
      cd.writeUInt32LE(0, 38);
      cd.writeUInt32LE(rec.localOffset, 42);

      await writeFullBuffer(handle, cd, offset);
      offset += 46;
      await writeFullBuffer(handle, rec.nameBuf, offset);
      offset += rec.nameBuf.length;
      centralDirSize += 46 + rec.nameBuf.length;
    }

    if (centralDirSize > MAX_ZIP32_SIZE) {
      throw new Error('Central directory vượt quá giới hạn ZIP chuẩn.');
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(records.length, 8);
    eocd.writeUInt16LE(records.length, 10);
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(centralDirOffset, 16);
    eocd.writeUInt16LE(0, 20);

    await writeFullBuffer(handle, eocd, offset);
    offset += 22;

    return {
      path: resolvedOut,
      size: offset,
      entryCount: records.length,
    };
  } catch (err) {
    await handle.close().catch(() => undefined);
    await fs.promises.rm(outExt, { force: true }).catch(() => undefined);
    throw err;
  } finally {
    await handle.close().catch(() => undefined);
  }
}
