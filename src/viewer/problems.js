import { lerp } from '#viewer/math.js';

const NONE = [0.955, 0.945, 0.92];
const SOME = [0.8, 0.5, 0.72];
const MOST = [0.4, 0.08, 0.36];

// Manuals get updated along with a fix, but the problem was not in them.
const DOCS = /\.(md|mdx|markdown|rst|adoc|txt|[1-9])$/i;

/**
 * Lists the fixed issues behind each file, oldest fix first. A file counts an
 * issue once, however many commits it took. Documentation counts none.
 */
export function problemsByFile(city) {
  const byCommit = new Map();
  for (const [number, title, opened, bug, fixedBy] of city.issues ?? []) {
    for (const commit of fixedBy) {
      if (!byCommit.has(commit)) byCommit.set(commit, []);
      byCommit.get(commit).push({ number, title, opened, bug: bug === 1, commit });
    }
  }
  return city.files.map(({ path, events }) => {
    if (DOCS.test(path)) return [];
    const found = new Map();
    for (let i = 0; i < events.length; i += 2) {
      for (const issue of byCommit.get(events[i]) ?? []) if (!found.has(issue.number)) found.set(issue.number, issue);
    }
    return [...found.values()];
  });
}

/** How many of a file's issues had been fixed by a given commit. */
export function countAt(issues, commit) {
  let count = 0;
  while (count < issues.length && issues[count].commit <= commit) count++;
  return count;
}

/** Square root, so files with a few issues still stand out from those with none. */
export function problemColor(count, most) {
  if (count === 0) return NONE;
  const share = Math.sqrt(count / most);
  return SOME.map((channel, i) => lerp(channel, MOST[i], share));
}
