import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { GONE, readHistory, repoInfo } from '../src/git.js';

let root;
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (path, lines) => writeFileSync(join(root, path), Array.from({ length: lines }, (_, i) => `${path} ${i}\n`).join(''));
const commit = (subject, author = 'Test Builder') => {
  git('add', '-A');
  git('-c', `user.name=${author}`, 'commit', '-q', '-m', subject);
};

before(() => {
  root = mkdtempSync(join(tmpdir(), 'commitropolis-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test Builder');
  git('config', 'user.email', 'builder@example.com');
  git('config', 'commit.gpgsign', 'false');

  mkdirSync(join(root, 'src'));
  write('src/a.js', 30);
  write('src/b.js', 50);
  // Windows does not allow quotes or tabs in file names.
  write(process.platform === 'win32' ? "odd 'näme'.txt" : 'odd "näme"\twith tab.txt', 4);
  writeFileSync(join(root, 'logo.bin'), Buffer.from([0, 1, 2, 0, 255]));
  commit('Lay foundations');

  renameSync(join(root, 'src/b.js'), join(root, 'src/c.js'));
  commit('Shuffle names </script>');

  git('checkout', '-q', '-b', 'side');
  write('src/side.js', 12);
  commit('Work on a branch', 'Branch Builder');
  git('checkout', '-q', 'main');
  write('src/doomed.js', 9);
  commit('Build something doomed');
  git('merge', '-q', '--no-ff', '-m', 'Merge side', 'side');
  rmSync(join(root, 'src/doomed.js'));
  commit('Demolish it');
});
after(() => rmSync(root, { recursive: true, force: true }));

const linesNow = (file) => file.events.at(-1);

test('line totals match the files at HEAD', async () => {
  const { files } = await readHistory(root);
  const standing = files.filter((file) => linesNow(file) !== GONE);
  const ours = Object.fromEntries(standing.map((file) => [file.path, linesNow(file)]));
  const paths = git('ls-files', '-z').split('\0').filter(Boolean);
  const theirs = Object.fromEntries(paths.map((path) => {
    const text = git('show', `HEAD:${path}`);
    return [path, path === 'logo.bin' ? 0 : text.split('\n').length - 1];
  }));
  assert.deepEqual(ours, theirs);
});

test('a renamed file keeps its history', async () => {
  const { files } = await readHistory(root);
  assert.deepEqual(files.find((file) => file.path === 'src/c.js').events, [0, 50, 1, 50]);
  assert.ok(!files.some((file) => file.path === 'src/b.js'));
});

test('a merge is one step, and carries the branch\'s files', async () => {
  const { commits, files } = await readHistory(root);
  assert.deepEqual(commits.map((c) => c.subject), [
    'Lay foundations', 'Shuffle names </script>', 'Build something doomed', 'Merge side', 'Demolish it',
  ]);
  assert.deepEqual(files.find((file) => file.path === 'src/side.js').events, [3, 12]);
});

test('a merge is credited to the people who did the work', async () => {
  const { commits, files } = await readHistory(root);
  const merge = commits.find((c) => c.subject === 'Merge side');
  assert.equal(merge.author, 'Branch Builder');
  assert.equal(merge.merger, 'Test Builder');
  assert.deepEqual(files.find((file) => file.path === 'src/side.js').authors, ['Branch Builder']);
  assert.deepEqual(files.find((file) => file.path === 'src/doomed.js').authors, ['Test Builder', 'Test Builder']);
});

test('skipped files leave no trace in the activity chart', async () => {
  const all = await readHistory(root);
  const some = await readHistory(root, { skip: (path) => path.startsWith('src/') });
  assert.equal(some.skipped, all.files.filter((file) => file.path.startsWith('src/')).length);
  assert.equal(some.commits[0].changed, 4);
});

test('deleted and binary files are marked', async () => {
  const { files } = await readHistory(root);
  assert.deepEqual(files.find((file) => file.path === 'src/doomed.js').events, [2, 9, 4, GONE]);
  assert.equal(files.find((file) => file.path === 'logo.bin').binary, true);
});

test('excluded files stay out', async () => {
  const { files } = await readHistory(root, { exclude: ['src/**'] });
  assert.ok(files.length > 0);
  assert.ok(files.every((file) => !file.path.startsWith('src/')));
});

test('a folder outside git gets a clear message', () => {
  const outside = mkdtempSync(join(tmpdir(), 'not-a-repo-'));
  assert.throws(() => repoInfo(outside), /not inside a git working tree/);
  rmSync(outside, { recursive: true });
});
