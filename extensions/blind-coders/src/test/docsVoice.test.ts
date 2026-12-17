/**
 * Comments / TODOs / docstrings pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommentLine,
  buildDocstringSkeleton,
  commentStyleFor,
  formatTodoList,
  hasDocstring,
  scanTodos,
  todoCommentBody,
} from '../docsVoicePure';
import { parseVoiceCommand } from '../parser';

test('commentStyleFor follows the language, then the extension', () => {
  assert.deepEqual(commentStyleFor('auth.js', 'javascript'), { open: '//', close: '' });
  assert.deepEqual(commentStyleFor('auth.ts', 'typescript'), { open: '//', close: '' });
  assert.deepEqual(commentStyleFor('main.py', 'python'), { open: '#', close: '' });
  assert.deepEqual(commentStyleFor('run.sh', 'shellscript'), { open: '#', close: '' });
  assert.deepEqual(commentStyleFor('q.sql', 'sql'), { open: '--', close: '' });
  assert.deepEqual(commentStyleFor('page.html', 'html'), { open: '<!--', close: '-->' });
  assert.deepEqual(commentStyleFor('notes.md', 'markdown'), { open: '<!--', close: '-->' });
  assert.deepEqual(commentStyleFor('style.css', 'css'), { open: '/*', close: '*/' });
  // No language id: the extension decides.
  assert.deepEqual(commentStyleFor('main.py'), { open: '#', close: '' });
  assert.deepEqual(commentStyleFor('data.yaml'), { open: '#', close: '' });
  // Unknown language falls back to //, the primary syntax.
  assert.deepEqual(commentStyleFor('mystery.zzz', 'mystery'), { open: '//', close: '' });
});

test('buildCommentLine keeps indent and closes block comments', () => {
  assert.equal(
    buildCommentLine('fix this later', { open: '//', close: '' }, '  '),
    '  // fix this later',
  );
  assert.equal(
    buildCommentLine('fix  this   later', { open: '#', close: '' }, ''),
    '# fix this later',
  );
  assert.equal(
    buildCommentLine('note', { open: '<!--', close: '-->' }, '    '),
    '    <!-- note -->',
  );
  assert.equal(buildCommentLine('', { open: '//', close: '' }, '  '), '  // ');
});

test('todoCommentBody adds one TODO and never doubles it', () => {
  assert.equal(todoCommentBody('fix the token check'), 'TODO: fix the token check');
  assert.equal(todoCommentBody('todo fix it'), 'TODO: fix it');
  assert.equal(todoCommentBody('TODO: fix it'), 'TODO: fix it');
  assert.equal(todoCommentBody(undefined), 'TODO:');
  assert.equal(todoCommentBody('   '), 'TODO:');
});

test('scanTodos finds TODO, FIXME and XXX with 1-based lines', () => {
  const items = scanTodos([
    'function login(user) {',
    '  // TODO: fix the token check',
    '  const x = 1; // FIXME broken',
    '  /* XXX: revisit */',
    '  return x;',
    '// todo lowercase counts too',
    'const todolist = [];',
  ]);
  assert.deepEqual(items, [
    { line: 2, marker: 'TODO', text: 'fix the token check' },
    { line: 3, marker: 'FIXME', text: 'broken' },
    { line: 4, marker: 'XXX', text: 'revisit' },
    { line: 6, marker: 'TODO', text: 'lowercase counts too' },
  ]);
  assert.deepEqual(scanTodos(['// TODO: x'], 'src/auth.js'), [
    { file: 'src/auth.js', line: 1, marker: 'TODO', text: 'x' },
  ]);
  assert.deepEqual(scanTodos(['nothing here']), []);
});

test('formatTodoList counts first, caps, and counts the remainder', () => {
  assert.equal(formatTodoList([], 'in auth.js'), 'No TODOs in auth.js.');
  assert.equal(
    formatTodoList([{ line: 2, marker: 'TODO', text: 'fix it' }], 'in auth.js'),
    '1 TODO in auth.js. 1. line 2: TODO: fix it.',
  );
  const many = Array.from({ length: 13 }, (_, i) => ({
    file: 'src/auth.js',
    line: i + 1,
    marker: 'TODO',
    text: `item ${i + 1}`,
  }));
  const spoken = formatTodoList(many, 'in the workspace');
  assert.match(spoken, /^13 TODOs in the workspace\. 1\. src\/auth\.js, line 1: TODO: item 1\./);
  assert.match(spoken, /And 3 more not read out\.$/);
  assert.ok(!spoken.includes('item 11'), 'capped at ten');
});

test('buildDocstringSkeleton: JSDoc with real parameter names', () => {
  assert.deepEqual(
    buildDocstringSkeleton('login', ['user', 'password'], 'javascript', '', '  '),
    [
      '/**',
      ' * TODO: describe login.',
      ' * @param user TODO.',
      ' * @param password TODO.',
      ' * @returns TODO.',
      ' */',
    ],
  );
  assert.deepEqual(
    buildDocstringSkeleton('logout', [], 'javascript', '  ', '  '),
    ['  /**', '   * TODO: describe logout.', '   * @returns TODO.', '   */'],
  );
});

test('buildDocstringSkeleton: Python triple-quoted with Args/Returns', () => {
  assert.deepEqual(
    buildDocstringSkeleton('login', ['user'], 'python', '', '    '),
    [
      '    """TODO: describe login.',
      '',
      '    Args:',
      '        user: TODO.',
      '',
      '    Returns:',
      '        TODO.',
      '    """',
    ],
  );
  const noParams = buildDocstringSkeleton('logout', [], 'python', '', '    ');
  assert.ok(!noParams.some((line) => line.includes('Args:')));
  assert.equal(noParams[0], '    """TODO: describe logout.');
});

test('hasDocstring spots an existing JSDoc or Python docstring', () => {
  const js = ['/**', ' * Logs in.', ' */', 'function login(user) {', '}'];
  assert.equal(hasDocstring(js, 3, 'javascript'), true);
  assert.equal(hasDocstring(['function login(user) {', '}'], 0, 'javascript'), false);
  assert.equal(
    hasDocstring(['const x = 1;', '', 'function login() {}'], 2, 'javascript'),
    false,
  );
  const py = ['def login(user):', '    """Log in."""', '    return user'];
  assert.equal(hasDocstring(py, 0, 'python'), true);
  assert.equal(
    hasDocstring(['def login(user):', '    return user'], 0, 'python'),
    false,
  );
});

test('parser: add a comment above this line', () => {
  assert.deepEqual(
    parseVoiceCommand('add a comment above this line saying fix this later'),
    { type: 'addCommentAbove', text: 'fix this later' },
  );
  assert.deepEqual(parseVoiceCommand('add comment above saying hello'), {
    type: 'addCommentAbove',
    text: 'hello',
  });
  assert.deepEqual(
    parseVoiceCommand('comment above this line saying watch out'),
    { type: 'addCommentAbove', text: 'watch out' },
  );
  // Without "above" the older at-cursor comment keeps its intent.
  assert.deepEqual(parseVoiceCommand('add a comment saying fix this later'), {
    type: 'generateCode',
    request: 'add a comment saying fix this later',
  });
  // Scaffolding with no text is not a comment saying "saying".
  assert.equal(parseVoiceCommand('add a comment above saying').type, 'unknown');
});

test('parser: add a TODO, with and without text', () => {
  assert.deepEqual(parseVoiceCommand('add a todo fix the token check'), {
    type: 'addTodo',
    text: 'fix the token check',
  });
  assert.deepEqual(parseVoiceCommand('add todo saying write tests'), {
    type: 'addTodo',
    text: 'write tests',
  });
  assert.deepEqual(parseVoiceCommand('add a todo'), { type: 'addTodo' });
  assert.deepEqual(parseVoiceCommand('new todo'), { type: 'addTodo' });
});

test('parser: list TODOs in this file or the workspace', () => {
  for (const phrase of [
    'list todos',
    'list my todos',
    'read todos',
    'show todos',
    'what are my todos',
    'todo list',
    'list todos in this file',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listTodos', scope: 'file' },
      phrase,
    );
  }
  for (const phrase of [
    'list todos in the workspace',
    'list todos in the project',
    'read todos everywhere',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'listTodos', scope: 'workspace' },
      phrase,
    );
  }
});

test('parser: add a docstring for this function', () => {
  for (const phrase of [
    'add a docstring',
    'add a docstring for this function',
    'add docstring for this function',
    'document this function',
    'generate a docstring',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'addDocstring' }, phrase);
  }
  // Generating tests keeps its own intent.
  assert.deepEqual(parseVoiceCommand('generate tests for this function'), {
    type: 'generateTests',
  });
});

test('parser: Hindi comments, TODOs and docstring (Devanagari)', () => {
  assert.deepEqual(
    parseVoiceCommand('इस लाइन के ऊपर टिप्पणी जोड़ो बाद में ठीक करो'),
    { type: 'addCommentAbove', text: 'बाद में ठीक करो' },
  );
  assert.deepEqual(parseVoiceCommand('ऊपर कमेंट जोड़ो ध्यान दो'), {
    type: 'addCommentAbove',
    text: 'ध्यान दो',
  });
  assert.deepEqual(parseVoiceCommand('टूडू जोड़ो टोकन जाँच ठीक करो'), {
    type: 'addTodo',
    text: 'टोकन जाँच ठीक करो',
  });
  assert.deepEqual(parseVoiceCommand('टूडू जोड़ो'), { type: 'addTodo' });
  assert.deepEqual(parseVoiceCommand('मेरे टूडू पढ़ो'), {
    type: 'listTodos',
    scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('पूरे प्रोजेक्ट के टूडू पढ़ो'), {
    type: 'listTodos',
    scope: 'workspace',
  });
  assert.deepEqual(parseVoiceCommand('इस फ़ंक्शन के लिए डॉकस्ट्रिंग जोड़ो'), {
    type: 'addDocstring',
  });
  assert.deepEqual(parseVoiceCommand('डॉकस्ट्रिंग जोड़ो'), { type: 'addDocstring' });
});

test('parser: Hindi comments, TODOs and docstring (Roman/Hinglish)', () => {
  assert.deepEqual(
    parseVoiceCommand('is line ke upar comment jodo baad mein theek karo'),
    { type: 'addCommentAbove', text: 'baad mein theek karo' },
  );
  assert.deepEqual(parseVoiceCommand('upar comment jodo dhyaan do'), {
    type: 'addCommentAbove',
    text: 'dhyaan do',
  });
  assert.deepEqual(parseVoiceCommand('todo jodo token check theek karo'), {
    type: 'addTodo',
    text: 'token check theek karo',
  });
  assert.deepEqual(parseVoiceCommand('todo jodo'), { type: 'addTodo' });
  assert.deepEqual(parseVoiceCommand('mere todo padho'), {
    type: 'listTodos',
    scope: 'file',
  });
  assert.deepEqual(parseVoiceCommand('poore project ke todo padho'), {
    type: 'listTodos',
    scope: 'workspace',
  });
  assert.deepEqual(
    parseVoiceCommand('is function ke liye docstring jodo'),
    { type: 'addDocstring' },
  );
  assert.deepEqual(parseVoiceCommand('docstring jodo'), { type: 'addDocstring' });
});
