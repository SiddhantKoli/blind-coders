/**
  * Display pure-helper unit tests — plain node:test, no VS Code host.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  nextFontSize,
} from '../displayPure';

test('nextFontSize steps and clamps', () => {
  assert.equal(nextFontSize(14, 'bigger'), 16);
  assert.equal(nextFontSize(14, 'smaller'), 12);
  assert.equal(nextFontSize(FONT_SIZE_MAX, 'bigger'), FONT_SIZE_MAX);
  assert.equal(nextFontSize(FONT_SIZE_MIN, 'smaller'), FONT_SIZE_MIN);
  assert.equal(nextFontSize(100, 'smaller'), FONT_SIZE_MAX);
});

test('nextFontSize survives an invalid configured size', () => {
  assert.equal(nextFontSize(Number.NaN, 'bigger'), FONT_SIZE_DEFAULT + 2);
  assert.equal(nextFontSize(Number.POSITIVE_INFINITY, 'smaller'), FONT_SIZE_DEFAULT - 2);
});
