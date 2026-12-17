/**
 * sbt reader tests — static scanning (settings := / += /
 * ++=, libraryDependencies, lazy val projects, strings
 * including triple-quoted and interpolated, comments,
 * malformed input warned by line), the spoken summary
 * (name/organization/version/scalaVersion, sbt version from
 * build.properties, projects with dependsOn/aggregate,
 * plugins from plugins.sbt, %% vs % with Test scope and
 * exclusions counted, secret-looking values hidden,
 * resolver URLs host only), phrase parsing with negations
 * refused and neighbours (gradle/maven phrases, list
 * dependencies, explain this file) not hijacked, help
 * lengths, and every stated README command total matching
 * package.json. Plain node:test; editor wiring is covered
 * in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatSbtDependencies,
  formatSbtExplain,
  formatSbtNoFile,
  formatSbtScalaVersion,
  formatSbtTooLarge,
  isSbtFileName,
  isSecretSettingName,
  parseSbt,
  resolverHost,
  sbtVersionFromProperties,
  scanSbt,
} from '../sbtPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const BUILD = [
  'ThisBuild / scalaVersion := "2.13.12"',
  'ThisBuild / organization := "com.example"',
  'name := "demo"',
  'version := "0.1.0"',
  'crossScalaVersions := Seq("2.13.12", "3.3.1")',
  'libraryDependencies ++= Seq(',
  '  "org.typelevel" %% "cats-core" % "2.10.0",',
  '  "org.scalatest" %% "scalatest" % "3.2.17" % Test,',
  '  "com.google.guava" % "guava" % "32.1" exclude("com.google.code.findbugs", "jsr305") excludeAll(ExclusionRule("x")),',
  '  Dependencies.http4s',
  ')',
  'libraryDependencies += "io.circe" %% "circe-core" % circeVersion',
  'lazy val util = (project in file("util"))',
  'lazy val core = (project in file("core"))',
  '  .dependsOn(util)',
  '  .settings(name := "core")',
  'lazy val root = (project in file("."))',
  '  .aggregate(core, util)',
  '  .enablePlugins(JavaAppPackaging)',
  'resolvers += "Sonatype" at "https://user:pass@oss.sonatype.org/content/repositories/releases?token=abc"',
  'sonatypePassword := "hunter2secret"',
  'credentials += Credentials("Realm", "host", "u", "p")',
  'val apiToken = "tok-secret-value"',
  'val msg = """triple { brace } text"""',
  'val interp = s"hello ${name} { not a brace }"',
  "// a comment with a } brace and a \"quote",
  '/* block { comment } /* nested } */ still comment */',
].join('\n');

const PLUGINS = [
  'addSbtPlugin("org.scalameta" % "sbt-scalafmt" % "2.5.2")',
  'addSbtPlugin("com.eed3si9n" % "sbt-assembly" % "2.1.5")',
].join('\n');

test('scan: strings and comments never disturb balance', () => {
  assert.deepEqual(scanSbt(BUILD).malformed, []);
  const info = parseSbt(BUILD);
  assert.equal(info.name, 'demo');
  assert.equal(info.dependencies.length, 5);
  assert.equal(info.projects.length, 3);
});

test('scan: malformed input warned by line, never half-read silently', () => {
  assert.ok(parseSbt('lazy val x = (project in file("x")').malformed.length > 0);
  assert.ok(parseSbt('name := "unterminated').malformed.length > 0);
  assert.ok(parseSbt('/* unterminated comment').malformed.length > 0);
  assert.ok(parseSbt('}').malformed.length > 0);
  const spoken = formatSbtExplain('lazy val x = (project in file("x")');
  assert.match(spoken, /Warning: part of the file did not parse cleanly/);
});

test('parse: identity settings, scoped and old-style spellings', () => {
  const info = parseSbt(BUILD);
  assert.equal(info.organization, 'com.example');
  assert.equal(info.version, '0.1.0');
  assert.equal(info.scalaVersion, '2.13.12');
  assert.deepEqual(info.crossScalaVersions, ['2.13.12', '3.3.1']);
  const old = parseSbt(
    ['scalaVersion in ThisBuild := "3.3.1"', 'name := "old"'].join('\n'),
  );
  assert.equal(old.scalaVersion, '3.3.1');
  // A variable scalaVersion is named, never evaluated.
  const variable = parseSbt(
    ['val scala3Version = "3.3.1"', 'scalaVersion := scala3Version'].join('\n'),
  );
  assert.equal(variable.scalaVersion, undefined);
  assert.equal(variable.scalaVersionExpr, 'scala3Version');
});

test('parse: dependencies with %% vs %, Test scope, exclusions', () => {
  const info = parseSbt(BUILD);
  assert.deepEqual(
    info.dependencies.map((d) => [
      d.org,
      d.name,
      d.version,
      d.cross,
      d.scope,
      d.exclusions,
      d.expression,
    ]),
    [
      ['org.typelevel', 'cats-core', '2.10.0', true, undefined, 0, undefined],
      ['org.scalatest', 'scalatest', '3.2.17', true, 'Test', 0, undefined],
      ['com.google.guava', 'guava', '32.1', false, undefined, 2, undefined],
      [undefined, undefined, undefined, false, undefined, 0, 'Dependencies.http4s'],
      ['io.circe', 'circe-core', 'circeVersion', true, undefined, 0, undefined],
    ],
  );
  assert.equal(info.dependencies[4].versionExpr, true);
});

test('parse: projects with dependsOn, aggregate, enablePlugins', () => {
  const info = parseSbt(BUILD);
  assert.deepEqual(
    info.projects.map((p) => [p.name, p.dir, p.dependsOn, p.aggregate]),
    [
      ['util', 'util', [], []],
      ['core', 'core', ['util'], []],
      ['root', '.', [], ['core', 'util']],
    ],
  );
  assert.deepEqual(info.enablePlugins, ['JavaAppPackaging']);
});

test('explain: full spoken summary with plugins and sbt version', () => {
  const spoken = formatSbtExplain(BUILD, 'en', 'build.sbt', {
    pluginsText: PLUGINS,
    buildPropertiesText: 'sbt.version=1.9.8\n',
  });
  assert.match(spoken, /This is build\.sbt/);
  assert.match(spoken, /did not run sbt or download anything; this is read-only/);
  assert.match(spoken, /name demo, organization com\.example, version 0\.1\.0/);
  assert.match(spoken, /Scala version is 2\.13\.12/);
  assert.match(spoken, /Cross-built for Scala 2\.13\.12, 3\.3\.1/);
  assert.match(spoken, /sbt version is 1\.9\.8 \(from project\/build\.properties\)/);
  assert.match(spoken, /3 projects are defined: util \(in util\), core \(in core; depends on util\), root \(aggregates core, util\)/);
  assert.match(spoken, /2 sbt plugins \(from project\/plugins\.sbt\): org\.scalameta % sbt-scalafmt % 2\.5\.2/);
  assert.match(spoken, /5 library dependencies/);
  assert.match(spoken, /Enabled plugins: JavaAppPackaging/);
  // Resolver host only; credentials/path/query never spoken.
  assert.match(spoken, /Resolvers \(host only\): Sonatype at oss\.sonatype\.org/);
  assert.doesNotMatch(spoken, /user:pass|token=abc|content\/repositories/);
  // Secret-looking values hidden, names only.
  assert.match(spoken, /values are hidden: sonatypePassword, credentials, apiToken/);
  assert.doesNotMatch(spoken, /hunter2secret|tok-secret-value/);
});

test('explain: plugins.sbt directly, too-large neighbours named', () => {
  const spoken = formatSbtExplain(PLUGINS, 'en', 'plugins.sbt', {
    buildPropertiesText: 'sbt.version=1.9.8',
  });
  assert.match(spoken, /This is plugins\.sbt/);
  assert.match(spoken, /2 sbt plugins: org\.scalameta/);
  const tooLarge = formatSbtExplain(BUILD, 'en', 'build.sbt', {
    pluginsProblem: 'tooLarge',
    buildPropertiesProblem: 'tooLarge',
  });
  assert.match(tooLarge, /project\/plugins\.sbt is over one megabyte/);
  assert.match(tooLarge, /project\/build\.properties is over one megabyte/);
});

test('dependencies: capped, cross/scope/exclusions spoken', () => {
  const deps = formatSbtDependencies(BUILD);
  assert.match(deps, /declares 5 library dependencies:/);
  assert.match(deps, /org\.typelevel %% cats-core % 2\.10\.0 \(cross-versioned, %%\)/);
  assert.match(deps, /org\.scalatest %% scalatest % 3\.2\.17 \(cross-versioned, %%; Test scope\)/);
  assert.match(deps, /com\.google\.guava % guava % 32\.1 \(plain %, not cross-versioned; 2 exclusions\)/);
  assert.match(deps, /Dependencies\.http4s \(expression, not evaluated\)/);
  const many = [
    'libraryDependencies ++= Seq(',
    ...Array.from(
      { length: 20 },
      (_, n) => `  "org.example" %% "lib${n}" % "1.0",`,
    ),
    ')',
  ].join('\n');
  assert.match(formatSbtDependencies(many), /declares 20 library dependencies:.*and 8 more/);
  assert.match(
    formatSbtDependencies('name := "x"'),
    /declares no library dependencies/,
  );
  // Asked from plugins.sbt, answers come from the sibling build.
  const fromPlugins = formatSbtDependencies(PLUGINS, 'en', 'plugins.sbt', {
    buildText: BUILD,
    buildName: 'build.sbt',
  });
  assert.match(fromPlugins, /build\.sbt declares 5 library dependencies/);
});

test('scala version: stated, variable, and honestly absent', () => {
  const spoken = formatSbtScalaVersion(BUILD);
  assert.match(spoken, /This uses Scala 2\.13\.12/);
  assert.match(spoken, /Cross Scala versions: 2\.13\.12, 3\.3\.1/);
  const variable = formatSbtScalaVersion('scalaVersion := scala3Version');
  assert.match(variable, /set from scala3Version, which I did not evaluate/);
  const absent = formatSbtScalaVersion('name := "x"');
  assert.match(absent, /No scalaVersion is set in build\.sbt/);
  assert.match(absent, /not assuming a default/);
});

test('secrets, resolver host, build.properties, file names', () => {
  assert.equal(isSecretSettingName('sonatypePassword'), true);
  assert.equal(isSecretSettingName('apiKey'), true);
  assert.equal(isSecretSettingName('credentials'), true);
  assert.equal(isSecretSettingName('scalaVersion'), false);
  assert.equal(isSecretSettingName('organization'), false);
  assert.equal(
    resolverHost('https://user:pass@maven.example.com/releases?x=1'),
    'maven.example.com',
  );
  assert.equal(resolverHost('not a url'), undefined);
  assert.equal(sbtVersionFromProperties('# comment\nsbt.version=1.9.8\n'), '1.9.8');
  assert.equal(sbtVersionFromProperties('other=1'), undefined);
  assert.equal(isSbtFileName('build.sbt'), true);
  assert.equal(isSbtFileName('plugins.sbt'), true);
  assert.equal(isSbtFileName('build.scala'), false);
  assert.match(formatSbtNoFile('Main.scala'), /open file is Main\.scala/);
  assert.match(formatSbtTooLarge('build.sbt'), /over one megabyte/);
  assert.match(formatSbtTooLarge('build.sbt', 'hi'), /एक megabyte से बड़ी/);
});

test('hindi answers are spoken in Devanagari', () => {
  const spoken = formatSbtExplain(BUILD, 'hi', 'build.sbt', {
    pluginsText: PLUGINS,
    buildPropertiesText: 'sbt.version=1.9.8',
  });
  assert.match(spoken, /यह build\.sbt है। मैंने sbt नहीं चलाया/);
  assert.match(spoken, /Scala version 2\.13\.12 है/);
  assert.match(spoken, /projects बनाए गए हैं/);
  assert.match(spoken, /sbt plugins हैं/);
  assert.doesNotMatch(spoken, /hunter2secret/);
  assert.match(formatSbtDependencies(BUILD, 'hi'), /library dependencies हैं/);
  assert.match(formatSbtScalaVersion(BUILD, 'hi'), /Scala version 2\.13\.12 है/);
});

test('phrases: english intents', () => {
  const cases: [string, object][] = [
    ['explain this sbt build', { type: 'explainSbt', language: 'en' }],
    ['explain this sbt', { type: 'explainSbt', language: 'en' }],
    ['explain build.sbt', { type: 'explainSbt', language: 'en' }],
    ['list sbt dependencies', { type: 'listSbtDependencies', language: 'en' }],
    [
      'what dependencies does this sbt build have',
      { type: 'listSbtDependencies', language: 'en' },
    ],
    [
      'what scala version does this use',
      { type: 'sbtScalaVersion', language: 'en' },
    ],
    ['scala version', { type: 'sbtScalaVersion', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish intents', () => {
  const cases: [string, object][] = [
    ['sbt build samjhao', { type: 'explainSbt', language: 'hi' }],
    ['यह sbt समझाओ', { type: 'explainSbt', language: 'hi' }],
    ['sbt dependencies batao', { type: 'listSbtDependencies', language: 'hi' }],
    ['scala version batao', { type: 'sbtScalaVersion', language: 'hi' }],
    ['कौन सा scala version है', { type: 'sbtScalaVersion', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this sbt build',
    'never list sbt dependencies',
    'sbt build mat samjhao',
    'sbt dependencies mat batao',
    'sbt मत समझाओ',
    'do not tell me the scala version',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Neighbours keep their intents.
  assert.deepEqual(parseVoiceCommand('explain this gradle build'), {
    type: 'explainGradle',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list gradle dependencies'), {
    type: 'listGradleDependencies',
    language: 'en',
  });
  assert.notEqual(
    parseVoiceCommand('explain this maven build').type,
    'explainSbt',
  );
  assert.notEqual(
    parseVoiceCommand('list maven dependencies').type,
    'listSbtDependencies',
  );
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this sbt build with ai').type,
    'explainSbt',
  );
});

test('help: sbt aliases reach running, overview and topics under cap', () => {
  assert.match(formatHelp('sbt'), /explain this makefile/);
  assert.match(formatHelp('scala build'), /explain this makefile/);
  assert.ok(formatHelp('running').length < 500, 'running under 500');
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
  assert.match(readme, /sbt reader by voice/);
});
