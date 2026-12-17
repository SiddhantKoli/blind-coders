/**
 * Package voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parsePackagePhrase(text: string, raw: string): Intent | undefined {
  // --- Packages by voice ---------------------------------------------------
  // List dependencies/scripts, install one package (proposal only —
  // the handler reads the exact command back and waits for a yes),
  // and check for outdated packages. Anchored phrases only, and this
  // block sits after dictation, so "type install package lodash"
  // still dictates. Bare "add <name>" is deliberately not an
  // install: "add bookmark" and "add a function" own that verb.
  // Hindi exact phrases are in the tables above; the parameterized
  // Hindi install forms are with the regexes below.
  if (
    text === 'list dependencies' ||
    text === 'show dependencies' ||
    text === 'read dependencies' ||
    text === 'what dependencies do i have' ||
    text === 'what are my dependencies' ||
    text === 'my dependencies' ||
    text === 'dependencies'
  ) {
    return { type: 'listDependencies', kind: 'all' };
  }
  if (
    text === 'list dev dependencies' ||
    text === 'show dev dependencies' ||
    text === 'read dev dependencies' ||
    text === 'list development dependencies' ||
    text === 'what are my dev dependencies' ||
    text === 'my dev dependencies' ||
    text === 'dev dependencies'
  ) {
    return { type: 'listDependencies', kind: 'devDependencies' };
  }
  if (
    text === 'list production dependencies' ||
    text === 'show production dependencies' ||
    text === 'list runtime dependencies'
  ) {
    return { type: 'listDependencies', kind: 'dependencies' };
  }
  if (
    text === 'list scripts' ||
    text === 'show scripts' ||
    text === 'read scripts' ||
    text === 'list package scripts' ||
    text === 'show package scripts' ||
    text === 'what scripts do i have' ||
    text === 'what are my scripts' ||
    text === 'my scripts' ||
    text === 'package scripts'
  ) {
    return { type: 'listPackageScripts' };
  }
  if (
    text === 'check for outdated packages' ||
    text === 'check outdated packages' ||
    text === 'check for outdated dependencies' ||
    text === 'are any packages outdated' ||
    text === 'which packages are outdated' ||
    text === 'outdated packages' ||
    text === 'check package updates' ||
    text === 'check for package updates'
  ) {
    return { type: 'checkOutdatedPackages' };
  }
  if (
    text === 'confirm install' ||
    text === 'confirm the install' ||
    text === 'confirm package install'
  ) {
    return { type: 'confirmInstallPackage' };
  }
  if (
    text === 'cancel install' ||
    text === 'cancel the install' ||
    text === 'cancel package install'
  ) {
    return { type: 'cancelInstallPackage' };
  }
  const installMatch =
    text.match(
      /^(?:npm install|yarn add|pnpm add|install)\s+(?:package\s+|dependency\s+)?(.+)$/,
    ) ||
    text.match(/^add\s+(?:package|dependency)\s+(.+)$/) ||
    text.match(/^add\s+((?:dev|development) dependency\s+.+)$/) ||
    // Hindi / Hinglish word order: the name comes first
    // ("lodash इंस्टॉल करो", "lodash install karo", "देव डिपेंडेंसी
    // typescript इंस्टॉल करो"). Exact confirm/cancel phrases
    // ("हाँ इंस्टॉल करो", "install mat karo") are table hits far
    // above and never reach here as a package name.
    text.match(/^(.+?)\s+(?:इंस्टॉल करो|इंस्टॉल कर दो|पैकेज लगाओ)$/) ||
    text.match(/^(.+?)\s+install karo$/);
  if (installMatch) {
    let name = installMatch[1].trim();
    let dev = false;
    const devPrefix = name.match(
      /^(?:(?:dev|development) dependency|देव डिपेंडेंसी)\s+(.+)$/,
    );
    if (devPrefix) {
      dev = true;
      name = devPrefix[1].trim();
    }
    name = name.replace(/^(?:package|पैकेज)\s+/, '').trim();
    const devSuffix = name.match(
      /^(.+?)\s+as (?:a )?(?:dev|development)(?: dependency)?$/,
    );
    if (devSuffix) {
      dev = true;
      name = devSuffix[1].trim();
    }
    name = name.replace(/\s+(?:package|पैकेज)$/, '').trim();
    if (
      name &&
      name !== 'package' &&
      name !== 'dependency' &&
      name !== 'पैकेज' &&
      name !== 'haan' &&
      name !== 'हाँ' &&
      name !== 'mat' &&
      name !== 'मत'
    ) {
      return { type: 'installPackage', name, dev };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'read for braille' ||
    text === 'read this for braille' ||
    text === 'make a braille copy' ||
    text === 'braille copy'
  ) {
    return { type: 'readForBraille' };
  }
  if (
    text === 'show braille' ||
    text === 'show braille display' ||
    text === 'braille display' ||
    text === 'show the braille display'
  ) {
    return { type: 'showBraille' };
  }
  if (
    text === 'pan braille forward' ||
    text === 'braille forward' ||
    text === 'braille pan forward'
  ) {
    return { type: 'braillePanForward' };
  }
  if (
    text === 'pan braille back' ||
    text === 'braille back' ||
    text === 'braille pan back'
  ) {
    return { type: 'braillePanBack' };
  }
  const routeMatch = text.match(/^route to (?:braille )?cell (.+)$/);
  if (routeMatch) {
    const cell = parseNumber(routeMatch[1].trim());
    if (cell !== undefined && cell >= 1) {
      return { type: 'brailleRouteToCell', cell };
    }
  }
  return undefined;
}
