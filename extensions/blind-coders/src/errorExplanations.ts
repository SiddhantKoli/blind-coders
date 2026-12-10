/**
  * Plain-language error explanations — pure TypeScript, no VS Code
  * dependency, no network, no AI.
  *
  * Maps common error messages (runtime errors, TypeScript diagnostics,
  * Node / OS errors) to a plain-language "what it means + what to check".
  * The lookup is deterministic: a list of regexes tried in order, so the
  * same message always gets the same explanation. When no entry matches,
  * the caller says so and reads the raw message instead of guessing.
  *
  * Keep entries short and actionable: one sentence of meaning, then two
  * or three concrete things to check. The spoken form is built by
  * `formatExplanation` below.
  */

export interface ErrorExplanation {
  /** Short label, e.g. "Cannot read a property of undefined". */
  title: string;
  /** Plain-language meaning of the error (may name the symbol involved). */
  meaning: string;
  /** Concrete things to check, in order. */
  checks: string[];
}

interface ErrorEntry {
  pattern: RegExp;
  build: (match: RegExpMatchArray) => ErrorExplanation;
}

function entry(
  pattern: RegExp,
  build: (match: RegExpMatchArray) => ErrorExplanation,
): ErrorEntry {
  return { pattern, build };
}

const ENTRIES: ErrorEntry[] = [
  // --- TypeScript: unknown name -------------------------------------------
  entry(/TS2304:\s*Cannot find name '([^']+)'/i, (m) => ({
    title: `Cannot find name ${m[1]}`,
    meaning:
      `The name ${m[1]} is used here, but TypeScript cannot find where it ` +
      `was declared — no variable, function, import or type with that name ` +
      `is in scope.`,
    checks: [
      `Check the spelling of ${m[1]} — a typo is the most common cause.`,
      `If it comes from another file, add or fix the import at the top of this file.`,
      `If it is a variable, make sure it is declared before this line.`,
    ],
  })),
  // --- TypeScript: missing module -----------------------------------------
  entry(/TS2307:\s*Cannot find module '([^']+)'/i, (m) => ({
    title: `Cannot find module ${m[1]}`,
    meaning:
      `The import of ${m[1]} cannot be resolved — the file or package does ` +
      `not exist at that path, or it is not installed.`,
    checks: [
      `Check the import path for ${m[1]} — especially the spelling and any ./ or ../ at the start.`,
      `If it is a package, install it, for example with npm install ${m[1]}.`,
      `If the file exists, check the file extension in the import.`,
    ],
  })),
  // --- TypeScript: wrong type ----------------------------------------------
  entry(/TS2322:\s*Type '([^']+)' is not assignable to type '([^']+)'/i, (m) => ({
    title: 'Wrong type assigned',
    meaning:
      `This value has type ${m[1]}, but the place it is going expects type ` +
      `${m[2]}. TypeScript will not let a value of one type stand in for another.`,
    checks: [
      `Check what type the variable or parameter is declared as.`,
      `Convert the value to ${m[2]}, or change the declaration to accept ${m[1]}.`,
    ],
  })),
  entry(/TS2339:\s*Property '([^']+)' does not exist on type '([^']+)'/i, (m) => ({
    title: `Property ${m[1]} does not exist`,
    meaning:
      `The code reads .${m[1]} on a value of type ${m[2]}, but that type has ` +
      `no property called ${m[1]}.`,
    checks: [
      `Check the spelling of ${m[1]}.`,
      `Check what type the value really is — it may not be the object you expect.`,
      `If the property should exist, add it to the type or interface.`,
    ],
  })),
  entry(/TS2345:\s*Argument of type '([^']+)' is not assignable to parameter of type '([^']+)'/i, (m) => ({
    title: 'Wrong argument type',
    meaning:
      `A function was called with a ${m[1]} argument, but that parameter ` +
      `expects a ${m[2]}.`,
    checks: [
      `Check the argument you passed — its type is ${m[1]}.`,
      `Check the function signature to see what type it expects.`,
    ],
  })),
  // --- TypeScript / JS: syntax ---------------------------------------------
  entry(/TS1005:\s*'([^']+)' expected/i, (m) => ({
    title: `Expected ${m[1]}`,
    meaning:
      `The code is missing a ${m[1]} here, so the parser cannot make sense ` +
      `of the line. This is usually a typo, a missing bracket or a missing comma.`,
    checks: [
      `Look at the line the error points to and the line just before it.`,
      `Check that every opening bracket, brace and parenthesis is closed.`,
    ],
  })),
  entry(/Missing semicolon/i, () => ({
    title: 'Missing semicolon',
    meaning:
      `A statement ends without a semicolon, and the next line starts in a ` +
      `way that makes the two lines read as one broken statement.`,
    checks: [
      `Add a semicolon at the end of the line the error points to.`,
      `Check the line just before it as well — the real gap is often there.`,
    ],
  })),
  entry(/SyntaxError:\s*Unexpected token '([^']+)'/i, (m) => ({
    title: `Unexpected ${m[1]}`,
    meaning:
      `The code contains a ${m[1]} where the language does not allow one, ` +
      `so the file cannot be parsed at all.`,
    checks: [
      `Look at the line and character the error points to.`,
      `Check for a missing comma, bracket or closing quote on this line or the one above.`,
    ],
  })),
  entry(/SyntaxError:\s*Unexpected end of input/i, () => ({
    title: 'Unexpected end of input',
    meaning:
      `The file ends in the middle of something — a bracket, brace, quote ` +
      `or parenthesis was opened and never closed.`,
    checks: [
      `Check that every opening brace, bracket and parenthesis has a matching closer.`,
      `Check for an unclosed string quote near the end of the file.`,
    ],
  })),
  // --- Runtime: undefined / not defined ------------------------------------
  entry(/ReferenceError:\s*([A-Za-z_$][\w$]*) is not defined/i, (m) => ({
    title: `${m[1]} is not defined`,
    meaning:
      `The code uses the name ${m[1]}, but at the time this line ran there ` +
      `was no variable or function with that name.`,
    checks: [
      `Check the spelling of ${m[1]}.`,
      `Make sure ${m[1]} is declared before this line runs.`,
      `If it should come from another file, check the import.`,
    ],
  })),
  entry(/'([A-Za-z_$][\w$]*)' is not defined/i, (m) => ({
    title: `${m[1]} is not defined`,
    meaning:
      `The name ${m[1]} is used here but was never declared in this file.`,
    checks: [
      `Check the spelling of ${m[1]}.`,
      `Declare ${m[1]} before this line, or import it from the file that defines it.`,
    ],
  })),
  entry(
    /TypeError:\s*Cannot read propert(?:y|ies) of undefined \(reading '([^']+)'\)/i,
    (m) => ({
      title: `Cannot read ${m[1]} of undefined`,
      meaning:
        `The code tried to read .${m[1]} from something that is undefined — ` +
        `a variable that was never given a value, or a function that returned nothing.`,
      checks: [
        `Find where the value before .${m[1]} is set, and check it is set before this line.`,
        `Check whether a function call here returns undefined — for example, a missing return.`,
        `Guard it: only read .${m[1]} after checking the value exists.`,
      ],
    }),
  ),
  entry(
    /TypeError:\s*Cannot read propert(?:y|ies) of null \(reading '([^']+)'\)/i,
    (m) => ({
      title: `Cannot read ${m[1]} of null`,
      meaning:
        `The code tried to read .${m[1]} from something that is null — a ` +
        `value that was deliberately set to nothing, often because a lookup found nothing.`,
      checks: [
        `Find where the value before .${m[1]} comes from — a lookup may have found nothing.`,
        `Check for null before reading .${m[1]}.`,
      ],
    }),
  ),
  entry(/TypeError:\s*Cannot read property '([^']+)' of undefined/i, (m) => ({
    title: `Cannot read ${m[1]} of undefined`,
    meaning:
      `The code tried to read .${m[1]} from something that is undefined — ` +
      `a variable that was never given a value, or a function that returned nothing.`,
    checks: [
      `Find where the value before .${m[1]} is set, and check it is set before this line.`,
      `Check whether a function call here returns undefined — for example, a missing return.`,
    ],
  })),
  entry(/TypeError:\s*([A-Za-z_$][\w$.]*) is not a function/i, (m) => ({
    title: `${m[1]} is not a function`,
    meaning:
      `${m[1]} was called like a function, but at this point it is not one — ` +
      `it may be undefined, a value of another type, or a name that was overwritten.`,
    checks: [
      `Check that ${m[1]} is defined and is really a function.`,
      `Check the spelling — a similarly named variable may be shadowing it.`,
      `Check that an import brings in the function, not a value with the same name.`,
    ],
  })),
  entry(/TypeError:\s*Cannot set propert(?:y|ies) of undefined/i, () => ({
    title: 'Cannot set a property of undefined',
    meaning:
      `The code tried to assign a property on something that is undefined — ` +
      `the object itself was never created or never returned.`,
    checks: [
      `Find where the object is created and make sure it exists before this line.`,
      `Check whether a function call here returns undefined.`,
    ],
  })),
  entry(/RangeError:\s*Maximum call stack size exceeded/i, () => ({
    title: 'Maximum call stack size exceeded',
    meaning:
      `A function keeps calling itself — directly or through other ` +
      `functions — without ever stopping, until the program runs out of room to track the calls.`,
    checks: [
      `Find the function that calls itself and check its stopping condition.`,
      `Check that the value it recurses on actually gets smaller each time.`,
    ],
  })),
  // --- Node / OS errors -----------------------------------------------------
  entry(/Cannot find module '([^']+)'/i, (m) => ({
    title: `Cannot find module ${m[1]}`,
    meaning:
      `Node tried to load the module ${m[1]} and could not find it — the ` +
      `path is wrong or the package is not installed.`,
    checks: [
      `Check the require or import path for ${m[1]}.`,
      `If it is a package, run npm install.`,
      `Check you are running the command from the right folder.`,
    ],
  })),
  entry(/ENOENT:\s*no such file or directory/i, () => ({
    title: 'No such file or directory',
    meaning:
      `The program tried to open a file or folder that does not exist at ` +
      `that path — the path may be misspelled, or the file may have been moved or deleted.`,
    checks: [
      `Check the file path, including spelling and capitalisation.`,
      `Check you are in the right folder — a relative path depends on where you run from.`,
    ],
  })),
  entry(/EACCES:\s*permission denied/i, () => ({
    title: 'Permission denied',
    meaning:
      `The program tried to read or write a file it is not allowed to ` +
      `touch — the file belongs to another user, or the folder is read-only.`,
    checks: [
      `Check who owns the file and what its permissions are.`,
      `Do not run the command as an administrator just to get past this — fix the permissions instead.`,
      `Check the file is not open in another program that locked it.`,
    ],
  })),
  entry(/EADDRINUSE/i, () => ({
    title: 'Address already in use',
    meaning:
      `The program tried to listen on a network port that another program ` +
      `is already using — often a previous run that is still going.`,
    checks: [
      `Stop the other program using that port, or pick a different port.`,
      `Check for a previous run of this program that did not stop.`,
    ],
  })),
];

/**
  * Find the plain-language explanation for an error message, or undefined
  * when this knowledge base has no entry for it. The match is case
  * insensitive and deterministic: the first entry whose pattern matches
  * wins, so the same message always explains the same way.
  */
export function explainErrorMessage(
  message: string,
): ErrorExplanation | undefined {
  const text = message.trim();
  if (!text) {
    return undefined;
  }
  for (const entry of ENTRIES) {
    const match = text.match(entry.pattern);
    if (match) {
      return entry.build(match);
    }
  }
  return undefined;
}

/** Render an explanation as one speakable paragraph. */
export function formatExplanation(
  explanation: ErrorExplanation,
  rawMessage: string,
): string {
  const checks = explanation.checks
    .map((check, i) => `${i + 1}. ${check}`)
    .join(' ');
  return (
    `The error says: ${rawMessage}. ` +
    `In plain language: ${explanation.meaning} ` +
    `What to check: ${checks}`
  );
}
