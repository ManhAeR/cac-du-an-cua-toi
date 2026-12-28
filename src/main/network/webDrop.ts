import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { WebDropSharedFile, WebDropStatus } from '../../shared/protocol';
import type { AppStore } from '../storage/db';
import {
  checkDiskSpace,
  resolveCollisionPath,
  sanitizeRelativePath,
  toWindowsExtendedPath,
} from '../storage/files';

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_WEB_TEXT_BYTES = 1024 * 1024; // 1 MiB
const MAX_WEB_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB

interface SharedFileInternal extends WebDropSharedFile {
  absPath: string;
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
    .replace(/"/g, '&quot;');
}

function buildWebDropHtml(token: string, deviceName: string): string {
  const safeName = escapeHtml(deviceName);
  const safeToken = encodeURIComponent(token);
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>LanDrop Web — ${safeName}</title>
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
    <h1>LanDrop Web — ${safeName}</h1>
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
  const r=await fetch(base+'/files',{headers:{'x-webdrop-pin':pinEl.value.trim()}});
  if(!r.ok){setMsg('pinMsg','Mã PIN không đúng hoặc phiên đã hết hạn.',true);return;}
  const data=await r.json();
  setMsg('pinMsg','Đã kết nối thành công!',false);
  const box=document.getElementById('sharedList');
  if(!data.files.length){box.textContent='Chưa có tệp nào được chia sẻ.';return;}
  box.innerHTML=data.files.map(f=>'<div class="file-row"><span>'+f.name+'</span><a class="dl" href="'+base+'/download/'+encodeURIComponent(f.id)+'?pin='+encodeURIComponent(pinEl.value.trim())+'">Tải xuống</a></div>').join('');
}
document.getElementById('unlockBtn').onclick=loadFiles;
document.getElementById('sendTxtBtn').onclick=async()=>{
  const text=document.getElementById('txt').value;
  if(!text.trim())return;
  const r=await fetch(base+'/text',{method:'POST',headers:{'content-type':'application/json','x-webdrop-pin':pinEl.value.trim()},body:JSON.stringify({text})});
  if(r.ok){document.getElementById('txt').value='';setMsg('txtMsg','Đã gửi văn bản thành công!',false);}
  else setMsg('txtMsg','Gửi thất bại (kiểm tra lại mã PIN).',true);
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
 * Ephemeral LAN-only Quick Web Drop HTTP server so phones or PCs without LanDrop
 * installed can scan a QR code and exchange text/files for up to 15 minutes.
 */
export class WebDropServer extends EventEmitter {
  private readonly store: AppStore;
  private readonly ttlMs: number;
  private readonly bindHost: string;
  private server: http.Server | null = null;
  private expiryTimer: NodeJS.Timeout | null = null;
  private token = '';
  private pin = '';
  private url: string | undefined;
  private expiresAt: number | undefined;
  private receivedCount = 0;
  private sharedFiles = new Map<string, SharedFileInternal>();

  constructor(store: AppStore, options: WebDropOptions = {}) {
    super();
    this.store = store;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.bindHost = options.bindHost ?? '0.0.0.0';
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
    if (initialSharedPaths.length > 0) {
      this.addSharedFiles(initialSharedPaths, false);
    }

    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, this.bindHost, () => {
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

    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    const status = this.getStatus();
    this.emit('updated', status);
    return status;
  }

  private checkPin(req: http.IncomingMessage, urlObj: URL): boolean {
    const headerPin = req.headers['x-webdrop-pin'];
    const raw =
      typeof headerPin === 'string' ? headerPin.trim() : (urlObj.searchParams.get('pin') ?? '').trim();
    if (!raw || raw.length !== this.pin.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(raw, 'utf8'), Buffer.from(this.pin, 'utf8'));
  }

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    try {
      const urlObj = new URL(req.url ?? '/', 'http://localhost');
      const prefix = `/w/${this.token}`;
      if (!urlObj.pathname.startsWith(prefix)) {
        res.writeHead(404).end('Not found');
        return;
      }

      const subPath = urlObj.pathname.slice(prefix.length) || '/';

      if (req.method === 'GET' && (subPath === '/' || subPath === '')) {
        const html = buildWebDropHtml(this.token, this.store.getSettings().displayName);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (!this.checkPin(req, urlObj)) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_pin' }));
        return;
      }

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

      if (req.method === 'GET' && subPath.startsWith('/download/')) {
        const fileId = decodeURIComponent(subPath.slice('/download/'.length));
        const file = this.sharedFiles.get(fileId);
        if (!file || !fs.existsSync(toWindowsExtendedPath(file.absPath))) {
          res.writeHead(404).end('File not found');
          return;
        }
        const safeDisposition = encodeURIComponent(file.name);
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': String(file.size),
          'content-disposition': `attachment; filename*=UTF-8''${safeDisposition}`,
        });
        fs.createReadStream(toWindowsExtendedPath(file.absPath)).pipe(res);
        return;
      }

      if (req.method === 'POST' && subPath === '/text') {
        const body = await this.readBufferedBody(req, MAX_WEB_TEXT_BYTES);
        const parsed = JSON.parse(body.toString('utf8')) as { text?: unknown };
        if (typeof parsed.text !== 'string' || parsed.text.length === 0) {
          res.writeHead(400).end('Invalid text');
          return;
        }
        const transferId = `web-${crypto.randomUUID()}`;
        this.receivedCount += 1;
        this.store.addHistory({
          id: crypto.randomUUID(),
          transfer_id: transferId,
          direction: 'received',
          peer_device_id: 'web-client',
          peer_name: 'Trình duyệt Web (LAN)',
          kind: 'text',
          summary: parsed.text.slice(0, 120),
          text_content: parsed.text,
          total_size: Buffer.byteLength(parsed.text, 'utf8'),
          status: 'completed',
          created_at: Date.now(),
        });
        this.emit('received', { kind: 'text', transferId, text: parsed.text });
        this.emit('updated', this.getStatus());
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }

      if (req.method === 'POST' && subPath === '/upload') {
        const rawName = urlObj.searchParams.get('name') ?? 'web-upload.bin';
        const safeRel = sanitizeRelativePath(path.basename(rawName));
        const downloadDir = this.store.getSettings().downloadDir;
        fs.mkdirSync(toWindowsExtendedPath(path.resolve(downloadDir)), { recursive: true });
        const contentLen = Number(req.headers['content-length'] ?? 0);
        if (Number.isFinite(contentLen) && contentLen > 0) {
          if (contentLen > MAX_WEB_UPLOAD_BYTES) {
            res.writeHead(413).end('File too large');
            return;
          }
          await checkDiskSpace(downloadDir, contentLen);
        }

        const destPath = resolveCollisionPath(path.join(downloadDir, safeRel));
        const tempPath = `${destPath}.webtmp.${crypto.randomBytes(4).toString('hex')}`;
        let written = 0;

        await new Promise<void>((resolve, reject) => {
          const out = fs.createWriteStream(toWindowsExtendedPath(path.resolve(tempPath)));
          req.on('data', (chunk: Buffer) => {
            written += chunk.length;
            if (written > MAX_WEB_UPLOAD_BYTES) {
              req.destroy(new Error('Upload too large'));
            }
          });
          req.on('error', reject);
          out.on('error', reject);
          out.on('finish', resolve);
          req.pipe(out);
        }).catch((err) => {
          fs.rmSync(toWindowsExtendedPath(path.resolve(tempPath)), { force: true });
          throw err;
        });

        fs.renameSync(
          toWindowsExtendedPath(path.resolve(tempPath)),
          toWindowsExtendedPath(path.resolve(destPath)),
        );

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

      res.writeHead(404).end('Not found');
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
      }
      res.end(JSON.stringify({ error: 'webdrop_error' }));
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
          reject(new Error('Payload too large'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
}
