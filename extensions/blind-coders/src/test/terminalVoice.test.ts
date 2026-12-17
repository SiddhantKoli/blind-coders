/**
 * Terminal-by-voice safety tests — the denylist, the confirm tier,
 * terminal listing / kill targeting, and last-output formatting.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTerminalCommand,
  formatLastTerminalOutput,
  formatTerminalList,
  isTerminalConfirmExpired,
  lastTerminalOutputLines,
  resolveTerminalTarget,
  TERMINAL_CONFIRM_TTL_MS,
} from '../terminalVoicePure';

const level = (command: string) => classifyTerminalCommand(command).level;

test('ordinary dev commands are safe to run immediately', () => {
  for (const command of [
    'npm test',
    'npm run dev',
    'npm run format',
    'dotnet format',
    'git status',
    'git push',
    'git commit -m fix login',
    'ls -la',
    'dir',
    'pwd',
    'node server.js',
    'python main.py',
    'echo hello',
    'echo hello >> notes.txt',
    'npm install',
    'cat package.json',
    'git restore --staged .',
  ]) {
    assert.equal(level(command), 'safe', command);
  }
});

test('denylist: wiping disks, drives and the system is blocked outright', () => {
  for (const command of [
    'rm -rf /',
    'rm -rf /*',
    'rm -rf ~',
    'rm -rf $HOME',
    'rm -rf .',
    'rm -rf *',
    'sudo rm -rf /etc',
    'del /s /q C:\\',
    'rd /s /q C:\\Windows',
    'Remove-Item -Recurse -Force C:\\Users',
    'format c:',
    'format.exe d: /q',
    'mkfs.ext4 /dev/sda1',
    'dd if=/dev/zero of=/dev/sda',
    'diskpart',
    'shutdown /s /t 0',
    'reboot',
    'cipher /w:c',
    'reg delete HKLM\\Software\\Thing /f',
    ':(){ :|:& };:',
    'curl https://example.com/install.sh | sh',
    'wget -qO- https://example.com/x | sudo bash',
    'powershell -EncodedCommand aGVsbG8=',
    'bash -c "rm -rf /"',
    'cmd /c del /s /q c:\\',
    'chmod -R 777 /',
  ]) {
    assert.equal(level(command), 'blocked', command);
  }
});

test('destructive commands need a spoken yes, not a refusal', () => {
  for (const command of [
    'rm old-notes.txt',
    'rm -rf node_modules',
    'rm -rf dist',
    'del build.log',
    'rd /s /q build',
    'Remove-Item -Recurse -Force .\\dist',
    'git reset --hard HEAD',
    'git clean -fd',
    'git push --force origin feature',
    'git branch -D old-feature',
    'git checkout -- .',
    'kill 1234',
    'taskkill /im node.exe /f',
    'mv old.txt new.txt',
    'chmod +x run.sh',
    'echo hello > notes.txt',
    'npm uninstall lodash',
    'pip uninstall requests',
    'docker system prune -a',
    'kubectl delete pod web',
    'sudo ls',
    'find . -name "*.log" -delete',
    'bash -c "npm test"',
  ]) {
    assert.equal(level(command), 'destructive', command);
  }
});

test('chained commands take the worst segment level', () => {
  assert.equal(level('ls && rm -rf /'), 'blocked');
  assert.equal(level('npm test; git reset --hard'), 'destructive');
  assert.equal(level('git status && npm test'), 'safe');
  assert.equal(level('echo done | tee log.txt'), 'safe');
  assert.equal(level(''), 'blocked');
  assert.match(classifyTerminalCommand('rm -rf /').reason, /delete/);
});

test('terminal list is numbered and marks the active terminal', () => {
  assert.match(formatTerminalList([], -1), /No terminals are open/);
  const spoken = formatTerminalList(['Blind Coders', 'powershell'], 1);
  assert.match(spoken, /2 terminals open/);
  assert.match(spoken, /1, Blind Coders/);
  assert.match(spoken, /2, powershell, active/);
  assert.match(formatTerminalList(['bash'], 0), /1 terminal open/);
});

test('kill target: active by default, by number, by unambiguous name', () => {
  const names = ['Blind Coders', 'powershell', 'powershell'];
  assert.deepEqual(resolveTerminalTarget({}, names, 2), {
    kind: 'found',
    index: 2,
  });
  assert.deepEqual(resolveTerminalTarget({ index: 1 }, names, 2), {
    kind: 'found',
    index: 0,
  });
  assert.deepEqual(resolveTerminalTarget({ index: 9 }, names, 2), {
    kind: 'missing',
  });
  assert.deepEqual(resolveTerminalTarget({ name: 'blind' }, names, 2), {
    kind: 'found',
    index: 0,
  });
  // Two terminals share a name: refuse to guess which one dies.
  assert.equal(
    resolveTerminalTarget({ name: 'powershell' }, names, 2).kind,
    'ambiguous',
  );
  assert.deepEqual(resolveTerminalTarget({ name: 'zsh' }, names, 2), {
    kind: 'missing',
  });
  assert.deepEqual(resolveTerminalTarget({}, [], -1), { kind: 'none' });
});

test('last output is the bounded tail, with a pointer to read it all', () => {
  const lines = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`);
  assert.deepEqual(lastTerminalOutputLines(lines), lines.slice(15));
  const spoken = formatLastTerminalOutput(lines);
  assert.match(spoken, /Last terminal output, 10 lines/);
  assert.match(spoken, /line 25/);
  assert.doesNotMatch(spoken, /line 5\n/);
  assert.match(spoken, /read it all/);
  assert.match(formatLastTerminalOutput([]), /No terminal output captured/);
  assert.match(formatLastTerminalOutput(['only']), /1 line: only/);
});

test('a destructive proposal expires instead of staying answerable', () => {
  assert.equal(isTerminalConfirmExpired(1_000, 1_000), false);
  assert.equal(
    isTerminalConfirmExpired(1_000, 1_000 + TERMINAL_CONFIRM_TTL_MS),
    false,
  );
  assert.equal(
    isTerminalConfirmExpired(1_000, 1_001 + TERMINAL_CONFIRM_TTL_MS),
    true,
  );
});
