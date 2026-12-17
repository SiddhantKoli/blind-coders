/**
 * Changelog reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason mdLinksPhrase.ts exists). The
 * parser calls this right after the markdown link checker.
 *
 * Exact phrases only, and every one names the changelog, the
 * release notes, or a version whose changes are asked for, so
 * neighbours keep their intents: "read this file" and "read
 * file" still read, "what changed" and "what changed in this
 * file" stay with git, "show git log" / "recent commits" stay
 * with git history, "what version is this package" is not
 * claimed, and "read the changelog with ai" is left for the AI
 * phrases. Negations are refused outright. Asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const LATEST_EN = new Set([
  'read the changelog',
  'read changelog',
  'read the change log',
  'read change log',
  'show the changelog',
  'show changelog',
  'what is in the changelog',
  "what's in the changelog",
  'what changed in the latest version',
  'what changed in latest version',
  'what changed in the newest version',
  'what is new in the latest version',
  "what's new in the latest version",
  'what changed in the latest release',
  'read the latest release notes',
  'read release notes',
  'read the release notes',
  'latest release notes',
  'what are the latest changes',
]);

const LATEST_HI = new Set([
  'changelog padho',
  'changelog batao',
  'ye changelog padho',
  'yeh changelog padho',
  'is changelog ko padho',
  'changelog mein kya hai',
  'changelog me kya hai',
  'latest version mein kya badla',
  'latest version me kya badla',
  'latest version mein kya naya hai',
  'sabse naye version mein kya badla',
  'release notes padho',
  'यह changelog पढ़ो',
  'changelog पढ़ो',
  'चेंजलॉग पढ़ो',
  'यह चेंजलॉग पढ़ो',
  'चेंजलॉग में क्या है',
  'नवीनतम संस्करण में क्या बदला',
  'सबसे नए संस्करण में क्या बदला',
  'latest version में क्या बदला',
  'रिलीज़ नोट्स पढ़ो',
]);

const VERSIONS_EN = new Set([
  'list versions in the changelog',
  'list the versions in the changelog',
  'list versions in changelog',
  'what versions are in the changelog',
  'which versions are in the changelog',
  'list changelog versions',
  'show changelog versions',
  'versions in the changelog',
]);

const VERSIONS_HI = new Set([
  'changelog ke versions batao',
  'changelog mein versions batao',
  'changelog mein kaunse versions hain',
  'changelog mein kaun kaun se versions hain',
  'changelog ke versions ki list batao',
  'चेंजलॉग के संस्करण बताओ',
  'changelog के versions बताओ',
  'चेंजलॉग में कौन से संस्करण हैं',
  'चेंजलॉग के संस्करणों की सूची बताओ',
]);

const UNRELEASED_EN = new Set([
  'what is in the unreleased section',
  'read the unreleased changes',
  'read unreleased changes',
  'what is unreleased',
  'unreleased changes',
]);

const UNRELEASED_HI = new Set([
  'unreleased changes batao',
  'unreleased mein kya hai',
  'unreleased changes padho',
  'अनरिलीज़्ड बदलाव बताओ',
  'जारी नहीं हुए बदलाव बताओ',
]);

const KEYWORD =
  /\bchangelog\b|\bchange log\b|\brelease notes\b|\blatest (?:version|release|changes)\b|\bnewest version\b|\bunreleased\b|\bversion\b|चेंजलॉग|संस्करण|रिलीज़ नोट्स|अनरिलीज़्ड|जारी नहीं हुए/;

const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
};

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/**
 * A dictated version, exactly version-shaped or nothing:
 * "1.2.0", "v1.2", "one point two point zero", "१.२.०",
 * "1.2.0-beta.1". The version is kept as asked ("1.2" is not
 * padded here; the reader matches it to a 1.2.0 heading and
 * speaks the heading's version).
 */
export function dictatedChangelogVersion(
  text: string,
): string | undefined {
  const spoken = text
    .trim()
    .replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)))
    .replace(
      /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/g,
      (word) => NUMBER_WORDS[word],
    )
    .replace(/\bpoint\b/g, '.')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  const match =
    /^v?(\d+\.\d+(?:\.\d+)?(?:-[0-9a-z][0-9a-z.-]*)?(?:\+[0-9a-z.-]+)?)$/.exec(
      spoken,
    );
  return match?.[1];
}

const VERSION_PATTERNS_EN = [
  /^what changed in (?:the )?version (.+)$/,
  /^what is new in (?:the )?version (.+)$/,
  /^what's new in (?:the )?version (.+)$/,
  /^read the changes in (?:the )?version (.+)$/,
  /^changes in (?:the )?version (.+)$/,
  /^read version (.+) from the changelog$/,
  /^changelog version (.+)$/,
  /^what changed in changelog version (.+)$/,
];

const VERSION_PATTERNS_HI = [
  /^version (.+) mein kya badla$/,
  /^version (.+) me kya badla$/,
  /^version (.+) ke changes batao$/,
  /^changelog ka version (.+) padho$/,
  /^संस्करण (.+) में क्या बदला$/,
  /^version (.+) में क्या बदला$/,
  /^चेंजलॉग में संस्करण (.+) में क्या बदला$/,
];

export function parseChangelogPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // An explicit AI ask is left for the AI phrases.
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. "… hai ya nahi" (or
  // not?) is a question and deliberately does not match here.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\b(?:changelog|change log|release notes) (?:mat|nahi|nahin) (?:padho|batao)\b/.test(
      text,
    ) ||
    /^(?:mat|nahi|nahin)\b.*\b(?:changelog|change log)\b/.test(text) ||
    /\bmat (?:padho|batao)\b/.test(text) ||
    ((/changelog/.test(text) || /चेंजलॉग/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (LATEST_EN.has(text)) {
    return { type: 'changelogLatest', language: 'en' };
  }
  if (LATEST_HI.has(text)) {
    return { type: 'changelogLatest', language: 'hi' };
  }
  if (VERSIONS_EN.has(text)) {
    return { type: 'changelogVersions', language: 'en' };
  }
  if (VERSIONS_HI.has(text)) {
    return { type: 'changelogVersions', language: 'hi' };
  }
  if (UNRELEASED_EN.has(text)) {
    return { type: 'changelogVersion', version: 'unreleased', language: 'en' };
  }
  if (UNRELEASED_HI.has(text)) {
    return { type: 'changelogVersion', version: 'unreleased', language: 'hi' };
  }
  for (const pattern of VERSION_PATTERNS_EN) {
    const match = pattern.exec(text);
    if (match) {
      const version = dictatedChangelogVersion(match[1]);
      if (version) {
        return { type: 'changelogVersion', version, language: 'en' };
      }
      return undefined;
    }
  }
  for (const pattern of VERSION_PATTERNS_HI) {
    const match = pattern.exec(text);
    if (match) {
      const version = dictatedChangelogVersion(match[1]);
      if (version) {
        return { type: 'changelogVersion', version, language: 'hi' };
      }
      return undefined;
    }
  }
  return undefined;
}
