/**
 * Maven pom.xml reader tests — static XML parsing of
 * coordinates/packaging, parent named not fetched, notable
 * properties with secret-looking values hidden, modules,
 * profiles with activation, repositories by host only
 * (embedded credentials stripped), dependencies with
 * dependencyManagement separate and ${...} placeholders
 * resolved from literal properties or named, build plugins
 * with executions and pluginManagement separate, malformed
 * XML named unreadable with its line, caps, phrase parsing
 * with negations refused and neighbours (gradle phrases,
 * list dependencies, explain this file, what keys are here)
 * not hijacked, help lengths, and every stated README
 * command total matching package.json. Plain node:test;
 * editor wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatMavenDependencies,
  formatMavenExplain,
  formatMavenNoFile,
  formatMavenPlugins,
  formatMavenTooLarge,
  isPomFileName,
  parsePom,
  repositoryHost,
} from '../mavenPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const POM = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!-- a comment with <tags> inside -->',
  '<project xmlns="http://maven.apache.org/POM/4.0.0">',
  '  <parent>',
  '    <groupId>org.springframework.boot</groupId>',
  '    <artifactId>spring-boot-starter-parent</artifactId>',
  '    <version>3.2.0</version>',
  '  </parent>',
  '  <artifactId>demo</artifactId>',
  '  <packaging>jar</packaging>',
  '  <properties>',
  '    <java.version>17</java.version>',
  '    <maven.compiler.source>17</maven.compiler.source>',
  '    <maven.compiler.target>17</maven.compiler.target>',
  '    <junit.version>5.10.2</junit.version>',
  '    <sonar.token>sekrit-token-value</sonar.token>',
  '    <deploy.password>hunter2value</deploy.password>',
  '  </properties>',
  '  <modules>',
  '    <module>core</module>',
  '    <module>web</module>',
  '  </modules>',
  '  <dependencies>',
  '    <dependency>',
  '      <groupId>org.junit.jupiter</groupId>',
  '      <artifactId>junit-jupiter</artifactId>',
  '      <version>${junit.version}</version>',
  '      <scope>test</scope>',
  '    </dependency>',
  '    <dependency>',
  '      <groupId>com.acme</groupId>',
  '      <artifactId>lib</artifactId>',
  '      <version>${acme.version}</version>',
  '      <optional>true</optional>',
  '    </dependency>',
  '    <dependency>',
  '      <groupId>org.springframework.boot</groupId>',
  '      <artifactId>spring-boot-starter-web</artifactId>',
  '    </dependency>',
  '  </dependencies>',
  '  <dependencyManagement>',
  '    <dependencies>',
  '      <dependency>',
  '        <groupId>com.acme</groupId>',
  '        <artifactId>acme-bom</artifactId>',
  '        <version>1.4.0</version>',
  '        <type>pom</type>',
  '        <scope>import</scope>',
  '      </dependency>',
  '    </dependencies>',
  '  </dependencyManagement>',
  '  <repositories>',
  '    <repository>',
  '      <id>corp</id>',
  '      <url>https://deploy:pass123@maven.corp.example/releases?token=abc</url>',
  '    </repository>',
  '  </repositories>',
  '  <pluginRepositories>',
  '    <pluginRepository>',
  '      <id>corp-plugins</id>',
  '      <url>https://plugins.corp.example/maven2</url>',
  '    </pluginRepository>',
  '  </pluginRepositories>',
  '  <profiles>',
  '    <profile>',
  '      <id>prod</id>',
  '      <activation>',
  '        <activeByDefault>true</activeByDefault>',
  '        <jdk>17</jdk>',
  '      </activation>',
  '    </profile>',
  '    <profile>',
  '      <id>ci</id>',
  '      <activation>',
  '        <property><name>env.CI</name></property>',
  '      </activation>',
  '      <dependencies>',
  '        <dependency>',
  '          <groupId>com.acme</groupId>',
  '          <artifactId>ci-only</artifactId>',
  '          <version>2.0</version>',
  '        </dependency>',
  '      </dependencies>',
  '    </profile>',
  '  </profiles>',
  '  <build>',
  '    <pluginManagement>',
  '      <plugins>',
  '        <plugin>',
  '          <artifactId>maven-surefire-plugin</artifactId>',
  '          <version>3.1.2</version>',
  '        </plugin>',
  '      </plugins>',
  '    </pluginManagement>',
  '    <plugins>',
  '      <plugin>',
  '        <groupId>org.apache.maven.plugins</groupId>',
  '        <artifactId>maven-compiler-plugin</artifactId>',
  '        <version>3.11.0</version>',
  '        <executions>',
  '          <execution>',
  '            <phase>compile</phase>',
  '            <goals><goal>compile</goal></goals>',
  '          </execution>',
  '        </executions>',
  '      </plugin>',
  '    </plugins>',
  '  </build>',
  '</project>',
].join('\n');

test('parse: coordinates inherited, parent, properties, modules', () => {
  const info = parsePom(POM);
  assert.equal(info.unreadable, false);
  assert.equal(info.groupId, 'org.springframework.boot');
  assert.equal(info.groupIdInherited, true);
  assert.equal(info.artifactId, 'demo');
  assert.equal(info.version, '3.2.0');
  assert.equal(info.versionInherited, true);
  assert.equal(info.packaging, 'jar');
  assert.deepEqual(info.parent, {
    groupId: 'org.springframework.boot',
    artifactId: 'spring-boot-starter-parent',
    version: '3.2.0',
  });
  assert.deepEqual(info.modules, ['core', 'web']);
  const token = info.properties.find((p) => p.name === 'sonar.token');
  assert.equal(token?.hidden, true);
  assert.equal(token?.value, undefined);
  assert.equal(info.profileDependencies, 1);
});

test('explain: shape spoken, secrets and repo credentials hidden', () => {
  const spoken = formatMavenExplain(POM);
  assert.match(spoken, /This is pom\.xml, a Maven project/);
  assert.match(spoken, /groupId org\.springframework\.boot \(inherited/);
  assert.match(spoken, /artifactId demo, version 3\.2\.0 \(inherited/);
  assert.match(spoken, /packaging jar/);
  assert.match(spoken, /did not run mvn or download anything; this is read-only/);
  assert.match(spoken, /settings\.xml was not read/);
  assert.match(
    spoken,
    /parent is org\.springframework\.boot:spring-boot-starter-parent:3\.2\.0; the parent pom was not fetched/,
  );
  assert.match(spoken, /Notable properties: java\.version = 17/);
  assert.match(spoken, /maven\.compiler\.source = 17/);
  assert.match(spoken, /sonar\.token \(value hidden\)/);
  assert.match(spoken, /deploy\.password \(value hidden\)/);
  assert.doesNotMatch(spoken, /sekrit-token-value/);
  assert.doesNotMatch(spoken, /hunter2value/);
  assert.match(spoken, /2 modules: core, web/);
  assert.match(spoken, /2 profiles: prod \(active by default, jdk 17\)/);
  assert.match(spoken, /ci \(property env\.CI is set\)/);
  assert.match(spoken, /Repositories \(host only\): corp at host maven\.corp\.example/);
  assert.match(spoken, /plugin repository corp-plugins at host plugins\.corp\.example/);
  assert.doesNotMatch(spoken, /pass123/);
  assert.doesNotMatch(spoken, /deploy:/);
  assert.doesNotMatch(spoken, /token=abc/);
  assert.doesNotMatch(spoken, /\/releases/);
});

test('dependencies: resolved and unresolved placeholders, managed separate', () => {
  const spoken = formatMavenDependencies(POM);
  assert.match(spoken, /Maven dependencies from pom\.xml \(3\)/);
  assert.match(
    spoken,
    /org\.junit\.jupiter:junit-jupiter, version 5\.10\.2, scope test/,
  );
  assert.match(
    spoken,
    /com\.acme:lib, version \$\{acme\.version\} \(not resolved here\), optional/,
  );
  assert.match(
    spoken,
    /spring-boot-starter-web, no version here/,
  );
  assert.match(
    spoken,
    /dependencyManagement pins 1 version .*com\.acme:acme-bom, version 1\.4\.0, scope import, type pom/,
  );
  assert.match(spoken, /Profiles declare 1 more dependency, not listed here/);
  assert.match(spoken, /did not run mvn/);
});

test('plugins: executions with phases and goals, managed separate', () => {
  const spoken = formatMavenPlugins(POM);
  assert.match(spoken, /Build plugins from pom\.xml \(1\)/);
  assert.match(
    spoken,
    /org\.apache\.maven\.plugins:maven-compiler-plugin, version 3\.11\.0, executions: compile at phase compile/,
  );
  assert.match(
    spoken,
    /pluginManagement pins versions for 1 plugin: maven-surefire-plugin, version 3\.1\.2/,
  );
  assert.match(spoken, /did not run mvn/);
  const bare = formatMavenPlugins('<project><artifactId>x</artifactId></project>');
  assert.match(bare, /declares no build plugins/);
});

test('malformed, wrong root, empty: named unreadable honestly', () => {
  const broken = [
    '<project>',
    '  <artifactId>demo</artifactId>',
    '  <dependencies>',
    '</project>',
  ].join('\n');
  const info = parsePom(broken);
  assert.equal(info.unreadable, true);
  assert.equal(info.errorLine, 4);
  assert.match(formatMavenExplain(broken), /unreadable; the XML is malformed near line 4/);
  assert.match(
    formatMavenExplain('<settings><servers/></settings>'),
    /is not a Maven pom; its root element is settings, not project/,
  );
  assert.match(formatMavenExplain('  '), /is empty, so it is unreadable/);
  assert.match(
    formatMavenExplain('<project><artifactId>unclosed'),
    /unreadable; the XML is malformed near line 1/,
  );
});

test('xml scanner: CDATA, entities, attributes, self-closing', () => {
  const pom = [
    '<project>',
    '  <groupId>com.acme</groupId>',
    '  <artifactId>demo&amp;co</artifactId>',
    '  <version>1.0</version>',
    '  <properties><note><![CDATA[a < b]]></note></properties>',
    '  <modules><module>core</module></modules>',
    '</project>',
  ].join('\n');
  const info = parsePom(pom);
  assert.equal(info.unreadable, false);
  assert.equal(info.artifactId, 'demo&co');
  assert.equal(
    repositoryHost('https://user:pass@repo.example.com:8443/x?y=1'),
    'repo.example.com',
  );
  assert.equal(repositoryHost('${repo.url}'), undefined);
});

test('caps: long dependency lists are counted, not dumped', () => {
  const deps = Array.from({ length: 15 }, (_, i) =>
    `<dependency><groupId>g</groupId><artifactId>a${i}</artifactId><version>1</version></dependency>`,
  ).join('');
  const spoken = formatMavenDependencies(
    `<project><artifactId>x</artifactId><dependencies>${deps}</dependencies></project>`,
  );
  assert.match(spoken, /\(15\)/);
  assert.match(spoken, /and 3 more/);
});

test('no file and too large are honest, settings never read', () => {
  assert.match(formatMavenNoFile('Main.java'), /open file is Main\.java/);
  assert.match(formatMavenNoFile('Main.java'), /settings\.xml was not read/);
  assert.match(formatMavenNoFile(undefined), /no pom\.xml in the workspace/);
  assert.match(formatMavenTooLarge('pom.xml'), /over one megabyte/);
  assert.equal(isPomFileName('pom.xml'), true);
  assert.equal(isPomFileName('settings.xml'), false);
  assert.equal(isPomFileName('Main.java'), false);
});

test('hindi answers are Devanagari', () => {
  const spoken = formatMavenExplain(POM, 'hi');
  assert.match(spoken, /यह pom\.xml है/);
  assert.match(spoken, /मैंने mvn नहीं चलाया/);
  assert.match(spoken, /settings\.xml नहीं पढ़ा गया/);
  assert.match(spoken, /sonar\.token \(value छिपा है\)/);
  assert.doesNotMatch(spoken, /sekrit-token-value/);
  assert.doesNotMatch(spoken, /pass123/);
  assert.match(formatMavenDependencies(POM, 'hi'), /Maven dependencies/);
  assert.match(formatMavenPlugins(POM, 'hi'), /build plugins/);
  assert.match(formatMavenNoFile('Main.java', 'hi'), /खुली फाइल Main\.java है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this pom'), {
    type: 'explainMavenPom',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list maven dependencies'), {
    type: 'listMavenDependencies',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what plugins does this build use'), {
    type: 'listMavenPlugins',
    language: 'en',
  });
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['pom samjhao', { type: 'explainMavenPom', language: 'hi' }],
    ['यह pom.xml समझाओ', { type: 'explainMavenPom', language: 'hi' }],
    ['maven dependencies batao', { type: 'listMavenDependencies', language: 'hi' }],
    ['maven plugins batao', { type: 'listMavenPlugins', language: 'hi' }],
    ['इस build में कौन से plugins हैं', { type: 'listMavenPlugins', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this pom',
    'never list maven dependencies',
    'pom mat samjhao',
    'maven dependencies mat batao',
    'pom मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('explain this gradle build'), {
    type: 'explainGradle',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list gradle dependencies'), {
    type: 'listGradleDependencies',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this pom with ai').type,
    'explainMavenPom',
  );
});

test('help: maven and pom aliases reach packages, caps hold', () => {
  assert.match(formatHelp('maven'), /list dependencies/);
  assert.match(formatHelp('pom'), /list dependencies/);
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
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
  assert.match(readme, /Maven pom\.xml reader by voice/);
});
