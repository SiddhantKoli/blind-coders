/**
 * Packer template reader tests — the pure HCL scanner (strings
 * with nested interpolation, heredocs, comments, brace
 * matching, malformed warnings), required plugins, sources
 * with whitelisted key attributes, ordered provisioners,
 * sensitive-default hiding, `.pkrvars` names-only handling,
 * legacy JSON naming, spoken formats in English and Hindi,
 * file selection caps, and phrase parsing with negations
 * refused and neighbours (terraform, vagrant, explain this
 * file) not hijacked. Plain node:test; the folder wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  firstProgramOf,
  formatExplainPacker,
  formatListPackerProvisioners,
  formatNoPacker,
  formatPackerVariables,
  isLegacyPackerJsonName,
  isPackerFileName,
  isPackerVarFileName,
  isSensitivePackerName,
  parsePackerTemplate,
  parsePkrvarsKeys,
  selectPackerFiles,
  spokenPackerString,
} from '../packerPure';
import { parseVoiceCommand } from '../parser';

const MAIN = [
  'packer {',
  '  required_version = ">= 1.9"',
  '  required_plugins {',
  '    amazon = {',
  '      version = ">= 1.2.8"',
  '      source  = "github.com/hashicorp/amazon"',
  '    }',
  '    ansible = { version = "~> 1.1", source = "github.com/hashicorp/ansible" }',
  '  }',
  '}',
  'source "amazon-ebs" "ubuntu" {',
  '  region        = "us-east-1"',
  '  instance_type = "t3.micro"',
  '  ami_name      = "packer-ubuntu-{{timestamp}}"',
  '  access_key    = "AKIA-SECRET"',
  '  secret_key    = "shh-secret"',
  '  ssh_username  = "ubuntu"',
  '  source_ami_filter {',
  '    filters = {',
  '      name = "ubuntu/images/*ubuntu-jammy-22.04-amd64-server-*"',
  '    }',
  '    owners = ["099720109477"]',
  '  }',
  '  user_data = <<-EOT',
  '    #!/bin/bash',
  '    echo "} not a brace"',
  '  EOT',
  '}',
  'source "docker" "web" {',
  '  image  = "ubuntu:22.04"',
  '  commit = true',
  '}',
  'build {',
  '  name = "app-image"',
  '  sources = [',
  '    "source.amazon-ebs.ubuntu",',
  '    "source.docker.web",',
  '  ]',
  '  provisioner "shell" {',
  '    inline = [',
  '      "sudo apt-get update",',
  '      "sudo apt-get install -y nginx --token=inline-secret",',
  '      "echo done }",',
  '    ]',
  '  }',
  '  provisioner "file" {',
  '    source      = "app/config.yml"',
  '    destination = "/etc/app/config.yml"',
  '  }',
  '  provisioner "ansible" {',
  '    playbook_file = "ansible/site.yml"',
  '  }',
  '  provisioner "shell" {',
  '    scripts = ["scripts/setup.sh", "scripts/cleanup.sh"]',
  '    only    = ["amazon-ebs.ubuntu"]',
  '  }',
  '  post-processor "manifest" {',
  '    output = "manifest.json"',
  '  }',
  '  post-processors {',
  '    post-processor "vagrant" {}',
  '    post-processor "compress" {}',
  '  }',
  '}',
  'locals {',
  '  name = "app"',
  '}',
  '',
].join('\n');

const VARIABLES = [
  'variable "region" {',
  '  type    = string',
  '  default = "us-east-1"',
  '}',
  'variable "image_name" {',
  '  type = string',
  '}',
  'variable "db_password" {',
  '  type      = string',
  '  sensitive = true',
  '  default   = "hunter2"',
  '}',
  'variable "api_token" {',
  '  type    = string',
  '  default = "tok-value"',
  '}',
  'variable "tags" {',
  '  type    = map(string)',
  '  default = { password = "nested-secret" }',
  '}',
  '',
].join('\n');

const PKRvars = [
  'region      = "eu-west-1"',
  'image_name  = "prod-image"',
  'db_password = "pkrvars-secret"',
  'extra = { nested = "deep-secret" }',
  '',
].join('\n');

function template() {
  return parsePackerTemplate(
    [
      { name: 'aws.pkr.hcl', text: MAIN },
      { name: 'variables.pkr.hcl', text: VARIABLES },
    ],
    {
      legacyJsonFiles: ['packer.json'],
      varFiles: [
        {
          name: 'prod.pkrvars.hcl',
          keys: parsePkrvarsKeys('prod.pkrvars.hcl', PKRvars).keys,
        },
      ],
    },
  );
}

test('parse: packer block, required plugins with source host', () => {
  const mod = template();
  assert.equal(mod.requiredVersion, '>= 1.9');
  assert.deepEqual(
    mod.plugins.map((p) => [p.name, p.version, p.source, p.sourceHost]),
    [
      ['amazon', '>= 1.2.8', 'github.com/hashicorp/amazon', 'github.com'],
      ['ansible', '~> 1.1', 'github.com/hashicorp/ansible', 'github.com'],
    ],
  );
  assert.equal(mod.warnings.length, 0);
});

test('parse: sources keep key attributes only', () => {
  const mod = template();
  assert.deepEqual(
    mod.sources.map((s) => `${s.type}.${s.name}`),
    ['amazon-ebs.ubuntu', 'docker.web'],
  );
  const attrs = new Map(
    mod.sources[0].attributes.map((a) => [a.key, a.value]),
  );
  assert.equal(attrs.get('region'), 'us-east-1');
  assert.equal(attrs.get('instance_type'), 't3.micro');
  assert.equal(attrs.get('ami_name'), 'packer-ubuntu-expression');
  assert.equal(attrs.get('ssh_username'), 'ubuntu');
  // filters = { name = "..." } names the base image pattern.
  assert.equal(
    attrs.get('source image pattern'),
    'ubuntu/images/*ubuntu-jammy-22.04-amd64-server-*',
  );
  assert.equal(mod.sources[1].attributes[0].key, 'image');
  assert.equal(mod.sources[1].attributes[0].value, 'ubuntu:22.04');
  assert.equal(mod.localsCount, 1);
});

test('parse: nested source_ami_filter filters block names the pattern', () => {
  const mod = parsePackerTemplate([
    {
      name: 'a.pkr.hcl',
      text: [
        'source "amazon-ebs" "x" {',
        '  region = var.region',
        '  source_ami_filter {',
        '    filters {',
        '      name = "ubuntu/images/*jammy*"',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    },
  ]);
  const attrs = new Map(mod.sources[0].attributes.map((a) => [a.key, a.value]));
  assert.equal(attrs.get('region'), 'expression');
  assert.equal(attrs.get('source image pattern'), 'ubuntu/images/*jammy*');
});

test('parse: build, ordered provisioners, post-processors', () => {
  const mod = template();
  assert.equal(mod.builds.length, 1);
  assert.equal(mod.builds[0].name, 'app-image');
  assert.deepEqual(mod.builds[0].sources, [
    'source.amazon-ebs.ubuntu',
    'source.docker.web',
  ]);
  assert.deepEqual(
    mod.provisioners.map((p) => p.type),
    ['shell', 'file', 'ansible', 'shell'],
  );
  assert.equal(mod.provisioners[0].inlineCount, 3);
  assert.equal(mod.provisioners[0].firstProgram, 'apt-get');
  assert.equal(mod.provisioners[1].sourcePath, 'app/config.yml');
  assert.equal(mod.provisioners[1].destinationPath, '/etc/app/config.yml');
  assert.equal(mod.provisioners[2].playbook, 'ansible/site.yml');
  assert.deepEqual(mod.provisioners[3].scripts, [
    'scripts/setup.sh',
    'scripts/cleanup.sh',
  ]);
  assert.deepEqual(mod.provisioners[3].onlyFor, ['amazon-ebs.ubuntu']);
  assert.deepEqual(
    mod.postProcessors.map((p) => p.type),
    ['manifest', 'vagrant', 'compress'],
  );
  assert.deepEqual(mod.builds[0].postProcessorTypes, [
    'manifest',
    'vagrant',
    'compress',
  ]);
});

test('secrets are dropped while parsing, never stored', () => {
  const stored = JSON.stringify(template());
  for (const secret of [
    'AKIA-SECRET',
    'shh-secret',
    'hunter2',
    'tok-value',
    'nested-secret',
    'inline-secret',
    'pkrvars-secret',
    'deep-secret',
    'eu-west-1',
    'prod-image',
  ]) {
    assert.ok(!stored.includes(secret), `${secret} must not be stored`);
  }
});

test('variables: types, defaults, sensitive hiding', () => {
  const mod = template();
  const byName = new Map(mod.variables.map((v) => [v.name, v]));
  assert.equal(byName.get('region')?.type, 'string');
  assert.equal(byName.get('region')?.defaultSpoken, '"us-east-1"');
  assert.equal(byName.get('image_name')?.hasDefault, false);
  assert.equal(byName.get('db_password')?.sensitive, true);
  assert.equal(byName.get('db_password')?.defaultHidden, 'sensitive');
  assert.equal(byName.get('db_password')?.defaultSpoken, undefined);
  // Named like a secret hides the default even unmarked.
  assert.equal(byName.get('api_token')?.sensitive, false);
  assert.equal(byName.get('api_token')?.sensitiveName, true);
  assert.equal(byName.get('api_token')?.defaultHidden, 'sensitive');
  assert.equal(byName.get('tags')?.defaultHidden, 'complex');
});

test('sensitive name detection does not over-match', () => {
  for (const name of ['db_password', 'apiToken', 'secret_key', 'access_key']) {
    assert.equal(isSensitivePackerName(name), true, name);
  }
  for (const name of ['monkey', 'keyboard_layout', 'region', 'image_name']) {
    assert.equal(isSensitivePackerName(name), false, name);
  }
});

test('pkrvars: keys only, values absent; json keys too', () => {
  const parsed = parsePkrvarsKeys('prod.pkrvars.hcl', PKRvars);
  assert.deepEqual(parsed.keys, ['db_password', 'extra', 'image_name', 'region']);
  assert.equal(parsed.malformed, false);
  const json = parsePkrvarsKeys(
    'prod.pkrvars.json',
    '{"region": "eu-west-1", "db_password": "json-secret"}',
  );
  assert.deepEqual(json.keys, ['db_password', 'region']);
  assert.ok(!JSON.stringify(json).includes('json-secret'));
  assert.equal(parsePkrvarsKeys('x.pkrvars.json', 'not json').malformed, true);
});

test('explain: full summary with honesty notes', () => {
  const spoken = formatExplainPacker(template(), 'image');
  assert.match(
    spoken,
    /^Packer template in image: 2 \.pkr\.hcl files read \(aws\.pkr\.hcl, variables\.pkr\.hcl\)\./,
  );
  assert.match(spoken, /Required Packer version >= 1\.9\./);
  assert.match(
    spoken,
    /amazon \(version >= 1\.2\.8, source github\.com\/hashicorp\/amazon, host github\.com\)/,
  );
  assert.match(
    spoken,
    /amazon-ebs\.ubuntu \(region us-east-1, instance_type t3\.micro, ami_name packer-ubuntu-expression/,
  );
  assert.match(
    spoken,
    /app-image \(sources source\.amazon-ebs\.ubuntu, source\.docker\.web; 4 provisioners: shell, file, ansible, shell; post-processors: manifest, vagrant, compress\)/,
  );
  assert.match(spoken, /db_password \(type string, sensitive, default hidden/);
  assert.match(spoken, /prod\.pkrvars\.hcl sets: db_password, extra, image_name, region/);
  assert.match(spoken, /names only, values are never read/);
  assert.match(spoken, /legacy JSON template packer\.json but did not open it/);
  assert.match(
    spoken,
    /packer was not run, no image was built, and \.pkrvars values are never read/,
  );
  assert.doesNotMatch(
    spoken,
    /hunter2|tok-value|AKIA|shh-secret|pkrvars-secret|inline-secret/,
  );
});

test('list provisioners: ordered, summarised, capped', () => {
  const spoken = formatListPackerProvisioners(template(), 'image');
  assert.match(spoken, /^4 packer provisioners in image, in order: 1\. shell \(3 inline commands, first program apt-get\), 2\. file \(app\/config\.yml -> \/etc\/app\/config\.yml\), 3\. ansible \(playbook ansible\/site\.yml\), 4\. shell \(scripts: scripts\/setup\.sh, scripts\/cleanup\.sh, only for amazon-ebs\.ubuntu\)\./);
  assert.doesNotMatch(spoken, /inline-secret|nginx/);
  const many = parsePackerTemplate([
    {
      name: 'a.pkr.hcl',
      text: `build {\n${Array.from(
        { length: 20 },
        () => '  provisioner "shell" { inline = ["echo hi"] }',
      ).join('\n')}\n}`,
    },
  ]);
  const capped = formatListPackerProvisioners(many, 'image');
  assert.match(capped, /20 packer provisioners/);
  assert.match(capped, /and 5 more\./);
  const none = formatListPackerProvisioners(
    parsePackerTemplate([{ name: 'a.pkr.hcl', text: 'build {}' }]),
    'image',
  );
  assert.match(none, /^No provisioners in the packer template in image\./);
});

test('variables: required first, sensitive marked, pkrvars names', () => {
  const spoken = formatPackerVariables(template(), 'image');
  assert.match(
    spoken,
    /^This packer template needs 1 variable with no default: image_name \(type string, no default, required, set in a \.pkrvars file, value not read\)\./,
  );
  assert.match(spoken, /4 more have defaults:/);
  assert.match(spoken, /prod\.pkrvars\.hcl sets:/);
  assert.doesNotMatch(spoken, /hunter2|tok-value|pkrvars-secret/);
  const none = formatPackerVariables(
    parsePackerTemplate([{ name: 'a.pkr.hcl', text: 'build {}' }]),
    'image',
  );
  assert.match(none, /^No variables are declared/);
});

test('legacy JSON only: named, never opened, honestly refused', () => {
  const mod = parsePackerTemplate([], { legacyJsonFiles: ['template.json'] });
  const spoken = formatExplainPacker(mod, 'image');
  assert.match(spoken, /^No \.pkr\.hcl template found in image\./);
  assert.match(spoken, /legacy JSON template template\.json, which I did not open/);
  assert.match(spoken, /packer was not run, no image was built/);
});

test('heredoc, string and comment braces do not break blocks', () => {
  const mod = parsePackerTemplate([
    {
      name: 'a.pkr.hcl',
      text: [
        'source "a" "b" {',
        '  user_data = <<EOT',
        '}',
        'source "fake" "fake" {}',
        'EOT',
        '  note = "} ${format("}x")} {"',
        '  // } comment',
        '  other = 1 # } comment',
        '}',
        'build {',
        '  provisioner "shell" { inline = ["echo }"] }',
        '}',
      ].join('\n'),
    },
  ]);
  assert.deepEqual(
    mod.sources.map((s) => s.type),
    ['a'],
  );
  assert.equal(mod.provisioners.length, 1);
  assert.equal(mod.warnings.length, 0);
});

test('one-line blocks keep their later attributes', () => {
  const mod = parsePackerTemplate([
    {
      name: 'a.pkr.hcl',
      text: 'variable "pw" { type = string sensitive = true default = "hunter2" }',
    },
  ]);
  assert.equal(mod.variables[0].type, 'string');
  assert.equal(mod.variables[0].defaultHidden, 'sensitive');
  assert.ok(!JSON.stringify(mod).includes('hunter2'));
});

test('malformed and unbalanced HCL warns, never half-reads silently', () => {
  const mod = parsePackerTemplate([
    { name: 'bad.pkr.hcl', text: 'source "a" "b" {\n  x = "unterminated\n' },
  ]);
  assert.ok(mod.warnings.length >= 2);
  const spoken = formatExplainPacker(mod, 'image');
  assert.match(
    spoken,
    /Warning: the HCL near bad\.pkr\.hcl line \d+ looks malformed or unbalanced/,
  );
  assert.match(spoken, /may be incomplete/);
  const stray = parsePackerTemplate([
    { name: 'bad.pkr.hcl', text: '}\nbuild {}' },
  ]);
  assert.ok(stray.warnings.some((w) => w.kind === 'malformed'));
  const heredoc = parsePackerTemplate([
    { name: 'bad.pkr.hcl', text: 'build {\n x = <<EOT\n never closed\n}' },
  ]);
  assert.ok(heredoc.warnings.some((w) => w.kind === 'unterminated-heredoc'));
});

test('first program: sudo and env skipped, arguments never kept', () => {
  assert.equal(firstProgramOf('sudo apt-get update'), 'apt-get');
  assert.equal(firstProgramOf('DEBIAN_FRONTEND=noninteractive apt-get -y install x'), 'apt-get');
  assert.equal(firstProgramOf('/usr/bin/curl https://example.com/secret'), 'curl');
  assert.equal(firstProgramOf('echo hello'), 'echo');
  assert.equal(firstProgramOf('{{user `cmd`}} arg'), undefined);
  assert.equal(firstProgramOf(''), undefined);
});

test('file selection: cap, active first, legacy and var files', () => {
  const names = [
    ...Array.from(
      { length: 25 },
      (_, i) => `f${String(i).padStart(2, '0')}.pkr.hcl`,
    ),
    'prod.pkrvars.hcl',
    'prod.auto.pkrvars.json',
    'packer.json',
    'template.json',
    'package.json',
    'main.tf',
    'notes.hcl',
  ];
  const picked = selectPackerFiles(names, 'f24.pkr.hcl');
  assert.equal(picked.read.length, 20);
  assert.equal(picked.read[0], 'f24.pkr.hcl');
  assert.equal(picked.overCap.length, 5);
  assert.deepEqual(picked.legacyJsonFiles, ['packer.json', 'template.json']);
  assert.deepEqual(picked.varFiles, [
    'prod.auto.pkrvars.json',
    'prod.pkrvars.hcl',
  ]);
  assert.equal(isPackerFileName('aws.pkr.hcl'), true);
  assert.equal(isPackerFileName('aws.hcl'), false);
  assert.equal(isPackerVarFileName('x.pkrvars.hcl'), true);
  assert.equal(isLegacyPackerJsonName('aws-packer.json'), true);
  assert.equal(isLegacyPackerJsonName('package.json'), false);
});

test('unread files are named honestly', () => {
  const mod = parsePackerTemplate([{ name: 'a.pkr.hcl', text: '' }], {
    unreadFiles: [
      { name: 'big.pkr.hcl', reason: 'too-large' },
      { name: 'extra.pkr.hcl', reason: 'over-cap' },
    ],
  });
  const spoken = formatExplainPacker(mod, 'image');
  assert.match(
    spoken,
    /2 \.pkr\.hcl files were not read: big\.pkr\.hcl \(over 1 megabyte, not read\), extra\.pkr\.hcl \(beyond the 20-file cap, not read\)\./,
  );
});

test('spoken string replaces template parts and caps', () => {
  assert.equal(
    spokenPackerString('a ${var.x} b {{timestamp}} c'),
    'a expression b expression c',
  );
  assert.equal(spokenPackerString('plain'), 'plain');
  assert.ok(spokenPackerString('x'.repeat(200)).length <= 120);
});

test('hindi formats are Devanagari', () => {
  const explain = formatExplainPacker(template(), 'image', 'hi');
  assert.match(explain, /packer template है/);
  assert.match(explain, /Required plugins:/);
  assert.match(explain, /default छिपाया गया है/);
  assert.match(explain, /packer चलाया नहीं गया, कोई image नहीं बनाई गई/);
  const vars = formatPackerVariables(template(), 'image', 'hi');
  assert.match(vars, /variable चाहिए जिनका कोई default नहीं है/);
  assert.match(vars, /values कभी नहीं पढ़ी जातीं/);
  const provisioners = formatListPackerProvisioners(template(), 'image', 'hi');
  assert.match(provisioners, /packer provisioner हैं, इसी क्रम में: 1\. shell \(3 inline command, पहला program apt-get\)/);
  assert.match(formatNoPacker('image', 'hi'), /कोई \.pkr\.hcl file नहीं मिली/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this packer template'), {
    type: 'packerExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this packer template build'), {
    type: 'packerExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list packer provisioners'), {
    type: 'packerListProvisioners',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what variables does this packer template need'),
    { type: 'packerVariables', language: 'en' },
  );
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'packer template samjhao',
    'यह packer समझाओ',
    'यह packer template समझाओ',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'packerExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('packer provisioners batao'), {
    type: 'packerListProvisioners',
    language: 'hi',
  });
  assert.deepEqual(
    parseVoiceCommand('packer template ko kaun se variables chahiye'),
    { type: 'packerVariables', language: 'hi' },
  );
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this packer template',
    "don't list packer provisioners",
    'packer template mat samjhao',
    'packer provisioners mat batao',
    'packer template मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this terraform').type, 'terraformExplain');
  assert.equal(
    parseVoiceCommand('list vagrant provisioners').type,
    'vagrantProvisioners',
  );
  assert.equal(
    parseVoiceCommand('what provisioners does this vagrantfile run').type,
    'vagrantProvisioners',
  );
  assert.notEqual(parseVoiceCommand('explain this file').type, 'packerExplain');
  assert.equal(parseVoiceCommand('list variables').type, 'debugVariables');
  assert.equal(
    parseVoiceCommand('kaun se variables chahiye').type,
    'terraformVariables',
  );
  assert.notEqual(
    parseVoiceCommand('explain this packer template with ai').type,
    'packerExplain',
  );
  assert.deepEqual(parseVoiceCommand('help with packer'), {
    type: 'help',
    topic: 'packer',
  });
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { contributes: { commands: unknown[] } };
  const count = pkg.contributes.commands.length;
  const flat = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [...flat.matchAll(/(\d+) commands in total/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(flat, /Packer template reader by voice/);
});
