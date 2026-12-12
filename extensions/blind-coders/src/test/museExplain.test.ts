import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_KEY_NEEDED,
  NO_PRIOR_MUSE_EXPLANATION,
  clearMuseFollowUpContext,
  hasMuseFollowUpContext,
  isAiErrorMessage,
  requestMuseAppBuild,
  requestMuseExplanation,
  requestMuseFixSuggestion,
  requestMuseFollowUp,
  parseFixSuggestion,
  requestMuseTests,
} from '../museExplain';

const appBuildTemplate = {
  label: 'login page',
  files: [
    { path: 'login.html', description: 'the page itself' },
    { path: 'login.css', description: 'the look' },
    { path: 'login.js', description: 'the sign-in check' },
  ],
};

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

test('Muse follow-up with no prior explanation sends nothing', async (t) => {
  clearMuseFollowUpContext();
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.equal(await requestMuseFollowUp(settings, 'Why is it slow?'), NO_PRIOR_MUSE_EXPLANATION);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(hasMuseFollowUpContext(), false);
});

test('Muse follow-up with no question sends nothing', async (t) => {
  clearMuseFollowUpContext();
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.match(await requestMuseFollowUp(settings, '   '), /Say a follow-up question/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse follow-up sends the prior explanation and code as context', async (t) => {
  clearMuseFollowUpContext();
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    if (body.input === input.code) {
      return new Response(JSON.stringify({ output_text: 'It multiplies the price by the quantity.' }));
    }
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    assert.match(body.input, /Previous explanation: It multiplies the price by the quantity\./);
    assert.match(body.input, /Code:\nconst total = price \* quantity;/);
    assert.match(body.input, /Follow-up question: Why is it slow\?/);
    assert.match(body.instructions, /Answer the follow-up question/);
    assert.match(body.instructions, /previous explanation and code as context/);
    return new Response(JSON.stringify({ output_text: 'It is not slow; it is one multiplication.' }));
  });
  assert.equal(await requestMuseExplanation(settings, input),
    'It multiplies the price by the quantity.');
  assert.equal(hasMuseFollowUpContext(), true);
  assert.equal(await requestMuseFollowUp(settings, 'Why is it slow?'),
    'It is not slow; it is one multiplication.');
});

test('Muse follow-ups chain: the latest answer becomes the new context', async (t) => {
  clearMuseFollowUpContext();
  const inputs: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    inputs.push(body.input);
    const answer = inputs.length === 1 ? 'First answer.' : 'Second answer.';
    return new Response(JSON.stringify({ output_text: answer }));
  });
  assert.equal(await requestMuseExplanation(settings, input), 'First answer.');
  assert.equal(await requestMuseFollowUp(settings, 'And then?'), 'Second answer.');
  assert.equal(await requestMuseFollowUp(settings, 'What about edge cases?'), 'Second answer.');
  assert.match(inputs[2], /Previous explanation: Second answer\./);
  assert.match(inputs[2], /Follow-up question: What about edge cases\?/);
  assert.doesNotMatch(inputs[2], /First answer/);
});

test('Muse follow-up failure keeps the prior explanation as context', async (t) => {
  clearMuseFollowUpContext();
  let calls = 0;
  const inputs: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    calls += 1;
    const body = JSON.parse(init.body as string);
    inputs.push(body.input);
    if (calls === 1) {
      return new Response(JSON.stringify({ output_text: 'Original answer.' }));
    }
    if (calls === 2) {
      return new Response(settings.apiKey, { status: 401 });
    }
    return new Response(JSON.stringify({ output_text: 'Retry answer.' }));
  });
  assert.equal(await requestMuseExplanation(settings, input), 'Original answer.');
  assert.match(await requestMuseFollowUp(settings, 'Why?'), /rejected the API key/);
  assert.equal(await requestMuseFollowUp(settings, 'Why?'), 'Retry answer.');
  assert.match(inputs[2], /Previous explanation: Original answer\./);
});

test('Muse follow-up answer never leaks the API key', async (t) => {
  clearMuseFollowUpContext();
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response(JSON.stringify({ output_text: `The key is ${settings.apiKey}.` }));
  });
  assert.equal(await requestMuseExplanation(settings, input), 'The key is [redacted].');
  assert.equal(await requestMuseFollowUp(settings, 'Say it again'), 'The key is [redacted].');
});

test('Muse follow-up context can be cleared', async (t) => {
  clearMuseFollowUpContext();
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response(JSON.stringify({ output_text: 'An answer.' }));
  });
  assert.equal(await requestMuseExplanation(settings, input), 'An answer.');
  assert.equal(hasMuseFollowUpContext(), true);
  clearMuseFollowUpContext();
  assert.equal(hasMuseFollowUpContext(), false);
  assert.equal(await requestMuseFollowUp(settings, 'Why?'), NO_PRIOR_MUSE_EXPLANATION);
});

test('Muse test generation asks for tests and returns the code only', async (t) => {
  const code = 'function add(a, b) {\n  return a + b;\n}';
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, 'muse-spark-1.3');
    assert.equal(body.input, code);
    assert.match(body.instructions, /Generate tests for the function add/);
    assert.match(body.instructions, /node:test/);
    assert.match(body.instructions, /Return only the test file contents/);
    return new Response(JSON.stringify({
      output_text: "import test from 'node:test';\ntest('add works', () => {});",
    }));
  });
  assert.deepEqual(
    await requestMuseTests(settings, { code, name: 'add', language: 'javascript' }),
    { code: "import test from 'node:test';\ntest('add works', () => {});\n" },
  );
});

test('Muse test generation unwraps a fenced code block and asks for pytest in Python', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.match(body.instructions, /pytest/);
    return new Response(JSON.stringify({
      output_text: '```python\ndef test_add():\n    assert add(1, 2) == 3\n```',
    }));
  });
  assert.deepEqual(
    await requestMuseTests(settings, { code: 'def add(a, b):', name: 'add', language: 'python' }),
    { code: 'def test_add():\n    assert add(1, 2) == 3\n' },
  );
});

test('Muse test generation reports a missing key without sending a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.deepEqual(
    await requestMuseTests({ apiKey: '' }, { code: 'x', name: 'add', language: 'javascript' }),
    { error: 'A Muse API key is needed for AI explanations. Use Set Muse API Key.' },
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse test generation reports a rejected key and a prose answer as errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(settings.apiKey, { status: 401 }));
  assert.deepEqual(
    await requestMuseTests(settings, { code: 'x', name: 'add', language: 'javascript' }),
    { error: 'Muse rejected the API key. Use Set Muse API Key to replace it.' },
  );
});

test('Muse test generation rejects a prose answer instead of writing it as tests', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ output_text: 'Sure, here is how testing works in general.' })));
  assert.deepEqual(
    await requestMuseTests(settings, { code: 'x', name: 'add', language: 'javascript' }),
    { error: 'Muse returned no test code.' },
  );});
test('Muse answers a question about retrieved code instead of explaining it', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.match(body.instructions, /^Answer this question about the code\./);
    assert.equal(
      body.input,
      'Question: where do we handle login?\n\nRelevant code:\nfunction login(user) {',
    );
    assert.doesNotMatch(body.instructions, /suggest a fix/);
    return new Response(JSON.stringify({ output_text: 'Login lives in auth.js.' }));
  });
  assert.equal(
    await requestMuseExplanation(settings, {
      code: 'function login(user) {',
      question: 'where do we handle login?',
    }),
    'Login lives in auth.js.',
  );
});
test('Muse app build asks for JSON file contents and returns the answer', async (t) => {
  const payload = '{"login.html": "<!DOCTYPE html>", "login.css": "x {}", "login.js": "var x = 1;"}';
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer ' + settings.apiKey);
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, 'muse-spark-1.3');
    assert.match(body.instructions, /Reply with ONLY a JSON object/);
    assert.match(body.instructions, /login\.html/);
    assert.match(body.instructions, /login\.css/);
    assert.match(body.instructions, /login\.js/);
    return new Response(JSON.stringify({ output_text: payload }));
  });
  assert.equal(await requestMuseAppBuild(settings, appBuildTemplate), payload);
});

test('Muse app build returns undefined without a key and sends no request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.equal(await requestMuseAppBuild({ apiKey: '  ' }, appBuildTemplate), undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test('Muse app build returns undefined on HTTP errors, bad URLs and network failures', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(settings.apiKey, { status: 401 }));
  const answer = await requestMuseAppBuild(settings, appBuildTemplate);
  assert.equal(answer, undefined);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(await requestMuseAppBuild({ ...settings, baseUrl: 'not a url' }, appBuildTemplate), undefined);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error(settings.apiKey);
  });
  assert.equal(await requestMuseAppBuild(settings, appBuildTemplate), undefined);
});

test('Muse app build returns undefined when Muse answers with nothing usable', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ output_text: '  ' })));
  assert.equal(await requestMuseAppBuild(settings, appBuildTemplate), undefined);
});

test('Muse base URL query/fragment are dropped and /responses is not doubled', async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    urls.push(url.href);
    return new Response(JSON.stringify({ output_text: 'ok' }));
  });
  await requestMuseExplanation(
    { ...settings, baseUrl: 'https://meta.example/v1?api_key=should-not-ride#frag' },
    input,
  );
  await requestMuseExplanation(
    { ...settings, baseUrl: 'https://meta.example/v1/responses/' },
    input,
  );
  assert.deepEqual(urls, [
    'https://meta.example/v1/responses',
    'https://meta.example/v1/responses',
  ]);
});

test('a fix that deletes lines (empty newText) parses', () => {
  const fix = parseFixSuggestion(
    JSON.stringify({ summary: 'Remove the dead line.', oldText: 'dead();\n', newText: '' }),
  );
  assert.equal(fix?.newText, '');
  assert.equal(fix?.summary, 'Remove the dead line.');
});

const geminiSettings = { provider: 'gemini' as const, apiKey: 'test-gemini-key' };

function geminiAnswer(text: string): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
  }));
}

test('Gemini asks for a missing key without sending a request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  assert.match(
    await requestMuseExplanation({ provider: 'gemini', apiKey: '  ' }, input),
    /Gemini API key is needed/,
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test('Gemini posts to generateContent with the key header and reads the parts', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
    );
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('x-goog-api-key'), 'test-gemini-key');
    assert.equal(new Headers(init.headers).get('Authorization'), null);
    assert.equal(init.redirect, 'error');
    const body = JSON.parse(init.body as string);
    assert.match(body.systemInstruction.parts[0].text, /plain language and 2 to 4 short sentences/);
    assert.equal(body.contents[0].role, 'user');
    assert.equal(body.contents[0].parts[0].text, input.code);
    assert.equal(body.generationConfig, undefined);
    return new Response(JSON.stringify({
      candidates: [{
        content: { parts: [
          { text: 'It multiplies the price by the quantity. ' },
          { text: 'It saves the result as the total.' },
        ] },
        finishReason: 'STOP',
      }],
    }));
  });
  assert.equal(await requestMuseExplanation(geminiSettings, input),
    'It multiplies the price by the quantity. It saves the result as the total.');
});

test('Gemini uses the configured model in the URL', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /\/models\/gemini-2\.5-flash:generateContent$/);
    return geminiAnswer('It multiplies.');
  });
  assert.equal(
    await requestMuseExplanation({ ...geminiSettings, model: 'gemini-2.5-flash' }, input),
    'It multiplies.',
  );
});

test('Gemini explains a free-tier 429 without exposing the response body', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(geminiSettings.apiKey, { status: 429 }));
  const answer = await requestMuseExplanation(geminiSettings, input);
  assert.match(answer, /Gemini free-tier limit reached/);
  assert.ok(!answer.includes(geminiSettings.apiKey));
});

for (const status of [400, 401, 403] as const) {
  test(`Gemini explains a rejected key on HTTP ${status}`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      new Response(geminiSettings.apiKey, { status }));
    const answer = await requestMuseExplanation(geminiSettings, input);
    assert.match(answer, /Gemini rejected the API key/);
    assert.ok(!answer.includes(geminiSettings.apiKey));
  });
}

test('Gemini gives a spoken network error without exposing the fetch error', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error(geminiSettings.apiKey);
  });
  const answer = await requestMuseExplanation(geminiSettings, input);
  assert.match(answer, /Could not reach Gemini/);
  assert.ok(!answer.includes(geminiSettings.apiKey));
});

test('Gemini reports a blocked answer and an empty answer in spoken form', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    promptFeedback: { blockReason: 'SAFETY' },
  })));
  assert.match(await requestMuseExplanation(geminiSettings, input), /Gemini declined to answer/);
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [] }, finishReason: 'STOP' }],
  })));
  assert.match(await requestMuseExplanation(geminiSettings, input), /Gemini returned no explanation/);
});

test('Gemini answer never leaks the API key', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    geminiAnswer(`The key ${geminiSettings.apiKey} multiplies things.`));
  const answer = await requestMuseExplanation(geminiSettings, input);
  assert.ok(!answer.includes(geminiSettings.apiKey));
  assert.match(answer, /\[redacted\]/);
});

test('Gemini fix suggestion asks for JSON and parses the suggestion', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    return geminiAnswer(JSON.stringify({
      summary: 'Use a constant for the rate.',
      oldText: 'const total = price * quantity;',
      newText: 'const total = price * quantity * RATE;',
    }));
  });
  const result = await requestMuseFixSuggestion(geminiSettings, input);
  assert.deepEqual(result, {
    ok: true,
    suggestion: {
      summary: 'Use a constant for the rate.',
      oldText: 'const total = price * quantity;',
      newText: 'const total = price * quantity * RATE;',
    },
  });
});

test('Gemini app build returns the JSON answer and undefined on rate limit', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    return geminiAnswer('{"login.html": "<html></html>"}');
  });
  assert.equal(
    await requestMuseAppBuild(geminiSettings, appBuildTemplate),
    '{"login.html": "<html></html>"}',
  );
  t.mock.method(globalThis, 'fetch', async () => new Response('slow down', { status: 429 }));
  assert.equal(await requestMuseAppBuild(geminiSettings, appBuildTemplate), undefined);
});

test('AI error messages are recognised for both providers', () => {
  assert.equal(isAiErrorMessage(AI_KEY_NEEDED), true);
  assert.equal(isAiErrorMessage('Gemini free-tier limit reached. Wait a little and try again.'), true);
  assert.equal(isAiErrorMessage('Gemini rejected the API key. Use Set Gemini API Key to replace it.'), true);
  assert.equal(isAiErrorMessage('Could not reach Gemini. Check your network connection.'), true);
  assert.equal(isAiErrorMessage('Muse has rate limited this request. Try again later.'), true);
  assert.equal(isAiErrorMessage('Could not reach Muse. Check your network connection and Muse Base URL setting.'), true);
  assert.equal(isAiErrorMessage('The code signs in a user.'), false);
  assert.equal(isAiErrorMessage('Gemini is a constellation; this code draws it.'), true);
});
