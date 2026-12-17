/**
  * Preview reader unit tests — plain node:test, no VS Code host, no API
  * key, no mic. Fetch checks run against a local HTTP server on
  * 127.0.0.1, never the network. Run with: npm run test:unit
  * (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'node:http';
import {
  PreviewFetchError,
  clearLastPage,
  fetchPageHtml,
  formatButtons,
  formatHeadings,
  formatLinks,
  formatMissingAlt,
  formatPageSummary,
  getLastPage,
  parsePageAccessibility,
  setLastPage,
} from '../previewReader';

const SAMPLE_PAGE = `<!doctype html>
<html lang="en">
<head><title>My App &amp; Friends</title>
<style>.hidden { display: none; }</style>
<script>document.write('<h1>Not a real heading</h1>');</script>
</head>
<body>
<header><nav><a href="/home">Home</a><a href="/docs">Docs</a></nav></header>
<main>
<h1>Welcome to My App</h1>
<h2>Getting started</h2>
<h2>Features</h2>
<h3>Voice control</h3>
<h3>Keyboard shortcuts</h3>
<p>Some text with a <a href="/more">learn more</a> link.</p>
<button>Save</button>
<button aria-label="Close dialog">×</button>
<input type="submit" value="Send">
<img src="/logo.png" alt="Company logo">
<img src="/hero.jpg" alt="">
<img src="/banner.jpg">
<img src="/photo.png">
</main>
<footer><a href="/privacy">Privacy</a></footer>
</body>
</html>`;

const URL = 'http://127.0.0.1:9/preview';

test('parser finds title, landmarks, headings, buttons, links and images', () => {
  const page = parsePageAccessibility(SAMPLE_PAGE, URL);
  assert.equal(page.title, 'My App & Friends');
  assert.deepEqual(page.landmarks, ['header', 'navigation', 'main', 'footer']);
  assert.deepEqual(page.headings, [
    { level: 1, text: 'Welcome to My App' },
    { level: 2, text: 'Getting started' },
    { level: 2, text: 'Features' },
    { level: 3, text: 'Voice control' },
    { level: 3, text: 'Keyboard shortcuts' },
  ]);
  assert.deepEqual(page.buttons, ['Save', 'Close dialog', 'Send']);
  assert.deepEqual(page.links, [
    { text: 'Home', href: '/home' },
    { text: 'Docs', href: '/docs' },
    { text: 'learn more', href: '/more' },
    { text: 'Privacy', href: '/privacy' },
  ]);
  assert.equal(page.images.length, 4);
  // Empty alt counts as present; missing alt attribute does not.
  assert.equal(page.images.filter((img) => img.alt === undefined).length, 2);
  assert.equal(page.images[1].alt, '');
});

test('parser ignores script and style content and comments', () => {
  const page = parsePageAccessibility(
    '<!-- <h1>Hidden</h1> --><script>var h = "<h1>Fake</h1>";</script>' +
      '<style>h1 { color: red; }</style><h1>Real</h1>',
    URL,
  );
  assert.deepEqual(page.headings, [{ level: 1, text: 'Real' }]);
});

test('parser decodes entities and reads role landmarks', () => {
  const page = parsePageAccessibility(
    '<div role="search"><h1>Fish &amp; Chips</h1></div>' +
      '<div role="region" aria-label="Results"><button>Go &gt; now</button></div>',
    URL,
  );
  assert.deepEqual(page.landmarks, ['search', 'region: Results']);
  assert.deepEqual(page.headings, [{ level: 1, text: 'Fish & Chips' }]);
  assert.deepEqual(page.buttons, ['Go > now']);
});

test('summary speaks the counts from the brief', () => {
  const page = parsePageAccessibility(SAMPLE_PAGE, URL);
  const spoken = formatPageSummary(page);
  assert.match(spoken, /Page: My App & Friends\./);
  assert.match(spoken, /5 headings, 3 buttons, 4 links, 4 images, 2 images missing alt text\./);
  assert.match(spoken, /Landmarks: header, navigation, main, footer\./);
  assert.match(spoken, /read the headings/);
  assert.match(spoken, /which images are missing alt text/);
});

test('summary says so when a page has nothing to navigate', () => {
  const page = parsePageAccessibility(
    '<html><head><title>Empty</title></head><body><div id="root"></div></body></html>',
    URL,
  );
  const spoken = formatPageSummary(page);
  assert.match(spoken, /0 headings, 0 buttons, 0 links, 0 images\./);
  assert.match(spoken, /may render with JavaScript/);
});

test('navigation formatters list items and cap long lists', () => {
  const page = parsePageAccessibility(SAMPLE_PAGE, URL);
  assert.match(formatHeadings(page), /Headings: 1\. level 1: Welcome to My App/);
  assert.match(formatHeadings(page), /5\. level 3: Keyboard shortcuts\./);
  assert.equal(formatButtons(page), 'Buttons: 1. Save, 2. Close dialog, 3. Send.');
  assert.match(formatLinks(page), /Links: 1\. Home, 2\. Docs, 3\. learn more, 4\. Privacy\./);
  assert.equal(
    formatMissingAlt(page),
    '2 images missing alt text: 1. banner.jpg, 2. photo.png.',
  );

  const empty = parsePageAccessibility('<html><body></body></html>', URL);
  assert.equal(formatHeadings(empty), 'No headings on this page.');
  assert.equal(formatButtons(empty), 'No buttons on this page.');
  assert.equal(formatLinks(empty), 'No links on this page.');
  assert.equal(formatMissingAlt(empty), 'No images on this page.');
  const withAlt = parsePageAccessibility(
    '<html><body><img src="/a.png" alt="A"></body></html>',
    URL,
  );
  assert.equal(formatMissingAlt(withAlt), 'All images on this page have alt text.');
});

test('last-page state remembers the page just read', () => {
  clearLastPage();
  assert.equal(getLastPage(), undefined);
  const page = parsePageAccessibility(SAMPLE_PAGE, URL);
  setLastPage(page);
  assert.equal(getLastPage(), page);
  clearLastPage();
  assert.equal(getLastPage(), undefined);
});

// --- Fetch checks against a local server ------------------------------------

function startServer(): Promise<{ server: http.Server; base: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/page') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(SAMPLE_PAGE);
      } else if (req.url === '/json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
      } else if (req.url === '/redirect') {
        res.writeHead(302, { location: '/page' });
        res.end();
      } else if (req.url === '/loop') {
        res.writeHead(302, { location: '/loop' });
        res.end();
      } else if (req.url === '/slow') {
        // Never answers; the caller's timeout must fire.
      } else {
        res.writeHead(404, { 'content-type': 'text/html' });
        res.end('<h1>Not found</h1>');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address ? address.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

test('fetch returns HTML, follows redirects, and parses it', async () => {
  const { server, base } = await startServer();
  try {
    const html = await fetchPageHtml(`${base}/redirect`);
    assert.match(html, /Welcome to My App/);
    const page = parsePageAccessibility(html, `${base}/redirect`);
    assert.equal(page.headings.length, 5);
  } finally {
    server.close();
  }
});

test('fetch failure cases carry their own kind', async () => {
  const { server, base } = await startServer();
  try {
    await assert.rejects(fetchPageHtml(`${base}/missing`), (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.equal(err.kind, 'httpError');
      assert.equal(err.status, 404);
      return true;
    });
    await assert.rejects(fetchPageHtml(`${base}/json`), (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.equal(err.kind, 'notHtml');
      return true;
    });
    await assert.rejects(fetchPageHtml(`${base}/loop`, { maxRedirects: 2 }), (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.equal(err.kind, 'tooManyRedirects');
      return true;
    });
    await assert.rejects(
      fetchPageHtml(`${base}/slow`, { timeoutMs: 50 }),
      (err: unknown) => {
        assert.ok(err instanceof PreviewFetchError);
        assert.equal(err.kind, 'timeout');
        return true;
      },
    );
    await assert.rejects(fetchPageHtml('not a url'), (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.equal(err.kind, 'invalidUrl');
      return true;
    });
    await assert.rejects(fetchPageHtml('ftp://example.com/file'), (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.equal(err.kind, 'invalidUrl');
      return true;
    });
  } finally {
    server.close();
  }
});

test('fetch to a closed port reports unreachable', async () => {
  const { server, base } = await startServer();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await assert.rejects(fetchPageHtml(`${base}/page`), (err: unknown) => {
    assert.ok(err instanceof PreviewFetchError);
    assert.equal(err.kind, 'unreachable');
    return true;
  });
});

test('parser survives out-of-range entities and decodes only once', () => {
  const page = parsePageAccessibility(
    '<title>a &amp;lt; b &#x110000; &#0; c</title><h1>Hi</h1>',
    URL,
  );
  assert.match(page.title ?? '', /a &lt; b/);
  assert.equal(page.headings.length, 1);
});

test('data-href does not masquerade as href, self-closing script keeps the page', () => {
  const page = parsePageAccessibility(
    '<script src="app.js"/><h1>Still here</h1><a data-href="/fake" href="/real">Real</a>',
    URL,
  );
  assert.deepEqual(page.headings, [{ level: 1, text: 'Still here' }]);
  assert.deepEqual(page.links, [{ text: 'Real', href: '/real' }]);
});

test('fetch errors never speak URL credentials', async () => {
  await assert.rejects(
    () => fetchPageHtml('http://user:secretpass@127.0.0.1:9/'),
    (err: unknown) => {
      assert.ok(err instanceof PreviewFetchError);
      assert.doesNotMatch((err as Error).message, /secretpass/);
      return true;
    },
  );
});

test('prototype keys are not landmarks or entities', () => {
  // Regression: role="constructor", a <constructor> tag and
  // &constructor; resolved through Object.prototype and were spoken
  // as "function Object() { [native code] }".
  const page = parsePageAccessibility(
    '<title>a &constructor; b</title><constructor>hi</constructor>' +
      '<div role="__proto__">x</div><main>Body</main>',
    URL,
  );
  assert.deepEqual(page.landmarks, ['main']);
  assert.match(page.title ?? '', /&constructor;/);
  assert.doesNotMatch(formatPageSummary(page), /function Object/);
});
