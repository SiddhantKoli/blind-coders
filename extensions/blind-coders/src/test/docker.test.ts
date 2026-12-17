/**
 * Dockerfile reader tests — the static parser (multi-stage AS,
 * continuations, comments, heredocs, JSON-array CMD), the spoken
 * explain / base-image / ports answers, the capped warning check,
 * and the hard rule that ENV/ARG values are never spoken: fake
 * secrets are fed through every formatter and the parsed shape
 * itself and asserted absent. Phrase parsing in English and
 * Hindi, negations refused, neighbours (explain query/cron/regex,
 * list env keys) not hijacked. Plain node:test; the editor wiring
 * is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkDockerfile,
  formatDockerBaseImage,
  formatDockerCheck,
  formatDockerExplain,
  formatDockerNoEditor,
  formatDockerPorts,
  formatNotDockerfile,
  isDockerfileName,
  isSecretLookingName,
  parseDockerfile,
} from '../dockerPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const SECRET = 'fake-secret-value-xyz789';

const MULTI_STAGE = [
  '# build stage',
  'ARG NODE_VERSION=20',
  `ARG API_TOKEN=${SECRET}`,
  'FROM node:${NODE_VERSION}-alpine AS builder',
  'WORKDIR /app',
  'COPY package.json package-lock.json ./',
  'RUN npm ci',
  'COPY . .',
  'RUN npm run build',
  'FROM node:20-alpine',
  'WORKDIR /app',
  `ENV NODE_ENV=production DATABASE_URL=postgres://user:${SECRET}@db/app`,
  'COPY --from=builder /app/dist ./dist',
  'EXPOSE 3000 9229/tcp',
  'USER node',
  'ENTRYPOINT ["node"]',
  'CMD ["dist/server.js"]',
].join('\n');

test('filenames: Dockerfile, Dockerfile.* and *.dockerfile only', () => {
  for (const name of [
    'Dockerfile',
    'dockerfile',
    'Dockerfile.dev',
    'Dockerfile.prod',
    'app.dockerfile',
    '/workspace/Dockerfile',
    'C:\\work\\api.dockerfile',
  ]) {
    assert.equal(isDockerfileName(name), true, name);
  }
  for (const name of [
    'docker-compose.yml',
    'Dockerfilex',
    'mydockerfile',
    'app.ts',
    '.dockerignore',
  ]) {
    assert.equal(isDockerfileName(name), false, name);
  }
});

test('explain: multi-stage shape, env names only, secrets nowhere', () => {
  const spoken = formatDockerExplain(MULTI_STAGE, 'Dockerfile');
  assert.match(spoken, /^Dockerfile is a 2-stage Docker build\./);
  assert.match(spoken, /Stage 1, named builder, builds on node:20-alpine/);
  assert.match(spoken, /copies package\.json and package-lock\.json to \.\//);
  assert.match(spoken, /copies the whole build context to \./);
  assert.match(spoken, /env keys, names only: NODE_ENV and DATABASE_URL/);
  assert.match(spoken, /copies \/app\/dist from stage builder to \.\/dist/);
  assert.match(spoken, /exposes ports 3000 and 9229\/tcp/);
  assert.match(spoken, /runs as user node/);
  assert.match(spoken, /entrypoint: node; command: dist\/server\.js/);
  // The hard rule, in speech and in the parsed shape itself.
  assert.ok(!spoken.includes(SECRET), 'secret not spoken');
  assert.ok(!spoken.includes('postgres://'), 'env value not spoken');
  const parsed = parseDockerfile(MULTI_STAGE);
  assert.ok(
    !JSON.stringify(parsed).includes(SECRET),
    'secret not stored in the parse',
  );
  assert.equal(parsed.stages.length, 2);
  assert.equal(parsed.stages[0].name, 'builder');
  // Non-secret global ARG default resolves the base image; the
  // secret-looking one keeps no default at all.
  assert.equal(parsed.globalArgs[0].defaultValue, '20');
  assert.equal(parsed.globalArgs[1].defaultValue, undefined);
  assert.equal(parsed.globalArgs[1].secretLooking, true);
});

test('base image and ports answer narrowly', () => {
  assert.match(
    formatDockerBaseImage(MULTI_STAGE, 'Dockerfile'),
    /2 stages — builder: node:20-alpine; stage 2: node:20-alpine\. The final image builds on node:20-alpine\./,
  );
  assert.equal(
    formatDockerPorts(MULTI_STAGE, 'Dockerfile'),
    'Dockerfile exposes ports 3000 and 9229/tcp.',
  );
  const single = 'FROM python:3.12-slim\nEXPOSE 8000-8002/udp ${PORT}\nUSER app\nCMD ["python", "app.py"]';
  assert.equal(
    formatDockerBaseImage(single, 'app.dockerfile'),
    'app.dockerfile uses base image python:3.12-slim.',
  );
  assert.match(
    formatDockerPorts(single, 'app.dockerfile'),
    /exposes ports 8000-8002\/udp and \$\{PORT\}\./,
  );
  // Earlier-stage ports are noted, not claimed for the final image.
  const staged = [
    'FROM node:20 AS builder',
    'EXPOSE 5173',
    'FROM node:20-alpine',
    'EXPOSE 3000',
    'USER node',
    'CMD ["node", "s.js"]',
  ].join('\n');
  assert.match(
    formatDockerPorts(staged, 'Dockerfile'),
    /exposes port 3000\. Earlier stages also exposed 5173, which are not in the final image\./,
  );
  const none = 'FROM scratch\nCOPY app /app\nUSER 1000\nCMD ["/app"]';
  assert.match(
    formatDockerPorts(none, 'Dockerfile'),
    /exposes no ports\. The base image may still expose some/,
  );
});

test('parser: continuations, comments, heredocs, platform, JSON copy', () => {
  const src = [
    '# syntax=docker/dockerfile:1',
    'FROM --platform=linux/amd64 debian:12 AS base',
    'RUN apt-get update \\',
    '    # install tools',
    '    && apt-get install -y --no-install-recommends curl \\',
    '    && rm -rf /var/lib/apt/lists/*',
    'RUN <<EOF',
    'echo building',
    'FROM fake:latest',
    'EOF',
    'COPY ["src file.txt", "/app/"]',
    'USER app',
    'CMD ["curl", "--version"]',
  ].join('\n');
  const parsed = parseDockerfile(src);
  assert.equal(parsed.stages.length, 1, 'heredoc FROM is not a stage');
  assert.equal(parsed.stages[0].platform, 'linux/amd64');
  assert.equal(parsed.stages[0].runs.length, 2);
  assert.equal(parsed.stages[0].copies[0].sources[0], 'src file.txt');
  // The continued apt-get line is one run, and it is clean.
  assert.deepEqual(checkDockerfile(parsed), []);
  assert.match(
    formatDockerExplain(src, 'Dockerfile'),
    /for platform linux\/amd64/,
  );
});

test('parser: ENV forms, legacy form, quoted values, names only', () => {
  const src = [
    'FROM alpine:3.19',
    'ENV GREETING="hello world" PLAIN=one',
    'ENV LEGACY the rest is the value',
    `ENV SESSION_SECRET=${SECRET}`,
    'USER nobody',
    'CMD ["sh"]',
  ].join('\n');
  const parsed = parseDockerfile(src);
  assert.deepEqual(parsed.stages[0].envKeys, [
    'GREETING',
    'PLAIN',
    'LEGACY',
    'SESSION_SECRET',
  ]);
  assert.ok(!JSON.stringify(parsed).includes(SECRET));
  assert.ok(!JSON.stringify(parsed).includes('hello world'));
  const warnings = checkDockerfile(parsed);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].kind, 'secretName');
  assert.equal(warnings[0].line, 4);
});

test('secret-looking names: segments, not substrings', () => {
  for (const name of [
    'API_KEY',
    'API_TOKEN',
    'AWS_SECRET_ACCESS_KEY',
    'DB_PASSWORD',
    'SESSION_SECRET',
    'clientSecret',
    'PRIVATE_KEY',
  ]) {
    assert.equal(isSecretLookingName(name), true, name);
  }
  for (const name of ['AUTHOR', 'MONKEY', 'TOKENIZER', 'NODE_ENV', 'PORT']) {
    assert.equal(isSecretLookingName(name), false, name);
  }
});

test('check: every warning kind, capped, values never spoken', () => {
  const bad = [
    'FROM ubuntu',
    'RUN apt-get update && apt-get install -y curl',
    'COPY . .',
    'RUN pip install -r requirements.txt',
    `ENV SECRET_KEY=${SECRET}`,
    `ARG AWS_SECRET_ACCESS_KEY=${SECRET}`,
    'EXPOSE 8000',
    `CMD python app.py --token ${SECRET}`,
  ].join('\n');
  const warnings = checkDockerfile(parseDockerfile(bad));
  assert.deepEqual(
    warnings.map((warning) => warning.kind),
    [
      'noTag',
      'rootUser',
      'aptHygiene',
      'broadCopy',
      'secretName',
      'secretName',
      'shellCommand',
    ],
  );
  const spoken = formatDockerCheck(bad, 'Dockerfile.dev');
  assert.match(spoken, /^Dockerfile check of Dockerfile\.dev: 7 warnings found\./);
  assert.match(spoken, /base image ubuntu has no tag/);
  assert.match(spoken, /no USER instruction, so the container may run as root/);
  assert.match(spoken, /no cleanup of the apt lists .* and no --no-install-recommends/);
  assert.match(spoken, /whole build context is copied before the dependency install on line 4/);
  assert.match(spoken, /ENV name SECRET_KEY looks like a secret/);
  assert.match(spoken, /CMD is in shell form/);
  assert.ok(!spoken.includes(SECRET), 'secret not spoken in check');
  const explained = formatDockerExplain(bad, 'Dockerfile.dev');
  assert.match(explained, /command: python app\.py --token redacted/);
  assert.ok(!explained.includes(SECRET), 'secret not spoken in explain');
});

test('check: latest, digest, scratch, registry port, explicit root', () => {
  const kinds = (src: string) =>
    checkDockerfile(parseDockerfile(src)).map((warning) => warning.kind);
  assert.deepEqual(
    kinds('FROM node:latest\nUSER node\nCMD ["node"]'),
    ['latestTag'],
  );
  assert.deepEqual(
    kinds('FROM node@sha256:abc123\nUSER node\nCMD ["node"]'),
    [],
    'digest-pinned is fine',
  );
  assert.deepEqual(kinds('FROM scratch\nUSER 1000\nCMD ["/app"]'), []);
  // A registry port is not a tag.
  assert.deepEqual(
    kinds('FROM localhost:5000/myapp\nUSER app\nCMD ["run"]'),
    ['noTag'],
  );
  assert.deepEqual(
    kinds('FROM localhost:5000/myapp:1.2\nUSER app\nCMD ["run"]'),
    [],
  );
  const root = checkDockerfile(
    parseDockerfile('FROM alpine:3.19\nUSER root\nCMD ["sh"]'),
  );
  assert.equal(root[0].kind, 'rootUser');
  assert.equal(root[0].explicitRoot, true);
  assert.equal(root[0].line, 2);
  // Unresolved variable base is not judged.
  assert.deepEqual(
    kinds('ARG BASE\nFROM ${BASE}\nUSER app\nCMD ["run"]'),
    [],
  );
});

test('check: clean file, broad copy after install, stage inheritance', () => {
  const clean = [
    'FROM node:20-alpine AS builder',
    'WORKDIR /app',
    'COPY package.json ./',
    'RUN npm ci',
    'COPY . .',
    'RUN npm run build',
    'FROM builder',
    'EXPOSE 3000',
    'USER node',
    'CMD ["node", "dist/server.js"]',
  ].join('\n');
  assert.match(
    formatDockerCheck(clean, 'Dockerfile'),
    /^No warnings in Dockerfile\. I checked base image tags/,
  );
  // FROM <stage> inherits user/ports/cmd from that stage.
  const inherited = [
    'FROM node:20-alpine AS base',
    'EXPOSE 3000',
    'USER node',
    'CMD ["node", "s.js"]',
    'FROM base',
    'COPY app.js ./',
  ].join('\n');
  assert.deepEqual(checkDockerfile(parseDockerfile(inherited)), []);
  assert.match(
    formatDockerPorts(inherited, 'Dockerfile'),
    /exposes port 3000\./,
  );
});

test('check: warnings capped with the rest counted', () => {
  const lines = ['FROM ubuntu:latest'];
  for (let i = 0; i < 12; i += 1) {
    lines.push(`ENV SECRET_${i}=${SECRET}`);
  }
  lines.push('CMD run it');
  const spoken = formatDockerCheck(lines.join('\n'), 'Dockerfile');
  assert.match(spoken, /warnings found\./);
  assert.match(spoken, /And \d+ more warnings\./);
  assert.ok(!spoken.includes(SECRET));
});

test('no FROM, wrong file and no editor say so honestly', () => {
  assert.match(
    formatDockerExplain('# just a comment\n', 'Dockerfile'),
    /has no FROM instruction/,
  );
  assert.match(
    formatNotDockerfile('app.ts'),
    /^app\.ts is not a Dockerfile/,
  );
  assert.match(formatDockerNoEditor(), /^No file is open\. Open a Dockerfile/);
  assert.match(formatDockerNoEditor('hi'), /कोई फाइल खुली नहीं है/);
});

test('hindi answers for explain, base, ports and check', () => {
  assert.match(
    formatDockerExplain(MULTI_STAGE, 'Dockerfile', 'hi'),
    /2-stage Docker build है/,
  );
  assert.match(
    formatDockerExplain(MULTI_STAGE, 'Dockerfile', 'hi'),
    /env keys सिर्फ़ नाम से: NODE_ENV और DATABASE_URL/,
  );
  assert.match(
    formatDockerBaseImage(MULTI_STAGE, 'Dockerfile', 'hi'),
    /आख़िरी image node:20-alpine पर बनती है/,
  );
  assert.match(
    formatDockerPorts(MULTI_STAGE, 'Dockerfile', 'hi'),
    /ports expose करता है: 3000 और 9229\/tcp/,
  );
  const check = formatDockerCheck(MULTI_STAGE, 'Dockerfile', 'hi');
  assert.match(check, /1 warning मिलीं/);
  assert.match(check, /API_TOKEN secret जैसा लगता है/);
  assert.ok(!check.includes(SECRET));
});

test('phrases: english and hindi intents', () => {
  const cases: Array<[string, string, string]> = [
    ['explain this dockerfile', 'explainDockerfile', 'en'],
    ['what does this dockerfile do', 'explainDockerfile', 'en'],
    ['what base image does this use', 'dockerBaseImage', 'en'],
    ['what base image does this dockerfile use', 'dockerBaseImage', 'en'],
    ['what ports does this expose', 'dockerPorts', 'en'],
    ['which ports does this dockerfile expose', 'dockerPorts', 'en'],
    ['check this dockerfile', 'checkDockerfile', 'en'],
    ['dockerfile samjhao', 'explainDockerfile', 'hi'],
    ['is dockerfile ko samjhao', 'explainDockerfile', 'hi'],
    ['डॉकरफाइल समझाओ', 'explainDockerfile', 'hi'],
    ['base image kya hai', 'dockerBaseImage', 'hi'],
    ['is dockerfile ka base image kya hai', 'dockerBaseImage', 'hi'],
    ['kaunse ports expose hain', 'dockerPorts', 'hi'],
    ['dockerfile ke ports batao', 'dockerPorts', 'hi'],
    ['dockerfile check karo', 'checkDockerfile', 'hi'],
    ['डॉकरफाइल चेक करो', 'checkDockerfile', 'hi'],
  ];
  for (const [phrase, type, language] of cases) {
    const intent = parseVoiceCommand(phrase);
    assert.equal(intent.type, type, phrase);
    assert.equal(
      (intent as { language?: string }).language,
      language,
      phrase,
    );
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this dockerfile',
    'never check this dockerfile',
    'dockerfile mat samjhao',
    'dockerfile mat check karo',
    'base image mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  const neighbours: Array<[string, string]> = [
    ['explain this query', 'explainSql'],
    ['explain this cron', 'explainCron'],
    ['explain this regex', 'explainRegex'],
    ['list env keys', 'listEnvKeys'],
    ['help with dockerfile', 'help'],
  ];
  for (const [phrase, type] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  // An explicit AI ask and the JSON key neighbour are not ours.
  assert.notEqual(
    parseVoiceCommand('explain this dockerfile with ai').type,
    'explainDockerfile',
  );
  assert.notEqual(parseVoiceCommand('what keys are here').type, 'dockerPorts');
  // Help teaches the phrases from the packages topic.
  const help = formatHelp('dockerfile');
  assert.match(help, /explain this dockerfile/);
  assert.match(help, /check this dockerfile/);
  assert.ok(help.length < 500, `packages help is ${help.length} chars`);
});
