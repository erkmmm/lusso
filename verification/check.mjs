import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { clean, matches, root, snapshot } from './snapshot.mjs';

export const mandatory = ['regression', 'lint', 'typecheck', 'browser'];
const commands = ['test', 'lint', 'typecheck', 'test:browser'];
const evidenceRoot = resolve(root, '.verification');
const json = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

export function assertEvidence(evidence, expected, requireCI = false) {
  if (evidence?.schema !== 1 || !matches(evidence.source, expected) || evidence.passed !== true ||
      evidence.checks?.length !== mandatory.length ||
      mandatory.some((name, index) => evidence.checks[index].name !== name || evidence.checks[index].exitCode !== 0)) {
    throw new Error('Mandatory evidence is missing, failing, or from a different source snapshot.');
  }
  if (requireCI && (!process.env.GITHUB_RUN_ID || !process.env.GITHUB_RUN_ATTEMPT ||
      evidence.runId !== process.env.GITHUB_RUN_ID || evidence.runAttempt !== process.env.GITHUB_RUN_ATTEMPT)) {
    throw new Error('Evidence belongs to a different CI run or attempt.');
  }
  return evidence;
}

const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');

function readBrowserEvidence(directory, source) {
  const reportBytes = readFileSync(resolve(directory, 'browser-results.json'));
  const report = JSON.parse(reportBytes.toString('utf8'));
  if (!matches(report.source, source) || report.runs?.length !== 2) {
    throw new Error('Browser result is missing the verified source or a viewport.');
  }
  const screenshots = [];
  for (const profile of ['desktop', 'mobile']) {
    const run = report.runs.find(item => item.profile === profile);
    if (!run?.cases?.length) throw new Error(`Missing ${profile} browser results.`);
    for (const result of run.cases) {
      const filename = result.screenshot;
      if (result.error || !result.layout || typeof filename !== 'string' ||
          filename !== basename(filename) || !filename.startsWith(profile + '-') || !filename.endsWith('.png')) {
        throw new Error(`Invalid or failed ${profile} browser case: ${result.name}`);
      }
      screenshots.push(filename);
    }
  }
  if (new Set(screenshots).size !== screenshots.length) throw new Error('Duplicate browser screenshot evidence.');
  screenshots.sort();
  const hashes = { 'browser-results.json': checksum(reportBytes) };
  for (const name of screenshots) {
    const bytes = readFileSync(resolve(directory, name));
    if (!bytes.subarray(0, pngHeader.length).equals(pngHeader)) throw new Error(`Invalid PNG evidence: ${name}`);
    hashes[name] = checksum(bytes);
  }
  return { screenshots, hashes };
}

export function validateBrowserEvidence(directory, evidence) {
  const current = readBrowserEvidence(resolve(directory, 'browser'), evidence.source);
  if (JSON.stringify(current.hashes) !== JSON.stringify(evidence.browserHashes)) {
    throw new Error('Browser artifacts changed after the mandatory checks.');
  }
}

export function runChecks({ ci = false } = {}) {
  const source = snapshot();
  if (ci && (!clean() || source.revision !== process.env.GITHUB_SHA || !process.env.GITHUB_RUN_ID || !process.env.GITHUB_RUN_ATTEMPT)) {
    throw new Error('CI requires a clean checkout of the current workflow revision.');
  }
  const directory = resolve(evidenceRoot, randomUUID());
  const browser = resolve(directory, 'browser');
  mkdirSync(browser, { recursive: true });
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'PLAYWRIGHT_BROWSERS_PATH', 'LUSSO_BROWSER_CHANNEL', 'DENO_DIR']
    .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
  Object.assign(env, { CI: '1', TZ: 'Australia/Brisbane', NO_COLOR: '1', LUSSO_EVIDENCE_DIR: browser, npm_config_cache: resolve(evidenceRoot, 'npm-cache') });
  const checks = mandatory.map((name, index) => {
    const result = spawnSync('npm', ['run', commands[index]], { cwd: root, env, encoding: 'utf8', timeout: 480_000, maxBuffer: 24 * 1024 * 1024 });
    writeFileSync(resolve(directory, `${name}.log`), [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n'));
    const exitCode = result.status ?? 1;
    console.log(`${name}: ${exitCode === 0 ? 'PASS' : 'FAIL'}`);
    return { name, exitCode };
  });
  let screenshots;
  let browserHashes = {};
  let evidenceError;
  try {
    ({ screenshots, hashes: browserHashes } = readBrowserEvidence(browser, source));
  } catch (error) {
    evidenceError = error.message;
    screenshots = readdirSync(browser).filter(name => name.endsWith('.png')).sort();
  }
  const changed = !matches(source, snapshot());
  const evidence = {
    schema: 1, source, runId: ci ? process.env.GITHUB_RUN_ID : null, runAttempt: ci ? process.env.GITHUB_RUN_ATTEMPT : null,
    createdAt: new Date().toISOString(), checks, screenshots, browserHashes, changed, evidenceError,
    passed: !changed && !evidenceError && checks.every(check => check.exitCode === 0),
  };
  json(resolve(directory, 'checks.json'), evidence);
  console.log(`Evidence: .verification/${basename(directory)}/checks.json`);
  return { evidence, directory };
}

export function readEvidence(directory) {
  return JSON.parse(readFileSync(resolve(directory, 'checks.json'), 'utf8'));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(root, 'verification/check.mjs')) {
  const { evidence, directory } = runChecks({ ci: process.argv.includes('--ci') });
  if (process.env.GITHUB_OUTPUT && process.argv.includes('--ci')) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_OUTPUT, `evidence=${directory}\n`);
  }
  if (!evidence.passed) process.exitCode = 1;
}
