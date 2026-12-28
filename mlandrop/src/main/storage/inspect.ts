import fs from 'node:fs';
import path from 'node:path';
import type {
  FileCategory,
  InspectedPathItem,
  InspectPathsResult,
} from '../../shared/protocol';
import { toWindowsExtendedPath } from './files';

const MAX_THUMBNAIL_BYTES = 1_500_000; // 1.5 MB cap per image preview
const MAX_THUMBNAIL_COUNT = 12;
const MAX_THUMBNAIL_TOTAL_BYTES = 6_000_000; // 6 MB aggregate IPC budget
const MAX_WALK_FILES = 20_000;

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function classifyFileCategory(ext: string, isDirectory: boolean): FileCategory {
  if (isDirectory) return 'folder';
  const e = ext.toLowerCase();
  if (e in IMAGE_MIME || e === '.bmp' || e === '.svg' || e === '.ico') return 'image';
  if (e === '.pdf') return 'pdf';
  if (['.xls', '.xlsx', '.csv', '.ods'].includes(e)) return 'sheet';
  if (['.doc', '.docx', '.odt', '.rtf', '.txt', '.md'].includes(e)) return 'doc';
  if (['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'].includes(e)) return 'archive';
  if (['.mp4', '.mkv', '.mov', '.avi', '.webm', '.wmv'].includes(e)) return 'video';
  if (['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a'].includes(e)) return 'audio';
  if (
    ['.ts', '.tsx', '.js', '.jsx', '.json', '.py', '.rs', '.go', '.java', '.c', '.cpp', '.cs', '.html', '.css', '.yml', '.yaml', '.sql', '.sh', '.ps1'].includes(e)
  ) {
    return 'code';
  }
  return 'file';
}

async function measureDirectory(
  dirPath: string,
  budget: { remaining: number },
): Promise<{ fileCount: number; totalSize: number }> {
  let fileCount = 0;
  let totalSize = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(toWindowsExtendedPath(dirPath), {
      withFileTypes: true,
    });
  } catch {
    return { fileCount: 0, totalSize: 0 };
  }
  for (const entry of entries) {
    if (budget.remaining <= 0) break;
    if (entry.isSymbolicLink()) continue;
    const childPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = await measureDirectory(childPath, budget);
      fileCount += sub.fileCount;
      totalSize += sub.totalSize;
    } else if (entry.isFile()) {
      budget.remaining -= 1;
      fileCount += 1;
      try {
        const st = await fs.promises.stat(toWindowsExtendedPath(childPath));
        totalSize += st.size;
      } catch {
        // Ignore transient stat error.
      }
    }
  }
  return { fileCount, totalSize };
}

/**
 * Inspects selected file and folder paths before sending, returning exact file counts,
 * byte totals, format categories, and inline thumbnails for small local images.
 */
export async function inspectPaths(inputPaths: string[]): Promise<InspectPathsResult> {
  const items: InspectedPathItem[] = [];
  let totalFiles = 0;
  let totalSize = 0;
  const budget = { remaining: MAX_WALK_FILES };
  let thumbCount = 0;
  let thumbTotalBytes = 0;

  for (const rawPath of inputPaths) {
    const absPath = path.resolve(rawPath);
    const extPath = toWindowsExtendedPath(absPath);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(extPath);
      if (stat.isSymbolicLink()) {
        continue;
      }
    } catch {
      continue;
    }

    const name = path.basename(absPath) || absPath;
    if (stat.isDirectory()) {
      const measured = await measureDirectory(absPath, budget);
      totalFiles += measured.fileCount;
      totalSize += measured.totalSize;
      items.push({
        path: absPath,
        name,
        isDirectory: true,
        fileCount: measured.fileCount,
        totalSize: measured.totalSize,
        ext: '',
        category: 'folder',
      });
    } else if (stat.isFile()) {
      const ext = path.extname(name).toLowerCase();
      const category = classifyFileCategory(ext, false);
      let thumbnailDataUrl: string | undefined;
      if (
        ext in IMAGE_MIME &&
        stat.size > 0 &&
        stat.size <= MAX_THUMBNAIL_BYTES &&
        thumbCount < MAX_THUMBNAIL_COUNT &&
        thumbTotalBytes + stat.size <= MAX_THUMBNAIL_TOTAL_BYTES
      ) {
        try {
          const buf = await fs.promises.readFile(extPath);
          thumbnailDataUrl = `data:${IMAGE_MIME[ext]};base64,${buf.toString('base64')}`;
          thumbCount += 1;
          thumbTotalBytes += stat.size;
        } catch {
          // Ignore thumbnail read failures.
        }
      }
      totalFiles += 1;
      totalSize += stat.size;
      items.push({
        path: absPath,
        name,
        isDirectory: false,
        fileCount: 1,
        totalSize: stat.size,
        ext,
        category,
        thumbnailDataUrl,
      });
    }
  }

  return { items, totalFiles, totalSize };
}
