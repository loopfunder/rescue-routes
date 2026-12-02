import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

test('public copy stays factual and avoids prohibited wording', () => {
  const words = JSON.parse(readFileSync(join(ROOT, 'desk/words.json'), 'utf8'));
  assert.ok(words.summary.length <= 240, `desk/words.json summary is ${words.summary.length} chars (max 240)`);
  const copyFiles = [
    'index.html',
    'desk/words.json',
    'README.md',
    'docs/FORMAT.md',
    'docs/QUALITY.md',
  ];
  const forbidden = /\b(token|tokens|sokoban|openai|anthropic|claude|gpt|gemini|prize|prizes|money|paid|reward|rewards)\b/i;
  for (const rel of copyFiles) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    assert.doesNotMatch(text, forbidden, `prohibited copy in ${rel}`);
    const withoutDoctype = text.replace(/<!doctype html>/i, '');
    assert.doesNotMatch(withoutDoctype, /!/, `exclamation mark in ${rel}`);
  }
});
