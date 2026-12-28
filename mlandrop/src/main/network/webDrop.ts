import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { WebDropSharedFile, WebDropStatus } from '../../shared/protocol';
import type { AppStore } from '../storage/db';
import {
  InsufficientDiskSpaceError,
  PathSanitizationError,
  checkDiskSpace,
  sanitizeRelativePath,
  toWindowsExtendedPath,
} from '../storage/files';

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_WEB_TEXT_BYTES = 1024 * 1024; // 1 MiB
const MAX_WEB_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const MAX_PIN_FAILURES = 6;
const PIN_LOCKOUT_MS = 60_000;

interface SharedFileInternal extends WebDropSharedFile {
  absPath: string;
}

interface PinFailureRecord {
  count: number;
  lockedUntil: number;
}

class WebHttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface WebDropOptions {
  ttlMs?: number;
  bindHost?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCollisionCandidate(destPath: string, counter: number): string {
  if (counter === 0) return destPath;
  const dir = path.dirname(destPath);
  const ext = path.extname(destPath);
  const stem = path.basename(destPath, ext);
  return path.join(dir, `${stem} (${counter})${ext}`);
}

async function claimUploadedFileAtomically(tempPath: string, desiredDest: string): Promise<string> {
  const tempExt = toWindowsExtendedPath(path.resolve(tempPath));
  for (let counter = 0; counter < 10_000; counter += 1) {
    const candidate = path.resolve(formatCollisionCandidate(desiredDest, counter));
    const candidateExt = toWindowsExtendedPath(candidate);
    try {
      await fs.promises.link(tempExt, candidateExt);
      await fs.promises.unlink(tempExt).catch(() => {});
      return candidate;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') {
        continue;
      }
      if (code === 'EXDEV' || code === 'ENOTSUP' || code === 'EPERM') {
        // Atomic placeholder fallback when hard links are unavailable.
        let handle: fs.promises.FileHandle | null = null;
        try {
          handle = await fs.promises.open(candidateExt, 'wx');
          await handle.close();
          handle = null;
          await fs.promises.rename(tempExt, candidateExt);
          return candidate;
        } catch (fallbackErr) {
          if (handle) {
            await handle.close().catch(() => {});
          }
          const fbCode = (fallbackErr as NodeJS.ErrnoException).code;
          if (fbCode === 'EEXIST') {
            continue;
          }
          await fs.promises.unlink(candidateExt).catch(() => {});
          throw fallbackErr;
        }
      }
      throw err;
    }
  }
  throw new Error('Too many filename collisions');
}

function buildWebDropHtml(token: string, deviceName: string): string {
  const safeName = escapeHtml(deviceName);
  const safeToken = encodeURIComponent(token);
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>mLANDrop Web — ${safeName}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0f172a;color:#f1f5f9;padding:18px}
.wrap{max-width:560px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
.card{background:#1e293b;border:1px solid rgba(148,163,184,.2);border-radius:14px;padding:16px}
h1{margin:0;font-size:20px}p{margin:6px 0 0;color:#94a3b8;font-size:13px}
input,textarea,button{width:100%;font:inherit;border-radius:10px;border:1px solid rgba(148,163,184,.3);padding:10px 12px;background:#0f172a;color:#f8fafc}
textarea{min-height:92px;resize:vertical}
button{background:linear-gradient(135deg,#3b82f6,#4f46e5);border:none;font-weight:700;cursor:pointer;margin-top:8px}
button:disabled{opacity:.5}
.msg{font-size:13px;margin-top:8px;color:#4ade80}.err{color:#f87171}
.file-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid rgba(148,163,184,.12)}
a.dl{color:#60a5fa;text-decoration:none;font-weight:600;white-space:nowrap}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>mLANDrop Web — ${safeName}</h1>
    <p>Kết nối tạm trong mạng LAN nội bộ. Nhập mã PIN 4 số hiển thị trên máy tính để gửi hoặc tải tệp.</p>
    <input id="pin" inputmode="numeric" maxlength="8" placeholder="Nhập mã PIN 4 số..." style="margin-top:10px"/>
    <button id="unlockBtn">Xác nhận PIN &amp; Tải danh sách tệp</button>
    <div id="pinMsg" class="msg"></div>
  </div>
  <div class="card">
    <strong>Gửi văn bản tới ${safeName}</strong>
    <textarea id="txt" placeholder="Nhập hoặc dán văn bản..." style="margin-top:8px"></textarea>
    <button id="sendTxtBtn">Gửi văn bản</button>
    <div id="txtMsg" class="msg"></div>
  </div>
  <div class="card">
    <strong>Gửi tệp tới ${safeName}</strong>
    <input id="fileInput" type="file" multiple style="margin-top:8px"/>
    <button id="sendFileBtn">Tải tệp lên máy tính</button>
    <div id="fileMsg" class="msg"></div>
  </div>
  <div class="card">
    <strong>Tệp đang chia sẻ từ ${safeName}</strong>
    <div id="sharedList" style="margin-top:8px;color:#94a3b8;font-size:13px">Nhập PIN để xem danh sách tệp chia sẻ.</div>
  </div>
</div>
<script>
const base='/w/${safeToken}';
const pinEl=document.getElementById('pin');
const setMsg=(id,text,isErr)=>{const el=document.getElementById(id);el.textContent=text;el.className=isErr?'msg err':'msg';};
async function loadFiles(){
  const pin=pinEl.value.trim();
  const r=await fetch(base+'/files',{headers:{'x-webdrop-pin':pin}});
  if(r.status===429){setMsg('pinMsg','Quá nhiều lần nhập sai PIN. Vui lòng thử lại sau 1 phút.',true);return;}
  if(!r.ok){setMsg('pinMsg','Mã PIN không đúng hoặc phiên đã hết hạn.',true);return;}
  const data=await r.json();
  setMsg('pinMsg','Đã kết nối thành công!',false);
  const box=document.getElementById('sharedList');
  box.textContent='';
  if(!data.files.length){box.textContent='Chưa có tệp nào được chia sẻ.';return;}
  for(const f of data.files){
    const row=document.createElement('div');
    row.className='file-row';
    const nameSpan=document.createElement('span');
    nameSpan.textContent=String(f.name||'');
    const link=document.createElement('a');
    link.className='dl';
    link.href=base+'/download/'+encodeURIComponent(String(f.id||''))+'?pin='+encodeURIComponent(pin);
    link.textContent='Tải xuống';
    row.appendChild(nameSpan);
    row.appendChild(link);
    box.appendChild(row);
  }
}
document.getElementById('unlockBtn').onclick=loadFiles;
document.getElementById('sendTxtBtn').onclick=async()=>{
  const text=document.getElementById('txt').value;
  if(!text.trim())return;
  const r=await fetch(base+'/text',{method:'POST',headers:{'content-type':'application/json','x-webdrop-pin':pinEl.value.trim()},body:JSON.stringify({text})});
  if(r.ok){document.getElementById('txt').value='';setMsg('txtMsg','Đã gửi văn bản thành công!',false);}
  else setMsg('txtMsg',r.status===429?'Quá nhiều lần sai PIN.':'Gửi thất bại (kiểm tra lại mã PIN).',true);
};
document.getElementById('sendFileBtn').onclick=async()=>{
  const files=document.getElementById('fileInput').files;
  if(!files||!files.length)return;
  for(const f of files){
    setMsg('fileMsg','Đang gửi '+f.name+'...',false);
    const r=await fetch(base+'/upload?name='+encodeURIComponent(f.name),{method:'POST',headers:{'x-webdrop-pin':pinEl.value.trim()},body:f});
    if(!r.ok){setMsg('fileMsg','Lỗi gửi '+f.name+' (kiểm tra PIN/dung lượng).',true);return;}
  }
  document.getElementById('fileInput').value='';
  setMsg('fileMsg','Đã gửi xong '+files.length+' tệp!',false);
};
</script>
</body>
</html>`;
}

/**
 * Ephemeral LAN-only Quick Web Drop HTTP server so phones or PCs without mLANDrop
 * installed can scan a QR code and exchange text/files for up to 15 minutes.
 */
export class WebDropServer extends EventEmitter {
  private readonly store: AppStore;
  private readonly ttlMs: number;
  private readonly explicitBindHost?: string;
  private server: http.Server | null = null;
  private expiryTimer: NodeJS.Timeout | null = null;
  private token = '';
  private pin = '';
  private url: string | undefined;
  private expiresAt: number | undefined;
  private receivedCount = 0;
  private sharedFiles = new Map<string, SharedFileInternal>();
  private pinFailures = new Map<string, PinFailureRecord>();

  constructor(store: AppStore, options: WebDropOptions = {}) {
    super();
    this.store = store;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.explicitBindHost = options.bindHost;
  }

  getStatus(): WebDropStatus {
    return {
      active: this.server !== null,
      url: this.url,
      pin: this.server ? this.pin : undefined,
      expires_at: this.expiresAt,
      received_count: this.receivedCount,
      shared_files: Array.from(this.sharedFiles.values()).map(({ id, name, size }) => ({
        id,
        name,
        size,
      })),
    };
  }

  async start(advertisedIp: string, initialSharedPaths: string[] = []): Promise<WebDropStatus> {
    if (this.server) {
      if (initialSharedPaths.length > 0) {
        this.addSharedFiles(initialSharedPaths);
      }
      return this.getStatus();
    }

    this.token = crypto.randomBytes(12).toString('hex');
    this.pin = String(crypto.randomInt(1000, 10000));
    this.receivedCount = 0;
    this.sharedFiles.clear();
    this.pinFailures.clear();
    if (initialSharedPaths.length > 0) {
      this.addSharedFiles(initialSharedPaths, false);
    }

    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    const listenHost = this.explicitBindHost ?? advertisedIp;
    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, listenHost, () => {
        srv.removeListener('error', reject);
        resolve();
      });
    });

    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    this.server = srv;
    this.url = `http://${advertisedIp}:${port}/w/${this.token}`;
    this.expiresAt = Date.now() + this.ttlMs;

    this.expiryTimer = setTimeout(() => {
      void this.stop();
    }, this.ttlMs);
    this.expiryTimer.unref?.();

    const status = this.getStatus();
    this.emit('updated', status);
    return status;
  }

  addSharedFiles(filePaths: string[], emitUpdate = true): WebDropStatus {
    for (const rawPath of filePaths) {
      const absPath = path.resolve(rawPath);
      try {
        const stat = fs.statSync(toWindowsExtendedPath(absPath));
        if (!stat.isFile()) {
          continue;
        }
        const already = Array.from(this.sharedFiles.values()).find(
          (f) => f.absPath === absPath,
        );
        if (already) {
          continue;
        }
        const id = crypto.randomBytes(8).toString('hex');
        this.sharedFiles.set(id, {
          id,
          name: path.basename(absPath),
          size: stat.size,
          absPath,
        });
      } catch {
        // Ignore unreadable/non-existent paths.
      }
    }
    const status = this.getStatus();
    if (emitUpdate) {
      this.emit('updated', status);
    }
    return status;
  }

  async stop(): Promise<WebDropStatus> {
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    const srv = this.server;
    this.server = null;
    this.url = undefined;
    this.expiresAt = undefined;
    this.token = '';
    this.pin = '';
    this.sharedFiles.clear();
    this.pinFailures.clear();

    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
        srv.closeIdleConnections?.();
        srv.closeAllConnections?.();
      });
    }
    const status = this.getStatus();
    this.emit('updated', status);
    return status;
  }

  private verifyPinOrThrow(
    req: http.IncomingMessage,
    urlObj: URL,
    allowQueryPin: boolean,
  ): void {
    const clientIp = req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const record = this.pinFailures.get(clientIp);
    if (record && record.lockedUntil > now) {
      throw new WebHttpError(429, 'pin_locked');
    }

    const headerPin = req.headers['x-webdrop-pin'];
    const raw =
      typeof headerPin === 'string'
        ? headerPin.trim()
        : allowQueryPin
          ? (urlObj.searchParams.get('pin') ?? '').trim()
          : '';

    const a = Buffer.from(raw, 'utf8');
    const b = Buffer.from(this.pin, 'utf8');
    const ok = a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!ok) {
      const nextCount = (record && record.lockedUntil <= now ? 0 : (record?.count ?? 0)) + 1;
      const lockedUntil = nextCount >= MAX_PIN_FAILURES ? now + PIN_LOCKOUT_MS : 0;
      this.pinFailures.set(clientIp, { count: nextCount, lockedUntil });
      throw new WebHttpError(lockedUntil > 0 ? 429 : 401, lockedUntil > 0 ? 'pin_locked' : 'invalid_pin');
    }

    this.pinFailures.delete(clientIp);
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');

      let urlObj: URL;
      try {
        urlObj = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        throw new WebHttpError(400, 'invalid_url');
      }

      const prefix = `/w/${this.token}`;
      if (urlObj.pathname !== prefix && !urlObj.pathname.startsWith(`${prefix}/`)) {
        throw new WebHttpError(404, 'not_found');
      }

      const subPath = urlObj.pathname.slice(prefix.length) || '/';

      if (req.method === 'GET' && (subPath === '/' || subPath === '')) {
        const html = buildWebDropHtml(this.token, this.store.getSettings().displayName);
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy':
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'",
        });
        res.end(html);
        return;
      }

      const isDownloadRoute = req.method === 'GET' && subPath.startsWith('/download/');
      this.verifyPinOrThrow(req, urlObj, isDownloadRoute);

      if (req.method === 'GET' && subPath === '/files') {
        const files = Array.from(this.sharedFiles.values()).map(({ id, name, size }) => ({
          id,
          name,
          size,
        }));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ files }));
        return;
      }

      if (isDownloadRoute) {
        let fileId: string;
        try {
          fileId = decodeURIComponent(subPath.slice('/download/'.length));
        } catch {
          throw new WebHttpError(400, 'invalid_file_id');
        }
        const file = this.sharedFiles.get(fileId);
        if (!file) {
          throw new WebHttpError(404, 'file_not_found');
        }
        const extPath = toWindowsExtendedPath(file.absPath);
        let stat: fs.Stats;
        try {
          stat = fs.statSync(extPath);
        } catch {
          throw new WebHttpError(404, 'file_not_found');
        }
        if (!stat.isFile()) {
          throw new WebHttpError(404, 'file_not_found');
        }

        const safeDisposition = encodeURIComponent(file.name);
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': String(stat.size),
          'content-disposition': `attachment; filename*=UTF-8''${safeDisposition}`,
        });
        const stream = fs.createReadStream(extPath);
        stream.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(500);
          }
          res.destroy();
        });
        res.on('close', () => {
          if (!stream.destroyed) {
            stream.destroy();
          }
        });
        stream.pipe(res);
        return;
      }

      if (req.method === 'POST' && subPath === '/text') {
        const body = await this.readBufferedBody(req, MAX_WEB_TEXT_BYTES);
        let parsed: unknown;
        try {
          parsed = JSON.parse(body.toString('utf8'));
        } catch {
          throw new WebHttpError(400, 'invalid_json');
        }
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          typeof (parsed as { text?: unknown }).text !== 'string' ||
          (parsed as { text: string }).text.length === 0
        ) {
          throw new WebHttpError(400, 'invalid_text');
        }
        const text = (parsed as { text: string }).text;
        const transferId = `web-${crypto.randomUUID()}`;
        this.receivedCount += 1;
        this.store.addHistory({
          id: crypto.randomUUID(),
          transfer_id: transferId,
          direction: 'received',
          peer_device_id: 'web-client',
          peer_name: 'Trình duyệt Web (LAN)',
          kind: 'text',
          summary: text.slice(0, 120),
          text_content: text,
          total_size: Buffer.byteLength(text, 'utf8'),
          status: 'completed',
          created_at: Date.now(),
        });
        this.emit('received', { kind: 'text', transferId, text });
        this.emit('updated', this.getStatus());
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }

      if (req.method === 'POST' && subPath === '/upload') {
        const rawName = urlObj.searchParams.get('name') ?? 'web-upload.bin';
        let safeRel: string;
        try {
          safeRel = sanitizeRelativePath(path.basename(rawName));
        } catch (err) {
          if (err instanceof PathSanitizationError) {
            throw new WebHttpError(400, 'invalid_filename');
          }
          throw err;
        }

        const downloadDir = path.resolve(this.store.getSettings().downloadDir);
        const stageDir = path.join(downloadDir, '.mlandrop-tmp', 'webdrop');
        fs.mkdirSync(toWindowsExtendedPath(stageDir), { recursive: true });

        const contentLen = Number(req.headers['content-length'] ?? 0);
        if (Number.isFinite(contentLen) && contentLen > MAX_WEB_UPLOAD_BYTES) {
          throw new WebHttpError(413, 'file_too_large');
        }
        try {
          await checkDiskSpace(downloadDir, Math.max(0, Number.isFinite(contentLen) ? contentLen : 0));
        } catch (err) {
          if (err instanceof InsufficientDiskSpaceError) {
            throw new WebHttpError(507, 'insufficient_disk_space');
          }
          throw err;
        }

        const tempPath = path.join(stageDir, `${crypto.randomBytes(8).toString('hex')}.part`);
        const tempExt = toWindowsExtendedPath(tempPath);
        let written = 0;

        await new Promise<void>((resolve, reject) => {
          const out = fs.createWriteStream(tempExt);
          let settled = false;
          const fail = (err: Error) => {
            if (settled) return;
            settled = true;
            req.unpipe(out);
            out.destroy();
            out.once('close', () => {
              fs.rmSync(tempExt, { force: true });
              reject(err);
            });
            if (out.closed) {
              fs.rmSync(tempExt, { force: true });
              reject(err);
            }
          };

          req.on('data', (chunk: Buffer) => {
            written += chunk.length;
            if (written > MAX_WEB_UPLOAD_BYTES) {
              fail(new WebHttpError(413, 'file_too_large'));
            }
          });
          req.on('aborted', () => fail(new WebHttpError(499, 'client_aborted')));
          req.on('error', (err) => fail(err));
          out.on('error', (err) => fail(err));
          out.on('finish', () => {
            if (settled) return;
            if (!req.complete) {
              fail(new WebHttpError(499, 'incomplete_upload'));
              return;
            }
            settled = true;
            resolve();
          });
          req.pipe(out);
        });

        const destPath = await claimUploadedFileAtomically(tempPath, path.join(downloadDir, safeRel));
        const transferId = `web-${crypto.randomUUID()}`;
        this.receivedCount += 1;
        this.store.addHistory({
          id: crypto.randomUUID(),
          transfer_id: transferId,
          direction: 'received',
          peer_device_id: 'web-client',
          peer_name: 'Trình duyệt Web (LAN)',
          kind: 'files',
          summary: path.basename(destPath),
          saved_paths: [destPath],
          total_size: written,
          status: 'completed',
          created_at: Date.now(),
        });
        this.emit('received', { kind: 'files', transferId, savedPaths: [destPath] });
        this.emit('updated', this.getStatus());
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', saved: path.basename(destPath) }));
        return;
      }

      throw new WebHttpError(404, 'not_found');
    } catch (err) {
      if (!res.headersSent) {
        const statusCode = err instanceof WebHttpError ? err.statusCode : 500;
        const errorCode = err instanceof WebHttpError ? err.message : 'webdrop_error';
        res.writeHead(statusCode, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: errorCode }));
      } else {
        res.end();
      }
    }
  }

  private readBufferedBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > limit) {
          req.destroy();
          reject(new WebHttpError(413, 'payload_too_large'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
}
