const GONE = -1;

/**
 * Answers "what did this file look like at commit N?" for any N.
 * events is a flat list of [commit, lines, commit, lines, ...] in order.
 */
export function stateAt(events, commit) {
  let low = 0;
  let high = events.length / 2;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (events[mid * 2] <= commit) low = mid + 1;
    else high = mid;
  }
  if (low === 0) return { standing: false, lines: 0, touched: -1, changes: 0 };
  const lines = events[low * 2 - 1];
  return { standing: lines !== GONE, lines: Math.max(0, lines), touched: events[low * 2 - 2], changes: low };
}

/**
 * 1 for a file changed in this commit, fading towards 0. The fade is measured
 * in commits and grows with the square root of the history, so a weekend
 * project and a ten-year codebase both show a readable amount of colour.
 */
export function heatAt(touched, commit, totalCommits) {
  if (touched < 0) return 0;
  return Math.exp(-(commit - touched) / (1 + Math.sqrt(totalCommits) * 0.35));
}

/** Square root, so a 10,000-line lockfile does not dwarf everything else. */
export function heightFor(lines) {
  return Math.min(90, 0.6 + 0.42 * Math.sqrt(lines));
}

/**
 * Seconds between two frames. A frame's timestamp is when it began, which can
 * be before the click that started playback, so the gap must not go negative.
 * The upper limit stops a jump after the tab has been in the background.
 */
export function frameSeconds(now, before) {
  return Math.min(0.1, Math.max(0, (now - before) / 1000));
}

/** Longer histories play for longer, within reason. */
export function playSeconds(totalCommits) {
  return Math.min(45, Math.max(8, totalCommits * 0.2));
}
