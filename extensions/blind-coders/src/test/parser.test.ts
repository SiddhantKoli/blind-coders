/**
  * Parser unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, parseVoiceCommand, normalizeTranscript, resolveLanguageName, parseCondition } from '../parser';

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
  });
  assert.deepEqual(parseVoiceCommand('find symbol parseNumber'), {
    type: 'goToSymbol',
    name: 'parsenumber',
  });
  assert.deepEqual(parseVoiceCommand('go to class user service'), {
    type: 'goToSymbol',
    name: 'user service',
  });
});

test('read intents', () => {
  assert.deepEqual(parseVoiceCommand('read line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read this line'), { type: 'readLine' });
  assert.deepEqual(parseVoiceCommand('read selection'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read this'), { type: 'readSelection' });
  assert.deepEqual(parseVoiceCommand('read file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read whole file'), { type: 'readFile' });
  assert.deepEqual(parseVoiceCommand('read errors'), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand("what's wrong"), { type: 'readProblems' });
  assert.deepEqual(parseVoiceCommand('next error'), { type: 'nextError' });
  assert.deepEqual(parseVoiceCommand('previous problem'), { type: 'prevError' });
  assert.deepEqual(parseVoiceCommand('prev error'), { type: 'prevError' });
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
  assert.deepEqual(parseVoiceCommand('what is the value of count'), {
    type: 'debugValue',
    name: 'count',
  });
  assert.deepEqual(parseVoiceCommand("what's the value of total"), {
    type: 'debugValue',
    name: 'total',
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

test('understand intents: outline, explain, usages, error', () => {
  assert.deepEqual(parseVoiceCommand("what's in this file"), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('what is in this file'), {
    type: 'fileOutline',
  });
  assert.deepEqual(parseVoiceCommand('list functions'), {
    type: 'fileOutline',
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
  assert.deepEqual(parseVoiceCommand('what does that error mean'), {
    type: 'explainError',
  });
});

test('understand intents never swallow neighbouring commands', () => {
  // "go to function" is still a symbol jump, not an explanation.
  assert.deepEqual(parseVoiceCommand('go to function login'), {
    type: 'goToSymbol',
    name: 'login',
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
  assert.deepEqual(parseVoiceCommand('keep this change'), {
    type: 'approveDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('undo this change'), {
    type: 'undoDiffHunk',
  });
  assert.deepEqual(parseVoiceCommand('revert this change'), {
    type: 'undoDiffHunk',
  });
  // "what changed" stays git status, not diff review.
  assert.deepEqual(parseVoiceCommand('what changed'), { type: 'gitStatus' });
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
