import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const scripts = readdirSync(new URL('../scripts/', import.meta.url))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => `scripts/${name}`);
const gateTests = readdirSync(new URL('./', import.meta.url))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => `verification/${name}`);
const edgeTests = readdirSync(new URL('../supabase/functions/', import.meta.url), { recursive: true })
  .filter(name => name.endsWith('.test.ts')).sort().map(name => `supabase/functions/${name}`);

if (!scripts.length || !gateTests.length || !edgeTests.length) throw new Error('Regression suite inventory is incomplete.');

function run(command, args) {
  const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'DENO_DIR']
    .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
  Object.assign(env, { CI: '1', TZ: 'Australia/Brisbane', NO_COLOR: '1' });
  if (command === process.execPath) env.NODE_OPTIONS = `--import=${new URL('./loopback-only.mjs', import.meta.url).href}`;
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', timeout: 180_000 });
  if (result.status !== 0) {
    console.error(result.error ?? `${command} exited with ${result.status ?? result.signal}`);
    process.exitCode = 1;
  }
}

run(process.execPath, ['--experimental-vm-modules', '--test', '--test-concurrency=4', ...scripts, ...gateTests]);
// Deno tests receive no runtime grants. Type checking is a separate mandatory check.
run('deno', ['test', '--cached-only', '--no-config', '--lock=verification/deno.lock', '--frozen', '--no-check', ...edgeTests]);
