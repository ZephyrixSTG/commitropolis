/**
 * Finds files whose path contains every word typed. Best first: names that
 * start with the first word, then names that contain it, then other paths.
 * Files that are not standing right now come after all of those.
 */
export function searchFiles(files, query, { limit = 8, isStanding = () => true } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const matches = [];
  files.forEach(({ path }, index) => {
    const text = path.toLowerCase();
    if (!words.every((word) => text.includes(word))) return;
    const name = text.slice(text.lastIndexOf('/') + 1);
    const rank = name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2;
    matches.push({ index, rank: isStanding(index) ? rank : rank + 3, length: path.length });
  });
  return matches
    .sort((a, b) => a.rank - b.rank || a.length - b.length || a.index - b.index)
    .slice(0, limit)
    .map((match) => match.index);
}
