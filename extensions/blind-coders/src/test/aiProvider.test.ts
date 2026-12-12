import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_API_KEY_SECRET,
  MUSE_API_KEY_SECRET,
  aiUnavailableMessage,
  resolveAiSettings,
  selectAiProvider,
} from '../aiProvider';
import { AI_KEY_NEEDED, AI_OFF_MESSAGE } from '../museExplain';

test('auto picks Gemini first, then Muse, then nothing', () => {
  assert.equal(selectAiProvider('auto', true, true), 'gemini');
  assert.equal(selectAiProvider('auto', true, false), 'gemini');
  assert.equal(selectAiProvider('auto', false, true), 'muse');
  assert.equal(selectAiProvider('auto', false, false), undefined);
  assert.equal(selectAiProvider(undefined, true, false), 'gemini');
  assert.equal(selectAiProvider('nonsense', false, true), 'muse');
});

test('a pinned provider never silently switches brains', () => {
  assert.equal(selectAiProvider('gemini', true, true), 'gemini');
  assert.equal(selectAiProvider('gemini', false, true), undefined);
  assert.equal(selectAiProvider('muse', true, true), 'muse');
  assert.equal(selectAiProvider('muse', true, false), undefined);
});

test('off disables AI answers even with both keys set', () => {
  assert.equal(selectAiProvider('off', true, true), undefined);
  assert.equal(selectAiProvider(' OFF ', true, true), undefined);
});

function fakeSecrets(values: Record<string, string | undefined>) {
  const reads: string[] = [];
  return {
    reads,
    get: async (name: string) => {
      reads.push(name);
      return values[name];
    },
  };
}

function fakeConfig(values: Record<string, string | undefined> = {}) {
  return { get: <T>(key: string) => values[key] as T | undefined };
}

test('resolve reads the Gemini key first and returns Gemini settings', async () => {
  const secrets = fakeSecrets({
    [GEMINI_API_KEY_SECRET]: ' gemini-key ',
    [MUSE_API_KEY_SECRET]: 'muse-key',
  });
  const resolution = await resolveAiSettings(
    secrets,
    fakeConfig({ geminiModel: 'gemini-test' }),
    {},
  );
  assert.deepEqual(secrets.reads, [GEMINI_API_KEY_SECRET, MUSE_API_KEY_SECRET]);
  assert.deepEqual(resolution, {
    settings: { provider: 'gemini', apiKey: 'gemini-key', model: 'gemini-test' },
  });
});

test('resolve falls back to Muse settings when only a Muse key is set', async () => {
  const secrets = fakeSecrets({ [MUSE_API_KEY_SECRET]: 'muse-key' });
  const resolution = await resolveAiSettings(
    secrets,
    fakeConfig({ museModel: 'muse-test', museBaseUrl: 'https://meta.example/v1' }),
    {},
  );
  assert.deepEqual(resolution, {
    settings: {
      provider: 'muse',
      apiKey: 'muse-key',
      model: 'muse-test',
      baseUrl: 'https://meta.example/v1',
    },
  });
});

test('resolve accepts the GEMINI_API_KEY environment fallback', async () => {
  const resolution = await resolveAiSettings(
    fakeSecrets({}),
    fakeConfig(),
    { GEMINI_API_KEY: ' env-key ' },
  );
  assert.deepEqual(resolution, {
    settings: { provider: 'gemini', apiKey: 'env-key', model: undefined },
  });
});

test('a stored Gemini key wins over the environment', async () => {
  const resolution = await resolveAiSettings(
    fakeSecrets({ [GEMINI_API_KEY_SECRET]: 'stored-key' }),
    fakeConfig(),
    { GEMINI_API_KEY: 'env-key' },
  );
  assert.deepEqual(resolution, {
    settings: { provider: 'gemini', apiKey: 'stored-key', model: undefined },
  });
});

test('resolve reports none, off and unreadable distinctly', async () => {
  assert.deepEqual(
    await resolveAiSettings(fakeSecrets({}), fakeConfig(), {}),
    { problem: 'none' },
  );
  const offSecrets = fakeSecrets({ [GEMINI_API_KEY_SECRET]: 'gemini-key' });
  assert.deepEqual(
    await resolveAiSettings(offSecrets, fakeConfig({ aiProvider: 'off' }), {}),
    { problem: 'off' },
  );
  assert.deepEqual(offSecrets.reads, []);
  const broken = {
    get: async () => {
      throw new Error('keyring locked');
    },
  };
  assert.deepEqual(
    await resolveAiSettings(broken, fakeConfig(), {}),
    { problem: 'unreadable' },
  );
  assert.deepEqual(
    await resolveAiSettings(undefined, fakeConfig({ aiProvider: 'gemini' }), {}),
    { problem: 'none' },
  );
});

test('unavailable messages point at the free Gemini key first', () => {
  assert.equal(aiUnavailableMessage('none'), AI_KEY_NEEDED);
  assert.match(aiUnavailableMessage('none'), /free Gemini API key/);
  assert.equal(aiUnavailableMessage('off'), AI_OFF_MESSAGE);
  assert.match(aiUnavailableMessage('unreadable'), /secure storage/);
});
