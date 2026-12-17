/**
 * Spoken-help unit tests — plain node:test, no VS Code host.
 *
 * The load-bearing test: every example phrase help advertises must
 * parse to a real intent. Help that teaches a dead phrase is worse
 * than no help for a user who cannot see a menu to check it against.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';
import { parseVoiceCommand } from '../parser';

test('help overview names topics without dumping every phrase', () => {
  const spoken = formatHelp();
  for (const topic of HELP_TOPICS) {
    assert.ok(spoken.includes(topic.label), `overview mentions ${topic.label}`);
  }
  // One short utterance, not a lecture: well under the TTS time cap.
  assert.ok(spoken.length < 500, `overview is ${spoken.length} chars`);
  assert.match(spoken, /help with git/);
});

test('every advertised example phrase actually parses', () => {
  for (const topic of HELP_TOPICS) {
    for (const example of topic.examples) {
      const intent = parseVoiceCommand(example);
      assert.notEqual(
        intent.type,
        'unknown',
        `help example "${example}" (${topic.id}) must not be unknown`,
      );
    }
  }
});

test('topic help speaks that topic examples and stays short', () => {
  const spoken = formatHelp('git');
  assert.match(spoken, /what changed/);
  assert.match(spoken, /create a pull request/);
  assert.ok(spoken.length < 500, `topic help is ${spoken.length} chars`);
  for (const topic of HELP_TOPICS) {
    assert.ok(formatHelp(topic.id).length < 500, `${topic.id} help stays short`);
  }
});

test('topic aliases resolve, unknown topics re-list instead of failing', () => {
  assert.equal(resolveHelpTopic('debugging')?.id, 'debugging');
  assert.equal(resolveHelpTopic('GitHub')?.id, 'git');
  assert.equal(resolveHelpTopic('gemini')?.id, 'ai');
  assert.equal(resolveHelpTopic('cooking'), undefined);
  const spoken = formatHelp('cooking');
  assert.match(spoken, /don't have help on "cooking"/);
  assert.match(spoken, /help with git/);
});

test('aliases are unique across topics and every id resolves to itself', () => {
  // Regression: 'building' was an alias of running/testing AND the
  // id of building-apps; running comes first, so "help with
  // building" could never reach the building-apps topic.
  const owner = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of [topic.id, ...topic.aliases]) {
      const key = alias.toLowerCase();
      assert.ok(
        !owner.has(key) || owner.get(key) === topic.id,
        `alias "${alias}" claimed by ${owner.get(key)} and ${topic.id}`,
      );
      owner.set(key, topic.id);
      assert.equal(
        resolveHelpTopic(alias)?.id,
        topic.id,
        `"help with ${alias}" reaches ${topic.id}`,
      );
    }
  }
  assert.equal(resolveHelpTopic('building')?.id, 'building');
});

test('unknown-topic help stays one utterance, however long the topic', () => {
  for (const topic of ['cooking', 'x'.repeat(500), 'help '.repeat(100)]) {
    const spoken = formatHelp(topic);
    assert.ok(spoken.length < 500, `unknown help is ${spoken.length} chars`);
    assert.match(spoken, /don't have help on/);
    assert.match(spoken, /help with git/);
  }
});

test('parser understands help phrases and does not hijack other speech', () => {
  assert.deepEqual(parseVoiceCommand('help'), { type: 'help' });
  assert.deepEqual(parseVoiceCommand('what can i say'), { type: 'help' });
  assert.deepEqual(parseVoiceCommand('what can you do'), { type: 'help' });
  assert.deepEqual(parseVoiceCommand('help with git'), { type: 'help', topic: 'git' });
  assert.deepEqual(parseVoiceCommand('help on reading'), { type: 'help', topic: 'reading' });
  assert.deepEqual(parseVoiceCommand('मदद'), { type: 'help' });
  // Not help: a request that merely starts with the word.
  assert.notEqual(parseVoiceCommand('help me fix this').type, 'help');
  // Existing macro listing keeps its phrase.
  assert.equal(parseVoiceCommand('what are my commands').type, 'listMacros');
});
