import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rayBox } from '#viewer/math.js';
import { peoplePalette, topPeople } from '#viewer/people.js';
import { Scene } from '#viewer/scene.js';
import { searchFiles } from '#viewer/search.js';
import { frameSeconds, heatAt, stateAt } from '#viewer/timeline.js';

test('stateAt finds the latest change at or before a commit', () => {
  const events = [2, 10, 5, 40, 9, -1];
  assert.deepEqual(stateAt(events, 1), { standing: false, lines: 0, touched: -1, changes: 0 });
  assert.deepEqual(stateAt(events, 2), { standing: true, lines: 10, touched: 2, changes: 1 });
  assert.deepEqual(stateAt(events, 8), { standing: true, lines: 40, touched: 5, changes: 2 });
  assert.deepEqual(stateAt(events, 50), { standing: false, lines: 0, touched: 9, changes: 3 });
});

test('heat starts at 1 and fades', () => {
  assert.equal(heatAt(5, 5, 100), 1);
  assert.ok(heatAt(5, 20, 100) < heatAt(5, 10, 100));
  assert.equal(heatAt(-1, 5, 100), 0);
});

test('time between frames never runs backwards or leaps ahead', () => {
  assert.equal(frameSeconds(1000, 1008), 0);
  assert.equal(frameSeconds(1016, 1000), 0.016);
  assert.equal(frameSeconds(60000, 1000), 0.1);
});

test('rayBox reports distance, or a miss', () => {
  assert.equal(rayBox([0, 0.5, 10], [0, 0, -1], [-1, 0, -1], [1, 1, 1]), 9);
  assert.equal(rayBox([5, 0.5, 10], [0, 0, -1], [-1, 0, -1], [1, 1, 1]), Infinity);
});

test('the scene shows only standing buildings, and picks the nearest', () => {
  const city = {
    side: 20,
    commits: [[], [], []],
    districts: [],
    files: [
      { path: 'near', lot: [0, 5, 2, 2], events: [0, 100] },
      { path: 'far', lot: [0, -5, 2, 2], events: [0, 100, 2, -1] },
    ],
  };
  const scene = new Scene(city);
  const settle = (commit) => {
    scene.setCommit(commit);
    scene.step(0, 0, { playing: false, snap: true });
  };
  settle(0);
  assert.equal(scene.pick([0, 1, 50], [0, 0, -1]), 0);
  assert.equal(scene.pick([0, 1, -50], [0, 0, 1]), 1);
  settle(2);
  assert.equal(scene.pick([0, 1, -50], [0, 0, 1]), 0);
});

test('search ranks file names above folders, and needs every word', () => {
  const files = ['src/git/index.js', 'src/git.js', 'lib/legit.js', 'docs/readme.md'].map((path) => ({ path }));
  assert.deepEqual(searchFiles(files, 'git'), [1, 2, 0]);
  assert.deepEqual(searchFiles(files, 'git', { isStanding: (index) => index !== 1 }), [2, 0, 1]);
  assert.deepEqual(searchFiles(files, 'SRC index'), [0]);
  assert.deepEqual(searchFiles(files, '  '), []);
});

test('people are ranked by changes, and focusing one mutes the rest', () => {
  const people = topPeople({ authors: ['Ann', 'Bo', 'Idle'], files: [{ by: [1, 1, 0] }] });
  assert.deepEqual(people.map((person) => person.name), ['Bo', 'Ann']);
  const everyone = peoplePalette(people);
  const onlyAnn = peoplePalette(people, 0);
  assert.notDeepEqual(everyone(0), everyone(1));
  assert.deepEqual(onlyAnn(0), everyone(0));
  assert.deepEqual(onlyAnn(1), onlyAnn(2));
});
