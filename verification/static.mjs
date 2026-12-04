import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];
const formatTs = (diagnostic, prefix = '') => {
  const filename = diagnostic.file?.fileName.replace(root, '') ?? '<configuration>';
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
  return `${prefix}${filename} | TS${diagnostic.code} | ${message}`;
};

async function browserTypes() {
  const configFile = resolve(root, 'tsconfig.verification.json');
  const config = ts.readConfigFile(configFile, ts.sys.readFile);
  if (config.error) throw new Error(formatTs(config.error));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  if (parsed.errors.length) throw new Error(parsed.errors.map(error => formatTs(error)).join('\n'));
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  return ts.getPreEmitDiagnostics(program).map(error => formatTs(error));
}

async function lint() {
  const results = await new ESLint({ cwd: root }).lintFiles(['.']);
  return results.flatMap(({ filePath, messages }) => messages.map(message => {
    if (message.fatal) throw new Error(`${filePath}:${message.line} ${message.message}`);
    const relative = filePath.replace(root, '');
    return `${relative} | ${message.severity} | ${message.ruleId} | ${message.message}`;
  }));
}

function edgeTypes() {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'supabase/functions'], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(path => path.endsWith('.ts'));
  if (!files.length) throw new Error('No Supabase TypeScript files found');
  try {
    execFileSync('deno', ['check', '--cached-only', '--no-config', '--lock=verification/deno.lock', '--frozen', ...new Set(files)], { cwd: root, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, NO_COLOR: '1' } });
    return [];
  } catch (error) {
    const output = error.stderr ?? '';
    const diagnostics = [...output.matchAll(/^TS(\d+) \[ERROR\]: ([^\n]+)[\s\S]*?^\s+at file:\/\/([^\n]+):\d+:\d+$/gm)];
    const expected = Number(output.match(/^Found (\d+) errors?\./m)?.[1] ?? (diagnostics.length === 1 ? 1 : 0));
    if (!expected || expected !== diagnostics.length) throw new Error(output || error.message, { cause: error });
    return diagnostics.map(([, code, message, filename]) => `edge: ${filename.replace(root, '')} | TS${code} | ${message}`);
  }
}

function enforceBaseline(name, diagnostics) {
  const baseline = JSON.parse(readFileSync(new URL(`./${name}-baseline.json`, import.meta.url), 'utf8'));
  const remaining = new Map(Object.entries(baseline));
  const regressions = [];
  for (const diagnostic of diagnostics) {
    const known = remaining.get(diagnostic) ?? 0;
    if (known > 0) remaining.set(diagnostic, known - 1);
    else regressions.push(diagnostic);
  }
  const resolved = [...remaining.values()].reduce((sum, count) => sum + count, 0);
  console.log(`${name}: ${diagnostics.length - regressions.length} existing diagnostics, ${regressions.length} new, ${resolved} resolved.`);
  if (regressions.length) {
    console.error(regressions.join('\n'));
    process.exitCode = 1;
  }
}

if (mode === 'lint') enforceBaseline('lint', await lint());
else if (mode === 'types') {
  enforceBaseline('types', await browserTypes());
  enforceBaseline('edge-types', edgeTypes());
} else throw new Error('Expected lint or types');
