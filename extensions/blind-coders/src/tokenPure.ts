/**
 * Token and hash identifier — pure TypeScript, no VS Code
 * dependency, no network, no storage.
 *
 * "What is this token?" answers what a selected (or cursor) string
 * IS, never what it says in full. The token itself is never spoken
 * back, never logged and never stored; this module only returns a
 * spoken description built from safe parts:
 *
 *  - JWT: header and payload are decoded locally. The algorithm,
 *    type, issuer, subject and audience (the standard claims) are
 *    spoken when they do not look like secrets themselves, with
 *    issued / not-before / expiry times and whether it has expired.
 *    Every other claim is named only — its value is never spoken,
 *    because a claim called "password" or "api_key" must not leak
 *    through a description. The signature is NOT verified (there
 *    is no key here) and the answer says so every time.
 *  - UUID: version and variant, plus the embedded time for the
 *    time-based versions.
 *  - Hex: length-based guesses only (32 could be MD5, 40 could be
 *    SHA-1 or a git commit, 64 could be SHA-256, 128 could be
 *    SHA-512) — always "could be", never certain, because a length
 *    is not proof.
 *  - Base64 / base64url: decoded locally; a preview is spoken only
 *    when the decoded text is printable AND does not look like a
 *    secret, capped short. Otherwise only lengths are spoken.
 *  - URL: scheme, host, port and path spoken (a path segment that
 *    looks like a token is redacted), query parameter NAMES only,
 *    and any embedded username/password is reported as present and
 *    redacted, never spoken.
 *  - Known key shapes (GitHub, AWS, Google, Slack, sk- style) are
 *    named by shape only.
 *
 * Asked in Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'); type names (JWT, UUID, SHA-256) stay as they
 * are actually spoken.
 */

export type TokenLanguage = 'en' | 'hi';

export type TokenKind =
  | 'jwt'
  | 'jwt-like'
  | 'uuid'
  | 'hex'
  | 'base64'
  | 'url'
  | 'known-key'
  | 'private-key'
  | 'unknown'
  | 'empty';

export interface TokenIdentification {
  kind: TokenKind;
  /** Spoken description. Never contains the token in full. */
  spoken: string;
}

function pick(language: TokenLanguage, en: string, hi: string): string {
  return language === 'hi' ? hi : en;
}

/**
 * Does this value look like a secret itself, so even a "standard"
 * claim or a decoded preview must not speak it? Long unbroken
 * mixed-class runs, known credential shapes and secret keywords
 * all count. Ordinary ids, emails, URLs and short words do not.
 */
export function looksSecret(value: string): boolean {
  const v = value.trim();
  if (!v) {
    return false;
  }
  if (
    /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|bearer)\b/i.test(
      v,
    ) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(v) ||
    /\bgh[pousr]_[A-Za-z0-9]{20,}\b/.test(v) ||
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/.test(v) ||
    /\bAIza[0-9A-Za-z_-]{20,}\b/.test(v) ||
    /\bsk-[A-Za-z0-9_-]{16,}\b/.test(v) ||
    /\bAKIA[0-9A-Z]{16}\b/.test(v) ||
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/.test(v)
  ) {
    return true;
  }
  // A credential embedded in a URL: scheme://user:pass@host.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/\s@]*:[^/\s@]*@/i.test(v)) {
    return true;
  }
  // One long unbroken run mixing letters and digits reads as a
  // random token, not as words. A plain long word or a dotted
  // hostname does not trip this.
  for (const run of v.split(/\s+/)) {
    if (
      run.length >= 24 &&
      /[A-Za-z]/.test(run) &&
      /[0-9]/.test(run) &&
      !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(run)
    ) {
      return true;
    }
  }
  return false;
}

/** Cap a spoken value so one claim cannot become a lecture. */
function cap(value: string, max = 80): string {
  const v = value.trim();
  return v.length > max ? `${v.slice(0, max)}…` : v;
}

/**
 * Clean a selection (or a raw candidate) down to the token itself:
 * surrounding quotes/backticks, a "Bearer " prefix, an
 * "Authorization:" label, a NAME=value or "name": "value" wrapper
 * and trailing sentence punctuation are stripped. Returns
 * undefined when the text is clearly several words with no single
 * token in it, so the handler can ask for a tighter selection
 * instead of guessing which word was meant.
 */
export function cleanTokenCandidate(raw: string): string | undefined {
  let text = raw.trim();
  if (!text) {
    return undefined;
  }
  // "Authorization: Bearer <token>" / "Bearer <token>".
  text = text.replace(/^authorization\s*:\s*/i, '');
  text = text.replace(/^bearer\s+/i, '');
  // A private-key header is identified as itself, spaces and all.
  if (/^-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) {
    return text.split(/\r?\n/)[0].trim();
  }
  // "name": "value" or name: value (one pair, value has no spaces).
  const pair =
    /^[A-Za-z_][\w.-]*\s*=\s*(.+)$/.exec(text) ??
    /^(?:["'][A-Za-z_][\w.-]*["']|token|api[_-]?key|secret|password|key|value|authorization)\s*:\s*(.+)$/i.exec(
      text,
    );
  if (pair && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const value = pair[1].trim();
    const bareValue = value.replace(/^["'`]|["'`]$/g, '');
    if (
      bareValue.length >= 4 &&
      /[A-Za-z0-9]/.test(bareValue) &&
      !bareValue.includes('&') &&
      !/\s/.test(bareValue)
    ) {
      text = value;
    }
  }
  text = text.replace(/^["'`]+|["'`]+$/g, '').trim();
  text = text.replace(/^bearer\s+/i, '');
  // Trailing sentence punctuation is not part of a token; a final
  // "=" can be base64 padding, so it stays.
  text = text.replace(/[,;)\]}>]+$/, '').replace(/\.$/, (m, offset, whole) =>
    // Keep a final dot only inside a JWT-like a.b.c shape never ends
    // in a dot; a hostname-like value keeps its dots in the middle.
    whole.includes('://') ? m : '',
  );
  if (!text || /\s/.test(text)) {
    return undefined;
  }
  return text;
}

/** Characters a token on a code line can be made of. */
const TOKEN_CHAR = /[^\s"'`<>()[\]{}|,;]/;

export interface CursorToken {
  token: string;
  /** True when the cursor was not on it and the nearest was taken. */
  nearest: boolean;
}

/**
 * The token at (or nearest to) an offset on one line. The cursor
 * token is the maximal run of token characters around the offset;
 * a NAME=value run resolves to the value. When the cursor sits on
 * whitespace or punctuation, the nearest token-looking run on the
 * line is taken and flagged, so the answer can say it did that —
 * the same contract as the number and colour readers.
 */
export function tokenNearOffset(
  line: string,
  offset: number,
): CursorToken | undefined {
  const at = Math.max(0, Math.min(offset, line.length));
  const runs: Array<{ start: number; end: number; text: string }> = [];
  let i = 0;
  while (i < line.length) {
    if (TOKEN_CHAR.test(line[i])) {
      const start = i;
      while (i < line.length && TOKEN_CHAR.test(line[i])) {
        i++;
      }
      runs.push({ start, end: i, text: line.slice(start, i) });
    } else {
      i++;
    }
  }
  const usable = runs
    .map((run) => ({ ...run, cleaned: cleanTokenCandidate(run.text) }))
    .filter(
      (run): run is typeof run & { cleaned: string } =>
        run.cleaned !== undefined && run.cleaned.length >= 4,
    );
  if (usable.length === 0) {
    return undefined;
  }
  const isTokenish = (value: string): boolean =>
    value.length >= 12 || /[0-9]/.test(value) || /[./_~+-]/.test(value);
  const containing = usable.find(
    (run) => at >= run.start && at <= run.end,
  );
  if (containing && isTokenish(containing.cleaned)) {
    return { token: containing.cleaned, nearest: false };
  }
  // Otherwise the nearest run that actually looks like a token
  // (long, or with a digit/dot/slash): cursor on "const" in
  // `const t = "<uuid>"` means the uuid, not the keyword. With no
  // token-looking run at all there is nothing to identify: a
  // plain short word can still be selected explicitly.
  const tokenish = usable.filter((run) => isTokenish(run.cleaned));
  if (tokenish.length === 0) {
    return undefined;
  }
  const nearest = tokenish.reduce((best, run) => {
    const distance = Math.min(
      Math.abs(at - run.start),
      Math.abs(at - run.end),
    );
    const bestDistance = Math.min(
      Math.abs(at - best.start),
      Math.abs(at - best.end),
    );
    return distance < bestDistance ? run : best;
  });
  return { token: nearest.cleaned, nearest: true };
}

// ---------------------------------------------------------------------------
// Base64 (hand-rolled: pure, no Buffer, and strict about validity)
// ---------------------------------------------------------------------------

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64Value(ch: string): number {
  if (ch === '-') {
    return 62;
  }
  if (ch === '_') {
    return 63;
  }
  return B64_ALPHABET.indexOf(ch);
}

export interface Base64Decoded {
  bytes: number[];
  urlSafe: boolean;
  padded: boolean;
}

/**
 * Strict base64/base64url decode. Returns undefined for anything
 * that is not well-formed: wrong charset, padding in the middle,
 * more than two pad characters, or a length that cannot encode
 * whole bytes (length % 4 === 1). Missing padding is accepted
 * (JWT style), and the canonical re-encoding must match, so a
 * string whose final character carries non-zero spare bits is
 * refused rather than silently decoded to something else.
 */
export function decodeBase64(text: string): Base64Decoded | undefined {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(text) || text.length < 4) {
    return undefined;
  }
  const padded = text.includes('=');
  const body = text.replace(/=+$/, '');
  if (body.length % 4 === 1) {
    return undefined;
  }
  if (padded && text.length % 4 !== 0) {
    return undefined;
  }
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of body) {
    const value = b64Value(ch);
    if (value < 0) {
      return undefined;
    }
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  // Canonical check: re-encode and compare (padding aside).
  let encoded = '';
  for (let j = 0; j < bytes.length; j += 3) {
    const chunk = bytes.slice(j, j + 3);
    const n =
      (chunk[0] << 16) | ((chunk[1] ?? 0) << 8) | (chunk[2] ?? 0);
    encoded += B64_ALPHABET[(n >> 18) & 63];
    encoded += B64_ALPHABET[(n >> 12) & 63];
    if (chunk.length > 1) {
      encoded += B64_ALPHABET[(n >> 6) & 63];
    }
    if (chunk.length > 2) {
      encoded += B64_ALPHABET[n & 63];
    }
  }
  const normalised = body.replace(/-/g, '+').replace(/_/g, '/');
  if (encoded !== normalised) {
    return undefined;
  }
  return { bytes, urlSafe: /[-_]/.test(body), padded };
}

/** Bytes as UTF-8 text, or undefined when not valid/printable. */
function printableText(bytes: number[]): string | undefined {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      new Uint8Array(bytes),
    );
  } catch {
    return undefined;
  }
  // Printable means no control characters except tab/newline, and
  // not mostly replacement-ish noise.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return undefined;
  }
  return text;
}

// ---------------------------------------------------------------------------
// Spoken time helpers
// ---------------------------------------------------------------------------

function spokenUtc(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function spokenSpan(ms: number, language: TokenLanguage): string {
  const abs = Math.abs(ms);
  const minutes = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  if (days >= 2) {
    return pick(language, `${days} days`, `${days} din`);
  }
  if (hours >= 2) {
    return pick(language, `${hours} hours`, `${hours} ghante`);
  }
  if (minutes >= 2) {
    return pick(language, `${minutes} minutes`, `${minutes} minute`);
  }
  return pick(language, 'under a minute', 'ek minute se kam');
}

/** A JWT NumericDate (seconds) as spoken text, when it is sane. */
function claimTime(
  value: unknown,
): { ms: number } | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  const ms = value * 1000;
  // 1970..2100: outside that it is not a date anyone meant.
  if (ms < 0 || ms > Date.UTC(2100, 0, 1)) {
    return undefined;
  }
  return { ms };
}

// ---------------------------------------------------------------------------
// JWT
// ---------------------------------------------------------------------------

const STANDARD_CLAIMS = new Set([
  'sub',
  'iss',
  'aud',
  'exp',
  'iat',
  'nbf',
  'typ',
]);

function claimNames(claims: Record<string, unknown>): string[] {
  return Object.keys(claims)
    .filter((name) => !STANDARD_CLAIMS.has(name))
    .map((name) =>
      /^[\w.:/-]{1,40}$/.test(name) ? name : '(unusual claim name)',
    );
}

/** Speak a standard claim value only when it is safe to. */
function safeClaimValue(
  value: unknown,
  language: TokenLanguage,
): string | undefined {
  if (typeof value === 'string') {
    if (!value) {
      return undefined;
    }
    if (looksSecret(value)) {
      return pick(
        language,
        'present, value not spoken because it looks like a secret',
        'hai, lekin value nahi sunayi kyunki woh secret jaisi lagti hai',
      );
    }
    return cap(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value)) {
    const strings = value.filter(
      (entry): entry is string => typeof entry === 'string',
    );
    if (strings.length === 0) {
      return undefined;
    }
    const safe = strings
      .slice(0, 3)
      .map((entry) =>
        looksSecret(entry)
          ? pick(language, '(not spoken)', '(nahi sunaya)')
          : cap(entry, 60),
      );
    const extra =
      strings.length > 3
        ? pick(
            language,
            ` and ${strings.length - 3} more`,
            ` aur ${strings.length - 3} aur`,
          )
        : '';
    return safe.join(', ') + extra;
  }
  return undefined;
}

function identifyJwt(
  token: string,
  language: TokenLanguage,
  nowMs: number,
): TokenIdentification | undefined {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    return undefined;
  }
  const headerBytes = decodeBase64(parts[0]);
  const payloadBytes = decodeBase64(parts[1]);
  const headerText = headerBytes && printableText(headerBytes.bytes);
  const payloadText = payloadBytes && printableText(payloadBytes.bytes);
  let header: Record<string, unknown> | undefined;
  let payload: Record<string, unknown> | undefined;
  try {
    if (headerText) {
      const parsed = JSON.parse(headerText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        header = parsed as Record<string, unknown>;
      }
    }
    if (payloadText) {
      const parsed = JSON.parse(payloadText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    }
  } catch {
    header = undefined;
    payload = undefined;
  }
  if (!header || !payload || typeof header.alg !== 'string') {
    // Three dot-separated base64-ish parts that do not decode to a
    // JWT header/payload: say exactly that, lengths only.
    if (parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
      return {
        kind: 'jwt-like',
        spoken: pick(
          language,
          `This has three dot-separated parts (${parts.map((p) => p.length).join(', ')} characters), like a JWT, but the first two parts do not decode to JSON with an alg, so I cannot read it as one. The token itself is not spoken.`,
          `Ismein teen dot se jude hisse hain (${parts.map((p) => p.length).join(', ')} characters), JWT jaisa, lekin pehle do hisse alg wale JSON mein decode nahi hote, isliye main ise JWT nahi padh sakta. Token khud nahi sunaya gaya.`,
        ),
      };
    }
    return undefined;
  }

  const alg = String(header.alg);
  const typ =
    typeof header.typ === 'string'
      ? header.typ
      : typeof payload.typ === 'string'
        ? payload.typ
        : undefined;
  const lines: string[] = [];
  lines.push(
    pick(
      language,
      `This is a JWT${typ ? ` (type ${cap(typ, 30)})` : ''}, signed with algorithm ${cap(alg, 30)}${alg.toLowerCase() === 'none' ? ' — alg none means it is unsigned, treat it with suspicion' : ''}.`,
      `Yeh ek JWT hai${typ ? ` (type ${cap(typ, 30)})` : ''}, algorithm ${cap(alg, 30)} se signed${alg.toLowerCase() === 'none' ? ' — alg none ka matlab hai yeh unsigned hai, ispar bharosa mat karo' : ''}.`,
    ),
  );
  const otherHeader = Object.keys(header).filter(
    (name) => name !== 'alg' && name !== 'typ',
  );
  if (otherHeader.length > 0) {
    const names = otherHeader
      .slice(0, 6)
      .map((name) => (/^[\w.:/-]{1,40}$/.test(name) ? name : '(unusual name)'))
      .join(', ');
    lines.push(
      pick(
        language,
        `Header also has: ${names} (names only).`,
        `Header mein yeh bhi hai: ${names} (sirf naam).`,
      ),
    );
  }
  const issuer = safeClaimValue(payload.iss, language);
  const subject = safeClaimValue(payload.sub, language);
  const audience = safeClaimValue(payload.aud, language);
  lines.push(
    pick(
      language,
      `Issuer ${issuer ? `is ${issuer}` : 'is not present'}. Subject ${subject ? `is ${subject}` : 'is not present'}.${audience ? ` Audience is ${audience}.` : ''}`,
      `Issuer ${issuer ? `${issuer} hai` : 'nahi hai'}. Subject ${subject ? `${subject} hai` : 'nahi hai'}.${audience ? ` Audience ${audience} hai.` : ''}`,
    ),
  );
  const issued = claimTime(payload.iat);
  const notBefore = claimTime(payload.nbf);
  const expiry = claimTime(payload.exp);
  if (issued) {
    lines.push(
      pick(
        language,
        `Issued ${spokenUtc(issued.ms)}.`,
        `Jaari hua ${spokenUtc(issued.ms)} ko.`,
      ),
    );
  }
  if (notBefore && notBefore.ms > nowMs) {
    lines.push(
      pick(
        language,
        `Not valid before ${spokenUtc(notBefore.ms)} — that is still in the future.`,
        `${spokenUtc(notBefore.ms)} se pehle valid nahi hai — woh samay abhi aaya nahi.`,
      ),
    );
  }
  if (expiry) {
    if (expiry.ms <= nowMs) {
      lines.push(
        pick(
          language,
          `It expired ${spokenUtc(expiry.ms)}, about ${spokenSpan(nowMs - expiry.ms, language)} ago.`,
          `Yeh ${spokenUtc(expiry.ms)} ko expire ho gaya, lagbhag ${spokenSpan(nowMs - expiry.ms, language)} pehle.`,
        ),
      );
    } else {
      lines.push(
        pick(
          language,
          `It expires ${spokenUtc(expiry.ms)}, in about ${spokenSpan(expiry.ms - nowMs, language)} — not expired yet.`,
          `Yeh ${spokenUtc(expiry.ms)} ko expire hoga, lagbhag ${spokenSpan(expiry.ms - nowMs, language)} mein — abhi expire nahi hua.`,
        ),
      );
    }
  } else if (payload.exp !== undefined) {
    lines.push(
      pick(
        language,
        'It has an expiry claim, but not as a readable date.',
        'Ismein expiry claim hai, lekin padhne layak date ke roop mein nahi.',
      ),
    );
  } else {
    lines.push(
      pick(
        language,
        'It has no expiry claim.',
        'Ismein koi expiry claim nahi hai.',
      ),
    );
  }
  const others = claimNames(payload);
  if (others.length > 0) {
    const shown = others.slice(0, 12).join(', ');
    const extra =
      others.length > 12
        ? pick(
            language,
            ` and ${others.length - 12} more`,
            ` aur ${others.length - 12} aur`,
          )
        : '';
    lines.push(
      pick(
        language,
        `Other claims (names only, values never spoken): ${shown}${extra}.`,
        `Baaki claims (sirf naam, values kabhi nahi sunayi jaati): ${shown}${extra}.`,
      ),
    );
  }
  lines.push(
    pick(
      language,
      `Signature is ${parts[2].length} characters and is NOT verified — I decoded this locally without any key, so do not trust it on my word. The token itself is not spoken.`,
      `Signature ${parts[2].length} characters ka hai aur verify NAHI kiya gaya — maine ise bina kisi key ke locally decode kiya hai, isliye mere kehne par bharosa mat karo. Token khud nahi sunaya gaya.`,
    ),
  );
  return { kind: 'jwt', spoken: lines.join(' ') };
}

// ---------------------------------------------------------------------------
// UUID
// ---------------------------------------------------------------------------

const UUID_VERSION_EN: Record<string, string> = {
  '1': 'time-based',
  '2': 'DCE security',
  '3': 'name-based, MD5',
  '4': 'random',
  '5': 'name-based, SHA-1',
  '6': 'reordered time-based',
  '7': 'Unix-time-based',
  '8': 'custom',
};
const UUID_VERSION_HI: Record<string, string> = {
  '1': 'samay par aadharit',
  '2': 'DCE security',
  '3': 'naam par aadharit, MD5',
  '4': 'random',
  '5': 'naam par aadharit, SHA-1',
  '6': 'dobara kram mein rakha samay',
  '7': 'Unix-samay par aadharit',
  '8': 'custom',
};

function identifyUuid(
  token: string,
  language: TokenLanguage,
): TokenIdentification | undefined {
  const bare = token.replace(/^\{|\}$/g, '');
  const match =
    /^([0-9a-fA-F]{8})-([0-9a-fA-F]{4})-([0-9a-fA-F])([0-9a-fA-F]{3})-([0-9a-fA-F])([0-9a-fA-F]{3})-([0-9a-fA-F]{12})$/.exec(
      bare,
    );
  if (!match) {
    return undefined;
  }
  const version = match[3].toLowerCase();
  const variantDigit = match[5].toLowerCase();
  if (/^0+$/.test(bare.replace(/-/g, ''))) {
    return {
      kind: 'uuid',
      spoken: pick(
        language,
        'This is the nil UUID — all zeroes, the placeholder value.',
        'Yeh nil UUID hai — saare zero, placeholder value.',
      ),
    };
  }
  if (/^f+$/i.test(bare.replace(/-/g, ''))) {
    return {
      kind: 'uuid',
      spoken: pick(
        language,
        'This is the max UUID — all ones, the other placeholder value.',
        'Yeh max UUID hai — saare one, dusri placeholder value.',
      ),
    };
  }
  const variant = '89ab'.includes(variantDigit)
    ? pick(language, 'the standard RFC 4122 variant', 'standard RFC 4122 variant')
    : 'cd'.includes(variantDigit)
      ? pick(language, 'the Microsoft variant', 'Microsoft variant')
      : pick(
          language,
          'a reserved variant (not the standard one)',
          'reserved variant (standard wala nahi)',
        );
  const versionName =
    language === 'hi'
      ? UUID_VERSION_HI[version]
      : UUID_VERSION_EN[version];
  const lines = [
    pick(
      language,
      `This is a UUID, version ${version}${versionName ? ` (${versionName})` : ''}, with ${variant}. The UUID itself is not spoken.`,
      `Yeh ek UUID hai, version ${version}${versionName ? ` (${versionName})` : ''}, ${variant} ke saath. UUID khud nahi sunaya gaya.`,
    ),
  ];
  // Embedded time for v7 (48-bit Unix ms) and v1/v6 (Gregorian).
  const hex = bare.replace(/-/g, '');
  if (version === '7') {
    const ms = parseInt(hex.slice(0, 12), 16);
    if (ms > 0 && ms < Date.UTC(2100, 0, 1)) {
      lines.push(
        pick(
          language,
          `Its embedded time is ${spokenUtc(ms)}.`,
          `Ismein chhupa samay ${spokenUtc(ms)} hai.`,
        ),
      );
    }
  } else if (version === '1' || version === '6') {
    const ticks =
      version === '1'
        ? BigInt(`0x${hex.slice(13, 16)}${hex.slice(8, 12)}${hex.slice(0, 8)}`)
        : BigInt(`0x${hex.slice(0, 12)}${hex.slice(13, 16)}`);
    // 100-ns intervals since 1582-10-15.
    const ms = Number(ticks / 10000n) - 12219292800000;
    if (ms > 0 && ms < Date.UTC(2100, 0, 1)) {
      lines.push(
        pick(
          language,
          `Its embedded time is ${spokenUtc(ms)}.`,
          `Ismein chhupa samay ${spokenUtc(ms)} hai.`,
        ),
      );
    }
  }
  return { kind: 'uuid', spoken: lines.join(' ') };
}

// ---------------------------------------------------------------------------
// Hex hashes
// ---------------------------------------------------------------------------

const HEX_GUESSES: Record<number, { en: string; hi: string }> = {
  32: {
    en: 'an MD5 hash (or a UUID written without dashes)',
    hi: 'MD5 hash (ya bina dash likha UUID)',
  },
  40: {
    en: 'a SHA-1 hash or a full git commit hash',
    hi: 'SHA-1 hash ya poora git commit hash',
  },
  56: { en: 'a SHA-224 hash', hi: 'SHA-224 hash' },
  64: { en: 'a SHA-256 hash', hi: 'SHA-256 hash' },
  96: { en: 'a SHA-384 hash', hi: 'SHA-384 hash' },
  128: { en: 'a SHA-512 hash', hi: 'SHA-512 hash' },
};

function identifyHex(
  token: string,
  language: TokenLanguage,
): TokenIdentification | undefined {
  const prefixed = /^0[xX]([0-9a-fA-F]+)$/.exec(token);
  const hex = prefixed ? prefixed[1] : token;
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length < 7) {
    return undefined;
  }
  const allDigits = /^[0-9]+$/.test(hex);
  if (allDigits && hex.length <= 12 && !prefixed) {
    // A short run of digits is a number (or a timestamp), not a
    // hash guess — "what is this number/timestamp" owns those.
    return undefined;
  }
  const guess = HEX_GUESSES[hex.length];
  if (!prefixed && !guess && hex.length > 12) {
    // A long hex run of no standard hash length still deserves an
    // honest description rather than falling into base64.
    if (hex.length < 16) {
      return undefined;
    }
  }
  const bits = hex.length * 4;
  const lines: string[] = [];
  if (prefixed && hex.length === 40) {
    lines.push(
      pick(
        language,
        'This is a 0x-prefixed 40-character hex value — it could be an Ethereum-style address, or a SHA-1 / git hash written with a prefix. Length alone is not proof.',
        'Yeh 0x se shuru hone wala 40-character hex value hai — yeh Ethereum-style address ho sakta hai, ya prefix ke saath likha SHA-1 / git hash. Sirf lambai saboot nahi hai.',
      ),
    );
  } else if (guess) {
    lines.push(
      pick(
        language,
        `This is ${hex.length} hex characters (${bits} bits) — it could be ${guess.en}. That is a guess from length only, never certain: any ${hex.length}-character hex string looks the same.`,
        `Yeh ${hex.length} hex characters hai (${bits} bits) — yeh ${guess.hi} ho sakta hai. Yeh sirf lambai se lagaya andaaza hai, pakka kabhi nahi: har ${hex.length}-character hex string ek jaisi dikhti hai.`,
      ),
    );
  } else if (hex.length >= 7 && hex.length <= 12 && !prefixed) {
    lines.push(
      pick(
        language,
        `This is ${hex.length} hex characters — it could be a short git commit hash, or any short hex id. Length alone is not proof.`,
        `Yeh ${hex.length} hex characters hai — yeh chhota git commit hash ho sakta hai, ya koi bhi chhota hex id. Sirf lambai saboot nahi hai.`,
      ),
    );
  } else {
    lines.push(
      pick(
        language,
        `This is ${hex.length} hex characters (${bits} bits), which matches no standard hash length I know (MD5 is 32, SHA-1 and git are 40, SHA-256 is 64, SHA-512 is 128).`,
        `Yeh ${hex.length} hex characters hai (${bits} bits), jo kisi standard hash lambai se nahi milta (MD5 32, SHA-1 aur git 40, SHA-256 64, SHA-512 128 hota hai).`,
      ),
    );
  }
  if (allDigits) {
    lines.push(
      pick(
        language,
        'It is all digits, so it may just be a long number.',
        'Yeh saare ank hain, isliye yeh sirf ek lambi sankhya bhi ho sakti hai.',
      ),
    );
  }
  lines.push(
    pick(
      language,
      'The value itself is not spoken.',
      'Value khud nahi sunayi gayi.',
    ),
  );
  return { kind: 'hex', spoken: lines.join(' ') };
}

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

/** A path segment safe to speak, or a redaction marker. */
function safeSegment(segment: string, language: TokenLanguage): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  if (
    decoded.length >= 20 &&
    (/[0-9]/.test(decoded) || looksSecret(decoded))
  ) {
    return pick(
      language,
      `(redacted ${decoded.length}-character segment)`,
      `(${decoded.length}-character hissa chhupaya gaya)`,
    );
  }
  return cap(decoded, 60);
}

function identifyUrl(
  token: string,
  language: TokenLanguage,
): TokenIdentification | undefined {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(token)) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(token);
  } catch {
    return {
      kind: 'url',
      spoken: pick(
        language,
        'This looks like a URL (it has a scheme and //) but it does not parse as a valid one. It is not spoken back.',
        'Yeh URL jaisa lagta hai (scheme aur // hai) lekin sahi URL ke roop mein parse nahi hota. Yeh wapas nahi sunaya gaya.',
      ),
    };
  }
  const scheme = url.protocol.replace(/:$/, '');
  const lines: string[] = [];
  lines.push(
    pick(
      language,
      `This is a URL. Scheme ${scheme}, host ${url.hostname || '(none)'}${url.port ? `, port ${url.port}` : ''}.`,
      `Yeh ek URL hai. Scheme ${scheme}, host ${url.hostname || '(koi nahi)'}${url.port ? `, port ${url.port}` : ''}.`,
    ),
  );
  if (url.username || url.password) {
    lines.push(
      pick(
        language,
        'Warning: it has a username and password embedded in it — present, but never spoken. Treat the whole URL as a secret.',
        'Chetaavni: ismein username aur password chhupa hai — hai, lekin kabhi sunaya nahi jaayega. Poore URL ko secret samjho.',
      ),
    );
  }
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length > 0) {
    const spokenPath = segments
      .slice(0, 8)
      .map((segment) => safeSegment(segment, language))
      .join(' / ');
    const extra =
      segments.length > 8
        ? pick(
            language,
            ` and ${segments.length - 8} more segments`,
            ` aur ${segments.length - 8} hisse aur`,
          )
        : '';
    lines.push(
      pick(
        language,
        `Path: ${spokenPath}${extra}.`,
        `Path: ${spokenPath}${extra}.`,
      ),
    );
  } else {
    lines.push(pick(language, 'Path is the root.', 'Path root hai.'));
  }
  const params = [...url.searchParams.keys()];
  if (params.length > 0) {
    const names = params
      .slice(0, 10)
      .map((name) => (/^[\w.:/-]{1,40}$/.test(name) ? name : '(unusual name)'))
      .join(', ');
    const extra =
      params.length > 10
        ? pick(
            language,
            ` and ${params.length - 10} more`,
            ` aur ${params.length - 10} aur`,
          )
        : '';
    lines.push(
      pick(
        language,
        `Query parameters (names only, values never spoken): ${names}${extra}.`,
        `Query parameters (sirf naam, values kabhi nahi sunayi jaati): ${names}${extra}.`,
      ),
    );
  }
  if (url.hash) {
    lines.push(
      pick(
        language,
        `It also has a fragment, ${url.hash.length - 1} characters, not spoken.`,
        `Ismein ek fragment bhi hai, ${url.hash.length - 1} characters, nahi sunaya gaya.`,
      ),
    );
  }
  return { kind: 'url', spoken: lines.join(' ') };
}

// ---------------------------------------------------------------------------
// Known key shapes + base64 + unknown
// ---------------------------------------------------------------------------

const KNOWN_KEYS: Array<{ pattern: RegExp; en: string; hi: string }> = [
  {
    pattern: /^github_pat_/,
    en: 'a GitHub fine-grained personal access token',
    hi: 'GitHub fine-grained personal access token',
  },
  {
    pattern: /^gh[pousr]_/,
    en: 'a GitHub token (classic personal access / OAuth shape)',
    hi: 'GitHub token (classic personal access / OAuth shape)',
  },
  {
    pattern: /^AKIA[0-9A-Z]{16}$/,
    en: 'an AWS access key ID',
    hi: 'AWS access key ID',
  },
  {
    pattern: /^AIza[0-9A-Za-z_-]{20,}$/,
    en: 'a Google API key',
    hi: 'Google API key',
  },
  {
    pattern: /^xox[baprs]-/,
    en: 'a Slack token',
    hi: 'Slack token',
  },
  {
    pattern: /^sk-[A-Za-z0-9_-]{16,}$/,
    en: 'an sk- style API key (OpenAI-style shape)',
    hi: 'sk- style API key (OpenAI-style shape)',
  },
];

function identifyBase64(
  token: string,
  language: TokenLanguage,
): TokenIdentification | undefined {
  // Short plain words decode as base64 too; only claim it when the
  // shape is convincing: padded, URL-safe characters, + or /, or
  // long enough that "could be base64" is useful information.
  const convincing =
    token.includes('=') ||
    /[+/]/.test(token) ||
    (/[-_]/.test(token) && token.length >= 12) ||
    token.length >= 16;
  if (!convincing) {
    return undefined;
  }
  const decoded = decodeBase64(token);
  if (!decoded) {
    return undefined;
  }
  const flavour = decoded.urlSafe ? 'base64url' : 'base64';
  const text = printableText(decoded.bytes);
  const lines: string[] = [];
  if (text !== undefined && text.trim() && !looksSecret(text)) {
    const preview = cap(text.replace(/\s+/g, ' '), 60);
    lines.push(
      pick(
        language,
        `This could be ${flavour}: ${token.length} characters decoding to ${decoded.bytes.length} bytes of readable text. Preview: "${preview}"${text.length > 60 ? ' (truncated)' : ''}.`,
        `Yeh ${flavour} ho sakta hai: ${token.length} characters, jo ${decoded.bytes.length} bytes ke padhne layak text mein decode hota hai. Preview: "${preview}"${text.length > 60 ? ' (chhota kiya gaya)' : ''}.`,
      ),
    );
  } else if (text !== undefined && text.trim()) {
    lines.push(
      pick(
        language,
        `This could be ${flavour}: ${token.length} characters decoding to ${decoded.bytes.length} bytes. The decoded text looks like a secret, so no preview is spoken — lengths only.`,
        `Yeh ${flavour} ho sakta hai: ${token.length} characters, jo ${decoded.bytes.length} bytes mein decode hota hai. Decode kiya text secret jaisa lagta hai, isliye koi preview nahi sunaya gaya — sirf lambai.`,
      ),
    );
  } else {
    lines.push(
      pick(
        language,
        `This could be ${flavour}: ${token.length} characters decoding to ${decoded.bytes.length} bytes that are not readable text, so only the lengths are spoken.`,
        `Yeh ${flavour} ho sakta hai: ${token.length} characters, jo ${decoded.bytes.length} bytes mein decode hota hai jo padhne layak text nahi hai, isliye sirf lambai sunayi gayi.`,
      ),
    );
  }
  lines.push(
    pick(
      language,
      '"Could be" because many random strings are also valid base64.',
      '"Ho sakta hai" kyunki bahut si random strings bhi valid base64 hoti hain.',
    ),
  );
  return { kind: 'base64', spoken: lines.join(' ') };
}

function describeCharset(token: string, language: TokenLanguage): string {
  const parts: string[] = [];
  if (/[a-z]/.test(token)) {
    parts.push(pick(language, 'lowercase letters', 'chhote akshar'));
  }
  if (/[A-Z]/.test(token)) {
    parts.push(pick(language, 'uppercase letters', 'bade akshar'));
  }
  if (/[0-9]/.test(token)) {
    parts.push(pick(language, 'digits', 'ank'));
  }
  const symbols = [...new Set(token.replace(/[A-Za-z0-9]/g, ''))];
  if (symbols.length > 0) {
    parts.push(
      pick(
        language,
        `symbols ${symbols.slice(0, 8).join(' ')}`,
        `symbols ${symbols.slice(0, 8).join(' ')}`,
      ),
    );
  }
  return parts.join(', ');
}

/**
 * Identify one already-cleaned token. `nowMs` is injectable so
 * expiry answers are testable; it defaults to the real clock.
 * The returned spoken text never contains the token in full —
 * callers may speak it as-is.
 */
export function identifyToken(
  token: string,
  language: TokenLanguage = 'en',
  nowMs: number = Date.now(),
): TokenIdentification {
  const value = token.trim();
  if (!value) {
    return {
      kind: 'empty',
      spoken: pick(
        language,
        'There is no token here to identify. Select a token, or put the cursor on one, and ask again.',
        'Yahan pehchanne ke liye koi token nahi hai. Ek token select karo, ya cursor uspar rakho, aur dobara poochho.',
      ),
    };
  }
  if (/^-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(value)) {
    const label = value
      .replace(/^-----BEGIN /, '')
      .replace(/-----$/, '')
      .trim();
    return {
      kind: 'private-key',
      spoken: pick(
        language,
        `This is the start of a private key (${cap(label, 40)}). Never share it, commit it, or have it read aloud — I will not speak any of it.`,
        `Yeh ek private key ki shuruaat hai (${cap(label, 40)}). Ise kabhi share mat karo, commit mat karo, aur zor se mat padhwao — main iska kuch bhi nahi sunaunga.`,
      ),
    };
  }
  for (const known of KNOWN_KEYS) {
    if (known.pattern.test(value)) {
      return {
        kind: 'known-key',
        spoken: pick(
          language,
          `This looks like ${known.en}: ${value.length} characters. Treat it as a secret — it is not spoken back.`,
          `Yeh ${known.hi} jaisa lagta hai: ${value.length} characters. Ise secret samjho — yeh wapas nahi sunaya gaya.`,
        ),
      };
    }
  }
  return (
    identifyUrl(value, language) ??
    identifyJwt(value, language, nowMs) ??
    identifyUuid(value, language) ??
    identifyHex(value, language) ??
    identifyBase64(value, language) ?? {
      kind: 'unknown',
      spoken: pick(
        language,
        `I do not recognise this as a JWT, UUID, hash, base64 or URL. It is ${value.length} characters: ${describeCharset(value, language)}. It is not spoken back in full.`,
        `Main ise JWT, UUID, hash, base64 ya URL ke roop mein nahi pehchanta. Yeh ${value.length} characters hai: ${describeCharset(value, language)}. Yeh poora wapas nahi sunaya gaya.`,
      ),
    }
  );
}

export function formatTokenNoEditor(language: TokenLanguage): string {
  return pick(
    language,
    'No editor is open, so there is no token to identify. Open a file, select a token or put the cursor on one, and ask again.',
    'Koi editor khula nahi hai, isliye pehchanne ke liye koi token nahi hai. Ek file kholo, token select karo ya cursor uspar rakho, aur dobara poochho.',
  );
}

export function formatTokenNoCandidate(language: TokenLanguage): string {
  return pick(
    language,
    'I could not find a token at the cursor or on this line. Select the token, or put the cursor inside it, and ask "what is this token" again.',
    'Mujhe cursor par ya is line par koi token nahi mila. Token select karo, ya cursor uske andar rakho, aur dobara "yeh token kya hai" poochho.',
  );
}

export function formatTokenSelectionUnclear(
  language: TokenLanguage,
): string {
  return pick(
    language,
    'The selection has several words, so I do not know which one you mean. Select just the token itself and ask again — I never speak a token back in full.',
    'Selection mein kai shabd hain, isliye mujhe nahi pata tum kiski baat kar rahe ho. Sirf token ko select karo aur dobara poochho — main token ko kabhi poora wapas nahi sunata.',
  );
}

export function formatTokenNearestPrefix(language: TokenLanguage): string {
  return pick(
    language,
    'Nearest token on this line: ',
    'Is line par sabse paas wala token: ',
  );
}
