/**
 * Ansible playbook reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason gitlabCiPhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all, because "what does this playbook do" and "what
 * roles does this use" would otherwise be swallowed by it.
 *
 * Exact phrases only, and every one names ansible, the
 * playbook, its tasks, or its roles, so neighbours keep their
 * intents: "list tasks" stays the tasks voice, "list gradle
 * tasks" stays Gradle, "explain this file" stays the file
 * summary, "what keys are here" stays JSON/YAML navigation,
 * the k8s and GitLab phrases match nothing here, and "explain
 * this playbook with ai" is left for the AI phrases. Negations
 * are refused outright. Hindi/Hinglish asks are answered in
 * Hindi, names staying as written.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this playbook',
  'explain the playbook',
  'explain playbook',
  'explain this ansible playbook',
  'explain the ansible playbook',
  'explain ansible playbook',
  'explain this ansible',
  'describe this playbook',
  'describe the playbook',
  'describe this ansible playbook',
  'read this playbook',
  'read the playbook',
  'what does this playbook do',
  'what does the playbook do',
  'what is in this playbook',
  'playbook summary',
  'ansible summary',
  'summarize this playbook',
  'summarise this playbook',
  'summarize the playbook',
  'summarise the playbook',
  'what plays are in this playbook',
  'how many plays are in this playbook',
  'how many plays does this playbook have',
]);

const TASKS_EN = new Set([
  'list ansible tasks',
  'list the ansible tasks',
  'list playbook tasks',
  'list the playbook tasks',
  'list tasks in this playbook',
  'list the tasks in this playbook',
  'what tasks are in this playbook',
  'which tasks are in this playbook',
  'what are the ansible tasks',
  'how many ansible tasks are there',
  'how many tasks are in this playbook',
  'how many tasks does this playbook have',
  'ansible tasks',
  'playbook tasks',
]);

const ROLES_EN = new Set([
  'what roles does this use',
  'which roles does this use',
  'what roles does this playbook use',
  'which roles does this playbook use',
  'what roles are in this playbook',
  'which roles are in this playbook',
  'list ansible roles',
  'list the ansible roles',
  'list playbook roles',
  'list roles in this playbook',
  'what ansible roles does this use',
  'how many roles does this playbook use',
  'ansible roles',
  'playbook roles',
]);

const EXPLAIN_HI = new Set([
  'playbook samjhao',
  'yeh playbook samjhao',
  'ye playbook samjhao',
  'is playbook ko samjhao',
  'ansible playbook samjhao',
  'yeh ansible playbook samjhao',
  'playbook batao',
  'ansible samjhao',
  'playbook samjha do',
  'यह playbook समझाओ',
  'playbook समझाओ',
  'इस playbook को समझाओ',
  'यह ansible playbook समझाओ',
  'ansible playbook समझाओ',
  'प्लेबुक समझाओ',
  'यह प्लेबुक समझाओ',
]);

const TASKS_HI = new Set([
  'ansible tasks batao',
  'playbook ke tasks batao',
  'playbook tasks batao',
  'is playbook mein kaun se tasks hain',
  'is playbook mein kaunse tasks hain',
  'playbook mein kitne tasks hain',
  'ansible ke tasks batao',
  'ansible tasks बताओ',
  'playbook के tasks बताओ',
  'इस playbook में कौन से tasks हैं',
  'playbook में कितने tasks हैं',
]);

const ROLES_HI = new Set([
  'ansible roles batao',
  'playbook ke roles batao',
  'is playbook mein kaun se roles hain',
  'is playbook mein kaunse roles hain',
  'yeh playbook kaun se roles use karta hai',
  'ansible roles बताओ',
  'playbook के roles बताओ',
  'इस playbook में कौन से roles हैं',
  'यह playbook कौन से roles use करता है',
]);

/** Ansible, the playbook, or roles is named at all. */
const KEYWORD = /\bansible\b|\bplaybook\b|\broles?\b|प्लेबुक/;

export function parseAnsiblePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with ansible" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour ("do not list tasks", "do not explain
  // this file") falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:explain|describe|read|list|summarize|summarise)\b/.test(text) &&
      /\b(?:ansible|playbook|roles?)\b/.test(text)) ||
    /\b(?:ansible|playbook|roles?|tasks)(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    ((/ansible|playbook|roles?|प्लेबुक/.test(text)) &&
      /मत/.test(text) &&
      /समझाओ|बताओ/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainAnsiblePlaybook', language: 'en' };
  }
  if (TASKS_EN.has(text)) {
    return { type: 'listAnsibleTasks', language: 'en' };
  }
  if (ROLES_EN.has(text)) {
    return { type: 'listAnsibleRoles', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainAnsiblePlaybook', language: 'hi' };
  }
  if (TASKS_HI.has(text)) {
    return { type: 'listAnsibleTasks', language: 'hi' };
  }
  if (ROLES_HI.has(text)) {
    return { type: 'listAnsibleRoles', language: 'hi' };
  }
  return undefined;
}
