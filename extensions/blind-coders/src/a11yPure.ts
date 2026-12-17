/**
 * HTML/JSX accessibility audit — pure TypeScript, no VS Code
 * dependency. A static scan of the markup in one file: it reads
 * tags and attributes as written, so it catches missing alt text,
 * unlabelled fields, nameless buttons and links, heading-order
 * skips, a missing lang, clickable divs and positive tabindex.
 * It is NOT a full axe run: it cannot see rendered layout,
 * colour contrast in context, focus order at runtime, or what a
 * component expands to, and the spoken summary says so.
 *
 * JSX expressions count as present (alt={label} is alt text we
 * just cannot read), spread props ({...props}) suppress
 * missing-attribute flags because the attribute may arrive
 * through the spread, and comments (HTML, JSX and line/block)
 * are blanked before scanning so commented-out markup is never
 * counted. Empty alt="" is decorative and fine; it is counted
 * and reported as such, never flagged.
 */

export type A11yLanguage = 'en' | 'hi';

export type A11yIssueKind =
  | 'img-missing-alt'
  | 'input-no-label'
  | 'placeholder-only-label'
  | 'button-no-name'
  | 'link-no-name'
  | 'heading-skip'
  | 'multiple-h1'
  | 'html-no-lang'
  | 'clickable-no-role-tabindex'
  | 'positive-tabindex';

export interface A11yIssue {
  kind: A11yIssueKind;
  /** 1-based line of the offending tag. */
  line: number;
  /** 1-based column of the offending tag. */
  column: number;
  tag: string;
  messageEn: string;
  messageHi: string;
  fixEn: string;
  fixHi: string;
}

export interface A11yHeading {
  level: number;
  text: string;
  line: number;
}

export interface A11yLandmark {
  /** Spoken kind: banner, navigation, main, contentinfo, ... */
  kind: string;
  tag: string;
  label?: string;
  line: number;
}

export interface A11yAudit {
  issues: A11yIssue[];
  headings: A11yHeading[];
  landmarks: A11yLandmark[];
  /** Images with empty alt: decorative, correctly hidden. */
  decorativeImages: number;
  /** Native elements seen; zero means no markup was found. */
  elementCount: number;
}

interface Attr {
  /** String value, expression source, or undefined for a bare attr. */
  value?: string;
  /** 'string' | 'expr' (JSX {…}) | 'bare' (no =value). */
  kind: 'string' | 'expr' | 'bare';
}

interface Element {
  tag: string;
  line: number;
  column: number;
  attrs: Map<string, Attr>;
  hasSpread: boolean;
  ancestors: string[];
  /** Text + dynamic-expression markers inside, filled as we scan. */
  innerText: string;
  /** alt/aria-label text of nested images/icons, for button names. */
  innerNames: string[];
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

/**
 * Blank comments while preserving every offset and newline, so
 * line numbers stay true. HTML comments, JSX {/* … *\/} (the
 * block-comment pass covers the inside), block comments, and
 * whole-line // comments. A // later on a line is left alone:
 * it is usually a URL inside an attribute or text.
 */
export function blankComments(source: string): string {
  const chars = source.split('');
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to && i < chars.length; i++) {
      if (chars[i] !== '\n') {
        chars[i] = ' ';
      }
    }
  };
  let i = 0;
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      const stop = end === -1 ? source.length : end + 3;
      blank(i, stop);
      i = stop;
    } else if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (
      source.startsWith('//', i) &&
      /^[ \t]*$/.test(source.slice(source.lastIndexOf('\n', i - 1) + 1, i))
    ) {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? source.length : end;
      blank(i, stop);
      i = stop;
    } else {
      i++;
    }
  }
  return chars.join('');
}

interface ParsedTag {
  tag: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Map<string, Attr>;
  hasSpread: boolean;
  /** Index just past the closing '>'. */
  end: number;
}

/**
 * Parse one tag starting at '<'. Returns undefined when this is
 * not a tag (a comparison, a generic, stray text). Attribute
 * values may be quoted, JSX expressions with balanced braces
 * (so onClick={() => go(1 > 2)} does not end the tag early),
 * or bare. Vue/Angular spellings (@click, v-on:click, (click),
 * :alt, v-bind:alt) are kept as attribute names.
 */
function parseTag(source: string, start: number): ParsedTag | undefined {
  let i = start + 1;
  let closing = false;
  if (source[i] === '/') {
    closing = true;
    i++;
  }
  const nameMatch = /^[A-Za-z][A-Za-z0-9._-]*/.exec(source.slice(i, i + 64));
  if (!nameMatch) {
    return undefined;
  }
  const tag = nameMatch[0];
  i += tag.length;
  const attrs = new Map<string, Attr>();
  let hasSpread = false;
  let selfClosing = false;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i])) {
      i++;
    }
    if (source.startsWith('/>', i)) {
      selfClosing = true;
      i += 2;
      return { tag, closing, selfClosing, attrs, hasSpread, end: i };
    }
    if (source[i] === '>') {
      i++;
      return { tag, closing, selfClosing, attrs, hasSpread, end: i };
    }
    if (closing) {
      // A closing tag with junk in it: skip to '>'.
      const gt = source.indexOf('>', i);
      if (gt === -1) {
        return undefined;
      }
      return {
        tag, closing, selfClosing, attrs, hasSpread, end: gt + 1,
      };
    }
    if (source.startsWith('{...', i)) {
      hasSpread = true;
      const close = matchBraces(source, i);
      if (close === -1) {
        return undefined;
      }
      i = close + 1;
      continue;
    }
    const attrMatch =
      /^[@:#]?[A-Za-z_][A-Za-z0-9_:.-]*|^\([A-Za-z][A-Za-z0-9.-]*\)/.exec(
        source.slice(i, i + 80),
      );
    if (!attrMatch) {
      // Unparseable inside the tag (a stray expression, a
      // template hole): skip one char rather than lose the tag.
      i++;
      continue;
    }
    const rawName = attrMatch[0];
    i += rawName.length;
    while (i < source.length && /\s/.test(source[i])) {
      i++;
    }
    if (source[i] !== '=') {
      attrs.set(rawName.toLowerCase(), { kind: 'bare' });
      continue;
    }
    i++;
    while (i < source.length && /\s/.test(source[i])) {
      i++;
    }
    const quote = source[i];
    if (quote === '"' || quote === "'") {
      const endQuote = source.indexOf(quote, i + 1);
      if (endQuote === -1) {
        return undefined;
      }
      attrs.set(rawName.toLowerCase(), {
        kind: 'string',
        value: source.slice(i + 1, endQuote),
      });
      i = endQuote + 1;
    } else if (quote === '{') {
      const close = matchBraces(source, i);
      if (close === -1) {
        return undefined;
      }
      attrs.set(rawName.toLowerCase(), {
        kind: 'expr',
        value: source.slice(i + 1, close).trim(),
      });
      i = close + 1;
    } else {
      const bare = /^[^\s>]+/.exec(source.slice(i, i + 200));
      if (!bare) {
        i++;
        continue;
      }
      let value = bare[0];
      if (value.endsWith('/') && source[i + value.length] === '>') {
        value = value.slice(0, -1);
      }
      attrs.set(rawName.toLowerCase(), { kind: 'string', value });
      i += bare[0].length;
    }
  }
  return undefined;
}

/** Index of the '}' matching the '{' at start, strings honoured. */
function matchBraces(source: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i++;
      while (i < source.length && source[i] !== ch) {
        if (source[i] === '\\') {
          i++;
        }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
    i++;
  }
  return -1;
}

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function positionOf(
  starts: number[],
  offset: number,
): { line: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (starts[mid] <= offset) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return { line: lo + 1, column: offset - starts[lo] + 1 };
}

/** Attribute lookup across HTML, JSX and Vue spellings. */
function getAttr(el: Element, ...names: string[]): Attr | undefined {
  for (const name of names) {
    const attr =
      el.attrs.get(name) ??
      el.attrs.get(`:${name}`) ??
      el.attrs.get(`v-bind:${name}`);
    if (attr) {
      return attr;
    }
  }
  return undefined;
}

/**
 * An attribute that gives an accessible name: present and not a
 * known-empty string. A JSX expression counts — its value is
 * dynamic, not absent. alt={''} is known-empty.
 */
function nameAttr(el: Element, ...names: string[]): Attr | undefined {
  const attr = getAttr(el, ...names);
  if (!attr) {
    return undefined;
  }
  if (attr.kind === 'bare') {
    return undefined;
  }
  const value = (attr.value ?? '').trim();
  if (value === '' || value === "''" || value === '""' || value === '``') {
    return undefined;
  }
  return attr;
}

function attrText(attr: Attr | undefined): string | undefined {
  if (!attr || attr.kind !== 'string') {
    return undefined;
  }
  const value = (attr.value ?? '').trim();
  return value === '' ? undefined : value;
}

function numericAttr(attr: Attr | undefined): number | undefined {
  if (!attr || attr.value === undefined) {
    return undefined;
  }
  const value = attr.value.trim().replace(/^['"]|['"]$/g, '');
  return /^-?\d+$/.test(value) ? Number(value) : undefined;
}

const LANDMARK_TAGS: Record<string, string> = {
  nav: 'navigation',
  main: 'main',
  aside: 'complementary',
  search: 'search',
};
const LANDMARK_ROLES = new Set([
  'banner', 'navigation', 'main', 'contentinfo', 'complementary',
  'region', 'search', 'form',
]);

/** Scan markup source and return issues, headings and landmarks. */
export function auditMarkup(source: string): A11yAudit {
  const text = blankComments(source);
  const starts = lineStarts(text);
  const elements: Element[] = [];
  const stack: Element[] = [];
  let i = 0;
  let textFrom = 0;

  const flushText = (to: number): void => {
    if (to <= textFrom || stack.length === 0) {
      return;
    }
    // JSX expressions in text ({label}) are dynamic text: keep a
    // marker so a button holding only {label} still has a name.
    const chunk = text
      .slice(textFrom, to)
      .replace(/\{[^{}]*\}/g, ' dynamic ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&[a-z]+;/gi, ' ');
    if (chunk.trim() !== '') {
      for (const open of stack) {
        open.innerText += ` ${chunk.trim()}`;
      }
    }
  };

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) {
      break;
    }
    // Skip doctype / processing instructions.
    if (text.startsWith('<!', lt) || text.startsWith('<?', lt)) {
      const gt = text.indexOf('>', lt);
      i = gt === -1 ? text.length : gt + 1;
      textFrom = i;
      continue;
    }
    const parsed = parseTag(text, lt);
    if (!parsed) {
      i = lt + 1;
      continue;
    }
    flushText(lt);
    i = parsed.end;
    textFrom = i;
    const tag = parsed.tag.toLowerCase();
    // Capitalised tags are components: what they render is
    // unknown statically, so they are neither counted nor
    // flagged — but their children still scan normally.
    const isComponent = /^[A-Z]/.test(parsed.tag) || parsed.tag.includes('.');
    if (parsed.closing) {
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tag === tag) {
          stack.length = s;
          break;
        }
      }
      continue;
    }
    const pos = positionOf(starts, lt);
    const el: Element = {
      tag,
      line: pos.line,
      column: pos.column,
      attrs: parsed.attrs,
      hasSpread: parsed.hasSpread,
      ancestors: stack.map((open) => open.tag),
      innerText: '',
      innerNames: [],
    };
    if (!isComponent) {
      elements.push(el);
      // A nested image's alt or icon's aria-label names its
      // button/link ancestor.
      const nestedName =
        attrText(nameAttr(el, 'alt')) ??
        attrText(nameAttr(el, 'aria-label'));
      if (nestedName) {
        for (const open of stack) {
          open.innerNames.push(nestedName);
        }
      }
    }
    if (!parsed.selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(el);
    }
  }
  flushText(text.length);

  const issues: A11yIssue[] = [];
  const headings: A11yHeading[] = [];
  const landmarks: A11yLandmark[] = [];
  let decorativeImages = 0;
  let prevHeading = 0;
  let h1Count = 0;

  const labelFors = new Set<string>();
  for (const el of elements) {
    if (el.tag === 'label') {
      const target = attrText(getAttr(el, 'for', 'htmlfor'));
      if (target) {
        labelFors.add(target);
      }
    }
  }

  const push = (
    kind: A11yIssueKind,
    el: Element,
    messageEn: string,
    messageHi: string,
    fixEn: string,
    fixHi: string,
  ): void => {
    issues.push({
      kind, line: el.line, column: el.column, tag: el.tag,
      messageEn, messageHi, fixEn, fixHi,
    });
  };

  for (const el of elements) {
    const hidden =
      attrText(getAttr(el, 'aria-hidden')) === 'true' ||
      ['presentation', 'none'].includes(
        (attrText(getAttr(el, 'role')) ?? '').toLowerCase(),
      );

    // Positive tabindex anywhere breaks natural tab order.
    const tabIndex = numericAttr(getAttr(el, 'tabindex'));
    if (tabIndex !== undefined && tabIndex > 0) {
      push(
        'positive-tabindex', el,
        `the ${el.tag} has tabindex ${tabIndex}, which jumps it ahead in tab order`,
        `${el.tag} ka tabindex ${tabIndex} hai, jo use tab order mein aage kar deta hai`,
        'Use tabindex 0 and let the document order decide, or reorder the markup.',
        'Tabindex 0 rakho aur document order ko decide karne do, ya markup ka order badlo.',
      );
    }

    if (el.tag === 'html' && !nameAttr(el, 'lang') && !el.hasSpread) {
      push(
        'html-no-lang', el,
        'the html tag has no lang, so screen readers cannot pick the right voice',
        'html tag mein lang nahi hai, isliye screen reader sahi awaaz nahi chun sakta',
        'Add lang, for example lang="en" or lang="hi".',
        'Lang jodo, jaise lang="en" ya lang="hi".',
      );
    }

    if (el.tag === 'img' && !hidden) {
      const alt = getAttr(el, 'alt');
      if (!alt && !el.hasSpread) {
        push(
          'img-missing-alt', el,
          'this image has no alt text',
          'is image mein alt text nahi hai',
          'Add alt describing the image, or alt="" if it is purely decorative.',
          'Image ko describe karta alt jodo, ya sirf sajawat hai to alt="" rakho.',
        );
      } else if (
        alt &&
        (alt.kind === 'bare' ||
          (alt.value ?? '').trim() === '' ||
          ["''", '""', '``'].includes((alt.value ?? '').trim()))
      ) {
        decorativeImages++;
      }
    }

    if (
      (el.tag === 'input' || el.tag === 'select' || el.tag === 'textarea') &&
      !hidden
    ) {
      const type = (attrText(getAttr(el, 'type')) ?? 'text').toLowerCase();
      const exempt =
        el.tag === 'input' &&
        (type === 'hidden' ||
          ((type === 'submit' || type === 'button' || type === 'reset') &&
            Boolean(nameAttr(el, 'value'))) ||
          (type === 'image' && Boolean(nameAttr(el, 'alt'))));
      if (!exempt && !el.hasSpread) {
        const id = attrText(getAttr(el, 'id'));
        const labelled =
          Boolean(nameAttr(el, 'aria-label', 'aria-labelledby')) ||
          el.ancestors.includes('label') ||
          (id !== undefined && labelFors.has(id));
        if (!labelled) {
          if (nameAttr(el, 'placeholder')) {
            push(
              'placeholder-only-label', el,
              `this ${el.tag} is labelled only by its placeholder, which vanishes while typing and is not read as a label`,
              `is ${el.tag} ka label sirf placeholder hai, jo type karte hi gayab ho jata hai aur label ki tarah padha nahi jata`,
              'Add a real label element, or an aria-label, and keep the placeholder as a hint only.',
              'Asli label element ya aria-label jodo, placeholder ko sirf hint rakho.',
            );
          } else {
            push(
              'input-no-label', el,
              `this ${el.tag} has no label or aria-label`,
              `is ${el.tag} mein label ya aria-label nahi hai`,
              'Wrap it in a label, point a label at its id with for, or add aria-label.',
              'Use label mein lapeto, label ka for uski id par rakho, ya aria-label jodo.',
            );
          }
        }
      }
    }

    if ((el.tag === 'button' || el.tag === 'a') && !hidden && !el.hasSpread) {
      const named =
        el.innerText.trim() !== '' ||
        el.innerNames.length > 0 ||
        Boolean(nameAttr(el, 'aria-label', 'aria-labelledby', 'title'));
      if (!named) {
        if (el.tag === 'button') {
          push(
            'button-no-name', el,
            'this button has no text or aria-label, so it is announced as just "button"',
            'is button mein text ya aria-label nahi hai, isliye woh sirf "button" sunai dega',
            'Put text inside the button, or add an aria-label saying what it does.',
            'Button ke andar text rakho, ya aria-label mein batao woh kya karta hai.',
          );
        } else {
          push(
            'link-no-name', el,
            'this link has no text or aria-label, so its destination is a mystery',
            'is link mein text ya aria-label nahi hai, isliye woh kahan le jata hai pata nahi chalta',
            'Give the link text saying where it goes, or an aria-label.',
            'Link mein text rakho jo bataye woh kahan jata hai, ya aria-label jodo.',
          );
        }
      }
    }

    if (
      (el.tag === 'div' || el.tag === 'span') &&
      !hidden &&
      !el.hasSpread
    ) {
      const clickable = [
        'onclick', '@click', 'v-on:click', '(click)', 'ng-click',
      ].some((name) => el.attrs.has(name));
      if (clickable) {
        const role = attrText(getAttr(el, 'role'));
        const tabbable =
          tabIndex !== undefined
            ? tabIndex >= 0
            : Boolean(getAttr(el, 'tabindex'));
        if (!role || !tabbable) {
          const missingEn = !role && !tabbable
            ? 'no role and no tabindex'
            : !role
              ? 'no role'
              : 'no tabindex a keyboard can reach';
          const missingHi = !role && !tabbable
            ? 'role bhi nahi aur tabindex bhi nahi'
            : !role
              ? 'role nahi hai'
              : 'keyboard se pahunchne wala tabindex nahi hai';
          push(
            'clickable-no-role-tabindex', el,
            `this ${el.tag} is clickable but has ${missingEn}, so keyboard and screen-reader users cannot use it`,
            `yeh ${el.tag} clickable hai lekin ${missingHi}, isliye keyboard aur screen-reader users use nahi kar sakte`,
            'Use a real button element; if you cannot, add role="button", tabindex="0" and Enter/Space key handling.',
            'Asli button element use karo; nahi ho sake to role="button", tabindex="0" aur Enter/Space key handling jodo.',
          );
        }
      }
    }

    const heading = /^h([1-6])$/.exec(el.tag);
    if (heading) {
      const level = Number(heading[1]);
      headings.push({
        level,
        text: el.innerText.trim().replace(/\s+/g, ' ').slice(0, 80),
        line: el.line,
      });
      if (level === 1) {
        h1Count++;
        if (h1Count > 1) {
          push(
            'multiple-h1', el,
            'this is another h1; a page should have one main heading',
            'yeh ek aur h1 hai; page ka ek hi main heading hona chahiye',
            'Demote this to h2, or merge it into the main h1.',
            'Ise h2 banao, ya main h1 mein mila do.',
          );
        }
      }
      if (prevHeading > 0 && level > prevHeading + 1) {
        push(
          'heading-skip', el,
          `heading order skips from h${prevHeading} to h${level}`,
          `heading order h${prevHeading} se seedha h${level} par kud jata hai`,
          `Use h${prevHeading + 1} here, or add the missing level above.`,
          `Yahan h${prevHeading + 1} rakho, ya upar chhuta hua level jodo.`,
        );
      }
      prevHeading = level;
    }

    // Landmarks: native tags, header/footer only at page level,
    // section/form only when labelled, plus explicit roles.
    const role = (attrText(getAttr(el, 'role')) ?? '').toLowerCase();
    const label = attrText(nameAttr(el, 'aria-label'));
    let landmarkKind: string | undefined;
    if (LANDMARK_TAGS[el.tag]) {
      landmarkKind = LANDMARK_TAGS[el.tag];
    } else if (
      (el.tag === 'header' || el.tag === 'footer') &&
      !el.ancestors.some((a) =>
        ['article', 'aside', 'main', 'nav', 'section'].includes(a),
      )
    ) {
      landmarkKind = el.tag === 'header' ? 'banner' : 'contentinfo';
    } else if (
      (el.tag === 'section' || el.tag === 'form') &&
      (label || nameAttr(el, 'aria-labelledby'))
    ) {
      landmarkKind = el.tag === 'section' ? 'region' : 'form';
    }
    if (!landmarkKind && LANDMARK_ROLES.has(role)) {
      landmarkKind = role;
    }
    if (landmarkKind) {
      landmarks.push({
        kind: landmarkKind,
        tag: el.tag,
        ...(label ? { label } : {}),
        line: el.line,
      });
    }
  }

  issues.sort((a, b) => a.line - b.line || a.column - b.column);
  return {
    issues,
    headings,
    landmarks,
    decorativeImages,
    elementCount: elements.length,
  };
}

const ISSUE_CAP = 8;

function issueLine(issue: A11yIssue, language: A11yLanguage): string {
  return language === 'hi'
    ? `Line ${issue.line}: ${issue.messageHi}.`
    : `Line ${issue.line}: ${issue.messageEn}.`;
}

/** Spoken audit summary, issues capped, static-scan honesty included. */
export function formatA11yAudit(
  audit: A11yAudit,
  fileName: string,
  language: A11yLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (audit.elementCount === 0) {
    return hi
      ? `${fileName} mein koi HTML ya JSX markup nahi mila, isliye accessibility check karne ko kuch nahi hai.`
      : `I found no HTML or JSX markup in ${fileName}, so there is nothing to check for accessibility.`;
  }
  const decorative = audit.decorativeImages
    ? hi
      ? ` ${audit.decorativeImages} image${audit.decorativeImages === 1 ? '' : 's'} mein khaali alt hai, woh decorative hain, woh theek hai.`
      : ` ${audit.decorativeImages} image${audit.decorativeImages === 1 ? ' has' : 's have'} empty alt, decorative, which is fine.`
    : '';
  const honesty = hi
    ? ' Yeh sirf static scan hai, poora axe test nahi: rendered page, contrast aur runtime focus ismein nahi dikhte.'
    : ' This is a static scan, not a full axe test: rendered layout, contrast and runtime focus are not covered.';
  if (audit.issues.length === 0) {
    return hi
      ? `${fileName} ki accessibility check: koi issue nahi mila.${decorative}${honesty}`
      : `Accessibility check of ${fileName}: no issues found.${decorative}${honesty}`;
  }
  const shown = audit.issues.slice(0, ISSUE_CAP);
  const rest = audit.issues.length - shown.length;
  const list = shown.map((issue) => issueLine(issue, language)).join(' ');
  const more = rest > 0
    ? hi
      ? ` Aur ${rest} issue${rest === 1 ? '' : 's'} hain.`
      : ` And ${rest} more issue${rest === 1 ? '' : 's'}.`
    : '';
  const next = hi
    ? ' "Agla accessibility issue" kehkar ek-ek par jao.'
    : ' Say "next accessibility issue" to jump to each one.';
  return hi
    ? `${fileName} ki accessibility check: ${audit.issues.length} issue${audit.issues.length === 1 ? '' : 's'} mile. ${list}${more}${decorative}${next}${honesty}`
    : `Accessibility check of ${fileName}: ${audit.issues.length} issue${audit.issues.length === 1 ? '' : 's'} found. ${list}${more}${decorative}${next}${honesty}`;
}

/** One issue spoken at its line, with the fix hint. */
export function formatA11yIssueStep(
  issue: A11yIssue,
  index: number,
  total: number,
  wrapped: boolean,
  language: A11yLanguage = 'en',
): string {
  if (language === 'hi') {
    return `${wrapped ? 'File ke shuru par wapas. ' : ''}Issue ${index + 1} of ${total}, line ${issue.line}: ${issue.messageHi}. Fix: ${issue.fixHi}`;
  }
  return `${wrapped ? 'Back to the top of the file. ' : ''}Issue ${index + 1} of ${total}, line ${issue.line}: ${issue.messageEn}. Fix: ${issue.fixEn}`;
}

export function formatA11yNoIssues(
  fileName: string,
  language: A11yLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} mein koi accessibility issue nahi mila, jaane ko kuch nahi hai.`
    : `No accessibility issues in ${fileName}, so there is nowhere to jump.`;
}

export function formatA11yNoEditor(language: A11yLanguage = 'en'): string {
  return language === 'hi'
    ? 'Koi file khuli nahi hai. Pehle HTML ya JSX file kholo, phir accessibility check karo.'
    : 'No file is open. Open an HTML or JSX file first, then check accessibility.';
}

const STRUCTURE_CAP = 12;

/** Headings and landmarks spoken as the page structure. */
export function formatA11yStructure(
  audit: A11yAudit,
  fileName: string,
  language: A11yLanguage = 'en',
): string {
  const hi = language === 'hi';
  if (audit.elementCount === 0) {
    return hi
      ? `${fileName} mein koi HTML ya JSX markup nahi mila, isliye headings ya landmarks nahi hain.`
      : `I found no HTML or JSX markup in ${fileName}, so there are no headings or landmarks.`;
  }
  const headingText = audit.headings.length
    ? audit.headings
        .slice(0, STRUCTURE_CAP)
        .map((h) =>
          hi
            ? `h${h.level} line ${h.line}${h.text ? `: ${h.text}` : ' (khaali)'}`
            : `h${h.level} at line ${h.line}${h.text ? `: ${h.text}` : ' (empty)'}`,
        )
        .join('; ') +
      (audit.headings.length > STRUCTURE_CAP
        ? hi
          ? `; aur ${audit.headings.length - STRUCTURE_CAP} headings`
          : `; and ${audit.headings.length - STRUCTURE_CAP} more headings`
        : '')
    : hi
      ? 'koi heading nahi'
      : 'no headings';
  const landmarkText = audit.landmarks.length
    ? audit.landmarks
        .slice(0, STRUCTURE_CAP)
        .map((l) =>
          hi
            ? `${l.kind} line ${l.line}${l.label ? `: ${l.label}` : ''}`
            : `${l.kind} at line ${l.line}${l.label ? `: ${l.label}` : ''}`,
        )
        .join('; ') +
      (audit.landmarks.length > STRUCTURE_CAP
        ? hi
          ? `; aur ${audit.landmarks.length - STRUCTURE_CAP} landmarks`
          : `; and ${audit.landmarks.length - STRUCTURE_CAP} more landmarks`
        : '')
    : hi
      ? 'koi landmark nahi'
      : 'no landmarks';
  return hi
    ? `${fileName} ka structure. Headings: ${headingText}. Landmarks: ${landmarkText}.`
    : `Structure of ${fileName}. Headings: ${headingText}. Landmarks: ${landmarkText}.`;
}
