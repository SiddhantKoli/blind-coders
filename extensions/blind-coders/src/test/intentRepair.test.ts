/**
 * ASR intent-repair tests — normalization (case, punctuation,
 * English ASR confusions, Hinglish transliteration variants,
 * Devanagari), clear-winner / ambiguous-clarification /
 * no-match-honesty decisions, the destructive warning and
 * never-execute rule, phrase parsing with negations refused
 * and neighbours (explain this file, what can you do, repair
 * this code, suggest a fix) not hijacked, catalogue size and
 * parseability, and help caps. Plain node:test; the spoken
 * wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPAIR_CATALOGUE,
  decideRepair,
  formatKnownMishearings,
  formatRepairAnswer,
  formatRepairExplanation,
  normalizeForRepair,
  rankRepairCandidates,
} from '../intentRepairPure';
import { parseVoiceCommand } from '../parser';
import { HELP_TOPICS, formatHelp, resolveHelpTopic } from '../help';

test('normalization: case, punctuation, ASR confusions', () => {
  assert.equal(normalizeForRepair('Reed this FAIL!'), 'read this file');
  assert.equal(normalizeForRepair('clothes the tab.'), 'close tab');
  assert.equal(normalizeForRepair('safe fail'), 'save file');
  assert.equal(normalizeForRepair('rite this lion'), 'write this line');
  assert.equal(normalizeForRepair('get status'), 'git status');
  assert.equal(normalizeForRepair('for mat this document'), 'format this document');
  assert.equal(normalizeForRepair('on do'), 'undo');
  assert.equal(normalizeForRepair('  Next   ERA? '), 'next error');
});

test('normalization: Hinglish and Devanagari variants', () => {
  assert.equal(normalizeForRepair('file kholo'), 'file open');
  assert.equal(normalizeForRepair('file khol do'), 'file open');
  assert.equal(normalizeForRepair('error batao'), 'error read');
  assert.equal(normalizeForRepair('error bata do'), 'error read');
  assert.equal(normalizeForRepair('tab band karo'), 'tab close');
  assert.equal(normalizeForRepair('फ़ाइल खोल दो'), 'file open');
  assert.equal(normalizeForRepair('फ़ाइल खोलो'), 'file open');
  assert.equal(normalizeForRepair('गलती बताओ'), 'error read');
  assert.equal(normalizeForRepair('टैब बंद करो'), 'tab close');
  assert.equal(normalizeForRepair('यह लाइन पढ़ो'), 'line read');
});

test('catalogue: at least 40 core phrases, categories, destructive flags', () => {
  assert.ok(
    REPAIR_CATALOGUE.length >= 40,
    `catalogue has ${REPAIR_CATALOGUE.length} phrases`,
  );
  const categories = new Set(REPAIR_CATALOGUE.map((e) => e.category));
  for (const category of ['reading', 'editing', 'git', 'terminal', 'errors', 'help']) {
    assert.ok(categories.has(category as never), `covers ${category}`);
  }
  const phrases = REPAIR_CATALOGUE.map((e) => e.phrase);
  assert.equal(new Set(phrases).size, phrases.length, 'phrases unique');
  for (const entry of REPAIR_CATALOGUE) {
    assert.ok(entry.description.length > 0, `${entry.phrase} described`);
    // Every non-template suggestion is a phrase the real
    // parser understands, so repair never teaches a dead
    // phrase. Templates need the user's argument after them.
    if (!entry.template) {
      assert.notEqual(
        parseVoiceCommand(entry.phrase).type,
        'unknown',
        `catalogue phrase "${entry.phrase}" parses`,
      );
    }
  }
  const destructive = REPAIR_CATALOGUE.filter((e) => e.destructive).map(
    (e) => e.phrase,
  );
  for (const phrase of ['delete this line', 'push changes', 'kill terminal']) {
    assert.ok(destructive.includes(phrase), `${phrase} flagged destructive`);
  }
});

test('clear winner: garbled English read back, not run', () => {
  const decision = decideRepair('reed this fail');
  assert.equal(decision.kind, 'clear');
  if (decision.kind === 'clear') {
    assert.equal(decision.candidate.entry.phrase, 'read file');
    assert.ok(decision.candidate.confidence >= 0.62);
  }
  const spoken = formatRepairAnswer('reed this fail');
  assert.match(spoken, /You probably meant: "read file"/);
  assert.match(spoken, /I have not run anything/);
  assert.match(spoken, /say it yourself: "read file"/);
  assert.doesNotMatch(spoken, /Warning/);
});

test('clear winner: Hinglish and Devanagari garbling', () => {
  for (const garbled of ['file khol do', 'फ़ाइल खोल दो', 'terminal kholo']) {
    const decision = decideRepair(garbled);
    assert.equal(decision.kind, 'clear', garbled);
  }
  const hindi = formatRepairAnswer('फ़ाइल खोल दो', 'hi');
  assert.match(hindi, /शायद आपका मतलब था: "open file"/);
  assert.match(hindi, /मैंने कुछ नहीं चलाया/);
  const hinglish = formatRepairAnswer('error bata do', 'hi');
  assert.match(hinglish, /"read errors"/);
  assert.match(hinglish, /मैंने कुछ नहीं चलाया/);
});

test('ambiguous: two close candidates become a clarification', () => {
  const decision = decideRepair('reed this');
  assert.equal(decision.kind, 'ambiguous');
  const spoken = formatRepairAnswer('reed this');
  assert.match(spoken, /Did you mean 1: "/);
  assert.match(spoken, /or 2: "/);
  assert.match(spoken, /Say the command again clearly/);
  assert.match(spoken, /I have not run anything/);
  const hindi = formatRepairAnswer('reed this', 'hi');
  assert.match(hindi, /क्या आपका मतलब था 1:/);
  assert.match(hindi, /मैंने कुछ नहीं चलाया/);
});

test('no match: honest failure, nearest suggestions only when close', () => {
  const decision = decideRepair('banana spaceship quantum');
  assert.equal(decision.kind, 'none');
  const spoken = formatRepairAnswer('banana spaceship quantum');
  assert.match(spoken, /I could not repair that/);
  assert.match(spoken, /I have not run anything/);
  const hindi = formatRepairAnswer('banana spaceship quantum', 'hi');
  assert.match(hindi, /मैं इसे ठीक नहीं कर पाया/);
  // Ranked candidates always carry 0..1 confidences, sorted.
  const ranked = rankRepairCandidates('reed this fail');
  assert.equal(ranked.length, REPAIR_CATALOGUE.length);
  for (let i = 1; i < ranked.length; i++) {
    assert.ok(ranked[i - 1].confidence >= ranked[i].confidence);
    assert.ok(ranked[i].confidence >= 0 && ranked[i].confidence <= 1);
  }
});

test('destructive winner: warned, never executed, user must say it', () => {
  for (const [garbled, phrase] of [
    ['delete this lion', 'delete this line'],
    ['bush changes', 'push changes'],
    ['comet with message fix the bug', 'commit with message'],
    ['kill turnimal', 'kill terminal'],
  ] as const) {
    const decision = decideRepair(garbled);
    assert.equal(decision.kind, 'clear', garbled);
    if (decision.kind === 'clear') {
      assert.equal(decision.candidate.entry.phrase, phrase);
      assert.equal(decision.candidate.entry.destructive, true);
    }
    const spoken = formatRepairAnswer(garbled);
    assert.match(spoken, /Warning: that is a destructive command/);
    assert.match(spoken, /I have not run anything/);
    assert.match(
      spoken,
      new RegExp(`say the full command yourself: "${phrase}"`),
    );
    // Never-execute wording: no claim anything ran or changed.
    assert.doesNotMatch(spoken, /deleted|pushed|committed|killed|done/i);
  }
  const hindi = formatRepairAnswer('delete this lion', 'hi');
  assert.match(hindi, /सावधान: यह एक खतरनाक command है/);
  assert.match(hindi, /पूरा command खुद बोलिए/);
  assert.match(hindi, /मैंने कुछ नहीं चलाया/);
});

test('mishearings and explanation name the limits and never-execute', () => {
  const mishearings = formatKnownMishearings();
  assert.match(mishearings, /"reed" for read/);
  assert.match(mishearings, /"fail" for file/);
  assert.match(mishearings, /kholo/);
  assert.match(mishearings, /खोलो/);
  const hindiMishearings = formatKnownMishearings('hi');
  assert.match(hindiMishearings, /गलत-सुनाइयाँ/);
  const explanation = formatRepairExplanation();
  assert.match(explanation, /repair never runs the command for you/);
  assert.match(explanation, /destructive command I warn you/);
  assert.match(explanation, /only know the core commands/);
  const hindiExplanation = formatRepairExplanation('hi');
  assert.match(hindiExplanation, /repair कभी command चलाता नहीं है/);
});

test('phrases: repair prefix takes the garbled argument', () => {
  assert.deepEqual(parseVoiceCommand('repair this command reed this fail'), {
    type: 'intentRepair',
    garbled: 'reed this fail',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('command repair karo reed this fail'), {
    type: 'intentRepair',
    garbled: 'reed this fail',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('ye command theek karo file khol do'), {
    type: 'intentRepair',
    garbled: 'file khol do',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('यह command ठीक करो फ़ाइल खोल दो'),
    { type: 'intentRepair', garbled: 'फ़ाइल खोल दो', language: 'hi' },
  );
  assert.equal(
    parseVoiceCommand('repair this command').type,
    'intentRepair',
  );
  assert.deepEqual(parseVoiceCommand('list common mishearings'), {
    type: 'intentRepairMishearings',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('mishearings batao'), {
    type: 'intentRepairMishearings',
    language: 'hi',
  });
  // The Devanagari mishearings asks were dead phrases: the
  // keyword gate had no सुनाइयाँ (audit36).
  for (const phrase of [
    'गलत सुनाइयाँ बताओ',
    'कौन सी गलत सुनाइयाँ जानते हो',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'intentRepairMishearings', language: 'hi' },
      phrase,
    );
  }
  assert.equal(
    parseVoiceCommand('गलत सुनाइयाँ मत बताओ').type,
    'unknown',
  );
  assert.deepEqual(parseVoiceCommand('how does command repair work'), {
    type: 'intentRepairExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('command repair samjhao'), {
    type: 'intentRepairExplain',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('command repair समझाओ'), {
    type: 'intentRepairExplain',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not repair this command reed this fail',
    "don't repair this command",
    'never repair this command',
    'command repair mat karo',
    'ye command theek mat karo reed this fail',
    'command ठीक मत करो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(parseVoiceCommand('what can you do').type, 'help');
  assert.equal(parseVoiceCommand('help').type, 'help');
  // AI fix neighbours keep their intents; bare "repair this
  // code" is not claimed by intent repair at all.
  assert.equal(parseVoiceCommand('suggest a fix').type, 'suggestFix');
  assert.equal(parseVoiceCommand('how do i fix this').type, 'suggestFix');
  assert.notEqual(
    parseVoiceCommand('repair this code').type,
    'intentRepair',
  );
  assert.notEqual(
    parseVoiceCommand('repair this code with ai').type,
    'intentRepair',
  );
  assert.equal(parseVoiceCommand('read this line').type, 'readLine');
  assert.equal(parseVoiceCommand('git status').type, 'gitStatus');
});

test('help: aliases only, caps and uniqueness hold', () => {
  assert.equal(resolveHelpTopic('command repair')?.id, 'voice');
  assert.equal(resolveHelpTopic('misheard')?.id, 'voice');
  assert.equal(resolveHelpTopic('mishearings')?.id, 'voice');
  assert.ok(formatHelp().length < 500, 'overview under 500 chars');
  for (const topic of HELP_TOPICS) {
    assert.ok(
      formatHelp(topic.id).length < 500,
      `${topic.id} help under 500 chars`,
    );
  }
  const owner = new Map<string, string>();
  for (const topic of HELP_TOPICS) {
    for (const alias of [topic.id, ...topic.aliases]) {
      const key = alias.toLowerCase();
      assert.ok(
        !owner.has(key) || owner.get(key) === topic.id,
        `alias "${alias}" unique`,
      );
      owner.set(key, topic.id);
    }
  }
});

test('robustness: huge garbled input is bounded, never hangs', () => {
  // Audit36 fuzz: decideRepair on a 2 MB transcript took
  // ~13 s (quadratic edit distance per catalogue token).
  const huge = 'reed this fail '.repeat(150000);
  const start = Date.now();
  const decision = decideRepair(huge);
  assert.ok(Date.now() - start < 2000, 'decideRepair stays fast');
  assert.ok(decision.ranked.length > 0);
  assert.ok(normalizeForRepair(huge).length <= 400);
  assert.ok(normalizeForRepair('x'.repeat(1000000)).length <= 400);
  // The spoken answer echoes only a bounded slice.
  assert.ok(formatRepairAnswer(huge).length < 700);
  assert.ok(formatRepairAnswer(huge, 'hi').length < 700);
  // A normal garbled command still repairs exactly as before.
  assert.equal(decideRepair('reed this fail').kind, 'clear');
});
