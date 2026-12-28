import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

function bumpPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim());
  if (!match) {
    throw new Error(`Invalid semver version: ${version}`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]) + 1;
  return `${major}.${minor}.${patch}`;
}

function updateJsonVersion(filePath, nextVersion, isLockfile = false) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const parsed = JSON.parse(raw);
  parsed.version = nextVersion;
  if (isLockfile && parsed.packages && parsed.packages['']) {
    parsed.packages[''].version = nextVersion;
  }
  const serialized = `${JSON.stringify(parsed, null, 2).replace(/\n/g, eol)}${eol}`;
  fs.writeFileSync(filePath, serialized, 'utf8');
}

function updateAppMeta(filePath, nextVersion) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  const updated = raw.replace(
    /export const APP_VERSION = '[^']+';/,
    `export const APP_VERSION = '${nextVersion}';`,
  );
  if (updated === raw) {
    throw new Error('Could not find APP_VERSION in src/shared/appMeta.ts');
  }
  fs.writeFileSync(filePath, updated, 'utf8');
}

const pkgPath = path.join(repoRoot, 'package.json');
const lockPath = path.join(repoRoot, 'package-lock.json');
const metaPath = path.join(repoRoot, 'src', 'shared', 'appMeta.ts');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const nextVersion = bumpPatch(pkg.version);

updateJsonVersion(pkgPath, nextVersion, false);
updateJsonVersion(lockPath, nextVersion, true);
updateAppMeta(metaPath, nextVersion);

process.stdout.write(`${nextVersion}\n`);
