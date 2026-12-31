import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectCloses } from '../src/credit.js';
import { closingRefs, fetchIssues, linkIssues, parseRemote } from '../src/issues.js';
import { countAt, problemsByFile } from '#viewer/problems.js';

const day = (n) => new Date(Date.UTC(2024, 0, n)).toISOString();
const at = (n) => Date.parse(day(n)) / 1000;
const issue = (number, opened, more = {}) => ({ number, title: `Issue ${number}`, created_at: day(opened), state: 'closed', labels: [], ...more });
const pull = (number, opened, body) => ({ number, created_at: day(opened), body });
const commit = (when, subject, closes) => ({ time: at(when), subject, closes });
const link = (pulls, issues, commits, files = [{ events: commits.flatMap((_, i) => [i, 1]) }]) =>
  linkIssues({ slug: 'me/app', pulls, issues }, { commits, files }).list.map(({ number, fixedBy }) => [number, fixedBy]);

test('remote URLs give a repo name, without any login they contain', () => {
  for (const url of ['https://github.com/me/my.app.git', 'git@github.com:me/my.app.git', 'ssh://git@github.com/me/my.app', 'https://user:secret@github.com/me/my.app/']) {
    assert.equal(parseRemote(url), 'me/my.app', url);
  }
  for (const url of ['https://gitlab.com/me/app', 'https://notgithub.com/me/app', '/srv/github.com/me/app']) assert.equal(parseRemote(url), null, url);
});

test('closing words are read the way GitHub reads them', () => {
  assert.deepEqual(closingRefs('Fixes #1, resolved: #2. Closes a/b#3, fix https://github.com/a/b/issues/4'), ['#1', '#2', 'a/b#3', 'a/b#4']);
  assert.deepEqual(closingRefs('See #1. Prefixes #2. <!-- Fixes #3 -->'), []);
  assert.deepEqual(closingRefs(null), []);
});

test('issues link through merged pulls, squashed pulls and commit messages', () => {
  assert.deepEqual(link(
    [pull(10, 2, 'Fixes #1'), pull(11, 2, 'Fixes ME/app#2 and closes other/app#3')],
    [issue(1, 1), issue(2, 1), issue(3, 1), issue(4, 1)],
    [commit(3, 'Merge pull request #10 from me/x'), commit(4, 'Tidy (#11)'), commit(5, 'Direct', ['#4'])],
  ), [[1, [0]], [2, [1]], [4, [2]]]);
});

test('a fix older than its issue belongs to some other repo', () => {
  assert.deepEqual(link([], [issue(1, 9)], [commit(3, 'Old', ['#1'])]), []);
  assert.deepEqual(link([pull(10, 9, 'Fixes #1')], [issue(1, 1)], [commit(3, 'Merge pull request #10 from me/x')]), []);
});

test('feature requests, rejected issues and sweeping changes are left out', () => {
  const issues = [
    issue(1, 1, { type: { name: 'Feature' } }), issue(2, 1, { labels: [{ name: 'enhancement' }] }),
    issue(3, 1, { state_reason: 'not_planned' }), issue(4, 1, { type: { name: 'Bug' } }),
  ];
  const commits = [commit(3, 'All', ['#1', '#2', '#3', '#4'])];
  assert.deepEqual(link([], issues, commits), [[4, [0]]]);
  assert.deepEqual(link([], issues, commits, Array.from({ length: 26 }, () => ({ events: [0, 1] }))), []);
});

test('a merge closes what its branch commits say they close', () => {
  const log = [
    { id: 'm', parents: ['a', 'b'], closes: [] }, { id: 'b', parents: ['a'], closes: ['#7'] }, { id: 'a', parents: [], closes: ['#6'] },
  ];
  assert.deepEqual([...collectCloses(log)], [['a', ['#6']], ['m', ['#7']]]);
});

test('each file counts an issue once, and only after its fix', () => {
  const [issues, manual] = problemsByFile({ files: [{ path: 'a.js', events: [0, 5, 2, 6, 4, 7] }, { path: 'man/a.1', events: [2, 1] }], issues: [[1, 'x', 0, 1, [2, 4]], [2, 'y', 0, 0, [4]], [3, 'z', 0, 0, [3]]] });
  assert.deepEqual(issues.map((i) => i.number), [1, 2]);
  assert.deepEqual(manual, []);
  assert.deepEqual([1, 2, 4].map((c) => countAt(issues, c)), [0, 1, 2]);
});

const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('fetching waits for the rate limit, then carries on', async () => {
  const waits = [];
  const replies = [reply(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1030', date: new Date(1000 * 1000).toUTCString() })];
  const get = async () => replies.shift() ?? reply(200, { total_count: 1, items: [issue(1, 1)] });
  const { issues } = await fetchIssues('me/app', { get, wait: async (s) => { waits.push(s); } });
  assert.deepEqual([waits, issues.length], [[31], 1]);
});

test('past 1,000 results, a new search picks up where the last one stopped', async () => {
  const all = Array.from({ length: 1250 }, (_, i) => ({ number: i + 1, created_at: new Date(i * 6e4).toISOString() }));
  const get = async (url) => {
    const query = new URL(url).searchParams;
    const [, since = ''] = query.get('q').split('created:>=');
    const matching = query.get('q').includes('is:pr') ? all.filter((item) => item.created_at >= since) : [];
    const start = (query.get('page') - 1) * 100;
    return reply(200, { total_count: matching.length, items: matching.slice(start, start + 100) });
  };
  assert.equal((await fetchIssues('me/app', { get })).pulls.length, 1250);
});

test('failures say what to do next', async () => {
  const failing = (response) => fetchIssues('me/app', { get: async () => response(), wait: async () => {} });
  await assert.rejects(failing(() => reply(422, {})), /private/);
  await assert.rejects(failing(() => reply(401, {})), /GITHUB_TOKEN/);
  await assert.rejects(failing(() => reply(500, {})), /error 500/);
  await assert.rejects(failing(() => { throw new TypeError('fetch failed'); }), /Could not reach GitHub/);
});
