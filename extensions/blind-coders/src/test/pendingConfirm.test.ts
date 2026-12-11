/**
 * Pending-confirmation registry tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllPendingConfirms,
  clearPendingConfirm,
  pendingConfirmKind,
  setPendingConfirm,
} from '../pendingConfirm';

test('pending confirm starts empty and records the latest offer', () => {
  clearAllPendingConfirms();
  assert.equal(pendingConfirmKind(), undefined);
  setPendingConfirm('pairTarget');
  assert.equal(pendingConfirmKind(), 'pairTarget');
  // A newer offer replaces the older one: bare "yes" answers the latest.
  setPendingConfirm('tddFix');
  assert.equal(pendingConfirmKind(), 'tddFix');
});

test('clearing only drops the offer when it is still current', () => {
  clearAllPendingConfirms();
  setPendingConfirm('pairTarget');
  setPendingConfirm('tddFix');
  clearPendingConfirm('pairTarget');
  assert.equal(pendingConfirmKind(), 'tddFix');
  clearPendingConfirm('tddFix');
  assert.equal(pendingConfirmKind(), undefined);
});

test('clearing everything drops any pending offer', () => {
  setPendingConfirm('museFix');
  assert.equal(pendingConfirmKind(), 'museFix');
  clearAllPendingConfirms();
  assert.equal(pendingConfirmKind(), undefined);
});
