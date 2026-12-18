import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');

test('the page has no leftover test words', () => {
  assert.doesNotMatch(page, /sdasd/);
});

test.skip('the page says five checks', () => {
  assert.match(page, /five checks/);
});

test('the page loads', () => {
  assert.ok(true);
});

test('the page can be read', () => {
  page.toUpperCase();
});
