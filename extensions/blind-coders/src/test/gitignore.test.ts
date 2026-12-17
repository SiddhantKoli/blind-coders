/**
 * Gitignore checker tests — the pure pattern matcher (negation,
 * directory patterns, `**`, anchored `/`, nested files), pattern
 * grouping, secret-path rules, git output parsers, spoken target
 * names, spoken answers in English and Hindi, and phrase parsing
 * with negations refused and neighbours (env files list, git
 * status, help) not hijacked. Plain node:test; the workspace and
 * stubbed-git wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPattern,
  displaySource,
  findTrackedSecrets,
  formatCheckAnswer,
  formatGitignoreSummary,
  formatNoGitignore,
  formatTrackedSecrets,
  groupPatterns,
  matchGitignore,
  normalizeSpokenTarget,
  parseCheckIgnoreVerbose,
  parseGitignore,
  parseLsFiles,
  secretPathReason,
} from '../gitignorePure';

const RULES = parseGitignore(
  [
    '# dependencies',
    'node_modules/',
    '*.log',
    '!keep.log',
    '.env',
    '/dist',
    'build/**',
    'docs/*.md',
    '**/temp',
    'src/**/generated',
    'file?.txt',
    '[abc].js',
    'logs/',
    '',
  ].join('\n'),
  '.gitignore',
);

test('parseGitignore skips comments and blanks, keeps line numbers', () => {
  assert.equal(RULES.length, 12);
  assert.equal(RULES[0].pattern, 'node_modules/');
  assert.equal(RULES[0].line, 2);
  assert.equal(RULES[0].dirOnly, true);
  const negation = RULES.find((rule) => rule.pattern === '!keep.log');
  assert.equal(negation?.negated, true);
  assert.equal(negation?.line, 4);
  const anchored = RULES.find((rule) => rule.pattern === '/dist');
  assert.equal(anchored?.anchored, true);
  assert.equal(anchored?.body, 'dist');
});

test('matcher: directory patterns ignore the folder and its contents', () => {
  assert.equal(matchGitignore(RULES, 'node_modules', true).ignored, true);
  assert.equal(matchGitignore(RULES, 'node_modules/foo/index.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'packages/app/node_modules/x.js').ignored, true);
  // A file that merely shares the name is not a directory match.
  assert.equal(matchGitignore(RULES, 'node_modules', false).ignored, false);
  assert.equal(matchGitignore(RULES, 'logs/app.txt').ignored, true);
  assert.equal(matchGitignore(RULES, 'src/auth.js').ignored, false);
});

test('matcher: negation un-ignores, last matching rule wins', () => {
  const keep = matchGitignore(RULES, 'keep.log');
  assert.equal(keep.ignored, false);
  assert.equal(keep.rule?.pattern, '!keep.log');
  assert.equal(keep.rule?.line, 4);
  assert.equal(matchGitignore(RULES, 'debug.log').ignored, true);
  assert.equal(matchGitignore(RULES, 'src/deep/debug.log').ignored, true);
  // A later plain rule re-ignores what an earlier negation freed.
  const reignored = parseGitignore('!keep.log\n*.log\n', '.gitignore');
  assert.equal(matchGitignore(reignored, 'keep.log').ignored, true);
});

test('matcher: anchored patterns only match at the root', () => {
  assert.equal(matchGitignore(RULES, 'dist').ignored, true);
  assert.equal(matchGitignore(RULES, 'dist/app.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'src/dist/app.js').ignored, false);
  assert.equal(matchGitignore(RULES, 'docs/readme.md').ignored, true);
  assert.equal(matchGitignore(RULES, 'docs/sub/readme.md').ignored, false);
  assert.equal(matchGitignore(RULES, 'src/docs/readme.md').ignored, false);
});

test('matcher: ** crosses directories, * and ? and classes do not', () => {
  assert.equal(matchGitignore(RULES, 'build/app.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'build/deep/nested/app.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'temp').ignored, true);
  assert.equal(matchGitignore(RULES, 'a/b/temp').ignored, true);
  assert.equal(matchGitignore(RULES, 'src/generated').ignored, true);
  assert.equal(matchGitignore(RULES, 'src/a/b/generated/x.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'other/generated').ignored, false);
  assert.equal(matchGitignore(RULES, 'file1.txt').ignored, true);
  assert.equal(matchGitignore(RULES, 'file12.txt').ignored, false);
  assert.equal(matchGitignore(RULES, 'a.js').ignored, true);
  assert.equal(matchGitignore(RULES, 'd.js').ignored, false);
  assert.equal(matchGitignore(RULES, '.env').ignored, true);
  assert.equal(matchGitignore(RULES, 'config/.env').ignored, true);
});

test('matcher: nested .gitignore only applies under its folder', () => {
  const rules = [
    ...parseGitignore('*.log\n', '.gitignore'),
    ...parseGitignore('secret.txt\n', 'sub/.gitignore'),
  ];
  const inside = matchGitignore(rules, 'sub/secret.txt');
  assert.equal(inside.ignored, true);
  assert.equal(inside.rule?.source, 'sub/.gitignore');
  assert.equal(matchGitignore(rules, 'secret.txt').ignored, false);
  assert.equal(matchGitignore(rules, 'other/secret.txt').ignored, false);
});

test('classifyPattern groups the common shapes', () => {
  assert.equal(classifyPattern('node_modules/'), 'dependencies');
  assert.equal(classifyPattern('vendor/'), 'dependencies');
  assert.equal(classifyPattern('.env'), 'secrets');
  assert.equal(classifyPattern('.env.*'), 'secrets');
  assert.equal(classifyPattern('*.pem'), 'secrets');
  assert.equal(classifyPattern('/dist'), 'build');
  assert.equal(classifyPattern('build/'), 'build');
  assert.equal(classifyPattern('*.log'), 'logs');
  assert.equal(classifyPattern('npm-debug.log*'), 'logs');
  assert.equal(classifyPattern('.DS_Store'), 'os');
  assert.equal(classifyPattern('Thumbs.db'), 'os');
  assert.equal(classifyPattern('.idea/'), 'editor');
  assert.equal(classifyPattern('__pycache__/'), 'caches');
  assert.equal(classifyPattern('coverage/'), 'coverage');
  assert.equal(classifyPattern('*.snap'), 'other');
});

test('groupPatterns orders groups, drops negations, dedupes', () => {
  const rules = parseGitignore(
    '*.log\nnode_modules/\n.env\n!keep.log\nnode_modules/\n.DS_Store\n',
    '.gitignore',
  );
  const groups = groupPatterns(rules);
  assert.deepEqual(
    groups.map((entry) => entry.group),
    ['dependencies', 'secrets', 'logs', 'os'],
  );
  assert.deepEqual(groups[0].patterns, ['node_modules/']);
});

test('summary speaks groups capped, with exceptions counted', () => {
  const rules = parseGitignore(
    [
      'node_modules/',
      'vendor/',
      '.env',
      '*.pem',
      '*.key',
      'id_rsa',
      'dist/',
      '*.log',
      '!keep.log',
      '.DS_Store',
    ].join('\n'),
    '.gitignore',
  );
  const spoken = formatGitignoreSummary(rules, 1);
  assert.match(spoken, /^Gitignore covers 10 patterns: dependencies 2 \(node_modules\/, vendor\/\)/);
  assert.match(spoken, /env and secrets 4 \(\.env, \*\.pem, \*\.key, and 1 more\)/);
  assert.match(spoken, /build output 1 \(dist\/\)/);
  assert.match(spoken, /logs 1 \(\*\.log\)/);
  assert.match(spoken, /OS files 1 \(\.DS_Store\)/);
  assert.match(spoken, /Plus 1 exception pattern starting with !\./);
  const hindi = formatGitignoreSummary(rules, 2, 'hi');
  assert.match(hindi, /2 gitignore files mein kul 10 patterns/);
  assert.match(hindi, /env aur secrets 4/);
  assert.match(formatGitignoreSummary([], 0), /no \.gitignore file/);
  assert.match(formatNoGitignore('hi'), /koi \.gitignore file nahi mili/);
});

test('secretPathReason flags names only, spares examples and public keys', () => {
  assert.equal(secretPathReason('.env'), 'env file');
  assert.equal(secretPathReason('config/.env.local'), 'env file');
  assert.equal(secretPathReason('.env.example'), undefined);
  assert.equal(secretPathReason('.env.sample'), undefined);
  assert.equal(secretPathReason('keys/id_rsa'), 'private key');
  assert.equal(secretPathReason('keys/id_rsa.pub'), undefined);
  assert.equal(secretPathReason('cert.pem'), 'key file');
  assert.equal(secretPathReason('service-account-prod.json'), 'credentials file');
  assert.equal(secretPathReason('src/auth.js'), undefined);
  assert.equal(secretPathReason('README.md'), undefined);
});

test('findTrackedSecrets caps the spoken list but counts all', () => {
  const tracked = [
    'src/auth.js',
    '.env',
    ...Array.from({ length: 10 }, (_, i) => `keys/key${i}.pem`),
  ];
  const result = findTrackedSecrets(tracked);
  assert.equal(result.total, 11);
  assert.equal(result.secrets.length, 8);
  assert.equal(result.checked, 12);
  const spoken = formatTrackedSecrets(result);
  assert.match(spoken, /^Warning: 11 secret-looking files are tracked by git: \.env/);
  assert.match(spoken, /and 3 more/);
  assert.match(spoken, /checked names only, never contents/);
  const clean = formatTrackedSecrets(findTrackedSecrets(['src/auth.js']));
  assert.match(clean, /^Good news: no secret-looking files are tracked/);
  assert.match(clean, /names of 1 tracked files only/);
  const hindi = formatTrackedSecrets(findTrackedSecrets(['.env']), 'hi');
  assert.match(hindi, /^Warning: 1 secret jaisi file git mein tracked hai: \.env/);
});

test('parseCheckIgnoreVerbose reads match, negation and non-match', () => {
  const hit = parseCheckIgnoreVerbose('.gitignore:4:.env\t.env\n');
  assert.deepEqual(hit, {
    ignored: true,
    negated: false,
    pattern: '.env',
    source: '.gitignore',
    line: 4,
    path: '.env',
  });
  const negated = parseCheckIgnoreVerbose('.gitignore:3:!keep.log\tkeep.log\n');
  assert.equal(negated?.ignored, false);
  assert.equal(negated?.negated, true);
  const miss = parseCheckIgnoreVerbose('::\tsrc/auth.js\n');
  assert.equal(miss?.ignored, false);
  assert.equal(miss?.pattern, undefined);
  const nested = parseCheckIgnoreVerbose('sub/.gitignore:1:secret.txt\tsub/secret.txt\n');
  assert.equal(nested?.source, 'sub/.gitignore');
  const windows = parseCheckIgnoreVerbose('C:/Users/x/.gitignore:2:*.log\ta.log\n');
  assert.equal(windows?.source, 'C:/Users/x/.gitignore');
  assert.equal(windows?.line, 2);
  assert.equal(parseCheckIgnoreVerbose(''), undefined);
  assert.equal(parseCheckIgnoreVerbose('fatal: not a git repository\n'), undefined);
});

test('parseLsFiles splits and trims', () => {
  assert.deepEqual(parseLsFiles('a.js\nsrc/b.js\n\n'), ['a.js', 'src/b.js']);
  assert.deepEqual(parseLsFiles(''), []);
});

test('normalizeSpokenTarget reads spoken names, refuses unsafe ones', () => {
  assert.equal(normalizeSpokenTarget('.env'), '.env');
  assert.equal(normalizeSpokenTarget('dot env'), '.env');
  assert.equal(normalizeSpokenTarget('env file'), '.env');
  assert.equal(normalizeSpokenTarget('the env file'), '.env');
  assert.equal(normalizeSpokenTarget('node_modules'), 'node_modules');
  assert.equal(normalizeSpokenTarget('node modules'), 'node_modules');
  assert.equal(normalizeSpokenTarget('auth dot js'), 'auth.js');
  assert.equal(normalizeSpokenTarget('src slash auth dot js'), 'src/auth.js');
  assert.equal(normalizeSpokenTarget('dist'), 'dist');
  assert.equal(normalizeSpokenTarget('dist/'), 'dist');
  assert.equal(normalizeSpokenTarget('--force'), undefined);
  assert.equal(normalizeSpokenTarget('../secret'), undefined);
  assert.equal(normalizeSpokenTarget('/etc/passwd'), undefined);
  assert.equal(normalizeSpokenTarget('a; rm -rf'), undefined);
  assert.equal(normalizeSpokenTarget(''), undefined);
});

test('formatCheckAnswer: yes, no, negation, tracked, estimate, hindi', () => {
  const yes = formatCheckAnswer({
    target: '.env',
    ignored: true,
    pattern: '.env',
    source: '.gitignore',
    line: 4,
  });
  assert.match(yes, /^Yes, \.env is ignored\. Pattern "\.env" in \.gitignore line 4/);
  const no = formatCheckAnswer({ target: 'src/auth.js', ignored: false });
  assert.match(no, /^No, src\/auth\.js is not ignored\. No gitignore pattern matches/);
  const negated = formatCheckAnswer({
    target: 'keep.log',
    ignored: false,
    negated: true,
    pattern: '!keep.log',
    source: '.gitignore',
    line: 3,
  });
  assert.match(negated, /explicitly un-ignores it/);
  const tracked = formatCheckAnswer({
    target: '.env',
    ignored: true,
    tracked: true,
    pattern: '.env',
    source: '.gitignore',
    line: 4,
  });
  assert.match(tracked, /^Careful: \.env is already tracked by git/);
  assert.match(tracked, /even though pattern "\.env" in \.gitignore line 4 matches/);
  const estimate = formatCheckAnswer({
    target: 'dist',
    ignored: true,
    pattern: '/dist',
    source: '.gitignore',
    line: 5,
    estimate: true,
    estimateReason: 'git is not available here',
  });
  assert.match(estimate, /^This is only an estimate, because git is not available here\. Yes, dist is ignored\./);
  const hindi = formatCheckAnswer(
    { target: '.env', ignored: true, pattern: '.env', source: '.gitignore', line: 4 },
    'hi',
  );
  assert.match(hindi, /^Haan, \.env ignored hai\. Pattern "\.env" \.gitignore ki line 4 par/);
  const hindiNo = formatCheckAnswer({ target: 'src/auth.js', ignored: false }, 'hi');
  assert.match(hindiNo, /^Nahi, src\/auth\.js ignored nahi hai\./);
});

test('displaySource shortens absolute and exclude paths', () => {
  assert.equal(displaySource('.gitignore'), '.gitignore');
  assert.equal(displaySource('sub/.gitignore'), 'sub/.gitignore');
  assert.equal(displaySource('/home/x/.config/git/ignore'), 'git/ignore');
  assert.equal(displaySource('/repo/.git/info/exclude'), '.git/info/exclude');
});

import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

test('phrases: check this file, named targets, committed wording', () => {
  assert.deepEqual(parseVoiceCommand('is this file ignored'), {
    type: 'gitignoreCheck',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is .env ignored'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is dot env ignored'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is the env file ignored'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('would node_modules be committed'), {
    type: 'gitignoreCheck',
    target: 'node_modules',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('would node modules be committed'), {
    type: 'gitignoreCheck',
    target: 'node_modules',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is dist ignored'), {
    type: 'gitignoreCheck',
    target: 'dist',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('does gitignore cover auth dot js'), {
    type: 'gitignoreCheck',
    target: 'auth.js',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('check if this file is ignored'), {
    type: 'gitignoreCheck',
    language: 'en',
  });
});

test('phrases: summary and tracked secrets, english and hindi', () => {
  assert.deepEqual(parseVoiceCommand('what does gitignore cover'), {
    type: 'gitignoreSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list ignore patterns'), {
    type: 'gitignoreSummary',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is anything secret tracked'), {
    type: 'gitignoreTrackedSecrets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('are any secrets tracked'), {
    type: 'gitignoreTrackedSecrets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('kya yeh file ignored hai'), {
    type: 'gitignoreCheck',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya .env ignored hai'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('.env ignored hai kya'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya node modules commit hoga'), {
    type: 'gitignoreCheck',
    target: 'node_modules',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('gitignore mein kya hai'), {
    type: 'gitignoreSummary',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('ignore patterns batao'), {
    type: 'gitignoreSummary',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya koi secret tracked hai'), {
    type: 'gitignoreTrackedSecrets',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('क्या कोई secret tracked है'), {
    type: 'gitignoreTrackedSecrets',
    language: 'hi',
  });
  // "or not?" is a question, not a negation.
  assert.deepEqual(parseVoiceCommand('kya .env ignored hai ya nahi'), {
    type: 'gitignoreCheck',
    target: '.env',
    language: 'hi',
  });
});

test('phrases: negations refused, neighbours not hijacked', () => {
  assert.equal(parseVoiceCommand('do not check gitignore').type, 'unknown');
  assert.equal(parseVoiceCommand('do not tell me if .env is ignored').type, 'unknown');
  assert.equal(parseVoiceCommand('gitignore mat batao').type, 'unknown');
  // Env neighbours keep their intents.
  assert.equal(parseVoiceCommand('list env files').type, 'listEnvFiles');
  assert.equal(
    parseVoiceCommand('what env files are in this project').type,
    'listEnvFiles',
  );
  assert.equal(parseVoiceCommand('list env keys').type, 'listEnvKeys');
  assert.equal(parseVoiceCommand('is database_url set').type, 'checkEnvKey');
  // Git neighbours keep their intents.
  assert.equal(parseVoiceCommand('git status').type, 'gitStatus');
  assert.equal(parseVoiceCommand('what changed').type, 'gitStatus');
  assert.equal(parseVoiceCommand('list branches').type, 'gitListBranches');
  // Help stays help, and teaches the gitignore phrases under git.
  assert.deepEqual(parseVoiceCommand('help with gitignore'), {
    type: 'help',
    topic: 'gitignore',
  });
  assert.equal(resolveHelpTopic('gitignore')?.id, 'git');
  assert.match(formatHelp('gitignore'), /is this file ignored/);
  assert.ok(formatHelp().length < 500, 'overview stays one utterance');
  assert.ok(formatHelp('git').length < 500, 'git topic stays one utterance');
});
