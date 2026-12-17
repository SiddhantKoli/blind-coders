/**
 * Redaction unit tests — plain node:test, no VS Code host, no real key.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { redactErrorMessage, redactSecrets } from '../redact';

const FAKE_KEY = 'sk-test-1234567890abcdef';

test('redactSecrets removes the key, its encoded form and Bearer tokens', () => {
  assert.equal(
    redactSecrets(`key is ${FAKE_KEY} ok`, [FAKE_KEY]),
    'key is [redacted] ok',
  );
  assert.equal(
    redactSecrets(`Authorization: Bearer ${FAKE_KEY}`, []),
    'Authorization: Bearer [redacted]',
  );
  const special = 'key/with+special=chars123';
  assert.doesNotMatch(
    redactSecrets(`u=${encodeURIComponent(special)}`, [special]),
    /special/,
  );
  // Every occurrence, not just the first.
  assert.equal(
    redactSecrets(`${FAKE_KEY} and ${FAKE_KEY}`, [FAKE_KEY]),
    '[redacted] and [redacted]',
  );
});

test('redactSecrets ignores empty and too-short secrets', () => {
  assert.equal(redactSecrets('a banana', ['a', '', undefined]), 'a banana');
  assert.equal(redactSecrets('nothing here', []), 'nothing here');
});

test('redactErrorMessage handles Errors and non-Errors', () => {
  assert.equal(
    redactErrorMessage(new Error(`failed with ${FAKE_KEY}`), [FAKE_KEY]),
    'failed with [redacted]',
  );
  assert.equal(redactErrorMessage('plain string'), 'plain string');
  assert.equal(redactErrorMessage(undefined), 'undefined');
});

test('redactSecrets removes known credential shapes it was not handed', () => {
  const shapes = [
    'ghp_' + 'A'.repeat(36),
    'github_pat_' + 'B'.repeat(30),
    'AIza' + 'C'.repeat(35),
    'sk-' + 'D'.repeat(24),
  ];
  for (const shape of shapes) {
    const out = redactSecrets(`leaked ${shape} in an error`, []);
    assert.ok(!out.includes(shape), shape.slice(0, 8));
    assert.match(out, /\[redacted\]/);
  }
  // Short lookalikes in ordinary code/text survive.
  assert.equal(redactSecrets('the sk-test helper', []), 'the sk-test helper');
  assert.equal(redactSecrets('AIza is a prefix', []), 'AIza is a prefix');
});
