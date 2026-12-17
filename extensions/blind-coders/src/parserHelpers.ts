/**
 * Shared spoken-input helpers for the voice parser — pure
 * TypeScript, no VS Code dependency. Split out of parser.ts so the
 * phrase modules (taskPhrase.ts, snippetPhrase.ts and friends) can
 * use number/placeholder/tab-target parsing without a circular
 * value import back into parser.ts, whose parseVoiceCommand body
 * is at TypeScript's control-flow-analysis size limit (TS2563).
 * parser.ts re-exports parseNumber/parseCondition, so existing
 * importers are unchanged.
 */

/**
 * Own-key table lookup. Transcripts are untrusted text: a plain
 * `table[key]` / `key in table` also matches Object.prototype members,
 * so saying "constructor" used to return the Object constructor as an
 * Intent and "__proto__" returned Object.prototype — neither has a
 * `type`, and parseNumber("constructor") returned a string. Every
 * transcript-keyed table in this module goes through here.
 */
export function ownValue<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : undefined;
}

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

/** Devanagari digits (०-९) -> ASCII digits, for "लाइन ४२ पर जाओ". */
const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/**
  * Hindi number words -> values. Covers 1-19, the tens, and every
  * compound 21-99 (e.g. बयालीस = 42, इक्यावन = 51, निन्यानवे = 99),
  * plus common spelling variants (पांच/पाँच, छह/छः). Compounds are
  * single words with their full value, so the same accumulation loop
  * as English works: "एक सौ तेईस" is 1, then सौ multiplies to 100,
  * then तेईस adds 23.
  */
const HINDI_NUMBERS: Record<string, number> = {
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, छः: 6,
  सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13,
  चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25,
  छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30,
  इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35,
  छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, चालीस: 40,
  इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चौवालीस: 44, पैंतालीस: 45,
  छियालीस: 46, सैंतालीस: 47, अड़तालीस: 48, उनचास: 49, पचास: 50,
  इक्यावन: 51, बावन: 52, तिरेपन: 53, चौवन: 54, पचपन: 55,
  छप्पन: 56, सत्तावन: 57, अट्ठावन: 58, उनसठ: 59, साठ: 60,
  इकसठ: 61, बासठ: 62, तिरेसठ: 63, चौंसठ: 64, पैंसठ: 65,
  छियासठ: 66, सड़सठ: 67, अड़सठ: 68, उनहत्तर: 69, सत्तर: 70,
  इकहत्तर: 71, बहत्तर: 72, तिहत्तर: 73, चौहत्तर: 74, पचहत्तर: 75,
  छिहत्तर: 76, सतहत्तर: 77, अठहत्तर: 78, उनासी: 79, अस्सी: 80,
  इक्यासी: 81, बयासी: 82, तिरासी: 83, चौरासी: 84, पचासी: 85,
  छियासी: 86, सत्तासी: 87, अट्ठासी: 88, नवासी: 89, नब्बे: 90,
  इक्यानवे: 91, बानवे: 92, तिरानवे: 93, चौरानवे: 94, पचानवे: 95,
  छियानवे: 96, सत्तानवे: 97, अट्ठानवे: 98, निन्यानवे: 99,
};

/**
  * Transliterated (Roman-script) Hindi number words -> values. Same
  * coverage as HINDI_NUMBERS (1-19, the tens, every compound 21-99),
  * most common single spelling per number — Roman Hindi spelling
  * varies by speaker, so only the dominant spelling is listed.
  * parseNumber checks this table alongside HINDI_NUMBERS, so "line
  * bayalees par jao" jumps to 42 exactly like "लाइन बयालीस पर जाओ".
  *
  * Keys are stored vowel-normalized (long "aa" -> "a", long "ee" ->
  * "i") and parseNumber normalizes the input word the same way before
  * lookup, so the spellings a speaker or STT engine actually produces
  * — "bayaalees", "bayalees", "bayalis" — all land on 42. ("oo" is
  * deliberately NOT collapsed: "do" = 2 must stay "do", never "du".)
  */
const HINGLISH_NUMBERS: Record<string, number> = {
  shunya: 0, ek: 1, do: 2, tin: 3, char: 4, panch: 5, chhah: 6, chhi: 6, chheh: 6, // chheh: single-e spelling of 6
  sat: 7, ath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, terah: 13,
  chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
  bis: 20, ikkis: 21, bais: 22, tais: 23, ties: 23, chaubis: 24, pachchis: 25,
  chhabbis: 26, satais: 27, athais: 28, sattais: 27, atthais: 28, untis: 29, tis: 30,
  iktis: 31, battis: 32, taintis: 33, chauntis: 34, paintis: 35,
  chhattis: 36, saintis: 37, adtis: 38, untalis: 39, chalis: 40,
  iktalis: 41, bayalis: 42, taintalis: 43, chauvalis: 44, paintalis: 45,
  chhiyalis: 46, saintalis: 47, adtalis: 48, unchas: 49, pachas: 50,
  ikyavan: 51, bavan: 52, tirepan: 53, chauvan: 54, pachpan: 55,
  chhappan: 56, sattavan: 57, athavan: 58, atthavan: 58, unsath: 59, sath: 60,
  iksath: 61, basath: 62, tiresath: 63, chaunsath: 64, painsath: 65,
  chhiyasath: 66, sadsath: 67, adsath: 68, unhattar: 69, satar: 70, sattar: 70,
  ikhattar: 71, bahattar: 72, tihattar: 73, chauhattar: 74, pachhattar: 75,
  chhihattar: 76, satahattar: 77, athhattar: 78, unasi: 79, asi: 80,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, pachasi: 85,
  chhiyasi: 86, sattasi: 87, athasi: 88, atthasi: 88, navasi: 89, nabbe: 90,
  ikyanve: 91, banve: 92, tiranve: 93, chauranve: 94, pachanve: 95,
  chhiyanve: 96, sattanve: 97, athanve: 98, atthanve: 98, ninyanve: 99,
};

/** Collapse Roman Hindi long vowels the way HINGLISH_NUMBERS is keyed. */
function normalizeRomanHindiWord(word: string): string {
  return word.replace(/aa/g, 'a').replace(/ee/g, 'i');
}
/**
  * Parse a number written as digits ("42", "४२") or words ("forty two",
  * "one hundred and twenty three", "two thousand and five", "बयालीस",
  * "एक सौ तेईस", "bayalees", "ek sau taees"). Returns undefined when
  * the text is not a number.
  */
export function parseNumber(text: string): number | undefined {
  const trimmed = text
    .trim()
    .toLowerCase()
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  const words = trimmed.split(/[\s-]+/).filter(Boolean);
  if (words.length === 0) {
    return undefined;
  }
  // Grammar-checked accumulation. The old loop added every recognised
  // word, so a duplicated STT word silently became a different number
  // ("twenty twenty" -> 40, "five five" -> 10, "hundred hundred" ->
  // 10000) and the editor jumped to the wrong line without a word.
  // Now each word must fit the number grammar: one small/tens part per
  // hundreds group, one "hundred" per group, one "thousand" overall,
  // "and" only after hundred/thousand, and zero only on its own.
  let result = 0;
  let current = 0; // value of the current (<1000) group
  let groupHasHundred = false;
  let tensSeen = false;
  let smallSeen = false; // a 1-99 part already added to this group
  let thousandSeen = false;
  let seen = false;
  let prevWasAnd = false;
  let prevWasScale = false; // previous word was hundred/thousand
  for (const word of words) {
    if (word === 'and') {
      if (!prevWasScale || prevWasAnd) {
        return undefined;
      }
      prevWasAnd = true;
      continue;
    }
    const isHundred =
      word === 'hundred' || word === 'सौ' || word === 'sau' || word === 'so';
    const isThousand =
      word === 'thousand' ||
      word === 'हजार' ||
      word === 'हज़ार' ||
      word === 'hazaar' ||
      word === 'hazar';
    if (isHundred) {
      // Bare "hundred"/"sau" is 100; "twenty hundred" stays 2000.
      if (groupHasHundred || current > 99) {
        return undefined;
      }
      current = (current || 1) * 100;
      groupHasHundred = true;
      tensSeen = false;
      smallSeen = false;
    } else if (isThousand) {
      if (thousandSeen) {
        return undefined;
      }
      result += (current || 1) * 1000;
      current = 0;
      groupHasHundred = false;
      tensSeen = false;
      smallSeen = false;
      thousandSeen = true;
    } else if (ownValue(TENS, word) !== undefined) {
      if (tensSeen || smallSeen) {
        return undefined;
      }
      current += ownValue(TENS, word) as number;
      tensSeen = true;
    } else {
      const value =
        ownValue(ONES, word) ??
        ownValue(HINDI_NUMBERS, word) ??
        ownValue(HINGLISH_NUMBERS, normalizeRomanHindiWord(word));
      if (value === undefined) {
        return undefined;
      }
      if (value === 0) {
        // Zero is only a number on its own ("zero hundred" is not 100).
        if (seen || words.length > 1) {
          return undefined;
        }
        return 0;
      }
      // After a tens word only a 1-9 ones word may follow ("twenty
      // one", not "twenty eleven"); a Hindi compound (21-99, one word)
      // or an English teen needs an empty small part.
      if (smallSeen || (tensSeen && value > 9)) {
        return undefined;
      }
      current += value;
      smallSeen = true;
    }
    seen = true;
    prevWasAnd = false;
    prevWasScale = isHundred || isThousand;
  }
  if (!seen || prevWasAnd) {
    return undefined;
  }
  return result + current;
}

/**
  * Render one side of a spoken breakpoint condition as a debug-adapter
  * expression: number words become digits ("ten" -> 10), quoted strings
  * stay quoted, anything else is kept verbatim as an identifier.
  */
function renderConditionValue(raw: string): string {
  const value = raw.trim().replace(/[.,]+$/, '');
  if (!value) {
    return value;
  }
  if (/^["'].+["']$/.test(value)) {
    return value;
  }
  const num = parseNumber(value);
  return num !== undefined ? String(num) : value;
}

/**
  * Parse a spoken breakpoint condition ("count is over 10", "x equals y",
  * "done") into a debug-adapter expression ("count > 10", "x === y",
  * "done"). Returns undefined only for an empty condition.
  *
  * Deliberately small: one comparison between a name and a value, or a
  * bare truthy expression. Anything it cannot recognise is returned
  * verbatim, so the debug adapter — not the parser — is the judge of
  * whether the expression is valid, and the spoken confirmation always
  * says exactly what condition was set.
  */
const CONDITION_PATTERNS: [RegExp, string][] = [
    [/(.+?)\s+is\s+greater than or equal to\s+(.+)/, '>='],
    [/(.+?)\s+is\s+at least\s+(.+)/, '>='],
    [/(.+?)\s+is\s+less than or equal to\s+(.+)/, '<='],
    [/(.+?)\s+is\s+at most\s+(.+)/, '<='],
    [/(.+?)\s+is\s+greater than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+more than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+over\s+(.+)/, '>'],
    [/(.+?)\s+is\s+above\s+(.+)/, '>'],
    [/(.+?)\s+is\s+less than\s+(.+)/, '<'],
    [/(.+?)\s+is\s+under\s+(.+)/, '<'],
    [/(.+?)\s+is\s+below\s+(.+)/, '<'],
    [/(.+?)\s+is\s+not equal to\s+(.+)/, '!=='],
    [/(.+?)\s+does not equal\s+(.+)/, '!=='],
    [/(.+?)\s+is not\s+(.+)/, '!=='],
    [/(.+?)\s+is\s+equal to\s+(.+)/, '==='],
    [/(.+?)\s+equals\s+(.+)/, '==='],
    [/(.+?)\s+is\s+(.+)/, '==='],
];

export function parseCondition(text: string): string | undefined {
  const condition = text.trim().toLowerCase();
  if (!condition) {
    return undefined;
  }
  for (const [pattern, operator] of CONDITION_PATTERNS) {
    const match = condition.match(pattern);
    if (match) {
      const left = match[1].trim();
      const right = renderConditionValue(match[2]);
      if (left && right) {
        return `${left} ${operator} ${right}`;
      }
    }
  }
  // A bare expression ("break when done") is a truthy condition as-is.
  return condition;
}

/**
  * A captured argument that is really just the command's own scaffolding
  * ("commit karo" -> message "karo", "checkout branch" -> branch
  * "branch", "open file" -> file "file") or carries a Hindi negation
  * ("auth mat kholo" = do NOT open auth). Acting on either would do
  * the opposite of, or something other than, what was said, so callers
  * treat these as no match and the transcript falls through to unknown.
  */
const PLACEHOLDER_ARGS = new Set([
  'karo', 'करो', 'message', 'branch', 'ब्रांच',
  'file', 'the file', 'the', 'फ़ाइल', 'फाइल',
]);

export function isPlaceholderArg(arg: string): boolean {
  const tokens = arg.split(' ');
  if (
    tokens.some(
      (t) => t === 'mat' || t === 'मत' || t === 'nahi' || t === 'nahin' || t === 'नहीं',
    )
  ) {
    return true;
  }
  return PLACEHOLDER_ARGS.has(arg);
}

/**
 * A spoken tab target: a number ("2", "two", "दो", "do"), an ordinal
 * ("second", "दूसरा", "dusra"; "last"/"आखिरी" is index -1, resolved
 * by the handler against the live tab count), or a name. A target
 * carrying a negation ("auth mat band karo" reached here as a name)
 * is refused — acting on it would do the opposite of what was said.
 */
const TAB_ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  last: -1,
  'पहला': 1, 'पहली': 1, 'दूसरा': 2, 'दूसरी': 2, 'तीसरा': 3,
  'तीसरी': 3, 'चौथा': 4, 'चौथी': 4, 'पांचवां': 5, 'आखिरी': -1,
  'अंतिम': -1,
  pehla: 1, pehli: 1, dusra: 2, dusri: 2, doosra: 2, teesra: 3,
  teesri: 3, chautha: 4, chauthi: 4, paanchva: 5, aakhiri: -1,
  antim: -1,
};

export function parseTabTarget(
  raw: string,
): { name: string } | { index: number } | undefined {
  const target = raw.replace(/^[\"']|[\"']$/g, '').trim();
  if (!target || isPlaceholderArg(target)) {
    return undefined;
  }
  const ordinal = ownValue(TAB_ORDINALS, target);
  if (ordinal !== undefined) {
    return { index: ordinal };
  }
  const index = parseNumber(target);
  if (index !== undefined && index >= 1) {
    return { index };
  }
  return { name: target };
}
