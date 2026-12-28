/**
  * Parser unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, parseVoiceCommand, normalizeTranscript, resolveLanguageName, parseCondition, HINDI_COMMANDS, HINGLISH_COMMANDS } from '../parser';
import { clearAllPendingConfirms, setPendingConfirm } from '../pendingConfirm';

test('parseNumber handles digits and number words', () => {
  assert.equal(parseNumber('42'), 42);
  assert.equal(parseNumber('7'), 7);
  assert.equal(parseNumber('forty two'), 42);
  assert.equal(parseNumber('forty-two'), 42);
  assert.equal(parseNumber('one hundred and twenty three'), 123);
  assert.equal(parseNumber('two thousand and five'), 2005);
  assert.equal(parseNumber('seven'), 7);
  assert.equal(parseNumber('zero'), 0);
  assert.equal(parseNumber('ninety nine'), 99);
  assert.equal(parseNumber('auth'), undefined);
  assert.equal(parseNumber(''), undefined);
});

test('normalizeTranscript strips wake words and punctuation', () => {
  assert.equal(normalizeTranscript('  Hey blind coders open file auth. '), 'open file auth');
  assert.equal(normalizeTranscript('Please go to line 42!'), 'go to line 42');
  assert.equal(normalizeTranscript('okay read errors?'), 'read errors');
});

test('open file intents', () => {
  assert.deepEqual(parseVoiceCommand('open file auth.js'), {
    type: 'openFile',
    name: 'auth.js',
  });
  assert.deepEqual(parseVoiceCommand('open auth'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('please open "package.json"'), {
    type: 'openFile',
    name: 'package.json',
  });
  // "open terminal" is a terminal command, not a file.
  assert.deepEqual(parseVoiceCommand('open terminal'), { type: 'showTerminal' });
});

test('go to line intents with digits and number words', () => {
  assert.deepEqual(parseVoiceCommand('go to line 42'), { type: 'goToLine', line: 42 });
  assert.deepEqual(parseVoiceCommand('go to line forty two'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('line one hundred and twenty three'), {
    type: 'goToLine',
    line: 123,
  });
  assert.deepEqual(parseVoiceCommand('goto 7'), { type: 'goToLine', line: 7 });
  assert.deepEqual(parseVoiceCommand('jump to line seven'), {
    type: 'goToLine',
    line: 7,
  });
  // A non-number after "line" is not a line jump.
  assert.equal(parseVoiceCommand('go to line auth').type, 'unknown');
});

test('go to symbol intents', () => {
  assert.deepEqual(parseVoiceCommand('go to function login'), {
    type: 'goToSymbol',
    name: 'login',
    kind: 'function',
  });
  assert.deepEqual(parseVoiceCommand('find symbol parseNumber'), {
    type: 'goToSymbol',
    name: 'parsenumber',
  });
  assert.deepEqual(parseVoiceCommand('go to class user service'), {
    type: 'goToSymbol',
    name: 'user service',
    kind: 'class',
  });
});

test('read intents', () => {
  assert.deepEqual(parseVoiceCommand('read line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read this line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read selection'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read this'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read this file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read current file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read the current file'), {
    type: 'readFile',
  });
  assert.deepEqual(parseVoiceCommand('read whole file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read errors'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand("what's wrong"), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('next error'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('previous problem'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('prev error'), { type: 'prevError' });
});

test('error navigation intents: list file/workspace, first/last, AI explain', () => {
  for (const phrase of [
    'list errors',
    'list errors in this file',
    'how many errors in this file',
    // Hindi: Devanagari, Romanised, Hinglish.
    'गलतियों की सूची',
    'इस फ़ाइल की गलतियाँ बताओ',
    'galtiyon ki soochi',
    'is file ki galtiyan batao',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listErrors', scope: 'file' },
      phrase,
    );
  }
  for (const phrase of [
    'list errors in the workspace',
    'list all errors',
    'how many errors in the project',
    'पूरे प्रोजेक्ट की गलतियाँ बताओ',
    'सारी गलतियाँ बताओ',
    'poore project ki galtiyan batao',
    'workspace ki galtiyan batao',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listErrors', scope: 'workspace' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('go to the next error'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('jump to previous error'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('first error'), { type: 'firstError' });
  assert.deepEqual(parseVoiceCommand('last problem'), { type: 'lastError' });
  assert.deepEqual(parseVoiceCommand('पहली गलती'), { type: 'firstError' });
  assert.deepEqual(parseVoiceCommand('आखिरी गलती'), { type: 'lastError' });
  assert.deepEqual(parseVoiceCommand('pehli galti'), { type: 'firstError' });
  assert.deepEqual(parseVoiceCommand('aakhiri galti'), { type: 'lastError' });
  assert.deepEqual(parseVoiceCommand('वर्तमान गलती समझाओ'), { type: 'explainError' });
  assert.deepEqual(parseVoiceCommand('vartaman galti samjhao'), { type: 'explainError' });
  // AI explanation is opt-in by phrase; plain explain stays offline.
  assert.deepEqual(parseVoiceCommand('explain this error with ai'), {
    type: 'askMuseAboutError',
  });
  assert.deepEqual(parseVoiceCommand('ask ai about this error'), {
    type: 'askMuseAboutError',
  });
  assert.deepEqual(parseVoiceCommand('एआई से इस एरर को समझाओ'), {
    type: 'askMuseAboutError',
  });
  assert.deepEqual(parseVoiceCommand('ai se is error ko samjhao'), {
    type: 'askMuseAboutError',
  });
});

test('where am i, spell and selection intents', () => {
  for (const phrase of [
    'where am i',
    'Where am I?',
    'where am i in this file',
    'what function am i in',
    'which class am i in',
    'which file am i in',
    // Hindi: Devanagari, Romanised and Hinglish.
    'मैं कहाँ हूँ',
    'मैं किस फंक्शन में हूँ',
    'main kahan hoon',
    'main kis file mein hoon',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'whereAmI' }, phrase);
  }
  for (const phrase of [
    'spell this word',
    'spell the current word',
    'how is this word spelled',
    'इस शब्द की वर्तनी बताओ',
    'is shabd ki vartani batao',
    'yeh shabd kaise likha hai',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'spellWord' }, phrase);
  }
  for (const phrase of [
    'read character by character',
    'read this character by character',
    'character by character',
    'spell it out',
    'spell the selection',
    'अक्षर अक्षर पढ़ो',
    'एक एक अक्षर पढ़ो',
    'akshar akshar padho',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'readCharacters' },
      phrase,
    );
  }
  for (const phrase of [
    'what is selected',
    "what's selected",
    'what have i selected',
    'describe the selection',
    'क्या चुना है',
    'चयन क्या है',
    'kya chuna hai',
    'chayan kya hai',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'whatIsSelected' },
      phrase,
    );
  }
  // Neighbours must not be hijacked: usages, plain reads, dictation.
  assert.deepEqual(parseVoiceCommand('where is this used'), {
    type: 'findUsages',
  });
  assert.deepEqual(parseVoiceCommand('read selection'), {
    type: 'readSelection',
  });
  assert.equal(parseVoiceCommand('spell checker').type, 'unknown');
});

test('terminal and continue-reading intents', () => {
  assert.deepEqual(parseVoiceCommand('read terminal'), { type: 'readTerminal' });
  assert.deepEqual(parseVoiceCommand('read the terminal output'), {
    type: 'readTerminal',
  });
  assert.deepEqual(parseVoiceCommand('what did it print'), {
    type: 'readTerminal',
  });
  assert.deepEqual(parseVoiceCommand('what did the terminal say'), {
    type: 'readTerminal',
  });
  assert.deepEqual(parseVoiceCommand('read it all'), { type: 'readTerminalAll' });
  assert.deepEqual(parseVoiceCommand('read all terminal output'), {
    type: 'readTerminalAll',
  });
  assert.deepEqual(parseVoiceCommand('continue reading'), {
    type: 'continueReading',
  });
  assert.deepEqual(parseVoiceCommand('keep reading'), {
    type: 'continueReading',
  });
  assert.deepEqual(parseVoiceCommand('read more'), { type: 'continueReading' });
  assert.deepEqual(parseVoiceCommand('read on'), { type: 'continueReading' });
});

test('run / test / build intents', () => {
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('run the tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('build'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('build project'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('run'), { type: 'run' });
  assert.deepEqual(parseVoiceCommand('run this file'), { type: 'run' });
});

test('spoken TDD loop intents', () => {
  // With nothing pending, bare "yes" is the pair programmer's "go there"
  // (the default); once a TDD fix is waiting, it answers the fix instead.
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('yes'), { type: 'goThere' });
  setPendingConfirm('tddFix');
  assert.deepEqual(parseVoiceCommand('test this function'), { type: 'tddTestFunction' });
  assert.deepEqual(parseVoiceCommand('test this function and fix it'), { type: 'tddTestFunction' });
  assert.deepEqual(parseVoiceCommand('run the tests and fix what fails'), { type: 'tddRunAndFix' });
  assert.deepEqual(parseVoiceCommand('run tests and fix what fails'), { type: 'tddRunAndFix' });
  assert.deepEqual(parseVoiceCommand('test and fix'), { type: 'tddRunAndFix' });
  assert.deepEqual(parseVoiceCommand('fix this failure'), { type: 'tddFixFailure' });
  assert.deepEqual(parseVoiceCommand('fix it'), { type: 'tddFixFailure' });
  assert.deepEqual(parseVoiceCommand('yes'), { type: 'tddConfirmFix' });
  assert.deepEqual(parseVoiceCommand('yes apply it'), { type: 'tddConfirmFix' });
  assert.deepEqual(parseVoiceCommand('apply the fix'), { type: 'tddConfirmFix' });
  assert.deepEqual(parseVoiceCommand('no'), { type: 'tddCancelFix' });
  assert.deepEqual(parseVoiceCommand("don't fix it"), { type: 'tddCancelFix' });
  assert.deepEqual(parseVoiceCommand('cancel the fix'), { type: 'tddCancelFix' });
  // Plain "run tests" still runs tests; "stop" still stops listening.
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('stop'), { type: 'stopListening' });
  clearAllPendingConfirms();
});

test('file and panel intents', () => {
  assert.deepEqual(parseVoiceCommand('save'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('save file'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('close editor'), { type: 'closeEditor' });
  assert.deepEqual(parseVoiceCommand('show terminal'), { type: 'showTerminal' });
  assert.deepEqual(parseVoiceCommand('toggle sidebar'), { type: 'toggleSidebar' });
  assert.deepEqual(parseVoiceCommand('hide panel'), { type: 'togglePanel' });
});

test('dictate and translation intents', () => {
  assert.deepEqual(parseVoiceCommand('dictate hello world'), {
    type: 'dictate',
    text: 'hello world',
  });
  assert.deepEqual(parseVoiceCommand('type const x equals 5'), {
    type: 'dictate',
    text: 'const x equals 5',
  });
  assert.deepEqual(parseVoiceCommand('translate'), { type: 'startTranslation' });
  assert.deepEqual(parseVoiceCommand('start translating'), {
    type: 'startTranslation',
  });
  assert.deepEqual(parseVoiceCommand('stop translating'), {
    type: 'stopTranslation',
  });
});

test('debug intents', () => {
  assert.deepEqual(parseVoiceCommand('set a breakpoint on this line'), {
    type: 'setBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('add breakpoint here'), {
    type: 'setBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('set breakpoint'), {
    type: 'setBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('remove breakpoint'), {
    type: 'removeBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('clear breakpoint'), {
    type: 'removeBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('list breakpoints'), {
    type: 'listBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('show breakpoints'), {
    type: 'listBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('start debugging'), {
    type: 'startDebugging',
  });
  assert.deepEqual(parseVoiceCommand('start debug'), {
    type: 'startDebugging',
  });
  assert.deepEqual(parseVoiceCommand('step over'), {
    type: 'debugStep',
    step: 'over',
  });
  assert.deepEqual(parseVoiceCommand('step into'), {
    type: 'debugStep',
    step: 'into',
  });
  assert.deepEqual(parseVoiceCommand('step out'), {
    type: 'debugStep',
    step: 'out',
  });
  assert.deepEqual(parseVoiceCommand('continue'), { type: 'debugContinue' });
  assert.deepEqual(parseVoiceCommand('continue debugging'), {
    type: 'debugContinue',
  });
  // "Value of X" is a key ask in JSON/YAML and a debug evaluate in
  // code; the parser emits one intent and commands.ts routes by the
  // open file, so the debug behaviour is unchanged in code files.
  assert.deepEqual(parseVoiceCommand('what is the value of count'), {
    type: 'dataKeyValue',
    name: 'count',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand("what's the value of total"), {
    type: 'dataKeyValue',
    name: 'total',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('evaluate user name'), {
    type: 'debugValue',
    name: 'user name',
  });
  assert.deepEqual(parseVoiceCommand('stop debugging'), {
    type: 'stopDebugging',
  });
});

test('git intents', () => {
  assert.deepEqual(parseVoiceCommand('what changed'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('git status'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('show changes'), { type: 'gitStatus' });
  assert.deepEqual(parseVoiceCommand('commit this with message fix login bug'), {
    type: 'gitCommit',
    message: 'fix login bug',
  });
  assert.deepEqual(parseVoiceCommand('commit with message add tests'), {
    type: 'gitCommit',
    message: 'add tests',
  });
  assert.deepEqual(parseVoiceCommand('push'), { type: 'gitPush' });
  assert.deepEqual(parseVoiceCommand('git push'), { type: 'gitPush' });
  assert.deepEqual(parseVoiceCommand('push changes'), { type: 'gitPush' });
  assert.deepEqual(parseVoiceCommand('switch to branch main'), {
    type: 'gitCheckout',
    branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('checkout branch feature-x'), {
    type: 'gitCheckout',
    branch: 'feature-x',
  });
  assert.deepEqual(parseVoiceCommand('checkout main'), {
    type: 'gitCheckout',
    branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('what branch am i on'), {
    type: 'gitBranch',
  });
  assert.deepEqual(parseVoiceCommand('current branch'), { type: 'gitBranch' });
});

test('translate-to-language intents carry the target language', () => {
  assert.deepEqual(parseVoiceCommand('translate to hindi'), {
    type: 'startTranslation',
    targetLanguage: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('start translating to spanish'), {
    type: 'startTranslation',
    targetLanguage: 'es',
  });
  assert.deepEqual(parseVoiceCommand('translate this to french'), {
    type: 'startTranslation',
    targetLanguage: 'fr',
  });
  // Bare ISO codes work too.
  assert.deepEqual(parseVoiceCommand('translate to ta'), {
    type: 'startTranslation',
    targetLanguage: 'ta',
  });
  // No target still means "translate with the configured default".
  assert.deepEqual(parseVoiceCommand('translate'), { type: 'startTranslation' });
  // An unknown language falls back to the default instead of failing.
  assert.deepEqual(parseVoiceCommand('translate to klingon'), {
    type: 'startTranslation',
  });
});

test('clone voice intents', () => {
  assert.deepEqual(parseVoiceCommand('clone my voice'), { type: 'cloneVoice' });
  assert.deepEqual(parseVoiceCommand('clone voice'), { type: 'cloneVoice' });
  assert.deepEqual(parseVoiceCommand('set up my voice'), { type: 'cloneVoice' });
});

test('resolveLanguageName maps names and codes, rejects the rest', () => {
  assert.equal(resolveLanguageName('Hindi'), 'hi');
  assert.equal(resolveLanguageName('  ENGLISH '), 'en');
  assert.equal(resolveLanguageName('hi'), 'hi');
  assert.equal(resolveLanguageName('klingon'), undefined);
  assert.equal(resolveLanguageName('xx'), undefined);
  assert.equal(resolveLanguageName(''), undefined);
});

test('sonify intents: play structure, describe file, step through functions', () => {
  assert.deepEqual(parseVoiceCommand('play the structure of this file'), {
    type: 'sonifyFile',
  });
  assert.deepEqual(parseVoiceCommand('sonify this file'), {
    type: 'sonifyFile',
  });
  assert.deepEqual(parseVoiceCommand('sonify this'), { type: 'sonifyFile' });
  assert.deepEqual(parseVoiceCommand('play the structure'), {
    type: 'sonifyFile',
  });
  assert.deepEqual(parseVoiceCommand('what does this file look like'), {
    type: 'describeFileStructure',
  });
  assert.deepEqual(parseVoiceCommand('describe this file'), {
    type: 'describeFileStructure',
  });
  // Plain next/previous function steps directly (or walks the map
  // when one is active); "in the map" pins the sonified walk.
  assert.deepEqual(parseVoiceCommand('next function'), {
    type: 'nextFunction',
  });
  assert.deepEqual(parseVoiceCommand('go to next function'), {
    type: 'nextFunction',
  });
  assert.deepEqual(parseVoiceCommand('previous function'), {
    type: 'prevFunction',
  });
  assert.deepEqual(parseVoiceCommand('go to previous function'), {
    type: 'prevFunction',
  });
  assert.deepEqual(parseVoiceCommand('next function in the map'), {
    type: 'nextSonifiedFunction',
  });
  assert.deepEqual(parseVoiceCommand('previous function in the map'), {
    type: 'prevSonifiedFunction',
  });
});

test('understand intents: outline, explain, usages, error', () => {
  assert.deepEqual(parseVoiceCommand("what's in this file"), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('what is in this file'), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('list functions'), {
    type: 'listFunctions',
  });
  assert.deepEqual(parseVoiceCommand('list classes'), {
    type: 'listClasses',
  });
  assert.deepEqual(parseVoiceCommand('what classes are in this file'), {
    type: 'listClasses',
  });
  assert.deepEqual(parseVoiceCommand('next class'), { type: 'nextClass' });
  assert.deepEqual(parseVoiceCommand('previous class'), {
    type: 'prevClass',
  });
  assert.deepEqual(parseVoiceCommand('file outline'), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('show outline'), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('explain this function'), {
    type: 'explainFunction',
  });
  assert.deepEqual(parseVoiceCommand('generate tests for this function'), {
    type: 'generateTests',
  });
  assert.deepEqual(parseVoiceCommand('generate tests'), {
    type: 'generateTests',
  });
  assert.deepEqual(parseVoiceCommand('write tests for this function'), {
    type: 'generateTests',
  });
  // "test this function" starts the full TDD loop (generate + run +
  // fix), not generate-tests-only.
  assert.deepEqual(parseVoiceCommand('test this function'), {
    type: 'tddTestFunction',
  });
  assert.deepEqual(
    parseVoiceCommand('generate tests for this function with muse'),
    { type: 'generateTestsWithMuse' },
  );
  assert.deepEqual(parseVoiceCommand('generate tests with muse'), {
    type: 'generateTestsWithMuse',
  });
  assert.deepEqual(parseVoiceCommand('टेस्ट बनाओ'), {
    type: 'generateTests',
  });
  assert.deepEqual(parseVoiceCommand('explain this'), {
    type: 'explainFunction',
  });
  assert.deepEqual(parseVoiceCommand('what does this function do'), {
    type: 'explainFunction',
  });
  assert.deepEqual(parseVoiceCommand('what does this do'), {
    type: 'explainFunction',
  });
  assert.deepEqual(parseVoiceCommand('where is this used'), {
    type: 'findUsages',
  });
  assert.deepEqual(parseVoiceCommand('find usages'), { type: 'findUsages' });
  assert.deepEqual(parseVoiceCommand('where is login used'), {
    type: 'findUsages',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('find usages of login'), {
    type: 'findUsages',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('who calls login'), {
    type: 'findUsages',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('what does this error mean'), {
    type: 'explainError',
  });
  assert.deepEqual(parseVoiceCommand('explain this error'), {
    type: 'explainError',
  });
  assert.deepEqual(parseVoiceCommand('what works offline'), {
    type: 'offlineStatus',
  });
  assert.deepEqual(parseVoiceCommand('what works without the internet'), {
    type: 'offlineStatus',
  });
  assert.deepEqual(parseVoiceCommand('what can I do offline?'), {
    type: 'offlineStatus',
  });
  assert.deepEqual(parseVoiceCommand('offline status'), {
    type: 'offlineStatus',
  });
  // "explain this offline" is NOT a command: the explain commands
  // already work offline, so there is nothing new to parse.
  assert.deepEqual(parseVoiceCommand('explain this offline'), {
    type: 'unknown',
    raw: 'explain this offline',
  });
  assert.deepEqual(parseVoiceCommand('what does that error mean'), {
    type: 'explainError',
  });
});

test('Muse follow-up intents: ask a follow-up with a question, bare, and explain more', () => {
  assert.deepEqual(parseVoiceCommand('ask a follow-up, why is it slow?'), {
    type: 'askMuseFollowUp',
    question: 'why is it slow',
  });
  assert.deepEqual(parseVoiceCommand('ask a follow-up why is it slow'), {
    type: 'askMuseFollowUp',
    question: 'why is it slow',
  });
  assert.deepEqual(parseVoiceCommand('ask a follow up, what about edge cases'), {
    type: 'askMuseFollowUp',
    question: 'what about edge cases',
  });
  assert.deepEqual(parseVoiceCommand('ask a follow-up'), {
    type: 'askMuseFollowUp',
    question: '',
  });
  assert.deepEqual(parseVoiceCommand('explain more'), { type: 'explainMore' });
  assert.deepEqual(parseVoiceCommand('explain more about this'), {
    type: 'explainMore',
  });
  assert.deepEqual(parseVoiceCommand('tell me more'), { type: 'explainMore' });
});

test('understand intents never swallow neighbouring commands', () => {
  // "go to function" is still a symbol jump, not an explanation.
  assert.deepEqual(parseVoiceCommand('go to function login'), {
    type: 'goToSymbol',
    name: 'login',
    kind: 'function',
  });
  // "read errors" is still the problems summary, not an explanation.
  assert.deepEqual(parseVoiceCommand('read errors'), { type: 'readProblems' });
  // "what's wrong" stays the problems summary too.
  assert.deepEqual(parseVoiceCommand("what's wrong"), {
    type: 'readProblems',
  });
  // "read this" stays read-selection, distinct from "explain this".
  assert.deepEqual(parseVoiceCommand('read this'), {
    type: 'readSelection',
  });
});

test('stop listening', () => {
  assert.deepEqual(parseVoiceCommand('stop listening'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('stop'), { type: 'stopListening' });
});

test('stop speaking silences speech without ending the session', () => {
  for (const phrase of [
    'stop speaking',
    'stop talking',
    'stop reading',
    'stop speech',
    'cancel speech',
    'stop the voice',
    'be quiet',
    'quiet',
    'shut up',
    'silence',
    'please stop speaking',
    'बोलना बंद करो',
    'पढ़ना बंद करो',
    'चुप करो',
    'चुप रहो',
    'bolna band karo',
    'padhna band karo',
    'chup karo',
    'chup raho',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'stopSpeaking' },
      phrase,
    );
  }
  // Neighbours keep their meanings: bare stop ends listening,
  // stop debugging / stop translating are their own sessions, and
  // dictating the words is still dictation.
  assert.deepEqual(parseVoiceCommand('stop'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('stop debugging'), {
    type: 'stopDebugging',
  });
  assert.deepEqual(parseVoiceCommand('stop translating'), {
    type: 'stopTranslation',
  });
  assert.equal(parseVoiceCommand('type stop speaking').type, 'dictate');
});

test('codegen intents: functions, variables, if and for', () => {
  assert.deepEqual(
    parseVoiceCommand('make a function called login that takes username and password'),
    {
      type: 'generateCode',
      request: 'make a function called login that takes username and password',
    },
  );
  assert.deepEqual(parseVoiceCommand('create a function called logout'), {
    type: 'generateCode',
    request: 'create a function called logout',
  });
  assert.deepEqual(parseVoiceCommand('function called save'), {
    type: 'generateCode',
    request: 'function called save',
  });
  assert.deepEqual(parseVoiceCommand('create a variable called count set to zero'), {
    type: 'generateCode',
    request: 'create a variable called count set to zero',
  });
  assert.deepEqual(parseVoiceCommand('create a variable called name set to hello'), {
    type: 'generateCode',
    request: 'create a variable called name set to hello',
  });
  assert.deepEqual(parseVoiceCommand('set count to five'), {
    type: 'generateCode',
    request: 'set count to five',
  });
  assert.deepEqual(
    parseVoiceCommand('add an if statement checking user is logged in'),
    {
      type: 'generateCode',
      request: 'add an if statement checking user is logged in',
    },
  );
  assert.deepEqual(parseVoiceCommand('if count is greater than five'), {
    type: 'generateCode',
    request: 'if count is greater than five',
  });
  assert.deepEqual(parseVoiceCommand('add a for loop over users'), {
    type: 'generateCode',
    request: 'add a for loop over users',
  });
  assert.deepEqual(parseVoiceCommand('add a for loop from 0 to 10'), {
    type: 'generateCode',
    request: 'add a for loop from 0 to 10',
  });
});

test('codegen intents: log, comment, class, return and while', () => {
  assert.deepEqual(parseVoiceCommand('add a console log saying hello'), {
    type: 'generateCode',
    request: 'add a console log saying hello',
  });
  assert.deepEqual(parseVoiceCommand('log the value of count'), {
    type: 'generateCode',
    request: 'log the value of count',
  });
  assert.deepEqual(parseVoiceCommand('add a comment saying fix this later'), {
    type: 'generateCode',
    request: 'add a comment saying fix this later',
  });
  assert.deepEqual(parseVoiceCommand('create a class called user'), {
    type: 'generateCode',
    request: 'create a class called user',
  });
  assert.deepEqual(parseVoiceCommand('return user'), {
    type: 'generateCode',
    request: 'return user',
  });
  assert.deepEqual(parseVoiceCommand('return five'), {
    type: 'generateCode',
    request: 'return five',
  });
  assert.deepEqual(
    parseVoiceCommand('add a while loop checking count is less than ten'),
    {
      type: 'generateCode',
      request: 'add a while loop checking count is less than ten',
    },
  );
});

test('codegen routing never swallows dictate or other commands', () => {
  // Explicit dictate prefixes stay raw dictation, even for code words.
  assert.deepEqual(parseVoiceCommand('dictate make a function called login'), {
    type: 'dictate',
    text: 'make a function called login',
  });
  assert.deepEqual(parseVoiceCommand('type const x equals 5'), {
    type: 'dictate',
    text: 'const x equals 5',
  });
  // "go to class" is still a symbol jump, not a class skeleton.
  assert.deepEqual(parseVoiceCommand('go to class user service'), {
    type: 'goToSymbol',
    name: 'user service',
    kind: 'class',
  });
  // Bare "return" with no value is not code generation.
  assert.equal(parseVoiceCommand('return').type, 'unknown');
});

test('parseNumber handles Devanagari digits and Hindi number words', () => {
  assert.equal(parseNumber('४२'), 42);
  assert.equal(parseNumber('७'), 7);
  assert.equal(parseNumber('बयालीस'), 42);
  assert.equal(parseNumber('सात'), 7);
  assert.equal(parseNumber('इक्यावन'), 51);
  assert.equal(parseNumber('निन्यानवे'), 99);
  assert.equal(parseNumber('एक सौ तेईस'), 123);
  assert.equal(parseNumber('पाँच'), 5);
  assert.equal(parseNumber('पांच'), 5);
  assert.equal(parseNumber('बीस'), 20);
  assert.equal(parseNumber('नब्बे'), 90);
  // English still works alongside.
  assert.equal(parseNumber('forty two'), 42);
  assert.equal(parseNumber('auth'), undefined);
});

test('hindi command words map to the core intents', () => {
  assert.deepEqual(parseVoiceCommand('फ़ाइल खोलो auth'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('फाइल खोलो auth.js'), {
    type: 'openFile',
    name: 'auth.js',
  });
  assert.deepEqual(parseVoiceCommand('खोलो index'), {
    type: 'openFile',
    name: 'index',
  });
  assert.deepEqual(parseVoiceCommand('लाइन ४२ पर जाओ'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('लाइन बयालीस पर जाओ'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('जाओ लाइन ७ पर'), {
    type: 'goToLine',
    line: 7,
  });
  assert.deepEqual(parseVoiceCommand('लाइन पढ़ो'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('चयन पढ़ो'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('फ़ाइल पढ़ो'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('आगे पढ़ो'), { type: 'continueReading' });
  assert.deepEqual(parseVoiceCommand('गलतियाँ पढ़ो'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('एरर पढ़ो'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('अगली गलती'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('पिछली गलती'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('सहेजो'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('सेव करो'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('चलाओ'), { type: 'run' });
  assert.deepEqual(parseVoiceCommand('टेस्ट चलाओ'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('बिल्ड करो'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('रुको'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('सुनना बंद करो'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('बंद करो'), { type: 'closeEditor' });
  assert.deepEqual(parseVoiceCommand('टर्मिनल पढ़ो'), { type: 'readTerminal' });
  assert.deepEqual(parseVoiceCommand('टर्मिनल खोलो'), { type: 'showTerminal' });
  // A Hindi line jump to a non-number is not a line jump.
  assert.equal(parseVoiceCommand('लाइन auth पर जाओ').type, 'unknown');
});

test('every hindi and hinglish command phrase maps to its intent', () => {
  // Table-driven: any phrase added to either map without a working
  // route fails here, so the Devanagari and transliterated maps cannot
  // drift apart from the parser (or from each other) silently.
  for (const [phrase, intent] of Object.entries(HINDI_COMMANDS)) {
    assert.deepEqual(parseVoiceCommand(phrase), intent, `hindi: ${phrase}`);
  }
  for (const [phrase, intent] of Object.entries(HINGLISH_COMMANDS)) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      intent,
      `hinglish: ${phrase}`,
    );
  }
  // The two maps cover the same intents: every intent reachable in
  // Devanagari is reachable in transliteration too.
  const hindiIntents = new Set(
    Object.values(HINDI_COMMANDS).map((i) => JSON.stringify(i)),
  );
  const hinglishIntents = new Set(
    Object.values(HINGLISH_COMMANDS).map((i) => JSON.stringify(i)),
  );
  for (const intent of hindiIntents) {
    assert.ok(
      hinglishIntents.has(intent),
      `no transliterated phrase for ${intent}`,
    );
  }
});

test('hinglish parameterized commands route like their english equivalents', () => {
  // Open by name.
  assert.deepEqual(parseVoiceCommand('file kholo auth'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('kholo index.ts'), {
    type: 'openFile',
    name: 'index.ts',
  });
  assert.deepEqual(parseVoiceCommand('file khol auth.js'), {
    type: 'openFile',
    name: 'auth.js',
  });
  // Go to a line: Roman digits and Roman Hindi number words.
  assert.deepEqual(parseVoiceCommand('line 42 par jao'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('line bayalees par jao'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('jao line 7 par'), {
    type: 'goToLine',
    line: 7,
  });
  assert.deepEqual(parseVoiceCommand('pankti saat par jao'), {
    type: 'goToLine',
    line: 7,
  });
  assert.deepEqual(parseVoiceCommand('line ek sau taees par jao'), {
    type: 'goToLine',
    line: 123,
  });
  // A transliterated line jump to a non-number is not a line jump.
  assert.equal(parseVoiceCommand('line auth par jao').type, 'unknown');
  // Go to a symbol.
  assert.deepEqual(parseVoiceCommand('jao function auth'), {
    type: 'goToSymbol',
    name: 'auth',
    kind: 'function',
  });
  assert.deepEqual(parseVoiceCommand('जाओ फंक्शन auth पर'), {
    type: 'goToSymbol',
    name: 'auth',
    kind: 'function',
  });
  // Symbol navigation, object-first Hindi word order.
  assert.deepEqual(parseVoiceCommand('login function par jao'), {
    type: 'goToSymbol',
    name: 'login',
    kind: 'function',
  });
  assert.deepEqual(parseVoiceCommand('function login par jao'), {
    type: 'goToSymbol',
    name: 'login',
    kind: 'function',
  });
  assert.deepEqual(parseVoiceCommand('user class par jao'), {
    type: 'goToSymbol',
    name: 'user',
    kind: 'class',
  });
  assert.deepEqual(parseVoiceCommand('jao class user'), {
    type: 'goToSymbol',
    name: 'user',
    kind: 'class',
  });
  // Dictate: "type karo …" must not dictate "karo …".
  assert.deepEqual(parseVoiceCommand('likho const x equals 5'), {
    type: 'dictate',
    text: 'const x equals 5',
  });
  assert.deepEqual(parseVoiceCommand('type karo hello world'), {
    type: 'dictate',
    text: 'hello world',
  });
  assert.deepEqual(parseVoiceCommand('लिखो नमस्ते'), {
    type: 'dictate',
    text: 'नमस्ते',
  });
  assert.deepEqual(parseVoiceCommand('टाइप करो hello'), {
    type: 'dictate',
    text: 'hello',
  });
  assert.deepEqual(parseVoiceCommand('bolo hello'), {
    type: 'dictate',
    text: 'hello',
  });
  // Git commit / checkout.
  assert.deepEqual(parseVoiceCommand('commit karo fix login bug'), {
    type: 'gitCommit',
    message: 'fix login bug',
  });
  assert.deepEqual(parseVoiceCommand('कमिट करो फिक्स'), {
    type: 'gitCommit',
    message: 'फिक्स',
  });
  assert.deepEqual(parseVoiceCommand('checkout karo main'), {
    type: 'gitCheckout',
    branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('checkout branch main'), {
    type: 'gitCheckout',
    branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('ब्रांच बदलो main'), {
    type: 'gitCheckout',
    branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('branch badlo feature-x'), {
    type: 'gitCheckout',
    branch: 'feature-x',
  });
  // Debug/key value (routed by open file in commands.ts), find,
  // select lines.
  assert.deepEqual(parseVoiceCommand('count ki value kya hai'), {
    type: 'dataKeyValue',
    name: 'count',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('count की वैल्यू क्या है'), {
    type: 'dataKeyValue',
    name: 'count',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('auth dhoondho'), {
    type: 'findAll',
    text: 'auth',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('auth ढूंढो'), {
    type: 'findAll',
    text: 'auth',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('agli paanch lines chuno'), {
    type: 'selectLines',
    direction: 'next',
    count: 5,
  });
  assert.deepEqual(parseVoiceCommand('अगली पाँच लाइनें चुनो'), {
    type: 'selectLines',
    direction: 'next',
    count: 5,
  });
  assert.deepEqual(parseVoiceCommand('pichhli line chuno'), {
    type: 'selectLines',
    direction: 'previous',
    count: 1,
  });
  assert.deepEqual(parseVoiceCommand('अगली लाइन चुनो'), {
    type: 'selectLines',
    direction: 'next',
    count: 1,
  });
});

test('parseNumber handles transliterated hindi number words', () => {
  assert.equal(parseNumber('bayalees'), 42);
  // Spelling varies by speaker/STT — long-vowel spellings collapse.
  assert.equal(parseNumber('bayaalees'), 42);
  assert.equal(parseNumber('bayalis'), 42);
  assert.equal(parseNumber('saat'), 7);
  assert.equal(parseNumber('sat'), 7);
  assert.equal(parseNumber('chaar'), 4);
  assert.equal(parseNumber('char'), 4);
  assert.equal(parseNumber('ikyaavan'), 51);
  assert.equal(parseNumber('ninyaanve'), 99);
  assert.equal(parseNumber('ek sau taees'), 123);
  assert.equal(parseNumber('ek so taees'), 123);
  assert.equal(parseNumber('do hazaar paanch'), 2005);
  assert.equal(parseNumber('paanch'), 5);
  assert.equal(parseNumber('panch'), 5);
  assert.equal(parseNumber('bees'), 20);
  assert.equal(parseNumber('nabbe'), 90);
  assert.equal(parseNumber('auth'), undefined);
});

test('hindi display commands map to the display intents', () => {
  assert.deepEqual(parseVoiceCommand('हाई कंट्रास्ट चालू करो'), {
    type: 'highContrastOn',
  });
  assert.deepEqual(parseVoiceCommand('हाई कंट्रास्ट बंद करो'), {
    type: 'highContrastOff',
  });
  assert.deepEqual(parseVoiceCommand('टेक्स्ट बड़ा करो'), {
    type: 'fontSizeBigger',
  });
  assert.deepEqual(parseVoiceCommand('टेक्स्ट छोटा करो'), {
    type: 'fontSizeSmaller',
  });
  assert.deepEqual(parseVoiceCommand('वर्ड रैप चालू करो'), {
    type: 'wordWrapOn',
  });
  assert.deepEqual(parseVoiceCommand('स्क्रीन रीडर चालू करो'), {
    type: 'screenReaderOn',
  });
  assert.deepEqual(parseVoiceCommand('ब्रेल के लिए पढ़ो'), {
    type: 'readForBraille',
  });
});

test('romanised hindi numbers parse like devanagari ones', () => {
  assert.equal(parseNumber('bayaalees'), 42);
  assert.equal(parseNumber('saat'), 7);
  assert.equal(parseNumber('ikyaavan'), 51);
  assert.equal(parseNumber('ninyaanve'), 99);
  assert.equal(parseNumber('ek sau teees'), 123);
  assert.equal(parseNumber('paanch'), 5);
  assert.equal(parseNumber('panch'), 5);
  assert.equal(parseNumber('bees'), 20);
  assert.equal(parseNumber('nabbe'), 90);
  // English still works alongside.
  assert.equal(parseNumber('forty two'), 42);
  assert.equal(parseNumber('auth'), undefined);
});

test('romanised hindi commands map to the core intents', () => {
  // The observed offline whisper output for "रीडमी फ़ाइल खोलो" is
  // "Read me file kholo." — object-first, Latin letters.
  assert.deepEqual(parseVoiceCommand('Read me file kholo.'), {
    type: 'openFile',
    name: 'read me',
  });
  // Base-model spelling of the same word: "kolo".
  assert.deepEqual(parseVoiceCommand('Read me file kolo.'), {
    type: 'openFile',
    name: 'read me',
  });
  assert.deepEqual(parseVoiceCommand('file kholo auth'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('kholo index'), {
    type: 'openFile',
    name: 'index',
  });
  assert.deepEqual(parseVoiceCommand('auth file kholo'), {
    type: 'openFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('line bayaalees par jao'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('line 42 par jao'), {
    type: 'goToLine',
    line: 42,
  });
  assert.deepEqual(parseVoiceCommand('jao line saat par'), {
    type: 'goToLine',
    line: 7,
  });
  assert.deepEqual(parseVoiceCommand('line padho'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('chayan padho'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('file padho'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('aage padho'), { type: 'continueReading' });
  assert.deepEqual(parseVoiceCommand('galtiyan padho'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('error padho'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('agli galti'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('pichli galti'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('sahejo'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('save karo'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('chalao'), { type: 'run' });
  assert.deepEqual(parseVoiceCommand('test chalao'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('build karo'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('ruko'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('sunna band karo'), { type: 'stopListening' });
  assert.deepEqual(parseVoiceCommand('band karo'), { type: 'closeEditor' });
  assert.deepEqual(parseVoiceCommand('terminal padho'), { type: 'readTerminal' });
  assert.deepEqual(parseVoiceCommand('terminal kholo'), { type: 'showTerminal' });
  assert.deepEqual(parseVoiceCommand('high contrast chalu karo'), {
    type: 'highContrastOn',
  });
  assert.deepEqual(parseVoiceCommand('text bada karo'), {
    type: 'fontSizeBigger',
  });
  // A Romanised line jump to a non-number is not a line jump.
  assert.equal(parseVoiceCommand('line auth par jao').type, 'unknown');
});

test('display and accessibility intents', () => {
  assert.deepEqual(parseVoiceCommand('turn on high contrast'), {
    type: 'highContrastOn',
  });
  assert.deepEqual(parseVoiceCommand('enable high contrast'), {
    type: 'highContrastOn',
  });
  assert.deepEqual(parseVoiceCommand('turn off high contrast'), {
    type: 'highContrastOff',
  });
  assert.deepEqual(parseVoiceCommand('make the text bigger'), {
    type: 'fontSizeBigger',
  });
  assert.deepEqual(parseVoiceCommand('increase font size'), {
    type: 'fontSizeBigger',
  });
  assert.deepEqual(parseVoiceCommand('make the text smaller'), {
    type: 'fontSizeSmaller',
  });
  assert.deepEqual(parseVoiceCommand('turn on word wrap'), {
    type: 'wordWrapOn',
  });
  assert.deepEqual(parseVoiceCommand('turn off word wrap'), {
    type: 'wordWrapOff',
  });
  assert.deepEqual(parseVoiceCommand('turn on screen reader mode'), {
    type: 'screenReaderOn',
  });
  assert.deepEqual(parseVoiceCommand('turn off screen reader mode'), {
    type: 'screenReaderOff',
  });
  assert.deepEqual(parseVoiceCommand('read for braille'), {
    type: 'readForBraille',
  });
  assert.deepEqual(parseVoiceCommand('make a braille copy'), {
    type: 'readForBraille',
  });
  assert.deepEqual(parseVoiceCommand('show braille'), {
    type: 'showBraille',
  });
  assert.deepEqual(parseVoiceCommand('braille display'), {
    type: 'showBraille',
  });
  assert.deepEqual(parseVoiceCommand('pan braille forward'), {
    type: 'braillePanForward',
  });
  assert.deepEqual(parseVoiceCommand('pan braille back'), {
    type: 'braillePanBack',
  });
  assert.deepEqual(parseVoiceCommand('route to braille cell five'), {
    type: 'brailleRouteToCell',
    cell: 5,
  });
  assert.deepEqual(parseVoiceCommand('route to cell 12'), {
    type: 'brailleRouteToCell',
    cell: 12,
  });
});

test('unknown commands stay unknown', () => {
  const intent = parseVoiceCommand('make me a sandwich');
  assert.equal(intent.type, 'unknown');
  if (intent.type === 'unknown') {
    assert.equal(intent.raw, 'make me a sandwich');
  }
  assert.equal(parseVoiceCommand('').type, 'unknown');
  assert.equal(parseVoiceCommand('   ').type, 'unknown');
});

test('rename intents', () => {
  assert.deepEqual(parseVoiceCommand('rename this to sign in'), {
    type: 'renameSymbol',
    newName: 'sign in',
  });
  assert.deepEqual(parseVoiceCommand('rename to signin'), {
    type: 'renameSymbol',
    newName: 'signin',
  });
  assert.deepEqual(parseVoiceCommand('rename symbol to signin'), {
    type: 'renameSymbol',
    newName: 'signin',
  });
  assert.deepEqual(parseVoiceCommand('rename login to signin'), {
    type: 'renameSymbol',
    newName: 'signin',
    expectedOldName: 'login',
  });
  // A bare "rename" with no new name is not a rename.
  assert.equal(parseVoiceCommand('rename').type, 'unknown');
});

test('extract function intents', () => {
  assert.deepEqual(parseVoiceCommand('extract function'), {
    type: 'extractFunction',
  });
  assert.deepEqual(parseVoiceCommand('extract this into a function'), {
    type: 'extractFunction',
  });
  assert.deepEqual(parseVoiceCommand('extract selection into function'), {
    type: 'extractFunction',
  });
  assert.deepEqual(parseVoiceCommand('extract function called validate user'), {
    type: 'extractFunction',
    name: 'validate user',
  });
});

test('refactor intents: format, organize imports, quick fixes', () => {
  assert.deepEqual(parseVoiceCommand('format document'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('format this file'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('format'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('fix the formatting'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('format selection'), { type: 'formatSelection' });
  assert.deepEqual(parseVoiceCommand('format the selected code'), {
    type: 'formatSelection',
  });
  assert.deepEqual(parseVoiceCommand('organize imports'), { type: 'organizeImports' });
  assert.deepEqual(parseVoiceCommand('organise imports'), { type: 'organizeImports' });
  assert.deepEqual(parseVoiceCommand('sort imports'), { type: 'organizeImports' });
  assert.deepEqual(parseVoiceCommand('remove unused imports'), {
    type: 'organizeImports',
  });
  assert.deepEqual(parseVoiceCommand('list quick fixes'), { type: 'listQuickFixes' });
  assert.deepEqual(parseVoiceCommand('what quick fixes are there'), {
    type: 'listQuickFixes',
  });
  assert.deepEqual(parseVoiceCommand('apply quick fix 2'), {
    type: 'applyQuickFix',
    choice: 2,
  });
  assert.deepEqual(parseVoiceCommand('apply quick fix number two'), {
    type: 'applyQuickFix',
    choice: 2,
  });
  assert.deepEqual(parseVoiceCommand('apply the first quick fix'), {
    type: 'applyQuickFix',
    choice: 'first',
  });
  assert.deepEqual(parseVoiceCommand('apply quick fix add missing import'), {
    type: 'applyQuickFix',
    choice: 'add missing import',
  });
  assert.deepEqual(parseVoiceCommand('apply quick fix'), { type: 'applyQuickFix' });
  assert.deepEqual(parseVoiceCommand('confirm quick fix'), { type: 'confirmQuickFix' });
  assert.deepEqual(parseVoiceCommand('cancel quick fix'), { type: 'cancelQuickFix' });
  assert.deepEqual(parseVoiceCommand('yes rename'), { type: 'confirmRename' });
  assert.deepEqual(parseVoiceCommand("don't rename"), { type: 'cancelRename' });
  // With nothing pending, "confirm rename" keeps its long-standing
  // file-operation meaning; a pending symbol preview claims it first
  // (see the pending test below).
  assert.deepEqual(parseVoiceCommand('confirm rename'), {
    type: 'confirmFileOperation',
  });
  // Renaming a file is still a file operation, never a symbol rename.
  assert.deepEqual(parseVoiceCommand('rename this file to login'), {
    type: 'renameFile',
    newName: 'login',
  });
});

test('bare yes/no answer a pending rename and quick-fix preview', () => {
  try {
    setPendingConfirm('renameSymbol');
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmRename' });
    assert.deepEqual(parseVoiceCommand('rename it'), { type: 'confirmRename' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelRename' });
    assert.deepEqual(parseVoiceCommand("don't rename it"), { type: 'cancelRename' });
    setPendingConfirm('quickFixChoice');
    // Choosing from the list is a number or ordinal, not a yes.
    assert.deepEqual(parseVoiceCommand('two'), { type: 'applyQuickFix', choice: 2 });
    assert.deepEqual(parseVoiceCommand('second'), {
      type: 'applyQuickFix',
      choice: 'second',
    });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelQuickFix' });
    setPendingConfirm('quickFix');
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmQuickFix' });
    assert.deepEqual(parseVoiceCommand('apply it'), { type: 'confirmQuickFix' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelQuickFix' });
  } finally {
    clearAllPendingConfirms();
  }
});

test('refactor voice commands work in hindi and hinglish', () => {
  assert.deepEqual(parseVoiceCommand('फाइल फॉर्मेट करो'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('file format karo'), { type: 'formatDocument' });
  assert.deepEqual(parseVoiceCommand('चयन फॉर्मेट करो'), { type: 'formatSelection' });
  assert.deepEqual(parseVoiceCommand('selection format karo'), {
    type: 'formatSelection',
  });
  assert.deepEqual(parseVoiceCommand('इंपोर्ट ठीक करो'), { type: 'organizeImports' });
  assert.deepEqual(parseVoiceCommand('import theek karo'), { type: 'organizeImports' });
  assert.deepEqual(parseVoiceCommand('unused imports hatao'), {
    type: 'organizeImports',
  });
  assert.deepEqual(parseVoiceCommand('क्विक फिक्स बताओ'), { type: 'listQuickFixes' });
  assert.deepEqual(parseVoiceCommand('quick fix batao'), { type: 'listQuickFixes' });
  assert.deepEqual(parseVoiceCommand('इसका नाम signin रखो'), {
    type: 'renameSymbol',
    newName: 'signin',
  });
  assert.deepEqual(parseVoiceCommand('login का नाम signin रखो'), {
    type: 'renameSymbol',
    newName: 'signin',
    expectedOldName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('iska naam sign in rakho'), {
    type: 'renameSymbol',
    newName: 'sign in',
  });
  assert.deepEqual(parseVoiceCommand('login ka naam signin rakho'), {
    type: 'renameSymbol',
    newName: 'signin',
    expectedOldName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('क्विक फिक्स 2 लगाओ'), {
    type: 'applyQuickFix',
    choice: 2,
  });
  assert.deepEqual(parseVoiceCommand('दूसरा क्विक फिक्स लगाओ'), {
    type: 'applyQuickFix',
    choice: 'दूसरा',
  });
  assert.deepEqual(parseVoiceCommand('dusra quick fix lagao'), {
    type: 'applyQuickFix',
    choice: 'dusra',
  });
  assert.deepEqual(parseVoiceCommand('quick fix do lagao'), {
    type: 'applyQuickFix',
    choice: 2,
  });
  assert.deepEqual(parseVoiceCommand('हाँ नाम बदलो'), { type: 'confirmRename' });
  assert.deepEqual(parseVoiceCommand('naam mat badlo'), { type: 'cancelRename' });
  assert.deepEqual(parseVoiceCommand('हाँ फिक्स लगाओ'), { type: 'confirmQuickFix' });
  assert.deepEqual(parseVoiceCommand('fix mat lagao'), { type: 'cancelQuickFix' });
  try {
    setPendingConfirm('renameSymbol');
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmRename' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelRename' });
    setPendingConfirm('quickFixChoice');
    assert.deepEqual(parseVoiceCommand('दो'), { type: 'applyQuickFix', choice: 2 });
    assert.deepEqual(parseVoiceCommand('pehla'), {
      type: 'applyQuickFix',
      choice: 'pehla',
    });
    setPendingConfirm('quickFix');
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmQuickFix' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelQuickFix' });
  } finally {
    clearAllPendingConfirms();
  }
});

test('find and replace intents', () => {
  assert.deepEqual(parseVoiceCommand('find all login'), {
    type: 'findAll',
    text: 'login',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('find all token in this file'), {
    type: 'findAll',
    text: 'token',
    scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('find all token in workspace'), {
    type: 'findAll',
    text: 'token',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('replace token with auth token'), {
    type: 'replace',
    from: 'token',
    to: 'auth token',
    scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('replace token with auth token in workspace'), {
    type: 'replace',
    from: 'token',
    to: 'auth token',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('confirm replace'), {
    type: 'confirmReplace',
  });
  assert.deepEqual(parseVoiceCommand('cancel replace'), {
    type: 'cancelReplace',
  });
  // "find all" with no text is not a search.
  assert.equal(parseVoiceCommand('find all').type, 'unknown');
});

test('voice search: walk matches and count them', () => {
  assert.deepEqual(parseVoiceCommand('next match'), { type: 'nextMatch' });
  assert.deepEqual(parseVoiceCommand('go to the next match'), { type: 'nextMatch' });
  assert.deepEqual(parseVoiceCommand('previous match'), { type: 'prevMatch' });
  assert.deepEqual(parseVoiceCommand('prev match'), { type: 'prevMatch' });
  assert.deepEqual(parseVoiceCommand('first match'), { type: 'firstMatch' });
  assert.deepEqual(parseVoiceCommand('last match'), { type: 'lastMatch' });
  assert.deepEqual(parseVoiceCommand('how many matches'), { type: 'countMatches' });
  assert.deepEqual(parseVoiceCommand('count matches'), { type: 'countMatches' });
  assert.deepEqual(parseVoiceCommand('how many matches for login'), {
    type: 'countMatches', text: 'login',
  });
  assert.deepEqual(parseVoiceCommand('how many matches for login in this file'), {
    type: 'countMatches', text: 'login', scope: 'file',
  });
  assert.deepEqual(
    parseVoiceCommand('how many times does login appear in the workspace'),
    { type: 'countMatches', text: 'login', scope: 'workspace' },
  );
  // Bare find/search is this file (Ctrl+F); find all is the workspace.
  assert.deepEqual(parseVoiceCommand('find login'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('search for login in workspace'), {
    type: 'findAll', text: 'login', scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('replace all token with auth'), {
    type: 'replace', from: 'token', to: 'auth', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('replace token with auth everywhere'), {
    type: 'replace', from: 'token', to: 'auth', scope: 'workspace',
  });
  // Neighbours are not swallowed: symbol jump and usages still win.
  assert.equal(parseVoiceCommand('find symbol parseNumber').type, 'goToSymbol');
  assert.equal(parseVoiceCommand('find usages').type, 'findUsages');
  // A negated replace never starts one.
  assert.notEqual(parseVoiceCommand("don't replace token with auth").type, 'replace');
});

test('voice search works in hindi and hinglish', () => {
  assert.deepEqual(parseVoiceCommand('अगला मैच'), { type: 'nextMatch' });
  assert.deepEqual(parseVoiceCommand('पिछला मैच'), { type: 'prevMatch' });
  assert.deepEqual(parseVoiceCommand('पहला मैच'), { type: 'firstMatch' });
  assert.deepEqual(parseVoiceCommand('आखिरी मैच'), { type: 'lastMatch' });
  assert.deepEqual(parseVoiceCommand('कितने मैच हैं'), { type: 'countMatches' });
  assert.deepEqual(parseVoiceCommand('login कितनी बार है'), {
    type: 'countMatches', text: 'login',
  });
  assert.deepEqual(parseVoiceCommand('इस फ़ाइल में login ढूंढो'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  // A project-scoped Hindi search is the workspace search, answered
  // in Hindi (workspaceSearchVoice.test.ts covers the family).
  assert.deepEqual(parseVoiceCommand('पूरे प्रोजेक्ट में login ढूंढो'), {
    type: 'searchWorkspace', text: 'login', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('login को signin से बदलो'), {
    type: 'replace', from: 'login', to: 'signin', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('हाँ बदल दो'), { type: 'confirmReplace' });
  assert.deepEqual(parseVoiceCommand('मत बदलो'), { type: 'cancelReplace' });
  assert.deepEqual(parseVoiceCommand('agla match'), { type: 'nextMatch' });
  assert.deepEqual(parseVoiceCommand('pichhla match'), { type: 'prevMatch' });
  assert.deepEqual(parseVoiceCommand('kitne match hain'), { type: 'countMatches' });
  assert.deepEqual(parseVoiceCommand('login kitni baar hai'), {
    type: 'countMatches', text: 'login',
  });
  assert.deepEqual(parseVoiceCommand('login is file mein dhoondho'), {
    type: 'findAll', text: 'login', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('poore project mein login dhoondho'), {
    type: 'searchWorkspace', text: 'login', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('login ko signin se badlo'), {
    type: 'replace', from: 'login', to: 'signin', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('poore project mein login ko signin se badlo'), {
    type: 'replace', from: 'login', to: 'signin', scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('haan badal do'), { type: 'confirmReplace' });
  assert.deepEqual(parseVoiceCommand('mat badlo'), { type: 'cancelReplace' });
  // A Hindi negation is never a replace.
  assert.equal(parseVoiceCommand('login ko signin se mat badlo').type, 'unknown');
});

test('bare yes/no answer a pending replace preview', () => {
  try {
    setPendingConfirm('replace');
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmReplace' });
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmReplace' });
    assert.deepEqual(parseVoiceCommand('yes replace it'), { type: 'confirmReplace' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelReplace' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelReplace' });
    assert.deepEqual(parseVoiceCommand("don't replace it"), { type: 'cancelReplace' });
  } finally {
    clearAllPendingConfirms();
  }
  // With nothing pending, the app-builder meaning returns.
  assert.deepEqual(parseVoiceCommand('yes replace it'), { type: 'confirmAppBuild' });
});

test('select intents', () => {
  assert.deepEqual(parseVoiceCommand('select the next 5 lines'), {
    type: 'selectLines',
    direction: 'next',
    count: 5,
  });
  assert.deepEqual(parseVoiceCommand('select previous 3 lines'), {
    type: 'selectLines',
    direction: 'previous',
    count: 3,
  });
  assert.deepEqual(parseVoiceCommand('select the next five lines'), {
    type: 'selectLines',
    direction: 'next',
    count: 5,
  });
  assert.deepEqual(parseVoiceCommand('select next line'), {
    type: 'selectLines',
    direction: 'next',
    count: 1,
  });
  assert.deepEqual(parseVoiceCommand('select all occurrences of login'), {
    type: 'selectOccurrences',
    text: 'login',
  });
});

test('snippet intents', () => {
  assert.deepEqual(parseVoiceCommand('insert a for loop'), {
    type: 'insertSnippet',
    kind: 'forLoop',
  });
  assert.deepEqual(parseVoiceCommand('insert a react component'), {
    type: 'insertSnippet',
    kind: 'reactComponent',
  });
  assert.deepEqual(parseVoiceCommand('insert a react component called user card'), {
    type: 'insertSnippet',
    kind: 'reactComponent',
    name: 'user card',
  });
  assert.deepEqual(parseVoiceCommand('insert a function'), {
    type: 'insertSnippet',
    kind: 'function',
  });
  assert.deepEqual(parseVoiceCommand('insert a function called login'), {
    type: 'insertSnippet',
    kind: 'function',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('insert a class'), {
    type: 'insertSnippet',
    kind: 'class',
  });
  // A loop over a collection is codegen, not a bare snippet.
  assert.deepEqual(parseVoiceCommand('add a for loop over users'), {
    type: 'generateCode',
    request: 'add a for loop over users',
  });
  // Plain "insert …" that is not a snippet stays dictation.
  assert.deepEqual(parseVoiceCommand('insert hello world'), {
    type: 'dictate',
    text: 'hello world',
  });
});
test('parseCondition turns spoken comparisons into expressions', () => {
  assert.equal(parseCondition('count is over 10'), 'count > 10');
  assert.equal(parseCondition('count is over ten'), 'count > 10');
  assert.equal(parseCondition('count is greater than 5'), 'count > 5');
  assert.equal(parseCondition('x is less than 3'), 'x < 3');
  assert.equal(parseCondition('x is under 3'), 'x < 3');
  assert.equal(parseCondition('x equals y'), 'x === y');
  assert.equal(parseCondition('status is equal to ready'), 'status === ready');
  assert.equal(parseCondition('count is 10'), 'count === 10');
  assert.equal(parseCondition('count is not 0'), 'count !== 0');
  assert.equal(parseCondition('count is at least 10'), 'count >= 10');
  assert.equal(parseCondition('count is at most 10'), 'count <= 10');
  assert.equal(parseCondition('done'), 'done');
  assert.equal(parseCondition(''), undefined);
});

test('test-results intents', () => {
  assert.deepEqual(parseVoiceCommand('which tests failed'), {
    type: 'readTestResults',
  });
  assert.deepEqual(parseVoiceCommand('which tests failed and why'), {
    type: 'readTestResults',
  });
  assert.deepEqual(parseVoiceCommand('what tests failed'), {
    type: 'readTestResults',
  });
  assert.deepEqual(parseVoiceCommand('read test results'), {
    type: 'readTestResults',
  });
});

test('diff-review intents', () => {
  assert.deepEqual(parseVoiceCommand('review changes'), {
    type: 'reviewDiff',
  });
  assert.deepEqual(parseVoiceCommand('review the diff'), {
    type: 'reviewDiff',
  });
  assert.deepEqual(parseVoiceCommand('next change'), { type: 'nextDiffHunk' });
  assert.deepEqual(parseVoiceCommand('previous change'), {
    type: 'prevDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('approve this change'), {
    type: 'approveDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('approve this hunk'), {
    type: 'approveDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('keep this change'), {
    type: 'approveDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('undo this change'), {
    type: 'undoDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('undo this hunk'), {
    type: 'undoDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('revert this change'), {
    type: 'undoDiffHunk',
  });
  // "what changed" stays git status, not diff review.
  assert.deepEqual(parseVoiceCommand('what changed'), { type: 'gitStatus' });
});

test('session recap, undo/redo, undo history and repeat intents', () => {
  for (const phrase of [
    'what did i do',
    'what have i done so far',
    'session recap',
    'recap my session',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'sessionRecap' }, phrase);
  }
  for (const phrase of ['undo', 'undo that', 'undo my last edit', 'take that back']) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'undoEdit' }, phrase);
  }
  for (const phrase of ['redo', 'redo that', 'bring that back']) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'redoEdit' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('undo history'), { type: 'undoHistory' });
  assert.deepEqual(parseVoiceCommand('what can i undo'), { type: 'undoHistory' });
  for (const phrase of [
    'repeat that',
    'say that again',
    'what did you say',
    'repeat last announcement',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'repeatAnnouncement' },
      phrase,
    );
  }
  // Diff-review undo is untouched by editor undo.
  assert.deepEqual(parseVoiceCommand('undo this change'), {
    type: 'undoDiffHunk',
  });
  // Hindi + Hinglish equivalents (table test covers every entry too).
  assert.deepEqual(parseVoiceCommand('मैंने क्या किया'), { type: 'sessionRecap' });
  assert.deepEqual(parseVoiceCommand('maine kya kiya'), { type: 'sessionRecap' });
  assert.deepEqual(parseVoiceCommand('वापस लो'), { type: 'undoEdit' });
  assert.deepEqual(parseVoiceCommand('wapas lo'), { type: 'undoEdit' });
  assert.deepEqual(parseVoiceCommand('रीडू करो'), { type: 'redoEdit' });
  assert.deepEqual(parseVoiceCommand('redo karo'), { type: 'redoEdit' });
  assert.deepEqual(parseVoiceCommand('फिर से बोलो'), {
    type: 'repeatAnnouncement',
  });
  assert.deepEqual(parseVoiceCommand('phir se bolo'), {
    type: 'repeatAnnouncement',
  });
  assert.deepEqual(parseVoiceCommand('अनडू हिस्ट्री'), { type: 'undoHistory' });
});

test('muse review and fix intents', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('review this file with Muse'), {
    type: 'reviewFileWithMuse',
  });
  assert.deepEqual(parseVoiceCommand('review this file'), {
    type: 'reviewFileWithMuse',
  });
  assert.deepEqual(parseVoiceCommand('ask Muse to review this file'), {
    type: 'reviewFileWithMuse',
  });
  // File review stays file review, not diff review.
  assert.deepEqual(parseVoiceCommand('review the file'), {
    type: 'reviewFileWithMuse',
  });
  assert.deepEqual(parseVoiceCommand('suggest a fix'), { type: 'suggestFix' });
  assert.deepEqual(parseVoiceCommand('suggest a fix with Muse'), {
    type: 'suggestFix',
  });
  assert.deepEqual(parseVoiceCommand('how do I fix this'), {
    type: 'suggestFix',
  });
  assert.deepEqual(parseVoiceCommand('confirm fix'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('apply the fix'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('yes fix it'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('cancel fix'), { type: 'cancelFix' });
  assert.deepEqual(parseVoiceCommand("don't apply the fix"), {
    type: 'cancelFix',
  });
});

test('voice GitHub intents', () => {
  assert.deepEqual(parseVoiceCommand('create a pull request'), {
    type: 'createPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('create pull request'), {
    type: 'createPullRequest',
  });
  assert.deepEqual(
    parseVoiceCommand('title it voice github end to end'),
    { type: 'setPrTitle', title: 'voice github end to end' },
  );
  assert.deepEqual(
    parseVoiceCommand('title the pull request voice github end to end'),
    { type: 'setPrTitle', title: 'voice github end to end' },
  );
  assert.deepEqual(
    parseVoiceCommand('describe it as lets me review pull requests by voice'),
    {
      type: 'setPrDescription',
      description: 'lets me review pull requests by voice',
    },
  );
  assert.deepEqual(parseVoiceCommand('confirm pull request'), {
    type: 'confirmPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('create it'), {
    type: 'confirmPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('cancel the pull request'), {
    type: 'cancelPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('review the pull request'), {
    type: 'reviewPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('review this pull request'), {
    type: 'reviewPullRequest',
  });
  assert.deepEqual(parseVoiceCommand('review pull request 42'), {
    type: 'reviewPullRequest',
    number: 42,
  });
  assert.deepEqual(parseVoiceCommand('review pull request number twelve'), {
    type: 'reviewPullRequest',
    number: 12,
  });
  assert.deepEqual(parseVoiceCommand('resolve the conflict'), {
    type: 'resolveConflict',
  });
  assert.deepEqual(parseVoiceCommand('resolve the conflict keep ours'), {
    type: 'resolveConflict',
    choice: 'ours',
  });
  assert.deepEqual(
    parseVoiceCommand('resolve conflict in src/auth.ts keep both'),
    { type: 'resolveConflict', choice: 'both', file: 'src/auth.ts' },
  );
  assert.deepEqual(parseVoiceCommand('keep theirs'), {
    type: 'resolveConflictChoice',
    choice: 'theirs',
  });
  assert.deepEqual(parseVoiceCommand('use both'), {
    type: 'resolveConflictChoice',
    choice: 'both',
  });
  assert.deepEqual(parseVoiceCommand('merge the pull request'), {
    type: 'mergePullRequest',
  });
  assert.deepEqual(parseVoiceCommand('set github token'), {
    type: 'setGitHubToken',
  });
  assert.deepEqual(parseVoiceCommand('clear github token'), {
    type: 'clearGitHubToken',
  });
  assert.deepEqual(parseVoiceCommand('set gradium api key'), {
    type: 'setGradiumApiKey',
  });
  assert.deepEqual(parseVoiceCommand('set my gradium key'), {
    type: 'setGradiumApiKey',
  });
  assert.deepEqual(parseVoiceCommand('clear gradium api key'), {
    type: 'clearGradiumApiKey',
  });
  assert.deepEqual(parseVoiceCommand('remove gradium key'), {
    type: 'clearGradiumApiKey',
  });
  // Local diff review is untouched by the PR phrases.
  assert.deepEqual(parseVoiceCommand('review changes'), {
    type: 'reviewDiff',
  });
  assert.deepEqual(parseVoiceCommand('next hunk'), { type: 'nextDiffHunk' });
});

test('conditional breakpoint intents', () => {
  assert.deepEqual(parseVoiceCommand('break when count is over 10'), {
    type: 'setConditionalBreakpoint',
    condition: 'count > 10',
  });
  assert.deepEqual(parseVoiceCommand('stop here only when count is over 10'), {
    type: 'setConditionalBreakpoint',
    condition: 'count > 10',
  });
  assert.deepEqual(parseVoiceCommand('set a breakpoint when x equals y'), {
    type: 'setConditionalBreakpoint',
    condition: 'x === y',
  });
  assert.deepEqual(parseVoiceCommand('list conditional breakpoints'), {
    type: 'listConditionalBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('remove the condition'), {
    type: 'removeBreakpointCondition',
  });
  // Plain breakpoints are untouched by the conditional forms.
  assert.deepEqual(parseVoiceCommand('set a breakpoint on this line'), {
    type: 'setBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('list breakpoints'), {
    type: 'listBreakpoints',
  });
});
test('macro management intents', () => {
  assert.deepEqual(parseVoiceCommand('teach me a command'), {
    type: 'teachCommand',
  });
  assert.deepEqual(parseVoiceCommand('teach me'), { type: 'teachCommand' });
  assert.deepEqual(
    parseVoiceCommand('when I say ship it, do commit with message tidy up then push'),
    {
      type: 'teachMacro',
      phrase: 'ship it',
      actionsText: 'commit with message tidy up then push',
    },
  );
  assert.deepEqual(
    parseVoiceCommand('teach me a command when I say wrap up, do save then close'),
    {
      type: 'teachMacro',
      phrase: 'wrap up',
      actionsText: 'save then close',
    },
  );
  assert.deepEqual(parseVoiceCommand('what are my commands'), {
    type: 'listMacros',
  });
  assert.deepEqual(parseVoiceCommand('list my commands'), {
    type: 'listMacros',
  });
  assert.deepEqual(parseVoiceCommand('forget my command ship it'), {
    type: 'forgetMacro',
    phrase: 'ship it',
  });
  assert.deepEqual(parseVoiceCommand('delete command wrap up'), {
    type: 'forgetMacro',
    phrase: 'wrap up',
  });
});
test('settings sync intents', () => {
  assert.deepEqual(parseVoiceCommand('export my settings'), {
    type: 'exportSettings',
  });
  assert.deepEqual(parseVoiceCommand('export settings'), {
    type: 'exportSettings',
  });
  assert.deepEqual(parseVoiceCommand('save my settings to a file'), {
    type: 'exportSettings',
  });
  assert.deepEqual(parseVoiceCommand('import my settings'), {
    type: 'importSettings',
  });
  assert.deepEqual(parseVoiceCommand('import settings'), {
    type: 'importSettings',
  });
  assert.deepEqual(parseVoiceCommand('load my settings from a file'), {
    type: 'importSettings',
  });
});

test('taught phrases run only after built-ins, and never shadow them', () => {
  const macros = [{ phrase: 'ship it' }, { phrase: 'save' }];
  assert.deepEqual(parseVoiceCommand('ship it', macros), {
    type: 'runMacro',
    phrase: 'ship it',
  });
  assert.deepEqual(parseVoiceCommand('Ship it.', macros), {
    type: 'runMacro',
    phrase: 'ship it',
  });
  // "save" is a built-in even though it was also taught — built-ins win.
  assert.deepEqual(parseVoiceCommand('save', macros), { type: 'save' });
  // Without the macro list, a taught phrase is unknown.
  assert.equal(parseVoiceCommand('ship it').type, 'unknown');
  assert.equal(parseVoiceCommand('ship it now', macros).type, 'unknown');
});

test('ask-the-codebase intents keep the whole question', () => {
  assert.deepEqual(parseVoiceCommand('ask the codebase where do we handle login'), {
    type: 'askCodebase',
    question: 'where do we handle login',
  });
  assert.deepEqual(parseVoiceCommand('ask codebase how do we validate tokens'), {
    type: 'askCodebase',
    question: 'how do we validate tokens',
  });
  assert.deepEqual(parseVoiceCommand('where do we handle login'), {
    type: 'askCodebase',
    question: 'where do we handle login',
  });
  assert.deepEqual(parseVoiceCommand('where is login handled'), {
    type: 'askCodebase',
    question: 'where is login handled',
  });
  assert.deepEqual(parseVoiceCommand('how do we store sessions'), {
    type: 'askCodebase',
    question: 'how do we store sessions',
  });
  assert.deepEqual(parseVoiceCommand('how does authentication work'), {
    type: 'askCodebase',
    question: 'how does authentication work',
  });
  assert.deepEqual(parseVoiceCommand('what does auth do'), {
    type: 'askCodebase',
    question: 'what does auth do',
  });
  // "where is this used" stays a usage search, not a codebase question.
  assert.deepEqual(parseVoiceCommand('where is this used'), { type: 'findUsages' });
  assert.deepEqual(parseVoiceCommand('where is login used'), {
    type: 'findUsages',
    name: 'login',
  });
});

test('walk-the-repo and describe-file intents', () => {
  for (const phrase of [
    'walk me through this repo',
    'walk me through the repo',
    'explain this repo',
    'give me a tour of the repo',
    'how is this repo organized',
    'what is in this repo',
    'repo overview',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'walkRepo' }, phrase);
  }
  for (const phrase of [
    'what does this file do',
    'what does this file contain',
    'explain this file',
    'what is this file for',
    'summarize this file',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'describeFile' }, phrase);
  }
  // "what does this do" stays a function explanation.
  assert.deepEqual(parseVoiceCommand('what does this do'), { type: 'explainFunction' });
});

test('go-there follow-up and dismiss intents', () => {
  clearAllPendingConfirms();
  for (const phrase of [
    'go there',
    'take me there',
    'yes go there',
    'yes',
    'yes please',
    'show me',
    'show me the code',
    'take me to it',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'goThere' }, phrase);
  }
  for (const phrase of ['no', 'no thanks', 'never mind', 'cancel', "don't go there"]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'dismissPending' }, phrase);
  }
  // "yes replace" stays a replace confirmation, not a bare yes.
  assert.deepEqual(parseVoiceCommand('yes replace'), { type: 'confirmReplace' });
});

test('app-builder intents: every template by voice', () => {
  assert.deepEqual(parseVoiceCommand('build me a login page'), {
    type: 'buildApp',
    template: 'login',
  });
  assert.deepEqual(parseVoiceCommand('build a login page'), {
    type: 'buildApp',
    template: 'login',
  });
  assert.deepEqual(parseVoiceCommand('create a sign up form'), {
    type: 'buildApp',
    template: 'signup',
  });
  assert.deepEqual(parseVoiceCommand('make a signup form'), {
    type: 'buildApp',
    template: 'signup',
  });
  assert.deepEqual(parseVoiceCommand('build a contact form'), {
    type: 'buildApp',
    template: 'form',
  });
  assert.deepEqual(parseVoiceCommand('build me a navbar'), {
    type: 'buildApp',
    template: 'navbar',
  });
  assert.deepEqual(parseVoiceCommand('generate a navigation bar'), {
    type: 'buildApp',
    template: 'navbar',
  });
  assert.deepEqual(parseVoiceCommand('build a dashboard'), {
    type: 'buildApp',
    template: 'dashboard',
  });
  assert.deepEqual(parseVoiceCommand('please build me a login page.'), {
    type: 'buildApp',
    template: 'login',
  });
});

test('app-builder intents never swallow neighbouring commands', () => {
  // The plain build task, code generation and dictation are untouched.
  assert.deepEqual(parseVoiceCommand('build'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('build the project'), { type: 'build' });
  assert.deepEqual(parseVoiceCommand('build me a to-do list').type, 'unknown');
  assert.deepEqual(parseVoiceCommand('make a function called login'), {
    type: 'generateCode',
    request: 'make a function called login',
  });
  assert.deepEqual(parseVoiceCommand('create a class called user'), {
    type: 'generateCode',
    request: 'create a class called user',
  });
  assert.deepEqual(parseVoiceCommand('build me a sandwich').type, 'unknown');
});

test('app-builder walkthrough and overwrite confirm intents', () => {
  assert.deepEqual(parseVoiceCommand('what did you just build'), {
    type: 'describeLastBuild',
  });
  assert.deepEqual(parseVoiceCommand('what did you build'), {
    type: 'describeLastBuild',
  });
  assert.deepEqual(parseVoiceCommand('describe what you built'), {
    type: 'describeLastBuild',
  });
  assert.deepEqual(parseVoiceCommand('yes, replace it'), {
    type: 'confirmAppBuild',
  });
  assert.deepEqual(parseVoiceCommand('replace it'), {
    type: 'confirmAppBuild',
  });
  assert.deepEqual(parseVoiceCommand('yes replace them'), {
    type: 'confirmAppBuild',
  });
  assert.deepEqual(parseVoiceCommand('no, keep it'), {
    type: 'cancelAppBuild',
  });
  assert.deepEqual(parseVoiceCommand('keep them'), {
    type: 'cancelAppBuild',
  });
  assert.deepEqual(parseVoiceCommand("don't replace it"), {
    type: 'cancelAppBuild',
  });
  // Bare "yes" stays out of the app-builder confirm: with nothing
  // pending it is the pair programmer's "go there", never a build
  // confirm — and it must not swallow a pending replace confirm.
  assert.deepEqual(parseVoiceCommand('yes replace'), {
    type: 'confirmReplace',
  });
  assert.deepEqual(parseVoiceCommand("don't replace"), {
    type: 'cancelReplace',
  });
  assert.equal(parseVoiceCommand('yes').type, 'goThere');
});
test('web preview reader intents', () => {
  assert.deepEqual(parseVoiceCommand('read this page'), { type: 'readPage' });
  assert.deepEqual(parseVoiceCommand('preview this page'), { type: 'readPage' });
  assert.deepEqual(parseVoiceCommand("what's on this page"), { type: 'readPage' });
  assert.deepEqual(parseVoiceCommand('read this page http://localhost:3000/'), {
    type: 'readPage',
    url: 'http://localhost:3000/',
  });
  assert.deepEqual(parseVoiceCommand('preview https://example.com/docs'), {
    type: 'readPage',
    url: 'https://example.com/docs',
  });
  assert.deepEqual(parseVoiceCommand('read this page example.com'), {
    type: 'readPage',
    url: 'http://example.com',
  });
  assert.deepEqual(parseVoiceCommand('preview localhost:5173'), {
    type: 'readPage',
    url: 'http://localhost:5173',
  });
  assert.deepEqual(parseVoiceCommand('read the headings'), { type: 'readPageHeadings' });
  assert.deepEqual(parseVoiceCommand('what buttons are there'), { type: 'readPageButtons' });
  assert.deepEqual(parseVoiceCommand('read the links'), { type: 'readPageLinks' });
  assert.deepEqual(parseVoiceCommand('which images are missing alt text'), {
    type: 'readPageMissingAlt',
  });
});

test('pending Muse fix claims bare yes/no instead of pair/TDD defaults', () => {
  clearAllPendingConfirms();
  setPendingConfirm('museFix');
  assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('yes apply it'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('go ahead'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelFix' });
  assert.deepEqual(parseVoiceCommand('never mind'), { type: 'cancelFix' });
  assert.deepEqual(parseVoiceCommand('cancel'), { type: 'cancelFix' });
  clearAllPendingConfirms();
});

test('Hindi yes/no answer pending offers like English yes/no', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'goThere' });
  assert.deepEqual(parseVoiceCommand('haan'), { type: 'goThere' });
  assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'dismissPending' });
  assert.deepEqual(parseVoiceCommand('nahi'), { type: 'dismissPending' });
  setPendingConfirm('tddFix');
  assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'tddConfirmFix' });
  assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'tddCancelFix' });
  setPendingConfirm('museFix');
  assert.deepEqual(parseVoiceCommand('haan'), { type: 'confirmFix' });
  assert.deepEqual(parseVoiceCommand('nahin'), { type: 'cancelFix' });
  clearAllPendingConfirms();
});

test('parseNumber rejects duplicated/malformed number words', () => {
  // A duplicated STT word must not silently become a different number.
  for (const bad of [
    'twenty twenty', 'five five', 'one one', 'hundred hundred',
    'one hundred hundred', 'thousand thousand', 'one thousand thousand',
    'forty forty', 'ek ek', 'sau sau', 'do do', 'tis tis',
    'and five', 'five and', 'one hundred and and five',
    'twenty eleven', 'zero hundred', 'shunya sau',
  ]) {
    assert.equal(parseNumber(bad), undefined, bad);
  }
  // Valid forms keep working, English and Hindi alike.
  assert.equal(parseNumber('one hundred and twenty three'), 123);
  assert.equal(parseNumber('two thousand and five'), 2005);
  assert.equal(parseNumber('twenty one'), 21);
  assert.equal(parseNumber('hundred'), 100);
  assert.equal(parseNumber('thousand'), 1000);
  assert.equal(parseNumber('ek sau taees'), 123);
  assert.equal(parseNumber('do hazaar paanch'), 2005);
  assert.equal(parseNumber('char so'), 400);
  assert.equal(parseNumber('शून्य'), 0);
  assert.equal(parseNumber('shunya'), 0);
  assert.equal(parseNumber('zero'), 0);
});

test('zero is not a line, selection count or PR number', () => {
  for (const cmd of [
    'go to line zero', 'go to line 0', 'line shunya par jao',
    'लाइन शून्य पर जाओ', 'select the next zero lines',
    'select the next 0 lines', 'agli shunya lines chuno',
    'review pull request number zero',
  ]) {
    assert.equal(parseVoiceCommand(cmd).type, 'unknown', cmd);
  }
  assert.deepEqual(parseVoiceCommand('go to line one'), {
    type: 'goToLine', line: 1,
  });
});

test('command scaffolding is not taken as the argument', () => {
  // "commit karo" has no message yet; it must not commit "karo".
  for (const cmd of [
    'commit karo', 'commit with message', 'commit message',
    'checkout karo', 'checkout branch', 'switch to branch',
    'switch branch', 'open file', 'open the file', 'file kholo',
    'फ़ाइल खोलो',
  ]) {
    assert.equal(parseVoiceCommand(cmd).type, 'unknown', cmd);
  }
  // Real arguments still work.
  assert.deepEqual(parseVoiceCommand('commit karo fix bug'), {
    type: 'gitCommit', message: 'fix bug',
  });
  assert.deepEqual(parseVoiceCommand('checkout karo main'), {
    type: 'gitCheckout', branch: 'main',
  });
  assert.deepEqual(parseVoiceCommand('open file auth'), {
    type: 'openFile', name: 'auth',
  });
});

test('Hindi negation inside an open command does not open the file', () => {
  for (const cmd of ['auth mat kholo', 'auth nahi kholo', 'kholo mat auth']) {
    assert.equal(parseVoiceCommand(cmd).type, 'unknown', cmd);
  }
  assert.deepEqual(parseVoiceCommand('auth file kholo'), {
    type: 'openFile', name: 'auth',
  });
});

test('Devanagari object-first open matches the Roman word order', () => {
  assert.deepEqual(parseVoiceCommand('auth फ़ाइल खोलो'), {
    type: 'openFile', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('रीडमी फ़ाइल खोलो'), {
    type: 'openFile', name: 'रीडमी',
  });
  assert.deepEqual(parseVoiceCommand('auth खोलो'), {
    type: 'openFile', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('फ़ाइल auth खोलो'), {
    type: 'openFile', name: 'auth',
  });
  // Table entries and negation still win over the generic pattern.
  assert.deepEqual(parseVoiceCommand('टर्मिनल खोलो'), { type: 'showTerminal' });
  assert.equal(parseVoiceCommand('auth मत खोलो').type, 'unknown');
  assert.equal(parseVoiceCommand('फ़ाइल खोलो').type, 'unknown');
});

test('find/replace accept "in the file" as the file scope', () => {
  assert.deepEqual(parseVoiceCommand('find all foo in the file'), {
    type: 'findAll', text: 'foo', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('replace foo with bar in the file'), {
    type: 'replace', from: 'foo', to: 'bar', scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('replace foo with bar in the workspace'), {
    type: 'replace', from: 'foo', to: 'bar', scope: 'workspace',
  });
});

test('politeness and wake words do not break commands', () => {
  assert.deepEqual(parseVoiceCommand('save please'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('save, please'), { type: 'save' });
  assert.deepEqual(parseVoiceCommand('no please'), { type: 'dismissPending' });
  assert.deepEqual(parseVoiceCommand('cancel replace please'), {
    type: 'cancelReplace',
  });
  assert.deepEqual(parseVoiceCommand('go to line 42 please'), {
    type: 'goToLine', line: 42,
  });
  assert.deepEqual(parseVoiceCommand('hey blind coders, please save'), {
    type: 'save',
  });
  assert.deepEqual(parseVoiceCommand('please please save'), { type: 'save' });
  // Dictated text keeps its "please".
  assert.deepEqual(parseVoiceCommand('type please'), {
    type: 'dictate', text: 'please',
  });
});

test('bookmark intents: add named/unnamed, go to, list, delete', () => {
  assert.deepEqual(parseVoiceCommand('bookmark this line named login start'), {
    type: 'addBookmark', name: 'login start',
  });
  assert.deepEqual(parseVoiceCommand('bookmark this line called login'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('add a bookmark named todo'), {
    type: 'addBookmark', name: 'todo',
  });
  assert.deepEqual(parseVoiceCommand('bookmark login'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('bookmark this line'), { type: 'addBookmark' });
  assert.deepEqual(parseVoiceCommand('add a bookmark here'), { type: 'addBookmark' });
  assert.deepEqual(parseVoiceCommand('go to bookmark login start'), {
    type: 'goToBookmark', name: 'login start',
  });
  assert.deepEqual(parseVoiceCommand('jump to bookmark login'), {
    type: 'goToBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('list bookmarks'), { type: 'listBookmarks' });
  assert.deepEqual(parseVoiceCommand('what bookmarks do i have'), { type: 'listBookmarks' });
  assert.deepEqual(parseVoiceCommand('delete bookmark login'), {
    type: 'deleteBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('remove bookmark named login'), {
    type: 'deleteBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('delete this bookmark'), { type: 'deleteBookmark' });
  // Scaffolding with the name missing is not a bookmark called "named".
  assert.equal(parseVoiceCommand('bookmark this line named').type, 'unknown');
  assert.equal(parseVoiceCommand('go to bookmark').type, 'unknown');
  // Existing neighbours keep their phrases.
  assert.deepEqual(parseVoiceCommand('go to line 42'), { type: 'goToLine', line: 42 });
  assert.deepEqual(parseVoiceCommand('list breakpoints'), { type: 'listBreakpoints' });
  assert.deepEqual(parseVoiceCommand('open file auth'), { type: 'openFile', name: 'auth' });
});

test('clipboard intents: copy line/selection, read, paste propose/confirm/cancel', () => {
  assert.deepEqual(parseVoiceCommand('copy this line'), { type: 'copyLine' });
  assert.deepEqual(parseVoiceCommand('copy current line'), { type: 'copyLine' });
  assert.deepEqual(parseVoiceCommand('copy selection'), { type: 'copySelection' });
  assert.deepEqual(parseVoiceCommand('copy what i selected'), { type: 'copySelection' });
  assert.deepEqual(parseVoiceCommand('copy this'), { type: 'copySelection' });
  assert.deepEqual(parseVoiceCommand('read clipboard'), { type: 'readClipboard' });
  assert.deepEqual(parseVoiceCommand("what's in the clipboard"), { type: 'readClipboard' });
  assert.deepEqual(parseVoiceCommand('what did i copy'), { type: 'readClipboard' });
  assert.deepEqual(parseVoiceCommand('paste clipboard'), { type: 'pasteClipboard' });
  assert.deepEqual(parseVoiceCommand('paste here'), { type: 'pasteClipboard' });
  assert.deepEqual(parseVoiceCommand('confirm paste'), { type: 'confirmPaste' });
  assert.deepEqual(parseVoiceCommand('yes paste it'), { type: 'confirmPaste' });
  assert.deepEqual(parseVoiceCommand('cancel paste'), { type: 'cancelPaste' });
  assert.deepEqual(parseVoiceCommand("don't paste"), { type: 'cancelPaste' });
  // Neighbours: braille copy and read selection keep their phrases.
  assert.deepEqual(parseVoiceCommand('make a braille copy'), { type: 'readForBraille' });
  assert.deepEqual(parseVoiceCommand('read selection'), { type: 'readSelection' });
});

test('hindi bookmark and clipboard phrases route like english', () => {
  // Exact phrases (also covered by the table-driven test above).
  assert.deepEqual(parseVoiceCommand('इस लाइन पर बुकमार्क लगाओ'), { type: 'addBookmark' });
  assert.deepEqual(parseVoiceCommand('बुकमार्क दिखाओ'), { type: 'listBookmarks' });
  assert.deepEqual(parseVoiceCommand('यह लाइन कॉपी करो'), { type: 'copyLine' });
  assert.deepEqual(parseVoiceCommand('चयन कॉपी करो'), { type: 'copySelection' });
  assert.deepEqual(parseVoiceCommand('क्लिपबोर्ड में क्या है'), { type: 'readClipboard' });
  assert.deepEqual(parseVoiceCommand('क्लिपबोर्ड चिपकाओ'), { type: 'pasteClipboard' });
  assert.deepEqual(parseVoiceCommand('पेस्ट मत करो'), { type: 'cancelPaste' });
  assert.deepEqual(parseVoiceCommand('is line par bookmark lagao'), { type: 'addBookmark' });
  assert.deepEqual(parseVoiceCommand('bookmark dikhao'), { type: 'listBookmarks' });
  assert.deepEqual(parseVoiceCommand('yeh line copy karo'), { type: 'copyLine' });
  assert.deepEqual(parseVoiceCommand('clipboard mein kya hai'), { type: 'readClipboard' });
  assert.deepEqual(parseVoiceCommand('paste karo'), { type: 'pasteClipboard' });
  assert.deepEqual(parseVoiceCommand('haan paste karo'), { type: 'confirmPaste' });
  // Parameterized: named add / go to / delete, both scripts.
  assert.deepEqual(parseVoiceCommand('इस लाइन पर बुकमार्क लगाओ नाम login'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('login नाम का बुकमार्क लगाओ'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('bookmark lagao naam login'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('login naam ka bookmark lagao'), {
    type: 'addBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('बुकमार्क login पर जाओ'), {
    type: 'goToBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('login बुकमार्क पर जाओ'), {
    type: 'goToBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('bookmark login par jao'), {
    type: 'goToBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('बुकमार्क login हटाओ'), {
    type: 'deleteBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('bookmark login hatao'), {
    type: 'deleteBookmark', name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('login bookmark hatao'), {
    type: 'deleteBookmark', name: 'login',
  });
  // Unnamed delete stays unnamed; open-by-name is not hijacked.
  assert.deepEqual(parseVoiceCommand('बुकमार्क हटाओ'), { type: 'deleteBookmark' });
  assert.deepEqual(parseVoiceCommand('auth फ़ाइल खोलो'), { type: 'openFile', name: 'auth' });
});

test('bare yes/no answer a pending paste proposal, in english and hindi', () => {
  clearAllPendingConfirms();
  // Nothing pending: yes keeps its long-standing meaning, and
  // "paste it" proposes rather than confirming.
  assert.deepEqual(parseVoiceCommand('yes'), { type: 'goThere' });
  assert.deepEqual(parseVoiceCommand('paste it'), { type: 'pasteClipboard' });
  setPendingConfirm('pasteClipboard');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmPaste' });
    assert.deepEqual(parseVoiceCommand('paste it'), { type: 'confirmPaste' });
    assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'confirmPaste' });
    assert.deepEqual(parseVoiceCommand('haan paste karo'), { type: 'confirmPaste' });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelPaste' });
    assert.deepEqual(parseVoiceCommand('नहीं'), { type: 'cancelPaste' });
    assert.deepEqual(parseVoiceCommand('paste mat karo'), { type: 'cancelPaste' });
    // Unrelated commands still parse while a paste is pending.
    assert.deepEqual(parseVoiceCommand('read this line'), { type: 'readLine' });
  } finally {
    clearAllPendingConfirms();
  }
  // A newer offer replaces the paste as what yes answers.
  setPendingConfirm('pasteClipboard');
  setPendingConfirm('tddFix');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'tddConfirmFix' });
  } finally {
    clearAllPendingConfirms();
  }
});

test('file explorer: list, folders and recent files', () => {
  assert.deepEqual(parseVoiceCommand('list files'), { type: 'listFiles' });
  assert.deepEqual(parseVoiceCommand('what files are in this project'), {
    type: 'listFiles',
  });
  assert.deepEqual(parseVoiceCommand('list files here'), {
    type: 'listFiles',
    here: true,
  });
  assert.deepEqual(parseVoiceCommand("what's in this folder"), {
    type: 'listFiles',
    here: true,
  });
  assert.deepEqual(parseVoiceCommand('list files in src'), {
    type: 'listFiles',
    folder: 'src',
  });
  assert.deepEqual(parseVoiceCommand('list files in the src folder'), {
    type: 'listFiles',
    folder: 'src',
  });
  assert.deepEqual(parseVoiceCommand('list folders'), { type: 'listFolders' });
  assert.deepEqual(parseVoiceCommand('list folders in src'), {
    type: 'listFolders',
    folder: 'src',
  });
  assert.deepEqual(parseVoiceCommand('recent files'), { type: 'recentFiles' });
  assert.deepEqual(parseVoiceCommand('list recent files'), {
    type: 'recentFiles',
  });
  assert.deepEqual(parseVoiceCommand('what files did i open recently'), {
    type: 'recentFiles',
  });
  assert.deepEqual(parseVoiceCommand('open most recent file'), {
    type: 'openRecentFile',
  });
  // Neighbours keep their meanings.
  assert.deepEqual(parseVoiceCommand('list functions'), {
    type: 'listFunctions',
  });
  assert.deepEqual(parseVoiceCommand("what's in this file"), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('open file recent'), {
    type: 'openFile',
    name: 'recent',
  });
});

test('file explorer: create, rename and delete by voice', () => {
  assert.deepEqual(parseVoiceCommand('create file notes.md'), {
    type: 'createFile',
    name: 'notes.md',
  });
  assert.deepEqual(parseVoiceCommand('create a new file called my notes dot md'), {
    type: 'createFile',
    name: 'my-notes.md',
  });
  assert.deepEqual(
    parseVoiceCommand('make a file named src slash helper dot ts'),
    { type: 'createFile', name: 'src/helper.ts' },
  );
  assert.deepEqual(parseVoiceCommand('create file'), {
    type: 'createFile',
    name: '',
  });
  assert.deepEqual(parseVoiceCommand('rename file auth to login'), {
    type: 'renameFile',
    name: 'auth',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('rename this file to login'), {
    type: 'renameFile',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('rename auth file to login dot ts'), {
    type: 'renameFile',
    name: 'auth',
    newName: 'login.ts',
  });
  // Symbol rename is untouched.
  assert.deepEqual(parseVoiceCommand('rename this to signin'), {
    type: 'renameSymbol',
    newName: 'signin',
  });
  assert.deepEqual(parseVoiceCommand('delete file auth'), {
    type: 'deleteFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('delete this file'), { type: 'deleteFile' });
  assert.deepEqual(parseVoiceCommand('remove the file old notes'), {
    type: 'deleteFile',
    name: 'old notes',
  });
  assert.deepEqual(parseVoiceCommand('delete folder src'), {
    type: 'deleteFile',
    name: 'src',
    folder: true,
  });
  // Negations and neighbours never become a delete.
  assert.notEqual(parseVoiceCommand("don't delete file auth").type, 'deleteFile');
  assert.deepEqual(parseVoiceCommand('delete bookmark login'), {
    type: 'deleteBookmark',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('create a login page'), {
    type: 'buildApp',
    template: 'login',
  });
});

test('file explorer: confirm and cancel phrases', () => {
  assert.deepEqual(parseVoiceCommand('confirm delete'), {
    type: 'confirmFileOperation',
  });
  assert.deepEqual(parseVoiceCommand('yes delete it'), {
    type: 'confirmFileOperation',
  });
  assert.deepEqual(parseVoiceCommand('cancel delete'), {
    type: 'cancelFileOperation',
  });
  clearAllPendingConfirms();
  setPendingConfirm('fileOperation');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), {
      type: 'confirmFileOperation',
    });
    assert.deepEqual(parseVoiceCommand('हाँ'), {
      type: 'confirmFileOperation',
    });
    assert.deepEqual(parseVoiceCommand('haan hatao'), {
      type: 'confirmFileOperation',
    });
    assert.deepEqual(parseVoiceCommand('no'), {
      type: 'cancelFileOperation',
    });
    assert.deepEqual(parseVoiceCommand('नहीं'), {
      type: 'cancelFileOperation',
    });
    assert.deepEqual(parseVoiceCommand('mat hatao'), {
      type: 'cancelFileOperation',
    });
    // Unrelated commands still parse while a proposal is pending.
    assert.deepEqual(parseVoiceCommand('read this line'), { type: 'readLine' });
  } finally {
    clearAllPendingConfirms();
  }
});

test('file explorer works in hindi and hinglish', () => {
  assert.deepEqual(parseVoiceCommand('फ़ाइलें दिखाओ'), { type: 'listFiles' });
  assert.deepEqual(parseVoiceCommand('files dikhao'), { type: 'listFiles' });
  assert.deepEqual(parseVoiceCommand('फ़ोल्डर दिखाओ'), { type: 'listFolders' });
  assert.deepEqual(parseVoiceCommand('folders dikhao'), { type: 'listFolders' });
  assert.deepEqual(parseVoiceCommand('हाल की फ़ाइलें दिखाओ'), {
    type: 'recentFiles',
  });
  assert.deepEqual(parseVoiceCommand('haal ki files dikhao'), {
    type: 'recentFiles',
  });
  assert.deepEqual(parseVoiceCommand('पिछली फ़ाइल खोलो'), {
    type: 'openRecentFile',
  });
  assert.deepEqual(parseVoiceCommand('pichhli file kholo'), {
    type: 'openRecentFile',
  });
  assert.deepEqual(parseVoiceCommand('src फ़ोल्डर में फ़ाइलें दिखाओ'), {
    type: 'listFiles',
    folder: 'src',
  });
  assert.deepEqual(parseVoiceCommand('src folder mein files dikhao'), {
    type: 'listFiles',
    folder: 'src',
  });
  assert.deepEqual(parseVoiceCommand('फ़ाइल बनाओ notes.md'), {
    type: 'createFile',
    name: 'notes.md',
  });
  assert.deepEqual(parseVoiceCommand('notes naam ki file banao'), {
    type: 'createFile',
    name: 'notes',
  });
  assert.deepEqual(parseVoiceCommand('file banao helper dot ts'), {
    type: 'createFile',
    name: 'helper.ts',
  });
  assert.deepEqual(parseVoiceCommand('फ़ाइल auth का नाम login रखो'), {
    type: 'renameFile',
    name: 'auth',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('file auth ka naam login rakho'), {
    type: 'renameFile',
    name: 'auth',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('इस फ़ाइल का नाम login रखो'), {
    type: 'renameFile',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('is file ka naam login rakho'), {
    type: 'renameFile',
    newName: 'login',
  });
  assert.deepEqual(parseVoiceCommand('फ़ाइल auth हटाओ'), {
    type: 'deleteFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('auth file hatao'), {
    type: 'deleteFile',
    name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('यह फ़ाइल हटाओ'), { type: 'deleteFile' });
  assert.deepEqual(parseVoiceCommand('yeh file hatao'), { type: 'deleteFile' });
  // "do not delete auth" must never parse as a delete.
  assert.notEqual(
    parseVoiceCommand('file auth mat hatao').type,
    'deleteFile',
  );
  assert.notEqual(parseVoiceCommand('auth file mat hatao').type, 'deleteFile');
  // Open-by-name in Hindi is not hijacked.
  assert.deepEqual(parseVoiceCommand('auth फ़ाइल खोलो'), {
    type: 'openFile',
    name: 'auth',
  });
});

test('git spoken detail intents (English, Hindi, Hinglish)', () => {
  assert.deepEqual(parseVoiceCommand('detailed git status'), {
    type: 'gitStatusDetailed',
  });
  assert.deepEqual(parseVoiceCommand('git status in detail'), {
    type: 'gitStatusDetailed',
  });
  assert.deepEqual(parseVoiceCommand('diff summary'), {
    type: 'gitDiffSummary',
  });
  assert.deepEqual(parseVoiceCommand('how many lines changed'), {
    type: 'gitDiffSummary',
  });
  assert.deepEqual(parseVoiceCommand('list branches'), {
    type: 'gitListBranches',
  });
  assert.deepEqual(parseVoiceCommand('what branches are there'), {
    type: 'gitListBranches',
  });
  assert.deepEqual(parseVoiceCommand('list stashes'), {
    type: 'gitStashList',
  });
  assert.deepEqual(parseVoiceCommand('what is stashed'), {
    type: 'gitStashList',
  });
  assert.deepEqual(parseVoiceCommand('last commits'), {
    type: 'gitLastCommits',
  });
  assert.deepEqual(parseVoiceCommand('last 3 commits'), {
    type: 'gitLastCommits',
    count: 3,
  });
  assert.deepEqual(parseVoiceCommand('show the last five commits'), {
    type: 'gitLastCommits',
    count: 5,
  });
  assert.deepEqual(parseVoiceCommand('commit history'), {
    type: 'gitLastCommits',
  });
  // Hindi (Devanagari) and Hinglish.
  assert.deepEqual(parseVoiceCommand('गिट स्टेटस विस्तार से'), {
    type: 'gitStatusDetailed',
  });
  assert.deepEqual(parseVoiceCommand('git status vistaar se'), {
    type: 'gitStatusDetailed',
  });
  assert.deepEqual(parseVoiceCommand('डिफ का सारांश'), {
    type: 'gitDiffSummary',
  });
  assert.deepEqual(parseVoiceCommand('diff ka saransh'), {
    type: 'gitDiffSummary',
  });
  assert.deepEqual(parseVoiceCommand('ब्रांच की सूची'), {
    type: 'gitListBranches',
  });
  assert.deepEqual(parseVoiceCommand('branches dikhao'), {
    type: 'gitListBranches',
  });
  assert.deepEqual(parseVoiceCommand('स्टैश दिखाओ'), {
    type: 'gitStashList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('stash ki soochi'), {
    type: 'gitStashList',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('पिछले कमिट दिखाओ'), {
    type: 'gitLastCommits',
  });
  assert.deepEqual(parseVoiceCommand('पिछले ३ कमिट दिखाओ'), {
    type: 'gitLastCommits',
    count: 3,
  });
  assert.deepEqual(parseVoiceCommand('aakhiri teen commit dikhao'), {
    type: 'gitLastCommits',
    count: 3,
  });
  // Safety: stash mutation is claimed only to be refused aloud,
  // and branch deletion is never parsed as a branch list.
  assert.deepEqual(parseVoiceCommand('pop the stash'), {
    type: 'gitStashRefused',
    action: 'pop',
  });
  assert.deepEqual(parseVoiceCommand('drop the stash'), {
    type: 'gitStashRefused',
    action: 'drop',
  });
  assert.notEqual(parseVoiceCommand('delete branch main').type, 'gitListBranches');
  // A dirty-tree switch offer claims bare yes/no, Hindi included.
  clearAllPendingConfirms();
  setPendingConfirm('branchSwitch');
  assert.deepEqual(parseVoiceCommand('yes'), { type: 'gitConfirmCheckout' });
  assert.deepEqual(parseVoiceCommand('yes switch'), {
    type: 'gitConfirmCheckout',
  });
  assert.deepEqual(parseVoiceCommand('हाँ'), { type: 'gitConfirmCheckout' });
  assert.deepEqual(parseVoiceCommand('no'), { type: 'gitCancelCheckout' });
  assert.deepEqual(parseVoiceCommand('stay here'), {
    type: 'gitCancelCheckout',
  });
  // The spoken prompt is "no, stay here"; the comma survives normalisation.
  assert.deepEqual(parseVoiceCommand('no, stay here'), {
    type: 'gitCancelCheckout',
  });
  assert.deepEqual(parseVoiceCommand('मत बदलो'), {
    type: 'gitCancelCheckout',
  });
  clearAllPendingConfirms();
});

test('terminal voice: run, list, last output and kill parse in English', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('run command npm test'), {
    type: 'runTerminalCommand',
    command: 'npm test',
  });
  assert.deepEqual(parseVoiceCommand('run in the terminal git status'), {
    type: 'runTerminalCommand',
    command: 'git status',
  });
  assert.deepEqual(parseVoiceCommand('run npm run dev in terminal'), {
    type: 'runTerminalCommand',
    command: 'npm run dev',
  });
  assert.deepEqual(parseVoiceCommand('execute command ls -la'), {
    type: 'runTerminalCommand',
    command: 'ls -la',
  });
  assert.deepEqual(parseVoiceCommand('run command'), {
    type: 'runTerminalCommand',
    command: '',
  });
  // Reserved objects stay with the existing run/test intents.
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('run this file'), { type: 'run' });
  assert.notEqual(
    parseVoiceCommand('run tests in the terminal').type,
    'runTerminalCommand',
  );
  assert.deepEqual(parseVoiceCommand('list terminals'), {
    type: 'listTerminals',
  });
  assert.deepEqual(parseVoiceCommand('what terminals are open'), {
    type: 'listTerminals',
  });
  assert.deepEqual(parseVoiceCommand('read last terminal output'), {
    type: 'readLastTerminalOutput',
  });
  assert.deepEqual(parseVoiceCommand('what was the last output'), {
    type: 'readLastTerminalOutput',
  });
  assert.deepEqual(parseVoiceCommand('kill terminal'), {
    type: 'killTerminal',
  });
  assert.deepEqual(parseVoiceCommand('kill terminal 2'), {
    type: 'killTerminal',
    index: 2,
  });
  assert.deepEqual(parseVoiceCommand('kill terminal two'), {
    type: 'killTerminal',
    index: 2,
  });
  assert.deepEqual(parseVoiceCommand('close the powershell terminal'), {
    type: 'killTerminal',
    name: 'powershell',
  });
  assert.deepEqual(parseVoiceCommand('kill terminal named bash'), {
    type: 'killTerminal',
    name: 'bash',
  });
});

test('terminal voice: Hindi and Hinglish run/list/kill parse', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('टर्मिनल में npm test चलाओ'), {
    type: 'runTerminalCommand',
    command: 'npm test',
  });
  assert.deepEqual(parseVoiceCommand('git status टर्मिनल में चलाओ'), {
    type: 'runTerminalCommand',
    command: 'git status',
  });
  assert.deepEqual(parseVoiceCommand('कमांड चलाओ ls'), {
    type: 'runTerminalCommand',
    command: 'ls',
  });
  assert.deepEqual(parseVoiceCommand('terminal mein npm test chalao'), {
    type: 'runTerminalCommand',
    command: 'npm test',
  });
  assert.deepEqual(parseVoiceCommand('npm test terminal mein chalao'), {
    type: 'runTerminalCommand',
    command: 'npm test',
  });
  assert.deepEqual(parseVoiceCommand('command chalao git status'), {
    type: 'runTerminalCommand',
    command: 'git status',
  });
  // A negation must never parse as a run.
  assert.notEqual(
    parseVoiceCommand('npm test mat chalao').type,
    'runTerminalCommand',
  );
  assert.deepEqual(parseVoiceCommand('टर्मिनलों की सूची'), {
    type: 'listTerminals',
  });
  assert.deepEqual(parseVoiceCommand('terminalon ki soochi'), {
    type: 'listTerminals',
  });
  assert.deepEqual(parseVoiceCommand('आखिरी आउटपुट क्या था'), {
    type: 'readLastTerminalOutput',
  });
  assert.deepEqual(parseVoiceCommand('aakhiri output kya tha'), {
    type: 'readLastTerminalOutput',
  });
  assert.deepEqual(parseVoiceCommand('टर्मिनल बंद करो'), {
    type: 'killTerminal',
  });
  assert.deepEqual(parseVoiceCommand('टर्मिनल 2 बंद करो'), {
    type: 'killTerminal',
    index: 2,
  });
  assert.deepEqual(parseVoiceCommand('terminal band karo'), {
    type: 'killTerminal',
  });
  assert.deepEqual(parseVoiceCommand('terminal do band karo'), {
    type: 'killTerminal',
    index: 2,
  });
});

test('test runner: scoped runs, rerun and history parse in English', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('run tests in this file'), {
    type: 'runTestsInFile',
  });
  assert.deepEqual(parseVoiceCommand('run the tests in the current file'), {
    type: 'runTestsInFile',
  });
  assert.deepEqual(parseVoiceCommand('run tests in src/auth.test.js'), {
    type: 'runTestsInFile',
    file: 'src/auth.test.js',
  });
  assert.deepEqual(parseVoiceCommand('run tests in file auth'), {
    type: 'runTestsInFile',
    file: 'auth',
  });
  // "In the terminal" is the plain whole-suite run, not a file.
  assert.deepEqual(parseVoiceCommand('run tests in the terminal'), {
    type: 'runTests',
  });
  assert.deepEqual(
    parseVoiceCommand('run the test named login rejects a bad password'),
    { type: 'runSingleTest', name: 'login rejects a bad password' },
  );
  assert.deepEqual(parseVoiceCommand('run single test adds numbers'), {
    type: 'runSingleTest',
    name: 'adds numbers',
  });
  assert.deepEqual(
    parseVoiceCommand(
      'run test named rejects a bad password in file src/auth.test.js',
    ),
    {
      type: 'runSingleTest',
      name: 'rejects a bad password',
      file: 'src/auth.test.js',
    },
  );
  assert.deepEqual(parseVoiceCommand('rerun the failed tests'), {
    type: 'rerunFailedTests',
  });
  assert.deepEqual(parseVoiceCommand('run failed tests again'), {
    type: 'rerunFailedTests',
  });
  assert.deepEqual(parseVoiceCommand('test summary history'), {
    type: 'testSummaryHistory',
  });
  assert.deepEqual(parseVoiceCommand('previous test results'), {
    type: 'testSummaryHistory',
  });
  assert.deepEqual(parseVoiceCommand('confirm test command'), {
    type: 'confirmTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('cancel test command'), {
    type: 'cancelTestCommand',
  });
  // Plain phrases keep their old meanings.
  assert.deepEqual(parseVoiceCommand('run tests'), { type: 'runTests' });
  assert.deepEqual(parseVoiceCommand('test this function'), {
    type: 'tddTestFunction',
  });
  assert.deepEqual(parseVoiceCommand('which tests failed'), {
    type: 'readTestResults',
  });
});

test('test runner: Hindi and Hinglish scoped runs parse', () => {
  clearAllPendingConfirms();
  assert.deepEqual(parseVoiceCommand('इस फ़ाइल में टेस्ट चलाओ'), {
    type: 'runTestsInFile',
  });
  assert.deepEqual(parseVoiceCommand('is file mein test chalao'), {
    type: 'runTestsInFile',
  });
  assert.deepEqual(parseVoiceCommand('auth फ़ाइल में टेस्ट चलाओ'), {
    type: 'runTestsInFile',
    file: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('file auth mein test chalao'), {
    type: 'runTestsInFile',
    file: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('login नाम का टेस्ट चलाओ'), {
    type: 'runSingleTest',
    name: 'login',
  });
  assert.deepEqual(parseVoiceCommand('test chalao naam login rejects'), {
    type: 'runSingleTest',
    name: 'login rejects',
  });
  assert.deepEqual(parseVoiceCommand('फेल हुए टेस्ट फिर चलाओ'), {
    type: 'rerunFailedTests',
  });
  assert.deepEqual(parseVoiceCommand('fail hue test phir chalao'), {
    type: 'rerunFailedTests',
  });
  assert.deepEqual(parseVoiceCommand('टेस्ट इतिहास बताओ'), {
    type: 'testSummaryHistory',
  });
  assert.deepEqual(parseVoiceCommand('test history batao'), {
    type: 'testSummaryHistory',
  });
  assert.deepEqual(parseVoiceCommand('हाँ टेस्ट चलाओ'), {
    type: 'confirmTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('test mat chalao'), {
    type: 'cancelTestCommand',
  });
  // A negation must never parse as a run.
  assert.notEqual(
    parseVoiceCommand('auth file mein test mat chalao').type,
    'runTestsInFile',
  );
});

test('test runner: bare yes/no answers an unknown-command proposal', () => {
  clearAllPendingConfirms();
  setPendingConfirm('testCommand');
  assert.deepEqual(parseVoiceCommand('yes'), {
    type: 'confirmTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('हाँ'), {
    type: 'confirmTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('haan test chalao'), {
    type: 'confirmTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('no'), {
    type: 'cancelTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('nahi'), {
    type: 'cancelTestCommand',
  });
  assert.deepEqual(parseVoiceCommand('test mat chalao'), {
    type: 'cancelTestCommand',
  });
  clearAllPendingConfirms();
});

test('terminal voice: bare yes/no answers the pending proposal', () => {
  clearAllPendingConfirms();
  setPendingConfirm('terminalCommand');
  assert.deepEqual(parseVoiceCommand('yes'), {
    type: 'confirmTerminalCommand',
  });
  assert.deepEqual(parseVoiceCommand('हाँ'), {
    type: 'confirmTerminalCommand',
  });
  assert.deepEqual(parseVoiceCommand('no'), {
    type: 'cancelTerminalCommand',
  });
  assert.deepEqual(parseVoiceCommand('mat chalao'), {
    type: 'cancelTerminalCommand',
  });
  setPendingConfirm('killTerminal');
  assert.deepEqual(parseVoiceCommand('yes'), {
    type: 'confirmKillTerminal',
  });
  assert.deepEqual(parseVoiceCommand('haan'), {
    type: 'confirmKillTerminal',
  });
  assert.deepEqual(parseVoiceCommand('nahi'), {
    type: 'cancelKillTerminal',
  });
  assert.deepEqual(parseVoiceCommand('band mat karo'), {
    type: 'cancelKillTerminal',
  });
  clearAllPendingConfirms();
});

test('expanded debugging: breakpoints by line, toggle, remove all', () => {
  assert.deepEqual(parseVoiceCommand('set breakpoint on line 12'), {
    type: 'setBreakpointAtLine',
    line: 12,
  });
  assert.deepEqual(parseVoiceCommand('add a breakpoint at line twelve'), {
    type: 'setBreakpointAtLine',
    line: 12,
  });
  assert.deepEqual(parseVoiceCommand('remove breakpoint on line 3'), {
    type: 'removeBreakpointAtLine',
    line: 3,
  });
  assert.deepEqual(parseVoiceCommand('toggle breakpoint'), {
    type: 'toggleBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('enable breakpoint'), {
    type: 'enableBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('disable the breakpoint'), {
    type: 'disableBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('remove all breakpoints'), {
    type: 'removeAllBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('clear all breakpoints'), {
    type: 'removeAllBreakpoints',
  });
  // Cursor-line forms keep their original meaning.
  assert.deepEqual(parseVoiceCommand('set a breakpoint on this line'), {
    type: 'setBreakpoint',
  });
  assert.deepEqual(parseVoiceCommand('remove breakpoint'), {
    type: 'removeBreakpoint',
  });
  assert.equal(
    parseVoiceCommand('set breakpoint on line banana').type,
    'unknown',
  );
  assert.equal(
    parseVoiceCommand('do not remove all breakpoints').type,
    'unknown',
  );
});

test('expanded debugging: pause, restart, call stack, variables, watch', () => {
  assert.deepEqual(parseVoiceCommand('pause debugging'), {
    type: 'debugPause',
  });
  assert.deepEqual(parseVoiceCommand('restart debugging'), {
    type: 'debugRestart',
  });
  assert.deepEqual(parseVoiceCommand('step over'), {
    type: 'debugStep',
    step: 'over',
  });
  assert.deepEqual(parseVoiceCommand('continue'), { type: 'debugContinue' });
  assert.deepEqual(parseVoiceCommand('show the call stack'), {
    type: 'debugCallStack',
  });
  assert.deepEqual(parseVoiceCommand('where am i paused'), {
    type: 'debugCallStack',
  });
  assert.deepEqual(parseVoiceCommand('list variables'), {
    type: 'debugVariables',
  });
  assert.deepEqual(parseVoiceCommand('local variables'), {
    type: 'debugVariables',
  });
  assert.deepEqual(parseVoiceCommand('watch count'), {
    type: 'addWatch',
    expression: 'count',
  });
  assert.deepEqual(parseVoiceCommand('add user.name to my watch list'), {
    type: 'addWatch',
    expression: 'user.name',
  });
  assert.deepEqual(parseVoiceCommand('read my watch list'), {
    type: 'listWatch',
  });
  assert.deepEqual(parseVoiceCommand('watch list'), { type: 'listWatch' });
  assert.deepEqual(parseVoiceCommand('remove watch 2'), {
    type: 'removeWatch',
    target: '2',
  });
  assert.deepEqual(parseVoiceCommand('stop watching count'), {
    type: 'removeWatch',
    target: 'count',
  });
  assert.deepEqual(parseVoiceCommand('clear watch list'), {
    type: 'clearWatch',
  });
  assert.equal(parseVoiceCommand('watch').type, 'unknown');
});

test('expanded debugging in Hindi and Hinglish', () => {
  assert.deepEqual(parseVoiceCommand('लाइन 12 पर ब्रेकपॉइंट लगाओ'), {
    type: 'setBreakpointAtLine',
    line: 12,
  });
  assert.deepEqual(parseVoiceCommand('line 5 par breakpoint hatao'), {
    type: 'removeBreakpointAtLine',
    line: 5,
  });
  assert.deepEqual(parseVoiceCommand('सारे ब्रेकपॉइंट हटाओ'), {
    type: 'removeAllBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('saare breakpoint hatao'), {
    type: 'removeAllBreakpoints',
  });
  assert.deepEqual(parseVoiceCommand('कॉल स्टैक दिखाओ'), {
    type: 'debugCallStack',
  });
  assert.deepEqual(parseVoiceCommand('call stack dikhao'), {
    type: 'debugCallStack',
  });
  assert.deepEqual(parseVoiceCommand('वैरिएबल्स की सूची'), {
    type: 'debugVariables',
  });
  assert.deepEqual(parseVoiceCommand('variables ki soochi'), {
    type: 'debugVariables',
  });
  assert.deepEqual(parseVoiceCommand('डीबगिंग पॉज़ करो'), {
    type: 'debugPause',
  });
  assert.deepEqual(parseVoiceCommand('debugging phir se shuru karo'), {
    type: 'debugRestart',
  });
  assert.deepEqual(parseVoiceCommand('count वॉच करो'), {
    type: 'addWatch',
    expression: 'count',
  });
  assert.deepEqual(parseVoiceCommand('count watch karo'), {
    type: 'addWatch',
    expression: 'count',
  });
  assert.deepEqual(parseVoiceCommand('count को वॉच से हटाओ'), {
    type: 'removeWatch',
    target: 'count',
  });
  assert.deepEqual(parseVoiceCommand('वॉच लिस्ट दिखाओ'), {
    type: 'listWatch',
  });
  assert.deepEqual(parseVoiceCommand('फंक्शन के अंदर जाओ'), {
    type: 'debugStep',
    step: 'into',
  });
});

test('core discoverability phrases parse in plain English', () => {
  // Regression: these were documented/core phrases that returned unknown.
  assert.deepEqual(parseVoiceCommand('list commands'), { type: 'help' });
  assert.deepEqual(parseVoiceCommand('list all commands'), { type: 'help' });
  assert.deepEqual(parseVoiceCommand('what commands are there'), {
    type: 'help',
  });
  assert.deepEqual(parseVoiceCommand('welcome'), { type: 'welcome' });
  assert.deepEqual(parseVoiceCommand('replay welcome'), { type: 'welcome' });
  assert.deepEqual(parseVoiceCommand('read characters'), {
    type: 'readCharacters',
  });
  // Neighbours must not be hijacked by the exact phrases above.
  assert.equal(parseVoiceCommand('help me fix this').type, 'unknown');
  assert.equal(parseVoiceCommand('welcome to the jungle').type, 'unknown');
});
