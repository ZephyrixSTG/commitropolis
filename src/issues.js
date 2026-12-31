import { execFileSync } from 'node:child_process';

const API = 'https://api.github.com/search/issues';
const PAGE = 100;
const MOST_RESULTS = 1000; // GitHub's search never returns more for one query
const LONGEST_WAIT = 120; // seconds
const WIDEST_FIX = 25; // a change to more files than this says little about where the problem was

/** Finds "owner/name" in a GitHub remote URL, or returns null. */
export function parseRemote(url) {
  const match = url.trim().match(/^(?:https?:\/\/|ssh:\/\/|git:\/\/)?(?:[^@/]+@)?github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return match && `${match[1]}/${match[2]}`;
}

/** The GitHub repo behind a clone. In a fork, issues usually live upstream. */
export function githubRepo(root) {
  for (const remote of ['upstream', 'origin']) {
    try {
      const url = execFileSync('git', ['-C', root, 'remote', 'get-url', remote], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const slug = parseRemote(url);
      if (slug) return slug;
    } catch { /* no such remote */ }
  }
  throw new Error('--issues needs a repo from github.com, with a remote named origin or upstream.');
}

/**
 * The issues a message says it closes, as "#12" or "owner/name#12".
 * Uses the same words GitHub does: close, fix and resolve.
 */
export function closingRefs(text) {
  const visible = (text ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const pattern = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)?#)(\d+)/gi;
  return [...visible.matchAll(pattern)].map(([, linked, named, number]) => `${linked ?? named ?? ''}#${number}`);
}

/** Downloads closed issues, and the merged pull requests linked to issues. */
export async function fetchIssues(slug, options = {}) {
  const pulls = await search(`repo:${slug} is:pr is:merged linked:issue`, options);
  // Small projects often close issues straight from a commit, so read them
  // all. On big ones, stick to those a pull request is linked to.
  const closed = `repo:${slug} is:issue is:closed`;
  const issues = await search(closed, { ...options, onlyIfUnder: MOST_RESULTS })
    ?? await search(`${closed} linked:pr`, options);
  return { slug, pulls, issues };
}

/** Runs a search to the end, starting a new query each time one hits the limit. */
async function search(query, { onlyIfUnder = Infinity, ...options }) {
  const found = new Map();
  let since = '';
  for (;;) {
    const before = found.size;
    let last;
    for (let page = 1; page <= MOST_RESULTS / PAGE; page++) {
      const { total_count: total, items } = await request({ q: query + since, sort: 'created', order: 'asc', per_page: PAGE, page }, options);
      if (total > onlyIfUnder) return null;
      for (const item of items) found.set(item.number, item);
      last = items.at(-1) ?? last;
      if (items.length < PAGE) return [...found.values()];
    }
    if (found.size === before) return [...found.values()];
    since = ` created:>=${last.created_at}`;
  }
}

const sleep = (seconds) => new Promise((resolve) => { setTimeout(resolve, seconds * 1000); });

async function request(params, { token, onWait = () => {}, get = fetch, wait = sleep }) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'commitropolis' };
  if (token) headers.authorization = `Bearer ${token}`;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await get(`${API}?${new URLSearchParams(params)}`, { headers });
    } catch (error) {
      throw new Error(`Could not reach GitHub: ${error.cause?.message ?? error.message}. Try again, or leave out --issues.`);
    }
    if (response.ok) return response.json();

    const { status } = response;
    const limited = status === 429 || (status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
    if (attempt < 4 && (limited || status >= 500)) {
      const seconds = limited ? secondsToReset(response.headers) : attempt * 2;
      if (seconds <= LONGEST_WAIT) {
        if (limited) onWait(seconds);
        await wait(seconds);
        continue;
      }
    }
    if (limited) throw new Error('GitHub is limiting requests from this computer. Try again later, or set GITHUB_TOKEN to raise the limit.');
    if (status === 401) throw new Error('GitHub did not accept GITHUB_TOKEN. It may have expired.');
    if (status === 422) throw new Error('GitHub cannot find that repo. If it is private, set GITHUB_TOKEN to a token that can read it.');
    throw new Error(`GitHub answered with error ${status}. Try again, or leave out --issues.`);
  }
}

/** Uses the server's own clock, since this computer's may be wrong. */
function secondsToReset(headers) {
  if (headers.has('retry-after')) return Number(headers.get('retry-after')) + 1;
  const now = Date.parse(headers.get('date')) / 1000 || Date.now() / 1000;
  return Math.max(1, Math.ceil(Number(headers.get('x-ratelimit-reset')) - now) + 1);
}

const NOT_A_PROBLEM = /feature|enhancement|\b(docs|documentation|question|task)\b/i;
const seconds = (date) => Date.parse(date) / 1000;

/**
 * Works out which commits fixed which issues, from two kinds of evidence: a
 * merged pull request that says "Fixes #12", or a commit that does.
 *
 * Nothing counts if it came before the issue was opened. Projects that moved
 * to a new repo have old commits whose numbers mean something else.
 */
export function linkIssues({ slug, pulls, issues }, { commits, files }) {
  const here = (ref) => {
    const [repo, number] = ref.split('#');
    return repo === '' || repo.toLowerCase() === slug.toLowerCase() ? [Number(number)] : [];
  };
  const byPull = new Map(pulls.map((pull) => [pull.number, { opened: seconds(pull.created_at), refs: closingRefs(pull.body) }]));
  const width = new Array(commits.length).fill(0);
  for (const { events } of files) for (let i = 0; i < events.length; i += 2) width[events[i]]++;

  const fixes = new Map(); // issue number -> commit indexes
  commits.forEach(({ subject, time, closes = [] }, index) => {
    if (width[index] === 0 || width[index] > WIDEST_FIX) return;
    const number = subject.match(/^Merge pull request #(\d+)/)?.[1] ?? subject.match(/\(#(\d+)\)$/)?.[1];
    const pull = byPull.get(Number(number));
    const refs = pull && pull.opened <= time ? [...closes, ...pull.refs] : closes;
    for (const issue of new Set(refs.flatMap(here))) {
      if (!fixes.has(issue)) fixes.set(issue, []);
      fixes.get(issue).push(index);
    }
  });

  const list = [];
  for (const { number, title, created_at: created, state, state_reason: reason, type, labels } of issues) {
    const opened = seconds(created);
    const fixedBy = (fixes.get(number) ?? []).filter((index) => commits[index].time >= opened);
    const kinds = [type?.name ?? '', ...labels.map((label) => label.name)];
    const bug = kinds.some((kind) => /\bbug\b/i.test(kind));
    if (fixedBy.length === 0 || state !== 'closed' || reason === 'not_planned' || reason === 'duplicate') continue;
    if (!bug && kinds.some((kind) => NOT_A_PROBLEM.test(kind))) continue;
    list.push({ number, title, opened, bug, fixedBy });
  }
  return { slug, list };
}
