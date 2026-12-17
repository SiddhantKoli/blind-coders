/**
 * Git and voice-GitHub phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { isPlaceholderArg, parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseGitPhrase(text: string): Intent | undefined {
  // --- Git ---------------------------------------------------------------
  // Detailed, read-only git detail. These exact phrases come before
  // the generic status/commit/checkout patterns below so "detailed
  // git status" can never be read as a commit message or a branch.
  if (
    text === 'detailed git status' ||
    text === 'git status in detail' ||
    text === 'full git status' ||
    text === 'git status details' ||
    text === 'detailed status' ||
    text === 'what changed in detail'
  ) {
    return { type: 'gitStatusDetailed' };
  }
  if (
    text === 'diff summary' ||
    text === 'summarize the diff' ||
    text === 'summarise the diff' ||
    text === 'summarize changes' ||
    text === 'summarise changes' ||
    text === 'how many lines changed' ||
    text === 'lines changed per file' ||
    text === 'diff summary per file'
  ) {
    return { type: 'gitDiffSummary' };
  }
  if (
    text === 'list branches' ||
    text === 'show branches' ||
    text === 'what branches are there' ||
    text === 'which branches are there' ||
    text === 'list all branches' ||
    text === 'show all branches' ||
    text === 'branch list'
  ) {
    return { type: 'gitListBranches' };
  }
  if (
    text === 'list stashes' ||
    text === 'show stashes' ||
    text === 'stash list' ||
    text === 'show stash' ||
    text === 'list stash' ||
    text === 'what is stashed' ||
    text === "what's stashed"
  ) {
    return { type: 'gitStashList' };
  }
  // "last commits" / "last 3 commits" / "show the last five commits".
  // The count goes through parseNumber (digits, English and Hindi
  // number words); the handler clamps it to a speakable range.
  const lastCommitsMatch = text.match(
    /^(?:show |read |list )?(?:the )?(?:last|recent)(?: (.+?))? commits?$/,
  );
  if (lastCommitsMatch) {
    const countText = lastCommitsMatch[1]?.trim();
    if (!countText) {
      return { type: 'gitLastCommits' };
    }
    const count = parseNumber(countText);
    if (count !== undefined && count >= 1) {
      return { type: 'gitLastCommits', count };
    }
  }
  if (
    text === 'commit history' ||
    text === 'show commit history' ||
    text === 'recent commit history'
  ) {
    return { type: 'gitLastCommits' };
  }
  if (
    text === 'git status' ||
    text === 'what changed' ||
    text === 'what has changed' ||
    text === 'show changes' ||
    text === 'show git status' ||
    text === 'what has changed in git'
  ) {
    return { type: 'gitStatus' };
  }
  if (
    text === 'what branch am i on' ||
    text === 'which branch am i on' ||
    text === 'what branch' ||
    text === 'which branch' ||
    text === 'current branch' ||
    text === 'show branch' ||
    text === 'show current branch' ||
    text === 'what is the current branch'
  ) {
    return { type: 'gitBranch' };
  }
  if (
    text === 'push' ||
    text === 'push changes' ||
    text === 'git push' ||
    text === 'push to remote'
  ) {
    return { type: 'gitPush' };
  }
  const commitMatch = text.match(
    /^commit(?: this)?(?: with message| message| with)? (.+)$/,
  );
  if (commitMatch) {
    const message = commitMatch[1].replace(/^["']|["']$/g, '').trim();
    if (message && !isPlaceholderArg(message)) {
      return { type: 'gitCommit', message };
    }
  }
  const checkoutMatch = text.match(
    /^(?:switch to|switch|checkout)(?: branch)? (.+)$/,
  );
  if (checkoutMatch) {
    const branch = checkoutMatch[1]
      .replace(/^["']|["']$/g, '')
      .replace(/\s+branch$/, '')
      .trim();
    if (branch && !isPlaceholderArg(branch)) {
      return { type: 'gitCheckout', branch };
    }
  }

  // --- Voice GitHub: pull requests --------------------------------------
  // "create a pull request" drafts from the branch's commits and asks
  // for confirmation before anything is created on GitHub. "review the
  // pull request" starts a hunk-by-hunk PR review (the same next /
  // previous / approve / undo phrases as local diff review then apply
  // to the PR). Conflict choices are ours / theirs / both, per block
  // or for a whole file.
  if (
    text === 'create a pull request' ||
    text === 'create pull request' ||
    text === 'open a pull request' ||
    text === 'open pull request' ||
    text === 'make a pull request'
  ) {
    return { type: 'createPullRequest' };
  }
  const prTitleMatch = text.match(
    /^(?:title (?:it|the pull request|this pull request)|set (?:the )?pull request title(?: to)?) (.+)$/,
  );
  if (prTitleMatch) {
    const title = prTitleMatch[1].replace(/^["']|["']$/g, '').trim();
    if (title) {
      return { type: 'setPrTitle', title };
    }
  }
  const prDescMatch = text.match(
    /^(?:describe (?:it|the pull request|this pull request)(?: as)?|(?:the )?pull request description is|set (?:the )?pull request description(?: to)?) (.+)$/,
  );
  if (prDescMatch) {
    const description = prDescMatch[1].replace(/^["']|["']$/g, '').trim();
    if (description) {
      return { type: 'setPrDescription', description };
    }
  }
  if (
    text === 'confirm pull request' ||
    text === 'confirm the pull request' ||
    text === 'yes create the pull request' ||
    text === 'yes create it' ||
    text === 'create it'
  ) {
    return { type: 'confirmPullRequest' };
  }
  if (
    text === 'cancel the pull request' ||
    text === 'cancel pull request' ||
    text === 'never mind the pull request' ||
    text === 'discard the pull request'
  ) {
    return { type: 'cancelPullRequest' };
  }
  if (
    text === 'review the pull request' ||
    text === 'review this pull request' ||
    text === 'review pull request' ||
    text === 'review the pr' ||
    text === 'review this pr'
  ) {
    return { type: 'reviewPullRequest' };
  }
  const reviewPrMatch = text.match(
    /^review (?:the |this )?pull request(?: number)? (.+)$/,
  );
  if (reviewPrMatch) {
    const number = parseNumber(reviewPrMatch[1].trim());
    if (number !== undefined && number >= 1) {
      return { type: 'reviewPullRequest', number };
    }
  }
  const resolveMatch = text.match(
    /^resolve (?:the )?conflicts?(?: in ([a-z0-9._\-/]+))?(?:,? (?:keep|use) (ours|theirs|both))?$/,
  );
  if (resolveMatch) {
    return {
      type: 'resolveConflict',
      ...(resolveMatch[2]
        ? { choice: resolveMatch[2] as 'ours' | 'theirs' | 'both' }
        : {}),
      ...(resolveMatch[1] ? { file: resolveMatch[1] } : {}),
    };
  }
  if (
    text === 'fix the conflict' ||
    text === 'fix the merge conflict' ||
    text === 'resolve the merge conflict'
  ) {
    return { type: 'resolveConflict' };
  }
  const choiceMatch = text.match(/^(?:keep|use) (ours|theirs|both)$/);
  if (choiceMatch) {
    return {
      type: 'resolveConflictChoice',
      choice: choiceMatch[1] as 'ours' | 'theirs' | 'both',
    };
  }
  if (
    text === 'merge the pull request' ||
    text === 'merge this pull request' ||
    text === 'merge pull request' ||
    text === 'merge the pr'
  ) {
    return { type: 'mergePullRequest' };
  }
  if (
    text === 'set github token' ||
    text === 'set my github token' ||
    text === 'set the github token' ||
    text === 'save github token'
  ) {
    return { type: 'setGitHubToken' };
  }
  if (
    text === 'clear github token' ||
    text === 'remove github token' ||
    text === 'delete github token'
  ) {
    return { type: 'clearGitHubToken' };
  }
  if (
    text === 'set gradium api key' ||
    text === 'set my gradium api key' ||
    text === 'set the gradium api key' ||
    text === 'save gradium api key' ||
    text === 'set gradium key' ||
    text === 'set my gradium key'
  ) {
    return { type: 'setGradiumApiKey' };
  }
  if (
    text === 'clear gradium api key' ||
    text === 'remove gradium api key' ||
    text === 'delete gradium api key' ||
    text === 'clear gradium key' ||
    text === 'remove gradium key'
  ) {
    return { type: 'clearGradiumApiKey' };
  }
  return undefined;
}
