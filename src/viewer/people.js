// Okabe and Ito's palette, chosen to stay distinct for colour-blind readers.
// Its yellow is left out because the cranes are yellow.
const COLORS = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#56b4e9', '#e69f00'];
const EVERYONE_ELSE = '#e6e3da';

const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/**
 * The people who changed files most, across all of history. Ranking them once,
 * not per commit, stops colours from changing hands during playback.
 */
export function topPeople(city) {
  const counts = new Array(city.authors.length).fill(0);
  for (const { by } of city.files) for (const author of by) counts[author]++;
  return counts
    .map((changes, author) => ({ author, name: city.authors[author], changes }))
    .filter((person) => person.changes > 0)
    .sort((a, b) => b.changes - a.changes)
    .slice(0, COLORS.length)
    .map((person, rank) => ({ ...person, color: COLORS[rank] }));
}

/** Returns a function from author to colour. With a focus, only that person keeps theirs. */
export function peoplePalette(people, focus = null) {
  const colors = new Map(people.map(({ author, color }) => [author, toRgb(color)]));
  const plain = toRgb(EVERYONE_ELSE);
  return (author) => (focus === null || focus === author ? colors.get(author) : null) ?? plain;
}
