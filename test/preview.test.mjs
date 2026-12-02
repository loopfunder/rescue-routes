import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

test('the board photographs, poster and video are public Pages assets', async () => {
  const { publicFile } = await import('../tools/preview.mjs');
  const workflow = readFileSync('.github/workflows/main.yml', 'utf8');
  const copy = workflow.match(/^ +cp -R (.+) _site\/$/m)[1].split(' ');
  assert.ok(copy.includes('shots'), 'publish the board media directory');
  for (const name of ['world.jpg', 'world-mobile.jpg', 'replay.jpg', 'replay.webm']) {
    const file = 'shots/' + name;
    assert.equal(publicFile('/' + file), resolve(file));
    const bytes = readFileSync(file);
    if (name.endsWith('.jpg')) {
      assert.equal(bytes.readUInt16BE(0), 0xffd8, name);
      assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, name);
    } else {
      assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3, name);
    }
  }
});
