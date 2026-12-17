/**
 * Gradium key storage — migration from the legacy plain setting to
 * SecretStorage, with mocked stores. The fake key values below are
 * test fixtures, not real credentials.
 *
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRADIUM_API_KEY_SECRET,
  clearGradiumKey,
  migrateLegacyGradiumKey,
  pickGradiumKey,
  resolveGradiumKey,
  storeGradiumKey,
} from '../gradiumKey';
import type { GradiumSecretStoreLike } from '../gradiumKey';

const LEGACY_KEY = 'test-legacy-gradium-key';
const STORED_KEY = 'test-stored-gradium-key';

/** In-memory SecretStorage fake with failure switches. */
function fakeSecrets(initial?: string) {
  const store = new Map<string, string>();
  if (initial !== undefined) {
    store.set(GRADIUM_API_KEY_SECRET, initial);
  }
  const fake = {
    entries: store,
    failGet: false,
    failStore: false,
    failDelete: false,
    async get(key: string) {
      if (fake.failGet) {
        throw new Error('keychain locked');
      }
      return store.get(key);
    },
    async store(key: string, value: string) {
      if (fake.failStore) {
        throw new Error('keychain locked');
      }
      store.set(key, value);
    },
    async delete(key: string) {
      if (fake.failDelete) {
        throw new Error('keychain locked');
      }
      store.delete(key);
    },
  };
  return fake;
}

/** Legacy-setting fake: a mutable plain value plus a clear switch. */
function fakeLegacy(initial?: string) {
  const state = { value: initial, clears: 0, failClear: false };
  return {
    state,
    readLegacySetting: () => state.value,
    clearLegacySetting: async () => {
      if (state.failClear) {
        throw new Error('settings.json is read-only');
      }
      state.clears += 1;
      state.value = undefined;
    },
  };
}

test('migration copies the legacy setting to SecretStorage and clears it', async () => {
  const secrets = fakeSecrets();
  const legacy = fakeLegacy(`  ${LEGACY_KEY}  `);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'migrated', hasStoredKey: true });
  assert.equal(secrets.entries.get(GRADIUM_API_KEY_SECRET), LEGACY_KEY);
  assert.equal(legacy.state.value, undefined, 'plain setting cleared');
  assert.equal(legacy.state.clears, 1);
  // The result must never carry key material (it gets logged).
  assert.ok(!JSON.stringify(result).includes(LEGACY_KEY));
});

test('migration is a no-op when there is no legacy key', async () => {
  const secrets = fakeSecrets();
  const legacy = fakeLegacy(undefined);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'no-legacy-key', hasStoredKey: false });
  assert.equal(secrets.entries.size, 0);
  assert.equal(legacy.state.clears, 0);
});

test('a blank legacy setting counts as no key and is left alone', async () => {
  const secrets = fakeSecrets();
  const legacy = fakeLegacy('   ');
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.equal(result.status, 'no-legacy-key');
  assert.equal(secrets.entries.size, 0);
});

test('a stored key wins and a leftover plain copy is cleared, not copied', async () => {
  const secrets = fakeSecrets(STORED_KEY);
  const legacy = fakeLegacy(LEGACY_KEY);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'already-stored', hasStoredKey: true });
  assert.equal(
    secrets.entries.get(GRADIUM_API_KEY_SECRET),
    STORED_KEY,
    'stored key is not overwritten by the plain copy',
  );
  assert.equal(legacy.state.value, undefined, 'plain copy cleared');
});

test('stored key with no legacy setting needs no cleanup', async () => {
  const secrets = fakeSecrets(STORED_KEY);
  const legacy = fakeLegacy(undefined);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.equal(result.status, 'already-stored');
  assert.equal(legacy.state.clears, 0);
});

test('when the copy fails the plain setting is kept for a retry', async () => {
  const secrets = fakeSecrets();
  secrets.failStore = true;
  const legacy = fakeLegacy(LEGACY_KEY);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'store-failed', hasStoredKey: false });
  assert.equal(legacy.state.value, LEGACY_KEY, 'legacy key not destroyed');
  assert.equal(legacy.state.clears, 0);
});

test('when clearing fails after a copy, the stored key still wins', async () => {
  const secrets = fakeSecrets();
  const legacy = fakeLegacy(LEGACY_KEY);
  legacy.state.failClear = true;
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'clear-failed', hasStoredKey: true });
  assert.equal(secrets.entries.get(GRADIUM_API_KEY_SECRET), LEGACY_KEY);
  // Next activation: stored key present, cleanup retried.
  legacy.state.failClear = false;
  const retry = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.equal(retry.status, 'already-stored');
  assert.equal(legacy.state.value, undefined);
});

test('an unreadable keychain touches nothing', async () => {
  const secrets = fakeSecrets();
  secrets.failGet = true;
  const legacy = fakeLegacy(LEGACY_KEY);
  const result = await migrateLegacyGradiumKey({ secrets, ...legacy });
  assert.deepEqual(result, { status: 'unreadable', hasStoredKey: false });
  assert.equal(legacy.state.value, LEGACY_KEY);
  assert.equal(secrets.entries.size, 0);
});

test('without SecretStorage nothing is read or cleared', async () => {
  const legacy = fakeLegacy(LEGACY_KEY);
  const result = await migrateLegacyGradiumKey({ ...legacy });
  assert.deepEqual(result, { status: 'unavailable', hasStoredKey: false });
  assert.equal(legacy.state.value, LEGACY_KEY);
});

test('pickGradiumKey: stored wins over env, blanks fall through', () => {
  assert.equal(pickGradiumKey(STORED_KEY, { GRADIUM_API_KEY: 'env-key' }), STORED_KEY);
  assert.equal(pickGradiumKey(undefined, { GRADIUM_API_KEY: ' env-key ' }), 'env-key');
  assert.equal(pickGradiumKey('  ', { GRADIUM_API_KEY: 'env-key' }), 'env-key');
  assert.equal(pickGradiumKey(undefined, {}), undefined);
  assert.equal(pickGradiumKey(undefined, { GRADIUM_API_KEY: '  ' }), undefined);
});

test('resolveGradiumKey reads the store, then the environment', async () => {
  const secrets = fakeSecrets(STORED_KEY);
  assert.equal(await resolveGradiumKey(secrets, {}), STORED_KEY);
  assert.equal(
    await resolveGradiumKey(fakeSecrets(), { GRADIUM_API_KEY: 'env-key' }),
    'env-key',
  );
  assert.equal(await resolveGradiumKey(undefined, {}), undefined);
  const locked = fakeSecrets(STORED_KEY);
  locked.failGet = true;
  assert.equal(
    await resolveGradiumKey(locked, { GRADIUM_API_KEY: 'env-key' }),
    'env-key',
    'a locked keychain falls back to the environment, never throws',
  );
});

test('storeGradiumKey trims, refuses blanks and reports failure', async () => {
  const secrets = fakeSecrets();
  assert.equal(await storeGradiumKey(secrets, `  ${STORED_KEY} `), true);
  assert.equal(secrets.entries.get(GRADIUM_API_KEY_SECRET), STORED_KEY);
  assert.equal(await storeGradiumKey(secrets, '   '), false);
  secrets.failStore = true;
  assert.equal(await storeGradiumKey(secrets, 'another-key'), false);
  assert.equal(secrets.entries.get(GRADIUM_API_KEY_SECRET), STORED_KEY);
});

test('clearGradiumKey deletes and reports failure', async () => {
  const secrets: ReturnType<typeof fakeSecrets> & GradiumSecretStoreLike =
    fakeSecrets(STORED_KEY);
  assert.equal(await clearGradiumKey(secrets), true);
  assert.equal(secrets.entries.size, 0);
  secrets.failDelete = true;
  assert.equal(await clearGradiumKey(secrets), false);
});
