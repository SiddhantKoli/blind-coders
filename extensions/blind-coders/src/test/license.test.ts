/**
 * License reader tests — fingerprint identification on short
 * distinctive excerpts (not full license texts), plain summaries
 * in English and Hindi, copyright extraction, declared-only
 * dependency licenses, and phrase parsing with negations refused
 * and neighbours (project summary, list dependencies, help) not
 * hijacked. Plain node:test; workspace wiring is covered end to
 * end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDeclaredDependencyLicenses,
  extractCopyright,
  formatDeclaredDependencyLicenses,
  formatLicenseSummary,
  identifyLicense,
  isLicenseFileName,
} from '../licensePure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const MIT = [
  'MIT License',
  'Copyright (c) 2024 Jane Doe',
  'Permission is hereby granted, free of charge, to any person obtaining a copy',
  'to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies.',
  'The above copyright notice and this permission notice shall be included in all copies.',
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.',
].join('\n');

test('fingerprints identify the common licenses', () => {
  assert.equal(identifyLicense(MIT).id, 'mit');
  assert.equal(
    identifyLicense('Apache License\nVersion 2.0, January 2004\nGrant of Patent License.').id,
    'apache-2.0',
  );
  assert.equal(
    identifyLicense('Licensed under the Apache License, Version 2.0.').id,
    'apache-2.0',
  );
  assert.equal(
    identifyLicense('GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007').id,
    'gpl-3.0',
  );
  assert.equal(
    identifyLicense('GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991').id,
    'gpl-2.0',
  );
  assert.equal(
    identifyLicense('GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007').id,
    'lgpl',
  );
  assert.equal(
    identifyLicense('GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007').id,
    'agpl',
  );
  assert.equal(
    identifyLicense(
      'Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met: redistributions of source code must retain the above copyright notice.',
    ).id,
    'bsd-2-clause',
  );
  assert.equal(
    identifyLicense(
      'Redistribution and use in source and binary forms are permitted provided that the following conditions are met: neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products.',
    ).id,
    'bsd-3-clause',
  );
  assert.equal(
    identifyLicense(
      'Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.',
    ).id,
    'isc',
  );
  assert.equal(
    identifyLicense('Mozilla Public License Version 2.0').id,
    'mpl-2.0',
  );
  assert.equal(
    identifyLicense(
      'This is free and unencumbered software released into the public domain.',
    ).id,
    'unlicense',
  );
  assert.equal(
    identifyLicense('CC0 1.0 Universal\nThe person who associated a work with this deed has dedicated the work to the public domain.').id,
    'cc0',
  );
});

test('proprietary needs withholding words; unknown stays unknown', () => {
  assert.equal(
    identifyLicense('Copyright 2024 Acme Corp. All rights reserved. This software is proprietary and confidential.').id,
    'proprietary',
  );
  // "All rights reserved" on top of MIT does not make it proprietary.
  assert.equal(
    identifyLicense(`Copyright 2024 Jane Doe. All rights reserved.\n${MIT}`).id,
    'mit',
  );
  assert.equal(identifyLicense('Some custom terms. Be nice.').id, 'unknown');
  // A bare title with no grant language is not identified.
  assert.equal(identifyLicense('MIT License').id, 'unknown');
  assert.equal(identifyLicense('').id, 'unknown');
  const spoken = formatLicenseSummary('Some custom terms.');
  assert.match(spoken, /could not identify/);
  assert.match(spoken, /not legal advice/);
});

test('copyright holder and year are spoken as written', () => {
  assert.deepEqual(extractCopyright(MIT), { years: '2024', holder: 'Jane Doe' });
  assert.deepEqual(
    extractCopyright('Copyright (c) 2020-2024 The Example Authors. All rights reserved.'),
    { years: '2020-2024', holder: 'The Example Authors' },
  );
  assert.deepEqual(extractCopyright('© 2023 Priya Sharma'), {
    years: '2023',
    holder: 'Priya Sharma',
  });
  // Generic clauses never become a person.
  assert.equal(
    extractCopyright('the copyright holder may not be used to endorse products'),
    undefined,
  );
  assert.equal(extractCopyright('no notice here'), undefined);
});

test('plain summary: commercial, notice, copyleft, patent, warranty', () => {
  const mit = formatLicenseSummary(MIT, 'en', 'LICENSE');
  assert.match(mit, /^Read LICENSE\. This is the MIT license\./);
  assert.match(mit, /use it commercially/);
  assert.match(mit, /must keep the copyright and license notice/);
  assert.match(mit, /not copyleft/);
  assert.match(mit, /does not mention an explicit patent grant/);
  assert.match(mit, /no warranty/);
  assert.match(mit, /Copyright 2024, Jane Doe\./);
  assert.match(mit, /not legal advice/);

  const apache = formatLicenseSummary('Apache License\nVersion 2.0');
  assert.match(apache, /explicit patent grant/);
  assert.match(apache, /not copyleft/);

  const gpl = formatLicenseSummary('GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007');
  assert.match(gpl, /It is copyleft/);
  assert.match(gpl, /same license with source code/);
  assert.match(gpl, /use it commercially/);

  const mpl = formatLicenseSummary('Mozilla Public License Version 2.0');
  assert.match(mpl, /file-level copyleft/);

  const agpl = formatLicenseSummary('GNU Affero General Public License\nVersion 3');
  assert.match(agpl, /network copyleft/);
  assert.match(agpl, /over a network/);

  const cc0 = formatLicenseSummary('CC0 1.0 Universal');
  assert.match(cc0, /do not have to keep a copyright notice/);

  const proprietary = formatLicenseSummary(
    'Copyright 2024 Acme Corp. All rights reserved. Proprietary and confidential.',
  );
  assert.match(proprietary, /needs the owner/);
  assert.match(proprietary, /not an open source license/);
  assert.match(proprietary, /Copyright 2024, Acme Corp\./);
});

test('Hindi ask gets a Hindi summary', () => {
  const spoken = formatLicenseSummary(MIT, 'hi', 'LICENSE');
  assert.match(spoken, /^LICENSE padha\. Yeh MIT license hai\./);
  assert.match(spoken, /commercially use kar sakte hain/);
  assert.match(spoken, /copyleft nahi hai/);
  assert.match(spoken, /koi warranty nahi/);
  assert.match(spoken, /legal advice nahi/);
  assert.match(formatLicenseSummary('???', 'hi'), /pehchan nahi paya/);
});

test('license file names', () => {
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENCE.txt', 'COPYING', 'license-mit', 'Copying.md']) {
    assert.equal(isLicenseFileName(name), true, name);
  }
  for (const name of ['index.ts', 'license.ts', 'LICENSES', 'my-license.md']) {
    assert.equal(isLicenseFileName(name), false, name);
  }
});

test('declared dependency licenses from a lockfile, capped and honest', () => {
  const lock = JSON.stringify({
    name: 'demo',
    packages: {
      '': { name: 'demo', license: 'MIT' },
      'node_modules/lodash': { version: '4.0.0', license: 'MIT' },
      'node_modules/@scope/pkg': { version: '1.0.0', license: 'Apache-2.0' },
      'node_modules/other': { version: '2.0.0', license: 'MIT' },
      'node_modules/mystery': { version: '0.1.0' },
    },
  });
  const declared = collectDeclaredDependencyLicenses(lock);
  assert.ok(declared);
  assert.equal(declared.total, 4);
  assert.equal(declared.undeclared, 1);
  assert.deepEqual(declared.counts, [
    { license: 'MIT', count: 2 },
    { license: 'Apache-2.0', count: 1 },
  ]);
  assert.ok(declared.examples.includes('@scope/pkg: Apache-2.0'));
  const spoken = formatDeclaredDependencyLicenses(declared);
  assert.match(spoken, /of 4 dependency entries: 2 entries declare MIT, 1 entry declares Apache-2\.0/);
  assert.match(spoken, /1 entry declares no license/);
  assert.match(spoken, /declared fields only, not verified/);
  assert.match(spoken, /do not check the network/);
  assert.match(spoken, /not legal advice/);
  assert.match(formatDeclaredDependencyLicenses(declared, 'hi'), /declared licenses hain/);
});

test('no declared fields means no guessing; own license is not a dependency', () => {
  assert.equal(collectDeclaredDependencyLicenses(undefined, undefined), undefined);
  assert.equal(collectDeclaredDependencyLicenses('{not json'), undefined);
  assert.equal(
    collectDeclaredDependencyLicenses(
      JSON.stringify({ packages: { '': { license: 'MIT' }, 'node_modules/a': {} } }),
    ),
    undefined,
  );
  // package.json version strings declare nothing; object entries can.
  assert.equal(
    collectDeclaredDependencyLicenses(
      undefined,
      JSON.stringify({ license: 'MIT', dependencies: { lodash: '^4.0.0' } }),
    ),
    undefined,
  );
  const fromPkg = collectDeclaredDependencyLicenses(
    undefined,
    JSON.stringify({ dependencies: { lodash: { license: 'MIT' } } }),
  );
  assert.equal(fromPkg?.counts[0].license, 'MIT');
  const spoken = formatDeclaredDependencyLicenses(undefined);
  assert.match(spoken, /will not guess/);
  assert.match(spoken, /do not check the network/);
});

test('huge declared lists are capped with totals intact', () => {
  const packages: Record<string, { license: string }> = { '': { license: 'MIT' } };
  for (let i = 0; i < 40; i += 1) {
    packages[`node_modules/pkg-${i}`] = { license: `License-${i % 12}` };
  }
  const declared = collectDeclaredDependencyLicenses(
    JSON.stringify({ packages }),
  );
  assert.ok(declared);
  assert.equal(declared.total, 40);
  assert.equal(declared.examples.length, 6);
  const spoken = formatDeclaredDependencyLicenses(declared);
  assert.match(spoken, /of 40 dependency entries/);
  assert.match(spoken, /4 more license kinds/);
});

test('phrases: english, hindi, negations refused, neighbours kept', () => {
  for (const phrase of [
    'what license is this project',
    'explain this license',
    'what is this project licensed under',
    'can i use this commercially',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'licenseSummary', language: 'en' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('what licenses do my dependencies use'), {
    type: 'dependencyLicenses',
    language: 'en',
  });
  for (const phrase of ['is project ka license kya hai', 'license samjhao', 'लाइसेंस बताओ']) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'licenseSummary', language: 'hi' }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('dependencies ke licenses batao'), {
    type: 'dependencyLicenses',
    language: 'hi',
  });
  // Negations are refused, never read as the command.
  assert.equal(parseVoiceCommand('do not explain this license').type, 'unknown');
  assert.equal(parseVoiceCommand('license mat batao').type, 'unknown');
  assert.equal(parseVoiceCommand("don't read the license").type, 'unknown');
  // Neighbours keep their intents.
  assert.equal(parseVoiceCommand('project summary').type, 'workspaceSummary');
  assert.equal(parseVoiceCommand('list dependencies').type, 'listDependencies');
  assert.notEqual(parseVoiceCommand('add a license').type, 'licenseSummary');
  const help = parseVoiceCommand('help with license');
  assert.deepEqual(help, { type: 'help', topic: 'license' });
  assert.match(formatHelp('license'), /explain this license/);
  assert.ok(formatHelp('packages').length < 500, 'packages topic stays short');
  assert.ok(formatHelp().length < 500, 'overview stays short');
});
