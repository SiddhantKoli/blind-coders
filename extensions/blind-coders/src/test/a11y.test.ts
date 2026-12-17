/**
 * Accessibility-audit tests — pure scanner (images, labels,
 * nameless buttons/links, headings, lang, clickable divs,
 * positive tabindex, placeholder-only labels), JSX expressions,
 * comments, spread props, Vue spellings, spoken formatting in
 * English and Hindi, phrase parsing, negations and the critical
 * neighbour non-hijack set: the rendered-page "list headings"
 * and the diagnostics "next error" / "list errors". Plain
 * node:test; the editor wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditMarkup,
  formatA11yAudit,
  formatA11yIssueStep,
  formatA11yStructure,
} from '../a11yPure';
import { parseVoiceCommand } from '../parser';

const kinds = (source: string): string[] =>
  auditMarkup(source).issues.map((issue) => issue.kind);

test('images: missing alt flagged, empty alt decorative, dynamic alt present', () => {
  const audit = auditMarkup(
    '<img src="a.png">\n<img src="b.png" alt="">\n' +
      '<img src="c.png" alt={label}>\n<img src="d.png" alt="A cat">\n' +
      '<img src="e.png" alt={\'\'}>',
  );
  assert.deepEqual(
    audit.issues.map((i) => [i.kind, i.line]),
    [['img-missing-alt', 1]],
  );
  assert.equal(audit.decorativeImages, 2);
  assert.match(formatA11yAudit(audit, 'page.jsx'), /decorative, which is fine/);
});

test('spread props and aria-hidden suppress missing-attribute flags', () => {
  assert.deepEqual(kinds('<img {...props}/><button {...p}/>'), []);
  assert.deepEqual(kinds('<img src="x" aria-hidden="true">'), []);
  assert.deepEqual(kinds('<img src="x" role="presentation">'), []);
});

test('inputs: label wrapping, for/htmlFor, aria-label all count', () => {
  assert.deepEqual(kinds('<input type="text">'), ['input-no-label']);
  assert.deepEqual(kinds('<label>Name <input></label>'), []);
  assert.deepEqual(
    kinds('<label for="n">Name</label><input id="n">'),
    [],
  );
  assert.deepEqual(
    kinds('<label htmlFor="n">Name</label><input id="n">'),
    [],
  );
  assert.deepEqual(kinds('<input aria-label="Name">'), []);
  assert.deepEqual(kinds('<input aria-label={label}>'), []);
  assert.deepEqual(kinds('<input aria-labelledby="n">'), []);
  assert.deepEqual(kinds('<select></select>'), ['input-no-label']);
  assert.deepEqual(kinds('<textarea aria-label="Bio"></textarea>'), []);
  assert.deepEqual(kinds('<input type="hidden">'), []);
  assert.deepEqual(kinds('<input type="submit" value="Go">'), []);
});

test('placeholder-only label is its own issue, not a plain missing label', () => {
  assert.deepEqual(kinds('<input placeholder="Your name">'), [
    'placeholder-only-label',
  ]);
  assert.deepEqual(
    kinds('<input placeholder="Your name" aria-label="Name">'),
    [],
  );
});

test('buttons and links need a name: text, aria-label, nested alt, expression', () => {
  assert.deepEqual(kinds('<button></button>'), ['button-no-name']);
  assert.deepEqual(kinds('<button/>'), ['button-no-name']);
  assert.deepEqual(kinds('<button>Save</button>'), []);
  assert.deepEqual(kinds('<button aria-label="Close"></button>'), []);
  assert.deepEqual(kinds('<button>{label}</button>'), []);
  assert.deepEqual(
    kinds('<button><img src="x" alt="Save"></button>'),
    [],
  );
  assert.deepEqual(kinds('<button><span>Save</span></button>'), []);
  assert.deepEqual(kinds('<a href="/x"></a>'), ['link-no-name']);
  assert.deepEqual(kinds('<a href="/x">Home</a>'), []);
  assert.deepEqual(kinds('<a href="/x" aria-label="Home"></a>'), []);
});

test('headings: skips and multiple h1 flagged, normal order fine', () => {
  assert.deepEqual(kinds('<h1>A</h1><h3>B</h3>'), ['heading-skip']);
  assert.deepEqual(kinds('<h1>A</h1><h1>B</h1>'), ['multiple-h1']);
  assert.deepEqual(
    kinds('<h1>A</h1><h2>B</h2><h3>C</h3><h2>D</h2>'),
    [],
  );
  const audit = auditMarkup('<h1>Title</h1><h2>Part <em>one</em></h2>');
  assert.deepEqual(audit.headings, [
    { level: 1, text: 'Title', line: 1 },
    { level: 2, text: 'Part one', line: 1 },
  ]);
});

test('html lang: missing or empty flagged, dynamic counts', () => {
  assert.deepEqual(kinds('<html><body></body></html>'), ['html-no-lang']);
  assert.deepEqual(kinds('<html lang=""><body></body></html>'), [
    'html-no-lang',
  ]);
  assert.deepEqual(kinds('<html lang="hi"><body></body></html>'), []);
  assert.deepEqual(kinds('<html lang={locale}><body></body></html>'), []);
  // A fragment with no html tag is not flagged for lang.
  assert.deepEqual(kinds('<main><h1>T</h1></main>'), []);
});

test('clickable div/span needs role and a reachable tabindex', () => {
  assert.deepEqual(kinds('<div onClick={go}>Tap</div>'), [
    'clickable-no-role-tabindex',
  ]);
  assert.deepEqual(kinds('<span onClick={go} role="button">Tap</span>'), [
    'clickable-no-role-tabindex',
  ]);
  assert.deepEqual(kinds('<div onClick={go} tabIndex={0}>Tap</div>'), [
    'clickable-no-role-tabindex',
  ]);
  assert.deepEqual(
    kinds('<div onClick={go} role="button" tabIndex={-1}>Tap</div>'),
    ['clickable-no-role-tabindex'],
  );
  assert.deepEqual(
    kinds('<div onClick={go} role="button" tabIndex={0}>Tap</div>'),
    [],
  );
  assert.deepEqual(kinds('<div>Not clickable</div>'), []);
  assert.deepEqual(kinds('<button onClick={go}>Tap</button>'), []);
});

test('positive tabindex flagged in string and expression form', () => {
  assert.deepEqual(kinds('<p tabIndex={3}>x</p>'), ['positive-tabindex']);
  assert.deepEqual(kinds('<p tabindex="2">x</p>'), ['positive-tabindex']);
  assert.deepEqual(kinds('<p tabIndex={0}>x</p>'), []);
  assert.deepEqual(kinds('<p tabIndex={-1}>x</p>'), []);
  assert.deepEqual(kinds('<p tabIndex={level}>x</p>'), []);
});

test('comments are never counted: HTML, JSX, block and line', () => {
  const source = [
    '<!-- <img src="a.png"> -->',
    '{/* <button></button> */}',
    '/* <input> */',
    '// <a href="/x"></a>',
    '<img src="b.png" alt="Cat">',
  ].join('\n');
  assert.deepEqual(kinds(source), []);
});

test('JSX expressions with > do not truncate the tag', () => {
  assert.deepEqual(kinds('<div onClick={() => a > b}>x</div>'), [
    'clickable-no-role-tabindex',
  ]);
  assert.deepEqual(kinds('<img alt="a > b" src="x">'), []);
  assert.deepEqual(
    kinds('const y = foo<string>(); return <main><h1>T</h1></main>;'),
    [],
  );
});

test('Vue spellings: @click, v-model, bound alt', () => {
  assert.deepEqual(
    kinds('<template><img :src="x"><div @click="go">t</div>' +
      '<input v-model="n"></template>'),
    ['img-missing-alt', 'clickable-no-role-tabindex', 'input-no-label'],
  );
  assert.deepEqual(kinds('<img :alt="label" src="x">'), []);
});

test('components are not flagged, their children still scan', () => {
  assert.deepEqual(kinds('<Button></Button><Image src="x"/>'), []);
  assert.deepEqual(kinds('<Card><img src="x"></Card>'), [
    'img-missing-alt',
  ]);
});

test('landmarks: native tags, page-level header/footer, labelled section/form', () => {
  const audit = auditMarkup(
    '<header>h</header><nav aria-label="Primary"></nav><main>m</main>' +
      '<aside>a</aside><section aria-label="News"></section>' +
      '<section></section><form aria-label="Search"></form>' +
      '<footer>f</footer><article><header>inner</header></article>' +
      '<div role="search"></div>',
  );
  assert.deepEqual(
    audit.landmarks.map((l) => l.kind),
    [
      'banner', 'navigation', 'main', 'complementary', 'region',
      'form', 'contentinfo', 'search',
    ],
  );
  assert.equal(audit.landmarks[1].label, 'Primary');
});

test('audit summary caps issues, names lines, admits it is a static scan', () => {
  const source = Array.from(
    { length: 12 },
    (_, n) => `<img src="${n}.png">`,
  ).join('\n');
  const spoken = formatA11yAudit(auditMarkup(source), 'page.jsx');
  assert.match(spoken, /12 issues found/);
  assert.match(spoken, /Line 1: this image has no alt text/);
  assert.match(spoken, /And 4 more issues/);
  assert.match(spoken, /not a full axe test/);
  assert.match(spoken, /next accessibility issue/);
});

test('clean file and no-markup file are spoken honestly', () => {
  assert.match(
    formatA11yAudit(
      auditMarkup('<main><h1>T</h1><img src="x" alt="Cat"></main>'),
      'page.jsx',
    ),
    /no issues found/,
  );
  assert.match(
    formatA11yAudit(auditMarkup('const x = 1;\n'), 'app.ts'),
    /no HTML or JSX markup/,
  );
});

test('structure speaks headings and landmarks with lines', () => {
  const audit = auditMarkup(
    '<header>h</header>\n<main><h1>Title</h1><h2>Part</h2></main>',
  );
  const spoken = formatA11yStructure(audit, 'page.jsx');
  assert.match(spoken, /h1 at line 2: Title/);
  assert.match(spoken, /h2 at line 2: Part/);
  assert.match(spoken, /banner at line 1/);
  assert.match(spoken, /main at line 2/);
  assert.match(
    formatA11yStructure(auditMarkup('<p>hi</p>'), 'page.jsx'),
    /no headings.*no landmarks/,
  );
});

test('issue step speaks position and fix; Hindi answers in Hindi', () => {
  const issue = auditMarkup('<img src="x">').issues[0];
  assert.match(
    formatA11yIssueStep(issue, 0, 3, false),
    /Issue 1 of 3, line 1: this image has no alt text\. Fix: Add alt/,
  );
  assert.match(
    formatA11yIssueStep(issue, 0, 3, true),
    /Back to the top of the file/,
  );
  const hindi = formatA11yAudit(auditMarkup('<img src="x">'), 'page.jsx', 'hi');
  assert.match(hindi, /accessibility check: 1 issue mile/);
  assert.match(hindi, /alt text nahi hai/);
  assert.match(hindi, /static scan hai, poora axe test nahi/);
});

test('phrases: audit, next issue and structure in English', () => {
  for (const phrase of [
    'check accessibility of this file',
    'accessibility audit',
    'check this file for accessibility',
    'how accessible is this file',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'a11yAudit', phrase);
  }
  assert.equal(
    parseVoiceCommand('next accessibility issue').type,
    'a11yNextIssue',
  );
  for (const phrase of [
    'list headings and landmarks in this page',
    'list headings and landmarks',
    'list landmarks',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'a11yStructure', phrase);
  }
});

test('phrases: Hindi and Hinglish ask, Hindi answers', () => {
  const audit = parseVoiceCommand('is file ki accessibility check karo');
  assert.deepEqual(audit, { type: 'a11yAudit', language: 'hi' });
  assert.deepEqual(parseVoiceCommand('agla accessibility issue'), {
    type: 'a11yNextIssue',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('headings aur landmarks batao'),
    { type: 'a11yStructure', language: 'hi' },
  );
  assert.equal(
    parseVoiceCommand('एक्सेसिबिलिटी ऑडिट करो').type,
    'a11yAudit',
  );
});

test('negations are refused, never run', () => {
  for (const phrase of [
    'do not check accessibility of this file',
    "don't run an accessibility audit",
    'accessibility mat check karo',
    'agla accessibility issue mat batao',
    'एक्सेसिबिलिटी मत जाँचो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked: page preview and diagnostics', () => {
  assert.equal(parseVoiceCommand('list headings').type, 'readPageHeadings');
  assert.equal(
    parseVoiceCommand('read the headings').type,
    'readPageHeadings',
  );
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('list errors').type, 'listErrors');
  assert.equal(parseVoiceCommand('read problems').type, 'readProblems');
  assert.equal(
    parseVoiceCommand('turn on high contrast').type,
    'highContrastOn',
  );
});
