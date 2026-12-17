/**
 * Go / Rust manifest reader tests — go.mod directives (module,
 * go, toolchain, require single/block with // indirect, replace
 * single/block, exclude, retract, malformed lines), Cargo.toml
 * tables ([package], dependency string/inline/table forms,
 * dev/build/target kinds, features, workspace members,
 * workspace inheritance resolved only from this file), spoken
 * explanations in English and Hindi with caps, phrase parsing
 * with negations refused and neighbours (list dependencies,
 * project summary, go to definition) not hijacked, help lengths,
 * and every stated README command total matching package.json.
 * Plain node:test; editor wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatCargoDependencies,
  formatCargoExplain,
  formatCargoVersion,
  formatGoDependencies,
  formatGoExplain,
  formatGoVersion,
  formatManifestNoFile,
  isCargoTomlName,
  isGoModName,
  parseCargoToml,
  parseGoMod,
} from '../manifestPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const GO_MOD = `module github.com/example/myapp

go 1.22

toolchain go1.22.5

require github.com/gin-gonic/gin v1.10.0

require (
\tgithub.com/spf13/cobra v1.8.1
\tgolang.org/x/text v0.16.0 // indirect
\tgithub.com/bytedance/sonic v1.12.0 // indirect
)

replace github.com/old/lib => ../local/lib

replace (
\tgithub.com/foo/bar v1.2.3 => github.com/fork/bar v1.2.4
)

exclude github.com/bad/pkg v0.9.0

retract v1.0.1 // broken release
`;

const CARGO = `[package]
name = "myapp"
version = "0.3.1"
edition = "2021"
rust-version = "1.74"
description = "A # not a comment"

[dependencies]
serde = { version = "1.0", features = ["derive"] }
tokio = "1.38"
local-helper = { path = "../helper" }
renamed = { package = "real-crate", version = "2.0", optional = true }

[dependencies.clap]
version = "4.5"
features = ["derive", "cargo"]

[dev-dependencies]
criterion = "0.5"

[build-dependencies]
cc = "1.0"

[target.'cfg(windows)'.dependencies]
winapi = "0.3"

[features]
default = ["serde", "tokio"]
full = ["serde", "clap"]
`;

test('go.mod: module, go, toolchain, require single/block, indirect', () => {
  const mod = parseGoMod(GO_MOD);
  assert.equal(mod.modulePath, 'github.com/example/myapp');
  assert.equal(mod.goVersion, '1.22');
  assert.equal(mod.toolchain, 'go1.22.5');
  assert.equal(mod.requires.length, 4);
  const direct = mod.requires.filter((dep) => !dep.indirect);
  assert.deepEqual(
    direct.map((dep) => `${dep.path} ${dep.version}`),
    ['github.com/gin-gonic/gin v1.10.0', 'github.com/spf13/cobra v1.8.1'],
  );
  assert.equal(mod.requires.filter((dep) => dep.indirect).length, 2);
  assert.deepEqual(mod.malformed, []);
});

test('go.mod: replace single/block, exclude, retract', () => {
  const mod = parseGoMod(GO_MOD);
  assert.equal(mod.replaces.length, 2);
  assert.deepEqual(
    mod.replaces.map((r) => [r.from, r.fromVersion, r.to, r.toVersion]),
    [
      ['github.com/old/lib', undefined, '../local/lib', undefined],
      ['github.com/foo/bar', 'v1.2.3', 'github.com/fork/bar', 'v1.2.4'],
    ],
  );
  assert.deepEqual(
    mod.excludes.map((e) => `${e.path} ${e.version}`),
    ['github.com/bad/pkg v0.9.0'],
  );
  assert.equal(mod.retracts, 1);
});

test('go.mod: malformed lines are counted, not silently dropped', () => {
  const mod = parseGoMod(
    [
      'module example.com/x',
      'go banana',
      'require example.com/a notaversion',
      'require (',
      '\texample.com/b v1.0.0',
      '\tbroken line here',
      ')',
      'frobnicate yes',
    ].join('\n'),
  );
  assert.equal(mod.modulePath, 'example.com/x');
  assert.equal(mod.goVersion, undefined);
  assert.equal(mod.requires.length, 1);
  assert.deepEqual(mod.malformed, [2, 3, 6, 8]);
  assert.match(formatGoExplain('module example.com/x\ngo banana'), /did not parse/);
});

test('go explain: name, version, toolchain, deps, replaces spoken', () => {
  const spoken = formatGoExplain(GO_MOD);
  assert.match(spoken, /Go module github\.com\/example\/myapp, for Go 1\.22, toolchain go1\.22\.5/);
  assert.match(spoken, /2 direct dependencies: github\.com\/gin-gonic\/gin v1\.10\.0, github\.com\/spf13\/cobra v1\.8\.1/);
  assert.match(spoken, /Plus 2 indirect dependencies/);
  assert.match(spoken, /2 replace directives: github\.com\/old\/lib replaced by \.\.\/local\/lib/);
  assert.match(spoken, /1 excluded version: github\.com\/bad\/pkg v0\.9\.0/);
  assert.match(spoken, /1 retracted version/);
});

test('go explain: direct dependencies are capped with a count', () => {
  const many = [
    'module example.com/many',
    'go 1.21',
    'require (',
    ...Array.from({ length: 11 }, (_, i) => `\texample.com/dep${i} v1.0.${i}`),
    ')',
  ].join('\n');
  const spoken = formatGoExplain(many);
  assert.match(spoken, /11 direct dependencies/);
  assert.match(spoken, /and 3 more/);
  assert.doesNotMatch(spoken, /dep10/);
  const listed = formatGoDependencies(many);
  assert.match(listed, /dep10 v1\.0\.10/);
});

test('go version and dependencies answers, empty manifest honesty', () => {
  assert.match(formatGoVersion(GO_MOD), /needs Go 1\.22 or newer\. It asks for toolchain go1\.22\.5/);
  assert.match(formatGoVersion('module example.com/x'), /names no go version/);
  const deps = formatGoDependencies(GO_MOD);
  assert.match(deps, /2 direct Go dependencies/);
  assert.match(deps, /2 indirect: golang\.org\/x\/text v0\.16\.0/);
  assert.match(formatGoDependencies('module example.com/x'), /no dependencies/);
  assert.match(formatGoExplain(''), /empty or incomplete/);
  assert.ok(isGoModName('go.mod'));
  assert.ok(!isGoModName('go.sum'));
});

test('cargo: package name, version, edition, rust-version', () => {
  const cargo = parseCargoToml(CARGO);
  assert.equal(cargo.packageName, 'myapp');
  assert.equal(cargo.version, '0.3.1');
  assert.equal(cargo.edition, '2021');
  assert.equal(cargo.rustVersion, '1.74');
  assert.equal(cargo.description, 'A # not a comment');
  assert.deepEqual(cargo.malformed, []);
});

test('cargo: dependency string, inline and table forms', () => {
  const cargo = parseCargoToml(CARGO);
  const direct = cargo.dependencies.filter((d) => d.kind === 'dependencies');
  assert.deepEqual(
    direct.map((d) => d.name),
    ['serde', 'tokio', 'local-helper', 'renamed', 'clap'],
  );
  const serde = direct[0];
  assert.equal(serde.version, '1.0');
  assert.deepEqual(serde.features, ['derive']);
  assert.equal(direct[1].version, '1.38');
  assert.equal(direct[2].path, '../helper');
  assert.equal(direct[3].packageName, 'real-crate');
  assert.equal(direct[3].optional, true);
  // [dependencies.clap] table form.
  assert.equal(direct[4].version, '4.5');
  assert.deepEqual(direct[4].features, ['derive', 'cargo']);
});

test('cargo: dev, build and target dependencies are separate kinds', () => {
  const cargo = parseCargoToml(CARGO);
  assert.deepEqual(
    cargo.dependencies.filter((d) => d.kind === 'dev').map((d) => d.name),
    ['criterion'],
  );
  assert.deepEqual(
    cargo.dependencies.filter((d) => d.kind === 'build').map((d) => d.name),
    ['cc'],
  );
  const target = cargo.dependencies.filter((d) => d.kind === 'target');
  assert.equal(target.length, 1);
  assert.equal(target[0].name, 'winapi');
  assert.equal(target[0].target, 'cfg(windows)');
});

test('cargo: features with default, workspace members multiline', () => {
  const cargo = parseCargoToml(CARGO);
  assert.deepEqual(cargo.features, ['default', 'full']);
  assert.deepEqual(cargo.defaultFeatures, ['serde', 'tokio']);

  const workspace = parseCargoToml(
    [
      '[workspace]',
      'resolver = "2"',
      'members = [',
      '  "crates/core",',
      '  "crates/cli", # the binary',
      ']',
      'exclude = ["crates/old"]',
      '',
      '[workspace.dependencies]',
      'serde = "1.0"',
    ].join('\n'),
  );
  assert.equal(workspace.hasWorkspace, true);
  assert.equal(workspace.packageName, undefined);
  assert.deepEqual(workspace.workspaceMembers, ['crates/core', 'crates/cli']);
  assert.deepEqual(workspace.workspaceExclude, ['crates/old']);
  assert.equal(workspace.workspaceResolver, '2');
  assert.equal(workspace.workspaceDependencies[0].version, '1.0');
  const spoken = formatCargoExplain(
    '[workspace]\nmembers = ["crates/core", "crates/cli"]',
  );
  assert.match(spoken, /virtual Cargo workspace/);
  assert.match(spoken, /workspace has 2 members: crates\/core, crates\/cli/);
});

test('cargo: workspace inheritance noted, resolved only from this file', () => {
  const member = parseCargoToml(
    [
      '[package]',
      'name = "member"',
      'version.workspace = true',
      'edition = { workspace = true }',
      '',
      '[dependencies]',
      'serde = { workspace = true, features = ["derive"] }',
      'anyhow.workspace = true',
    ].join('\n'),
  );
  assert.equal(member.versionInherited, true);
  assert.equal(member.version, undefined);
  assert.equal(member.editionInherited, true);
  const serde = member.dependencies.find((d) => d.name === 'serde');
  assert.equal(serde?.inherited, true);
  assert.equal(serde?.version, undefined);
  assert.deepEqual(serde?.features, ['derive']);
  const anyhow = member.dependencies.find((d) => d.name === 'anyhow');
  assert.equal(anyhow?.inherited, true);
  const spoken = formatCargoExplain(
    '[package]\nname = "member"\nversion.workspace = true\n\n[dependencies]\nserde = { workspace = true }',
  );
  assert.match(spoken, /version inherited from the workspace root/);
  assert.match(spoken, /serde \(version inherited from the workspace root\)/);

  // Root manifest declaring both package values and the dep:
  // inheritance resolves from this same file and says so.
  const root = parseCargoToml(
    [
      '[package]',
      'name = "root"',
      'version.workspace = true',
      'edition.workspace = true',
      '',
      '[workspace]',
      'members = ["crates/a"]',
      '',
      '[workspace.package]',
      'version = "1.2.0"',
      'edition = "2021"',
      '',
      '[workspace.dependencies]',
      'serde = "1.0"',
      '',
      '[dependencies]',
      'serde = { workspace = true }',
    ].join('\n'),
  );
  assert.equal(root.version, '1.2.0');
  assert.equal(root.edition, '2021');
  assert.equal(root.dependencies[0].version, '1.0');
  const rootSpoken = formatCargoExplain(
    '[package]\nname = "root"\nversion.workspace = true\n\n[workspace]\nmembers = ["crates/a"]\n\n[workspace.package]\nversion = "1.2.0"\n\n[workspace.dependencies]\nserde = "1.0"\n\n[dependencies]\nserde = { workspace = true }',
  );
  assert.match(rootSpoken, /root 1\.2\.0 \(inherited from the workspace\)/);
  assert.match(rootSpoken, /serde 1\.0 \(inherited from the workspace\)/);
  assert.match(rootSpoken, /workspace has 1 member: crates\/a/);
});

test('cargo explain: package, deps, counted kinds, features spoken', () => {
  const spoken = formatCargoExplain(CARGO);
  assert.match(spoken, /Rust package myapp 0\.3\.1, Rust edition 2021, needs Rust 1\.74 or newer/);
  assert.match(spoken, /5 direct dependencies: serde 1\.0, tokio 1\.38, local-helper \(local path \.\.\/helper\), renamed \(real-crate\) 2\.0, clap 4\.5/);
  assert.match(spoken, /Plus 1 dev, 1 build, 1 target-specific dependencies/);
  assert.match(spoken, /2 features: default, full; default turns on serde, tokio/);
});

test('cargo version and dependency list answers', () => {
  assert.match(
    formatCargoVersion(CARGO),
    /needs Rust 1\.74 or newer; the edition is 2021; the package version is 0\.3\.1/,
  );
  assert.match(
    formatCargoVersion('[package]\nname = "x"\nversion = "0.1.0"'),
    /states no rust-version/,
  );
  const deps = formatCargoDependencies(CARGO);
  assert.match(deps, /5 direct Rust dependencies/);
  assert.match(deps, /1 dev dependencies: criterion 0\.5/);
  assert.match(deps, /1 build dependencies: cc 1\.0/);
  assert.match(deps, /1 target-specific dependency: winapi 0\.3 for cfg\(windows\)/);
  assert.match(formatCargoDependencies('[package]\nname = "x"'), /no dependencies/);
  assert.match(formatCargoExplain(''), /empty or incomplete/);
  assert.ok(isCargoTomlName('Cargo.toml'));
  assert.ok(!isCargoTomlName('Cargo.lock'));
});

test('hindi answers for both manifests', () => {
  assert.match(formatGoExplain(GO_MOD, 'hi'), /यह Go module github\.com\/example\/myapp है, Go 1\.22 के लिए/);
  assert.match(formatGoExplain(GO_MOD, 'hi'), /2 direct dependencies/);
  assert.match(formatGoVersion(GO_MOD, 'hi'), /Go 1\.22 या उससे नया चाहिए/);
  assert.match(formatGoDependencies(GO_MOD, 'hi'), /direct Go dependencies/);
  assert.match(formatCargoExplain(CARGO, 'hi'), /यह Rust package myapp 0\.3\.1 है, Rust edition 2021/);
  assert.match(formatCargoExplain(CARGO, 'hi'), /कम से कम Rust 1\.74 चाहिए/);
  assert.match(formatCargoVersion(CARGO, 'hi'), /Rust 1\.74 या उससे नया चाहिए/);
  assert.match(formatCargoDependencies(CARGO, 'hi'), /direct Rust dependencies/);
  assert.match(formatManifestNoFile('go', 'main.go', 'hi'), /go\.mod नहीं/);
  assert.match(formatManifestNoFile('cargo', undefined), /found no Cargo\.toml/);
});

test('phrases: english manifest commands parse', () => {
  const cases: [string, string][] = [
    ['explain this go module', 'explainGoModule'],
    ['explain this go mod', 'explainGoModule'],
    ['what go version does this need', 'goVersionNeeded'],
    ['list go dependencies', 'listGoDependencies'],
    ['explain this cargo file', 'explainCargoFile'],
    ['explain this cargo toml', 'explainCargoFile'],
    ['explain this rust package', 'explainCargoFile'],
    ['what rust version does this need', 'cargoVersionNeeded'],
    ['what rust edition is this', 'cargoVersionNeeded'],
    ['list rust dependencies', 'listRustDependencies'],
    ['list cargo dependencies', 'listRustDependencies'],
  ];
  for (const [phrase, type] of cases) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type, language: 'en' },
      phrase,
    );
  }
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, string][] = [
    ['go module samjhao', 'explainGoModule'],
    ['yeh go module samjhao', 'explainGoModule'],
    ['गो मॉड्यूल समझाओ', 'explainGoModule'],
    ['go version kya chahiye', 'goVersionNeeded'],
    ['is go module ko kaunsa go version chahiye', 'goVersionNeeded'],
    ['go dependencies batao', 'listGoDependencies'],
    ['cargo file samjhao', 'explainCargoFile'],
    ['कार्गो फाइल समझाओ', 'explainCargoFile'],
    ['rust version kya chahiye', 'cargoVersionNeeded'],
    ['rust dependencies batao', 'listRustDependencies'],
    ['रस्ट डिपेंडेंसी बताओ', 'listRustDependencies'],
  ];
  for (const [phrase, type] of cases) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type, language: 'hi' },
      phrase,
    );
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this go module',
    'never explain this cargo file',
    'go module mat samjhao',
    'cargo file mat batao',
    'गो मॉड्यूल मत समझाओ',
    'कार्गो फाइल मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Neighbours keep their own intents.
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('list dev dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('project summary').type, 'workspaceSummary');
  assert.notEqual(parseVoiceCommand('go to definition').type, 'explainGoModule');
  assert.notEqual(parseVoiceCommand('go to line 5').type, 'goVersionNeeded');
  assert.notEqual(
    parseVoiceCommand('explain this go module with ai').type,
    'explainGoModule',
  );
  assert.notEqual(
    parseVoiceCommand('explain this cargo file with ai').type,
    'explainCargoFile',
  );
  assert.notEqual(parseVoiceCommand('explain this function').type, 'explainCargoFile');
});

test('help: packages topic lists it, overview and topics under cap', () => {
  const topic = formatHelp('packages');
  assert.match(topic, /explain this go module/);
  assert.match(topic, /explain this cargo file/);
  assert.ok(topic.length < 500, `packages help is ${topic.length} chars`);
  assert.match(formatHelp('cargo'), /explain this cargo file/);
  assert.match(formatHelp('go module'), /explain this go module/);
  assert.match(formatHelp('rust'), /explain this cargo file/);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Go \/ Rust manifest reader by voice/);
});
