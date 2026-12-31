/**
 * Walks the main line, oldest first, and yields each commit with the branch
 * commits it brought in. Expects log newest first: { id, parents, ... }.
 */
function* walkMainline(log) {
  const commits = new Map(log.map((commit, age) => [commit.id, { ...commit, age }]));
  const mainline = [];
  for (let at = log[0] && commits.get(log[0].id); at; at = commits.get(at.parents[0])) mainline.push(at);

  const seen = new Set();
  // Oldest first, so by the time a merge is reached, everything already on
  // the main line has been seen and only the branch's own work is left.
  for (const commit of mainline.reverse()) {
    seen.add(commit.id);
    const branch = [];
    const queue = commit.parents.slice(1);
    while (queue.length) {
      const next = commits.get(queue.pop()); // missing in shallow clones
      if (!next || seen.has(next.id)) continue;
      seen.add(next.id);
      branch.push(next);
      queue.push(...next.parents);
    }
    yield { commit, branch };
  }
}

/** Maps each main line commit to the issues that it, or its branch, says it closes. */
export function collectCloses(log) {
  const closes = new Map();
  for (const { commit, branch } of walkMainline(log)) {
    const refs = [commit, ...branch].flatMap((each) => each.closes);
    if (refs.length) closes.set(commit.id, [...new Set(refs)]);
  }
  return closes;
}

/**
 * Finds who did the work inside each merge. Git credits a merge to whoever
 * pressed the button, so this walks the merged branch to find the authors.
 *
 * log lists every commit, newest first: { id, parents, author, paths }.
 * Returns a Map of merge id -> { lead, byPath }: the person with the most
 * commits on the branch, and the last person there to touch each path.
 */
export function creditMerges(log) {
  const credits = new Map();
  for (const { commit: merge, branch } of walkMainline(log)) {
    const work = branch.filter((commit) => commit.parents.length < 2).sort((a, b) => a.age - b.age);
    if (work.length === 0) continue;

    const byPath = new Map();
    const counts = new Map();
    for (const { author, paths } of work) {
      counts.set(author, (counts.get(author) ?? 0) + 1);
      for (const path of paths) if (!byPath.has(path)) byPath.set(path, author);
    }
    const [lead] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
    credits.set(merge.id, { lead, byPath });
  }
  return credits;
}
