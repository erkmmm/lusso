import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assertEvidence, mandatory, validateBrowserEvidence } from './check.mjs';
import { attemptNumbers, requirePass, validateCorrectionControls } from './loop.mjs';

const source = { revision: 'revision-a', fingerprint: 'work-a' };
const screenshots = ['desktop/today.png', 'mobile/today.png'];
const evidence = { schema: 1, source, screenshots, passed: true, checks: mandatory.map(name => ({ name, exitCode: 0 })) };
const verdict = { fingerprint: 'work-a', verdict: 'pass', findings: [], evidenceReviewed: screenshots };

test('the gate refuses stale, failing, and incomplete verification evidence', () => {
  assert.equal(assertEvidence(evidence, source), evidence);
  assert.throws(() => assertEvidence(evidence, { ...source, revision: 'revision-b' }));
  assert.throws(() => assertEvidence(evidence, { ...source, fingerprint: 'work-b' }));
  assert.throws(() => assertEvidence({ ...evidence, checks: evidence.checks.slice(0, -1) }, source));
  assert.throws(() => assertEvidence({ ...evidence, checks: [{ name: mandatory[0], exitCode: 1 }, ...evidence.checks.slice(1)] }, source));
  assert.throws(() => assertEvidence({ ...evidence, runId: 'outdated' }, source, true));
});

test('independent verification must approve this snapshot and inspect actual desktop and mobile evidence', () => {
  assert.equal(requirePass(verdict, evidence), verdict);
  assert.throws(() => requirePass({ ...verdict, verdict: 'fail' }, evidence));
  assert.throws(() => requirePass({ ...verdict, fingerprint: 'work-old' }, evidence));
  assert.throws(() => requirePass({ ...verdict, findings: ['broken layout'] }, evidence));
  assert.throws(() => requirePass({ ...verdict, evidenceReviewed: screenshots.slice(0, 1) }, evidence));
  assert.throws(() => requirePass({ ...verdict, evidenceReviewed: ['made-up-desktop.png', ...screenshots.slice(1)] }, evidence));
});

test('the controller allows the initial candidate and exactly three corrections', () => {
  assert.deepEqual([...attemptNumbers()], [0, 1, 2, 3]);
});

test('changing locked verification controls stops automatic correction', () => {
  assert.doesNotThrow(() => validateCorrectionControls('unchanged', 'unchanged'));
  assert.throws(() => validateCorrectionControls('original', 'edited'), /Human review/);
});

test('browser evidence must come from both viewports of this snapshot and remain intact', t => {
  const root = mkdtempSync(join(tmpdir(), 'lusso-evidence-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const browser = join(root, 'browser');
  mkdirSync(browser);
  const files = ['desktop-today.png', 'mobile-today.png'];
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const report = JSON.stringify({
    source,
    runs: ['desktop', 'mobile'].map((profile, index) => ({
      profile,
      cases: [{ name: 'today', screenshot: files[index], layout: { width: index ? 390 : 1440 } }],
    })),
  });
  const sha = value => createHash('sha256').update(value).digest('hex');
  writeFileSync(join(browser, 'browser-results.json'), report);
  for (const file of files) writeFileSync(join(browser, file), png);
  const boundEvidence = {
    ...evidence,
    screenshots: files,
    browserHashes: { 'browser-results.json': sha(report), [files[0]]: sha(png), [files[1]]: sha(png) },
  };
  assert.doesNotThrow(() => validateBrowserEvidence(root, boundEvidence));
  assert.throws(() => validateBrowserEvidence(root, { ...boundEvidence, source: { ...source, revision: 'stale' } }), /verified source/);
  writeFileSync(join(browser, files[1]), Buffer.concat([png, Buffer.from([1])]));
  assert.throws(() => validateBrowserEvidence(root, boundEvidence), /artifacts changed/);
});
