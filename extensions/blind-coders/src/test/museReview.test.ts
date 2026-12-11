import assert from 'node:assert/strict';
import test from 'node:test';
import {
  locateFixTarget,
  offsetToPosition,
  parseFixSuggestion,
  requestMuseFixSuggestion,
  requestMuseReview,
} from '../museExplain';

const settings = { apiKey: 'test-muse-key' };
const input = { code: 'const total = price * quantity;' };

test('Muse review posts a review task and reads the findings aloud', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, 'muse-spark-1.3');
    assert.equal(body.input, input.code);
    assert.match(body.instructions, /Review this code for bugs, security issues, and correctness/);
    assert.match(body.instructions, /how many findings you found/);
    assert.match(body.instructions, /plain language and 2 to 4 short sentences/);
    assert.match(body.instructions, /No Markdown or code blocks/);
    return new Response(JSON.stringify({ output_text: 'I found 1 finding. The total can overflow for large quantities.' }));
  });
  assert.equal(
    await requestMuseReview(settings, input),
    'I found 1 finding. The total can overflow for large quantities.',
  );
});

test('Muse review needs a key and sends nothing without one', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.match(await requestMuseReview({ apiKey: '  ' }, input), /Muse API key is needed/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse review reports a shortened file excerpt', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.match(body.input, /\[Code truncated\.\]$/);
    return new Response(JSON.stringify({ output_text: 'I found no findings.' }));
  });
  assert.equal(
    await requestMuseReview(settings, { code: 'x'.repeat(4001) }),
    'Only the first 4000 characters of code were sent. I found no findings.',
  );
});

test('Muse fix suggestion asks for JSON and parses the proposed fix', async (t) => {
  const fix = {
    summary: 'Add the missing semicolon.',
    oldText: 'const total = price * quantity',
    newText: 'const total = price * quantity;',
  };
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    const body = JSON.parse(init.body as string);
    assert.match(body.instructions, /Reply with only a JSON object/);
    assert.match(body.instructions, /"summary"/);
    assert.match(body.instructions, /"oldText"/);
    assert.match(body.instructions, /"newText"/);
    assert.match(body.instructions, /smallest change/);
    assert.equal(body.input, input.code);
    return new Response(JSON.stringify({ output_text: JSON.stringify(fix) }));
  });
  assert.deepEqual(await requestMuseFixSuggestion(settings, input), { ok: true, suggestion: fix });
});

test('Muse fix suggestion sends the diagnostic with the surrounding code', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.equal(body.input, "Diagnostic: 'user' is not defined\n\nCode:\nconst total = price * quantity;");
    assert.match(body.instructions, /fix for this diagnostic/);
    return new Response(JSON.stringify({
      output_text: JSON.stringify({ summary: 'Declare user first.', oldText: 'const total', newText: 'const user = 1;\nconst total' }),
    }));
  });
  const result = await requestMuseFixSuggestion(settings, { ...input, diagnostic: "'user' is not defined" });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.suggestion.summary, 'Declare user first.');
  }
});

test('Muse fix suggestion refuses free text it cannot apply', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ output_text: 'You should add a semicolon at the end.' })));
  const result = await requestMuseFixSuggestion(settings, input);
  assert.deepEqual(result, { ok: false, message: 'Muse did not return a fix I can apply. Ask again.' });
});

test('Muse fix suggestion needs a key and sends nothing without one', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.deepEqual(
    await requestMuseFixSuggestion({ apiKey: '' }, input),
    { ok: false, message: 'A Muse API key is needed for AI explanations. Use Set Muse API Key.' },
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse fix suggestion reports a rejected key without exposing it', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(settings.apiKey, { status: 401 }));
  const result = await requestMuseFixSuggestion(settings, input);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /rejected the API key/);
    assert.ok(!result.message.includes(settings.apiKey));
  }
});

test('parseFixSuggestion accepts bare JSON and fenced JSON', () => {
  const fix = { summary: 'Fix it.', oldText: 'a', newText: 'b' };
  assert.deepEqual(parseFixSuggestion(JSON.stringify(fix)), fix);
  assert.deepEqual(parseFixSuggestion(`\`\`\`json\n${JSON.stringify(fix)}\n\`\`\``), fix);
});

test('parseFixSuggestion rejects missing fields and no-op fixes', () => {
  assert.equal(parseFixSuggestion('not json'), undefined);
  assert.equal(parseFixSuggestion(JSON.stringify({ summary: 'x', oldText: 'a' })), undefined);
  assert.equal(parseFixSuggestion(JSON.stringify({ summary: ' ', oldText: 'a', newText: 'b' })), undefined);
  assert.equal(parseFixSuggestion(JSON.stringify({ summary: 'x', oldText: 'a', newText: 'a' })), undefined);
  assert.equal(parseFixSuggestion(JSON.stringify({ summary: 'x', oldText: 1, newText: 'b' })), undefined);
});

test('locateFixTarget needs exactly one match', () => {
  const text = 'line one\nline two\nline three\n';
  assert.deepEqual(locateFixTarget(text, 'line two'), { start: 9, end: 17 });
  assert.equal(locateFixTarget(text, 'missing'), undefined);
  assert.equal(locateFixTarget(text, 'line'), undefined);
  assert.equal(locateFixTarget(text, ''), undefined);
});

test('offsetToPosition counts lines and columns', () => {
  assert.deepEqual(offsetToPosition('ab\ncd\nef', 0), { line: 0, character: 0 });
  assert.deepEqual(offsetToPosition('ab\ncd\nef', 2), { line: 0, character: 2 });
  assert.deepEqual(offsetToPosition('ab\ncd\nef', 3), { line: 1, character: 0 });
  assert.deepEqual(offsetToPosition('ab\ncd\nef', 6), { line: 2, character: 0 });
  assert.deepEqual(offsetToPosition('ab\ncd\nef', 99), { line: 2, character: 2 });
});
