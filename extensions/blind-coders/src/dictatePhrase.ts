/**
 * Dictation voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function is
 * at TypeScript's control-flow-analysis size limit (TS2563), the same
 * reason taskPhrase.ts and snippetPhrase.ts exist. The parser calls
 * this at the point the dictate branch used to sit inline, so
 * precedence against neighbouring commands is unchanged.
 *
 * Covers plain dictation ("dictate …" / "type …" / "insert …" and the
 * Hindi/Roman prefixes), one-shot spelled dictation ("dictate spell
 * a u t h"), the persistent spell-mode toggle ("spell mode on"), and
 * bare case phrases ("camel case user name") which dictate the
 * converted identifier. The spoken text itself is expanded later by
 * dictatePure.ts in the handler, where the spell-mode state lives.
 */

import type { Intent } from './parser';

const SPELL_MODE_ON = new Set([
  'spell mode on',
  'spelling mode on',
  'turn on spell mode',
  'turn on spelling mode',
  'start spell mode',
  'start spelling mode',
  'dictation spell mode on',
  'वर्तनी मोड चालू करो',
  'वर्तनी मोड चालू',
  'स्पेल मोड चालू करो',
  'अक्षर मोड चालू करो',
  'spell mode on karo',
  'spelling mode on karo',
  'vartani mode chalu karo',
  'akshar mode chalu karo',
]);

const SPELL_MODE_OFF = new Set([
  'spell mode off',
  'spelling mode off',
  'turn off spell mode',
  'turn off spelling mode',
  'stop spell mode',
  'stop spelling mode',
  'dictation spell mode off',
  'वर्तनी मोड बंद करो',
  'वर्तनी मोड बंद',
  'स्पेल मोड बंद करो',
  'अक्षर मोड बंद करो',
  'spell mode off karo',
  'spelling mode band karo',
  'vartani mode band karo',
  'akshar mode band karo',
]);

export function parseDictatePhrase(text: string): Intent | undefined {
  if (SPELL_MODE_ON.has(text)) {
    return { type: 'setDictationSpellMode', enabled: true };
  }
  if (SPELL_MODE_OFF.has(text)) {
    return { type: 'setDictationSpellMode', enabled: false };
  }

  // One-shot spelled dictation: "dictate spell a u t h capital t",
  // "type spelling x y z", Hindi "अक्षर अक्षर लिखो a u t h" and Roman
  // "akshar akshar likho …" / "spell karke likho …". Must run before
  // the plain dictate prefixes, which would dictate the word "spell".
  const spellMatch =
    text.match(/^(?:dictate|type|insert)\s+(?:spell|spelling)\s+(.+)$/) ||
    text.match(/^(?:spell|spelling)\s+(?:dictate|type)\s+(.+)$/) ||
    text.match(/^(?:अक्षर\s+अक्षर|वर्तनी)\s+(?:लिखो|बोलो)\s+(.+)$/) ||
    text.match(/^(?:akshar\s+akshar|spell\s+karke)\s+(?:likho|bolo)\s+(.+)$/) ||
    text.match(/^(?:लिखो|likho)\s+(?:वर्तनी|vartani|spell)\s+(.+)$/);
  if (spellMatch) {
    return { type: 'dictate', text: spellMatch[1].trim(), spell: true };
  }

  // Plain dictation. Hindi/Roman prefixes first: "type karo hello"
  // must dictate "hello", not fall into English "type …" and dictate
  // "karo hello".
  const dictateMatch =
    text.match(
      /^(?:लिखो|टाइप\s+करो|बोलकर\s+लिखो|बोलो|likho|type\s+karo|bolkar\s+likho|bolo)\s+(.+)$/,
    ) || text.match(/^(?:dictate|type|insert)\s+(.+)$/);
  if (dictateMatch) {
    return { type: 'dictate', text: dictateMatch[1].trim() };
  }

  // Bare case phrases dictate the converted identifier, no dictate
  // verb needed: "camel case user name", "snake case user name",
  // "कैमल केस user name", and the Hindi trailing form "user name
  // camel case mein". The whole phrase is the dictated text;
  // dictatePure.ts does the conversion.
  if (
    /^(?:camel|snake|pascal|kebab|constant|screaming snake|title|upper|lower)\s+case\s+\S/.test(
      text,
    ) ||
    /^(?:camelcase|snakecase|pascalcase|kebabcase)\s+\S/.test(text) ||
    /^(?:कैमल|स्नेक|पास्कल)\s+केस\s+\S/.test(text) ||
    /^.+?\s+(?:camel|snake|pascal|kebab|constant|कैमल|स्नेक|पास्कल)\s+(?:case|केस)\s+(?:mein|me|में)$/.test(
      text,
    )
  ) {
    return { type: 'dictate', text };
  }

  return undefined;
}
