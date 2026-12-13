import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

test('the main page says the five checks are quick', () => {
  assert.match(page, /runs five quick checks in your browser/);
});
