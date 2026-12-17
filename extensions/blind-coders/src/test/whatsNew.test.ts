/**
 * What's-new discoverability tests — catalogue size and
 * groups, EVERY example phrase run through the real parser
 * (non-unknown, never whats-new itself, so the tour can
 * never advertise a dead phrase), grouped tour cap with
 * continuation honesty, area filter incl. unknown-area
 * honesty, deterministic surprise rotation, phrases in
 * English, Hinglish and Devanagari Hindi, negations
 * refused, neighbours (help overview/topics, changelog,
 * release notes, tutorial) not hijacked, and help caps.
 * Plain node:test; the editor wiring is covered end to end
 * in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  WHATS_NEW_AREAS,
  WHATS_NEW_CATALOGUE,
  WHATS_NEW_TOUR_CAP,
  entriesForArea,
  formatSurpriseCommand,
  formatWhatsNewArea,
  formatWhatsNewTour,
  resolveWhatsNewArea,
  surpriseEntry,
} from '../whatsNewPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

test('catalogue: curated groups cover the recent features', () => {
  assert.equal(WHATS_NEW_CATALOGUE.length, 19);
  assert.deepEqual(
    WHATS_NEW_AREAS.map((area) => area.id),
    ['testing', 'git', 'reading', 'errors', 'config', 'planning'],
  );
  const ids = WHATS_NEW_CATALOGUE.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'entry ids are unique');
  for (const expected of [
    'intent-repair',
    'listening-budget',
    'workflow-planner',
    'complexity',
    'test-results',
    'error-memory',
    'diff-risk',
    'lockfile-health',
    'where-was-i',
    'api-surface',
    'release-notes',
    'test-gap',
    'env-usage',
    'keybinding-conflicts',
    'test-names',
    'hot-files',
    'dockerfile-reader',
    'tsconfig-reader',
    'cron-reader',
  ]) {
    assert.ok(ids.includes(expected), `catalogue includes ${expected}`);
  }
  for (const area of WHATS_NEW_AREAS) {
    assert.ok(
      entriesForArea(area.id).length > 0,
      `${area.id} has entries`,
    );
  }
  for (const entry of WHATS_NEW_CATALOGUE) {
    assert.ok(
      WHATS_NEW_AREAS.some((area) => area.id === entry.area),
      `${entry.id} belongs to a real area`,
    );
    assert.ok(entry.summaryEn.length > 20, `${entry.id} has a one-liner`);
    assert.match(entry.summaryHi, /[ऀ-ॿ]/, `${entry.id} Hindi is Devanagari`);
    assert.ok(entry.example.length > 0, `${entry.id} has an example`);
  }
  const examples = WHATS_NEW_CATALOGUE.map((entry) => entry.example);
  assert.equal(
    new Set(examples).size,
    examples.length,
    'example phrases are unique',
  );
});

test('CRITICAL: every example phrase parses to a real intent', () => {
  for (const entry of WHATS_NEW_CATALOGUE) {
    const intent = parseVoiceCommand(entry.example);
    assert.notEqual(
      intent.type,
      'unknown',
      `"${entry.example}" (${entry.id}) must not be unknown`,
    );
    assert.notEqual(
      intent.type,
      'askCodebase',
      `"${entry.example}" (${entry.id}) must not fall to ask-codebase`,
    );
    assert.ok(
      !['whatsNewTour', 'whatsNewArea', 'surpriseCommand'].includes(
        intent.type,
      ),
      `"${entry.example}" (${entry.id}) must not parse to whats-new itself`,
    );
  }
});

test('tour: grouped, capped, continuation honesty', () => {
  const tour = formatWhatsNewTour('en');
  assert.match(tour, /^There are 19 new capabilities across 6 areas\./);
  // First four groups in full = the cap.
  assert.equal(WHATS_NEW_TOUR_CAP, 12);
  for (const entry of WHATS_NEW_CATALOGUE.slice(0, 12)) {
    assert.ok(
      tour.includes(`"${entry.example}"`),
      `tour speaks ${entry.id} example verbatim`,
    );
  }
  // The rest are not dumped; they are named honestly with
  // the phrase that reaches them.
  for (const entry of WHATS_NEW_CATALOGUE.slice(12)) {
    assert.ok(
      !tour.includes(`"${entry.example}"`),
      `tour cap leaves out ${entry.id}`,
    );
  }
  assert.match(
    tour,
    /And 7 more in config files, planning\. Say "what's new for config" to hear those\.$/,
  );
  assert.match(tour, /For testing:/);
  assert.match(tour, /For git:/);
  assert.match(tour, /For reading code:/);
  assert.match(tour, /For errors:/);
});

test('tour in Hindi: Devanagari, examples verbatim', () => {
  const tour = formatWhatsNewTour('hi');
  assert.match(tour, /^कुल 19 नई क्षमताएँ हैं, 6 areas में।/);
  assert.ok(tour.includes('"what tests are in this file"'));
  assert.match(tour, /कहकर देखिए:/);
  assert.match(tour, /और 7 क्षमताएँ/);
});

test('area filter: whole group, synonyms, unknown honesty', () => {
  const testing = formatWhatsNewArea('testing', 'en');
  assert.match(testing, /^There are 3 new capabilities for testing:/);
  for (const entry of entriesForArea('testing')) {
    assert.ok(testing.includes(`"${entry.example}"`));
  }
  assert.ok(!testing.includes('"which files change the most"'));
  assert.equal(resolveWhatsNewArea('tests')?.id, 'testing');
  assert.equal(resolveWhatsNewArea('github')?.id, 'git');
  assert.equal(resolveWhatsNewArea('reading code')?.id, 'reading');
  assert.equal(resolveWhatsNewArea('workflows')?.id, 'planning');
  assert.equal(resolveWhatsNewArea('cooking'), undefined);
  const unknown = formatWhatsNewArea('cooking', 'en');
  assert.match(unknown, /^I don't have a "cooking" area\./);
  assert.match(
    unknown,
    /The areas are: testing, git, reading, errors, config, planning\./,
  );
  assert.match(unknown, /"what's new for testing"/);
  const unknownHi = formatWhatsNewArea('cooking', 'hi');
  assert.match(unknownHi, /नाम का कोई area नहीं है/);
  // Palette entry with no area named lists the areas.
  assert.match(
    formatWhatsNewArea(undefined, 'en'),
    /^The areas are: testing, git, reading, errors, config, planning\./,
  );
  // A long unknown area is echoed capped, not unbounded.
  const long = formatWhatsNewArea('x'.repeat(200), 'en');
  assert.ok(long.length < 300, 'unknown-area echo is capped');
});

test('surprise: deterministic rotation by seed', () => {
  assert.equal(surpriseEntry(0).id, WHATS_NEW_CATALOGUE[0].id);
  assert.equal(surpriseEntry(5).id, surpriseEntry(5).id);
  assert.equal(
    surpriseEntry(WHATS_NEW_CATALOGUE.length).id,
    WHATS_NEW_CATALOGUE[0].id,
    'rotation wraps',
  );
  assert.equal(
    surpriseEntry(-1).id,
    WHATS_NEW_CATALOGUE[WHATS_NEW_CATALOGUE.length - 1].id,
    'negative seeds wrap too',
  );
  const seen = new Set<string>();
  for (let seed = 0; seed < WHATS_NEW_CATALOGUE.length; seed++) {
    seen.add(surpriseEntry(seed).id);
  }
  assert.equal(
    seen.size,
    WHATS_NEW_CATALOGUE.length,
    'consecutive seeds visit every entry',
  );
  const spoken = formatSurpriseCommand(0, 'en');
  assert.match(spoken, /^Today's surprise command, from testing: /);
  assert.ok(spoken.includes(`"${WHATS_NEW_CATALOGUE[0].example}"`));
  assert.equal(formatSurpriseCommand(7, 'en'), formatSurpriseCommand(7, 'en'));
  assert.notEqual(
    formatSurpriseCommand(7, 'en'),
    formatSurpriseCommand(8, 'en'),
  );
  const spokenHi = formatSurpriseCommand(0, 'hi');
  assert.match(spokenHi, /^आज का surprise command/);
  assert.ok(spokenHi.includes(`"${WHATS_NEW_CATALOGUE[0].example}"`));
});

test('phrases: tour, area and surprise in EN, Hinglish, Devanagari', () => {
  for (const phrase of [
    "what's new",
    'what is new',
    'what new features are there',
    'what new voice commands are there',
    'what new commands are there',
    "tell me what's new",
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'whatsNewTour', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'kya naya hai',
    'naye features batao',
    'क्या नया है',
    'नए features बताओ',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'whatsNewTour', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(
    parseVoiceCommand('what can you do that is new for testing'),
    { type: 'whatsNewArea', area: 'testing', language: 'en' },
  );
  assert.deepEqual(parseVoiceCommand("what's new for git"), {
    type: 'whatsNewArea',
    area: 'git',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand("what's new for cooking"), {
    type: 'whatsNewArea',
    area: 'cooking',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('testing ke liye kya naya hai'),
    { type: 'whatsNewArea', area: 'testing', language: 'hi' },
  );
  assert.deepEqual(
    parseVoiceCommand('testing के लिए क्या नया है'),
    { type: 'whatsNewArea', area: 'testing', language: 'hi' },
  );
  for (const phrase of [
    'surprise me with a command',
    'surprise me',
    'give me a surprise command',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'surpriseCommand', language: 'en' },
      phrase,
    );
  }
  for (const phrase of [
    'koi surprise command batao',
    'कोई surprise command बताओ',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'surpriseCommand', language: 'hi' },
      phrase,
    );
  }
});

test('negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not tell me what is new',
    "don't surprise me with a command",
    'never show me new features',
    'naye features mat batao',
    'नए features मत बताओ',
  ]) {
    assert.equal(
      parseVoiceCommand(phrase).type,
      'unknown',
      `negation refused: ${phrase}`,
    );
  }
  // Help overview and topics keep their intents.
  assert.equal(parseVoiceCommand('what can you do').type, 'help');
  assert.deepEqual(parseVoiceCommand('help with git'), {
    type: 'help',
    topic: 'git',
  });
  assert.deepEqual(parseVoiceCommand('help with whats new'), {
    type: 'help',
    topic: 'whats new',
  });
  // Changelog reader keeps its exact phrases.
  assert.equal(
    parseVoiceCommand("what's new in the latest version").type,
    'changelogLatest',
  );
  assert.equal(
    parseVoiceCommand('what is new in the latest version').type,
    'changelogLatest',
  );
  assert.equal(
    parseVoiceCommand('what changed in the latest version').type,
    'changelogLatest',
  );
  assert.equal(parseVoiceCommand('read the changelog').type, 'changelogLatest');
  // Release-notes drafter keeps its exact phrase.
  assert.equal(
    parseVoiceCommand('what new features since the last release').type,
    'releaseNotesFeatures',
  );
  // Tutorial keeps its phrases.
  assert.equal(parseVoiceCommand('start tutorial').type, 'startTutorial');
  assert.equal(parseVoiceCommand('next lesson').type, 'nextTutorialLesson');
  assert.equal(parseVoiceCommand('tutorial').type, 'startTutorial');
  // A negated neighbour is not claimed by us.
  assert.notEqual(
    parseVoiceCommand('do not read the changelog').type,
    'whatsNewTour',
  );
});

test('help: aliases only, no new topic, caps and uniqueness hold', () => {
  assert.ok(formatHelp().length < 500, 'overview stays under 500');
  assert.equal(formatHelp().length, 492);
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help stays under 500`,
    );
  }
  assert.equal(resolveHelpTopic('whats new')?.id, 'voice');
  assert.equal(resolveHelpTopic('new features')?.id, 'voice');
  assert.equal(resolveHelpTopic('surprise command')?.id, 'voice');
  const seen = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of topic.aliases) {
      assert.ok(
        !seen.has(alias),
        `alias "${alias}" in both ${seen.get(alias)} and ${topic.id}`,
      );
      seen.set(alias, topic.id);
    }
  }
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  assert.equal(count, 564);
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
  assert.match(readme, /What's new by voice/);
});
