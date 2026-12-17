/**
 * Secret redaction for anything that may be logged, shown, or spoken.
 *
 * Pure TypeScript, no VS Code dependency — unit-tested with plain
 * node (see src/test/redact.test.ts). Used by gradium.ts (SDK error
 * messages), museExplain.ts (model answers) and extension.ts (the
 * output channel), so an API key echoed back by a server or an SDK
 * error can never reach a log file, a notification, or readback.
 */

/**
 * Replace every occurrence of each secret (and its URL-encoded and
 * "Bearer <secret>" forms) in `text` with "[redacted]". Secrets
 * shorter than 8 characters are ignored: redacting a 1-character
 * "key" would mangle ordinary text, and real keys are never that
 * short. Empty/undefined secrets are ignored.
 */
export function redactSecrets(
  text: string,
  secrets: readonly (string | undefined)[],
): string {
  let out = text;
  for (const secret of secrets) {
    const key = secret?.trim();
    if (!key || key.length < 8) {
      continue;
    }
    out = out.replaceAll(key, () => '[redacted]');
    const encoded = encodeURIComponent(key);
    if (encoded !== key) {
      out = out.replaceAll(encoded, () => '[redacted]');
    }
  }
  // A Bearer token we were not handed explicitly (an SDK error
  // quoting its own Authorization header) is still a secret.
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer [redacted]');
  return out;
}

/** Redact secrets from an unknown error's message, for log/show/speak. */
export function redactErrorMessage(
  err: unknown,
  secrets: readonly (string | undefined)[] = [],
): string {
  const message = err instanceof Error ? err.message : String(err);
  return redactSecrets(message, secrets);
}
