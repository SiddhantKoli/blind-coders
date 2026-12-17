/**
 * Debugging voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { isPlaceholderArg, parseCondition, parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseDebugPhrase(text: string, raw: string): Intent | undefined {
  // --- Debugging ---------------------------------------------------------
  // "stop debugging" must be checked before the generic "stop" handling
  // below would swallow it — it does not, but keep the family together.
  if (
    text === 'stop debugging' ||
    text === 'stop debug' ||
    text === 'stop the debugger'
  ) {
    return { type: 'stopDebugging' };
  }
  if (
    text === 'start debugging' ||
    text === 'start debug' ||
    text === 'debug' ||
    text === 'debug this' ||
    text === 'debug this file' ||
    text === 'run and debug'
  ) {
    return { type: 'startDebugging' };
  }
  // Expanded debugging — line-targeted breakpoints first, so "set
  // breakpoint on line 12" is never read as the cursor-line form, and
  // remove-all before the single remove.
  const breakpointLineMatch = text.match(
    /^(?:set|add|remove|clear|delete)(?: a)? breakpoint (?:on|at) line (.+)$/,
  );
  if (breakpointLineMatch) {
    const line = parseNumber(breakpointLineMatch[1]);
    if (line !== undefined && line >= 1) {
      return /^(?:remove|clear|delete)/.test(text)
        ? { type: 'removeBreakpointAtLine', line }
        : { type: 'setBreakpointAtLine', line };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'remove all breakpoints' ||
    text === 'clear all breakpoints' ||
    text === 'delete all breakpoints' ||
    text === 'remove every breakpoint'
  ) {
    return { type: 'removeAllBreakpoints' };
  }
  if (
    text === 'toggle breakpoint' ||
    text === 'toggle the breakpoint' ||
    text === 'toggle breakpoint here' ||
    text === 'toggle breakpoint on this line'
  ) {
    return { type: 'toggleBreakpoint' };
  }
  if (
    text === 'enable breakpoint' ||
    text === 'enable the breakpoint' ||
    text === 'enable breakpoint on this line'
  ) {
    return { type: 'enableBreakpoint' };
  }
  if (
    text === 'disable breakpoint' ||
    text === 'disable the breakpoint' ||
    text === 'disable breakpoint on this line'
  ) {
    return { type: 'disableBreakpoint' };
  }
  if (
    text === 'pause debugging' ||
    text === 'pause execution' ||
    text === 'pause the program' ||
    text === 'pause debug'
  ) {
    return { type: 'debugPause' };
  }
  if (
    text === 'restart debugging' ||
    text === 'restart debug' ||
    text === 'restart the debugger'
  ) {
    return { type: 'debugRestart' };
  }
  if (
    text === 'call stack' ||
    text === 'show call stack' ||
    text === 'show the call stack' ||
    text === 'read the call stack' ||
    text === 'list call stack' ||
    text === 'where am i paused' ||
    text === 'where is it paused'
  ) {
    return { type: 'debugCallStack' };
  }
  if (
    text === 'list variables' ||
    text === 'show variables' ||
    text === 'read variables' ||
    text === 'read the variables' ||
    text === 'local variables' ||
    text === 'show local variables' ||
    text === 'what are the variables'
  ) {
    return { type: 'debugVariables' };
  }
  if (
    text === 'watch list' ||
    text === 'list watch' ||
    text === 'list watches' ||
    text === 'show watch list' ||
    text === 'read my watch list' ||
    text === 'read the watch list' ||
    text === 'what am i watching'
  ) {
    return { type: 'listWatch' };
  }
  if (
    text === 'clear watch list' ||
    text === 'clear my watch list' ||
    text === 'remove all watches'
  ) {
    return { type: 'clearWatch' };
  }
  const watchRemoveMatch = text.match(
    /^(?:remove|delete) watch(?: expression)? (.+)$/,
  ) ?? text.match(/^stop watching (.+)$/);
  if (watchRemoveMatch) {
    const target = watchRemoveMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (target && !isPlaceholderArg(target)) {
      return { type: 'removeWatch', target };
    }
    return { type: 'unknown', raw };
  }
  const watchAddMatch =
    text.match(/^watch (.+)$/) ??
    text.match(/^add watch(?: expression)? (.+)$/) ??
    text.match(/^add (.+) to (?:my |the )?watch list$/);
  if (watchAddMatch) {
    const expression = watchAddMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (expression && !isPlaceholderArg(expression)) {
      return { type: 'addWatch', expression };
    }
    return { type: 'unknown', raw };
  }
  if (
    /^(?:set|add)(?: a)? breakpoint(?: (?:on|at) this line| here| on this line)?$/.test(
      text,
    ) ||
    text === 'breakpoint here'
  ) {
    return { type: 'setBreakpoint' };
  }
  if (
    /^(?:remove|clear|delete)(?: a)? breakpoint(?: here| on this line)?$/.test(
      text,
    )
  ) {
    return { type: 'removeBreakpoint' };
  }
  if (
    text === 'list breakpoints' ||
    text === 'list all breakpoints' ||
    text === 'show breakpoints' ||
    text === 'show all breakpoints' ||
    text === 'what breakpoints' ||
    text === 'what breakpoints are set'
  ) {
    return { type: 'listBreakpoints' };
  }
  // Conditional breakpoints — checked before the plain "set breakpoint"
  // patterns so "when …" is not swallowed by them.
  const conditionalMatch =
    text.match(/^(?:set a )?breakpoint (?:here )?when (.+)$/) ??
    text.match(/^set a conditional breakpoint when (.+)$/) ??
    text.match(/^(?:break|stop)(?: here)? (?:only )?when (.+)$/);
  if (conditionalMatch) {
    const condition = parseCondition(conditionalMatch[1]);
    if (condition) {
      return { type: 'setConditionalBreakpoint', condition };
    }
  }
  if (
    text === 'list conditional breakpoints' ||
    text === 'list all conditional breakpoints' ||
    text === 'show conditional breakpoints' ||
    text === 'show all conditional breakpoints' ||
    text === 'what conditional breakpoints' ||
    text === 'what conditional breakpoints are set'
  ) {
    return { type: 'listConditionalBreakpoints' };
  }
  if (
    text === 'remove condition' ||
    text === 'remove the condition' ||
    text === 'remove breakpoint condition' ||
    text === 'remove the breakpoint condition' ||
    text === 'clear condition' ||
    text === 'clear the condition'
  ) {
    return { type: 'removeBreakpointCondition' };
  }
  if (text === 'step over' || text === 'step over line') {
    return { type: 'debugStep', step: 'over' };
  }
  if (text === 'step into' || text === 'step into function') {
    return { type: 'debugStep', step: 'into' };
  }
  if (text === 'step out' || text === 'step out of function') {
    return { type: 'debugStep', step: 'out' };
  }
  if (
    text === 'continue' ||
    text === 'continue debugging' ||
    text === 'resume' ||
    text === 'resume debugging' ||
    text === 'continue execution'
  ) {
    return { type: 'debugContinue' };
  }
  const valueMatch = text.match(
    /^(?:what is|what's|show)(?: the)? value of (.+)$/,
  );
  if (valueMatch) {
    const name = valueMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }
  const evalMatch = text.match(/^(?:evaluate|inspect)\s+(.+)$/);
  if (evalMatch) {
    const name = evalMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }
  return undefined;
}
