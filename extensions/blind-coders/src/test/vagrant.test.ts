/**
 * Vagrantfile reader tests — static Ruby scanning (strings,
 * heredocs, symbols, labels and comments respected by the
 * block tracker, malformed input warned by line), the spoken
 * summary (box and version, hostname, provider memory/cpus/
 * gui, forwarded ports guest to host, private/public IPs,
 * synced folders, provisioners capped and summarized — shell
 * scripts never spoken, ansible by playbook, docker by image,
 * multi-machine defines named per machine, secret-looking
 * values hidden names-only), phrase parsing with negations
 * refused and neighbours (docker ports, ansible playbook,
 * terraform, explain this file) not hijacked, help lengths,
 * and every stated README command total matching package.json.
 * Plain node:test; editor wiring is covered in
 * simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatVagrantExplain,
  formatVagrantNoFile,
  formatVagrantPorts,
  formatVagrantProvisioners,
  formatVagrantTooLarge,
  isSecretVagrantName,
  isVagrantFileName,
  parseVagrant,
  scanVagrant,
} from '../vagrantPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const BASIC = [
  '# -*- mode: ruby -*-',
  '# vi: set ft=ruby :',
  'Vagrant.configure("2") do |config|',
  '  config.vm.box = "ubuntu/jammy64"',
  '  config.vm.box_version = ">= 20240101.0.0"',
  '  config.vm.hostname = "dev.local"',
  '  config.vm.network "forwarded_port", guest: 80, host: 8080',
  '  config.vm.network "forwarded_port", guest: 5432, host: 15432, protocol: "udp"',
  '  config.vm.network "private_network", ip: "192.168.56.10"',
  '  config.vm.network "public_network", bridge: "en0: Wi-Fi"',
  '  config.vm.synced_folder "../data", "/vagrant_data"',
  '  config.vm.synced_folder ".", "/vagrant", type: "nfs"',
  '  config.vm.provider "virtualbox" do |vb|',
  '    vb.gui = false',
  '    vb.memory = "2048"',
  '    vb.cpus = 2',
  '  end',
  '  config.vm.provision "shell", inline: <<-SHELL',
  '    apt-get update',
  '    apt-get install -y nginx',
  '    echo "done } end"',
  '  SHELL',
  '  config.vm.provision "ansible" do |ansible|',
  '    ansible.playbook = "site.yml"',
  '  end',
  'end',
].join('\n');

const MULTI = [
  'BOX = "debian/bookworm64"',
  'Vagrant.configure("2") do |config|',
  '  config.vm.box = BOX',
  '  config.ssh.forward_agent = true',
  '  config.vm.define "web", primary: true do |web|',
  '    web.vm.hostname = "web.local"',
  '    web.vm.network "forwarded_port", guest: 80, host: 8081',
  '    web.vm.provision "bootstrap", type: "shell", path: "bootstrap.sh",',
  '      run: "always",',
  '      env: { "API_TOKEN" => "sekrit-token", "MODE" => "dev" },',
  '      args: "--password hunter2"',
  '  end',
  '  config.vm.define "db", autostart: false do |db|',
  '    db.vm.box = "ubuntu/focal64"',
  '    db.vm.network "private_network", ip: "192.168.56.11"',
  '    db.vm.provision "docker" do |d|',
  '      d.pull_images "postgres:16", "redis"',
  '      d.run "cache", image: "memcached"',
  '    end',
  '    db.vm.provision "shell", run: "never", inline: "echo hi"',
  '  end',
  'end',
].join('\n');

test('explain: box, hostname, provider, networks, folders, provisioners', () => {
  const spoken = formatVagrantExplain(BASIC);
  assert.match(spoken, /^Vagrantfile is a Vagrantfile \(API version 2\)\./);
  assert.match(spoken, /Box ubuntu\/jammy64, version >= 20240101\.0\.0\./);
  assert.match(spoken, /Hostname dev\.local\./);
  assert.match(spoken, /Provider: virtualbox \(memory 2048 MB, 2 CPUs, GUI off\)\./);
  assert.match(spoken, /forwarded port guest 80 to host 8080/);
  assert.match(spoken, /forwarded port guest 5432 to host 15432 \(udp\)/);
  assert.match(spoken, /private network at 192\.168\.56\.10/);
  assert.match(spoken, /public network \(bridge en0: Wi-Fi\)/);
  assert.match(spoken, /\.\.\/data to \/vagrant_data in the guest/);
  assert.match(spoken, /\. to \/vagrant in the guest \(nfs\)/);
  assert.match(spoken, /2 provisioners: 1 shell, inline script with 3 commands, first program apt-get, 2 ansible, playbook site\.yml\./);
  assert.match(spoken, /I did not run vagrant or download a box; this is read-only\./);
  // The inline script itself is never spoken.
  assert.doesNotMatch(spoken, /apt-get install|nginx|echo/);
});

test('ports and provisioners intents', () => {
  assert.match(
    formatVagrantPorts(BASIC),
    /^Vagrantfile forwards 2 ports: forwarded port guest 80 to host 8080, forwarded port guest 5432 to host 15432 \(udp\)\./,
  );
  const provisioners = formatVagrantProvisioners(BASIC);
  assert.match(provisioners, /^Vagrantfile runs 2 provisioners, in this order: 1 shell/);
  assert.match(provisioners, /2 ansible, playbook site\.yml\./);
  assert.doesNotMatch(provisioners, /apt-get install/);
});

test('multi-machine: shared config once, machines named, secrets hidden', () => {
  const spoken = formatVagrantExplain(MULTI);
  assert.match(spoken, /It defines 2 machines: web \(primary\), db \(autostart off\)\./);
  assert.match(spoken, /Shared by all machines: Box debian\/bookworm64\./);
  assert.match(spoken, /SSH agent forwarding on\./);
  assert.match(spoken, /Machine web: Hostname web\.local\./);
  assert.match(spoken, /forwarded port guest 80 to host 8081/);
  assert.match(
    spoken,
    /1 provisioner: 1 shell "bootstrap", runs always, script bootstrap\.sh, secret values hidden \(API_TOKEN\)\./,
  );
  assert.match(spoken, /Machine db: Box ubuntu\/focal64\./);
  assert.match(spoken, /1 docker, images: postgres:16, redis, memcached/);
  assert.match(spoken, /2 shell, never runs on its own, inline script with 1 command, first program echo/);
  assert.doesNotMatch(spoken, /sekrit-token|hunter2/);

  const provisioners = formatVagrantProvisioners(MULTI);
  assert.match(provisioners, /^Vagrantfile runs 3 provisioners, in this order:/);
  assert.match(provisioners, /Machine web: 1 shell "bootstrap", runs always, script bootstrap\.sh, env names: API_TOKEN, MODE \(values not spoken\), 1 argument \(not spoken\), secret values hidden \(API_TOKEN\)\./);
  assert.match(provisioners, /Machine db: 1 docker, images: postgres:16, redis, memcached, container cache, 2 shell, never runs on its own/);
  assert.doesNotMatch(provisioners, /sekrit-token|hunter2|--password/);

  const ports = formatVagrantPorts(MULTI);
  assert.match(ports, /forwards 1 port: web: forwarded port guest 80 to host 8081\./);
});

test('scanner: strings, heredocs, symbols, comments, modifier if', () => {
  const text = [
    '=begin',
    'config.vm.box = "commented/out"',
    '=end',
    'Vagrant.configure(2) do |config|',
    "  config.vm.box = 'hashicorp/bionic64' # trailing } end",
    '  config.vm.box_url = "https://user:pass@boxes.example.com/b.box?token=sekrit"',
    '  config.vm.provider :virtualbox do |vb|',
    '    vb.memory = 1024',
    '    vb.customize ["modifyvm", :id, "--cpus", "2"]',
    '  end',
    '  config.vm.provision "shell" do |s|',
    '    s.inline = <<~\'EOS\'',
    '      sudo systemctl restart app',
    '      echo #{not_evaluated}',
    '    EOS',
    '  end',
    '  config.vm.network "private_network", type: "dhcp" if ENV["DHCP"]',
    '  config.ssh.username = "vagrant"',
    '  config.ssh.password = "ssh-sekrit"',
    'end',
  ].join('\n');
  const spoken = formatVagrantExplain(text);
  assert.match(spoken, /Box hashicorp\/bionic64, downloaded from boxes\.example\.com\./);
  assert.doesNotMatch(spoken, /commented\/out|user:pass|sekrit/);
  assert.match(spoken, /Provider: virtualbox \(memory 1024 MB, 1 customize call\)\./);
  assert.match(spoken, /1 shell, inline script with 2 commands, first program systemctl/);
  assert.match(spoken, /private network with DHCP/);
  assert.match(spoken, /SSH user vagrant, SSH password set \(hidden\)\./);
  assert.doesNotMatch(spoken, /not_evaluated|systemctl restart/);
  assert.deepEqual(parseVagrant(text).malformed, []);
});

test('expressions named, ENV named only, literal variables resolved', () => {
  const text = [
    'memory = 4096',
    'Vagrant.configure("2") do |config|',
    '  config.vm.box = ENV["BOX_NAME"]',
    '  config.vm.hostname = "app-#{ENV[\'ENV_NAME\']}.local"',
    '  config.vm.provider "virtualbox" do |vb|',
    '    vb.memory = memory',
    '    vb.cpus = compute_cpus',
    '  end',
    'end',
  ].join('\n');
  const spoken = formatVagrantExplain(text);
  assert.match(spoken, /Box set from ENV\["BOX_NAME"\]\./);
  assert.match(spoken, /Hostname set from an interpolated string\./);
  assert.match(spoken, /memory 4096 MB, set from compute_cpus CPUs/);
});

test('malformed and unbalanced input gets a spoken warning', () => {
  const unbalanced = [
    'Vagrant.configure("2") do |config|',
    '  config.vm.box = "ubuntu/jammy64"',
  ].join('\n');
  assert.match(
    formatVagrantExplain(unbalanced),
    /Warning: part of the file did not parse cleanly \(line 1\)/,
  );
  const stray = `${BASIC}\nend\n`;
  assert.match(formatVagrantExplain(stray), /Warning:/);
  const unterminated = 'Vagrant.configure("2") do |config|\n  config.vm.box = "ubuntu\nend\n';
  assert.match(formatVagrantExplain(unterminated), /Warning:/);
  const heredoc = [
    'Vagrant.configure("2") do |config|',
    '  config.vm.provision "shell", inline: <<-SHELL',
    '    apt-get update',
  ].join('\n');
  assert.match(formatVagrantExplain(heredoc), /Warning:/);
});

test('empty, non-vagrant and capped lists', () => {
  assert.match(
    formatVagrantExplain('puts "hello"\n'),
    /has no Vagrant\.configure block, so it does not look like a Vagrantfile\./,
  );
  assert.match(
    formatVagrantPorts('Vagrant.configure("2") do |config|\nend\n'),
    /forwards no ports\./,
  );
  assert.match(
    formatVagrantProvisioners('Vagrant.configure("2") do |config|\nend\n'),
    /runs no provisioners\./,
  );
  const manyPorts = [
    'Vagrant.configure("2") do |config|',
    ...Array.from({ length: 15 }, (_, n) =>
      `  config.vm.network "forwarded_port", guest: ${8000 + n}, host: ${9000 + n}`),
    'end',
  ].join('\n');
  assert.match(formatVagrantPorts(manyPorts), /forwards 15 ports:/);
  assert.match(formatVagrantPorts(manyPorts), /and 3 more\./);
});

test('file name, secret names, no-file and too-large messages', () => {
  assert.equal(isVagrantFileName('Vagrantfile'), true);
  assert.equal(isVagrantFileName('vagrantfile'), true);
  assert.equal(isVagrantFileName('Vagrantfile.rb'), false);
  assert.equal(isSecretVagrantName('API_TOKEN'), true);
  assert.equal(isSecretVagrantName('db_password'), true);
  assert.equal(isSecretVagrantName('MODE'), false);
  assert.match(formatVagrantNoFile('app.js'), /The open file is app\.js, not a Vagrantfile/);
  assert.match(formatVagrantNoFile(undefined, 'hi'), /कोई Vagrantfile नहीं मिली/);
  assert.match(formatVagrantTooLarge('Vagrantfile'), /over one megabyte/);
  const { malformed } = scanVagrant(BASIC);
  assert.deepEqual(malformed, []);
});

test('hindi answers in Devanagari', () => {
  const spoken = formatVagrantExplain(BASIC, 'hi');
  assert.match(spoken, /Vagrantfile एक vagrant फाइल है \(API version 2\)।/);
  assert.match(spoken, /forwarded port guest 80 से host 8080/);
  assert.match(spoken, /मैंने vagrant नहीं चलाया और कोई box download नहीं किया/);
  assert.match(formatVagrantPorts(BASIC, 'hi'), /2 ports forward करता है/);
  assert.match(formatVagrantProvisioners(BASIC, 'hi'), /2 provisioners हैं, इसी क्रम में/);
  assert.doesNotMatch(formatVagrantExplain(MULTI, 'hi'), /sekrit-token|hunter2/);
});

test('phrases: english intents', () => {
  const cases: [string, object][] = [
    ['explain this vagrantfile', { type: 'explainVagrantfile', language: 'en' }],
    ['explain this vagrant', { type: 'explainVagrantfile', language: 'en' }],
    ['what does this vagrantfile do', { type: 'explainVagrantfile', language: 'en' }],
    ['what ports does this vagrant box forward', { type: 'vagrantPorts', language: 'en' }],
    ['what ports does this vagrantfile forward', { type: 'vagrantPorts', language: 'en' }],
    ['list vagrant ports', { type: 'vagrantPorts', language: 'en' }],
    ['what provisioners does this vagrantfile run', { type: 'vagrantProvisioners', language: 'en' }],
    ['list vagrant provisioners', { type: 'vagrantProvisioners', language: 'en' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: hindi and hinglish intents', () => {
  const cases: [string, object][] = [
    ['vagrantfile samjhao', { type: 'explainVagrantfile', language: 'hi' }],
    ['यह vagrantfile समझाओ', { type: 'explainVagrantfile', language: 'hi' }],
    ['वैग्रेंट समझाओ', { type: 'explainVagrantfile', language: 'hi' }],
    ['vagrant ke ports batao', { type: 'vagrantPorts', language: 'hi' }],
    ['vagrant के ports बताओ', { type: 'vagrantPorts', language: 'hi' }],
    ['vagrantfile ke provisioners batao', { type: 'vagrantProvisioners', language: 'hi' }],
    ['इस vagrantfile के provisioners बताओ', { type: 'vagrantProvisioners', language: 'hi' }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this vagrantfile',
    'never list vagrant ports',
    'vagrantfile mat samjhao',
    'vagrant ke ports mat batao',
    'vagrant मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  // Neighbours keep their intents.
  assert.deepEqual(parseVoiceCommand('what ports does this expose'), {
    type: 'dockerPorts',
    language: 'en',
  });
  assert.equal(
    parseVoiceCommand('explain this playbook').type,
    'explainAnsiblePlaybook',
  );
  assert.equal(
    parseVoiceCommand('explain this terraform').type,
    'terraformExplain',
  );
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.notEqual(
    parseVoiceCommand('explain this vagrantfile with ai').type,
    'explainVagrantfile',
  );
});

test('help: vagrant aliases reach packages, overview and topics under cap', () => {
  assert.match(formatHelp('vagrant'), /explain this dockerfile/);
  assert.match(formatHelp('vagrantfile'), /explain this dockerfile/);
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Vagrantfile reader by voice/);
});
