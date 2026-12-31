/**
 * Finds who did the work inside each merge. Git credits a merge to whoever
 * pressed the button, so this walks the merged branch to find the authors.
 *
 * log lists every commit, newest first: { id, parents, author, paths }.
 * Returns a Map of merge id -> { lead, byPath }: the person with the most
 * commits on the branch, and the last person there to touch each path.
 */
export function creditMerges(log) {
  const commits = new Map(log.map((commit, age) => [commit.id, { ...commit, age }]));
  const mainline = [];
  for (let at = log[0] && commits.get(log[0].id); at; at = commits.get(at.parents[0])) mainline.push(at);

  const credits = new Map();
  const seen = new Set();
  // Oldest first, so by the time a merge is reached, everything already on
  // the main line has been seen and only the branch's own work is left.
  for (const merge of mainline.reverse()) {
    seen.add(merge.id);
    if (merge.parents.length < 2) continue;
    const branch = [];
    const queue = merge.parents.slice(1);
    while (queue.length) {
      const commit = commits.get(queue.pop()); // missing in shallow clones
      if (!commit || seen.has(commit.id)) continue;
      seen.add(commit.id);
      branch.push(commit);
      queue.push(...commit.parents);
    }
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
