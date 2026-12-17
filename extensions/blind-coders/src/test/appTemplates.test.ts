import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_TEMPLATES,
  APP_TEMPLATE_IDS,
  describeTemplate,
  parseMuseScaffold,
  resolveSpokenTemplateName,
  validateScaffoldFile,
} from '../appTemplates';

test('every template has three files that pass validation', () => {
  assert.deepEqual(APP_TEMPLATE_IDS, ['login', 'signup', 'form', 'navbar', 'dashboard']);
  for (const id of APP_TEMPLATE_IDS) {
    const template = APP_TEMPLATES[id];
    assert.equal(template.files.length, 3, `${id} should have 3 files`);
    const paths = template.files.map((file) => file.path).sort();
    assert.deepEqual(paths, [`${id}.css`, `${id}.html`, `${id}.js`]);
    for (const file of template.files) {
      assert.equal(validateScaffoldFile(file.path, file.content), undefined, file.path);
      assert.ok(file.description.length > 10, `${file.path} needs a description`);
      assert.ok(file.editHint.length > 10, `${file.path} needs an edit hint`);
    }
  }
});

test('login and signup pages link to each other and reference their own files', () => {
  const login = APP_TEMPLATES.login.files.find((file) => file.path === 'login.html')!;
  assert.match(login.content, /href="login\.css"/);
  assert.match(login.content, /src="login\.js"/);
  assert.match(login.content, /href="signup\.html"/);
  assert.match(login.content, /<form[^>]*id="login-form"/);
  assert.match(login.content, /role="alert"/);
  const signup = APP_TEMPLATES.signup.files.find((file) => file.path === 'signup.html')!;
  assert.match(signup.content, /href="login\.html"/);
  assert.match(signup.content, /id="confirm-password"/);
});

test('dashboard JS renders from data and navbar JS toggles the menu', () => {
  const dashboard = APP_TEMPLATES.dashboard.files.find((file) => file.path === 'dashboard.js')!;
  assert.match(dashboard.content, /stats\.map/);
  assert.match(dashboard.content, /activity\.map/);
  assert.match(dashboard.content, /addEventListener\('click', render\)/);
  const navbar = APP_TEMPLATES.navbar.files.find((file) => file.path === 'navbar.js')!;
  assert.match(navbar.content, /aria-expanded/);
  assert.match(navbar.content, /Escape/);
});

test('spoken template names resolve both spellings', () => {
  assert.equal(resolveSpokenTemplateName('login page'), 'login');
  assert.equal(resolveSpokenTemplateName('sign in form'), 'login');
  assert.equal(resolveSpokenTemplateName('signup form'), 'signup');
  assert.equal(resolveSpokenTemplateName('sign up page'), 'signup');
  assert.equal(resolveSpokenTemplateName('contact form'), 'form');
  assert.equal(resolveSpokenTemplateName('nav bar'), 'navbar');
  assert.equal(resolveSpokenTemplateName('navigation bar'), 'navbar');
  assert.equal(resolveSpokenTemplateName('dashboard'), 'dashboard');
  assert.equal(resolveSpokenTemplateName('to-do list'), undefined);
});

test('the walkthrough names every file, what it does, and where to edit', () => {
  const spoken = describeTemplate(APP_TEMPLATES.login);
  assert.match(spoken, /^I built a login page: 3 files\./);
  for (const file of APP_TEMPLATES.login.files) {
    assert.ok(spoken.includes(file.path), `walkthrough should name ${file.path}`);
    assert.ok(spoken.includes(file.description), `walkthrough should say what ${file.path} does`);
    assert.ok(spoken.includes(file.editHint), `walkthrough should say where to edit ${file.path}`);
  }
});

test('validation rejects a broken file of each kind', () => {
  assert.match(validateScaffoldFile('login.html', '<html>no doctype')!, /doctype/);
  assert.match(validateScaffoldFile('login.html', '<!DOCTYPE html><html>')!, /closing html tag/);
  assert.match(
    validateScaffoldFile('login.html', '<!DOCTYPE html><html><form></html>')!,
    /never closes/,
  );
  assert.match(validateScaffoldFile('login.css', '.card { color: red;')!, /unbalanced braces/);
  assert.match(validateScaffoldFile('login.js', 'function broken( {')!, /JavaScript error/);
  assert.match(validateScaffoldFile('login.js', '   ')!, /empty/);
  assert.equal(validateScaffoldFile('login.js', 'var x = 1;'), undefined);
});

test('a valid Muse JSON answer is accepted, fences and prose included', () => {
  const template = APP_TEMPLATES.login;
  const payload = Object.fromEntries(
    template.files.map((file) => [file.path, file.content]),
  );
  const answer = `Here is your login page:\n\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`\nLet me know if you want changes.`;
  const parsed = parseMuseScaffold(answer, template);
  assert.ok(parsed);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].path, 'login.html');
  assert.equal(parsed[0].content, template.files[0].content);
  // Descriptions and edit hints still come from the template, not Muse.
  assert.equal(parsed[0].description, template.files[0].description);
});

test('a Muse answer with a missing file, bad JSON or broken JS is rejected', () => {
  const template = APP_TEMPLATES.login;
  const missing = JSON.stringify({ 'login.html': template.files[0].content });
  assert.equal(parseMuseScaffold(missing, template), undefined);
  assert.equal(parseMuseScaffold('not json at all', template), undefined);
  assert.equal(parseMuseScaffold('{"login.html": 42}', template), undefined);
  const broken = Object.fromEntries(template.files.map((file) => [
    file.path,
    file.path.endsWith('.js') ? 'function broken( {' : file.content,
  ]));
  assert.equal(parseMuseScaffold(JSON.stringify(broken), template), undefined);
  const empty = Object.fromEntries(template.files.map((file) => [
    file.path,
    file.path.endsWith('.css') ? '' : file.content,
  ]));
  assert.equal(parseMuseScaffold(JSON.stringify(empty), template), undefined);
});

test('validateScaffoldFile rejects an oversized scaffold file', () => {
  const huge = `<!DOCTYPE html><html>${'x'.repeat(200_001)}</html>`;
  assert.match(validateScaffoldFile('login.html', huge) ?? '', /too large/);
});

test('prototype keys are not spoken template names', () => {
  // Regression: "build me a constructor" resolved through
  // Object.prototype and handed the builder a function as template id.
  assert.equal(resolveSpokenTemplateName('constructor'), undefined);
  assert.equal(resolveSpokenTemplateName('__proto__'), undefined);
  assert.equal(resolveSpokenTemplateName('login page'), 'login');
});
