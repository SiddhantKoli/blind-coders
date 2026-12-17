/**
 * Snippet voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function is
 * at TypeScript's control-flow-analysis size limit (TS2563), and
 * growing it inline cascades implicit-any errors across the whole
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls these helpers at the same points the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged. Exact Hindi/Hinglish phrases live in parser.ts's
 * tables; the parameterized forms live here.
 */

import type { Intent } from './parser';

export function parseHindiSnippetPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Parameterized Hindi snippets with a name: "login naam ka function
  // dalo", "user service naam ki class dalo", "login नाम का फंक्शन
  // डालो". The name must be Latin words (that is what an identifier is
  // made from); a Devanagari name is refused rather than guessed at.
  const hindiSnippetMatch =
    text.match(
      /^(.+?)\s+naam\s+k[ai]\s+(function|class|react\s+component)\s+(?:dalo|daalo|lagao|jodo)$/,
    ) ??
    text.match(
      /^(.+?)\s+नाम\s+क[ाी]\s+(फंक्शन|फ़ंक्शन|क्लास)\s+(?:डालो|लगाओ|जोड़ो)$/,
    );
  if (hindiSnippetMatch) {
    const name = hindiSnippetMatch[1].trim();
    if (!/^[a-z][a-z0-9 ]*$/.test(name)) {
      return { type: 'unknown', raw };
    }
    const kindText = hindiSnippetMatch[2];
    const kind =
      kindText === 'class' || kindText === 'क्लास'
        ? 'class'
        : kindText === 'react component'
          ? 'reactComponent'
          : 'function';
    return { type: 'insertSnippet', kind, name };
  }
  return undefined;
}

export function parseSnippetPhrase(text: string): Intent | undefined {
  // --- Snippets ("insert a for loop", "insert an if statement", …) -----
  // Must run before code generation and the dictate branch: a bare
  // "add an if statement" is a template with an empty condition, not
  // codegen checking a variable called "statement", and "insert …"
  // would otherwise be dictated verbatim. The pattern is exact — a
  // loop over a collection ("insert a for loop over users") or an if
  // with a spoken condition ("add an if statement checking …") is not
  // a bare snippet and falls through to code generation / dictation.
  if (
    text === 'list snippets' ||
    text === 'show snippets' ||
    text === 'list the snippets' ||
    text === 'show me the snippets' ||
    text === 'what snippets are there' ||
    text === 'what snippets are available' ||
    text === 'which snippets are available' ||
    text === 'which snippets can i insert' ||
    text === 'what snippets can i insert' ||
    text === 'snippets list'
  ) {
    return { type: 'listSnippets' };
  }
  const snippetMatch = text.match(
    /^(?:insert|add)\s+(?:an?\s+)?(for\s+loop|react\s+component|function|class|if[-\s]else(?:\s+statement)?|if(?:\s+statement)?|try[-\s](?:catch|except)(?:\s+(?:block|statement))?|try(?:\s+(?:block|statement))?)(?:\s+snippet)?(?:\s+called\s+(.+))?$/,
  );
  if (snippetMatch) {
    const kindText = snippetMatch[1].replace(/-/g, ' ');
    const name = snippetMatch[2]?.replace(/^["']|["']$/g, '').trim();
    const kind =
      kindText === 'for loop'
        ? 'forLoop'
        : kindText === 'react component'
          ? 'reactComponent'
          : kindText === 'function'
            ? 'function'
            : kindText === 'class'
              ? 'class'
              : kindText.startsWith('if else')
                ? 'ifElse'
                : kindText.startsWith('if')
                  ? 'if'
                  : 'tryCatch';
    // "insert a for loop called x" makes no sense; only functions,
    // classes and components take a name.
    const takesName =
      kind === 'function' || kind === 'class' || kind === 'reactComponent';
    if (name && !takesName) {
      // Fall through to dictation rather than guessing.
    } else {
      return name
        ? { type: 'insertSnippet', kind, name }
        : { type: 'insertSnippet', kind };
    }
  }
  return undefined;
}
