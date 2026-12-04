import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { assertEvidence, readEvidence, runChecks, validateBrowserEvidence } from './check.mjs';
import { clean, controls, matches, root, snapshot } from './snapshot.mjs';

export const maximumCorrections = 3;

export function validateCorrectionControls(before, after) {
  if (before !== after) throw new Error('The implementation changed a protected verification control. Human review is required.');
}

export function* attemptNumbers() {
  for (let corrections = 0; corrections <= maximumCorrections; corrections++) yield corrections;
}
const evidenceRoot = resolve(root, '.verification');
const agents = resolve(root, 'verification/agents');

function runAgent(role, prompt, output, images = []) {
  const reviewer = role === 'reviewer';
  const args = [
    '-a', 'never', 'exec', '--ignore-user-config', '--ephemeral', '--cd', root,
    '--sandbox', reviewer ? 'read-only' : 'workspace-write', '--color', 'never',
    '-c', 'shell_environment_policy.inherit=none', '-c', 'shell_environment_policy.set={PATH="/usr/local/bin:/usr/bin:/bin", CI="1"}',
    '--output-last-message', output,
  ];
  if (reviewer) args.push('--output-schema', resolve(agents, 'verdict.json'));
  for (const image of images) args.push('--image', image);
  args.push('-');
  const result = spawnSync('codex', args, {
    cwd: root, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024,
    input: `${readFileSync(resolve(agents, role + '.md'), 'utf8')}\n\n${prompt}`,
    env: Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'OPENAI_API_KEY', 'CODEX_API_KEY']
      .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]])),
  });
  if (result.status !== 0) throw new Error(`${role} could not complete: ${result.error?.message ?? result.status ?? result.signal}\n${result.stderr?.slice(-2500) ?? ''}`);
}

export function requirePass(verdict, evidence) {
  if (verdict?.fingerprint !== evidence.source.fingerprint || verdict.verdict !== 'pass' ||
      !Array.isArray(verdict.findings) || verdict.findings.length !== 0 ||
      !Array.isArray(verdict.evidenceReviewed) ||
      ['desktop', 'mobile'].some(profile => !verdict.evidenceReviewed.some(name =>
        evidence.screenshots.includes(name) && name.includes(profile)))) {
    throw new Error('Independent pass for the current snapshot with desktop and mobile evidence is required.');
  }
  return verdict;
}

export function review(directory, request, ci = false) {
  const before = snapshot();
  const evidence = readEvidence(directory);
  if (ci) {
    if (!clean() || before.revision !== process.env.GITHUB_SHA) throw new Error('CI review requires the current clean checkout.');
    assertEvidence(evidence, before, true);
    validateBrowserEvidence(directory, evidence);
  } else {
    if (!matches(before, evidence.source)) throw new Error('Source changed before the independent review.');
    if (evidence.passed) validateBrowserEvidence(directory, evidence);
  }

  const browser = resolve(directory, 'browser');
  const screenshots = new Set(readdirSync(browser, { recursive: true }).filter(name => name.endsWith('.png')));
  if (!evidence.screenshots.every(name => screenshots.has(name))) throw new Error('Browser evidence is incomplete.');
  // Larger suites stay on disk for tool inspection. Attach an initial pair.
  const images = ['desktop', 'mobile'].flatMap(profile => {
    const image = evidence.screenshots.find(name => name.includes(profile));
    return image ? [resolve(browser, image)] : [];
  });
  const result = resolve(directory, 'verdict.json');
  const message = [
    `Review request: ${request}`,
    `Source revision: ${before.revision}`,
    `Source fingerprint: ${before.fingerprint}`,
    `Evidence directory: ${directory}`,
    `Desktop and mobile browser screenshots: ${evidence.screenshots.join(', ')}`,
    'Read the raw logs and feature map. Use the browser evidence for each relevant criterion. The first desktop and mobile screenshots are attached as a starting point.',
  ].join('\n');
  runAgent('reviewer', message, result, images);
  if (!matches(before, snapshot())) throw new Error('Source changed during independent review.');
  const verdict = JSON.parse(readFileSync(result, 'utf8'));
  if (verdict.fingerprint !== evidence.source.fingerprint || !['pass', 'fail'].includes(verdict.verdict) ||
      !Array.isArray(verdict.findings) || !Array.isArray(verdict.evidenceReviewed)) {
    throw new Error('Independent reviewer returned an invalid verdict.');
  }
  return verdict;
}

function loop(request) {
  if (!request) throw new Error('Provide an acceptance brief: npm run verify:loop -- "Describe the change and acceptance criteria"');
  mkdirSync(evidenceRoot, { recursive: true });
  const lock = resolve(evidenceRoot, 'correction.lock');
  const fd = openSync(lock, 'wx');
  const session = mkdtempSync(resolve(evidenceRoot, 'loop-'));
  const stateFile = resolve(session, 'state.json');
  const attempts = [];
  let status = 'running';
  const save = () => writeFileSync(stateFile, JSON.stringify({ request, status, maximumCorrections, attempts }, null, 2) + '\n');
  try {
    let feedback = 'This is the initial implementation.';
    const lockedControls = controls();
    for (const corrections of attemptNumbers()) {
      const attempt = { corrections };
      attempts.push(attempt);
      save();
      runAgent('implementer', `Request: ${request}\n${feedback}`, resolve(session, `implementation-${corrections}.md`));
      validateCorrectionControls(lockedControls, controls());
      const { evidence, directory } = runChecks();
      Object.assign(attempt, { directory, source: evidence.source, checksPassed: evidence.passed });
      save();
      const verdict = review(directory, request);
      attempt.verdict = verdict;
      save();
      if (evidence.passed && verdict.verdict === 'pass') {
        assertEvidence(evidence, snapshot());
        requirePass(verdict, evidence);
        status = 'passed';
        console.log(`Verified the current candidate. Evidence: ${directory}`);
        return;
      }
      feedback = `Previous attempt evidence: ${directory}\nOpen the failed check logs and independent verdict. Correct the verified failures only.\n${verdict.findings.join('\n')}`;
    }
    throw new Error('Three automatic corrections used. Human review is required.');
  } catch (error) {
    status = 'human review required';
    throw error;
  } finally {
    closeSync(fd);
    unlinkSync(lock);
    save();
    console.log(`Loop state: .verification/${basename(session)}/state.json`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(root, 'verification/loop.mjs')) {
  const [mode, arg, ...options] = process.argv.slice(2);
  if (mode === 'loop') loop(arg);
  else if (mode === 'review' && arg) {
    const directory = resolve(arg);
    const evidence = readEvidence(directory);
    const verdict = review(directory, options.find(option => option !== '--ci') ?? 'Review this release candidate against its changed features and the feature map.', options.includes('--ci'));
    assertEvidence(evidence, snapshot(), options.includes('--ci'));
    requirePass(verdict, evidence);
    console.log('Independent verification: PASS');
  } else throw new Error('Expected loop <request> or review <evidence directory>');
}
