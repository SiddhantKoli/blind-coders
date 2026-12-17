/**
 * Token identifier tests — the pure identifier with fake tokens,
 * asserting the secret parts (signature, non-standard claim
 * values, query values, embedded passwords, decoded secrets) are
 * absent from the spoken output, plus phrase parsing with
 * negations refused and neighbours (number/colour/timestamp, env
 * values) not hijacked. Plain node:test; the editor wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTokenCandidate,
  decodeBase64,
  identifyToken,
  looksSecret,
  tokenNearOffset,
} from '../tokenPure';
import { parseVoiceCommand } from '../parser';

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

const SIGNATURE = 'FAKESIGNATUREpart0123456789abcdefXYZ';
function fakeJwt(payload: Record<string, unknown>): string {
  return `${b64url({ alg: 'HS256', typ: 'JWT', kid: 'key-id-123' })}.${b64url(payload)}.${SIGNATURE}`;
}

test('JWT: alg, issuer, subject, expiry spoken; secrets never', () => {
  const token = fakeJwt({
    iss: 'https://auth.example.com',
    sub: 'user-42',
    aud: 'blind-coders',
    iat: Math.floor(Date.UTC(2026, 11, 17, 11, 0, 0) / 1000),
    exp: Math.floor(Date.UTC(2026, 11, 18, 12, 0, 0) / 1000),
    password: 'hunter2-do-not-speak',
    api_key: 'sk-fakefakefakefake1234',
    role: 'admin',
  });
  const result = identifyToken(token, 'en', NOW);
  assert.equal(result.kind, 'jwt');
  assert.match(result.spoken, /JWT \(type JWT\), signed with algorithm HS256/);
  assert.match(result.spoken, /Issuer is https:\/\/auth\.example\.com/);
  assert.match(result.spoken, /Subject is user-42/);
  assert.match(result.spoken, /Audience is blind-coders/);
  assert.match(result.spoken, /Issued 2026-12-17 11:00 UTC/);
  assert.match(result.spoken, /expires 2026-12-18 12:00 UTC/);
  assert.match(result.spoken, /not expired yet/);
  assert.match(result.spoken, /NOT verified/);
  assert.match(result.spoken, /Other claims \(names only.*password, api_key, role/);
  assert.match(result.spoken, /Header also has: kid \(names only\)/);
  // The load-bearing assertions: no secret part is spoken.
  assert.ok(!result.spoken.includes(SIGNATURE), 'signature absent');
  assert.ok(!result.spoken.includes('hunter2'), 'password value absent');
  assert.ok(!result.spoken.includes('sk-fake'), 'api_key value absent');
  assert.ok(!result.spoken.includes('admin'), 'role value absent');
  assert.ok(!result.spoken.includes('key-id-123'), 'kid value absent');
  assert.ok(!result.spoken.includes(token), 'whole token absent');
});

test('JWT: expired, missing issuer/subject, alg none, future nbf', () => {
  const expired = identifyToken(
    fakeJwt({ exp: Math.floor(Date.UTC(2026, 11, 16, 12, 0, 0) / 1000) }),
    'en',
    NOW,
  );
  assert.match(expired.spoken, /Issuer is not present/);
  assert.match(expired.spoken, /Subject is not present/);
  assert.match(expired.spoken, /expired 2026-12-16 12:00 UTC, about 1 days ago|about 24 hours ago/);
  assert.match(expired.spoken, /NOT verified/);

  const none = `${b64url({ alg: 'none' })}.${b64url({ sub: 'x' })}.fakesig`;
  const noneResult = identifyToken(none, 'en', NOW);
  assert.match(noneResult.spoken, /alg none means it is unsigned/);
  assert.match(noneResult.spoken, /no expiry claim/);
  assert.ok(!noneResult.spoken.includes('fakesig'));

  const future = identifyToken(
    fakeJwt({
      nbf: Math.floor(Date.UTC(2027, 0, 1) / 1000),
      exp: Math.floor(Date.UTC(2027, 0, 2) / 1000),
    }),
    'en',
    NOW,
  );
  assert.match(future.spoken, /Not valid before 2027-01-01/);
});

test('JWT: secret-looking standard claim values are redacted', () => {
  const secretSub = 'aB3dF6hJ9kL2mN5pQ8rS1tV4wX7yZ0cE';
  const result = identifyToken(
    fakeJwt({ sub: secretSub, iss: 'example' }),
    'en',
    NOW,
  );
  assert.ok(!result.spoken.includes(secretSub));
  assert.match(result.spoken, /Subject is present, value not spoken/);
});

test('JWT in Hindi, and three-part non-JWT is honest', () => {
  const hindi = identifyToken(
    fakeJwt({
      iss: 'example',
      exp: Math.floor(Date.UTC(2026, 11, 18, 12, 0, 0) / 1000),
    }),
    'hi',
    NOW,
  );
  assert.match(hindi.spoken, /Yeh ek JWT hai/);
  assert.match(hindi.spoken, /abhi expire nahi hua/);
  assert.match(hindi.spoken, /verify NAHI kiya gaya/);
  assert.ok(!hindi.spoken.includes(SIGNATURE));

  const notJwt = identifyToken('aaaaaaaaaa.bbbbbbbbbb.cccccccccc', 'en', NOW);
  assert.equal(notJwt.kind, 'jwt-like');
  assert.match(notJwt.spoken, /do not decode to JSON with an alg/);
});

test('UUID: version, variant, embedded time, nil', () => {
  const v4 = identifyToken('550e8400-e29b-41d4-a716-446655440000', 'en', NOW);
  assert.equal(v4.kind, 'uuid');
  assert.match(v4.spoken, /version 4 \(random\)/);
  assert.match(v4.spoken, /RFC 4122 variant/);
  assert.ok(!v4.spoken.includes('550e8400'));

  const v7 = identifyToken('018f2b3c-4d5e-7a1b-8c2d-3e4f5a6b7c8d', 'en', NOW);
  assert.match(v7.spoken, /version 7 \(Unix-time-based\)/);
  assert.match(v7.spoken, /embedded time is 2024-/);

  const nil = identifyToken(
    '00000000-0000-0000-0000-000000000000',
    'en',
    NOW,
  );
  assert.match(nil.spoken, /nil UUID/);

  const hindi = identifyToken(
    '550e8400-e29b-41d4-a716-446655440000',
    'hi',
    NOW,
  );
  assert.match(hindi.spoken, /Yeh ek UUID hai, version 4/);
});

test('hex: length guesses are could-be, never certain', () => {
  const md5 = identifyToken('d41d8cd98f00b204e9800998ecf8427e', 'en', NOW);
  assert.equal(md5.kind, 'hex');
  assert.match(md5.spoken, /32 hex characters \(128 bits\) — it could be an MD5/);
  assert.match(md5.spoken, /never certain/);
  assert.ok(!md5.spoken.includes('d41d8cd9'));

  const sha1 = identifyToken('a'.repeat(40).replace(/a/g, 'b'), 'en', NOW);
  assert.match(sha1.spoken, /could be a SHA-1 hash or a full git commit/);

  const sha256 = identifyToken('0123456789abcdef'.repeat(4), 'en', NOW);
  assert.match(sha256.spoken, /64 hex characters.*could be a SHA-256/);

  const sha512 = identifyToken('0123456789abcdef'.repeat(8), 'en', NOW);
  assert.match(sha512.spoken, /128 hex characters.*could be a SHA-512/);

  const short = identifyToken('cc93183a', 'en', NOW);
  assert.match(short.spoken, /could be a short git commit hash/);

  const odd = identifyToken('0123456789abcdef0123', 'en', NOW);
  assert.match(odd.spoken, /matches no standard hash length/);

  const hindi = identifyToken('d41d8cd98f00b204e9800998ecf8427e', 'hi', NOW);
  assert.match(hindi.spoken, /ho sakta hai/);
  assert.match(hindi.spoken, /pakka kabhi nahi/);
});

test('base64: printable preview capped, secret/binary withheld', () => {
  const hello = Buffer.from('hello blind coders, this is readable', 'utf8')
    .toString('base64');
  const result = identifyToken(hello, 'en', NOW);
  assert.equal(result.kind, 'base64');
  assert.match(result.spoken, /could be base64/);
  assert.match(result.spoken, /Preview: "hello blind coders/);
  assert.ok(!result.spoken.includes(hello));

  const secret = Buffer.from(
    'password=hunter2-do-not-speak-this',
    'utf8',
  ).toString('base64');
  const secretResult = identifyToken(secret, 'en', NOW);
  assert.equal(secretResult.kind, 'base64');
  assert.match(secretResult.spoken, /looks like a secret, so no preview/);
  assert.ok(!secretResult.spoken.includes('hunter2'));
  assert.ok(!secretResult.spoken.includes(secret));

  const binary = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253, 254, 255, 0, 9])
    .toString('base64');
  const binaryResult = identifyToken(binary, 'en', NOW);
  assert.match(binaryResult.spoken, /not readable text/);
  assert.ok(!binaryResult.spoken.includes(binary));

  // Strict decoder: bad padding and non-canonical forms refused.
  assert.ok(decodeBase64('aGVsbG8')); // unpadded (JWT style) accepted
  assert.equal(decodeBase64('aGVsbG8==='), undefined);
  assert.equal(decodeBase64('a'), undefined);
  assert.equal(decodeBase64('aGVsbG9='), undefined); // non-canonical spare bits
  assert.ok(decodeBase64('aGVsbG8='));
});

test('URL: parts spoken, query values and password never', () => {
  const url =
    'https://user:s3cr3tpass@example.com:8443/reset/Ab3dF6hJ9kL2mN5pQ8rS1tV4wX7yZ0cE/profile?token=QUERYSECRET123&next=/home#frag';
  const result = identifyToken(url, 'en', NOW);
  assert.equal(result.kind, 'url');
  assert.match(result.spoken, /Scheme https, host example\.com, port 8443/);
  assert.match(result.spoken, /username and password embedded/);
  assert.match(result.spoken, /Path: reset \/ \(redacted 32-character segment\) \/ profile/);
  assert.match(result.spoken, /Query parameters \(names only.*\): token, next/);
  assert.ok(!result.spoken.includes('s3cr3tpass'));
  assert.ok(!result.spoken.includes('QUERYSECRET123'));
  assert.ok(!result.spoken.includes('Ab3dF6hJ'));
  assert.ok(!result.spoken.includes(url));

  const plain = identifyToken('postgres://db.example.com:5432/app', 'hi', NOW);
  assert.match(plain.spoken, /Yeh ek URL hai\. Scheme postgres/);
  assert.match(plain.spoken, /Path: app/);
});

test('known key shapes named only; private key refused', () => {
  const gh = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
  const result = identifyToken(gh, 'en', NOW);
  assert.equal(result.kind, 'known-key');
  assert.match(result.spoken, /looks like a GitHub token/);
  assert.ok(!result.spoken.includes(gh));
  assert.ok(!result.spoken.includes('A1b2C3d4'));

  const aws = identifyToken('AKIAIOSFODNN7EXAMPLE', 'en', NOW);
  assert.match(aws.spoken, /AWS access key ID/);
  assert.ok(!aws.spoken.includes('AKIAIOSFODNN7EXAMPLE'));

  const pem = identifyToken('-----BEGIN RSA PRIVATE KEY-----', 'en', NOW);
  assert.equal(pem.kind, 'private-key');
  assert.match(pem.spoken, /private key/);
  assert.match(pem.spoken, /will not speak any of it/);
});

test('unknown and empty are honest, token not echoed', () => {
  const unknown = identifyToken('hello-world!', 'en', NOW);
  assert.equal(unknown.kind, 'unknown');
  assert.match(unknown.spoken, /do not recognise/);
  assert.match(unknown.spoken, /12 characters/);
  assert.ok(!unknown.spoken.includes('hello-world'));

  const empty = identifyToken('  ', 'hi', NOW);
  assert.equal(empty.kind, 'empty');
  assert.match(empty.spoken, /koi token nahi hai/);
});

test('looksSecret: shapes and long runs, not ordinary values', () => {
  assert.equal(looksSecret('user-42'), false);
  assert.equal(looksSecret('https://auth.example.com'), false);
  assert.equal(looksSecret('blind-coders'), false);
  assert.equal(looksSecret('aB3dF6hJ9kL2mN5pQ8rS1tV4wX7yZ0cE'), true);
  assert.equal(looksSecret('password=hunter2'), true);
  assert.equal(looksSecret('postgres://u:p@host/db'), true);
});

test('cleanTokenCandidate: wrappers stripped, prose refused', () => {
  assert.equal(cleanTokenCandidate('"abc123token"'), 'abc123token');
  assert.equal(cleanTokenCandidate('Bearer abc123token'), 'abc123token');
  assert.equal(
    cleanTokenCandidate('Authorization: Bearer abc123token'),
    'abc123token',
  );
  assert.equal(cleanTokenCandidate('API_KEY=abc123token'), 'abc123token');
  assert.equal(cleanTokenCandidate('"token": "abc123token"'), 'abc123token');
  assert.equal(cleanTokenCandidate('dGVzdA=='), 'dGVzdA==');
  assert.equal(cleanTokenCandidate('two words here'), undefined);
  assert.equal(cleanTokenCandidate(''), undefined);
  assert.equal(
    cleanTokenCandidate('https://example.com/a?b=c'),
    'https://example.com/a?b=c',
  );
});

test('tokenNearOffset: cursor, assignment value, nearest, none', () => {
  const line = 'const t = "550e8400-e29b-41d4-a716-446655440000";';
  const at = tokenNearOffset(line, line.indexOf('e29b'));
  assert.equal(at?.token, '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(at?.nearest, false);

  const env = 'API_KEY=abc123token456';
  assert.equal(tokenNearOffset(env, env.length - 2)?.token, 'abc123token456');

  const nearest = tokenNearOffset(line, 0);
  assert.equal(nearest?.nearest, true);
  assert.equal(nearest?.token, '550e8400-e29b-41d4-a716-446655440000');

  assert.equal(tokenNearOffset('const x = 1;', 0), undefined);
});

test('phrases: english, hindi, negations refused', () => {
  for (const phrase of [
    'what is this token',
    'identify this string',
    'decode this jwt',
    'is this token expired',
    'when does this token expire',
    'what is this hash',
    'is this a uuid',
    'decode this base64',
    'break down this url',
    'read this token',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'identifyToken', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'yeh token kya hai',
    'is token ko pehchano',
    'kya yeh token expire ho gaya',
    'yeh hash kya hai',
    'is base64 ko decode karo',
    'यह टोकन क्या है',
    'इस टोकन को पहचानो',
    'क्या यह टोकन एक्सपायर हो गया',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'identifyToken', language: 'hi' },
      phrase,
    );
  }
  for (const phrase of [
    'do not identify this token',
    "don't decode this jwt",
    'never read this token',
    'is token ko mat pehchano',
    'token mat batao',
    'इस टोकन को मत पहचानो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('what is this number').type, 'numberAtCursor');
  assert.equal(
    parseVoiceCommand('what is this number in hex').type,
    'numberAtCursor',
  );
  assert.equal(parseVoiceCommand('what colour is this').type, 'colourAtCursor');
  assert.equal(
    parseVoiceCommand('what is this timestamp').type,
    'timestampAtCursor',
  );
  // Env values stay refused by the env reader, never identified.
  assert.equal(
    parseVoiceCommand('what is the value of database_url').type,
    'envValuesRefused',
  );
  assert.equal(parseVoiceCommand('read the env values').type, 'envValuesRefused');
  assert.equal(parseVoiceCommand('list env keys').type, 'listEnvKeys');
  assert.notEqual(parseVoiceCommand('what is this').type, 'identifyToken');
  assert.notEqual(
    parseVoiceCommand('read this line').type,
    'identifyToken',
  );
});
