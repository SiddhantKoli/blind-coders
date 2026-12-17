/**
 * AI selection explain / fix preview unit tests — plain node:test, no
 * VS Code host, no mic, and NO live AI: every provider call below is
 * a mocked `fetch`, for the Muse settings and for the Gemini
 * settings alike, so the suite never touches the network or a key.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countTestCases,
  formatRewritePreview,
  formatSelectionExplanation,
  formatTestsPreview,
  rewriteProblem,
  rewriteSizeAllowed,
  spokenLineCount,
} from '../aiSelectionPure';
import {
  parseRewriteSuggestion,
  requestAiSelectionRewrite,
} from '../museExplain';
import { parseVoiceCommand } from '../parser';
import { clearAllPendingConfirms, setPendingConfirm } from '../pendingConfirm';

// --- Pure preview rules ---------------------------------------------------

test('rewriteProblem refuses empty, identical and runaway replacements', () => {
  assert.match(rewriteProblem('a();', '  ') ?? '', /empty/);
  assert.match(rewriteProblem('a();', 'a();') ?? '', /identical/);
  assert.match(
    rewriteProblem('a();', 'x'.repeat(5000)) ?? '',
    /far larger/,
  );
  assert.equal(rewriteProblem('a();', 'b();'), undefined);
  // Error handling legitimately grows a one-liner into a try/catch.
  assert.equal(
    rewriteProblem('load();', 'try {\n  load();\n} catch (e) {\n  log(e);\n}'),
    undefined,
  );
  assert.equal(rewriteSizeAllowed('x'.repeat(100), 'y'.repeat(1300)), true);
  assert.equal(rewriteSizeAllowed('x'.repeat(100), 'y'.repeat(1301)), false);
});

test('spokenLineCount does not count a trailing newline as a line', () => {
  assert.equal(spokenLineCount(''), 0);
  assert.equal(spokenLineCount('one'), 1);
  assert.equal(spokenLineCount('one\n'), 1);
  assert.equal(spokenLineCount('one\ntwo\nthree'), 3);
});

test('rewrite preview speaks summary, line counts and confirm phrases', () => {
  const spoken = formatRewritePreview(
    'simplify',
    'Replaced the loop with a sum.',
    'let s = 0;\nfor (const n of xs) s += n;',
    'const s = xs.reduce((a, n) => a + n, 0);',
    false,
  );
  assert.match(spoken, /Preview, simplified code: Replaced the loop/);
  assert.match(spoken, /2 lines become 1 line\./);
  // Short replacements are read out in full.
  assert.match(spoken, /The new code is: const s = xs\.reduce/);
  assert.match(spoken, /Nothing is changed yet/);
  assert.match(spoken, /Say confirm preview, or yes/);
  assert.match(spoken, /Say cancel preview, or no/);
});

test('long rewrite previews are counted, not read out, and say when replaced', () => {
  const spoken = formatRewritePreview(
    'errorHandling',
    'Wrapped the load in try catch.',
    'load();',
    `try {\n${'  step();\n'.repeat(40)}} catch (e) { log(e); }`,
    true,
  );
  assert.match(spoken, /^This replaces the earlier AI preview\./);
  assert.match(spoken, /Preview, error handling:/);
  assert.doesNotMatch(spoken, /The new code is/);
});

test('countTestCases counts node:test, it and pytest cases only', () => {
  assert.equal(
    countTestCases("test('a', () => {});\nit('b', () => {});\n"),
    2,
  );
  assert.equal(countTestCases('def test_add():\n    assert add(1, 1) == 2\n'), 1);
  assert.equal(countTestCases('const latest = run(); // testing'), 0);
});

test('tests preview names function, file, cases and source honestly', () => {
  const spoken = formatTestsPreview(
    'add',
    'math.test.js',
    "test('a', () => {});\ntest('b', () => {});\n",
    'Gemini',
    false,
  );
  assert.match(spoken, /Gemini wrote tests for add, 2 test cases, 2 lines/);
  assert.match(spoken, /to go in math\.test\.js/);
  assert.match(spoken, /Nothing is written yet/);
  const sketch = formatTestsPreview(
    'add',
    'math.test.js',
    'no cases here',
    'The deterministic test sketch',
    true,
  );
  assert.match(sketch, /replaces the earlier AI preview/);
  assert.match(sketch, /could not count the test cases/);
});

test('selection explanation names the lines it is about', () => {
  assert.equal(
    formatSelectionExplanation(3, 5, 'It adds the numbers.'),
    'Selected code, lines 3 to 5. It adds the numbers.',
  );
  assert.equal(
    formatSelectionExplanation(3, 3, 'It adds.'),
    'Selected code, line 3. It adds.',
  );
});

// --- Rewrite request parsing (mocked fetch only) --------------------------

test('parseRewriteSuggestion accepts bare and fenced JSON, refuses prose', () => {
  assert.deepEqual(
    parseRewriteSuggestion('{"summary":"Simpler.","newText":"b();"}'),
    { summary: 'Simpler.', newText: 'b();' },
  );
  assert.deepEqual(
    parseRewriteSuggestion('```json\n{"summary":"S.","newText":"b();"}\n```'),
    { summary: 'S.', newText: 'b();' },
  );
  assert.equal(parseRewriteSuggestion('Just simplify it like this.'), undefined);
  // An empty replacement would delete the selection: never a preview.
  assert.equal(
    parseRewriteSuggestion('{"summary":"S.","newText":"  "}'),
    undefined,
  );
  assert.equal(parseRewriteSuggestion('{"newText":"b();"}'), undefined);
});

test('simplify rewrite posts JSON instructions to the mocked Muse endpoint', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://api.meta.ai/v1/responses');
    const body = JSON.parse(init.body as string);
    assert.match(body.instructions, /Simplify this code without changing what it does/);
    assert.match(body.instructions, /only a JSON object/);
    assert.equal(body.input, 'if (x) { return true; } else { return false; }');
    return new Response(JSON.stringify({
      output_text: '{"summary":"Returns x directly.","newText":"return x;"}',
    }));
  });
  const result = await requestAiSelectionRewrite(
    { apiKey: 'test-muse-key' },
    'simplify',
    'if (x) { return true; } else { return false; }',
  );
  assert.deepEqual(result, {
    ok: true,
    suggestion: { summary: 'Returns x directly.', newText: 'return x;' },
  });
});

test('error-handling rewrite uses the mocked Gemini endpoint, never live', async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init: RequestInit) => {
      assert.match(String(url), /generativelanguage\.googleapis\.com/);
      const body = JSON.parse(init.body as string);
      const instructions = body.systemInstruction.parts[0].text as string;
      assert.match(instructions, /Add error handling to this code/);
      assert.match(instructions, /instead of swallowing them/);
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: '{"summary":"Wrapped it.","newText":"try { load(); } catch (e) { log(e); }"}',
            }],
          },
        }],
      }));
    },
  );
  const result = await requestAiSelectionRewrite(
    { provider: 'gemini', apiKey: 'test-gemini-key' },
    'errorHandling',
    'load();',
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.deepEqual(result, {
    ok: true,
    suggestion: {
      summary: 'Wrapped it.',
      newText: 'try { load(); } catch (e) { log(e); }',
    },
  });
});

test('unusable rewrite reply is a spoken error naming the provider', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ output_text: 'Wrap it in try catch.' })));
  const result = await requestAiSelectionRewrite(
    { apiKey: 'test-muse-key' },
    'errorHandling',
    'load();',
  );
  assert.deepEqual(result, {
    ok: false,
    message: 'Muse did not return a rewrite I can preview. Ask again.',
  });
});

test('rewrite with no key sends nothing', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  const result = await requestAiSelectionRewrite(
    { provider: 'gemini', apiKey: '  ' },
    'simplify',
    'a();',
  );
  assert.equal(result.ok, false);
  assert.equal(fetchMock.mock.callCount(), 0);
});

// --- Voice phrases --------------------------------------------------------

test('english AI selection phrases route to their intents', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('explain the selection'), { type: 'explainSelection' });
  assert.deepEqual(parseVoiceCommand('explain selected code'), { type: 'explainSelection' });
  assert.deepEqual(parseVoiceCommand('what does the selected code do'), { type: 'explainSelection' });
  assert.deepEqual(parseVoiceCommand('simplify the selection'), { type: 'simplifySelection' });
  assert.deepEqual(parseVoiceCommand('make this code simpler'), { type: 'simplifySelection' });
  assert.deepEqual(parseVoiceCommand('add error handling'), { type: 'addErrorHandling' });
  assert.deepEqual(parseVoiceCommand('add error handling to this function'), { type: 'addErrorHandling' });
  assert.deepEqual(parseVoiceCommand('preview tests for this function'), { type: 'generateTestsPreview' });
  assert.deepEqual(parseVoiceCommand('confirm preview'), { type: 'confirmAiPreview' });
  assert.deepEqual(parseVoiceCommand('cancel preview'), { type: 'cancelAiPreview' });
  // Neighbouring phrases keep their existing meanings.
  assert.deepEqual(parseVoiceCommand('explain this function'), { type: 'explainFunction' });
  assert.deepEqual(parseVoiceCommand('generate tests for this function'), { type: 'generateTests' });
  assert.deepEqual(parseVoiceCommand('read selection'), { type: 'readSelection' });
});

test('hindi and hinglish AI selection phrases route to their intents', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('चुना हुआ कोड समझाओ'), { type: 'explainSelection' });
  assert.deepEqual(parseVoiceCommand('सेलेक्शन आसान करो'), { type: 'simplifySelection' });
  assert.deepEqual(parseVoiceCommand('एरर हैंडलिंग जोड़ो'), { type: 'addErrorHandling' });
  assert.deepEqual(parseVoiceCommand('इस फंक्शन के टेस्ट पहले दिखाओ'), { type: 'generateTestsPreview' });
  assert.deepEqual(parseVoiceCommand('प्रीव्यू पक्का करो'), { type: 'confirmAiPreview' });
  assert.deepEqual(parseVoiceCommand('प्रीव्यू रद्द करो'), { type: 'cancelAiPreview' });
  assert.deepEqual(parseVoiceCommand('selection samjhao'), { type: 'explainSelection' });
  assert.deepEqual(parseVoiceCommand('code saral karo'), { type: 'simplifySelection' });
  assert.deepEqual(parseVoiceCommand('error handling jodo'), { type: 'addErrorHandling' });
  assert.deepEqual(parseVoiceCommand('test preview dikhao'), { type: 'generateTestsPreview' });
  assert.deepEqual(parseVoiceCommand('preview pakka karo'), { type: 'confirmAiPreview' });
  assert.deepEqual(parseVoiceCommand('preview mat lagao'), { type: 'cancelAiPreview' });
});

test('bare yes/no answer a pending AI preview, in english and hindi', () => {
  clearAllPendingConfirms();
  setPendingConfirm('aiPreview');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmAiPreview' });
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmAiPreview' });
    assert.deepEqual(parseVoiceCommand('haan preview lagao'), { type: 'confirmAiPreview' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelAiPreview' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelAiPreview' });
    assert.deepEqual(parseVoiceCommand('preview radd karo'), { type: 'cancelAiPreview' });
  } finally {
    clearAllPendingConfirms();
  }
});
