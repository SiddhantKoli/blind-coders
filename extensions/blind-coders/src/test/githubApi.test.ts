/**
 * Voice-GitHub pure-module unit tests — plain node:test, no VS Code
 * host, no network, no real token.
 *
 * The GitHub client tests use a MOCKED fetch (a fake token string,
 * never a real credential) and assert the exact requests the client
 * would send: URL, method, Authorization header and body. Nothing
 * here contacts github.com.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GitHubApiError,
  GitHubClient,
  buildPrTitleBody,
  formatConflictBlock,
  formatPrSummary,
  parseConflictMarkers,
  parseRepoSlug,
  prFilesToHunks,
  redactUrlCredentials,
  resolveConflictContent,
  safeWorkspaceRelativePath,
} from '../githubApi';

/** Fake token used ONLY by these tests — not a real credential. */
const MOCK_TOKEN = 'mock-token-for-tests-only';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('parseRepoSlug accepts https, ssh and git@ remotes', () => {
  assert.deepEqual(parseRepoSlug('https://github.com/SiddhantKoli/blind-coders.git'), {
    owner: 'SiddhantKoli',
    repo: 'blind-coders',
  });
  assert.deepEqual(parseRepoSlug('https://github.com/SiddhantKoli/blind-coders'), {
    owner: 'SiddhantKoli',
    repo: 'blind-coders',
  });
  assert.deepEqual(parseRepoSlug('git@github.com:SiddhantKoli/blind-coders.git'), {
    owner: 'SiddhantKoli',
    repo: 'blind-coders',
  });
  assert.deepEqual(parseRepoSlug('ssh://git@github.com/SiddhantKoli/blind-coders.git'), {
    owner: 'SiddhantKoli',
    repo: 'blind-coders',
  });
});

test('parseRepoSlug rejects non-GitHub and malformed remotes', () => {
  assert.equal(parseRepoSlug('https://gitlab.com/o/r.git'), undefined);
  assert.equal(parseRepoSlug('https://github.com/onlyowner'), undefined);
  assert.equal(parseRepoSlug('not a url'), undefined);
  assert.equal(parseRepoSlug(''), undefined);
});

test('buildPrTitleBody uses the first commit and lists the rest', () => {
  const { title, body } = buildPrTitleBody([
    'Add voice GitHub',
    'Fix hunk parser edge case',
  ]);
  assert.equal(title, 'Add voice GitHub');
  assert.equal(body, '- Add voice GitHub\n- Fix hunk parser edge case');
});

test('buildPrTitleBody prefers a spoken title and description', () => {
  const { title, body } = buildPrTitleBody(
    ['Add voice GitHub'],
    'Voice GitHub end to end',
    'Lets me create and review pull requests by voice.',
  );
  assert.equal(title, 'Voice GitHub end to end');
  assert.equal(body, 'Lets me create and review pull requests by voice.');
});

test('buildPrTitleBody with no commits and no spoken title is empty', () => {
  const { title, body } = buildPrTitleBody([]);
  assert.equal(title, '');
  assert.equal(body, '');
});

const CONFLICTED = [
  'const a = 1;',
  '<<<<<<< HEAD',
  'const b = 2;',
  'const c = 3;',
  '=======',
  'const b = 20;',
  '>>>>>>> feature',
  'const d = 4;',
  '<<<<<<< HEAD',
  'return a;',
  '=======',
  'return b;',
  '>>>>>>> feature',
  '',
].join('\n');

test('parseConflictMarkers finds both blocks with both sides', () => {
  const blocks = parseConflictMarkers(CONFLICTED);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0].ours, ['const b = 2;', 'const c = 3;']);
  assert.deepEqual(blocks[0].theirs, ['const b = 20;']);
  assert.deepEqual(blocks[1].ours, ['return a;']);
  assert.deepEqual(blocks[1].theirs, ['return b;']);
  assert.equal(blocks[0].startLine, 1);
  assert.equal(blocks[0].endLine, 6);
});

test('parseConflictMarkers finds nothing in a clean file', () => {
  assert.deepEqual(parseConflictMarkers('const a = 1;\nconst b = 2;\n'), []);
});

test('formatConflictBlock speaks both sides and the choice prompt', () => {
  const blocks = parseConflictMarkers(CONFLICTED);
  const spoken = formatConflictBlock(blocks[0], 'auth.ts', 2);
  assert.match(spoken, /Conflict 1 of 2 in auth\.ts/);
  assert.match(spoken, /Ours: const b = 2;/);
  assert.match(spoken, /Theirs: const b = 20;/);
  assert.match(spoken, /keep ours, keep theirs, or keep both/);
});

test('resolveConflictContent applies ours, theirs and both per block', () => {
  const resolved = resolveConflictContent(CONFLICTED, ['ours', 'theirs']);
  assert.equal(
    resolved,
    [
      'const a = 1;',
      'const b = 2;',
      'const c = 3;',
      'const d = 4;',
      'return b;',
      '',
    ].join('\n'),
  );
  const both = resolveConflictContent(CONFLICTED, ['both', 'both']);
  assert.match(both, /const b = 2;\nconst c = 3;\nconst b = 20;/);
  assert.match(both, /return a;\nreturn b;/);
});

test('resolveConflictContent leaves undecided blocks untouched', () => {
  const resolved = resolveConflictContent(CONFLICTED, ['ours']);
  assert.match(resolved, /<<<<<<< HEAD/);
  assert.match(resolved, /return a;/);
  assert.doesNotMatch(resolved, /const b = 20;/);
});

test('prFilesToHunks turns PR file patches into reviewable hunks', () => {
  const hunks = prFilesToHunks([
    {
      filename: 'src/auth.ts',
      patch:
        '@@ -10,2 +10,3 @@ function login(user) {\n' +
        '   const token = authenticate(user);\n' +
        '-  throw new Error("bad login");\n' +
        '+  log("bad login");\n' +
        '+  return null;\n',
    },
    { filename: 'logo.png' }, // Binary files have no patch: skipped.
  ]);
  assert.equal(hunks.length, 1);
  assert.equal(hunks[0].file, 'src/auth.ts');
  assert.equal(hunks[0].oldStart, 10);
  assert.equal(hunks[0].newCount, 3);
});

test('GitHub client creates a PR with the right request', async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.github.com/repos/o/r/pulls');
      assert.equal(init.method, 'POST');
      assert.equal(
        new Headers(init.headers).get('Authorization'),
        `Bearer ${MOCK_TOKEN}`,
      );
      assert.equal(
        new Headers(init.headers).get('Accept'),
        'application/vnd.github+json',
      );
      const body = JSON.parse(init.body as string);
      assert.equal(body.title, 'Voice GitHub');
      assert.equal(body.head, 'major-github');
      assert.equal(body.base, 'main');
      assert.equal(body.body, '- Add voice GitHub');
      return jsonResponse({
        number: 42,
        title: 'Voice GitHub',
        html_url: 'https://github.com/o/r/pull/42',
      });
    },
  );
  const client = new GitHubClient(MOCK_TOKEN);
  const created = await client.createPullRequest({
    owner: 'o',
    repo: 'r',
    head: 'major-github',
    base: 'main',
    title: 'Voice GitHub',
    body: '- Add voice GitHub',
  });
  assert.equal(created.number, 42);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('GitHub client merges with PUT and the merge method', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.github.com/repos/o/r/pulls/7/merge');
    assert.equal(init.method, 'PUT');
    assert.equal(JSON.parse(init.body as string).merge_method, 'merge');
    return jsonResponse({ merged: true, sha: 'abc123', message: 'Merged' });
  });
  const client = new GitHubClient(MOCK_TOKEN);
  const result = await client.mergePullRequest('o', 'r', 7);
  assert.equal(result.merged, true);
  assert.equal(result.sha, 'abc123');
});

test('GitHub client approves a review with the right event', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.github.com/repos/o/r/pulls/7/reviews');
    assert.equal(init.method, 'POST');
    const body = JSON.parse(init.body as string);
    assert.equal(body.event, 'APPROVE');
    return jsonResponse({ id: 9, state: 'APPROVED' });
  });
  const client = new GitHubClient(MOCK_TOKEN);
  const review = await client.createReview('o', 'r', 7, 'APPROVE');
  assert.equal(review.state, 'APPROVED');
});

test('GitHub client lists PR files across pages', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls += 1;
    if (calls === 1) {
      assert.match(url, /\/pulls\/7\/files\?per_page=100/);
      return new Response(JSON.stringify([{ filename: 'a.ts', patch: '@@ -1,1 +1,1 @@\n-a\n+b\n' }]), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          link: '<https://api.github.com/repos/o/r/pulls/7/files?per_page=100&page=2>; rel="next"',
        },
      });
    }
    return jsonResponse([{ filename: 'b.ts', patch: '@@ -1,1 +1,1 @@\n-c\n+d\n' }]);
  });
  const client = new GitHubClient(MOCK_TOKEN);
  const files = await client.listPullRequestFiles('o', 'r', 7);
  assert.equal(files.length, 2);
  assert.equal(files[1].filename, 'b.ts');
});

test('GitHub client errors carry status and message, never the token', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    jsonResponse({ message: 'Bad credentials' }, 401),
  );
  const client = new GitHubClient(MOCK_TOKEN);
  await assert.rejects(
    () => client.getPullRequest('o', 'r', 7),
    (err: unknown) => {
      assert.ok(err instanceof GitHubApiError);
      assert.equal((err as GitHubApiError).status, 401);
      assert.match((err as Error).message, /Bad credentials/);
      assert.doesNotMatch((err as Error).message, new RegExp(MOCK_TOKEN));
      return true;
    },
  );
});

test('formatPrSummary speaks state and mergeability', () => {
  const base = {
    number: 7,
    title: 'Voice GitHub',
    state: 'open',
    merged: false,
    mergeable: true,
    head: { ref: 'major-github' },
    base: { ref: 'main' },
    html_url: 'https://github.com/o/r/pull/7',
  };
  assert.match(formatPrSummary(base), /Pull request 7, Voice GitHub\. open and mergeable/);
  assert.match(formatPrSummary({ ...base, mergeable: false }), /has conflicts/);
  assert.match(formatPrSummary({ ...base, merged: true }), /merged/);
  assert.match(
    formatPrSummary({ ...base, mergeable: null }),
    /mergeability still being checked/,
  );
});

test('parseRepoSlug rejects path tricks in owner or repo', () => {
  assert.equal(parseRepoSlug('https://github.com/../etc.git'), undefined);
  assert.equal(parseRepoSlug('https://github.com/o/..git'), undefined);
  assert.equal(parseRepoSlug('https://github.com/o/%2e%2e.git'), undefined);
  assert.equal(parseRepoSlug('git@github.com:-o/r.git'), undefined);
  assert.deepEqual(parseRepoSlug('https://github.com/o/my.repo_1.git'), {
    owner: 'o',
    repo: 'my.repo_1',
  });
});

test('conflict parsing handles diff3 base sections and strict markers', () => {
  const diff3 = [
    '<<<<<<< HEAD',
    'ours line',
    '||||||| base',
    'base line',
    '=======',
    'theirs line',
    '>>>>>>> feature',
  ].join('\n');
  const blocks = parseConflictMarkers(diff3);
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].ours, ['ours line']);
  assert.equal(resolveConflictContent(diff3, ['ours']), 'ours line');
  assert.equal(resolveConflictContent(diff3, ['both']), 'ours line\ntheirs line');
  // Eight markers or glued labels are content, not conflicts.
  assert.deepEqual(parseConflictMarkers('<<<<<<<< HEAD\nx\n=======\ny\n>>>>>>>> f'), []);
  assert.deepEqual(parseConflictMarkers('<<<<<<<HEAD\nx\n=======\ny\n>>>>>>>f'), []);
});

test('safeWorkspaceRelativePath refuses escapes from the workspace', () => {
  assert.equal(safeWorkspaceRelativePath('src/auth.ts'), 'src/auth.ts');
  assert.equal(safeWorkspaceRelativePath('src/../auth.ts'), 'auth.ts');
  assert.equal(safeWorkspaceRelativePath('../secret.txt'), undefined);
  assert.equal(safeWorkspaceRelativePath('a/../../secret.txt'), undefined);
  assert.equal(safeWorkspaceRelativePath('/etc/passwd'), undefined);
  assert.equal(safeWorkspaceRelativePath('C:\\Windows\\win.ini'), undefined);
  assert.equal(safeWorkspaceRelativePath('..\\secret.txt'), undefined);
  assert.equal(safeWorkspaceRelativePath(''), undefined);
});

test('redactUrlCredentials strips embedded tokens from git output', () => {
  const out = redactUrlCredentials(
    "fatal: unable to access 'https://user:ghp_faketoken@github.com/o/r.git/'",
  );
  assert.doesNotMatch(out, /ghp_faketoken/);
  assert.match(out, /https:\/\/\*\*\*@github\.com/);
  assert.equal(
    redactUrlCredentials('https://github.com/o/r.git'),
    'https://github.com/o/r.git',
  );
});

test('GitHub client does not follow pagination to another origin', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response(JSON.stringify([{ filename: 'a.ts' }]), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        link: '<https://evil.example/repos/o/r/pulls/7/files?page=2>; rel="next"',
      },
    });
  });
  const client = new GitHubClient(MOCK_TOKEN);
  const files = await client.listPullRequestFiles('o', 'r', 7);
  assert.equal(files.length, 1);
  assert.equal(calls, 1);
});

test('GitHub client wraps pagination network failures', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  const client = new GitHubClient(MOCK_TOKEN);
  await assert.rejects(
    () => client.listPullRequestFiles('o', 'r', 7),
    (err: unknown) =>
      err instanceof GitHubApiError && /Could not reach GitHub/.test((err as Error).message),
  );
});
