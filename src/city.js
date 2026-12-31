import { GONE } from './git.js';
import { planCity } from './layout.js';

const isStanding = (file) => file.events.at(-1) !== GONE;

/** Turns parsed history into the compact object the viewer reads. */
export function buildCity(name, { commits, files }, { maxFiles = 5000, issues } = {}) {
  // Over the limit, prefer files that still exist, then the largest.
  const kept = [...files]
    .sort((a, b) => isStanding(b) - isStanding(a) || b.peak - a.peak)
    .slice(0, maxFiles)
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const plan = planCity(kept);

  const authors = [];
  const authorIds = new Map();
  const authorId = (author) => {
    if (!authorIds.has(author)) authorIds.set(author, authors.push(author) - 1);
    return authorIds.get(author);
  };

  return {
    name,
    side: plan.side,
    authors,
    hidden: files.length - kept.length,
    commits: commits.map((c) => [c.hash, c.time, authorId(c.author), c.subject, c.changed, ...(c.merger ? [authorId(c.merger)] : [])]),
    files: kept.map((file, i) => ({
      path: file.path,
      lot: plan.lots[i],
      events: file.events,
      by: file.authors.map(authorId), // who made each event
      ...(file.binary && { binary: true }),
    })),
    districts: plan.districts,
    ...(issues && {
      github: issues.slug,
      issues: issues.list.map(({ number, title, opened, bug, fixedBy }) => [number, title, opened, bug ? 1 : 0, fixedBy]),
    }),
  };
}
