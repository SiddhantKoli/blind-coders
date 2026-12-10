import assert from 'node:assert/strict';
import test from 'node:test';
import { requestMuseExplanation } from '../museExplain';

const settings = { apiKey: 'test-muse-key' };
const input = { code: 'const total = price * quantity;' };

test('Muse asks for a missing key without sending a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.match(await requestMuseExplanation({ apiKey: '  ' }, input), /Muse API key is needed/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse posts to the Responses API and reads the text from message content', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-muse-key');
    assert.equal(init.redirect, 'error');
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, 'muse-spark-1.3');
    assert.equal(body.input, input.code);
    assert.match(body.instructions, /plain language and 2 to 4 short sentences/);
    assert.match(body.instructions, /No Markdown or code blocks/);
    return new Response(JSON.stringify({ output: [
      { type: 'reasoning' },
      { type: 'message', content: [
        { type: 'output_text', text: 'It multiplies the price by the quantity.' },
        { type: 'output_text', text: 'It saves the result as the total.' },
      ] },
    ] }));
  });
  assert.equal(await requestMuseExplanation(settings, input),
    'It multiplies the price by the quantity. It saves the result as the total.');
});

for (const [status, message] of [[401, /rejected the API key/], [429, /rate limited/]] as const) {
  test(`Muse explains HTTP ${status} without exposing the response body`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(settings.apiKey, { status }));
    const answer = await requestMuseExplanation(settings, input);
    assert.match(answer, message);
    assert.ok(!answer.includes(settings.apiKey));
  });
}

test('Muse gives a spoken network error without exposing the fetch error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error(settings.apiKey);
  });
  const answer = await requestMuseExplanation(settings, input);
  assert.match(answer, /Could not reach Muse/);
  assert.ok(!answer.includes(settings.apiKey));
});

test('Muse aborts a stalled response after 30 seconds', async (t) => {
  const schedule = globalThis.setTimeout;
  const timer = t.mock.method(globalThis, 'setTimeout', (callback: () => void) => schedule(callback, 0));
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
    });
  });
  assert.match(await requestMuseExplanation(settings, input), /timed out after 30 seconds/);
  assert.equal(timer.mock.calls[0].arguments[1], 30_000);
});

test('Muse sends a bounded code excerpt and diagnostic with configured settings', async (t) => {
  const excerpt = 'x'.repeat(4000);
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://meta.example/v1/responses');
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, 'muse-test');
    assert.equal(body.input, `Diagnostic: Missing name\n\nCode:\n${excerpt}\n[Code truncated.]`);
    assert.match(body.instructions, /suggest a fix/);
    return new Response(JSON.stringify({ output_text: 'Declare the name before using it.' }));
  });
  const answer = await requestMuseExplanation(
    { ...settings, model: 'muse-test', baseUrl: 'https://meta.example/v1/' },
    { code: `${excerpt} OMITTED`, diagnostic: 'Missing name' },
  );
  assert.equal(answer, 'Only the first 4000 characters of code were sent. Declare the name before using it.');
});
