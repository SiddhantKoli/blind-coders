/**
 * Terraform reader tests — the pure HCL scanner (strings with
 * nested interpolation, heredocs, comments, brace matching,
 * malformed warnings), sensitive-default hiding, spoken formats
 * in English and Hindi, file selection caps, and phrase parsing
 * with negations refused and neighbours (dockerfile, explain this
 * file, debugger variables, with-ai) not hijacked. Plain
 * node:test; the folder wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainTerraform,
  formatListTerraformResources,
  formatNoTerraform,
  formatTerraformVariables,
  isSensitiveVariableName,
  isTerraformFileName,
  isTerraformSecretFileName,
  parseTerraformModule,
  selectTerraformFiles,
  spokenTerraformString,
} from '../terraformPure';
import { parseVoiceCommand } from '../parser';

const MAIN = [
  'terraform {',
  '  required_version = ">= 1.5"',
  '  backend "s3" {',
  '    bucket = "secret-bucket-name"',
  '    key    = "state/key"',
  '  }',
  '  required_providers {',
  '    aws = { source = "hashicorp/aws", version = "~> 5.0" }',
  '    random = { source = "hashicorp/random", version = "~> 3.0" }',
  '  }',
  '}',
  'provider "aws" {',
  '  region = var.region',
  '  access_key = "AKIA-SECRET"',
  '}',
  'provider "aws" {',
  '  alias = "uswest"',
  '  region = "us-west-2"',
  '}',
  'resource "aws_instance" "web" {',
  '  count = 2',
  '  ami = data.aws_ami.ubuntu.id',
  '  user_data = <<-EOT',
  '    #!/bin/bash',
  '    echo "} not a brace ${var.region}"',
  '  EOT',
  '  # comment with a } brace',
  '  /* block comment with } and "quotes" */',
  '  tags = { Name = "web-${count.index}" }',
  '  ebs_block_device { volume_size = 10 }',
  '}',
  'resource "aws_s3_bucket" "logs" {',
  '  for_each = toset(["a", "b"])',
  '}',
  'data "aws_ami" "ubuntu" {}',
  'module "vpc" {',
  '  source = "terraform-aws-modules/vpc/aws"',
  '  version = "5.0.0"',
  '}',
  'output "ip" {',
  '  value = aws_instance.web[0].public_ip',
  '  sensitive = true',
  '}',
  'output "bucket" { value = aws_s3_bucket.logs["a"].id }',
  'locals {',
  '  name = "app"',
  '  ports = [80, 443]',
  '}',
  '',
].join('\n');

const VARIABLES = [
  'variable "region" {',
  '  type = string',
  '  default = "us-east-1"',
  '}',
  'variable "instance_count" {',
  '  type = number',
  '}',
  'variable "db_password" {',
  '  type = string',
  '  sensitive = true',
  '  default = "hunter2"',
  '}',
  'variable "api_token" {',
  '  type = string',
  '  default = "tok-value"',
  '}',
  'variable "access_key" { type = string }',
  'variable "tags" {',
  '  type = map(string)',
  '  default = { password = "nested-secret" }',
  '}',
  'variable "zones" {',
  '  type = list(string)',
  '  default = ["a", "b"]',
  '}',
  'variable "greeting" {',
  '  default = "hi ${var.region}"',
  '}',
  '',
].join('\n');

function module() {
  return parseTerraformModule(
    [
      { name: 'main.tf', text: MAIN },
      { name: 'variables.tf', text: VARIABLES },
    ],
    { skippedSecretFiles: ['terraform.tfvars', 'terraform.tfstate'] },
  );
}

test('parse: terraform block, backend type only, providers merged', () => {
  const mod = module();
  assert.equal(mod.requiredVersion, '>= 1.5');
  assert.equal(mod.backendType, 's3');
  assert.deepEqual(
    mod.providers.map((p) => [p.name, p.alias, p.source, p.version]),
    [
      ['aws', undefined, 'hashicorp/aws', '~> 5.0'],
      ['random', undefined, 'hashicorp/random', '~> 3.0'],
      ['aws', 'uswest', 'hashicorp/aws', '~> 5.0'],
    ],
  );
  assert.equal(mod.warnings.length, 0);
});

test('parse: resources, data, modules, outputs, locals', () => {
  const mod = module();
  assert.deepEqual(
    mod.resources.map((r) => `${r.type}.${r.name}`),
    ['aws_instance.web', 'aws_s3_bucket.logs'],
  );
  assert.equal(mod.resources[0].hasCount, true);
  assert.equal(mod.resources[0].hasForEach, false);
  assert.equal(mod.resources[0].nestedBlocks, 1);
  assert.equal(mod.resources[1].hasForEach, true);
  assert.deepEqual(
    mod.dataSources.map((d) => `${d.type}.${d.name}`),
    ['aws_ami.ubuntu'],
  );
  assert.equal(mod.modules[0].source, 'terraform-aws-modules/vpc/aws');
  assert.equal(mod.modules[0].version, '5.0.0');
  assert.deepEqual(
    mod.outputs.map((o) => [o.name, o.sensitive]),
    [
      ['ip', true],
      ['bucket', false],
    ],
  );
  assert.equal(mod.localsCount, 2);
});

test('secrets are dropped while parsing, never stored', () => {
  const stored = JSON.stringify(module());
  for (const secret of [
    'secret-bucket-name',
    'AKIA-SECRET',
    'hunter2',
    'tok-value',
    'nested-secret',
    'public_ip',
  ]) {
    assert.ok(!stored.includes(secret), `${secret} must not be stored`);
  }
});

test('variables: types, defaults, sensitive hiding', () => {
  const mod = module();
  const byName = new Map(mod.variables.map((v) => [v.name, v]));
  assert.equal(byName.get('region')?.type, 'string');
  assert.equal(byName.get('region')?.defaultSpoken, '"us-east-1"');
  assert.equal(byName.get('instance_count')?.hasDefault, false);
  assert.equal(byName.get('db_password')?.sensitive, true);
  assert.equal(byName.get('db_password')?.defaultHidden, 'sensitive');
  assert.equal(byName.get('db_password')?.defaultSpoken, undefined);
  // Named like a secret hides the default even unmarked.
  assert.equal(byName.get('api_token')?.sensitive, false);
  assert.equal(byName.get('api_token')?.sensitiveName, true);
  assert.equal(byName.get('api_token')?.defaultHidden, 'sensitive');
  assert.equal(byName.get('access_key')?.sensitiveName, true);
  // A map default is never read out.
  assert.equal(byName.get('tags')?.defaultHidden, 'complex');
  assert.equal(byName.get('zones')?.defaultSpoken, '["a", "b"]');
  // Interpolation becomes the word expression.
  assert.equal(byName.get('greeting')?.defaultSpoken, '"hi expression"');
});

test('sensitive name detection does not over-match', () => {
  for (const name of ['db_password', 'apiToken', 'secret_key', 'access_key', 'client_secret', 'key']) {
    assert.equal(isSensitiveVariableName(name), true, name);
  }
  for (const name of ['monkey', 'keyboard_layout', 'region', 'token_count_label']) {
    // token_count_label contains a token segment: it IS flagged.
    assert.equal(isSensitiveVariableName(name), name === 'token_count_label', name);
  }
});

test('explain: full summary with honesty notes', () => {
  const spoken = formatExplainTerraform(module(), 'infra');
  assert.match(spoken, /^Terraform module in infra: 2 \.tf files read \(main\.tf, variables\.tf\)\./);
  assert.match(spoken, /Required Terraform version >= 1\.5\./);
  assert.match(spoken, /Backend is s3 — only the type is named/);
  assert.match(spoken, /aws \(source hashicorp\/aws, version ~> 5\.0\)/);
  assert.match(spoken, /aws \(alias uswest/);
  assert.match(spoken, /2 resources: aws_instance 1, aws_s3_bucket 1\./);
  assert.match(spoken, /1 data source: aws_ami 1\./);
  assert.match(spoken, /vpc \(from terraform-aws-modules\/vpc\/aws, version 5\.0\.0\)/);
  assert.match(spoken, /region \(type string, default "us-east-1"\)/);
  assert.match(spoken, /db_password \(type string, sensitive, default hidden because it is sensitive\)/);
  assert.match(spoken, /instance_count \(type number, no default, required\)/);
  assert.match(spoken, /Outputs: ip \(sensitive\), bucket\./);
  assert.match(spoken, /2 local values, values not read out\./);
  assert.match(spoken, /I saw terraform\.tfvars, terraform\.tfstate but did not open them/);
  assert.match(spoken, /terraform was not run, state files were not read, and \.tfvars values are not read\.$/);
  assert.doesNotMatch(spoken, /hunter2|tok-value|secret-bucket|AKIA/);
});

test('list resources: type.name, count/for_each, caps', () => {
  const spoken = formatListTerraformResources(module(), 'infra');
  assert.match(spoken, /^2 terraform resources in infra: aws_instance\.web \(count\), aws_s3_bucket\.logs \(for_each\)\./);
  assert.match(spoken, /By type: aws_instance 1, aws_s3_bucket 1\./);
  const many = parseTerraformModule([
    {
      name: 'main.tf',
      text: Array.from(
        { length: 20 },
        (_, i) => `resource "aws_instance" "n${i}" {}`,
      ).join('\n'),
    },
  ]);
  const capped = formatListTerraformResources(many, 'infra');
  assert.match(capped, /20 terraform resources/);
  assert.match(capped, /and 5 more\. By type: aws_instance 20\./);
});

test('variables: required first, sensitive marked, tfvars note', () => {
  const spoken = formatTerraformVariables(module(), 'infra');
  assert.match(spoken, /^This terraform needs 2 variables with no default: instance_count/);
  assert.match(spoken, /access_key \(type string, sensitive, no default, required\)/);
  assert.match(spoken, /6 more have defaults:/);
  assert.match(spoken, /Values in \.tfvars files are not read/);
  assert.doesNotMatch(spoken, /hunter2|tok-value/);
  const none = formatTerraformVariables(
    parseTerraformModule([{ name: 'main.tf', text: 'resource "a" "b" {}' }]),
    'infra',
  );
  assert.match(none, /^No variables are declared/);
});

test('heredoc, string and comment braces do not break blocks', () => {
  const mod = parseTerraformModule([
    {
      name: 'main.tf',
      text: [
        'resource "a" "b" {',
        '  user_data = <<EOT',
        '}',
        'resource "fake" "fake" {}',
        'EOT',
        '  note = "} ${format("}x")} {"',
        '  // } comment',
        '  other = 1 # } comment',
        '}',
        'resource "c" "d" {}',
      ].join('\n'),
    },
  ]);
  assert.deepEqual(
    mod.resources.map((r) => r.type),
    ['a', 'c'],
  );
  assert.equal(mod.warnings.length, 0);
});

test('one-line blocks keep their later attributes', () => {
  const mod = parseTerraformModule([
    {
      name: 'main.tf',
      text: 'variable "pw" { type = string sensitive = true default = "hunter2" }\noutput "x" { value = 1 sensitive = true }',
    },
  ]);
  assert.equal(mod.variables[0].type, 'string');
  assert.equal(mod.variables[0].defaultHidden, 'sensitive');
  assert.equal(mod.outputs[0].sensitive, true);
  assert.ok(!JSON.stringify(mod).includes('hunter2'));
});

test('malformed and unbalanced HCL warns, never half-reads silently', () => {
  const mod = parseTerraformModule([
    { name: 'bad.tf', text: 'resource "a" "b" {\n  x = "unterminated\n' },
  ]);
  assert.ok(mod.warnings.length >= 2);
  const spoken = formatExplainTerraform(mod, 'infra');
  assert.match(spoken, /Warning: the HCL near bad\.tf line \d+ looks malformed or unbalanced/);
  assert.match(spoken, /may be incomplete/);
  const stray = parseTerraformModule([
    { name: 'bad.tf', text: '}\nresource "a" "b" {}' },
  ]);
  assert.ok(stray.warnings.some((w) => w.kind === 'malformed'));
  const heredoc = parseTerraformModule([
    { name: 'bad.tf', text: 'resource "a" "b" {\n x = <<EOT\n never closed\n}' },
  ]);
  assert.ok(heredoc.warnings.some((w) => w.kind === 'unterminated-heredoc'));
});

test('module source URL credentials are stripped', () => {
  const mod = parseTerraformModule([
    {
      name: 'main.tf',
      text: 'module "m" { source = "git::https://user:pass@example.com/m.git" }',
    },
  ]);
  assert.equal(mod.modules[0].source, 'git::https://example.com/m.git');
});

test('file selection: cap, active first, secret files skipped', () => {
  const names = [
    ...Array.from({ length: 25 }, (_, i) => `f${String(i).padStart(2, '0')}.tf`),
    'terraform.tfvars',
    'prod.tfvars.json',
    'terraform.tfstate',
    'terraform.tfstate.backup',
    'README.md',
    'main.tf.json',
  ];
  const picked = selectTerraformFiles(names, 'f24.tf');
  assert.equal(picked.read.length, 20);
  assert.equal(picked.read[0], 'f24.tf');
  assert.equal(picked.overCap.length, 5);
  assert.deepEqual(picked.skippedSecretFiles, [
    'prod.tfvars.json',
    'terraform.tfstate',
    'terraform.tfstate.backup',
    'terraform.tfvars',
  ]);
  assert.equal(isTerraformFileName('main.tf'), true);
  assert.equal(isTerraformFileName('main.tf.json'), false);
  assert.equal(isTerraformSecretFileName('x.tfvars'), true);
  assert.equal(isTerraformSecretFileName('main.tf'), false);
});

test('unread files are named honestly', () => {
  const mod = parseTerraformModule([{ name: 'main.tf', text: '' }], {
    unreadFiles: [
      { name: 'big.tf', reason: 'too-large' },
      { name: 'extra.tf', reason: 'over-cap' },
    ],
  });
  const spoken = formatExplainTerraform(mod, 'infra');
  assert.match(spoken, /2 \.tf files were not read: big\.tf \(over 1 megabyte, not read\), extra\.tf \(beyond the 20-file cap, not read\)\./);
});

test('spoken string replaces interpolations and caps', () => {
  assert.equal(spokenTerraformString('a ${var.x} b %{ if y }c'), 'a expression b expressionc');
  assert.equal(spokenTerraformString('plain'), 'plain');
  assert.ok(spokenTerraformString('x'.repeat(200)).length <= 120);
});

test('hindi formats are Devanagari', () => {
  const explain = formatExplainTerraform(module(), 'infra', 'hi');
  assert.match(explain, /terraform module है/);
  assert.match(explain, /Backend s3 है/);
  assert.match(explain, /default छिपाया गया है/);
  assert.match(explain, /terraform चलाया नहीं गया/);
  const vars = formatTerraformVariables(module(), 'infra', 'hi');
  assert.match(vars, /variable चाहिए जिनका कोई default नहीं है/);
  assert.match(vars, /\.tfvars file की values नहीं पढ़ी जातीं/);
  const resources = formatListTerraformResources(module(), 'infra', 'hi');
  assert.match(resources, /terraform resource हैं: aws_instance\.web \(count\)/);
  assert.match(formatNoTerraform('infra', 'hi'), /कोई \.tf file नहीं मिली/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this terraform'), {
    type: 'terraformExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this terraform do'), {
    type: 'terraformExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list terraform resources'), {
    type: 'terraformListResources',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what variables does this terraform need'),
    { type: 'terraformVariables', language: 'en' },
  );
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of ['terraform samjhao', 'यह terraform समझाओ']) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'terraformExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('terraform resources batao'), {
    type: 'terraformListResources',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kaun se variables chahiye'), {
    type: 'terraformVariables',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('कौन से variables चाहिए'), {
    type: 'terraformVariables',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this terraform',
    "don't list terraform resources",
    'terraform mat samjhao',
    'terraform resources mat batao',
    'terraform मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('explain this dockerfile').type, 'explainDockerfile');
  assert.notEqual(parseVoiceCommand('explain this file').type, 'terraformExplain');
  assert.equal(parseVoiceCommand('list variables').type, 'debugVariables');
  assert.notEqual(
    parseVoiceCommand('explain this terraform with ai').type,
    'terraformExplain',
  );
  assert.notEqual(parseVoiceCommand('list resources').type, 'terraformListResources');
  assert.deepEqual(parseVoiceCommand('help with terraform'), {
    type: 'help',
    topic: 'terraform',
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
  assert.match(flat, /Terraform reader by voice/);
});
