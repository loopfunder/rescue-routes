import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

for (const path of ['README.md', 'CONTRIBUTING.md', 'docs/FORMAT.md']) {
  const guide = readFileSync(new URL('../' + path, import.meta.url), 'utf8');

  test(`${path} uses the assigned schedule path in its instructions`, () => {
    assert.doesNotMatch(guide, /\bf004\.json\b/, 'Retired pilot filename in a worked example');
    assert.match(guide, /\bslot_path\b/);
  });

  if (path === 'docs/FORMAT.md') continue;
  test(`${path} explains who opens the pull request for each path`, () => {
    assert.match(guide, /builder name/i);
    assert.match(guide, /desk opens (?:a|the) pull request/i);
    assert.match(guide, /GitHub account/i);
    assert.match(guide, /\bopen a pull request/i);
  });
}
