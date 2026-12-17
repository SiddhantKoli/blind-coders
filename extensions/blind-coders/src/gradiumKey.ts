/**
 * Gradium API key storage — SecretStorage only.
 *
 * Pure TypeScript, no VS Code dependency, so it is unit-testable with
 * plain node (see src/test/gradiumKey.test.ts). gradium.ts wires this
 * to `context.secrets` and the workspace configuration.
 *
 * The key used to live in the plain `blindCoders.apiKey` user setting,
 * where it sat in settings.json in clear text and could be copied by
 * settings sync, backups or a screen share. It now lives in VS Code
 * SecretStorage (the OS keychain), like the Gemini, Muse and GitHub
 * secrets. Backward compatibility is a one-time migration: on
 * activation a legacy setting value is copied into SecretStorage and
 * the plain setting is cleared, so the clear-text copy does not
 * survive the upgrade. The `GRADIUM_API_KEY` environment variable
 * remains a fallback for testing; a stored key wins over it.
 *
 * Nothing in this module returns a key to a caller that could log it:
 * migration reports a status only, never the value. The one function
 * that hands the key out (`resolveGradiumKey`) exists for the SDK
 * client constructor in gradium.ts.
 */

/** SecretStorage key for the Gradium API key. Never logged or printed. */
export const GRADIUM_API_KEY_SECRET = 'blindCoders.gradiumApiKey';

/**
 * The deprecated plain setting the key used to live in. Read once per
 * activation for migration, then cleared. Kept declared in
 * package.json (deprecated) so VS Code warns anyone who still has it
 * in settings.json and so the value stays readable for migration.
 */
export const LEGACY_GRADIUM_API_KEY_SETTING = 'apiKey';

/** The part of vscode.SecretStorage this module needs. */
export interface GradiumSecretStoreLike {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}

/** What one migration attempt did. Carries no key material. */
export type GradiumKeyMigrationStatus =
  /** Legacy setting copied to SecretStorage and cleared. */
  | 'migrated'
  /** A stored key already existed; any legacy plain copy was cleared. */
  | 'already-stored'
  /** No stored key and no legacy setting: nothing to do. */
  | 'no-legacy-key'
  /** SecretStorage refused the copy; the legacy setting was kept so
   *  the next activation can retry (and voice keeps working meanwhile). */
  | 'store-failed'
  /** The key is safely stored but clearing the plain setting failed;
   *  the next activation retries the cleanup. */
  | 'clear-failed'
  /** SecretStorage could not be read; nothing was touched. */
  | 'unreadable'
  /** No SecretStorage available; nothing was touched. */
  | 'unavailable';

export interface GradiumKeyMigration {
  status: GradiumKeyMigrationStatus;
  /** True when SecretStorage now holds a key. */
  hasStoredKey: boolean;
}

export interface GradiumKeyMigrationDeps {
  secrets?: GradiumSecretStoreLike;
  /**
   * Read the legacy plain setting's user (global) value. Workspace
   * values must never be returned here: a workspace must not be able
   * to inject a key (the setting is application-scoped for this
   * reason, and the reader in gradium.ts inspects the global value).
   */
  readLegacySetting: () => string | undefined;
  /** Remove the legacy plain setting from user settings. */
  clearLegacySetting: () => Promise<void>;
}

/**
 * One-time migration of the legacy plain setting into SecretStorage.
 *
 * - Stored key present: it wins. A legacy plain copy left behind (an
 *   earlier clear failed, or the user pasted the key back into
 *   settings.json) is cleared without overwriting the stored key.
 * - No stored key, legacy present: copy, then clear. If the copy
 *   fails the plain setting is kept for a retry; if the clear fails
 *   the stored key still wins and cleanup retries next activation.
 * - The key value never appears in the result or in any error.
 */
export async function migrateLegacyGradiumKey(
  deps: GradiumKeyMigrationDeps,
): Promise<GradiumKeyMigration> {
  if (!deps.secrets) {
    return { status: 'unavailable', hasStoredKey: false };
  }
  let stored: string | undefined;
  try {
    stored = (await deps.secrets.get(GRADIUM_API_KEY_SECRET))?.trim() || undefined;
  } catch {
    return { status: 'unreadable', hasStoredKey: false };
  }
  const legacy = deps.readLegacySetting()?.trim() || undefined;

  if (stored) {
    if (legacy) {
      try {
        await deps.clearLegacySetting();
      } catch {
        return { status: 'clear-failed', hasStoredKey: true };
      }
    }
    return { status: 'already-stored', hasStoredKey: true };
  }
  if (!legacy) {
    return { status: 'no-legacy-key', hasStoredKey: false };
  }
  try {
    await deps.secrets.store(GRADIUM_API_KEY_SECRET, legacy);
  } catch {
    return { status: 'store-failed', hasStoredKey: false };
  }
  try {
    await deps.clearLegacySetting();
  } catch {
    return { status: 'clear-failed', hasStoredKey: true };
  }
  return { status: 'migrated', hasStoredKey: true };
}

/** Pick the effective key: SecretStorage wins over the environment. */
export function pickGradiumKey(
  storedKey: string | undefined,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const stored = storedKey?.trim();
  if (stored) {
    return stored;
  }
  const fromEnv = env.GRADIUM_API_KEY?.trim();
  return fromEnv ? fromEnv : undefined;
}

/**
 * Resolve the effective key for the SDK client. Returns undefined
 * when no key exists anywhere or SecretStorage cannot be read; the
 * caller turns that into the spoken "no key" message. Never log the
 * result.
 */
export async function resolveGradiumKey(
  secrets: GradiumSecretStoreLike | undefined,
  env: Record<string, string | undefined> = process.env,
): Promise<string | undefined> {
  let stored: string | undefined;
  try {
    stored = await secrets?.get(GRADIUM_API_KEY_SECRET);
  } catch {
    stored = undefined;
  }
  return pickGradiumKey(stored, env);
}

/** Store a Gradium key in SecretStorage. Returns false on failure. */
export async function storeGradiumKey(
  secrets: GradiumSecretStoreLike,
  key: string,
): Promise<boolean> {
  const trimmed = key.trim();
  if (!trimmed) {
    return false;
  }
  try {
    await secrets.store(GRADIUM_API_KEY_SECRET, trimmed);
    return true;
  } catch {
    return false;
  }
}

/** Delete the stored Gradium key. Returns false on failure. */
export async function clearGradiumKey(
  secrets: GradiumSecretStoreLike,
): Promise<boolean> {
  try {
    await secrets.delete(GRADIUM_API_KEY_SECRET);
    return true;
  } catch {
    return false;
  }
}
