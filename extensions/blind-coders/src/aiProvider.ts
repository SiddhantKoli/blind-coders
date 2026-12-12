/**
 * Which AI brain answers: Gemini (free tier) or Muse.
 *
 * Selection is deliberately simple and predictable:
 *   - `blindCoders.aiProvider` = "off"    → no AI answers at all;
 *     the deterministic offline explanations still work.
 *   - "gemini" / "muse"                   → that provider, if its key
 *     is set; otherwise no AI (never silently switch brains).
 *   - "auto" (the default)                → Gemini when a Gemini key
 *     is set, else Muse when a Muse key is set, else no AI.
 *
 * Keys live in VS Code SecretStorage only. The Gemini key may also
 * come from the GEMINI_API_KEY environment variable (handy for
 * testing); a stored key wins over the environment. Keys are never
 * written to a file, a setting, or a log.
 */

import { AI_KEY_NEEDED, AI_OFF_MESSAGE } from './museExplain';
import type { AiProviderName, AiSettings } from './museExplain';

export const GEMINI_API_KEY_SECRET = 'blindCoders.geminiApiKey';
export const MUSE_API_KEY_SECRET = 'blindCoders.museApiKey';

/** The part of vscode.SecretStorage this module needs. */
export interface AiSecretsLike {
  get(name: string): PromiseLike<string | undefined>;
}

/** The part of vscode.WorkspaceConfiguration this module needs. */
export interface AiConfigLike {
  get<T>(key: string): T | undefined;
}

/** Why no AI settings could be resolved. */
export type AiProblem = 'none' | 'off' | 'unreadable';

export type AiResolution =
  | { settings: AiSettings }
  | { problem: AiProblem };

/**
 * Pick the provider for a setting value and the keys that exist.
 * Unknown setting values behave as "auto".
 */
export function selectAiProvider(
  setting: string | undefined,
  hasGeminiKey: boolean,
  hasMuseKey: boolean,
): AiProviderName | undefined {
  switch (setting?.trim().toLowerCase()) {
    case 'off':
      return undefined;
    case 'gemini':
      return hasGeminiKey ? 'gemini' : undefined;
    case 'muse':
      return hasMuseKey ? 'muse' : undefined;
    default:
      if (hasGeminiKey) {
        return 'gemini';
      }
      return hasMuseKey ? 'muse' : undefined;
  }
}

/** The spoken message for a resolution problem. */
export function aiUnavailableMessage(problem: AiProblem): string {
  switch (problem) {
    case 'off':
      return AI_OFF_MESSAGE;
    case 'unreadable':
      return 'Could not read the AI API key from secure storage.';
    default:
      return AI_KEY_NEEDED;
  }
}

/**
 * Read the keys and settings and resolve them into request settings
 * for the museExplain request functions, or say why there are none.
 * Callers keep their own fallback behaviour for each problem: speak
 * `aiUnavailableMessage(problem)`, or quietly use the offline path.
 */
export async function resolveAiSettings(
  secrets: AiSecretsLike | undefined,
  config: AiConfigLike,
  env: Record<string, string | undefined> = process.env,
): Promise<AiResolution> {
  const setting = config.get<string>('aiProvider');
  if (setting?.trim().toLowerCase() === 'off') {
    return { problem: 'off' };
  }

  let geminiKey: string | undefined;
  let museKey: string | undefined;
  try {
    geminiKey = (await secrets?.get(GEMINI_API_KEY_SECRET))?.trim() || undefined;
    museKey = (await secrets?.get(MUSE_API_KEY_SECRET))?.trim() || undefined;
  } catch {
    return { problem: 'unreadable' };
  }
  geminiKey ??= env.GEMINI_API_KEY?.trim() || undefined;

  const provider = selectAiProvider(setting, geminiKey !== undefined, museKey !== undefined);
  if (!provider) {
    return { problem: 'none' };
  }
  return {
    settings: provider === 'gemini'
      ? { provider, apiKey: geminiKey, model: config.get<string>('geminiModel') }
      : {
          provider,
          apiKey: museKey,
          model: config.get<string>('museModel'),
          baseUrl: config.get<string>('museBaseUrl'),
        },
  };
}
