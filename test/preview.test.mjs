import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

test('local preview uses the Pages inventory and serves the dispatch assets', async () => {
  assert.ok(existsSync('tools/preview.mjs'), 'missing Pages-only preview');
  const { publicFile } = await import('../tools/preview.mjs');
  for (const [path, file] of [
    ['/', 'index.html'],
    ['/schedules/index.json', 'schedules/index.json'],
    ['/instances/morning-bakery.json', 'instances/morning-bakery.json'],
    ['/src/fonts/DM-Sans.woff2', 'src/fonts/DM-Sans.woff2'],
    ['/NOTICE', 'NOTICE'],
  ]) assert.equal(publicFile(path), resolve(file));
  for (const path of ['/desk/items/f004.json', '/test/preview.test.mjs', '/src']) {
    assert.equal(publicFile(path), null);
  }
});
