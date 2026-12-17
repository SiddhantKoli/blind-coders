/**
 * Deterministic fuzz + property tests — plain node:test, no VS Code host.
 *
 * The parser eats untrusted speech-to-text output, so its contract is
 * stronger than "the phrases we thought of work": ANY string must come
 * back as a well-formed Intent (an object with a string `type`, finite
 * numbers, string arguments) without throwing, however long, however
 * garbled, in English, Hindi, Hinglish or none of the above. A seeded
 * RNG keeps every run identical, so a failure here reproduces exactly.
 *
 * The number properties pin the other direction: every number a user
 * can say — English words, Devanagari digits, Hindi compounds,
 * Romanised Hindi with long/short vowels — parses to that number.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HINDI_COMMANDS,
  HINGLISH_COMMANDS,
  ROMAN_HINDI_COMMANDS,
  normalizeTranscript,
  parseCondition,
  parseNumber,
  parseVoiceCommand,
  resolveLanguageName,
} from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';
import { formatWelcome, shouldSpeakWelcome } from '../onboarding';
import { splitSpokenText, MAX_SPOKEN_CHARS } from '../spoken';
import { selectAiProvider } from '../aiProvider';

/** Seeded RNG (mulberry32): same phrases every run, on every machine. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VOCAB = [
  'open', 'file', 'go', 'to', 'line', 'forty', 'two', 'save', 'run',
  'tests', 'read', 'this', 'please', 'hey', 'blind', 'coders',
  'constructor', '__proto__', 'prototype', 'hundred', 'thousand', 'and',
  'zero', 'सहेजो', 'फ़ाइल', 'खोलो', 'पढ़ो', 'लाइन', 'बयालीस', 'एक', 'सौ',
  'ek', 'sau', 'bayalees', 'karo', 'mat', 'nahi', 'replace', 'with',
  'find', 'all', 'in', 'the', 'workspace', 'commit', 'message',
  'branch', 'checkout', 'git', 'push', 'help', 'welcome', 'translate',
  'hindi', 'dictate', 'type', 'select', 'next', 'previous', 'lines',
  'braille', 'cell', 'review', 'pull', 'request', '999999999999999999',
  '0', '-5', '3.14', '😀', '\u0000', 'auth.ts', '...', '?!', 'मैं', 'हूँ',
  'पाँच', 'paanch', 'delete', 'rename', 'symbol', 'function', 'class',
  'loop', 'over', 'items', 'break', 'when', 'count', 'is', 'greater',
  'than', 'ten', 'teach', 'macro', 'forget', 'list', 'what', 'can',
  'say', 'stop', 'listening', 'close', 'editor', 'terminal', 'errors',
  'error', 'explain', 'gemini', 'muse', 'offline', 'status', 'madad',
  'मदद', 'getting', 'started', 'build', 'me', 'a', 'login', 'page',
];

function randomPhrase(rand: () => number): string {
  const words = 1 + Math.floor(rand() * 9);
  const parts: string[] = [];
  for (let i = 0; i < words; i++) {
    parts.push(VOCAB[Math.floor(rand() * VOCAB.length)]);
  }
  const joiner = [' ', ' ', '  ', '-', '\t', ', '][Math.floor(rand() * 6)];
  return parts.join(joiner);
}

test('fuzz: random phrases never throw and always return a well-formed intent', () => {
  const rand = rng(0xb11dc0de);
  for (let i = 0; i < 20000; i++) {
    const phrase = randomPhrase(rand);
    const macros =
      rand() < 0.1 ? [{ phrase: VOCAB[Math.floor(rand() * VOCAB.length)] }] : [];
    const intent = parseVoiceCommand(phrase, macros);
    assert.equal(typeof intent, 'object', `intent for ${JSON.stringify(phrase)}`);
    assert.equal(
      typeof intent.type,
      'string',
      `intent.type for ${JSON.stringify(phrase)}`,
    );
    for (const [key, value] of Object.entries(intent)) {
      if (typeof value === 'number') {
        assert.ok(
          Number.isFinite(value),
          `${key} finite for ${JSON.stringify(phrase)}`,
        );
      } else {
        assert.equal(
          typeof value,
          'string',
          `${key} is a string for ${JSON.stringify(phrase)}`,
        );
      }
    }
    const number = parseNumber(phrase);
    assert.ok(
      number === undefined ||
        (typeof number === 'number' && Number.isFinite(number)),
      `parseNumber(${JSON.stringify(phrase)}) = ${String(number)}`,
    );
    // The other pure entry points the same transcript can reach.
    normalizeTranscript(phrase);
    parseCondition(phrase);
    resolveLanguageName(phrase);
    resolveHelpTopic(phrase);
    assert.equal(typeof formatHelp(phrase), 'string');
  }
});

test('fuzz: prototype keys are not commands, numbers or languages', () => {
  // Regression: table lookups used to match Object.prototype, so
  // "constructor" returned the Object constructor as an Intent and
  // parseNumber("constructor") returned a string.
  for (const word of ['constructor', '__proto__', 'prototype']) {
    assert.deepEqual(parseVoiceCommand(word), { type: 'unknown', raw: word });
    assert.equal(parseNumber(word), undefined);
    assert.equal(resolveLanguageName(word), undefined);
  }
  assert.equal(parseNumber('hundred constructor'), undefined);
  assert.equal(parseNumber('twenty constructor'), undefined);
  assert.deepEqual(parseVoiceCommand('go to line constructor'), {
    type: 'unknown',
    raw: 'go to line constructor',
  });
  assert.deepEqual(parseVoiceCommand('build me a constructor'), {
    type: 'unknown',
    raw: 'build me a constructor',
  });
  assert.deepEqual(parseVoiceCommand('translate to constructor'), {
    type: 'startTranslation',
  });
});

test('fuzz: very long and hostile inputs stay fast and well-formed', () => {
  const hostile = [
    'a '.repeat(5000),
    'open file ' + 'a '.repeat(5000),
    'replace ' + 'x '.repeat(3000) + ' with y',
    'go to line ' + 'nine '.repeat(3000),
    'please '.repeat(3000) + 'save',
    'hey '.repeat(3000),
    'x'.repeat(100000),
    'सहेजो '.repeat(5000),
    'dictate ' + 'hello '.repeat(5000),
    '\ud800\udfff'.repeat(2000),
    'save\u0000please',
    '',
    '   ',
    '?!...',
  ];
  for (const phrase of hostile) {
    const started = Date.now();
    const intent = parseVoiceCommand(phrase);
    assert.equal(typeof intent.type, 'string');
    assert.ok(
      Date.now() - started < 1000,
      `parse of ${phrase.length} chars took too long`,
    );
  }
  assert.equal(parseVoiceCommand('please '.repeat(50) + 'save').type, 'save');
});

test('normalizeTranscript is idempotent, including repeated politeness', () => {
  assert.equal(normalizeTranscript('save please please'), 'save');
  assert.equal(normalizeTranscript('save! please'), 'save');
  assert.equal(normalizeTranscript('save, please, please'), 'save');
  // Dictated text keeps its "please" — it may be the words being typed.
  assert.equal(normalizeTranscript('type please please'), 'type please please');
  const rand = rng(42);
  for (let i = 0; i < 5000; i++) {
    const once = normalizeTranscript(randomPhrase(rand));
    assert.equal(normalizeTranscript(once), once);
  }
});

test('property: negated destructive commands are never destructive intents', () => {
  // A trailing Hindi negation swallowed by a free-text capture used
  // to execute the negated command with the negation glued onto the
  // argument ("replace foo with bar mat karo" replaced foo with
  // "bar mat karo"). Leading negations were already refused.
  const destructive = [
    'replace foo with bar',
    'rename symbol to foo',
    'install package lodash',
    'delete bookmark login',
    'delete file auth',
    'forget command foo',
    'create file foo',
  ];
  for (const phrase of destructive) {
    assert.notEqual(parseVoiceCommand(phrase).type, 'unknown', phrase);
    for (const negated of [
      `${phrase} mat karo`,
      `${phrase} nahi karo`,
      `${phrase} मत करो`,
      `${phrase} do not`,
      `do not ${phrase}`,
      `don't ${phrase}`,
      `never ${phrase}`,
    ]) {
      assert.equal(
        parseVoiceCommand(negated).type,
        'unknown',
        `"${negated}" must be refused, not executed`,
      );
    }
  }
  // The exact cancel phrases still cancel a pending confirmation…
  assert.equal(parseVoiceCommand('paste mat karo').type, 'cancelPaste');
  assert.equal(
    parseVoiceCommand('install mat karo').type,
    'cancelInstallPackage',
  );
  assert.equal(parseVoiceCommand('band mat karo').type, 'cancelKillTerminal');
  assert.equal(parseVoiceCommand('tab band mat karo').type, 'cancelCloseTab');
  // …and dictated content keeps its words, negation included.
  assert.deepEqual(parseVoiceCommand('dictate hello mat karo'), {
    type: 'dictate',
    text: 'hello mat karo',
  });
  assert.equal(parseVoiceCommand('add note hello mat karo').type, 'addNote');
});

test('property: garbage, caps, emoji and mixed Hindi/English never throw', () => {
  const cases: [string, string][] = [
    ['', 'unknown'],
    ['   \t\n  ', 'unknown'],
    ['😀😀😀', 'unknown'],
    ['😀 delete this line 😀', 'unknown'],
    ['blah blah delete this line blah', 'unknown'],
    ['save save save', 'unknown'],
    ['delete delete delete', 'unknown'],
    ['SAVE', 'save'],
    ['DELETE THIS LINE', 'deleteLine'],
    ['Save!!!', 'save'],
    ['please please please save please', 'save'],
    ['सहेजो', 'save'],
  ];
  for (const [phrase, type] of cases) {
    assert.equal(parseVoiceCommand(phrase).type, type, JSON.stringify(phrase));
  }
  // Mixed-script garbage is refused, never guessed into an edit.
  for (const phrase of ['हिंदी save karo', 'save करो', 'file खोलो']) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

// --- Number properties -----------------------------------------------------

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven',
  'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy',
  'eighty', 'ninety',
];

function englishWords(n: number): string {
  if (n < 20) {
    return ONES[n];
  }
  if (n < 100) {
    const rest = n % 10;
    return TENS[Math.floor(n / 10)] + (rest ? ` ${ONES[rest]}` : '');
  }
  if (n < 1000) {
    const rest = n % 100;
    return `${ONES[Math.floor(n / 100)]} hundred` +
      (rest ? ` and ${englishWords(rest)}` : '');
  }
  const rest = n % 1000;
  return `${englishWords(Math.floor(n / 1000))} thousand` +
    (rest ? ` and ${englishWords(rest)}` : '');
}

test('property: every English number word 0-9999 parses to itself', () => {
  for (let n = 0; n <= 9999; n++) {
    assert.equal(parseNumber(englishWords(n)), n, englishWords(n));
    assert.equal(parseNumber(String(n)), n);
  }
});

test('property: Devanagari digits parse like ASCII digits', () => {
  const devanagari = '०१२३४५६७८९';
  for (let n = 0; n <= 9999; n++) {
    const spoken = String(n).replace(/\d/g, (d) => devanagari[Number(d)]);
    assert.equal(parseNumber(spoken), n, spoken);
  }
  assert.deepEqual(parseVoiceCommand('लाइन ४२ पर जाओ'), {
    type: 'goToLine',
    line: 42,
  });
});

test('property: Hindi compounds and scales parse to their values', () => {
  const compounds: Record<string, number> = {
    एक: 1, दो: 2, पाँच: 5, पांच: 5, दस: 10, ग्यारह: 11, उन्नीस: 19,
    बीस: 20, इक्कीस: 21, बयालीस: 42, इक्यावन: 51, उनसठ: 59, साठ: 60,
    उनहत्तर: 69, सत्तर: 70, अस्सी: 80, नवासी: 89, नब्बे: 90,
    निन्यानवे: 99, शून्य: 0,
  };
  for (const [word, value] of Object.entries(compounds)) {
    assert.equal(parseNumber(word), value, word);
    if (value >= 1) {
      assert.equal(parseNumber(`एक सौ ${word}`), 100 + value, `एक सौ ${word}`);
      assert.deepEqual(parseVoiceCommand(`लाइन ${word} पर जाओ`), {
        type: 'goToLine',
        line: value,
      });
    }
  }
  assert.equal(parseNumber('दो हजार पाँच'), 2005);
  assert.equal(parseNumber('एक सौ तेईस'), 123);
});

test('property: Romanised Hindi numbers survive vowel-length spelling', () => {
  const compounds: Record<string, number> = {
    ek: 1, do: 2, panch: 5, das: 10, gyarah: 11, unnis: 19, bis: 20,
    ikkis: 21, bayalis: 42, ikyavan: 51, unsath: 59, sath: 60,
    unhattar: 69, sattar: 70, asi: 80, navasi: 89, nabbe: 90,
    ninyanve: 99, shunya: 0,
  };
  for (const [word, value] of Object.entries(compounds)) {
    assert.equal(parseNumber(word), value, word);
    // Long-vowel spellings STT produces ("bayaalees", "paanch") fold
    // onto the same entry.
    assert.equal(parseNumber(word.replace(/a/g, 'aa')), value, `${word} (aa)`);
    assert.equal(parseNumber(word.replace(/i/g, 'ee')), value, `${word} (ee)`);
  }
  assert.equal(parseNumber('bayalees'), 42);
  assert.equal(parseNumber('bayaalees'), 42);
  assert.equal(parseNumber('ek sau taees'), 123);
  assert.deepEqual(parseVoiceCommand('line bayalees par jao'), {
    type: 'goToLine',
    line: 42,
  });
});

test('property: malformed number phrases are rejected, never misread', () => {
  for (const phrase of [
    'twenty twenty', 'five five', 'hundred hundred', 'twenty eleven',
    'zero hundred', 'one one', 'thousand thousand', 'and five',
    'five and', 'ek ek', 'bayalis bayalis', 'सौ सौ', 'forty banana',
  ]) {
    assert.equal(parseNumber(phrase), undefined, phrase);
  }
});

// --- Hindi command tables --------------------------------------------------

test('property: every Hindi/Hinglish table phrase reaches its own intent', () => {
  // A table entry shadowed by an earlier pattern is a dead command a
  // blind user can never trigger; all 343 entries must stay live.
  for (const table of [HINDI_COMMANDS, ROMAN_HINDI_COMMANDS, HINGLISH_COMMANDS]) {
    for (const [phrase, intent] of Object.entries(table)) {
      assert.deepEqual(parseVoiceCommand(phrase), intent, phrase);
      // Wake-word / politeness wrapping must not break the phrase.
      assert.deepEqual(
        parseVoiceCommand(`please ${phrase} please`),
        intent,
        `please ${phrase} please`,
      );
    }
  }
});

// --- Help / welcome / spoken / AI selection properties ---------------------

test('property: help and welcome always speak, whatever the topic/state', () => {
  const rand = rng(7);
  for (let i = 0; i < 1000; i++) {
    const topic = randomPhrase(rand);
    const spoken = formatHelp(topic);
    assert.ok(spoken.length > 0);
    assert.ok(spoken.includes('help with') || spoken.includes('Help with'));
  }
  for (const state of [
    {},
    { hasGradiumKey: true },
    { offlineTtsAvailable: true },
    { hasGradiumKey: true, offlineTtsAvailable: true },
  ]) {
    const welcome = formatWelcome(state);
    assert.match(welcome, /Welcome to Blind Coders/);
    assert.match(welcome, /Say help/);
    assert.ok(welcome.length <= MAX_SPOKEN_CHARS, 'welcome is one utterance');
  }
  assert.equal(shouldSpeakWelcome(true), false);
  for (const seen of [undefined, null, false, 'yes', 1, {}]) {
    assert.equal(shouldSpeakWelcome(seen), true);
  }
});

test('property: spoken chunks respect the cap and lose no words', () => {
  const rand = rng(99);
  for (let i = 0; i < 300; i++) {
    const words = Array.from(
      { length: 1 + Math.floor(rand() * 400) },
      () => VOCAB[Math.floor(rand() * VOCAB.length)],
    );
    const text = words.join(rand() < 0.5 ? ' ' : '\n');
    for (const maxChars of [600, 120, 40]) {
      const chunks = splitSpokenText(text, maxChars);
      for (const chunk of chunks) {
        assert.ok(chunk.length <= maxChars, `chunk ${chunk.length} <= ${maxChars}`);
        assert.ok(chunk.trim().length > 0, 'no empty chunk is spoken');
      }
      assert.equal(
        chunks.join(' ').replace(/\s+/g, ''),
        text.replace(/\s+/g, ''),
        'no characters lost or reordered',
      );
    }
  }
});

test('property: AI provider selection never invents a provider', () => {
  const settings = [undefined, '', 'auto', 'gemini', 'muse', 'off', 'AUTO',
    ' Gemini ', 'banana', 'constructor'];
  for (const setting of settings) {
    for (const hasGemini of [false, true]) {
      for (const hasMuse of [false, true]) {
        const picked = selectAiProvider(setting, hasGemini, hasMuse);
        if (picked === 'gemini') {
          assert.ok(hasGemini, `${setting} picked gemini without a key`);
        }
        if (picked === 'muse') {
          assert.ok(hasMuse, `${setting} picked muse without a key`);
        }
        if (setting?.trim().toLowerCase() === 'off') {
          assert.equal(picked, undefined);
        }
      }
    }
  }
});
