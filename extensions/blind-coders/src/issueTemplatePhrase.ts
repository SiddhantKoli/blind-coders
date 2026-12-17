/**
 * GitHub issue / pull request template reader voice phrases —
 * pure TypeScript, no VS Code dependency. Kept out of
 * parser.ts's parseVoiceCommand body (TS2563 size limit, same
 * reason codeownersPhrase.ts exists). The parser calls this
 * right after the CODEOWNERS phrases, well before the
 * ask-codebase "what does … do" catch-all, so "what does the
 * bug report template ask" is the template reader, never a
 * codebase question.
 *
 * Exact phrases only, and every one names a template (or asks
 * what this repo asks for in an issue / pull request), so
 * neighbours keep their intents: "create a pull request",
 * "review the pull request" and "merge the pull request" stay
 * voice GitHub, "read the pull request" is not claimed,
 * "list issues" / "create an issue" are not claimed,
 * "accessibility issues" stays the a11y reader, "list
 * snippets" stays snippets, and "explain this file" stays the
 * file explainer. Negations are refused outright as unknown,
 * never read as the command they negate. Hindi and Hinglish
 * asks are answered in Hindi (Devanagari).
 */

import type { Intent } from './parser';

const LIST_EN = new Set([
  'what issue templates does this repo have',
  'what issue templates does this repository have',
  'which issue templates does this repo have',
  'what issue templates are there',
  'what are the issue templates',
  'list issue templates',
  'list the issue templates',
  'show issue templates',
  'show the issue templates',
  'read the issue templates',
  'read issue templates',
  'does this repo have issue templates',
  'issue templates',
  'what does this repo ask for in an issue',
  'what does this repo ask when i open an issue',
  'what does this repo ask when filing an issue',
  'what do i need to file an issue in this repo',
]);

const LIST_HI = new Set([
  'issue templates batao',
  'issue template batao',
  'issue templates dikhao',
  'issue templates list karo',
  'is repo ke issue templates batao',
  'repo ke issue templates batao',
  'repo mein kaun se issue templates hain',
  'is repo mein kaun se issue templates hain',
  'yeh repo issue mein kya maangta hai',
  'ye repo issue mein kya maangta hai',
  'yeh repo issue mein kya mangta hai',
  'is repo mein issue ke liye kya chahiye',
  'issue templates बताओ',
  'issue template बताओ',
  'इस repo के issue templates बताओ',
  'यह repo issue mein kya maangta hai',
  'यह repo issue में क्या माँगता है',
  'ये repo issue में क्या माँगता है',
  'इस repo में issue के लिए क्या चाहिए',
]);

const PR_EN = new Set([
  'what does the pull request template ask',
  'what does the pull request template ask for',
  'what does the pr template ask',
  'read the pull request template',
  'read pull request template',
  'what is in the pull request template',
  "what's in the pull request template",
  'pull request template',
  'list pull request templates',
  'list the pull request templates',
  'what pull request templates does this repo have',
  'which pull request templates does this repo have',
  'what does this repo ask for in a pull request',
  'what does this repo ask when i open a pull request',
]);

const PR_HI = new Set([
  'pull request template kya poochta hai',
  'pull request template kya puchta hai',
  'pull request template kya maangta hai',
  'pull request template batao',
  'pull request template mein kya hai',
  'pr template batao',
  'pr template kya poochta hai',
  'yeh repo pull request mein kya maangta hai',
  'pull request template क्या पूछता है',
  'pull request template क्या माँगता है',
  'pull request template बताओ',
  'यह repo pull request में क्या माँगता है',
]);

/** The generic singular: speak the only template, or list. */
const ASK_GENERIC_EN = new Set([
  'what does the issue template ask',
  'what does the issue template ask for',
  'read the issue template',
  'what is in the issue template',
]);

const ASK_GENERIC_HI = new Set([
  'issue template kya poochta hai',
  'issue template kya maangta hai',
  'issue template क्या पूछता है',
]);

const KEYWORD =
  /\btemplates?\b|टेम्पलेट|issue (?:mein|me) kya|issue में क्या|pull request (?:mein|me) kya|pull request में क्या/;

/** A spoken template name: words, digits, hyphens. */
const NAME = '([\\p{L}\\p{N}][\\p{L}\\p{N} -]*?)';

const ASK_PATTERNS_EN: RegExp[] = [
  new RegExp(`^what does the ${NAME} issue template ask(?: for)?$`, 'u'),
  new RegExp(`^what does the ${NAME} template ask(?: for)?$`, 'u'),
  new RegExp(`^what does ${NAME} template ask(?: for)?$`, 'u'),
  new RegExp(`^read the ${NAME} issue template$`, 'u'),
  new RegExp(`^read the ${NAME} template$`, 'u'),
  new RegExp(`^what is in the ${NAME} template$`, 'u'),
];

const ASK_PATTERNS_HI: RegExp[] = [
  new RegExp(`^${NAME} template kya (?:poochta|puchta|maangta|mangta) hai$`, 'u'),
  new RegExp(`^${NAME} template mein kya hai$`, 'u'),
  new RegExp(`^${NAME} template batao$`, 'u'),
  new RegExp(`^${NAME} template padho$`, 'u'),
  new RegExp(`^${NAME} template क्या (?:पूछता|माँगता) है$`, 'u'),
  new RegExp(`^${NAME} template बताओ$`, 'u'),
  new RegExp(`^${NAME} template पढ़ो$`, 'u'),
];

/** Names that are really the generic asks or a neighbour. */
const NOT_A_NAME = new Set([
  'issue',
  'issues',
  'pull request',
  'pr',
  'this',
  'the',
  'a',
  'an',
  'my',
  'codeowners',
  'snippet',
  'snippets',
]);

function usableName(raw: string): string | undefined {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name || name.length > 60 || NOT_A_NAME.has(name)) {
    return undefined;
  }
  if (/\b(?:mat|nahi|nahin|not|never)\b/.test(name) || /मत/.test(name)) {
    return undefined;
  }
  return name;
}

export function parseIssueTemplatePhrase(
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
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\btemplates? (?:mat|nahi|nahin) (?:batao|bolo|padho|dikhao)\b/.test(
      text,
    ) ||
    /\bmat (?:batao|bolo|padho)\b.*\btemplates?\b/.test(text) ||
    (/template|टेम्पलेट/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  // Pull request before the named-issue patterns, so "what
  // does the pull request template ask" is never an issue
  // template named "pull request".
  if (PR_EN.has(text)) {
    return { type: 'pullRequestTemplateAsk', language: 'en' };
  }
  if (PR_HI.has(text)) {
    return { type: 'pullRequestTemplateAsk', language: 'hi' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'issueTemplatesList', language: 'en' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'issueTemplatesList', language: 'hi' };
  }
  if (ASK_GENERIC_EN.has(text)) {
    return { type: 'issueTemplateAsk', language: 'en' };
  }
  if (ASK_GENERIC_HI.has(text)) {
    return { type: 'issueTemplateAsk', language: 'hi' };
  }
  for (const pattern of ASK_PATTERNS_EN) {
    const match = pattern.exec(text);
    if (match) {
      const name = usableName(match[1]);
      if (name) {
        return { type: 'issueTemplateAsk', name, language: 'en' };
      }
      return undefined;
    }
  }
  for (const pattern of ASK_PATTERNS_HI) {
    const match = pattern.exec(text);
    if (match) {
      const name = usableName(match[1]);
      if (name) {
        return { type: 'issueTemplateAsk', name, language: 'hi' };
      }
      return undefined;
    }
  }
  return undefined;
}
