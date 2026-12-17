/**
 * Number/unit converter tests — pure literal parsing (prefixes,
 * underscores, BigInt suffix, fractions, invalid forms refused),
 * exact BigInt base conversion, bytes-versus-kibibytes honesty,
 * time units, timestamp sanity range, phrase parsing (English,
 * Hindi, Hinglish), negations and the critical neighbour
 * non-hijack set: the file-format conversions that share the
 * word "convert". Plain node:test; the editor wiring is covered
 * end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertUnitValue,
  findNumberLiterals,
  formatAllBases,
  formatBaseConversion,
  formatByteSize,
  formatTimestamp,
  formatUnitConversion,
  integerInBase,
  interpretTimestamp,
  numberNearOffset,
  parseNumberLiteral,
  parseSpokenAmount,
  parseUnitWord,
} from '../convertPure';
import { parseVoiceCommand } from '../parser';

test('literal parsing: prefixes, underscores, BigInt suffix, sign', () => {
  assert.equal(parseNumberLiteral('255')!.integer, 255n);
  assert.equal(parseNumberLiteral('0xFF')!.integer, 255n);
  assert.equal(parseNumberLiteral('0xff')!.base, 'hex');
  assert.equal(parseNumberLiteral('0b1010')!.integer, 10n);
  assert.equal(parseNumberLiteral('0o17')!.integer, 15n);
  assert.equal(parseNumberLiteral('1_000_000')!.integer, 1000000n);
  assert.equal(parseNumberLiteral('0xFF_FF')!.integer, 65535n);
  assert.equal(parseNumberLiteral('255n')!.integer, 255n);
  assert.equal(parseNumberLiteral('-0x10')!.integer, -16n);
  assert.equal(parseNumberLiteral('+42')!.integer, 42n);
  assert.equal(parseNumberLiteral('0')!.integer, 0n);
});

test('literal parsing: fractions and exponents', () => {
  const pi = parseNumberLiteral('3.14')!;
  assert.equal(pi.isFraction, true);
  assert.equal(pi.integer, undefined);
  assert.equal(parseNumberLiteral('.5')!.value, 0.5);
  assert.equal(parseNumberLiteral('1e3')!.integer, 1000n);
  assert.equal(parseNumberLiteral('1.5e-3')!.isFraction, true);
  assert.equal(parseNumberLiteral('2.0')!.integer, 2n);
});

test('literal parsing: invalid forms refused, never guessed', () => {
  for (const bad of [
    '', '0x', '0b', '0b2', '0o8', '12a', '1__2', '_12', '12_',
    '0x_FF', '1.2.3', 'abc', '-', '3.14n', '1e', '--5', '0xG1',
  ]) {
    assert.equal(parseNumberLiteral(bad), undefined, `"${bad}" refused`);
  }
});

test('base conversion is BigInt-exact past 2^53', () => {
  const big = parseNumberLiteral('18446744073709551615')!; // 2^64 - 1
  assert.equal(integerInBase(big.integer!, 'hex'), 'FFFFFFFFFFFFFFFF');
  assert.equal(integerInBase(big.integer!, 'binary'), '1'.repeat(64));
  const bigger = parseNumberLiteral('0x123456789abcdef0123456789')!;
  assert.equal(
    integerInBase(bigger.integer!, 'decimal'),
    '90144042682896311822508713865',
  );
  assert.equal(
    integerInBase(parseNumberLiteral('1000000000000000000000000000000')!.integer!, 'hex'),
    'C9F2C9CD04674EDEA40000000',
  );
});

test('spoken base conversion: spaced digits, same base, negative', () => {
  assert.equal(
    formatBaseConversion(parseNumberLiteral('255')!, 'hex'),
    '255 in hexadecimal is F F.',
  );
  assert.equal(
    formatBaseConversion(parseNumberLiteral('0xFF')!, 'decimal'),
    '0xFF in decimal is 255.',
  );
  assert.equal(
    formatBaseConversion(parseNumberLiteral('10')!, 'binary'),
    '10 in binary is 1 0 1 0.',
  );
  assert.equal(
    formatBaseConversion(parseNumberLiteral('255')!, 'decimal'),
    '255 is already decimal: 255.',
  );
  const negative = formatBaseConversion(parseNumberLiteral('-255')!, 'hex');
  assert.match(negative, /minus F F/);
  assert.match(negative, /sign and magnitude, not two's complement/);
  assert.match(
    formatAllBases(parseNumberLiteral('255')!),
    /decimal 255, hex F F, binary 1 1 1 1 1 1 1 1, octal 3 7 7/,
  );
});

test('fraction base conversion refused; huge binary refused with hex', () => {
  assert.match(
    formatBaseConversion(parseNumberLiteral('3.14')!, 'hex'),
    /is a fraction.*will not truncate/,
  );
  const huge = parseNumberLiteral(`0x${'F'.repeat(40)}`)!; // 160 bits
  const spoken = formatBaseConversion(huge, 'binary');
  assert.match(spoken, /160 bits long, too long to speak bit by bit/);
  assert.match(spoken, /in hex it is F{40}/);
});

test('numbers on a line: identifiers, colours and versions skipped', () => {
  const line = 'const x255 = 0xFF + var1 + #1e90ff + 1.2.3 + 42;';
  const found = findNumberLiterals(line);
  assert.deepEqual(
    found.map((entry) => entry.literal.text),
    ['0xFF', '42'],
  );
  // Subtraction is not a sign; an assigned negative is.
  assert.deepEqual(
    findNumberLiterals('a-255').map((entry) => entry.literal.text),
    ['255'],
  );
  assert.deepEqual(
    findNumberLiterals('x = -255').map((entry) => entry.literal.text),
    ['-255'],
  );
  assert.deepEqual(
    findNumberLiterals('n = 255n;').map((entry) => entry.literal.text),
    ['255n'],
  );
});

test('numberNearOffset: at cursor, else nearest and says so', () => {
  const line = 'const mask = 0xFF;';
  const at = numberNearOffset(line, line.indexOf('FF'));
  assert.equal(at!.literal.integer, 255n);
  assert.equal(at!.atCursor, true);
  const near = numberNearOffset(line, 0);
  assert.equal(near!.atCursor, false);
  assert.match(
    formatBaseConversion(near!.literal, 'decimal', 'en', true),
    /^The nearest number on this line, 0xFF in decimal is 255\.$/,
  );
  assert.equal(numberNearOffset('no numbers here', 3), undefined);
});

test('spoken amounts: digits, words, bare hex, refusals', () => {
  assert.equal(parseSpokenAmount('255')!.integer, 255n);
  assert.equal(parseSpokenAmount('1.5')!.value, 1.5);
  assert.equal(parseSpokenAmount('-40')!.integer, -40n);
  assert.equal(parseSpokenAmount('ff', 'hex')!.integer, 255n);
  assert.equal(parseSpokenAmount('1010', 'binary')!.integer, 10n);
  assert.equal(parseSpokenAmount('ninety')!.integer, 90n);
  assert.equal(parseSpokenAmount('one point five')!.value, 1.5);
  assert.equal(parseSpokenAmount('minus forty')!.integer, -40n);
  assert.equal(parseSpokenAmount('२५५')!.integer, 255n);
  assert.equal(parseSpokenAmount('button'), undefined);
  assert.equal(parseSpokenAmount('ff'), undefined, 'bare hex needs its base named');
  assert.equal(parseSpokenAmount(''), undefined);
});

test('byte units: KB is 1000, KiB is 1024, and the answer says so', () => {
  const bytes = parseUnitWord('bytes')!;
  const kb = parseUnitWord('kilobytes')!;
  const kib = parseUnitWord('kibibytes')!;
  assert.equal(convertUnitValue(1024, bytes, kib)!.result, 1);
  assert.equal(convertUnitValue(1024, bytes, kb)!.result, 1.024);
  assert.equal(convertUnitValue(1, parseUnitWord('mb')!, bytes)!.result, 1000000);
  assert.equal(
    convertUnitValue(1, parseUnitWord('mib')!, bytes)!.result,
    1048576,
  );
  const spoken = formatUnitConversion(
    parseSpokenAmount('1024')!,
    bytes,
    kb,
  );
  assert.match(spoken, /^1,024 bytes is 1\.024 kilobytes\./);
  assert.match(spoken, /also 1 kibibyte/);
  assert.match(spoken, /1 kilobyte is 1,000 bytes and 1 kibibyte is 1,024 bytes/);
  const pair = formatUnitConversion(parseSpokenAmount('1')!, kb, kib);
  assert.match(pair, /Note: 1 kilobyte is 1,000 bytes, 1 kibibyte is 1,024 bytes/);
});

test('byte size spoken both ways; negative refused', () => {
  assert.equal(
    formatByteSize(1024),
    '1,024 bytes, which is 1.024 kilobytes, or 1 kibibyte.',
  );
  assert.match(formatByteSize(1500), /1\.5 kilobytes, or about 1\.464844 kibibytes/);
  assert.equal(formatByteSize(512), '512 bytes.');
  assert.match(formatByteSize(-5), /cannot be negative/);
});

test('time units: exact and about, cross-kind refused', () => {
  const minutes = parseUnitWord('minutes')!;
  const hours = parseUnitWord('hours')!;
  assert.equal(
    formatUnitConversion(parseSpokenAmount('90')!, minutes, hours),
    '90 minutes is 1.5 hours.',
  );
  assert.match(
    formatUnitConversion(parseSpokenAmount('100')!, minutes, hours),
    /about 1\.666667 hours/,
  );
  assert.equal(
    formatUnitConversion(
      parseSpokenAmount('1500')!,
      parseUnitWord('milliseconds')!,
      parseUnitWord('seconds')!,
    ),
    '1,500 milliseconds is 1.5 seconds.',
  );
  assert.equal(
    formatUnitConversion(parseSpokenAmount('2')!, parseUnitWord('days')!, hours),
    '2 days is 48 hours.',
  );
  assert.match(
    formatUnitConversion(parseSpokenAmount('5')!, parseUnitWord('bytes')!, hours),
    /cannot convert bytes to hours/,
  );
});

test('timestamps: seconds and milliseconds, UTC and local zone', () => {
  assert.deepEqual(interpretTimestamp(1700000000n), {
    unit: 'seconds',
    ms: 1700000000000,
  });
  assert.deepEqual(interpretTimestamp(1700000000123n), {
    unit: 'milliseconds',
    ms: 1700000000123,
  });
  const spoken = formatTimestamp(1700000000n, 'en', {
    timeZone: 'Asia/Kolkata',
  });
  assert.match(
    spoken,
    /1,700,000,000 as Unix seconds is Tuesday, 14 November 2023, 22:13:20 UTC\./,
  );
  assert.match(spoken, /In Asia\/Kolkata, Wednesday, 15 November 2023, 03:43:20\./);
  assert.match(
    formatTimestamp(1700000000123n, 'en', {}),
    /as Unix milliseconds is Tuesday, 14 November 2023, 22:13:20 UTC and 123 milliseconds\./,
  );
});

test('timestamps: out-of-range values refused, never guessed', () => {
  for (const value of [0n, 255n, -1700000000n, 9999999999n, 99999999999999n]) {
    assert.equal(interpretTimestamp(value), undefined, `${value} refused`);
    assert.match(formatTimestamp(value), /will not guess a date/);
  }
  // Boundaries of the sane window are accepted.
  assert.ok(interpretTimestamp(BigInt(Date.UTC(1980, 0, 1) / 1000)));
  assert.ok(interpretTimestamp(BigInt(Date.UTC(2100, 0, 1))));
});

test('phrases: cursor, spoken conversion, bytes, timestamp', () => {
  assert.deepEqual(parseVoiceCommand('what is this number in hex'), {
    type: 'numberAtCursor', to: 'hex', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is this number in binary'), {
    type: 'numberAtCursor', to: 'binary', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is this number'), {
    type: 'numberAtCursor', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert 255 to hex'), {
    type: 'convertValue', value: '255', to: 'hex', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert ff hex to decimal'), {
    type: 'convertValue', value: 'ff', from: 'hex', to: 'decimal', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert 1024 bytes to kilobytes'), {
    type: 'convertValue', value: '1024', from: 'bytes', to: 'kilobytes', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert 90 minutes to hours'), {
    type: 'convertValue', value: '90', from: 'minutes', to: 'hours', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert ninety minutes to hours'), {
    type: 'convertValue', value: 'ninety', from: 'minutes', to: 'hours', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('how many bytes is this'), {
    type: 'howManyBytes', to: 'bytes', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('how many kilobytes is 1024 bytes'), {
    type: 'convertValue', value: '1024', from: 'bytes', to: 'kilobytes', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is this timestamp'), {
    type: 'timestampAtCursor', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is timestamp 1700000000'), {
    type: 'timestampAtCursor', value: '1700000000', language: 'en',
  });
});

test('phrases: Hindi and Hinglish ask, Hindi answer', () => {
  assert.deepEqual(parseVoiceCommand('255 ko hex mein badlo'), {
    type: 'convertValue', value: '255', to: 'hex', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('90 minutes ko ghante mein badlo'), {
    type: 'convertValue', value: '90', from: 'minutes', to: 'ghante', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('255 को हेक्स में बदलो'), {
    type: 'convertValue', value: '255', to: 'हेक्स', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('yeh timestamp kya hai'), {
    type: 'timestampAtCursor', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('yeh kitne bytes hai'), {
    type: 'howManyBytes', to: 'bytes', language: 'hi',
  });
  assert.match(
    formatBaseConversion(parseNumberLiteral('255')!, 'hex', 'hi'),
    /255 हेक्स में F F है/,
  );
  assert.match(
    formatUnitConversion(
      parseSpokenAmount('90')!,
      parseUnitWord('minutes')!,
      parseUnitWord('ghante')!,
      'hi',
    ),
    /90 मिनट 1\.5 घंटे है/,
  );
  assert.match(
    formatTimestamp(1700000000n, 'hi', { timeZone: 'Asia/Kolkata' }),
    /यूनिक्स सेकंड है: UTC में मंगलवार, 14 नवंबर 2023, 22:13:20। Asia\/Kolkata में बुधवार, 15 नवंबर 2023, 03:43:20।/,
  );
});

test('negations refused in all three spellings', () => {
  for (const phrase of [
    'do not convert 255 to hex',
    "don't tell me this number in hex",
    'never convert 90 minutes to hours',
    '255 ko hex mein mat badlo',
    'timestamp mat batao',
    '255 को हेक्स में मत बदलो',
  ]) {
    assert.equal(
      parseVoiceCommand(phrase).type,
      'unknown',
      `"${phrase}" refused`,
    );
  }
});

test('neighbours keep their intents: convert is shared vocabulary', () => {
  // File-format conversions — the critical neighbours.
  assert.deepEqual(parseVoiceCommand('convert indentation to spaces'), {
    type: 'convertFileFormat', conversion: 'indentToSpaces', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert tabs to spaces'), {
    type: 'convertFileFormat', conversion: 'indentToSpaces', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert spaces to tabs'), {
    type: 'convertFileFormat', conversion: 'indentToTabs', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert line endings to lf'), {
    type: 'convertFileFormat', conversion: 'lineEndingsToLf', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('convert line endings to crlf'), {
    type: 'convertFileFormat', conversion: 'lineEndingsToCrlf', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('tabs ko spaces mein badlo'), {
    type: 'convertFileFormat', conversion: 'indentToSpaces', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('indentation spaces mein badlo'), {
    type: 'convertFileFormat', conversion: 'indentToSpaces', language: 'hi',
  });
  assert.equal(
    parseVoiceCommand('confirm conversion').type,
    'confirmFileFormatConversion',
  );
  assert.equal(
    parseVoiceCommand('cancel conversion').type,
    'cancelFileFormatConversion',
  );
  // Not ours at all: unknown or their own intent, never convertValue.
  for (const phrase of [
    'convert this file to pdf',
    'convert to camel case',
    'convert it',
    'yes convert',
    'do not convert',
    'convert this function to async',
  ]) {
    assert.notEqual(
      parseVoiceCommand(phrase).type,
      'convertValue',
      `"${phrase}" not hijacked`,
    );
  }
  assert.equal(parseVoiceCommand('what is this').type, 'readHover');
  assert.equal(parseVoiceCommand('what colour is this').type, 'colourAtCursor');
  assert.equal(parseVoiceCommand('camel case user name').type, 'dictate');
  assert.equal(parseVoiceCommand('how many lines of code').type, 'workspaceSummary');
  assert.equal(parseVoiceCommand('search for hex').type, 'findAll');
  assert.equal(parseVoiceCommand('set font size to 18').type, 'setFontSize');
  assert.equal(parseVoiceCommand('file info').type, 'fileInfo');
  assert.equal(parseVoiceCommand('translate to hindi').type, 'startTranslation');
});
