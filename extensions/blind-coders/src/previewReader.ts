/**
  * Web preview reader — pure TypeScript, no VS Code dependency.
  *
  * Fetches a page (a local preview URL, or any URL the user speaks) with
  * plain Node http/https and parses the HTML it returns into an
  * accessibility summary — landmarks, headings, buttons, links, images
  * with and without alt text — that commands.ts reads aloud. There is no
  * headless browser and no live-browser interaction here: pages that only
  * render through JavaScript come back as (nearly) empty HTML, and the
  * summary says so. That is the shipped behaviour; JavaScript-rendered
  * pages need a real Windows PC + a live browser, which this VM cannot
  * provide.
  *
  * The parser is a small tag scanner, not a full DOM: it is enough for
  * the structure a spoken summary needs, and it keeps the extension free
  * of a heavy HTML dependency. It skips script/style content and comments,
  * decodes entities, and caps every spoken list so a huge page never
  * turns into a minute-long monologue.
  */

import * as http from 'node:http';
import * as https from 'node:https';

/** Why a page fetch failed — each kind gets its own spoken error. */
export type PreviewFetchErrorKind =
  | 'invalidUrl'
  | 'unreachable'
  | 'timeout'
  | 'httpError'
  | 'notHtml'
  | 'tooLarge'
  | 'tooManyRedirects';

export class PreviewFetchError extends Error {
  readonly kind: PreviewFetchErrorKind;
  /** HTTP status, when the server answered with one. */
  readonly status?: number;

  constructor(kind: PreviewFetchErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'PreviewFetchError';
    this.kind = kind;
    this.status = status;
  }
}

export interface FetchPageOptions {
  /** Per-request timeout in ms (default 10000). */
  timeoutMs?: number;
  /** Largest body accepted in bytes (default 2 MiB). */
  maxBytes?: number;
  /** Redirects followed before giving up (default 5). */
  maxRedirects?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;

/**
  * Fetch a URL and return its HTML body. Follows redirects, rejects
  * non-HTML responses, and turns every failure into a PreviewFetchError
  * so the caller can speak a useful error instead of a stack trace.
  */
export async function fetchPageHtml(
  url: string,
  options: FetchPageOptions = {},
): Promise<string> {
  // A timeout of 0 disables Node's socket timeout entirely, so
  // non-positive options fall back to the defaults.
  const timeoutMs =
    options.timeoutMs && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const maxBytes =
    options.maxBytes && options.maxBytes > 0
      ? options.maxBytes
      : DEFAULT_MAX_BYTES;
  const maxRedirects =
    options.maxRedirects !== undefined && options.maxRedirects >= 0
      ? Math.floor(options.maxRedirects)
      : DEFAULT_MAX_REDIRECTS;

  let current: URL;
  try {
    current = new URL(url);
  } catch {
    throw new PreviewFetchError(
      'invalidUrl',
      'That doesn\'t look like a web address.',
    );
  }
  if (current.protocol !== 'http:' && current.protocol !== 'https:') {
    throw new PreviewFetchError(
      'invalidUrl',
      `Only http and https addresses can be read, not ${current.protocol}`,
    );
  }

  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    const result = await fetchOnce(current, timeoutMs, maxBytes);
    if (result.redirect) {
      let next: URL;
      try {
        next = new URL(result.redirect, current);
      } catch {
        throw new PreviewFetchError(
          'invalidUrl',
          `The page redirected to an address I can't read: ${result.redirect}`,
        );
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        throw new PreviewFetchError(
          'invalidUrl',
          `The page redirected to an address I can't read: ${result.redirect}`,
        );
      }
      current = next;
      continue;
    }
    return result.body;
  }
  throw new PreviewFetchError(
    'tooManyRedirects',
    'The page redirected too many times.',
  );
}

/** URL with any embedded password stripped, safe to speak or log. */
function safeUrl(url: URL): string {
  const copy = new URL(url.toString());
  copy.username = '';
  copy.password = '';
  return copy.toString();
}

interface FetchOnceResult {
  body: string;
  redirect?: string;
}

function fetchOnce(
  url: URL,
  timeoutMs: number,
  maxBytes: number,
): Promise<FetchOnceResult> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const req = transport.get(
      url,
      { headers: { 'user-agent': 'BlindCoders-PreviewReader/1.0' } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          resolve({ body: '', redirect: res.headers.location });
          return;
        }
        if (status >= 300 && status < 400) {
          // Redirect status with no Location: nowhere to go.
          res.resume();
          reject(
            new PreviewFetchError(
              'httpError',
              `The page returned HTTP ${status} with no redirect address.`,
              status,
            ),
          );
          return;
        }
        if (status >= 400) {
          res.resume();
          reject(
            new PreviewFetchError(
              'httpError',
              `The page returned HTTP ${status}.`,
              status,
            ),
          );
          return;
        }
        const contentType = res.headers['content-type'] ?? '';
        if (
          contentType &&
          !/text\/html|application\/xhtml\+xml/i.test(contentType)
        ) {
          res.resume();
          reject(
            new PreviewFetchError(
              'notHtml',
              `That address didn't return a web page (it returned ${contentType}).`,
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let tooLarge = false;
        res.on('data', (chunk: Buffer) => {
          if (tooLarge) {
            return;
          }
          size += chunk.length;
          if (size > maxBytes) {
            tooLarge = true;
            req.destroy();
            reject(
              new PreviewFetchError(
                'tooLarge',
                'That page is too big to read aloud.',
              ),
            );
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (!tooLarge) {
            const charset =
              /charset=([^;\s]+)/i.exec(contentType)?.[1] ?? 'utf-8';
            let body: string;
            try {
              body = new TextDecoder(charset).decode(Buffer.concat(chunks));
            } catch {
              body = Buffer.concat(chunks).toString('utf8');
            }
            resolve({ body });
          }
        });
        res.on('error', (err) => {
          reject(
            new PreviewFetchError(
              'unreachable',
              `I couldn't read the page: ${err.message}`,
            ),
          );
        });
      },
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(
        new PreviewFetchError(
          'timeout',
          `The page at ${safeUrl(url)} took too long to load.`,
        ),
      );
    });
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') {
        reject(
          new PreviewFetchError(
            'unreachable',
            `I couldn't reach ${safeUrl(url)}. Check the address and that the server is running.`,
          ),
        );
        return;
      }
      reject(
        new PreviewFetchError(
          'unreachable',
          `I couldn't reach ${safeUrl(url)}: ${err.message}`,
        ),
      );
    });
  });
}

// ---------------------------------------------------------------------------
// HTML -> accessibility structure
// ---------------------------------------------------------------------------

export interface PageHeading {
  level: number;
  text: string;
}

export interface PageLink {
  text: string;
  href: string;
}

export interface PageImage {
  /** Alt text, when the image has one (empty string counts as present). */
  alt?: string;
  src?: string;
}

export interface PageSummary {
  url: string;
  title?: string;
  /** Landmark names in first-appearance order, de-duplicated. */
  landmarks: string[];
  headings: PageHeading[];
  /** Button labels, in page order. */
  buttons: string[];
  links: PageLink[];
  images: PageImage[];
}

/** Spoken lists stop here; the summary says how many more there are. */
const MAX_SPOKEN_ITEMS = 10;

/** Tag names whose content is never spoken (script/style are code). */
const SKIP_CONTENT = new Set(['script', 'style']);

/** Landmark element / role -> spoken landmark name. */
const LANDMARK_ROLES: Record<string, string> = {
  banner: 'header',
  navigation: 'navigation',
  main: 'main',
  complementary: 'complementary',
  contentinfo: 'footer',
  search: 'search',
  form: 'form',
  region: 'region',
};
const LANDMARK_ELEMENTS: Record<string, string> = {
  header: 'header',
  nav: 'navigation',
  main: 'main',
  aside: 'complementary',
  footer: 'footer',
};

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  // Single pass: `&amp;lt;` decodes to the text `&lt;`, not `<`.
  // Out-of-range numeric entities are left as-is instead of throwing.
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (whole, body: string) => {
      if (body.startsWith('#')) {
        const code =
          body[1] === 'x' || body[1] === 'X'
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
        return code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      // Own-key only: &constructor; is not an entity.
      const key = body.toLowerCase();
      return Object.prototype.hasOwnProperty.call(named, key)
        ? named[key]
        : whole;
    },
  );
}

function cleanText(raw: string): string {
  return decodeEntities(raw).replace(/\s+/g, ' ').trim();
}

/** Read one attribute value out of a tag's attribute string. */
function getAttr(attrs: string, name: string): string | undefined {
  // The (?:^|\s) boundary stops `data-href` matching a lookup for
  // `href` (and `data-aria-label` matching `aria-label`).
  const match = attrs.match(
    new RegExp(
      `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\\`]+))`,
      'i',
    ),
  );
  if (!match) {
    return undefined;
  }
  const value = match[1] ?? match[2] ?? match[3];
  return value === undefined ? undefined : decodeEntities(value);
}

/** True when the attribute is present at all (even valueless, like `alt`). */
function hasAttr(attrs: string, name: string): boolean {
  return new RegExp(`(?:^|\\s)${name}(?:\\s*=|\\s|\\/|$)`, 'i').test(attrs);
}

interface TextContext {
  kind: 'heading' | 'button' | 'link' | 'title';
  level?: number;
  href?: string;
  /** aria-label overrides inner text for buttons and links. */
  ariaLabel?: string;
  text: string;
}

/**
  * Parse HTML into its accessibility structure. Only the structure a
  * spoken summary needs is kept: title, landmarks, headings, buttons,
  * links, images (and whether each image has alt text).
  */
export function parsePageAccessibility(html: string, url: string): PageSummary {
  const summary: PageSummary = {
    url,
    landmarks: [],
    headings: [],
    buttons: [],
    links: [],
    images: [],
  };
  const addLandmark = (name: string): void => {
    if (!summary.landmarks.includes(name)) {
      summary.landmarks.push(name);
    }
  };

  // Comments and script/style blocks never contribute spoken text.
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ');

  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  const contexts: TextContext[] = [];
  let skipDepth = 0;
  let pos = 0;
  let match: RegExpExecArray | null;

  const feedText = (raw: string): void => {
    if (skipDepth > 0 || contexts.length === 0) {
      return;
    }
    const text = cleanText(raw);
    if (!text) {
      return;
    }
    // Text inside a heading link belongs to the heading too.
    for (const ctx of contexts) {
      ctx.text += (ctx.text ? ' ' : '') + text;
    }
  };

  const closeContext = (kind: TextContext['kind']): void => {
    for (let i = contexts.length - 1; i >= 0; i--) {
      if (contexts[i].kind === kind) {
        const ctx = contexts.splice(i, 1)[0];
        const text = (ctx.ariaLabel ?? ctx.text).replace(/\s+/g, ' ').trim();
        if (kind === 'heading' && text) {
          summary.headings.push({ level: ctx.level ?? 1, text });
        } else if (kind === 'button' && text) {
          summary.buttons.push(text);
        } else if (kind === 'link') {
          const label = text || ctx.href || '';
          if (ctx.href && label) {
            summary.links.push({ text: label, href: ctx.href });
          }
        } else if (kind === 'title' && text && !summary.title) {
          summary.title = text;
        }
        return;
      }
    }
  };

  while ((match = tagPattern.exec(stripped)) !== null) {
    feedText(stripped.slice(pos, match.index));
    pos = match.index + match[0].length;
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] ?? '';

    if (SKIP_CONTENT.has(tag)) {
      // Script/style were stripped above; a stray open tag still skips
      // until its close so no code leaks into spoken text. A
      // self-closing `<script/>` has no content to skip.
      if (!isClose && !attrs.trimEnd().endsWith('/')) {
        skipDepth += 1;
      } else if (isClose && skipDepth > 0) {
        skipDepth -= 1;
      }
      continue;
    }
    if (skipDepth > 0) {
      continue;
    }

    if (isClose) {
      if (/^h[1-6]$/.test(tag)) {
        closeContext('heading');
      } else if (tag === 'button') {
        closeContext('button');
      } else if (tag === 'a') {
        closeContext('link');
      } else if (tag === 'title') {
        closeContext('title');
      }
      continue;
    }

    // Landmarks: native elements first, then explicit roles.
    const role = getAttr(attrs, 'role');
    // Own-key only: role="constructor" / a <constructor> tag must not
    // resolve through Object.prototype to a spoken "function Object()…".
    const roleName = role
      ? Object.prototype.hasOwnProperty.call(LANDMARK_ROLES, role.toLowerCase())
        ? LANDMARK_ROLES[role.toLowerCase()]
        : undefined
      : undefined;
    if (roleName) {
      const name = roleName;
      addLandmark(
        name === 'region'
          ? labelledRegion(attrs) ?? 'region'
          : name,
      );
    } else if (Object.prototype.hasOwnProperty.call(LANDMARK_ELEMENTS, tag)) {
      addLandmark(LANDMARK_ELEMENTS[tag]);
    }

    if (/^h[1-6]$/.test(tag)) {
      contexts.push({ kind: 'heading', level: parseInt(tag[1], 10), text: '' });
    } else if (tag === 'title') {
      contexts.push({ kind: 'title', text: '' });
    } else if (tag === 'button') {
      contexts.push({
        kind: 'button',
        ariaLabel: getAttr(attrs, 'aria-label'),
        text: '',
      });
    } else if (tag === 'a') {
      const href = getAttr(attrs, 'href');
      if (href) {
        contexts.push({
          kind: 'link',
          href,
          ariaLabel: getAttr(attrs, 'aria-label'),
          text: '',
        });
      }
    } else if (tag === 'img') {
      summary.images.push({
        alt: hasAttr(attrs, 'alt') ? getAttr(attrs, 'alt') ?? '' : undefined,
        src: getAttr(attrs, 'src'),
      });
    } else if (tag === 'input') {
      const type = (getAttr(attrs, 'type') ?? 'text').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') {
        const label =
          getAttr(attrs, 'aria-label') ?? getAttr(attrs, 'value') ?? type;
        if (label) {
          summary.buttons.push(label);
        }
      } else if (type === 'image') {
        summary.images.push({
          alt: hasAttr(attrs, 'alt') ? getAttr(attrs, 'alt') ?? '' : undefined,
          src: getAttr(attrs, 'src'),
        });
      }
    }
  }
  feedText(stripped.slice(pos));
  // Unclosed tags at end of document still count.
  while (contexts.length > 0) {
    const ctx = contexts.shift()!;
    const text = (ctx.ariaLabel ?? ctx.text).replace(/\s+/g, ' ').trim();
    if (ctx.kind === 'heading' && text) {
      summary.headings.push({ level: ctx.level ?? 1, text });
    } else if (ctx.kind === 'button' && text) {
      summary.buttons.push(text);
    } else if (ctx.kind === 'link' && ctx.href && (text || ctx.href)) {
      summary.links.push({ text: text || ctx.href, href: ctx.href });
    } else if (ctx.kind === 'title' && text && !summary.title) {
      summary.title = text;
    }
  }
  return summary;
}

function labelledRegion(attrs: string): string | undefined {
  const label = getAttr(attrs, 'aria-label') ?? getAttr(attrs, 'aria-labelledby');
  return label ? `region: ${label}` : undefined;
}

// ---------------------------------------------------------------------------
// Spoken forms
// ---------------------------------------------------------------------------

function plural(n: number, singular: string, pluralForm?: string): string {
  return n === 1 ? `${n} ${singular}` : `${n} ${pluralForm ?? `${singular}s`}`;
}

/** The one-line spoken summary read right after a page loads. */
export function formatPageSummary(summary: PageSummary): string {
  const missingAlt = summary.images.filter((img) => img.alt === undefined).length;
  const parts = [
    plural(summary.headings.length, 'heading'),
    plural(summary.buttons.length, 'button'),
    plural(summary.links.length, 'link'),
    plural(summary.images.length, 'image'),
  ];
  if (missingAlt > 0) {
    parts.push(plural(missingAlt, 'image missing alt text', 'images missing alt text'));
  }
  let out = summary.title ? `Page: ${summary.title}. ` : '';
  out += `${parts.join(', ')}.`;
  if (summary.landmarks.length > 0) {
    out += ` Landmarks: ${summary.landmarks.join(', ')}.`;
  }
  const navigable = [
    summary.headings.length > 0 ? 'read the headings' : '',
    summary.buttons.length > 0 ? 'what buttons are there' : '',
    summary.links.length > 0 ? 'read the links' : '',
    missingAlt > 0 ? 'which images are missing alt text' : '',
  ].filter(Boolean);
  if (navigable.length > 0) {
    out += ` Say ${navigable.join(', or ')} to hear more.`;
  }
  if (
    summary.headings.length === 0 &&
    summary.buttons.length === 0 &&
    summary.links.length === 0 &&
    summary.images.length === 0
  ) {
    out +=
      ' The page has no headings, buttons, links or images I can read — it may render with JavaScript, which the preview reader cannot run.';
  }
  return out;
}

function numberedList(items: string[]): string {
  const shown = items.slice(0, MAX_SPOKEN_ITEMS);
  const listed = shown.map((item, i) => `${i + 1}. ${item}`).join(', ');
  const extra = items.length - shown.length;
  return extra > 0 ? `${listed}, and ${extra} more.` : `${listed}.`;
}

/** "Headings: 1. Welcome, 2. Getting started." */
export function formatHeadings(summary: PageSummary): string {
  if (summary.headings.length === 0) {
    return 'No headings on this page.';
  }
  return `Headings: ${numberedList(
    summary.headings.map((h) => `level ${h.level}: ${h.text}`),
  )}`;
}

/** "Buttons: 1. Save, 2. Cancel." */
export function formatButtons(summary: PageSummary): string {
  if (summary.buttons.length === 0) {
    return 'No buttons on this page.';
  }
  return `Buttons: ${numberedList(summary.buttons)}`;
}

/** "Links: 1. Home, 2. Docs." */
export function formatLinks(summary: PageSummary): string {
  if (summary.links.length === 0) {
    return 'No links on this page.';
  }
  return `Links: ${numberedList(summary.links.map((l) => l.text))}`;
}

/** "2 images missing alt text: logo.png, banner.jpg." */
export function formatMissingAlt(summary: PageSummary): string {
  const missing = summary.images.filter((img) => img.alt === undefined);
  if (missing.length === 0) {
    return summary.images.length === 0
      ? 'No images on this page.'
      : 'All images on this page have alt text.';
  }
  const names = missing.map((img, i) => {
    const src = img.src ?? '';
    const base = src.split(/[\\/]/).pop() ?? '';
    return base || `image ${i + 1}`;
  });
  return `${plural(missing.length, 'image missing alt text', 'images missing alt text')}: ${numberedList(names)}`;
}

// ---------------------------------------------------------------------------
// Last page read (navigation follows the summary)
// ---------------------------------------------------------------------------

let lastPage: PageSummary | undefined;

/** Remember the page just read, so "read the headings" knows what page. */
export function setLastPage(summary: PageSummary): void {
  lastPage = summary;
}

export function getLastPage(): PageSummary | undefined {
  return lastPage;
}

export function clearLastPage(): void {
  lastPage = undefined;
}
