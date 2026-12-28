# LanDrop Implementation Plan (Electron + TypeScript + React)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build LanDrop, a peer-to-peer Windows desktop application for zero-config text and large file/folder transfer over a local area network (LAN).

**Architecture:** Electron desktop application with a TypeScript Node.js core engine (UDP multicast/broadcast peer discovery via `node:dgram`, HTTPS/TLS 1.3 transfer server & client via `node:https`/`node:tls` with Ed25519 app-layer authentication via `node:crypto`, 4 MB block-hashed streaming with resume, and atomic JSON local storage) paired with a React + TypeScript UI and Windows System Tray integration. Zero native C++ addons required.

**Tech Stack:** Electron, TypeScript, Node.js built-ins (`node:crypto`, `node:tls`, `node:https`, `node:dgram`, `node:fs`, `node:os`), `selfsigned` (pure-JS X.509 self-signed cert generation), React + Vite, Vitest + React Testing Library, `electron-builder` (NSIS installer + non-UAC portable `.exe`).

**Spec:** `C:\Users\manhn\.gemini\antigravity\brain\e3b2c950-4f82-440a-b43d-62775b1d8927\lan-transfer-design.md` (copied to `docs/superpowers/specs/2026-12-28-lan-transfer-design.md` in Task 1; plan copied to `docs/superpowers/plans/2026-12-28-lan-transfer.md`).

**Project Directory:** `C:\Users\manhn\.gemini\antigravity\scratch\landrop` (git repo initialized on feature branch `feat/landrop-v1`).

## Global Constraints

- Target OS (v1): Windows 10 / Windows 11 (x64); maintain cross-platform core abstractions for future macOS/Linux builds.
- Zero native C++ addons: all core modules must run cleanly on Node.js + Electron without MSVC Build Tools.
- Offline-only LAN operation: zero internet, cloud account, or central relay dependencies.
- Transport security: Mandatory TLS 1.3 (`minVersion: 'TLSv1.3'`, `maxVersion: 'TLSv1.3'`) for all HTTP traffic; NO transport-layer mTLS (`requestCert: false`, preserving browser/Web compatibility for v2); authenticate desktop senders via Ed25519 signatures bound to receiver nonce (60s TTL, single-use) and receiver TLS certificate SHA-256 fingerprint.
- Wire constants: `PROTOCOL_VERSION = 1`, `DEFAULT_PORT = 53317`, `MULTICAST_ADDR = "224.0.0.167"`, `CHUNK_SIZE_BYTES = 4_194_304` (4 MiB), `MAX_TEXT_BYTES = 10_485_760` (10 MiB; larger text auto-converts to `.txt` file), `DISCOVERY_INTERVAL_MS = 3_000`, `PEER_TIMEOUT_MS = 10_000`, `RESUME_TTL_MS = 86_400_000` (24h), `NONCE_TTL_MS = 60_000`, `RECONNECT_WINDOW_MS = 30_000`.
- Filesystem safety: Never overwrite existing destination files silently (auto-rename `name (1).ext`); full UTF-8/Vietnamese filename support; Windows extended path prefix `\\?\` when >240 chars; strict path sanitization rejecting traversal (`..`), absolute/UNC/drive paths, Windows invalid chars, and Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`).
- Firewall & privileges: NSIS installer opens inbound rules for `Private` and `Domain` profiles only (never `Public`); portable `.exe` runs strictly without UAC elevation (`requestedExecutionLevel: asInvoker`).
- Defaults: Working name `LanDrop`, default receive directory `Downloads\LanDrop`, default global clipboard hotkey `CommandOrControl+Shift+L` (configurable/disableable), `closeToTray: true`.

## Review Focus

- **Trusted peer key substitution (MITM / `device_id` spoofing):** A LAN host presents a known trusted `device_id` with a different Ed25519 public key → receiver must hard-block with `KeyMismatch` and raise a red security alert, never auto-accept (pinned in Task 3 & Task 6).
- **Windows filesystem edge cases:** Incoming paths containing Vietnamese UTF-8, length >260 chars, reserved names (`CON.txt`, `NUL`), traversal (`../`), or collisions with existing files → dangerous paths rejected before bytes are written, long paths handled via `\\?\`, collisions auto-rename to `name (1).ext` (pinned in Task 4).
- **Multi-NIC Windows hosts:** PC has Ethernet + WSL/Hyper-V/Docker/VPN virtual adapters → discovery automatically binds physical LAN adapters and excludes virtual interfaces unless manually selected (pinned in Task 5).
- **Source file modified before resume:** A multi-chunk transfer drops mid-way and the source file changes before Resume → client detects `(size, mtime)` mismatch and restarts cleanly from chunk 0 instead of assembling a corrupted file (pinned in Task 7).
- **Parallel multi-PC send with slow or PIN-gated target:** User sends simultaneously to 2 PCs where PC 1 requires a PIN (or stalls) and PC 2 does not → PC 2 completes independently at full speed without head-of-line blocking (pinned in Task 7 & Task 9).

---

## File Map

```text
landrop/
├── docs/superpowers/
│   ├── specs/2026-12-28-lan-transfer-design.md
│   └── plans/2026-12-28-lan-transfer.md
├── build/
│   └── installer.nsh                   # NSIS Private + Domain inbound firewall hook
├── scripts/
│   └── build-portable.ps1              # Portable non-UAC .exe packaging
├── package.json
├── tsconfig.json / tsconfig.main.json
├── vite.config.ts
├── vitest.config.ts
├── electron-builder.yml
└── src/
    ├── shared/
    │   └── protocol.ts                 # Wire DTOs, constants & IPC types (Task 1)
    ├── main/
    │   ├── index.ts                    # Electron app bootstrap & lifecycle (Task 8)
    │   ├── preload.ts                  # Typed contextBridge API (Task 8)
    │   ├── ipc.ts                      # IPC handlers & event bridge (Task 8)
    │   ├── tray.ts                     # System Tray menu, close-to-tray, hotkey, toasts (Task 8)
    │   ├── security/
    │   │   ├── identity.ts             # Ed25519 + self-signed TLS cert + data dir (Task 2)
    │   │   ├── auth.ts                 # Signing, 6-digit code, PIN HMAC, NonceStore (Task 2)
    │   │   └── tls.ts                  # TLS 1.3 server/client options + peer fingerprint (Task 2)
    │   ├── storage/
    │   │   ├── db.ts                   # Atomic JSON stores: settings, trusted, history, sessions (Task 3)
    │   │   └── files.ts                # Path sanitizer, collision rename, 4 MB ChunkPartWriter (Task 4)
    │   └── network/
    │       ├── discovery.ts            # UDP multicast/broadcast, NIC filter, manual probe (Task 5)
    │       ├── server.ts               # HTTPS TLS 1.3 receiver & 4-step auth pipeline (Task 6)
    │       ├── client.ts               # Streaming sender, resume & parallel multi-peer (Task 7)
    │       └── firewall.ts             # Non-admin port/firewall diagnostics (Task 8)
    └── renderer/                       # React + TypeScript UI (Task 9)
        ├── index.html
        ├── main.tsx
        ├── App.tsx
        ├── styles.css
        ├── lib/ipc.ts                  # Typed wrapper over window.landrop API
        ├── store/appStore.ts           # React state/context for peers, transfers, modals, settings
        └── components/
            ├── AppShell.tsx
            ├── SendView.tsx
            ├── TransferBar.tsx
            ├── IncomingModal.tsx
            ├── HistoryView.tsx
            ├── TrustedPeersView.tsx
            └── SettingsView.tsx
```

---

### Task 1: Project Scaffold, Dependencies & Shared Protocol Types

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.main.json`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`
- Create: `src/shared/protocol.ts`
- Test: `src/shared/__tests__/protocol.test.ts`
- Copy: design spec to `docs/superpowers/specs/2026-12-28-lan-transfer-design.md`, plan to `docs/superpowers/plans/2026-12-28-lan-transfer.md`

**Interfaces:**
- Consumes: none
- Produces (`src/shared/protocol.ts`):
  - Constants: `PROTOCOL_VERSION = 1`, `DEFAULT_PORT = 53317`, `MULTICAST_ADDR = '224.0.0.167'`, `CHUNK_SIZE_BYTES = 4_194_304`, `MAX_TEXT_BYTES = 10_485_760`, `DISCOVERY_INTERVAL_MS = 3_000`, `PEER_TIMEOUT_MS = 10_000`, `RESUME_TTL_MS = 86_400_000`, `NONCE_TTL_MS = 60_000`, `RECONNECT_WINDOW_MS = 30_000`, `TEXT_PREVIEW_LEN = 200`
  - Types/Interfaces: `ReceiveMode = 'ask_always' | 'auto_accept_trusted' | 'trusted_only' | 'disabled'`, `TransferKind = 'text' | 'files'`, `DeviceInfo`, `DiscoveryBeacon`, `AuthChallengeResponse`, `SignedAuthHeaders`, `TextTransferRequest`, `FileManifestItem`, `PrepareRequest`, `PrepareResponse`, `CancelRequest`, `PeerRecord`, `AppSettings`, `TrustedPeer`, `HistoryEntry`, `InterruptedSession`, `IncomingPrompt`, `PromptDecision`, `FirewallStatus`

- [ ] **Step 1: Initialize project directory, git repo on branch `feat/landrop-v1`, install npm dependencies, and copy spec/plan docs**
  Run `npm.cmd install` for `react`, `react-dom`, `selfsigned` and devDependencies `electron`, `electron-builder`, `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `@types/node`, `@types/react`, `@types/react-dom`. Note: on Windows use `npm.cmd` (avoid PowerShell `npm.ps1` execution policy error).

- [ ] **Step 2: Write failing unit tests in `src/shared/__tests__/protocol.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import {
  PROTOCOL_VERSION,
  DEFAULT_PORT,
  MULTICAST_ADDR,
  CHUNK_SIZE_BYTES,
  MAX_TEXT_BYTES,
  RESUME_TTL_MS,
  NONCE_TTL_MS,
  validateDiscoveryBeacon,
} from '../protocol';

describe('protocol constants and validators', () => {
  it('matches spec constants verbatim', () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(DEFAULT_PORT).toBe(53317);
    expect(MULTICAST_ADDR).toBe('224.0.0.167');
    expect(CHUNK_SIZE_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_TEXT_BYTES).toBe(10 * 1024 * 1024);
    expect(RESUME_TTL_MS).toBe(24 * 3600 * 1000);
    expect(NONCE_TTL_MS).toBe(60 * 1000);
  });

  it('validates well-formed discovery beacons and rejects malformed payloads', () => {
    expect(
      validateDiscoveryBeacon({
        type: 'announce',
        protocol_version: 1,
        device_id: '0123456789abcdef',
        display_name: 'PC-VănPhòng',
        os: 'win32',
        tcp_port: 53317,
        pin_required: false,
        pubkey_short: 'abcd1234',
      })
    ).toBe(true);
    expect(validateDiscoveryBeacon({ type: 'announce', protocol_version: 99 })).toBe(false);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**
  Run: `npx.cmd vitest run src/shared/__tests__/protocol.test.ts`
  Expected: FAIL (module `../protocol` not found).

- [ ] **Step 4: Implement `src/shared/protocol.ts`**
  Define all constants, types, and `validateDiscoveryBeacon(raw: unknown): raw is DiscoveryBeacon`.

- [ ] **Step 5: Run test to verify it passes**
  Run: `npx.cmd vitest run src/shared/__tests__/protocol.test.ts`
  Expected: PASS (2 tests passed).

- [ ] **Step 6: Commit**
  Run: `git add . ; git commit -m "chore: scaffold Electron TypeScript project and define wire protocol"`

---

### Task 2: Identity, Ed25519 Signing, Self-Signed TLS 1.3 & PIN Verification

**Files:**
- Create: `src/main/security/identity.ts`
- Create: `src/main/security/auth.ts`
- Create: `src/main/security/tls.ts`
- Test: `src/main/security/__tests__/security.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts` (`NONCE_TTL_MS`)
- Produces:
  - `resolveDataDir(exeDir: string, appDataDir: string): string` (returns `path.join(exeDir, 'data')` if `portable.flag` exists in `exeDir`, else `path.join(appDataDir, 'LanDrop')`)
  - `DeviceIdentity`: `loadOrCreateIdentity(dataDir: string): Promise<DeviceIdentity>` with `deviceId: string` (first 16 hex chars of SHA-256 of raw Ed25519 SPKI DER), `ed25519PublicKeyHex: string` (hex of SPKI DER), `pubkeyShort: string` (first 8 chars), `tlsCertPem: string`, `tlsKeyPem: string`, `tlsCertFingerprint: string` (SHA-256 hex of DER cert), `sign(payload: Buffer): string` (hex Ed25519 signature)
  - `buildSigningPayload(nonce: string, receiverTlsFp: string, transferId: string, methodPath: string): Buffer`
  - `verifySenderSignature(ed25519PubkeyHex: string, deviceId: string, payload: Buffer, signatureHex: string): boolean` (verifies both `deviceId === deriveDeviceId(ed25519PubkeyHex)` and Ed25519 signature)
  - `computeVerificationCode(senderPubkeyHex: string, receiverTlsFp: string): string` (deterministic 6-digit string `"000000"`–`"999999"`)
  - `derivePinSecret(pin: string): string` (`SHA-256("landrop-pin-v1:" + pin)` hex)
  - `computePinProof(pin: string, nonce: string, receiverTlsFp: string): string` (`HMAC-SHA256(derivePinSecret(pin), nonce + ":" + receiverTlsFp)`)
  - `verifyPinProof(storedPinSecretHex: string, nonce: string, receiverTlsFp: string, proofHex: string): boolean` (constant-time `crypto.timingSafeEqual`)
  - `NonceStore`: `issue(): string`, `consume(nonce: string): boolean` (60s TTL, single-use)
  - `buildTlsServerOptions(identity: DeviceIdentity): tls.TlsOptions` (`minVersion: 'TLSv1.3'`, `maxVersion: 'TLSv1.3'`, `requestCert: false`)
  - `extractPeerCertFingerprint(socket: tls.TLSSocket): string` (`SHA-256(cert.raw)` lowercase hex)

- [ ] **Step 1: Write failing tests in `src/main/security/__tests__/security.test.ts`**

```ts
describe('security module', () => {
  it('persists Ed25519 + TLS identity across reload and resolves portable data dir', async () => {
    // loadOrCreateIdentity twice in same temp dir -> identical deviceId, ed25519PublicKeyHex, tlsCertFingerprint
    // resolveDataDir uses exeDir/data when portable.flag exists, else appDataDir/LanDrop
  });

  it('signs and verifies Ed25519 payloads and rejects spoofed device_id', async () => {
    // valid signature passes; altered deviceId fails; tampered payload fails
  });

  it('enforces single-use and TTL expiration in NonceStore', async () => {
    // NonceStore(30ms): consume once -> true, replay -> false; after 50ms -> false
  });

  it('computes deterministic 6-digit code and verifies HMAC PIN proof bound to TLS fingerprint', () => {
    // computeVerificationCode -> 6 ASCII digits
    // verifyPinProof(derivePinSecret('123456'), 'n1', 'fp-a', computePinProof('123456', 'n1', 'fp-a')) -> true
    // different fp or wrong pin -> false
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/security/__tests__/security.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `identity.ts`, `auth.ts`, and `tls.ts`**
  - Generate Ed25519 keypair with `crypto.generateKeyPairSync('ed25519', ...)`, self-signed TLS cert with `selfsigned.generate(...)` (validity 10 years, RSA-2048 or ECDSA P-256 compatible with TLS 1.3), and compute `tlsCertFingerprint` from `new crypto.X509Certificate(certPem).raw` SHA-256 lowercase hex.
  - Persist `identity.json` atomically (`writeFileSync` temp + `renameSync`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/security/__tests__/security.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/security ; git commit -m "feat(security): add Ed25519 identity, TLS 1.3 options, nonce and PIN auth"`

---

### Task 3: Local Storage — Settings, Trusted Peers, History & Interrupted Sessions

**Files:**
- Create: `src/main/storage/db.ts`
- Test: `src/main/storage/__tests__/db.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts` (`AppSettings`, `TrustedPeer`, `HistoryEntry`, `InterruptedSession`, `RESUME_TTL_MS`)
- Produces (`src/main/storage/db.ts`):
  - `TrustCheckResult = { status: 'trusted'; peer: TrustedPeer } | { status: 'untrusted' } | { status: 'key_mismatch'; expectedPubkey: string; receivedPubkey: string; peer: TrustedPeer }`
  - `AppStore`: `new AppStore(dataDir: string, defaultDownloadDir?: string)` with `getSettings(): AppSettings`, `saveSettings(patch: Partial<AppSettings>): AppSettings`, `trustPeer(peer: TrustedPeer): void`, `removeTrustedPeer(deviceId: string): void`, `listTrustedPeers(): TrustedPeer[]`, `checkPeerTrust(deviceId: string, ed25519Pubkey: string): TrustCheckResult`, `addHistory(entry: HistoryEntry): void`, `listHistory(limit?: number): HistoryEntry[]`, `saveInterruptedSession(session: InterruptedSession): void`, `getInterruptedSession(transferId: string): InterruptedSession | undefined`, `deleteInterruptedSession(transferId: string): void`, `listInterruptedSessions(): InterruptedSession[]`, `pruneExpiredSessions(nowMs?: number, ttlMs?: number): number`

- [ ] **Step 1: Write failing tests in `src/main/storage/__tests__/db.test.ts` (including Review Focus #1: KeyMismatch)**

```ts
describe('AppStore', () => {
  it('detects key_mismatch when a trusted device_id presents a different Ed25519 pubkey', () => {
    // trustPeer({ device_id: 'dev-1', ed25519_pubkey: 'pub-real', ... })
    // checkPeerTrust('dev-1', 'pub-real') -> status: 'trusted'
    // checkPeerTrust('dev-other', 'pub-x') -> status: 'untrusted'
    // checkPeerTrust('dev-1', 'pub-attacker') -> status: 'key_mismatch', expectedPubkey: 'pub-real', receivedPubkey: 'pub-attacker'
  });

  it('persists settings/history atomically and prunes interrupted sessions older than 24h', () => {
    // saveSettings persists across new AppStore(dir) reload
    // saveInterruptedSession(old at t=1000) & (fresh at t=90_000_000)
    // pruneExpiredSessions(90_100_000, 86_400_000) -> removes old, keeps fresh
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/storage/__tests__/db.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/main/storage/db.ts`**
  - Store `settings.json`, `trusted_peers.json`, `history.json` (cap at 500 newest entries), and `interrupted_sessions.json` using atomic write (`tmp` + `rename`).
  - Default settings: `displayName: os.hostname()`, `downloadDir: path.join(os.homedir(), 'Downloads', 'LanDrop')`, `receiveMode: 'ask_always'`, `pinEnabled: false`, `autoCopyTrustedText: false`, `globalHotkey: 'CommandOrControl+Shift+L'`, `closeToTray: true`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/storage/__tests__/db.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/storage/db.ts src/main/storage/__tests__/db.test.ts ; git commit -m "feat(storage): add atomic JSON store for settings, trusted peers, history and sessions"`

---

### Task 4: Safe File Writer, Path Sanitization & 4 MB Chunk Staging (Resume)

**Files:**
- Create: `src/main/storage/files.ts`
- Test: `src/main/storage/__tests__/files.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts` (`CHUNK_SIZE_BYTES`, `RESUME_TTL_MS`)
- Produces (`src/main/storage/files.ts`):
  - `sanitizeRelativePath(raw: string): string` (throws on traversal `..`, absolute/UNC/drive paths, invalid Windows chars `<>:"|?*` / control chars, trailing dots/spaces, or Windows reserved names `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9` with or without extension; returns normalized safe relative path)
  - `toWindowsExtendedPath(absPath: string): string` (returns `\\?\` prefixed path when `process.platform === 'win32'` and length > 240, or optional `forceWin32` parameter for cross-platform testing)
  - `resolveCollisionPath(destPath: string): string` (returns non-existing `name (1).ext`, `name (2).ext`, ...)
  - `checkDiskSpace(dir: string, requiredBytes: number): Promise<void>` (uses `fs.promises.statfs`; rejects with `InsufficientDiskSpaceError` if free bytes < required + 16 MiB safety margin)
  - `ChunkPartWriter`: `static openOrCreate(downloadDir, transferId, fileId, safeRelPath, totalSize, sourceMtime): ChunkPartWriter`, `nextChunkIndex: number`, `writeChunk(chunkIndex: number, data: Buffer, expectedSha256Hex: string): Promise<void>`, `finalize(): Promise<string>`
  - `readResumeChunkIndex(downloadDir: string, transferId: string, fileId: string, expectedSize: number, expectedMtime: number): number`
  - `deleteTransferParts(downloadDir: string, transferId: string): Promise<void>`
  - `cleanupExpiredParts(downloadDir: string, maxAgeMs?: number, nowMs?: number): Promise<number>`

- [ ] **Step 1: Write failing tests in `src/main/storage/__tests__/files.test.ts` (including Review Focus #2: Windows edge cases)**

```ts
describe('safe file staging and chunk writer', () => {
  it('rejects traversal, absolute, invalid chars, and Windows reserved names while allowing Vietnamese UTF-8', () => {
    expect(() => sanitizeRelativePath('../secret.txt')).toThrow();
    expect(() => sanitizeRelativePath('C:\\Windows\\win.ini')).toThrow();
    expect(() => sanitizeRelativePath('sub/CON.txt')).toThrow();
    expect(() => sanitizeRelativePath('NUL')).toThrow();
    expect(() => sanitizeRelativePath('a/b:c.txt')).toThrow();
    expect(sanitizeRelativePath('Thư mục/Báo cáo tháng 12.xlsx')).toBe(path.join('Thư mục', 'Báo cáo tháng 12.xlsx'));
  });

  it('auto-renames collisions without silent overwrite and applies Windows extended path prefix >240 chars', () => {
    // existing doc.pdf -> doc (1).pdf -> doc (2).pdf
    // toWindowsExtendedPath('C:\\temp\\' + 'a'.repeat(140) + '\\' + 'b'.repeat(140) + '.txt', true) starts with '\\\\?\\'
  });

  it('verifies per-chunk SHA-256, resumes from saved chunk index, and atomically finalizes', async () => {
    // Write chunk 0 with bad SHA-256 -> rejects
    // Write chunk 0 with valid SHA-256 -> persists .part.meta with nextChunkIndex=1
    // Reopen via readResumeChunkIndex -> returns 1 (returns 0 if expectedMtime differs)
    // Write chunk 1 -> finalize() -> file exists at dest with exact concatenated bytes and .part/.part.meta removed
    // Also test 0-byte file finalization and deleteTransferParts cleanup
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/storage/__tests__/files.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/main/storage/files.ts`**
  Stage files under `<downloadDir>/.landrop-tmp/<transferId>/<fileId>.part` and `<fileId>.part.meta`. Write chunks sequentially at `chunkIndex * CHUNK_SIZE_BYTES` (or matching chunk offset) after verifying SHA-256, flush meta atomically, and on `finalize()` create parent directories and atomically rename to `resolveCollisionPath(dest)`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/storage/__tests__/files.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/storage/files.ts src/main/storage/__tests__/files.test.ts ; git commit -m "feat(storage): add Windows path sanitizer, collision rename and 4MB chunk staging"`

---

### Task 5: LAN Discovery Service (UDP Multicast/Broadcast, NIC Filtering & Manual IP Probe)

**Files:**
- Create: `src/main/network/discovery.ts`
- Test: `src/main/network/__tests__/discovery.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts` (`DiscoveryBeacon`, `PeerRecord`, `DEFAULT_PORT`, `MULTICAST_ADDR`, `DISCOVERY_INTERVAL_MS`, `PEER_TIMEOUT_MS`, `validateDiscoveryBeacon`), `src/main/security/tls.ts` (`extractPeerCertFingerprint`)
- Produces (`src/main/network/discovery.ts`):
  - `NetInterface { name: string; address: string; netmask: string; internal: boolean }`
  - `selectLanInterfaces(ifaces: NetInterface[], preferredName?: string | null): NetInterface[]`
  - `computeBroadcastAddress(ip: string, netmask: string): string`
  - `PeerTable`: `upsert(peer: PeerRecord): boolean`, `remove(deviceId: string): boolean`, `pruneExpired(nowMs: number, timeoutMs?: number): boolean`, `list(): PeerRecord[]`
  - `DiscoveryService`: `start()`, `refreshNow()`, `updateBeacon(beacon: DiscoveryBeacon)`, `addManualPeer(peer: PeerRecord)`, `listPeers(): PeerRecord[]`, `shutdown(): Promise<void>` (sends `type: 'goodbye'` beacon)
  - `probeManualPeer(input: string): Promise<PeerRecord>` (parses `IP` defaulting to `53317` or `IP:Port`, calls `GET /v1/info` over TLS 1.3)

- [ ] **Step 1: Write failing tests in `src/main/network/__tests__/discovery.test.ts` (including Review Focus #3: Multi-NIC filtering)**

```ts
describe('discovery service', () => {
  it('excludes loopback, link-local, and virtual adapters (WSL/Hyper-V/Docker/VPN) unless explicitly selected', () => {
    // Input list with Loopback, vEthernet (WSL), DockerNAT, WireGuard, Ethernet (192.168.1.24)
    // selectLanInterfaces(ifaces) -> [Ethernet]
    // selectLanInterfaces(ifaces, 'vEthernet (WSL)') -> [vEthernet (WSL)]
    // computeBroadcastAddress('192.168.1.24', '255.255.255.0') -> '192.168.1.255'
  });

  it('expires stale peers after 10s and removes immediately on goodbye', () => {
    // PeerTable ignores own deviceId, expires non-manual peer after PEER_TIMEOUT_MS, removes on remove()
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/network/__tests__/discovery.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/main/network/discovery.ts`**
  - Use `dgram.createSocket({ type: 'udp4', reuseAddr: true })`, join multicast `224.0.0.167` per selected interface (gracefully continuing with subnet broadcast if multicast join fails on a specific NIC), broadcast every 3s, and emit peer list changes via EventEmitter/callback.
  - `probeManualPeer` validates IP/host:port, queries `GET /v1/info` over TLS 1.3 (5s timeout), verifies protocol version, and returns a `PeerRecord` with `is_manual: true`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/network/__tests__/discovery.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/network/discovery.ts src/main/network/__tests__/discovery.test.ts ; git commit -m "feat(discovery): add UDP multicast/broadcast peer discovery and NIC filter"`

---

### Task 6: HTTPS Transfer Server & Receiver Authorization Pipeline

**Files:**
- Create: `src/main/network/server.ts`
- Test: `src/main/network/__tests__/server.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts`, `src/main/security/*`, `src/main/storage/db.ts` (`AppStore`), `src/main/storage/files.ts` (`sanitizeRelativePath`, `checkDiskSpace`, `ChunkPartWriter`, `readResumeChunkIndex`, `deleteTransferParts`)
- Produces (`src/main/network/server.ts`):
  - `TransferServer` (extends `EventEmitter`):
    - Events: `'incoming_request'` (`IncomingPrompt`), `'key_mismatch'` (`{ deviceId, displayName, ip }`), `'transfer_progress'` (`{ transferId, fileId, bytesTransferred, totalBytes, speedBps }`), `'transfer_completed'` (`{ transferId, kind, savedPaths, text, copyText }`), `'transfer_cancelled'` (`{ transferId }`)
    - Methods: `start(preferredPort?: number): Promise<number>` (tries `53317`..`53337`, returns bound port), `respondPrompt(transferId: string, decision: PromptDecision): void`, `cancelTransfer(transferId: string): Promise<void>`, `stop(): Promise<void>`

- [ ] **Step 1: Write failing integration tests in `src/main/network/__tests__/server.test.ts` (4-step auth pipeline, KeyMismatch, PIN scope, text limit, chunk commit & cancel)**

```ts
describe('TransferServer', () => {
  it('enforces 4-step auth pipeline: ReceiveMode -> Ed25519/KeyMismatch -> PIN (untrusted only) -> Trusted bypass', async () => {
    // 1. disabled -> 403
    // 2. trusted_only rejects untrusted -> 403
    // 3. trusted device_id with wrong Ed25519 key -> 403 + emits 'key_mismatch'
    // 4. pinEnabled=true: untrusted without/wrong PIN -> 401 on BOTH /v1/text and /v1/transfers/prepare; valid PIN -> prompts user
    // 5. pinEnabled=true + auto_accept_trusted: trusted peer bypasses PIN & prompt -> 200 immediately
  });

  it('rejects text >10MB, commits streamed chunks atomically, and deletes .part on cancel', async () => {
    // POST /v1/text with >10MB -> 413
    // POST /v1/transfers/prepare -> accept -> PUT chunks 0 & 1 with X-Chunk-SHA256 -> file saved with exact bytes
    // POST /v1/transfers/:id/cancel -> deletes .part immediately
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/network/__tests__/server.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/main/network/server.ts`**
  - Routes over `https.createServer(buildTlsServerOptions(identity), handler)`:
    - `GET /v1/info`
    - `POST /v1/auth/challenge`
    - `POST /v1/text`
    - `POST /v1/transfers/prepare`
    - `PUT /v1/transfers/:transferId/files/:fileId/chunks/:chunkIndex`
    - `POST /v1/transfers/:transferId/cancel`
  - Enforce exact 4-step authorization order from Spec Section 6. Hold untrusted text in RAM only until accepted (emit only 200-char preview in `incoming_request`). Store approved `session_token` for 24h keyed by `(transferId, senderDeviceId)` so resumed transfers reuse approval without re-prompting.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/network/__tests__/server.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/network/server.ts src/main/network/__tests__/server.test.ts ; git commit -m "feat(server): implement HTTPS TLS 1.3 receiver with Ed25519/PIN auth pipeline"`

---

### Task 7: Transfer Client — Text, Multi-File/Folder Streaming, Resume & Parallel Multi-Peer

**Files:**
- Create: `src/main/network/client.ts`
- Test: `src/main/network/__tests__/client.test.ts`

**Interfaces:**
- Consumes: `src/shared/protocol.ts`, `src/main/security/*`, `src/main/storage/db.ts` (`AppStore`)
- Produces (`src/main/network/client.ts`):
  - `LocalFileItem { fileId: string; absPath: string; relativePath: string; size: number; mtime: number }`
  - `collectTransferItems(paths: string[]): Promise<LocalFileItem[]>` (recursively walks directories preserving relative paths & Vietnamese UTF-8 names)
  - `TransferClient` (extends `EventEmitter`):
    - Events: `'verification_code'`, `'progress'`, `'pin_required'`, `'interrupted'`, `'completed'`, `'rejected'`
    - Methods: `sendText(peers: PeerRecord[], text: string, pins?: Record<string, string>): Promise<string[]>`, `sendPaths(peers: PeerRecord[], paths: string[], pins?: Record<string, string>): Promise<string[]>`, `resumeSession(transferId: string): Promise<void>`, `cancelTransfer(transferId: string): Promise<void>`

- [ ] **Step 1: Write failing loopback integration tests in `src/main/network/__tests__/client.test.ts` (including Review Focus #4 & #5)**

```ts
describe('TransferClient', () => {
  it('auto-converts text >10MB to a .txt file transfer and sends nested Vietnamese folders', async () => {
    // Send 10.5 MB string -> receiver stores .txt file with matching content
    // Send nested folder with Vietnamese filenames -> receiver preserves relative directory tree
  });

  it('resumes interrupted chunk transfers without re-prompting and restarts from chunk 0 if source modified', async () => {
    // Drop connection after chunk 0 on 9 MB file -> resume unchanged -> finishes from chunk 1 with 0 second prompts & exact bytes
    // Repeat drop, edit source file before resume -> detects (size, mtime) change -> restarts from chunk 0 -> final bytes match edited file
  });

  it('sends to multiple peers in parallel without head-of-line blocking', async () => {
    // Peer A stalls on prepare (awaiting manual approval/PIN); Peer B auto-accepts
    // sendPaths([PeerA, PeerB], [file]) -> Peer B emits 'completed' quickly while Peer A is still pending
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/network/__tests__/client.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/main/network/client.ts`**
  - Use a custom `https.Agent({ keepAlive: true, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3', rejectUnauthorized: false })`, extracting `tlsCertFingerprint` on the socket for Ed25519 signature & PIN HMAC binding.
  - Stream each file in sequential 4 MiB chunks (single-pass read + SHA-256), never buffering whole large files in RAM.
  - For transient network disconnects, auto-retry with backoff up to `RECONNECT_WINDOW_MS` (30s); if still interrupted, persist `InterruptedSession` in `AppStore` and emit `'interrupted'`. On `resumeSession`, verify source `(size, mtime)` before resuming from `resume_chunks` using the saved `session_token`.
  - Dispatch each peer in `sendText`/`sendPaths` independently (no awaiting peer A before starting peer B).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/network/__tests__/client.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main/network/client.ts src/main/network/__tests__/client.test.ts ; git commit -m "feat(client): add streaming sender with 4MB chunk resume and parallel multi-peer"`

---

### Task 8: Electron Main Process, IPC Bridge, System Tray, Hotkey & Firewall Diagnostics

**Files:**
- Create: `src/main/network/firewall.ts`
- Create: `src/main/ipc.ts`
- Create: `src/main/tray.ts`
- Create: `src/main/preload.ts`
- Create: `src/main/index.ts`
- Test: `src/main/__tests__/ipc-and-firewall.test.ts`

**Interfaces:**
- Consumes: `DeviceIdentity`, `AppStore`, `DiscoveryService`, `TransferServer`, `TransferClient`, `cleanupExpiredParts`
- Produces:
  - `buildFirewallFixCommand(exePath: string): string` (targets `profile=private,domain`, never `public`)
  - `diagnoseFirewall(boundPort: number, exePath: string): FirewallStatus` (strictly non-admin)
  - Preload `window.landrop` typed API covering all IPC invokes (`getLocalInfo`, `listPeers`, `refreshPeers`, `addManualPeer`, `sendText`, `sendPaths`, `pickFiles`, `pickFolder`, `respondIncoming`, `cancelTransfer`, `resumeTransfer`, `dismissInterrupted`, `listInterrupted`, `listHistory`, `listTrustedPeers`, `removeTrustedPeer`, `getSettings`, `updateSettings`, `listNetworkInterfaces`, `openFolder`, `readClipboardText`, `writeClipboardText`, `checkFirewallStatus`) and event subscriptions (`onPeersUpdated`, `onIncomingRequest`, `onTransferProgress`, `onTransferCompleted`, `onTransferInterrupted`, `onTransferRejected`, `onKeyMismatch`, `onQuickSendClipboard`)

- [ ] **Step 1: Write failing tests in `src/main/__tests__/ipc-and-firewall.test.ts`**

```ts
describe('firewall and IPC controller', () => {
  it('builds a Windows Firewall command strictly for Private and Domain profiles, never Public', () => {
    const cmd = buildFirewallFixCommand('C:\\Apps\\LanDrop.exe');
    expect(cmd).toContain('profile=private,domain');
    expect(cmd.toLowerCase()).not.toContain('public');
  });

  it('hashes PIN into pinSecretHex on updateSettings and updates discovery pin_required flag', async () => {
    // Calling controller.updateSettings({ pinEnabled: true, newPin: '4829' }) stores derived secret != '4829' and notifies discovery
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/main/__tests__/ipc-and-firewall.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `firewall.ts`, `ipc.ts`, `tray.ts`, `preload.ts`, and `index.ts`**
  - Keep IPC logic cleanly testable in a pure `AppController` class inside `ipc.ts` (so unit tests don't need a GUI Electron session) wired to `ipcMain.handle(...)`.
  - In `tray.ts`: build System Tray menu (*Mở cửa sổ*, *Gửi nhanh Clipboard...*, submenu *Chế độ nhận* with all 4 modes, *Mở thư mục nhận file*, *Thoát*), close-to-tray intercept, configurable global hotkey (`CommandOrControl+Shift+L`), and native Windows Notification toasts on incoming requests & completions.
  - On startup in `index.ts`: enforce single-instance lock (`app.requestSingleInstanceLock()`), run `cleanupExpiredParts` & `pruneExpiredSessions` (24h TTL), start `TransferServer` + `DiscoveryService`, create `BrowserWindow` with `contextIsolation: true, nodeIntegration: false`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx.cmd vitest run src/main/__tests__/ipc-and-firewall.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/main ; git commit -m "feat(electron): wire IPC controller, preload API, System Tray, hotkey and firewall diagnostics"`

---

### Task 9: Desktop UI (React + TypeScript)

**Files:**
- Create: `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`
- Create: `src/renderer/lib/ipc.ts`
- Create: `src/renderer/store/appStore.ts`
- Create: `src/renderer/components/AppShell.tsx`
- Create: `src/renderer/components/SendView.tsx`
- Create: `src/renderer/components/TransferBar.tsx`
- Create: `src/renderer/components/IncomingModal.tsx`
- Create: `src/renderer/components/HistoryView.tsx`
- Create: `src/renderer/components/TrustedPeersView.tsx`
- Create: `src/renderer/components/SettingsView.tsx`
- Test: `src/renderer/components/__tests__/SendView.test.tsx`, `src/renderer/components/__tests__/IncomingModal.test.tsx`

**Interfaces:**
- Consumes: `window.landrop` API from Task 8 via `src/renderer/lib/ipc.ts`
- Produces: Complete Vietnamese desktop UI matching Spec Section 7 wireframe

- [ ] **Step 1: Write failing component tests in `src/renderer/components/__tests__/SendView.test.tsx` and `IncomingModal.test.tsx` (including Review Focus #5: per-target PIN UX)**

```tsx
describe('SendView', () => {
  it('prompts PIN only for PIN-required peers while sending to multiple PCs', async () => {
    // Select PC-KeToan (pin_required: true) and Laptop-An (pin_required: false)
    // Enter text and click "Gửi tới 2 máy"
    // Assert PIN input requested only for PC-KeToan, then sendText called with pins { [ketoanId]: '4829' }
  });
});

describe('IncomingModal', () => {
  it('shows 6-digit code and trust checkbox for untrusted peer, and red alert on key mismatch', async () => {
    // Untrusted request: shows code "482910", 200-char preview, toggle "Luôn tin cậy máy này", click "Chấp nhận"
    // Key mismatch event: shows red security alert with sender name and NO accept button
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx.cmd vitest run src/renderer/`
  Expected: FAIL.

- [ ] **Step 3: Implement `ipc.ts`, `appStore.ts`, `styles.css`, `App.tsx`, and all 7 UI components**
  - Implement clean, modern Vietnamese desktop layout matching Spec Section 7: top status bar (local name, LAN IP, firewall warning banner with 1-click copy fix), left sidebar (`Gửi`, `Lịch sử`, `Tin cậy`, `Cài đặt`) + 4-option `Chế độ nhận` radio controls, peer cards (`★ Tin cậy`, `🔒 Cần PIN`, multi-select checkboxes, `+ Nhập IP` dialog, `Làm mới`), dual text/file composer (`[Dán từ Clipboard]`, drag-and-drop file/folder zone, `[+ Chọn File]`, `[+ Chọn Thư mục]`, `[Gửi tới N máy]`), bottom `TransferBar` (progress %, MB/s, ETA, `[Hủy]`, plus interrupted `[Tiếp tục]` / `[Xóa]`), `IncomingModal`, `HistoryView` (copy text / open folder), `TrustedPeersView` (revoke trust), `SettingsView` (device name, download dir, NIC picker, PIN toggle/set, auto-copy trusted text, hotkey, close-to-tray).

- [ ] **Step 4: Run tests and TypeScript type-check**
  Run: `npx.cmd tsc --noEmit ; npx.cmd tsc -p tsconfig.main.json --noEmit ; npx.cmd vitest run src/renderer/`
  Expected: PASS (0 TS errors, all UI tests green).

- [ ] **Step 5: Commit**
  Run: `git add src/renderer ; git commit -m "feat(ui): build LanDrop desktop UI for send, receive, history, trusted peers and settings"`

---

### Task 10: Windows Packaging (NSIS Installer + Non-UAC Portable `.exe`) & End-to-End Verification

**Files:**
- Create: `electron-builder.yml`
- Create: `build/installer.nsh`
- Create: `scripts/build-portable.ps1`
- Test: `src/main/__tests__/e2e-loopback.test.ts`

**Interfaces:**
- Consumes: Full compiled Electron + React application from Tasks 1–9
- Produces:
  - Windows NSIS installer config adding `Private,Domain` inbound firewall rules on install and removing on uninstall
  - Non-UAC portable packaging script (`requestedExecutionLevel: asInvoker`) with `portable.flag`
  - End-to-end loopback test transferring a 24 MB multi-chunk file, nested Vietnamese folder with collision auto-rename, and UTF-8 text over TLS 1.3

- [ ] **Step 1: Write failing E2E loopback test in `src/main/__tests__/e2e-loopback.test.ts`**

```ts
describe('E2E loopback transfer over TLS 1.3', () => {
  it('transfers UTF-8 text, nested Vietnamese folder with collision rename, and 24MB (6-chunk) file cleanly', async () => {
    // Boot two independent DeviceIdentity + AppStore + TransferServer/Client instances on loopback
    // 1. Trust handshake + Vietnamese text transfer
    // 2. Nested folder transfer twice -> second copy auto-renames without overwriting
    // 3. 24 MB (6 x 4 MB chunks) binary file -> SHA-256 matches byte-for-byte, zero leftover .part files
  });
});
```

- [ ] **Step 2: Run E2E test**
  Run: `npx.cmd vitest run src/main/__tests__/e2e-loopback.test.ts`
  Expected: PASS (or fix any real integration bug exposed).

- [ ] **Step 3: Create `electron-builder.yml`, `build/installer.nsh`, and `scripts/build-portable.ps1`**
  - `build/installer.nsh`: `customInstall` executes `netsh advfirewall firewall add rule name="LanDrop" dir=in action=allow program="$INSTDIR\LanDrop.exe" enable=yes profile=private,domain`; `customUnInstall` deletes the rule.
  - `electron-builder.yml`: `win.requestedExecutionLevel: asInvoker`, targets `nsis` (with `include: build/installer.nsh`) and `portable`.
  - `scripts/build-portable.ps1`: builds renderer + main TypeScript, runs `electron-builder --win portable --x64`, and packages `portable.flag` alongside the portable executable.

- [ ] **Step 4: Run full verification suite & production build**
  Run: `npx.cmd tsc --noEmit ; npx.cmd tsc -p tsconfig.main.json --noEmit ; npx.cmd vitest run ; npm.cmd run build`
  Expected: 0 TS errors, all unit/integration/E2E/UI tests PASS, production renderer + main bundles build cleanly.

- [ ] **Step 5: Commit**
  Run: `git add electron-builder.yml build/ scripts/ src/main/__tests__/e2e-loopback.test.ts ; git commit -m "chore(release): add Windows NSIS firewall hooks, portable packaging and E2E loopback test"`
