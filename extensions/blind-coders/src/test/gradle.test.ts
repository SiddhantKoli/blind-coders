/**
 * Gradle reader tests — static scanning (Groovy and Kotlin
 * DSL, strings/comments respected by the block tracker,
 * malformed input warned by line), the spoken summary
 * (plugins with versions, repositories, Android basics,
 * Java/Kotlin versions, dependencies with catalog/project
 * references named, tasks defined in the file only, included
 * modules, version catalog, wrapper version, gradle.properties
 * with secret-looking values hidden), phrase parsing with
 * negations refused and neighbours (list dependencies, list
 * tasks, makefile/cmake target phrases, explain this file)
 * not hijacked, help lengths, and every stated README command
 * total matching package.json. Plain node:test; editor
 * wiring is covered in simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatGradleDependencies,
  formatGradleExplain,
  formatGradleNoFile,
  formatGradleTasks,
  formatGradleTooLarge,
  formatPropertiesSummary,
  gradleFileKind,
  isGradleFileName,
  isSecretPropertyName,
  parseGradle,
  parseProperties,
  parseVersionCatalog,
  scanGradle,
  wrapperVersion,
} from '../gradlePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const KTS = [
  'plugins {',
  '    alias(libs.plugins.android.application) apply false',
  '    kotlin("android") version "1.9.24"',
  '    id("com.google.gms.google-services") version "4.4.2" apply false',
  '}',
  'android {',
  '    namespace = "com.example.app"',
  '    compileSdk = 34',
  '    defaultConfig {',
  '        applicationId = "com.example.app"',
  '        minSdk = 24',
  '        targetSdk = 34',
  '        versionCode = 3',
  '        versionName = "1.2"',
  '    }',
  '    compileOptions {',
  '        sourceCompatibility = JavaVersion.VERSION_17',
  '        targetCompatibility = JavaVersion.VERSION_17',
  '    }',
  '    kotlinOptions { jvmTarget = "17" }',
  '}',
  'repositories {',
  '    google()',
  '    mavenCentral()',
  '    maven { url = uri("https://user:pass@maven.example.com/releases?token=x") }',
  '}',
  'dependencies {',
  '    implementation(libs.androidx.core.ktx)',
  '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
  '    implementation(project(":core"))',
  '    testImplementation("junit:junit:4.13.2")',
  '    implementation(platform("androidx.compose:compose-bom:2024.06.00"))',
  '}',
  'tasks.register<Copy>("copyDocs") { from("docs") }',
  'val greet by tasks.registering { doLast { println("hi } not a brace") } }',
  '// a comment with a } brace and a "quote',
].join('\n');

const GROOVY = [
  "plugins { id 'java'; id 'org.springframework.boot' version '3.2.0' }",
  "group = 'com.example'",
  "version = '0.1.0'",
  'java { toolchain { languageVersion = JavaLanguageVersion.of(21) } }',
  'repositories { mavenCentral() }',
  'dependencies {',
  "    implementation 'org.springframework.boot:spring-boot-starter-web'",
  "    implementation group: 'com.google.guava', name: 'guava', version: '32.1'",
  "    runtimeOnly 'org.postgresql:postgresql:42.7'",
  '}',
  "task hello { doLast { println 'hi' } }",
  "tasks.create('bundle', Zip) { }",
  "task('report', type: Copy) { }",
].join('\n');

const SETTINGS = [
  'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }',
  'rootProject.name = "Demo"',
  'include(":app", ":core")',
  "include ':feature'",
  'includeBuild("../shared")',
].join('\n');

const CATALOG = [
  '[versions]',
  'agp = "8.5.2"',
  'kotlin = "1.9.24"',
  '[libraries]',
  'androidx-core-ktx = { module = "androidx.core:core-ktx", version.ref = "agp" }',
  'junit = "junit:junit:4.13.2"',
  '[plugins]',
  'android-application = { id = "com.android.application", version.ref = "agp" }',
  '[bundles]',
  'compose = ["androidx-core-ktx", "junit"]',
].join('\n');

const PROPERTIES = [
  'org.gradle.jvmargs=-Xmx2048m',
  'org.gradle.parallel=true',
  'android.useAndroidX=true',
  'kotlin.code.style=official',
  'signing.storePassword=hunter2secret',
  'apiKey=another-secret-value',
  'MY_TOKEN=tok-secret-value',
  'some.custom.setting=whatever',
].join('\n');

test('scan: strings and comments never disturb block tracking', () => {
  const { malformed } = scanGradle(KTS);
  assert.deepEqual(malformed, []);
  const info = parseGradle(KTS);
  assert.deepEqual(info.topBlocks, [
    'plugins',
    'android',
    'repositories',
    'dependencies',
    'register',
    'registering',
  ]);
  const tricky = parseGradle(
    [
      'def s = """triple { quoted } text"""',
      "def t = '''single { triple }'''",
      '/* block { comment } /* nested } */ still comment */',
      'dependencies { implementation("g:a:1") }',
    ].join('\n'),
  );
  assert.deepEqual(tricky.malformed, []);
  assert.equal(tricky.dependencies.length, 1);
});

test('scan: malformed input warned by line, never half-read silently', () => {
  assert.ok(parseGradle('android { compileSdk 34').malformed.length > 0);
  assert.ok(parseGradle('def s = "unterminated').malformed.length > 0);
  assert.ok(parseGradle('/* unterminated comment').malformed.length > 0);
  assert.ok(parseGradle('}').malformed.length > 0);
  const spoken = formatGradleExplain('android { compileSdk 34');
  assert.match(spoken, /Warning: part of the file did not parse cleanly/);
});

test('parse kotlin dsl: plugins, android, repositories, deps, tasks', () => {
  const info = parseGradle(KTS);
  assert.deepEqual(
    info.plugins.map((p) => [p.id, p.version, p.applyFalse, p.catalogRef]),
    [
      ['libs.plugins.android.application', undefined, true, true],
      ['kotlin android', '1.9.24', false, false],
      ['com.google.gms.google-services', '4.4.2', true, false],
    ],
  );
  assert.deepEqual(info.android, {
    namespace: 'com.example.app',
    compileSdk: '34',
    applicationId: 'com.example.app',
    minSdk: '24',
    targetSdk: '34',
    versionCode: '3',
    versionName: '1.2',
  });
  assert.equal(info.javaVersion, '17');
  assert.equal(info.kotlinJvmTarget, '17');
  assert.deepEqual(
    info.repositories.map((r) => r.name),
    ['google', 'mavenCentral', 'maven'],
  );
  // Repository URL spoken without credentials or query string.
  assert.equal(info.repositories[2].url, 'https://maven.example.com/releases');
  assert.deepEqual(
    info.dependencies.map((d) => [d.configuration, d.coordinate, d.kind]),
    [
      ['implementation', 'libs.androidx.core.ktx', 'catalog'],
      ['implementation', 'com.squareup.okhttp3:okhttp:4.12.0', 'coordinate'],
      ['implementation', ':core', 'project'],
      ['testImplementation', 'junit:junit:4.13.2', 'coordinate'],
      [
        'implementation',
        'platform androidx.compose:compose-bom:2024.06.00',
        'platform',
      ],
    ],
  );
  assert.deepEqual(info.tasks, [
    { name: 'copyDocs', type: 'Copy' },
    { name: 'greet', type: undefined },
  ]);
});

test('parse groovy dsl: plugins, group/version, toolchain, map deps, tasks', () => {
  const info = parseGradle(GROOVY);
  assert.deepEqual(
    info.plugins.map((p) => [p.id, p.version]),
    [
      ['java', undefined],
      ['org.springframework.boot', '3.2.0'],
    ],
  );
  assert.equal(info.group, 'com.example');
  assert.equal(info.version, '0.1.0');
  assert.equal(info.javaVersion, '21');
  assert.deepEqual(
    info.dependencies.map((d) => d.coordinate),
    [
      'org.springframework.boot:spring-boot-starter-web',
      'com.google.guava:guava:32.1',
      'org.postgresql:postgresql:42.7',
    ],
  );
  assert.deepEqual(info.tasks, [
    { name: 'hello', type: undefined },
    { name: 'bundle', type: 'Zip' },
    { name: 'report', type: 'Copy' },
  ]);
});

test('parse settings: modules, included builds, root name, repositories', () => {
  const info = parseGradle(SETTINGS);
  assert.equal(info.rootProjectName, 'Demo');
  assert.deepEqual(info.includedModules, [':app', ':core', ':feature']);
  assert.deepEqual(info.includedBuilds, ['../shared']);
  assert.deepEqual(
    info.repositories.map((r) => r.name),
    ['google', 'mavenCentral', 'gradlePluginPortal'],
  );
});

test('explain: full spoken summary with settings, catalog, wrapper, properties', () => {
  const spoken = formatGradleExplain(KTS, 'en', 'build.gradle.kts', {
    settingsText: SETTINGS,
    catalogText: CATALOG,
    wrapperText:
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip',
    propertiesText: PROPERTIES,
  });
  assert.match(spoken, /This is build\.gradle\.kts/);
  assert.match(spoken, /did not run gradle or download anything; this is read-only/);
  assert.match(spoken, /3 plugins:/);
  assert.match(spoken, /kotlin android \(version 1\.9\.24\)/);
  assert.match(spoken, /Repositories: google, mavenCentral, maven at https:\/\/maven\.example\.com\/releases/);
  assert.doesNotMatch(spoken, /user:pass|token=x/);
  assert.match(spoken, /compileSdk 34, minSdk 24, targetSdk 34/);
  assert.match(spoken, /applicationId com\.example\.app, versionName 1\.2/);
  assert.match(spoken, /Java 17, Kotlin JVM target 17/);
  assert.match(spoken, /5 dependencies across implementation, testImplementation/);
  assert.match(spoken, /2 tasks are defined in this file: copyDocs \(Copy type\), greet/);
  assert.match(spoken, /3 modules are included in the settings file: :app, :core, :feature/);
  assert.match(spoken, /version catalog gradle\/libs\.versions\.toml has 2 versions/);
  assert.match(spoken, /androidx-core-ktx: androidx\.core:core-ktx:8\.5\.2 \(version agp\)/);
  assert.match(spoken, /gradle wrapper is version 8\.7 \(bin\)/);
  assert.match(spoken, /org\.gradle\.jvmargs = -Xmx2048m/);
  assert.doesNotMatch(spoken, /hunter2secret|another-secret-value|tok-secret-value/);
  assert.match(spoken, /signing\.storePassword \(value hidden\)/);
});

test('explain settings and properties files directly', () => {
  const settings = formatGradleExplain(SETTINGS, 'en', 'settings.gradle.kts');
  assert.match(settings, /root project is named Demo/);
  assert.match(settings, /3 modules are included: :app, :core, :feature/);
  assert.match(settings, /Included builds: \.\.\/shared/);
  const properties = formatGradleExplain(PROPERTIES, 'en', 'gradle.properties');
  assert.match(properties, /Gradle settings: org\.gradle\.jvmargs/);
  assert.match(properties, /android\.useAndroidX = true/);
  assert.doesNotMatch(properties, /hunter2secret/);
});

test('dependencies and tasks: capped, catalog/project named, lifecycle not invented', () => {
  const deps = formatGradleDependencies(KTS, 'en', 'build.gradle.kts');
  assert.match(deps, /declares 5 dependencies:/);
  assert.match(deps, /implementation: libs\.androidx\.core\.ktx \(version catalog reference\)/);
  assert.match(deps, /implementation: :core \(project dependency\)/);
  const many = [
    'dependencies {',
    ...Array.from({ length: 20 }, (_, n) => `    implementation("g:a${n}:1")`),
    '}',
  ].join('\n');
  assert.match(formatGradleDependencies(many), /declares 20 dependencies:.*and 8 more/);
  const tasks = formatGradleTasks(KTS, 'en', 'build.gradle.kts');
  assert.match(tasks, /defines 2 tasks: copyDocs \(Copy type\), greet/);
  assert.match(tasks, /Standard lifecycle tasks are not listed/);
  const noTasks = formatGradleTasks(GROOVY.replace(/task[\s\S]*$/, ''));
  assert.match(noTasks, /defines no tasks/);
  assert.match(noTasks, /build, test and clean are not listed/);
  // Asked from the settings file, answers come from the sibling build.
  const fromSettings = formatGradleDependencies(SETTINGS, 'en', 'settings.gradle.kts', {
    buildText: KTS,
    buildName: 'build.gradle.kts',
  });
  assert.match(fromSettings, /build\.gradle\.kts declares 5 dependencies/);
});

test('properties: secret-looking values hidden, org.gradle summarized', () => {
  assert.equal(isSecretPropertyName('signing.storePassword'), true);
  assert.equal(isSecretPropertyName('apiKey'), true);
  assert.equal(isSecretPropertyName('MY_TOKEN'), true);
  assert.equal(isSecretPropertyName('org.gradle.parallel'), false);
  assert.equal(isSecretPropertyName('android.useAndroidX'), false);
  const parsed = parseProperties(PROPERTIES);
  assert.equal(parsed.find((p) => p.key === 'apiKey')?.secret, true);
  const spoken = formatPropertiesSummary(PROPERTIES, 'en');
  assert.match(spoken, /org\.gradle\.parallel = true/);
  assert.match(spoken, /apiKey \(value hidden\)/);
  assert.match(spoken, /MY_TOKEN \(value hidden\)/);
  assert.doesNotMatch(spoken, /hunter2secret|another-secret|tok-secret/);
  // Non-setting values are names only.
  assert.doesNotMatch(spoken, /whatever/);
});

test('version catalog and wrapper parsing', () => {
  const catalog = parseVersionCatalog(CATALOG);
  assert.equal(catalog.versions.length, 2);
  assert.equal(catalog.libraries.length, 2);
  assert.equal(catalog.plugins.length, 1);
  assert.deepEqual(catalog.bundles.map((b) => b.label), ['compose (2 libraries)']);
  assert.equal(
    wrapperVersion(
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-all.zip',
    ),
    '8.9 (all)',
  );
  assert.equal(wrapperVersion('distributionBase=GRADLE_USER_HOME'), undefined);
});

test('file names, no-file and too-large honesty', () => {
  assert.equal(gradleFileKind('build.gradle'), 'build');
  assert.equal(gradleFileKind('build.gradle.kts'), 'build');
  assert.equal(gradleFileKind('settings.gradle.kts'), 'settings');
  assert.equal(gradleFileKind('gradle.properties'), 'properties');
  assert.equal(isGradleFileName('app.gradle'), false);
  assert.match(formatGradleNoFile('main.kt'), /open file is main\.kt/);
  assert.match(formatGradleTooLarge('build.gradle'), /over one megabyte/);
  assert.match(formatGradleTooLarge('build.gradle', 'hi'), /एक megabyte से बड़ी/);
});

test('hindi answers are spoken in Devanagari', () => {
  const spoken = formatGradleExplain(KTS, 'hi', 'build.gradle.kts', {
    settingsText: SETTINGS,
  });
  assert.match(spoken, /यह build\.gradle\.kts है। मैंने gradle नहीं चलाया/);
  assert.match(spoken, /plugins हैं/);
  assert.match(spoken, /modules शामिल हैं/);
  assert.match(formatGradleDependencies(KTS, 'hi'), /dependencies हैं/);
  assert.match(formatGradleTasks(KTS, 'hi'), /tasks बनाए गए हैं/);
});

test('phrases: english intents', () => {
  const cases: [string, object][] = [
    ['explain this gradle build', { type: 'explainGradle', language: 'en' }],
    ['explain this gradle', { type: 'explainGradle', language: 'en' }],
    ['explain build.gradle.kts', { type: 'explainGradle', language: 'en' }],
    ['list gradle dependencies', { type: 'listGradleDependencies', language: 'en' }],
    [
      'what dependencies does this gradle build have',
      { type: 'listGradleDependencies', language: 'en' },
    ],
    ['what gradle tasks are defined', { type: 'listGradleTasks', language: 'en' }],
    ['list gradle tasks', { type: 'listGradleTasks', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish intents', () => {
  const cases: [string, object][] = [
    ['gradle build samjhao', { type: 'explainGradle', language: 'hi' }],
    ['यह gradle समझाओ', { type: 'explainGradle', language: 'hi' }],
    ['gradle dependencies batao', { type: 'listGradleDependencies', language: 'hi' }],
    ['gradle ke tasks batao', { type: 'listGradleTasks', language: 'hi' }],
    ['ग्रेडल के tasks बताओ', { type: 'listGradleTasks', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this gradle build',
    'never list gradle dependencies',
    'gradle build mat samjhao',
    'gradle dependencies mat batao',
    'gradle मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Neighbours keep their intents.
  assert.notEqual(parseVoiceCommand('list dependencies').type, 'listGradleDependencies');
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.deepEqual(parseVoiceCommand('what targets does this makefile have'), {
    type: 'listMakefileTargets',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what targets does this cmake have'), {
    type: 'listCMakeTargets',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this gradle build with ai').type,
    'explainGradle',
  );
});

test('help: gradle aliases reach running, overview and topics under cap', () => {
  assert.match(formatHelp('gradle'), /explain this makefile/);
  assert.match(formatHelp('android build'), /explain this makefile/);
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
  assert.match(readme, /Gradle reader by voice/);
});
