import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
export const clean = () => git(['status', '--porcelain', '--untracked-files=all']).trim() === '';

function hashFiles(revision, paths) {
  const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths]).split('\0').filter(Boolean);
  const hash = createHash('sha256').update(revision);
  for (const name of [...new Set(files)].sort()) {
    const path = resolve(root, name);
    hash.update(JSON.stringify(name));
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update('missing\0');
      continue;
    }
    if (stat.isSymbolicLink()) throw new Error(`Verification requires regular source files: ${name}`);
    if (!stat.isFile()) throw new Error(`Unsupported source path: ${name}`);
    hash.update(`${stat.mode & 0o111}:${stat.size}\0`);
    hash.update(readFileSync(path));
  }
  return { revision, fingerprint: hash.digest('hex') };
}

export const snapshot = () => hashFiles(git(['rev-parse', 'HEAD']).trim(), []);

export function controls() {
  return hashFiles('', [
    '.github', '.githooks', 'AGENTS.md', 'package.json', 'package-lock.json', 'build.sh',
    'netlify.toml', 'eslint.config.js', 'tsconfig.verification.json', 'vite.config.js',
    '.gitignore', 'verification',
  ]).fingerprint;
}

export const matches = (a, b) => a?.revision === b.revision && a?.fingerprint === b.fingerprint;
