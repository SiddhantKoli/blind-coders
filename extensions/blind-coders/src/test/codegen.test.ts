/**
  * Codegen unit tests — plain node:test, no VS Code host, no API key, no mic.
  * Assert the generated code text EXACTLY, in both JavaScript and Python.
  * Run with: npm run test:unit   (after `npm run compile`)
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLanguage,
  generateCode,
  generateSnippet,
  spokenConditionToCode,
  spokenValueToLiteral,
  toCamelCase,
  toPascalCase,
  toSnakeCase,
  singularize,
} from '../codegen';

const JS = 'javascript' as const;
const PY = 'python' as const;
const UNIT2 = '  ';
const UNIT4 = '    ';

test('detectLanguage prefers language id, then file extension', () => {
  assert.equal(detectLanguage('app.py', 'python'), 'python');
  assert.equal(detectLanguage('app.js', 'javascript'), 'javascript');
  assert.equal(detectLanguage('app.ts', 'typescript'), 'javascript');
  assert.equal(detectLanguage('app.tsx', 'typescriptreact'), 'javascript');
  assert.equal(detectLanguage('script.py'), 'python');
  assert.equal(detectLanguage('notes.md'), 'javascript');
  assert.equal(detectLanguage('Makefile'), 'javascript');
});

test('spoken values become literals in each language', () => {
  assert.equal(spokenValueToLiteral('zero', JS), '0');
  assert.equal(spokenValueToLiteral('forty two', JS), '42');
  assert.equal(spokenValueToLiteral('hello', JS), '"hello"');
  assert.equal(spokenValueToLiteral('true', JS), 'true');
  assert.equal(spokenValueToLiteral('false', PY), 'False');
  assert.equal(spokenValueToLiteral('true', PY), 'True');
  assert.equal(spokenValueToLiteral('null', JS), 'null');
  assert.equal(spokenValueToLiteral('nothing', PY), 'None');
  assert.equal(spokenValueToLiteral('empty string', JS), '""');
  assert.equal(spokenValueToLiteral('empty list', JS), '[]');
  assert.equal(spokenValueToLiteral('empty object', JS), '{}');
});

test('identifier normalization and singularize', () => {
  assert.equal(toCamelCase('user name'), 'userName');
  assert.equal(toCamelCase('login'), 'login');
  assert.equal(toSnakeCase('user name'), 'user_name');
  assert.equal(toPascalCase('user service'), 'UserService');
  assert.equal(singularize('users'), 'user');
  assert.equal(singularize('categories'), 'category');
  assert.equal(singularize('people'), 'person');
  assert.equal(singularize('children'), 'child');
  assert.equal(singularize('status'), 'status');
  assert.equal(singularize('user'), 'user');
});

test('spoken conditions map to code in each language', () => {
  assert.equal(spokenConditionToCode('user is logged in', JS), 'user.isLoggedIn');
  assert.equal(spokenConditionToCode('user is logged in', PY), 'user.is_logged_in');
  assert.equal(spokenConditionToCode('user is not logged in', JS), '!user.isLoggedIn');
  assert.equal(spokenConditionToCode('user is not logged in', PY), 'not user.is_logged_in');
  assert.equal(spokenConditionToCode('users is empty', JS), 'users.length === 0');
  assert.equal(spokenConditionToCode('users is empty', PY), 'len(users) == 0');
  assert.equal(spokenConditionToCode('count is not empty', JS), 'count.length > 0');
  assert.equal(spokenConditionToCode('count equals five', JS), 'count === 5');
  assert.equal(spokenConditionToCode('count equals five', PY), 'count == 5');
  assert.equal(spokenConditionToCode('count is greater than five', JS), 'count > 5');
  assert.equal(spokenConditionToCode('count is less than ten', JS), 'count < 10');
  assert.equal(
    spokenConditionToCode('count is greater than or equal to five', JS),
    'count >= 5',
  );
  assert.equal(
    spokenConditionToCode('count is not equal to five', JS),
    'count !== 5',
  );
  assert.equal(spokenConditionToCode('user', JS), 'user');
  assert.equal(spokenConditionToCode('', JS), undefined);
});

test('function generation: exact JS and Python text, cursor inside body', () => {
  const js = generateCode(
    'make a function called login that takes username and password',
    JS,
    UNIT2,
  );
  assert.deepEqual(js, {
    text: 'function login(username, password) {\n  \n}',
    cursorOffset: 'function login(username, password) {\n  '.length,
    spoken: 'Created function login with parameters username, password',
  });
  assert.equal(js?.text.slice(js.cursorOffset), '\n}');

  const py = generateCode(
    'make a function called login that takes username and password',
    PY,
    UNIT4,
  );
  assert.deepEqual(py, {
    text: 'def login(username, password):\n    pass',
    cursorOffset: 'def login(username, password):\n    pass'.length,
    spoken: 'Created function login with parameters username, password',
  });

  const noParams = generateCode('create a function called logout', JS, UNIT2);
  assert.equal(noParams?.text, 'function logout() {\n  \n}');
  assert.equal(noParams?.spoken, 'Created function logout with no parameters');
});

test('function generation honours a tab indent unit', () => {
  const tabbed = generateCode('make a function called login', JS, '\t');
  assert.equal(tabbed?.text, 'function login() {\n\t\n}');
});

test('variable generation: exact JS and Python text', () => {
  assert.deepEqual(
    generateCode('create a variable called count set to zero', JS, UNIT2),
    {
      text: 'const count = 0;',
      cursorOffset: 'const count = 0;'.length,
      spoken: 'Created variable count set to zero',
    },
  );
  assert.equal(
    generateCode('create a variable called count set to zero', PY, UNIT4)?.text,
    'count = 0',
  );
  assert.equal(
    generateCode('create a variable called name set to hello', JS, UNIT2)?.text,
    'const name = "hello";',
  );
  assert.equal(
    generateCode('create a variable called active set to true', JS, UNIT2)?.text,
    'const active = true;',
  );
  assert.equal(
    generateCode('create a variable called active set to true', PY, UNIT4)?.text,
    'active = True',
  );
  assert.equal(
    generateCode('create a variable called count', JS, UNIT2)?.text,
    'let count;',
  );
  assert.equal(
    generateCode('create a variable called count', PY, UNIT4)?.text,
    'count = None',
  );
  assert.equal(
    generateCode('create a constant called max retries set to three', JS, UNIT2)
      ?.text,
    'const maxRetries = 3;',
  );
});

test('if generation: exact JS and Python text, cursor inside body', () => {
  const js = generateCode(
    'add an if statement checking user is logged in',
    JS,
    UNIT2,
  );
  assert.equal(js?.text, 'if (user.isLoggedIn) {\n  \n}');
  assert.equal(js?.text.slice(js.cursorOffset), '\n}');
  assert.equal(
    generateCode('add an if statement checking user is logged in', PY, UNIT4)
      ?.text,
    'if user.is_logged_in:\n    pass',
  );
  assert.equal(
    generateCode('if count is greater than five', JS, UNIT2)?.text,
    'if (count > 5) {\n  \n}',
  );
  assert.equal(
    generateCode('if users is empty', PY, UNIT4)?.text,
    'if len(users) == 0:\n    pass',
  );
});

test('for-loop generation: exact JS and Python text', () => {
  assert.equal(
    generateCode('add a for loop over users', JS, UNIT2)?.text,
    'for (const user of users) {\n  \n}',
  );
  assert.equal(
    generateCode('add a for loop over users', PY, UNIT4)?.text,
    'for user in users:\n    pass',
  );
  assert.equal(
    generateCode('add a for loop over categories', JS, UNIT2)?.text,
    'for (const category of categories) {\n  \n}',
  );
  assert.equal(
    generateCode('add a for loop from 0 to 10', JS, UNIT2)?.text,
    'for (let i = 0; i < 10; i++) {\n  \n}',
  );
  assert.equal(
    generateCode('add a for loop from zero to ten', PY, UNIT4)?.text,
    'for i in range(0, 10):\n    pass',
  );
  assert.equal(
    generateCode('for each user in users', JS, UNIT2)?.text,
    'for (const user of users) {\n  \n}',
  );
});

test('log, comment and return generation: exact text', () => {
  assert.equal(
    generateCode('add a console log saying hello', JS, UNIT2)?.text,
    'console.log("hello");',
  );
  assert.equal(
    generateCode('add a console log saying hello', PY, UNIT4)?.text,
    'print("hello")',
  );
  assert.equal(generateCode('log hello', JS, UNIT2)?.text, 'console.log("hello");');
  assert.equal(
    generateCode('log the value of count', JS, UNIT2)?.text,
    'console.log(count);',
  );
  assert.equal(
    generateCode('log the value of count', PY, UNIT4)?.text,
    'print(count)',
  );
  assert.equal(
    generateCode('add a comment saying fix this later', JS, UNIT2)?.text,
    '// fix this later',
  );
  assert.equal(
    generateCode('add a comment saying fix this later', PY, UNIT4)?.text,
    '# fix this later',
  );
  assert.equal(generateCode('return user', JS, UNIT2)?.text, 'return user;');
  assert.equal(generateCode('return five', JS, UNIT2)?.text, 'return 5;');
  assert.equal(generateCode('return user', PY, UNIT4)?.text, 'return user');
});

test('class and while-loop generation: exact text', () => {
  assert.equal(
    generateCode('create a class called user', JS, UNIT2)?.text,
    'class User {\n  \n}',
  );
  assert.equal(
    generateCode('create a class called user', PY, UNIT4)?.text,
    'class User:\n    pass',
  );
  assert.equal(
    generateCode('create a class called admin that extends user', JS, UNIT2)
      ?.text,
    'class Admin extends User {\n  \n}',
  );
  assert.equal(
    generateCode('create a class called admin that extends user', PY, UNIT4)
      ?.text,
    'class Admin(User):\n    pass',
  );
  const ctor = generateCode(
    'create a class called user with a constructor',
    JS,
    UNIT2,
  );
  assert.equal(
    ctor?.text,
    'class User {\n  constructor() {\n    \n  }\n}',
  );
  assert.equal(ctor?.text.slice(ctor.cursorOffset), '\n  }\n}');
  assert.equal(
    generateCode('add a while loop checking count is less than ten', JS, UNIT2)
      ?.text,
    'while (count < 10) {\n  \n}',
  );
  assert.equal(
    generateCode('add a while loop checking count is less than ten', PY, UNIT4)
      ?.text,
    'while count < 10:\n    pass',
  );
});

test('unrecognised codegen phrasing returns undefined (dictate fallback)', () => {
  assert.equal(generateCode('make me a sandwich', JS, UNIT2), undefined);
  assert.equal(generateCode('sing a song', JS, UNIT2), undefined);
  assert.equal(
    generateCode('create a function called 42', JS, UNIT2),
    undefined,
  );
  assert.equal(
    generateCode('add a for loop over 42', JS, UNIT2),
    undefined,
  );
});

test('snippets: bare for loop in both languages', () => {
  const js = generateSnippet('forLoop', undefined, JS, UNIT2);
  assert.equal(js?.text, 'for (let i = 0; i < 10; i++) {\n  \n}');
  assert.equal(js?.spoken, 'Inserted a for loop');
  const py = generateSnippet('forLoop', undefined, PY, UNIT4);
  assert.equal(py?.text, 'for i in range(10):\n    pass');
  assert.equal(py?.spoken, 'Inserted a for loop');
});

test('snippets: React component skeleton with cursor inside the div', () => {
  const js = generateSnippet('reactComponent', 'user card', JS, UNIT2);
  assert.equal(
    js?.text,
    'function UserCard() {\n' +
      '  return (\n' +
      '    <div>\n' +
      '      \n' +
      '    </div>\n' +
      '  );\n' +
      '}\n' +
      '\n' +
      'export default UserCard;',
  );
  assert.equal(js?.spoken, 'Inserted a React component called UserCard');
  // Cursor lands on the empty line inside the div.
  assert.equal(
    js?.text.slice(0, js.cursorOffset),
    'function UserCard() {\n  return (\n    <div>\n      ',
  );
  // No default name needed: a bare component gets a placeholder name.
  assert.equal(
    generateSnippet('reactComponent', undefined, JS, UNIT2)?.text.split('\n')[0],
    'function MyComponent() {',
  );
  // React components do not exist in Python.
  assert.equal(generateSnippet('reactComponent', 'user card', PY, UNIT4), undefined);
});

test('snippets: bare function and class reuse the codegen templates', () => {
  assert.equal(
    generateSnippet('function', undefined, JS, UNIT2)?.text,
    'function myFunction() {\n  \n}',
  );
  assert.equal(
    generateSnippet('function', 'login', PY, UNIT4)?.text,
    'def login():\n    pass',
  );
  assert.equal(
    generateSnippet('class', undefined, JS, UNIT2)?.text,
    'class MyClass {\n  \n}',
  );
  assert.equal(
    generateSnippet('class', 'user service', PY, UNIT4)?.text,
    'class UserService:\n    pass',
  );
});
