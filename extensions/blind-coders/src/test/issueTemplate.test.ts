/**
 * GitHub issue / pull request template reader tests — the
 * focused YAML form parser (fields in order, required flags,
 * dropdown/checkbox options, guidance text, malformed forms
 * named unreadable), config.yml (blank issues, contact
 * links), markdown templates (frontmatter, headings,
 * checklist), name matching, spoken formats in English and
 * Hindi, discovery candidates, and phrase parsing with
 * negations refused and neighbours (voice GitHub, list/create
 * issue, accessibility issues, snippets, explain this file)
 * not hijacked. Plain node:test; the workspace wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatIssueTemplateAmbiguous,
  formatIssueTemplateAsk,
  formatIssueTemplateList,
  formatIssueTemplateNotFound,
  formatNoIssueTemplates,
  formatNoPullRequestTemplate,
  formatPullRequestTemplateAsk,
  issueTemplateDir,
  legacyIssueTemplateFiles,
  matchIssueTemplates,
  normalizeTemplateName,
  parseIssueForm,
  parseIssueTemplateConfig,
  parseMarkdownIssueTemplate,
  parseMarkdownTemplate,
  parsePullRequestTemplate,
  pullRequestTemplateDir,
  pullRequestTemplateFiles,
  templateAncestorDirs,
  templateFileName,
} from '../issueTemplatePure';
import type { IssueTemplateSet } from '../issueTemplatePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp, resolveHelpTopic } from '../help';

const BUG_FORM = [
  'name: Bug Report',
  'description: Report a bug so we can fix it',
  'title: "[Bug]: "',
  'labels: ["bug", "triage"]',
  'assignees:',
  '  - octocat',
  'body:',
  '  - type: markdown',
  '    attributes:',
  '      value: |',
  '        Thanks for reporting.',
  '        Please search existing issues first.',
  '  - type: textarea',
  '    id: what-happened',
  '    attributes:',
  '      label: What happened?',
  '      description: Tell us what you saw',
  '      placeholder: It crashed when...',
  '    validations:',
  '      required: true',
  '  - type: dropdown',
  '    id: version',
  '    attributes:',
  '      label: Version',
  '      multiple: true',
  '      options:',
  '        - 1.0',
  '        - 2.0',
  '    validations:',
  '      required: true',
  '  - type: checkboxes',
  '    id: conduct',
  '    attributes:',
  '      label: Code of Conduct',
  '      options:',
  '        - label: I agree to follow it',
  '          required: true',
  '  - type: input',
  '    id: contact',
  '    attributes:',
  '      label: Contact details',
  '',
].join('\n');

const BUG = parseIssueForm('.github/ISSUE_TEMPLATE/bug.yml', BUG_FORM);

const FEATURE_MD = [
  '---',
  'name: Feature Request',
  'about: Suggest an idea',
  'labels: enhancement, idea',
  '---',
  '## Problem',
  '',
  '## Proposed solution',
  '',
  '- [ ] I searched existing issues',
  '- [x] I checked the docs',
  '```md',
  '## Not a heading',
  '- [ ] Not a checklist item',
  '```',
].join('\n');

const FEATURE = parseMarkdownIssueTemplate(
  '.github/ISSUE_TEMPLATE/feature.md',
  FEATURE_MD,
);

const CONFIG = parseIssueTemplateConfig(
  '.github/ISSUE_TEMPLATE/config.yml',
  [
    'blank_issues_enabled: false',
    'contact_links:',
    '  - name: Community Support',
    '    url: https://example.com/support',
    '    about: Ask the community',
    '  - name: Security',
    '    url: https://example.com/security',
    '    about: Report privately',
  ].join('\n'),
);

const SET: IssueTemplateSet = {
  templates: [BUG, FEATURE],
  config: CONFIG,
  truncated: 0,
};

test('form: name, description, labels and fields in order', () => {
  assert.equal(BUG.unreadable, undefined);
  assert.equal(BUG.name, 'Bug Report');
  assert.equal(BUG.about, 'Report a bug so we can fix it');
  assert.deepEqual(BUG.labels, ['bug', 'triage']);
  assert.deepEqual(
    BUG.fields.map((field) => field.type),
    ['markdown', 'textarea', 'dropdown', 'checkboxes', 'input'],
  );
});

test('form: guidance, required flags, placeholder and description', () => {
  const [guidance, happened, , , contact] = BUG.fields;
  assert.match(guidance.value ?? '', /Thanks for reporting\./);
  assert.match(guidance.value ?? '', /search existing issues/);
  assert.equal(happened.label, 'What happened?');
  assert.equal(happened.required, true);
  assert.equal(happened.description, 'Tell us what you saw');
  assert.equal(happened.placeholder, 'It crashed when...');
  assert.equal(contact.required, false);
});

test('form: dropdown options stay as written, multiple is kept', () => {
  const version = BUG.fields[2];
  assert.deepEqual(
    version.options.map((option) => option.label),
    ['1.0', '2.0'],
  );
  assert.equal(version.multiple, true);
  assert.equal(version.required, true);
});

test('form: checkbox options carry their own required flag', () => {
  const conduct = BUG.fields[3];
  assert.equal(conduct.label, 'Code of Conduct');
  assert.deepEqual(conduct.options, [
    { label: 'I agree to follow it', required: true },
  ]);
});

test('form: block-list labels and quoted scalars', () => {
  const form = parseIssueForm(
    '.github/ISSUE_TEMPLATE/x.yaml',
    [
      "name: 'It''s a form'",
      'description: "Quoted: with colon"',
      'labels:',
      '  - bug',
      '  - needs-info',
      'body:',
      '  - type: input',
      '    attributes:',
      '      label: Summary',
    ].join('\n'),
  );
  assert.equal(form.name, "It's a form");
  assert.equal(form.about, 'Quoted: with colon');
  assert.deepEqual(form.labels, ['bug', 'needs-info']);
});

test('form: malformed YAML is named unreadable, never half-read', () => {
  for (const text of [
    'name: [unclosed\nbody: nope\n',
    'just some words\n',
    'description: no name, no body\n',
    'name: Empty\nbody: []\n',
    'name: Tabs\nbody:\n\t- type: input\n',
    'name: No type\nbody:\n  - attributes:\n      label: X\n',
  ]) {
    const form = parseIssueForm('.github/ISSUE_TEMPLATE/broken.yml', text);
    assert.equal(form.unreadable, 'malformed', text);
    // Named by its parsed name when one could be read, else
    // by its file name — either way it is named, not dropped.
    assert.match(form.name, /^(?:broken|Empty|No type|Tabs)$/);
  }
});

test('form: values that cannot be read are named, not invented', () => {
  const form = parseIssueForm(
    '.github/ISSUE_TEMPLATE/odd.yml',
    [
      'name: Odd Form',
      'description: &anchor anchored text',
      'labels: {bug: true}',
      'body:',
      '  - type: input',
      '    attributes:',
      '      label: Summary',
      '      placeholder: *anchor',
    ].join('\n'),
  );
  assert.equal(form.unreadable, undefined);
  assert.equal(form.about, undefined);
  assert.deepEqual(form.labels, []);
  assert.deepEqual(form.unreadableValues, ['description', 'labels']);
  assert.deepEqual(form.fields[0].unreadable, ['placeholder']);
  assert.match(formatIssueTemplateAsk(form), /placeholder could not be read/);
});

test('config: blank issues and contact links', () => {
  assert.equal(CONFIG.blankIssuesEnabled, false);
  assert.deepEqual(
    CONFIG.contactLinks.map((link) => link.name),
    ['Community Support', 'Security'],
  );
  const enabled = parseIssueTemplateConfig(
    '.github/ISSUE_TEMPLATE/config.yml',
    'blank_issues_enabled: true\n',
  );
  assert.equal(enabled.blankIssuesEnabled, true);
  const broken = parseIssueTemplateConfig(
    '.github/ISSUE_TEMPLATE/config.yml',
    'blank_issues_enabled: "false"\ncontact_links: nope\n',
  );
  assert.equal(broken.blankIssuesEnabled, undefined);
  assert.deepEqual(broken.unreadableValues, [
    'blank_issues_enabled',
    'contact_links',
  ]);
});

test('markdown: frontmatter name/about/labels, headings, checklist', () => {
  assert.equal(FEATURE.name, 'Feature Request');
  assert.equal(FEATURE.about, 'Suggest an idea');
  assert.deepEqual(FEATURE.labels, ['enhancement', 'idea']);
  assert.deepEqual(FEATURE.headings, ['Problem', 'Proposed solution']);
  assert.deepEqual(FEATURE.checklist, [
    'I searched existing issues',
    'I checked the docs',
  ]);
});

test('markdown: broken frontmatter is named, headings still read', () => {
  const template = parseMarkdownIssueTemplate(
    'ISSUE_TEMPLATE.md',
    '---\nname: [unclosed\n---\n## Summary\n',
  );
  assert.equal(template.name, 'issue template');
  assert.deepEqual(template.unreadableValues, ['frontmatter']);
  assert.deepEqual(template.headings, ['Summary']);
});

test('markdown: setext headings, links spoken as text', () => {
  const parts = parseMarkdownTemplate(
    [
      'Summary',
      '=======',
      '',
      '## See [the guide](https://example.com)',
      '---',
      '',
      '- [ ] Done?',
    ].join('\n'),
  );
  assert.deepEqual(parts.headings, ['Summary', 'See the guide']);
  assert.deepEqual(parts.checklist, ['Done?']);
});

test('pull request template: headings and checklist', () => {
  const pr = parsePullRequestTemplate(
    '.github/PULL_REQUEST_TEMPLATE.md',
    '## Summary\n\n## Test plan\n\n- [ ] Tests pass\n- [ ] Docs updated\n',
  );
  assert.equal(pr.name, 'pull request template');
  assert.deepEqual(pr.headings, ['Summary', 'Test plan']);
  assert.deepEqual(pr.checklist, ['Tests pass', 'Docs updated']);
  const spoken = formatPullRequestTemplateAsk({
    templates: [pr],
    truncated: 0,
  });
  assert.match(spoken, /asks under these headings: 1\. Summary 2\. Test plan/);
  assert.match(spoken, /Checklist: checkbox: Tests pass; checkbox: Docs updated\./);
  assert.match(spoken, /submitted nothing/);
});

test('list format: names, about, labels, blank issues, contact links', () => {
  const spoken = formatIssueTemplateList(SET);
  assert.match(spoken, /^This repo has 2 issue templates:/);
  assert.match(spoken, /1\. Bug Report — Report a bug so we can fix it\./);
  assert.match(spoken, /Labels: bug, triage\./);
  assert.match(spoken, /2\. Feature Request — Suggest an idea\./);
  assert.match(spoken, /Blank issues are disabled, so you must pick a template\./);
  assert.match(spoken, /Contact links: Community Support — Ask the community; Security/);
  assert.doesNotMatch(spoken, /example\.com/);
  assert.match(spoken, /submitted nothing/);
});

test('list format: unreadable form named, others still listed', () => {
  const broken = parseIssueForm('.github/ISSUE_TEMPLATE/broken.yml', 'nope\n');
  const spoken = formatIssueTemplateList({
    templates: [BUG, broken],
    truncated: 0,
  });
  assert.match(spoken, /1\. Bug Report/);
  assert.match(
    spoken,
    /\.github\/ISSUE_TEMPLATE\/broken\.yml could not be read as an issue form/,
  );
  assert.match(spoken, /blank issues stay at the GitHub default: enabled/);
});

test('ask format: fields in order with type and required', () => {
  const spoken = formatIssueTemplateAsk(BUG);
  assert.match(spoken, /^The Bug Report template \(\.github\/ISSUE_TEMPLATE\/bug\.yml\) asks 4 things:/);
  assert.match(spoken, /1\. Guidance text: Thanks for reporting\./);
  assert.match(spoken, /2\. What happened\? — a text box, required\./);
  assert.match(spoken, /Placeholder: It crashed when\.\.\./);
  assert.match(spoken, /3\. Version — a dropdown, required\. You can pick more than one\. Options: 1\.0, 2\.0\./);
  assert.match(spoken, /4\. Code of Conduct — checkboxes, optional\. Options: I agree to follow it \(required\)\./);
  assert.match(spoken, /5\. Contact details — a one-line input, optional\./);
});

test('ask format: markdown headings are the questions', () => {
  const spoken = formatIssueTemplateAsk(FEATURE);
  assert.match(spoken, /asks under these headings: 1\. Problem 2\. Proposed solution/);
  assert.match(spoken, /Checklist: checkbox: I searched existing issues/);
});

test('ask format: long guidance and options are capped', () => {
  const many = parseIssueForm(
    '.github/ISSUE_TEMPLATE/many.yml',
    [
      'name: Many',
      'body:',
      '  - type: markdown',
      '    attributes:',
      `      value: ${'word '.repeat(80)}`,
      '  - type: dropdown',
      '    attributes:',
      '      label: Pick',
      '      options:',
      ...Array.from({ length: 12 }, (_, i) => `        - option ${i + 1}`),
    ].join('\n'),
  );
  const spoken = formatIssueTemplateAsk(many);
  assert.match(spoken, /…/);
  assert.match(spoken, /and 4 more\./);
  assert.doesNotMatch(spoken, /option 12/);
});

test('hindi formats are Devanagari', () => {
  const list = formatIssueTemplateList(SET, 'hi');
  assert.match(list, /इस repo में 2 issue template हैं/);
  assert.match(list, /Blank issue बंद हैं/);
  assert.match(list, /कुछ submit नहीं किया/);
  const ask = formatIssueTemplateAsk(BUG, 'hi');
  assert.match(ask, /4 चीज़ें माँगता है/);
  assert.match(ask, /एक बड़ा text box, ज़रूरी/);
  assert.match(ask, /विकल्प: 1\.0, 2\.0/);
  assert.match(formatNoIssueTemplates('hi'), /कोई issue template नहीं मिला/);
  assert.match(formatNoPullRequestTemplate('hi'), /कोई pull request template नहीं मिला/);
});

test('no-template refusals name the locations checked', () => {
  assert.match(formatNoIssueTemplates(), /\.github\/ISSUE_TEMPLATE folder/);
  assert.match(formatNoIssueTemplates(), /docs\/ISSUE_TEMPLATE\.md/);
  assert.match(formatNoPullRequestTemplate(), /\.github\/pull_request_template\.md/);
  assert.match(formatNoPullRequestTemplate(), /\.github\/PULL_REQUEST_TEMPLATE folder/);
});

test('matching: normalized name contains, file name too', () => {
  assert.equal(normalizeTemplateName('Bug-Report!'), 'bug report');
  assert.equal(templateFileName('.github/ISSUE_TEMPLATE/bug_report.yml'), 'bug report');
  assert.deepEqual(matchIssueTemplates(SET.templates, 'bug'), [BUG]);
  assert.deepEqual(matchIssueTemplates(SET.templates, 'feature request'), [FEATURE]);
  assert.deepEqual(matchIssueTemplates(SET.templates, 'security'), []);
  assert.match(formatIssueTemplateNotFound('security', SET), /No issue template matching "security"/);
  assert.match(formatIssueTemplateNotFound('security', SET), /Bug Report, Feature Request/);
  const ambiguous = formatIssueTemplateAmbiguous('report', [BUG, FEATURE]);
  assert.match(ambiguous, /2 templates match "report"/);
  assert.match(ambiguous, /Which one\?/);
});

test('discovery candidates walk up to the workspace root', () => {
  assert.deepEqual(templateAncestorDirs('src/deep/file.js'), [
    'src/deep',
    'src',
    '',
  ]);
  assert.deepEqual(templateAncestorDirs(undefined), ['']);
  assert.equal(issueTemplateDir(''), '.github/ISSUE_TEMPLATE');
  assert.equal(issueTemplateDir('sub'), 'sub/.github/ISSUE_TEMPLATE');
  assert.deepEqual(legacyIssueTemplateFiles(''), [
    '.github/ISSUE_TEMPLATE.md',
    '.github/issue_template.md',
    'ISSUE_TEMPLATE.md',
    'issue_template.md',
    'docs/ISSUE_TEMPLATE.md',
    'docs/issue_template.md',
  ]);
  assert.equal(pullRequestTemplateDir(''), '.github/PULL_REQUEST_TEMPLATE');
  assert.ok(pullRequestTemplateFiles('').includes('.github/pull_request_template.md'));
  assert.ok(pullRequestTemplateFiles('').includes('docs/PULL_REQUEST_TEMPLATE.md'));
});

test('phrases: list, named ask and pull request ask in English', () => {
  assert.deepEqual(parseVoiceCommand('what issue templates does this repo have'), {
    type: 'issueTemplatesList',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list issue templates'), {
    type: 'issueTemplatesList',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the bug report template ask'), {
    type: 'issueTemplateAsk',
    name: 'bug report',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read the feature request template'), {
    type: 'issueTemplateAsk',
    name: 'feature request',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the issue template ask'), {
    type: 'issueTemplateAsk',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does the pull request template ask'), {
    type: 'pullRequestTemplateAsk',
    language: 'en',
  });
});

test('phrases: Hindi and Hinglish asks answer in Hindi', () => {
  for (const phrase of [
    'issue templates batao',
    'यह repo issue mein kya maangta hai',
    'यह repo issue में क्या माँगता है',
    'issue templates बताओ',
  ]) {
    assert.deepEqual(
      parseVoiceCommand(phrase),
      { type: 'issueTemplatesList', language: 'hi' },
      phrase,
    );
  }
  assert.deepEqual(parseVoiceCommand('bug report template kya poochta hai'), {
    type: 'issueTemplateAsk',
    name: 'bug report',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('bug report template क्या पूछता है'), {
    type: 'issueTemplateAsk',
    name: 'bug report',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('pull request template batao'), {
    type: 'pullRequestTemplateAsk',
    language: 'hi',
  });
});

test('phrases: negations are refused as unknown', () => {
  for (const phrase of [
    'do not read the issue templates',
    "don't list issue templates",
    'never read the pull request template',
    'issue templates mat batao',
    'bug report template mat batao',
    'issue templates मत बताओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  const neighbours: [string, string][] = [
    ['create a pull request', 'createPullRequest'],
    ['review the pull request', 'reviewPullRequest'],
    ['merge the pull request', 'mergePullRequest'],
    ['explain this file', 'describeFile'],
    ['list snippets', 'listSnippets'],
    ['what does this function do', 'explainFunction'],
    ['accessibility issues in this file', 'a11yAudit'],
  ];
  for (const [phrase, type] of neighbours) {
    assert.equal(parseVoiceCommand(phrase).type, type, phrase);
  }
  // Not claimed at all: no list/create-issue reader exists,
  // and reading a pull request itself is not the template.
  for (const phrase of [
    'list issues',
    'create an issue',
    'read the pull request',
    'insert a template',
  ]) {
    const intent = parseVoiceCommand(phrase);
    assert.notEqual(intent.type, 'issueTemplatesList', phrase);
    assert.notEqual(intent.type, 'issueTemplateAsk', phrase);
    assert.notEqual(intent.type, 'pullRequestTemplateAsk', phrase);
  }
});

test('help: issue template aliases reach the git topic, under 500', () => {
  for (const alias of [
    'issue template',
    'issue templates',
    'pull request template',
    'bug report',
  ]) {
    assert.equal(resolveHelpTopic(alias)?.id, 'git', alias);
    assert.ok(formatHelp(alias).length < 500, alias);
  }
  assert.ok(formatHelp().length < 500, 'overview under 500');
  assert.ok(formatHelp('git').length < 500, 'git topic under 500');
});

test('README states the real command total everywhere', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 0);
  for (const total of stated) {
    assert.equal(total, pkg.contributes.commands.length);
  }
  assert.match(readme, /issue templates does this repo have/);
});
