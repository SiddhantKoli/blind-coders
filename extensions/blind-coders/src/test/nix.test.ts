/**
 * Nix flake / shell reader tests — the pure scanner (attribute
 * sets with dotted paths, let/in, function argument patterns,
 * double-quoted and indented strings with interpolation,
 * comments, paths), host/ref-only input URLs with credentials
 * stripped, follows relationships, output kinds and systems,
 * dev-shell packages with shellHook contents never read out,
 * secret-looking values hidden, flake.lock locked names with
 * hashes never spoken, malformed warnings, spoken formats in
 * English and Hindi, and phrase parsing with negations refused
 * and neighbours (explain this file, package-voice dependency
 * phrases, terraform) not hijacked. Plain node:test; the
 * folder wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainNix,
  formatListFlakeInputs,
  formatNixNoWorkspace,
  formatNixShellPackages,
  formatNixTooLarge,
  formatNoNix,
  isNixFileName,
  isSecretNixAttrName,
  parseFlakeLock,
  parseNixProject,
  sanitizeNixUrl,
  spokenNixString,
} from '../nixPure';
import { parseVoiceCommand } from '../parser';

const FLAKE = [
  '{',
  '  description = "Demo flake for tests";',
  '  # a comment with a } brace',
  '  /* block comment with } and "quotes" */',
  '  nixConfig = {',
  '    access-tokens = "github.com=ghp_SECRETTOKEN";',
  '    extra-substituters = [ "https://cache.example.com" ];',
  '  };',
  '  inputs = {',
  '    nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.05";',
  '    home-manager = {',
  '      url = "https://user:hunter2@github.com/nix-community/home-manager?ref=release-24.05&token=sekrit";',
  '      inputs.nixpkgs.follows = "nixpkgs";',
  '    };',
  '    utils.url = "github:numtide/flake-utils";',
  '    local.url = "path:./local";',
  '    vendored = { url = "git+ssh://git@git.example.com/team/repo.git?ref=main"; flake = false; };',
  '  };',
  '  outputs = { self, nixpkgs, ... }:',
  '    let',
  '      systems = [ "x86_64-linux" "aarch64-darwin" ];',
  '      dbPassword = "let-secret";',
  '    in',
  '    {',
  '      packages.x86_64-linux = { default = nixpkgs.legacyPackages.x86_64-linux.hello; cli = {}; };',
  '      apps.x86_64-linux.default = { type = "app"; };',
  '      checks.x86_64-linux.tests = {};',
  '      formatter.x86_64-linux = nixpkgs.legacyPackages.x86_64-linux.nixfmt;',
  '      devShells.x86_64-linux.default = nixpkgs.legacyPackages.x86_64-linux.mkShell {',
  '        packages = with nixpkgs.legacyPackages.x86_64-linux; [ git ripgrep nodejs_20 ];',
  '        buildInputs = [ nixpkgs.legacyPackages.x86_64-linux.openssl ];',
  "        shellHook = ''",
  '          export API_TOKEN=hook-secret',
  '          echo "} not a brace"',
  "        '';",
  '        GREETING = "hello";',
  '      };',
  '      nixosConfigurations.laptop = {};',
  '      homeConfigurations.sid = {};',
  '      overlays.default = final: prev: {};',
  '    };',
  '}',
  '',
].join('\n');

const LOCK = JSON.stringify({
  nodes: {
    root: { inputs: { nixpkgs: 'nixpkgs', utils: 'utils' } },
    nixpkgs: {
      locked: {
        narHash: 'sha256-NARHASHSECRET',
        rev: 'deadbeefcafe',
        type: 'github',
      },
    },
    utils: { locked: { narHash: 'sha256-OTHERHASH' } },
  },
  root: 'root',
  version: 7,
});

const SHELL = [
  '{ pkgs ? import <nixpkgs> { } }:',
  '',
  'pkgs.mkShell {',
  '  buildInputs = with pkgs; [',
  '    git',
  '    pkgs.nodePackages.typescript',
  '    (pkgs.writeShellScriptBin "hello-tool" "echo hi")',
  '  ];',
  "  shellHook = ''",
  '    export SECRET_KEY=shell-secret',
  "  '';",
  '}',
  '',
].join('\n');

function flakeProject() {
  return parseNixProject([{ name: 'flake.nix', text: FLAKE }], {
    lockText: LOCK,
  });
}

test('explain flake: description, inputs host/ref only, outputs, systems', () => {
  const spoken = formatExplainNix(flakeProject(), 'workspace');
  assert.match(spoken, /^Nix flake in workspace \(flake\.nix\)\./);
  assert.match(spoken, /Description: "Demo flake for tests"\./);
  assert.match(spoken, /5 inputs: nixpkgs \(github, ref nixos-24\.05\)/);
  assert.match(spoken, /home-manager \(github\.com, ref release-24\.05\)/);
  assert.match(spoken, /local \(local path\)/);
  assert.match(spoken, /vendored \(git\.example\.com, ref main, not a flake\)/);
  assert.match(spoken, /Follows: home-manager\.nixpkgs follows nixpkgs\./);
  assert.match(spoken, /flake\.lock locks 2 inputs: nixpkgs, utils\./);
  assert.match(spoken, /packages \(default, cli; for x86_64-linux\)/);
  assert.match(spoken, /devShells \(default; for x86_64-linux\)/);
  assert.match(spoken, /apps \(default; for x86_64-linux\)/);
  assert.match(spoken, /checks \(tests; for x86_64-linux\)/);
  assert.match(spoken, /formatter \(for x86_64-linux\)/);
  assert.match(spoken, /nixosConfigurations \(laptop\)/);
  assert.match(spoken, /homeConfigurations \(sid\)/);
  assert.match(spoken, /Other outputs: overlays\./);
  assert.match(spoken, /Systems mentioned: x86_64-linux, aarch64-darwin\./);
  assert.match(spoken, /dev shell provides 4 packages: git, ripgrep, nodejs_20, openssl\./);
  assert.match(spoken, /nixConfig has 2 settings; its values are not read out\./);
  assert.match(spoken, /Read-only: nix was not run, nothing was evaluated or fetched/);
});

test('credentials, hashes and secrets are never spoken', () => {
  const project = flakeProject();
  const all = [
    formatExplainNix(project, 'workspace'),
    formatExplainNix(project, 'workspace', 'hi'),
    formatNixShellPackages(project, 'workspace'),
    formatListFlakeInputs(project, 'workspace'),
    formatListFlakeInputs(project, 'workspace', 'hi'),
  ].join('\n');
  for (const secret of [
    'hunter2',
    'sekrit',
    'ghp_SECRETTOKEN',
    'hook-secret',
    'let-secret',
    'NARHASHSECRET',
    'OTHERHASH',
    'deadbeefcafe',
    'cache.example.com',
  ]) {
    assert.ok(!all.includes(secret), `${secret} must not be spoken`);
  }
  assert.match(all, /secret-looking attribute values were hidden/);
});

test('shell packages from flake devShells and from shell.nix mkShell', () => {
  const fromFlake = formatNixShellPackages(flakeProject(), 'workspace');
  assert.match(
    fromFlake,
    /^This shell \(devShells\.x86_64-linux\.default in flake\.nix\) provides 4 packages\./,
  );
  assert.match(fromFlake, /packages: git, ripgrep, nodejs_20\./);
  assert.match(fromFlake, /buildInputs: openssl\./);
  assert.match(fromFlake, /A shellHook is present \(about 2 lines\); its contents are not read out\./);
  assert.match(fromFlake, /Other shell settings: GREETING; their values are not read out\./);

  const shellProject = parseNixProject([{ name: 'shell.nix', text: SHELL }]);
  const fromShell = formatNixShellPackages(shellProject, 'workspace');
  assert.match(fromShell, /^This shell \(shell\.nix mkShell in shell\.nix\) provides 3 packages\./);
  assert.match(fromShell, /buildInputs: git, nodePackages\.typescript, hello-tool\./);
  assert.ok(!fromShell.includes('shell-secret'));
  const explained = formatExplainNix(shellProject, 'workspace');
  assert.match(explained, /^shell\.nix in workspace: a mkShell development shell\./);
  assert.match(explained, /Function arguments: pkgs\./);
});

test('list flake inputs with follows and locked names; no flake is honest', () => {
  const spoken = formatListFlakeInputs(flakeProject(), 'workspace');
  assert.match(spoken, /^5 flake inputs in flake\.nix:/);
  assert.match(spoken, /Follows: home-manager\.nixpkgs follows nixpkgs\./);
  assert.match(spoken, /flake\.lock locks 2 inputs: nixpkgs, utils\./);

  const shellOnly = parseNixProject([{ name: 'shell.nix', text: SHELL }]);
  const noFlake = formatListFlakeInputs(shellOnly, 'workspace');
  assert.match(noFlake, /^No flake\.nix was found in workspace/);
  assert.match(noFlake, /shell\.nix is not a flake\./);
});

test('helper-built outputs: eachDefaultSystem named, kinds still found', () => {
  const text = [
    '{',
    '  description = "helper flake";',
    '  inputs.utils.url = "github:numtide/flake-utils";',
    '  outputs = { self, utils }: utils.lib.eachDefaultSystem (system: {',
    '    packages.default = {};',
    '    devShells.default = { };',
    '  });',
    '}',
  ].join('\n');
  const project = parseNixProject([{ name: 'flake.nix', text }]);
  const spoken = formatExplainNix(project, 'workspace');
  assert.match(spoken, /Outputs: packages \(default\), devShells \(default\)\./);
  assert.match(spoken, /It uses eachDefaultSystem, so systems are not listed literally\./);
  assert.match(spoken, /No flake\.lock beside it was read\./);
});

test('default.nix derivation: pname, version, build inputs, no shell', () => {
  const text = [
    '{ pkgs ? import <nixpkgs> { } }:',
    'pkgs.stdenv.mkDerivation {',
    '  pname = "demo";',
    '  version = "1.2.3";',
    '  src = ./.;',
    '  buildInputs = with pkgs; [ openssl zlib ];',
    '}',
  ].join('\n');
  const project = parseNixProject([{ name: 'default.nix', text }], {
    activeName: 'default.nix',
  });
  const spoken = formatExplainNix(project, 'workspace');
  assert.match(spoken, /^default\.nix in workspace: a derivation\./);
  assert.match(spoken, /Package demo, version 1\.2\.3\./);
  assert.match(spoken, /Build inputs: openssl, zlib\./);
  const shell = formatNixShellPackages(project, 'workspace');
  assert.match(shell, /^No dev shell was found in workspace without evaluating it\./);
  assert.match(shell, /default\.nix is a derivation with build inputs: openssl, zlib/);
});

test('active non-flake file explains itself, companion flake noted', () => {
  const project = parseNixProject(
    [
      { name: 'flake.nix', text: FLAKE },
      { name: 'configuration.nix', text: '{ config, pkgs, ... }: { services.openssh.enable = true; }' },
    ],
    { activeName: 'configuration.nix' },
  );
  const spoken = formatExplainNix(project, 'workspace');
  assert.match(spoken, /^configuration\.nix in workspace:/);
  assert.match(spoken, /Function arguments: config, pkgs, \.\.\./);
  assert.match(spoken, /A flake\.nix nearby has 5 inputs/);
  // Inputs still answer from the companion flake.
  assert.match(formatListFlakeInputs(project, 'workspace'), /^5 flake inputs/);
  // A nearer shell.nix stays primary over a companion flake.
  const nearer = parseNixProject(
    [
      { name: 'flake.nix', text: FLAKE },
      { name: 'shell.nix', text: SHELL },
    ],
    { primaryName: 'shell.nix' },
  );
  assert.equal(nearer.primaryFile, 'shell.nix');
  assert.match(
    formatNixShellPackages(nearer, 'workspace'),
    /shell\.nix mkShell in shell\.nix/,
  );
});

test('malformed and unbalanced nix gets a spoken warning', () => {
  const unbalanced = parseNixProject([
    { name: 'flake.nix', text: '{ description = "x"; inputs = { a.url = "github:o/r"; }' },
  ]);
  assert.ok(unbalanced.warnings.length > 0);
  assert.match(
    formatExplainNix(unbalanced, 'workspace'),
    /Warning: flake\.nix looks malformed or unbalanced near line 1/,
  );
  const unterminated = parseNixProject([
    { name: 'shell.nix', text: '{ pkgs }: pkgs.mkShell { shellHook = "oops; }' },
  ]);
  assert.ok(
    unterminated.warnings.some((w) => w.kind === 'unterminated-string'),
  );
  const comment = parseNixProject([
    { name: 'default.nix', text: '{ a = 1; } /* never closed' },
  ]);
  assert.ok(comment.warnings.some((w) => w.kind === 'unterminated-comment'));
  const missingSemi = parseNixProject([
    { name: 'flake.nix', text: '{ description = "x" inputs = {}; }' },
  ]);
  assert.ok(missingSemi.warnings.some((w) => w.kind === 'malformed'));
});

test('caps: description, inputs and packages are capped with counts', () => {
  const manyInputs = Array.from(
    { length: 20 },
    (_, i) => `    in${i}.url = "github:owner/repo${i}";`,
  ).join('\n');
  const manyPackages = Array.from({ length: 30 }, (_, i) => `pkg${i}`).join(' ');
  const text = [
    '{',
    `  description = "${'word '.repeat(60)}";`,
    '  inputs = {',
    manyInputs,
    '  };',
    '  outputs = { self }: {',
    `    devShells.x86_64-linux.default = { packages = [ ${manyPackages} ]; };`,
    '  };',
    '}',
  ].join('\n');
  const project = parseNixProject([{ name: 'flake.nix', text }]);
  const explained = formatExplainNix(project, 'workspace');
  assert.match(explained, /Description: "word( word)*\.\.\."\./);
  assert.ok(!explained.includes('word '.repeat(40)));
  const inputs = formatListFlakeInputs(project, 'workspace');
  assert.match(inputs, /and 5 more\./);
});

test('url sanitising: host and ref only, credentials dropped', () => {
  assert.deepEqual(
    sanitizeNixUrl('https://user:pass@github.com/o/r.git?ref=main&token=x'),
    { kind: 'host', host: 'github.com', ref: 'main' },
  );
  assert.deepEqual(sanitizeNixUrl('github:NixOS/nixpkgs/nixos-24.05'), {
    kind: 'scheme',
    host: 'github',
    ref: 'nixos-24.05',
  });
  assert.deepEqual(sanitizeNixUrl('github:owner/repo/feature/branch'), {
    kind: 'scheme',
    host: 'github',
    ref: 'feature/branch',
  });
  assert.deepEqual(sanitizeNixUrl('git+ssh://git@git.example.com/o/r?ref=dev'), {
    kind: 'host',
    host: 'git.example.com',
    ref: 'dev',
  });
  assert.deepEqual(sanitizeNixUrl('path:./local'), { kind: 'local-path' });
  assert.deepEqual(sanitizeNixUrl('/home/someone/project'), {
    kind: 'local-path',
  });
  assert.deepEqual(sanitizeNixUrl('flake:nixpkgs'), {
    kind: 'scheme',
    host: 'flake registry',
  });
});

test('flake.lock: names only, malformed named', () => {
  assert.deepEqual(parseFlakeLock(LOCK), {
    names: ['nixpkgs', 'utils'],
    malformed: false,
  });
  assert.deepEqual(parseFlakeLock('{not json'), {
    names: [],
    malformed: true,
  });
  const project = parseNixProject([{ name: 'flake.nix', text: FLAKE }], {
    lockText: '{not json',
  });
  assert.match(
    formatListFlakeInputs(project, 'workspace'),
    /flake\.lock could not be parsed/,
  );
});

test('spoken strings redact secrets and cap length', () => {
  assert.equal(
    spokenNixString('see https://user:pass@example.com/x token=abc123'),
    'see https://example.com/x token=hidden',
  );
  assert.ok(isSecretNixAttrName('apiToken'));
  assert.ok(isSecretNixAttrName('db-password'));
  assert.ok(!isSecretNixAttrName('author'));
  assert.ok(isNixFileName('flake.nix'));
  assert.ok(!isNixFileName('flake.lock'));
});

test('unread and refusal formats are honest, in both languages', () => {
  const project = parseNixProject([{ name: 'shell.nix', text: SHELL }], {
    unreadFiles: [{ name: 'flake.nix', reason: 'too-large' }],
  });
  assert.match(
    formatNixShellPackages(project, 'workspace'),
    /flake\.nix is over one megabyte, so it was not read\./,
  );
  assert.match(formatNoNix('src'), /^No flake\.nix, shell\.nix or default\.nix found in src/);
  assert.match(formatNixTooLarge('flake.nix'), /^flake\.nix is over one megabyte/);
  assert.match(formatNixNoWorkspace(), /^No workspace or file is open/);
  assert.match(formatNoNix('src', 'hi'), /कोई flake\.nix/);
  assert.match(formatNixTooLarge('flake.nix', 'hi'), /एक megabyte से बड़ी/);
});

test('hindi answers are in Devanagari', () => {
  const project = flakeProject();
  const explained = formatExplainNix(project, 'workspace', 'hi');
  assert.match(explained, /workspace में nix flake है/);
  assert.match(explained, /nix चलाया नहीं गया/);
  const shell = formatNixShellPackages(project, 'workspace', 'hi');
  assert.match(shell, /यह shell/);
  assert.match(shell, /packages देता है/);
  const inputs = formatListFlakeInputs(project, 'workspace', 'hi');
  assert.match(inputs, /flake inputs हैं/);
  assert.match(inputs, /Follows संबंध/);
});

test('phrases: english exact phrases', () => {
  for (const phrase of ['explain this flake', 'explain this nix flake', 'what does this flake do']) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'nixExplain',
      language: 'en',
    });
  }
  assert.deepEqual(
    parseVoiceCommand('what packages does this shell provide'),
    { type: 'nixShellPackages', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand('list flake inputs'), {
    type: 'nixFlakeInputs',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of ['flake samjhao', 'यह nix flake समझाओ', 'nix samjhao']) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'nixExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('shell ke packages batao'), {
    type: 'nixShellPackages',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('flake inputs batao'), {
    type: 'nixFlakeInputs',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this flake',
    "don't list flake inputs",
    'never explain this nix',
    'flake mat samjhao',
    'shell ke packages mat batao',
    'flake मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.notEqual(parseVoiceCommand('list packages').type, 'nixShellPackages');
  assert.equal(parseVoiceCommand('explain this terraform').type, 'terraformExplain');
  assert.notEqual(
    parseVoiceCommand('explain this flake with ai').type,
    'nixExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with nix'), {
    type: 'help',
    topic: 'nix',
  });
  assert.deepEqual(parseVoiceCommand('help with flake'), {
    type: 'help',
    topic: 'flake',
  });
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { contributes: { commands: unknown[] } };
  const count = pkg.contributes.commands.length;
  const flat = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [...flat.matchAll(/(\d+) commands in total/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(flat, /Nix flake \/ shell reader by voice/);
});
