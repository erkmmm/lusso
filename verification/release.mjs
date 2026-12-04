import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertEvidence, readEvidence, validateBrowserEvidence } from './check.mjs';
import { requirePass } from './loop.mjs';
import { clean, root, snapshot } from './snapshot.mjs';

const source = snapshot();
if (!clean() || source.revision !== process.env.GITHUB_SHA || process.env.GITHUB_REF !== 'refs/heads/main') {
  throw new Error('Packaging requires the current clean main release revision.');
}
const directory = resolve(root, '.verification/release');
const evidence = assertEvidence(readEvidence(directory), source, true);
validateBrowserEvidence(directory, evidence);
requirePass(JSON.parse(readFileSync(resolve(directory, 'verdict.json'), 'utf8')), evidence);

const backend = process.env.VERIFIED_BACKEND_REVISION ?? '';
if (!/^[a-f0-9]{40}$/.test(backend)) throw new Error('A verified backend revision is required.');
execFileSync('git', ['merge-base', '--is-ancestor', backend, source.revision], { cwd: root });
const changed = execFileSync('git', ['diff', '--name-only', backend, source.revision, '--', 'supabase/config.toml', 'supabase/functions', 'supabase/migrations', ':(exclude,glob)supabase/functions/**/*.test.ts'], { cwd: root, encoding: 'utf8' }).trim();
if (changed) throw new Error('This release depends on backend changes without separately verified deployment:\n' + changed);
console.log('Current verification evidence and separately verified backend revision confirmed.');
