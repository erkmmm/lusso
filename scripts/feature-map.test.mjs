import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readSource = relative => readFile(new URL(relative, import.meta.url), 'utf8');

test('the feature map tracks every application route with acceptance criteria and coverage', async () => {
  const [app, map] = await Promise.all([readSource('../src/App.jsx'), readSource('../docs/feature-map.md')]);
  const routes = [...new Set([...app.matchAll(/<Route\s+path=["']([^"']+)["']/g)].map(([, path]) => path))];
  const entries = [...map.matchAll(/^\| `([^`]+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)];
  const mapped = new Map(entries.map(([, route, source, criterion, coverage]) => [route, { source, criterion, coverage }]));
  assert(routes.length > 0, 'could not discover application routes');
  assert.deepEqual([...mapped.keys()].sort(), routes.sort());
  for (const [route, fields] of mapped) {
    assert(fields.criterion.trim().length >= 20, `${route} needs an observable acceptance criterion`);
    assert.match(fields.source, /\.jsx|\.js|\//, `${route} needs a source location`);
    assert.match(fields.coverage, /^(Entry|Flow|Targeted)\b/, `${route} needs a coverage status`);
  }
});
